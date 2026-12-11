-- Embervale Online · schema v3: one active device per account + authoritative cloud saves.
-- Requires schema.sql and schema_v2.sql. Idempotent: safe to run more than once. Postgres 15 / Supabase.
--
-- How it works
--  * account_sessions: one row per account (guests included) naming the tab that may save right now.
--    A tab claims it on sign-in / game start / entering the world (claim_session). Other tabs see the
--    change through Realtime (and a 15 s poll) and stop saving.
--  * save_character(): the only way a v3 client saves. It accepts a save only from the claiming tab,
--    and only if it continues the cloud copy (p_base_seq = the save_seq the client last saw) and is
--    not older (data.savedAt). Each accepted save bumps characters.save_seq.
--  * Direct writes to public.characters (old cached game builds) are refused for accounts that have a
--    claim row, so an old tab can't overwrite a newer save. Accounts that never ran a v3 client are untouched.

-- ---------------------------------------------------------------- characters: sequence + device
alter table public.characters add column if not exists save_seq bigint not null default 0;
alter table public.characters add column if not exists saved_by text;

-- ---------------------------------------------------------------- account_sessions
create table if not exists public.account_sessions (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  session_id uuid not null,
  device     text check (device is null or char_length(device) <= 80),
  claimed_at timestamptz not null default now()
);
alter table public.account_sessions enable row level security;
drop policy if exists account_sessions_read_own on public.account_sessions;
create policy account_sessions_read_own on public.account_sessions for select to authenticated using (auth.uid() = user_id);
-- no insert/update policies: claim_session() writes it
grant select on public.account_sessions to authenticated;
alter table public.account_sessions replica identity full;

-- Realtime: stream changes of this table (clients subscribe to their own row; RLS applies).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'account_sessions') then
    execute 'alter publication supabase_realtime add table public.account_sessions';
  end if;
end $$;

create or replace function public.claim_session(p_session uuid, p_device text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid := auth.uid(); prev_session uuid; prev_device text; prev_at timestamptz;
begin
  if u is null then raise exception 'not signed in' using errcode = '42501'; end if;
  if p_session is null then raise exception 'missing session id'; end if;
  select session_id, device, claimed_at into prev_session, prev_device, prev_at from public.account_sessions where user_id = u;
  insert into public.account_sessions (user_id, session_id, device, claimed_at)
  values (u, p_session, left(p_device, 80), now())
  on conflict (user_id) do update set session_id = excluded.session_id, device = excluded.device, claimed_at = now();
  return jsonb_build_object('ok', true,
    'previous', case when prev_session is null or prev_session = p_session then null
                     else jsonb_build_object('device', prev_device, 'claimed_at', prev_at) end);
end $$;

-- ---------------------------------------------------------------- save_character
-- Returns {ok:true, seq, saved_at} or {ok:false, conflict:'session'|'stale'|'owner', ...}.
create or replace function public.save_character(p_id text, p_data jsonb, p_session uuid, p_base_seq bigint default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  u uuid := auth.uid();
  cl_session uuid; cl_device text; cl_at timestamptz;
  c_user uuid; c_data jsonb; c_seq bigint; c_by text; c_at timestamptz; has_row boolean;
  in_at numeric; cloud_at numeric; seq bigint; lvl int;
begin
  if u is null then raise exception 'not signed in' using errcode = '42501'; end if;
  if p_id is null or char_length(p_id) = 0 or char_length(p_id) > 64 or p_data is null or jsonb_typeof(p_data) <> 'object' then
    raise exception 'bad save';
  end if;
  if pg_column_size(p_data) > 600000 then raise exception 'save too large'; end if;

  -- 1. this tab must hold the account's claim
  select session_id, device, claimed_at into cl_session, cl_device, cl_at from public.account_sessions where user_id = u;
  if cl_session is null or cl_session is distinct from p_session then
    return jsonb_build_object('ok', false, 'conflict', 'session', 'device', cl_device, 'claimed_at', cl_at);
  end if;

  -- 2. the save must continue the cloud copy and not be older than it
  select user_id, data, save_seq, saved_by, updated_at into c_user, c_data, c_seq, c_by, c_at
    from public.characters where id = p_id for update;
  has_row := found;
  if has_row then
    if c_user <> u then return jsonb_build_object('ok', false, 'conflict', 'owner'); end if;
    in_at := public._num(p_data->>'savedAt');
    cloud_at := public._num(c_data->>'savedAt');
    if (p_base_seq is not null and p_base_seq <> coalesce(c_seq, 0))
       or (in_at is not null and cloud_at is not null and in_at < cloud_at) then
      return jsonb_build_object('ok', false, 'conflict', 'stale', 'seq', coalesce(c_seq, 0), 'saved_by', c_by,
                                'updated_at', c_at, 'cloud_saved_at', cloud_at);
    end if;
  end if;

  seq := coalesce(c_seq, 0) + 1;
  lvl := greatest(1, least(9999, coalesce(round(public._num(p_data->>'level'))::int, 1)));
  p_data := p_data || jsonb_build_object('id', p_id, 'saveSeq', seq, 'savedBy', coalesce(cl_device, ''));
  insert into public.characters (id, user_id, name, cls, level, data, updated_at, save_seq, saved_by)
  values (p_id, u, left(coalesce(p_data->>'name', '?'), 40), left(coalesce(p_data->>'cls', '?'), 16), lvl, p_data, now(), seq, cl_device)
  on conflict (id) do update set name = excluded.name, cls = excluded.cls, level = excluded.level, data = excluded.data,
                                 updated_at = now(), save_seq = excluded.save_seq, saved_by = excluded.saved_by;
  return jsonb_build_object('ok', true, 'seq', seq, 'saved_at', now());
end $$;

-- ---------------------------------------------------------------- guard against direct writes
-- Not SECURITY DEFINER on purpose: current_user is the API role for REST writes, and the function
-- owner (postgres) inside save_character / admin_restore, which are allowed.
create or replace function public.characters_guard_trg() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user in ('authenticated', 'anon')
     and exists (select 1 from public.account_sessions s where s.user_id = new.user_id) then
    raise exception 'This game version is out of date: reload the page to keep saving.' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists characters_guard on public.characters;
create trigger characters_guard before insert or update on public.characters
  for each row execute function public.characters_guard_trg();

-- ---------------------------------------------------------------- admin_restore (v2) + save_seq bump
-- The bump makes the player's running game get a 'stale' conflict, so it reloads the restored save.
create or replace function public.admin_restore(p_char text, p_version bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare h public.character_history; d jsonb; ms bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint; seq bigint;
begin
  perform public._staff_check();
  select * into h from public.character_history where id = p_version and char_id = p_char;
  if not found then raise exception 'version not found'; end if;
  insert into public.character_history (char_id, user_id, name, cls, level, data, reason)
  select c.id, c.user_id, c.name, c.cls, c.level, c.data, 'before restore' from public.characters c where c.id = p_char;
  seq := coalesce((select save_seq from public.characters where id = p_char), 0) + 1;
  d := h.data || jsonb_build_object('savedAt', ms, 'saveSeq', seq, 'savedBy', 'support restore');
  insert into public.characters (id, user_id, name, cls, level, data, updated_at, save_seq, saved_by)
  values (p_char, h.user_id, coalesce(h.name, d->>'name', '?'), coalesce(h.cls, d->>'cls', '?'), coalesce(h.level, 1), d, now(), seq, 'support restore')
  on conflict (id) do update set data = excluded.data, level = excluded.level, name = excluded.name,
                                 cls = excluded.cls, updated_at = now(), save_seq = excluded.save_seq, saved_by = excluded.saved_by;
  insert into public.admin_actions (admin_id, action, target_user, target_char, detail)
  values (auth.uid(), 'restore', h.user_id, p_char, jsonb_build_object('version', p_version, 'from', h.saved_at, 'level', h.level));
  return jsonb_build_object('ok', true, 'savedAt', ms, 'seq', seq);
end $$;

-- ---------------------------------------------------------------- grants
revoke all on function public.claim_session(uuid, text) from public, anon;
revoke all on function public.save_character(text, jsonb, uuid, bigint) from public, anon;
revoke all on function public.admin_restore(text, bigint) from public, anon;
grant execute on function public.claim_session(uuid, text) to authenticated;
grant execute on function public.save_character(text, jsonb, uuid, bigint) to authenticated;
grant execute on function public.admin_restore(text, bigint) to authenticated;
revoke all on function public.characters_guard_trg() from public, anon, authenticated;

notify pgrst, 'reload schema';
