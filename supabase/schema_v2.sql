-- Embervale Online · schema v2: real accounts, profiles & roles, save history, telemetry,
-- bug reports, live tuning knobs and the admin portal RPCs.
-- Postgres 15 / Supabase. Idempotent: safe to run more than once, and safe on the live project
-- that already has public.characters (with RLS policy "own characters") from schema.sql.
-- Run it in Supabase -> SQL Editor (as the default postgres role).

create extension if not exists pgcrypto with schema extensions;

-- =====================================================================
-- 1. PROFILES & ROLES
-- =====================================================================
create table if not exists public.profiles (
  user_id      uuid primary key references auth.users(id) on delete cascade,
  email        text,
  display_name text check (display_name is null or char_length(display_name) <= 40),
  role         text not null default 'player' check (role in ('player','mod','owner')),
  must_reset   boolean not null default false,          -- set by admin_set_temp_password
  created_at   timestamptz not null default now(),
  last_seen    timestamptz
);
alter table public.profiles add column if not exists must_reset boolean not null default false;
create index if not exists profiles_email_idx on public.profiles (lower(email));
alter table public.profiles enable row level security;
drop policy if exists profiles_read_own on public.profiles;
create policy profiles_read_own on public.profiles for select to authenticated using (auth.uid() = user_id);
-- No insert/update/delete policies: profiles change only through the functions below
-- (so a player can never promote themselves).

-- The owner account, by email. Change it here if the owner ever changes address.
create or replace function public.owner_email() returns text
language sql immutable as $$ select 'evengarcia8@gmail.com'::text $$;

-- New auth user -> profile row (owner email gets the owner role). Never blocks a sign-up.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  begin
    insert into public.profiles (user_id, email, display_name, role)
    values (new.id, new.email,
            nullif(left(coalesce(new.raw_user_meta_data->>'display_name', ''), 40), ''),
            case when lower(coalesce(new.email, '')) = public.owner_email() then 'owner' else 'player' end)
    on conflict (user_id) do update
      set email = excluded.email,
          role  = case when excluded.role = 'owner' then 'owner' else public.profiles.role end;
  exception when others then
    raise warning 'handle_new_user: %', sqlerrm;
  end;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Email changed (after the user confirms the new address) -> keep profile in sync.
create or replace function public.handle_user_email_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  begin
    update public.profiles
       set email = new.email,
           role  = case when lower(coalesce(new.email, '')) = public.owner_email() then 'owner' else role end
     where user_id = new.id;
    if not found then
      insert into public.profiles (user_id, email, role)
      values (new.id, new.email, case when lower(coalesce(new.email, '')) = public.owner_email() then 'owner' else 'player' end)
      on conflict (user_id) do nothing;
    end if;
  exception when others then
    raise warning 'handle_user_email_change: %', sqlerrm;
  end;
  return new;
end $$;
drop trigger if exists on_auth_user_email_changed on auth.users;
create trigger on_auth_user_email_changed after update of email on auth.users
  for each row when (old.email is distinct from new.email)
  execute function public.handle_user_email_change();

-- Backfill profiles for users that already exist (old anonymous users included, harmless).
insert into public.profiles (user_id, email, created_at)
select u.id, u.email, u.created_at from auth.users u
on conflict (user_id) do update set email = excluded.email;
update public.profiles set role = 'owner' where lower(coalesce(email, '')) = public.owner_email() and role <> 'owner';

-- Caller's effective role. Staff roles only count once the email is confirmed.
create or replace function public.my_role() returns text
language sql stable security definer set search_path = public as $$
  select coalesce((
    select p.role from public.profiles p join auth.users u on u.id = p.user_id
     where p.user_id = auth.uid() and (p.role = 'player' or u.email_confirmed_at is not null)
  ), 'player')
$$;
create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select public.my_role() in ('owner', 'mod')
$$;
-- Raises unless the caller is owner/mod; returns the role.
create or replace function public._staff_check() returns text
language plpgsql security definer set search_path = public as $$
declare r text := public.my_role();
begin
  if r not in ('owner', 'mod') then raise exception 'not allowed' using errcode = '42501'; end if;
  return r;
end $$;

-- Lenient text -> numeric (telemetry is client-written; never let one bad value break a dashboard).
create or replace function public._num(t text) returns numeric
language plpgsql immutable as $$
begin
  return t::numeric;
exception when others then
  return null;
end $$;

-- Staff action log (who reset/restored what).
create table if not exists public.admin_actions (
  id          bigserial primary key,
  at          timestamptz not null default now(),
  admin_id    uuid,
  action      text not null,
  target_user uuid,
  target_char text,
  detail      jsonb not null default '{}'::jsonb
);
create index if not exists admin_actions_target_idx on public.admin_actions (target_user, at desc);
alter table public.admin_actions enable row level security;   -- no policies: RPC only

-- =====================================================================
-- 2. PLAYER-SIDE RPCs
-- =====================================================================
create or replace function public.whoami() returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid := auth.uid(); r jsonb;
begin
  if u is null then return jsonb_build_object('user_id', null, 'role', 'player'); end if;
  select jsonb_build_object('user_id', u, 'email', p.email, 'display_name', p.display_name,
                            'role', public.my_role(), 'must_reset', coalesce(p.must_reset, false))
    into r from public.profiles p where p.user_id = u;
  return coalesce(r, jsonb_build_object('user_id', u, 'role', 'player', 'must_reset', false));
end $$;

create or replace function public.touch() returns void
language sql security definer set search_path = public as $$
  update public.profiles set last_seen = now() where user_id = auth.uid();
$$;

create or replace function public.clear_must_reset() returns void
language sql security definer set search_path = public as $$
  update public.profiles set must_reset = false where user_id = auth.uid();
$$;

create or replace function public.set_display_name(p_name text) returns void
language sql security definer set search_path = public as $$
  update public.profiles set display_name = nullif(left(trim(coalesce(p_name, '')), 40), '') where user_id = auth.uid();
$$;

-- =====================================================================
-- 3. CHARACTERS: SAVE HISTORY (server-side, last 20 versions per hero)
-- =====================================================================
create table if not exists public.character_history (
  id        bigserial primary key,
  char_id   text not null,                 -- no FK: history outlives a deleted hero, so it can be restored
  user_id   uuid not null references auth.users(id) on delete cascade,
  name      text,
  cls       text,
  level     int,
  data      jsonb not null,
  saved_at  timestamptz not null default now(),
  reason    text not null default 'auto'   -- auto | deleted | before restore
);
create index if not exists character_history_char_idx on public.character_history (char_id, saved_at desc);
create index if not exists character_history_user_idx on public.character_history (user_id);
alter table public.character_history enable row level security;   -- no policies: admins via RPC

create index if not exists characters_updated_idx on public.characters (updated_at desc);

-- Keep a copy at most every 10 minutes (or 2 minutes after a level change), plus one on delete.
create or replace function public.characters_history_trg() returns trigger
language plpgsql security definer set search_path = public as $$
declare last_at timestamptz; last_lv int;
begin
  if tg_op = 'DELETE' then
    insert into public.character_history (char_id, user_id, name, cls, level, data, reason)
    values (old.id, old.user_id, old.name, old.cls, old.level, old.data, 'deleted');
    return old;
  end if;
  if tg_op = 'UPDATE' and new.data is not distinct from old.data then return new; end if;
  select h.saved_at, h.level into last_at, last_lv
    from public.character_history h where h.char_id = new.id order by h.saved_at desc, h.id desc limit 1;
  if last_at is null
     or last_at < now() - interval '10 minutes'
     or (coalesce(last_lv, -1) <> new.level and last_at < now() - interval '2 minutes') then
    insert into public.character_history (char_id, user_id, name, cls, level, data, reason)
    values (new.id, new.user_id, new.name, new.cls, new.level, new.data, 'auto');
    delete from public.character_history
     where char_id = new.id
       and id not in (select id from public.character_history where char_id = new.id order by saved_at desc, id desc limit 20);
  end if;
  return new;
end $$;
drop trigger if exists characters_history on public.characters;
create trigger characters_history after insert or update or delete on public.characters
  for each row execute function public.characters_history_trg();

-- =====================================================================
-- 4. TELEMETRY EVENTS
-- =====================================================================
create table if not exists public.events (
  id        bigserial primary key,
  at        timestamptz not null default now(),
  user_id   uuid not null default auth.uid() references auth.users(id) on delete cascade,
  type      text not null check (char_length(type) between 1 and 32),
  char_id   text check (char_id is null or char_length(char_id) <= 64),
  char_name text check (char_name is null or char_length(char_name) <= 40),
  level     int,
  cls       text check (cls is null or char_length(cls) <= 16),
  zone      text check (zone is null or char_length(zone) <= 32),
  ver       text check (ver is null or char_length(ver) <= 32),
  data      jsonb not null default '{}'::jsonb check (pg_column_size(data) < 4096)
);
create index if not exists events_at_idx on public.events (at);
create index if not exists events_type_at_idx on public.events (type, at);
create index if not exists events_user_at_idx on public.events (user_id, at desc);
create index if not exists events_char_idx on public.events (char_id);
alter table public.events enable row level security;
drop policy if exists events_insert_own on public.events;
create policy events_insert_own on public.events for insert to authenticated with check (user_id = auth.uid());
grant insert on public.events to authenticated;
grant usage, select on sequence public.events_id_seq to authenticated;

-- =====================================================================
-- 5. BUG REPORTS
-- =====================================================================
create table if not exists public.bug_reports (
  id         bigserial primary key,
  at         timestamptz not null default now(),
  user_id    uuid default auth.uid() references auth.users(id) on delete set null,
  text       text not null check (char_length(text) between 1 and 4000),
  context    jsonb not null default '{}'::jsonb check (pg_column_size(context) < 32768),
  status     text not null default 'open' check (status in ('open','triaged','fixed','wontfix')),
  admin_note text,
  updated_at timestamptz,
  updated_by uuid
);
create index if not exists bug_reports_status_idx on public.bug_reports (status, at desc);
alter table public.bug_reports enable row level security;
drop policy if exists bugs_insert_own on public.bug_reports;
create policy bugs_insert_own on public.bug_reports for insert to authenticated
  with check (user_id = auth.uid() and status = 'open' and admin_note is null and updated_by is null);
drop policy if exists bugs_read_own on public.bug_reports;
create policy bugs_read_own on public.bug_reports for select to authenticated using (user_id = auth.uid());
grant select, insert on public.bug_reports to authenticated;
grant usage, select on sequence public.bug_reports_id_seq to authenticated;

-- =====================================================================
-- 6. LIVE TUNING KNOBS (everyone reads, staff writes through set_knob)
-- =====================================================================
create table if not exists public.game_knobs (
  key         text primary key check (char_length(key) <= 40),
  value       double precision not null,
  description text,
  updated_at  timestamptz not null default now(),
  updated_by  uuid
);
alter table public.game_knobs enable row level security;
drop policy if exists knobs_read on public.game_knobs;
create policy knobs_read on public.game_knobs for select using (true);
grant select on public.game_knobs to anon, authenticated;
insert into public.game_knobs (key, value, description) values
  ('xpMult',          1, 'Multiplies all XP gained. 1 = normal, 2 = double XP weekend.'),
  ('goldMult',        1, 'Multiplies gold dropped and rewarded.'),
  ('dropMult',        1, 'Multiplies item drop chances (gear, set pieces, jewels).'),
  ('bossRespawnMult', 1, 'Multiplies boss respawn timers. 0.5 = bosses come back twice as fast.')
on conflict (key) do nothing;

create or replace function public.set_knob(p_key text, p_value double precision, p_desc text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._staff_check();
  if p_key is null or p_key !~ '^[A-Za-z][A-Za-z0-9_]{0,39}$' then raise exception 'bad knob name'; end if;
  if p_value is null then
    delete from public.game_knobs where key = p_key;
  else
    if p_value < 0 or p_value > 1000 or p_value = 'NaN'::double precision then raise exception 'value out of range (0..1000)'; end if;
    insert into public.game_knobs (key, value, description, updated_at, updated_by)
    values (p_key, p_value, p_desc, now(), auth.uid())
    on conflict (key) do update set value = excluded.value,
      description = coalesce(excluded.description, public.game_knobs.description),
      updated_at = now(), updated_by = auth.uid();
  end if;
  insert into public.admin_actions (admin_id, action, detail)
  values (auth.uid(), 'set_knob', jsonb_build_object('key', p_key, 'value', p_value));
end $$;

-- =====================================================================
-- 7. ADMIN RPCs (owner / mod)
-- =====================================================================
create or replace function public.admin_players(p_search text default '', p_anon boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare q text := lower(trim(coalesce(p_search, ''))); r jsonb;
begin
  perform public._staff_check();
  select coalesce(jsonb_agg(s.x order by s.sort_at desc nulls last), '[]'::jsonb) into r from (
    select jsonb_build_object(
             'user_id', u.id, 'email', u.email, 'role', coalesce(p.role, 'player'), 'display_name', p.display_name,
             'created_at', u.created_at, 'last_sign_in', u.last_sign_in_at, 'last_seen', p.last_seen,
             'confirmed', u.email_confirmed_at is not null, 'anon', coalesce(u.is_anonymous, false),
             'must_reset', coalesce(p.must_reset, false),
             'heroes', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'cls', c.cls, 'level', c.level) order by c.level desc)
                                   from public.characters c where c.user_id = u.id), '[]'::jsonb)) as x,
           greatest(u.last_sign_in_at, p.last_seen) as sort_at
      from auth.users u left join public.profiles p on p.user_id = u.id
     where (p_anon or not coalesce(u.is_anonymous, false))
       and (q = ''
            or lower(coalesce(u.email, '')) like '%' || q || '%'
            or lower(coalesce(p.display_name, '')) like '%' || q || '%'
            or u.id::text like q || '%'
            or exists (select 1 from public.characters c where c.user_id = u.id and lower(c.name) like '%' || q || '%'))
     order by greatest(u.last_sign_in_at, p.last_seen) desc nulls last
     limit 300) s;
  return r;
end $$;

create or replace function public.admin_player(p_user uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  perform public._staff_check();
  select jsonb_build_object(
    'user_id', u.id, 'email', u.email, 'role', coalesce(p.role, 'player'), 'display_name', p.display_name,
    'must_reset', coalesce(p.must_reset, false), 'anon', coalesce(u.is_anonymous, false),
    'created_at', u.created_at, 'last_sign_in', u.last_sign_in_at, 'last_seen', p.last_seen,
    'confirmed', u.email_confirmed_at is not null, 'confirmed_at', u.email_confirmed_at,
    'characters', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', c.id, 'name', c.name, 'cls', c.cls, 'level', c.level,
               'zone', c.data->>'zone', 'gold', c.data->'gold', 'kills', c.data->'kills', 'deaths', c.data->'deaths',
               'honor', c.data->'honor', 'playtime_min', round(coalesce(public._num(c.data->>'playSec'), 0) / 60),
               'created', c.data->'created', 'saved_at', c.data->'savedAt',
               'updated_at', c.updated_at, 'kb', round(pg_column_size(c.data) / 1024.0, 1)) order by c.updated_at desc)
        from public.characters c where c.user_id = u.id), '[]'::jsonb),
    'deleted', coalesce((
      select jsonb_agg(jsonb_build_object('id', d.char_id, 'name', d.name, 'cls', d.cls, 'level', d.level, 'saved_at', d.saved_at))
        from (select distinct on (h.char_id) h.char_id, h.name, h.cls, h.level, h.saved_at
                from public.character_history h
               where h.user_id = u.id and not exists (select 1 from public.characters c where c.id = h.char_id)
               order by h.char_id, h.saved_at desc) d), '[]'::jsonb),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object('at', e.at, 'type', e.type, 'char_name', e.char_name, 'level', e.level,
                                          'cls', e.cls, 'zone', e.zone, 'data', e.data) order by e.at desc)
        from (select * from public.events where user_id = u.id order by at desc limit 60) e), '[]'::jsonb),
    'bugs', (select count(*) from public.bug_reports b where b.user_id = u.id),
    'actions', coalesce((
      select jsonb_agg(jsonb_build_object('at', a.at, 'action', a.action, 'by', ap.email, 'char', a.target_char, 'detail', a.detail) order by a.at desc)
        from (select * from public.admin_actions where target_user = u.id order by at desc limit 20) a
        left join public.profiles ap on ap.user_id = a.admin_id), '[]'::jsonb)
  ) into r
  from auth.users u left join public.profiles p on p.user_id = u.id
  where u.id = p_user;
  if r is null then raise exception 'no such player'; end if;
  return r;
end $$;

-- Current save (p_version null) or one history version, as JSON.
create or replace function public.admin_get_save(p_char text, p_version bigint default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d jsonb;
begin
  perform public._staff_check();
  if p_version is null then
    select data into d from public.characters where id = p_char;
  else
    select data into d from public.character_history where id = p_version and char_id = p_char;
  end if;
  return d;
end $$;

create or replace function public.admin_history(p_char text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public._staff_check();
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', h.id, 'saved_at', h.saved_at, 'level', h.level, 'name', h.name,
                                        'reason', h.reason, 'gold', h.data->'gold', 'zone', h.data->>'zone',
                                        'kb', round(pg_column_size(h.data) / 1024.0, 1)) order by h.saved_at desc, h.id desc)
      from public.character_history h where h.char_id = p_char), '[]'::jsonb);
end $$;

-- Restore a history version. The current save is kept in history first. savedAt is bumped so
-- the restored copy wins the "newest savedAt" merge the next time the player loads the game.
create or replace function public.admin_restore(p_char text, p_version bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare h public.character_history; d jsonb; ms bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint;
begin
  perform public._staff_check();
  select * into h from public.character_history where id = p_version and char_id = p_char;
  if not found then raise exception 'version not found'; end if;
  insert into public.character_history (char_id, user_id, name, cls, level, data, reason)
  select c.id, c.user_id, c.name, c.cls, c.level, c.data, 'before restore' from public.characters c where c.id = p_char;
  d := jsonb_set(h.data, '{savedAt}', to_jsonb(ms));
  insert into public.characters (id, user_id, name, cls, level, data, updated_at)
  values (p_char, h.user_id, coalesce(h.name, d->>'name', '?'), coalesce(h.cls, d->>'cls', '?'), coalesce(h.level, 1), d, now())
  on conflict (id) do update set data = excluded.data, level = excluded.level, name = excluded.name,
                                 cls = excluded.cls, updated_at = now();
  insert into public.admin_actions (admin_id, action, target_user, target_char, detail)
  values (auth.uid(), 'restore', h.user_id, p_char, jsonb_build_object('version', p_version, 'from', h.saved_at, 'level', h.level));
  return jsonb_build_object('ok', true, 'savedAt', ms);
end $$;

-- Generate and set a temporary password; signs the player out everywhere and marks must_reset
-- (the game asks them to choose a new password after signing in with it). Also confirms the
-- email, so a player who never got the confirmation mail can get in.
-- Owner can reset anyone; mods only players.
create or replace function public.admin_set_temp_password(p_user uuid) returns text
language plpgsql security definer set search_path = public as $$
declare me text := public._staff_check(); target_role text; pw text;
        alphabet text := 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'; b bytea; i int;
begin
  select coalesce(p.role, 'player') into target_role from auth.users u left join public.profiles p on p.user_id = u.id where u.id = p_user;
  if not found then raise exception 'no such player'; end if;
  if me <> 'owner' and target_role <> 'player' then raise exception 'only the owner can reset a mod or the owner'; end if;
  b := extensions.gen_random_bytes(12); pw := '';
  for i in 0..11 loop
    pw := pw || substr(alphabet, 1 + (get_byte(b, i) % length(alphabet)), 1);
    if i in (3, 7) then pw := pw || '-'; end if;
  end loop;
  update auth.users
     set encrypted_password = extensions.crypt(pw, extensions.gen_salt('bf')),
         email_confirmed_at = coalesce(email_confirmed_at, now()),
         updated_at = now()
   where id = p_user;
  begin delete from auth.sessions where user_id = p_user; exception when others then null; end;
  begin delete from auth.refresh_tokens where user_id = p_user::text; exception when others then null; end;
  update public.profiles set must_reset = true where user_id = p_user;
  insert into public.admin_actions (admin_id, action, target_user) values (auth.uid(), 'temp_password', p_user);
  return pw;
end $$;

create or replace function public.owner_add_mod(p_email text) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid;
begin
  if public.my_role() <> 'owner' then raise exception 'not allowed' using errcode = '42501'; end if;
  select id into uid from auth.users where lower(email) = lower(trim(p_email)) limit 1;
  if uid is null then raise exception 'no account with that email (they must sign up first)'; end if;
  insert into public.profiles (user_id, email, role) values (uid, lower(trim(p_email)), 'mod')
  on conflict (user_id) do update set role = case when public.profiles.role = 'owner' then 'owner' else 'mod' end;
  insert into public.admin_actions (admin_id, action, target_user) values (auth.uid(), 'add_mod', uid);
end $$;

create or replace function public.owner_remove_mod(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.my_role() <> 'owner' then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.profiles set role = 'player' where user_id = p_user and role = 'mod';
  insert into public.admin_actions (admin_id, action, target_user) values (auth.uid(), 'remove_mod', p_user);
end $$;

-- Live stats: players, heroes by class and level band, kills/deaths, per-day series.
create or replace function public.admin_stats(p_days int default 7) returns jsonb
language plpgsql security definer set search_path = public as $$
declare since timestamptz := now() - make_interval(days => greatest(1, least(coalesce(p_days, 7), 365))); r jsonb;
begin
  perform public._staff_check();
  if random() < 0.05 then delete from public.events where at < now() - interval '180 days'; end if;  -- retention
  with real_users as (select id, created_at from auth.users where not coalesce(is_anonymous, false)),
       heroes as (select c.* from public.characters c join real_users ru on ru.id = c.user_id),
       ev as (select * from public.events where at > since)
  select jsonb_build_object(
    'since', since,
    'players', jsonb_build_object(
       'total', (select count(*) from real_users),
       'new', (select count(*) from real_users where created_at > since),
       'active', (select count(distinct user_id) from ev),
       'active_today', (select count(*) from public.profiles where last_seen > now() - interval '1 day'),
       'heroes', (select count(*) from heroes),
       'staff', (select count(*) from public.profiles where role in ('owner','mod'))),
    'classes', coalesce((select jsonb_agg(jsonb_build_object('cls', cls, 'n', n) order by n desc)
                         from (select cls, count(*) n from heroes group by cls) q), '[]'::jsonb),
    'levels', coalesce((select jsonb_agg(jsonb_build_object('band', b, 'n', n) order by b)
                        from (select ((greatest(level, 1) - 1) / 5) * 5 + 1 b, count(*) n from heroes group by 1) q), '[]'::jsonb),
    'kills', (select count(*) from ev where type = 'kill'),
    'deaths', (select count(*) from ev where type = 'death'),
    'levelups', (select count(*) from ev where type = 'levelup'),
    'deaths_zone', coalesce((select jsonb_agg(jsonb_build_object('zone', zone, 'n', n) order by n desc)
                             from (select coalesce(zone, '?') zone, count(*) n from ev where type = 'death' group by 1 order by 2 desc limit 15) q), '[]'::jsonb),
    'deaths_by', coalesce((select jsonb_agg(jsonb_build_object('by', k, 'n', n) order by n desc)
                           from (select coalesce(data->>'by', '?') k, count(*) n from ev where type = 'death' group by 1 order by 2 desc limit 15) q), '[]'::jsonb),
    'top', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'cls', cls, 'level', level, 'user_id', user_id) order by level desc, updated_at desc)
                     from (select * from heroes order by level desc, updated_at desc limit 10) q), '[]'::jsonb),
    'days', (select coalesce(jsonb_agg(jsonb_build_object(
                'd', to_char(g.day, 'YYYY-MM-DD'), 'kills', coalesce(e.kills, 0), 'deaths', coalesce(e.deaths, 0),
                'levelups', coalesce(e.lv, 0), 'active', coalesce(e.act, 0), 'new', coalesce(nu.n, 0)) order by g.day), '[]'::jsonb)
             from generate_series(date_trunc('day', since), date_trunc('day', now()), interval '1 day') as g(day)
             left join (select date_trunc('day', at) dd, count(*) filter (where type = 'kill') kills,
                               count(*) filter (where type = 'death') deaths, count(*) filter (where type = 'levelup') lv,
                               count(distinct user_id) act
                          from ev group by 1) e on e.dd = g.day
             left join (select date_trunc('day', created_at) dd, count(*) n from real_users where created_at > since group by 1) nu on nu.dd = g.day)
  ) into r;
  return r;
end $$;

-- Drops: rarity / slot / zone breakdown, and notable drops (blue set pieces, boss jewels) with who/when.
create or replace function public.admin_drops(p_days int default 7) returns jsonb
language plpgsql security definer set search_path = public as $$
declare since timestamptz := now() - make_interval(days => greatest(1, least(coalesce(p_days, 7), 365))); r jsonb;
begin
  perform public._staff_check();
  with d as (select * from public.events where type = 'drop' and at > since)
  select jsonb_build_object(
    'total', (select count(*) from d),
    'rarity', coalesce((select jsonb_object_agg(k, n) from (select coalesce(data->>'rarity', '?') k, count(*) n from d group by 1) q), '{}'::jsonb),
    'slots', coalesce((select jsonb_agg(jsonb_build_object('slot', k, 'n', n, 'blue', b) order by n desc)
                       from (select coalesce(data->>'slot', '?') k, count(*) n, count(*) filter (where data->>'rarity' = 'blue') b from d group by 1) q), '[]'::jsonb),
    'zones', coalesce((select jsonb_agg(jsonb_build_object('zone', k, 'n', n, 'blue', b) order by n desc)
                       from (select coalesce(zone, '?') k, count(*) n, count(*) filter (where data->>'rarity' = 'blue') b from d group by 1) q), '[]'::jsonb),
    'sets', coalesce((select jsonb_agg(jsonb_build_object('set', k, 'n', n) order by n desc)
                      from (select data->>'set' k, count(*) n from d where data->>'set' is not null group by 1) q), '[]'::jsonb),
    'days', coalesce((select jsonb_agg(jsonb_build_object('d', to_char(dd, 'YYYY-MM-DD'), 'n', n, 'blue', b) order by dd)
                      from (select date_trunc('day', at) dd, count(*) n, count(*) filter (where data->>'rarity' = 'blue') b from d group by 1) q), '[]'::jsonb),
    'notable', coalesce((select jsonb_agg(jsonb_build_object(
                  'at', x.at, 'name', x.data->>'name', 'rarity', x.data->>'rarity', 'slot', x.data->>'slot',
                  'set', x.data->>'set', 'jewel', coalesce(x.data->>'jewel' = 'true', false), 'boss', x.data->>'boss',
                  'zone', x.zone, 'char_name', x.char_name, 'level', x.level, 'cls', x.cls,
                  'user_id', x.user_id, 'email', p.email) order by x.at desc)
               from (select * from d where data->>'rarity' = 'blue' or data ? 'set' or data->>'jewel' = 'true'
                     order by at desc limit 150) x
               left join public.profiles p on p.user_id = x.user_id), '[]'::jsonb)
  ) into r;
  return r;
end $$;

-- Combat: boss kills & clear times, death hotspots, PvP.
create or replace function public.admin_combat(p_days int default 7) returns jsonb
language plpgsql security definer set search_path = public as $$
declare since timestamptz := now() - make_interval(days => greatest(1, least(coalesce(p_days, 7), 365))); r jsonb;
begin
  perform public._staff_check();
  with ev as (select * from public.events where at > since and type in ('boss', 'death', 'pvp', 'kill'))
  select jsonb_build_object(
    'bosses', coalesce((select jsonb_agg(jsonb_build_object('boss', k, 'kills', n, 'players', pl, 'avg_secs', a, 'best_secs', b, 'last', l) order by n desc)
                        from (select coalesce(data->>'boss', '?') k, count(*) n, count(distinct user_id) pl,
                                     round(avg(public._num(data->>'secs'))) a, min(public._num(data->>'secs')) b, max(at) l
                                from ev where type = 'boss' group by 1) q), '[]'::jsonb),
    'boss_recent', coalesce((select jsonb_agg(jsonb_build_object('at', x.at, 'boss', x.data->>'boss', 'secs', x.data->'secs',
                                  'char_name', x.char_name, 'level', x.level, 'cls', x.cls, 'zone', x.zone, 'email', p.email) order by x.at desc)
                             from (select * from ev where type = 'boss' order by at desc limit 40) x
                             left join public.profiles p on p.user_id = x.user_id), '[]'::jsonb),
    'deaths_zone', coalesce((select jsonb_agg(jsonb_build_object('zone', k, 'n', n, 'players', pl, 'avg_level', lv) order by n desc)
                             from (select coalesce(zone, '?') k, count(*) n, count(distinct user_id) pl, round(avg(level)) lv
                                     from ev where type = 'death' group by 1) q), '[]'::jsonb),
    'deadliest', coalesce((select jsonb_agg(jsonb_build_object('by', k, 'zone', z, 'n', n, 'avg_level', lv) order by n desc)
                           from (select coalesce(data->>'by', '?') k, max(zone) z, count(*) n, round(avg(level)) lv
                                   from ev where type = 'death' and coalesce(data->>'pvp', '') <> 'true'
                                  group by 1 order by 3 desc limit 20) q), '[]'::jsonb),
    'pvp', jsonb_build_object(
       'wins', (select count(*) from ev where type = 'pvp' and coalesce(data->>'won', 'true') <> 'false'),
       'deaths', (select count(*) from ev where type = 'death' and data->>'pvp' = 'true'),
       'top', coalesce((select jsonb_agg(jsonb_build_object('char_name', k, 'cls', c, 'level', lv, 'wins', n) order by n desc)
                        from (select char_name k, max(cls) c, max(level) lv, count(*) n from ev
                               where type = 'pvp' and coalesce(data->>'won', 'true') <> 'false' group by char_name order by 4 desc limit 10) q), '[]'::jsonb),
       'recent', coalesce((select jsonb_agg(jsonb_build_object('at', at, 'type', type, 'char_name', char_name, 'level', level, 'zone', zone, 'data', data) order by at desc)
                           from (select * from ev where type = 'pvp' or (type = 'death' and data->>'pvp' = 'true')
                                 order by at desc limit 30) q), '[]'::jsonb)),
    'days', coalesce((select jsonb_agg(jsonb_build_object('d', to_char(dd, 'YYYY-MM-DD'), 'kills', k, 'deaths', de, 'bosses', bo) order by dd)
                      from (select date_trunc('day', at) dd, count(*) filter (where type = 'kill') k,
                                   count(*) filter (where type = 'death') de, count(*) filter (where type = 'boss') bo
                              from ev group by 1) q), '[]'::jsonb)
  ) into r;
  return r;
end $$;

create or replace function public.admin_bugs(p_status text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public._staff_check();
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', b.id, 'at', b.at, 'user_id', b.user_id, 'email', p.email, 'text', b.text,
                                        'context', b.context, 'status', b.status, 'admin_note', b.admin_note,
                                        'updated_at', b.updated_at, 'updated_by', ub.email) order by b.at desc)
      from (select * from public.bug_reports where p_status is null or p_status = '' or status = p_status order by at desc limit 300) b
      left join public.profiles p on p.user_id = b.user_id
      left join public.profiles ub on ub.user_id = b.updated_by), '[]'::jsonb);
end $$;

create or replace function public.admin_update_bug(p_id bigint, p_status text, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._staff_check();
  if p_status not in ('open', 'triaged', 'fixed', 'wontfix') then raise exception 'bad status'; end if;
  update public.bug_reports set status = p_status, admin_note = left(p_note, 4000), updated_at = now(), updated_by = auth.uid()
   where id = p_id;
  if not found then raise exception 'no such bug'; end if;
end $$;

-- =====================================================================
-- 8. GRANTS
-- =====================================================================
do $$
declare f text;
begin
  foreach f in array array[
    'public.my_role()', 'public.is_staff()', 'public._staff_check()', 'public.whoami()', 'public.touch()',
    'public.clear_must_reset()', 'public.set_display_name(text)', 'public.set_knob(text,double precision,text)',
    'public.admin_players(text,boolean)', 'public.admin_player(uuid)', 'public.admin_get_save(text,bigint)',
    'public.admin_history(text)', 'public.admin_restore(text,bigint)', 'public.admin_set_temp_password(uuid)',
    'public.owner_add_mod(text)', 'public.owner_remove_mod(uuid)', 'public.admin_stats(int)', 'public.admin_drops(int)',
    'public.admin_combat(int)', 'public.admin_bugs(text)', 'public.admin_update_bug(bigint,text,text)']
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  -- trigger functions are not callable through the API
  execute 'revoke all on function public.handle_new_user() from public, anon, authenticated';
  execute 'revoke all on function public.handle_user_email_change() from public, anon, authenticated';
  execute 'revoke all on function public.characters_history_trg() from public, anon, authenticated';
end $$;

notify pgrst, 'reload schema';
