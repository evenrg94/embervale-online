-- Embervale Online: schema v6 — player mail & trade (items, gold, cash on delivery).
-- Run in Supabase -> SQL Editor after schema_v5.sql. Safe to re-run.
--
-- Every mail action edits the sender's / recipient's cloud save inside the same transaction as the mail row,
-- and bumps characters.save_seq, so an item can never exist in both a save and a mail (no duplication even if a
-- request is retried or a second tab is open). Clients call these with the save_seq they last stored (p_base_seq);
-- a mismatch means the client must save first. The mail table has RLS on and no policies: RPC only.

create table if not exists public.mail (
  id bigserial primary key,
  kind text not null default 'player',          -- player | return | cod_paid | system
  from_char text, from_user uuid, from_name text not null,
  to_char text not null, to_user uuid not null, to_name text not null,
  note text not null default '',
  item jsonb,                                     -- one item or one stack
  gold bigint not null default 0,
  cod bigint not null default 0,                  -- price the recipient pays to take the item (goes to the sender)
  created_at timestamptz not null default now(),
  expires_at timestamptz,                         -- player mail returns to the sender after this
  claimed_at timestamptz,
  returned_at timestamptz,
  ref bigint                                      -- original mail for return / cod_paid
);
create index if not exists mail_to_idx on public.mail(to_char) where claimed_at is null and returned_at is null;
create index if not exists mail_from_idx on public.mail(from_char, created_at desc);
create index if not exists mail_created_idx on public.mail(created_at desc);
alter table public.mail enable row level security;

-- ------------------------------------------------------------------ helpers
-- Lock and return the caller's save after the same checks save_character does.
create or replace function public._mail_open(p_char text, p_session uuid, p_base_seq bigint, out data jsonb, out seq bigint, out name text)
language plpgsql security definer set search_path = public as $$
declare u uuid := auth.uid(); cl uuid; c_user uuid;
begin
  if u is null then raise exception 'Sign in to use mail.' using errcode = '42501'; end if;
  if coalesce((auth.jwt()->>'is_anonymous')::boolean, false) then raise exception 'Guest accounts cannot use mail. Create an account first.'; end if;
  select session_id into cl from public.account_sessions where user_id = u;
  if cl is null or cl is distinct from p_session then raise exception 'This game is open on another device.'; end if;
  select c.user_id, c.data, coalesce(c.save_seq, 0), c.name into c_user, data, seq, name from public.characters c where c.id = p_char for update;
  if not found or c_user <> u then raise exception 'Hero not found.'; end if;
  if p_base_seq is distinct from seq then raise exception 'mail_resync' using hint = 'Save first, then retry.'; end if;
end $$;

create or replace function public._mail_write(p_char text, p_data jsonb, p_seq bigint) returns bigint
language plpgsql security definer set search_path = public as $$
declare s bigint := p_seq + 1;
begin
  update public.characters set data = p_data || jsonb_build_object('saveSeq', s), save_seq = s, updated_at = now() where id = p_char;
  return s;
end $$;

-- Player mail older than its expiry goes back to the sender (lazily, when either side looks at mail).
create or replace function public._mail_expire(p_char text) returns void
language plpgsql security definer set search_path = public as $$
declare m record;
begin
  for m in select * from public.mail where (to_char = p_char or from_char = p_char) and kind = 'player'
             and claimed_at is null and returned_at is null and expires_at < now() for update skip locked loop
    update public.mail set returned_at = now() where id = m.id;
    if m.from_char is not null and (m.item is not null or m.gold > 0) then
      insert into public.mail (kind, from_name, to_char, to_user, to_name, note, item, gold, ref)
      values ('return', m.to_name, m.from_char, m.from_user, m.from_name, 'Returned: not collected within 30 days.', m.item, m.gold, m.id);
    end if;
  end loop;
end $$;

-- ------------------------------------------------------------------ send
create or replace function public.send_mail(p_char text, p_session uuid, p_base_seq bigint, p_to text, p_uid text default null,
  p_qty int default null, p_gold bigint default 0, p_cod bigint default 0, p_note text default '') returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  o record; r record; n int; bag jsonb; idx int := null; it jsonb := null; sent jsonb := null; qty int; left_qty int := 0;
  gold numeric; fee bigint := 0; s bigint; mid bigint; u uuid := auth.uid();
begin
  select * into o from public._mail_open(p_char, p_session, p_base_seq);
  p_gold := greatest(0, coalesce(p_gold, 0)); p_cod := greatest(0, coalesce(p_cod, 0));
  if p_gold > 1000000000 or p_cod > 1000000000 then raise exception 'That is too much gold for one letter.'; end if;
  -- recipient: one hero with that name, on a real (non-guest) account
  select count(*) into n from public.characters c join auth.users au on au.id = c.user_id
   where lower(c.name) = lower(trim(p_to)) and not coalesce(au.is_anonymous, false);
  if n = 0 then raise exception 'No hero named "%".', trim(p_to); end if;
  if n > 1 then raise exception 'Several heroes are named "%" — ask them for a unique name.', trim(p_to); end if;
  select c.id, c.user_id, c.name into r from public.characters c join auth.users au on au.id = c.user_id
   where lower(c.name) = lower(trim(p_to)) and not coalesce(au.is_anonymous, false);
  if r.id = p_char then raise exception 'You cannot mail yourself.'; end if;
  if (select count(*) from public.mail where from_user = u and created_at > now() - interval '1 hour') >= public._knob('mailPerHour', 40) then
    raise exception 'Mail limit reached — try again later.'; end if;
  if (select count(*) from public.mail where to_char = r.id and claimed_at is null and returned_at is null) >= 100 then
    raise exception '%''s mailbox is full.', r.name; end if;
  bag := coalesce(o.data->'bag', '[]'::jsonb);
  if p_uid is not null and p_uid <> '' then
    select (e.ord - 1)::int, e.v into idx, it from jsonb_array_elements(bag) with ordinality as e(v, ord) where e.v->>'uid' = p_uid limit 1;
    if idx is null then raise exception 'That item is no longer in your bag.'; end if;
    if coalesce((it->>'locked')::boolean, false) then raise exception 'Unlock the item first (🔒).'; end if;
    qty := coalesce((it->>'qty')::int, 1);
    if p_qty is not null and p_qty > 0 and p_qty < qty then
      left_qty := qty - p_qty;
      sent := it || jsonb_build_object('qty', p_qty, 'uid', p_uid || 'm' || substr(md5(random()::text), 1, 5));
      bag := jsonb_set(bag, array[idx::text], it || jsonb_build_object('qty', left_qty));
    else
      sent := it; bag := jsonb_set(bag, array[idx::text], 'null'::jsonb);
    end if;
    fee := fee + round(public._knob('mailPostage', 100));
  elsif p_cod > 0 then raise exception 'Cash on delivery needs an item.';
  end if;
  if sent is null and p_gold = 0 then raise exception 'Add an item or some gold.'; end if;
  fee := fee + ceil(p_gold * public._knob('mailGoldFeePct', 1) / 100.0);
  gold := coalesce(public._num(o.data->>'gold'), 0);
  if gold < p_gold + fee then raise exception 'Not enough gold (needs % including % postage).', p_gold + fee, fee; end if;
  o.data := jsonb_set(o.data, '{bag}', bag) || jsonb_build_object('gold', gold - p_gold - fee);
  insert into public.mail (kind, from_char, from_user, from_name, to_char, to_user, to_name, note, item, gold, cod, expires_at)
  values ('player', p_char, u, o.name, r.id, r.user_id, r.name, left(coalesce(p_note, ''), 200), sent, p_gold, p_cod, now() + interval '30 days')
  returning id into mid;
  s := public._mail_write(p_char, o.data, o.seq);
  return jsonb_build_object('ok', true, 'seq', s, 'gold', gold - p_gold - fee, 'fee', fee, 'slot', idx, 'qtyLeft', left_qty, 'id', mid, 'to', r.name);
end $$;

-- ------------------------------------------------------------------ inbox
create or replace function public.my_mail(p_char text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid := auth.uid();
begin
  if u is null or not exists (select 1 from public.characters where id = p_char and user_id = u) then return '[]'::jsonb; end if;
  perform public._mail_expire(p_char);
  return coalesce((select jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'from', from_name, 'note', note, 'item', item, 'gold', gold, 'cod', cod,
    'at', created_at, 'expires', expires_at) order by created_at desc)
    from public.mail where to_char = p_char and claimed_at is null and returned_at is null), '[]'::jsonb);
end $$;

create or replace function public.mail_count(p_char text) returns int
language sql security definer set search_path = public as $$
  select count(*)::int from public.mail m where m.to_char = p_char and m.to_user = auth.uid() and m.claimed_at is null and m.returned_at is null;
$$;

-- Sent mail still waiting (so senders can see what is in flight).
create or replace function public.my_sent_mail(p_char text) returns jsonb
language sql security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'to', to_name, 'note', note, 'item', item, 'gold', gold, 'cod', cod, 'at', created_at,
    'expires', expires_at, 'state', case when claimed_at is not null then 'taken' when returned_at is not null then 'returned' else 'waiting' end) order by created_at desc), '[]'::jsonb)
  from (select * from public.mail where from_char = p_char and from_user = auth.uid() and kind = 'player' order by created_at desc limit 50) x;
$$;

-- ------------------------------------------------------------------ take (pays cash on delivery)
create or replace function public.take_mail(p_char text, p_session uuid, p_base_seq bigint, p_id bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o record; m record; bag jsonb; idx int := null; gold numeric; s bigint; bagmax int := round(public._knob('bagSize', 160));
begin
  select * into o from public._mail_open(p_char, p_session, p_base_seq);
  select * into m from public.mail where id = p_id and to_char = p_char and to_user = auth.uid() and claimed_at is null and returned_at is null for update;
  if not found then raise exception 'That mail is gone.'; end if;
  gold := coalesce(public._num(o.data->>'gold'), 0);
  if m.cod > 0 and gold < m.cod then raise exception 'You need %g to pay for this parcel.', m.cod; end if;
  bag := coalesce(o.data->'bag', '[]'::jsonb);
  if m.item is not null then
    select (e.ord - 1)::int into idx from jsonb_array_elements(bag) with ordinality as e(v, ord) where e.v = 'null'::jsonb order by e.ord limit 1;
    if idx is null then
      if jsonb_array_length(bag) >= bagmax then raise exception 'Your bag is full.'; end if;
      idx := jsonb_array_length(bag); bag := bag || jsonb_build_array(m.item);
    else bag := jsonb_set(bag, array[idx::text], m.item); end if;
  end if;
  gold := gold - m.cod + m.gold;
  o.data := jsonb_set(o.data, '{bag}', bag) || jsonb_build_object('gold', gold);
  update public.mail set claimed_at = now() where id = m.id;
  if m.cod > 0 and m.from_char is not null then
    insert into public.mail (kind, from_name, to_char, to_user, to_name, note, gold, ref)
    values ('cod_paid', m.to_name, m.from_char, m.from_user, m.from_name,
            'Payment for ' || coalesce(m.item->>'name', 'your parcel') || coalesce(' x' || (m.item->>'qty'), ''), m.cod, m.id);
  end if;
  s := public._mail_write(p_char, o.data, o.seq);
  return jsonb_build_object('ok', true, 'seq', s, 'gold', gold, 'slot', idx, 'item', m.item);
end $$;

-- ------------------------------------------------------------------ return to sender (no save change)
create or replace function public.return_mail(p_char text, p_id bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m record;
begin
  select * into m from public.mail where id = p_id and to_char = p_char and to_user = auth.uid() and claimed_at is null and returned_at is null for update;
  if not found then raise exception 'That mail is gone.'; end if;
  if m.kind <> 'player' or m.from_char is null then raise exception 'This letter cannot be returned — take it instead.'; end if;
  update public.mail set returned_at = now() where id = m.id;
  insert into public.mail (kind, from_name, to_char, to_user, to_name, note, item, gold, ref)
  values ('return', m.to_name, m.from_char, m.from_user, m.from_name, 'Returned by ' || m.to_name || '.', m.item, m.gold, m.id);
  return jsonb_build_object('ok', true);
end $$;

-- ------------------------------------------------------------------ admin log
create or replace function public.admin_mail(p_days int default 14, p_search text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public._staff_check();
  return coalesce((select jsonb_agg(x order by x.created_at desc) from (
    select id, kind, from_name, to_name, note, item->>'name' as item, item->>'rarity' as rarity, coalesce((item->>'qty')::int, case when item is null then null else 1 end) as qty,
           gold, cod, created_at, claimed_at, returned_at,
           case when claimed_at is not null then 'taken' when returned_at is not null then 'returned' else 'waiting' end as state
      from public.mail
     where created_at > now() - make_interval(days => greatest(1, p_days))
       and (p_search is null or p_search = '' or from_name ilike '%' || p_search || '%' or to_name ilike '%' || p_search || '%' or item->>'name' ilike '%' || p_search || '%')
     order by created_at desc limit 500) x), '[]'::jsonb);
end $$;

revoke all on function public._mail_open(text, uuid, bigint), public._mail_write(text, jsonb, bigint), public._mail_expire(text) from public, anon, authenticated;
grant execute on function public.send_mail(text, uuid, bigint, text, text, int, bigint, bigint, text), public.my_mail(text), public.mail_count(text),
  public.my_sent_mail(text), public.take_mail(text, uuid, bigint, bigint), public.return_mail(text, bigint), public.admin_mail(int, text) to authenticated;
