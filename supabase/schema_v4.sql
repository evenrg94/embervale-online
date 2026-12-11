-- Embervale Online · schema v4 (v0.10.0): Warfront honor per PvP bracket + weekly / all-time leaderboards.
-- Requires schema.sql, schema_v2.sql and schema_v3.sql. Idempotent. Postgres 15 / Supabase.
--
-- Brackets: 1 = Lv 1–9, 2 = Lv 10–17, 3 = Lv 18–25, 4 = Lv 26–35.
-- Weeks are ISO weeks in UTC ("2026-W50"), so the weekly board resets Monday 00:00 UTC by itself (no cron).
-- Honor here is the leaderboard score. It is separate from the hero's spendable honor in the save (s.honor).
-- Writes only through submit_honor(), which checks: the hero belongs to the caller, the caller's tab holds the
-- account claim (v3), the hero's level fits the bracket, and the caps below (tunable in game_knobs).

-- ---------------------------------------------------------------- tables
create table if not exists public.honor_totals (
  char_id    text not null,
  bracket    smallint not null check (bracket between 1 and 4),
  user_id    uuid not null references auth.users(id) on delete cascade,
  honor      bigint not null default 0 check (honor >= 0),
  matches    int not null default 0,
  updated_at timestamptz not null default now(),
  primary key (char_id, bracket)
);
create index if not exists honor_totals_board_idx on public.honor_totals (bracket, honor desc);
create index if not exists honor_totals_user_idx on public.honor_totals (user_id);

create table if not exists public.honor_weekly (
  char_id    text not null,
  bracket    smallint not null check (bracket between 1 and 4),
  week_key   text not null,
  user_id    uuid not null references auth.users(id) on delete cascade,
  honor      bigint not null default 0 check (honor >= 0),
  matches    int not null default 0,
  updated_at timestamptz not null default now(),
  primary key (char_id, bracket, week_key)
);
create index if not exists honor_weekly_board_idx on public.honor_weekly (week_key, bracket, honor desc);

create table if not exists public.honor_log (
  id       bigserial primary key,
  at       timestamptz not null default now(),
  user_id  uuid not null references auth.users(id) on delete cascade,
  char_id  text not null,
  bracket  smallint not null,
  amount   int not null,
  asked    int not null,                    -- what the client asked for (before capping)
  match    jsonb not null default '{}'::jsonb check (pg_column_size(match) < 4096)
);
create index if not exists honor_log_user_at_idx on public.honor_log (user_id, at desc);
create index if not exists honor_log_char_idx on public.honor_log (char_id, at desc);

alter table public.honor_totals enable row level security;
alter table public.honor_weekly enable row level security;
alter table public.honor_log enable row level security;
drop policy if exists honor_totals_read_own on public.honor_totals;
create policy honor_totals_read_own on public.honor_totals for select to authenticated using (auth.uid() = user_id);
drop policy if exists honor_weekly_read_own on public.honor_weekly;
create policy honor_weekly_read_own on public.honor_weekly for select to authenticated using (auth.uid() = user_id);
-- honor_log: no policies (staff via RPC). No insert/update policies anywhere: submit_honor() writes.
grant select on public.honor_totals, public.honor_weekly to authenticated;

-- caps (staff can change them in the admin portal Tuning tab)
insert into public.game_knobs (key, value, description) values
  ('honorMaxPerMatch',      150,  'Most leaderboard honor one Warfront match can award (larger submissions are capped).'),
  ('honorMatchesPerMinute', 4,    'Most honor submissions per account per minute (more are refused).'),
  ('honorPerHour',          2500, 'Most leaderboard honor per account per hour (the rest is refused).')
on conflict (key) do nothing;

-- ---------------------------------------------------------------- helpers
create or replace function public.honor_week_key(t timestamptz default now()) returns text
language sql stable as $$ select to_char(t at time zone 'UTC', 'IYYY-"W"IW') $$;

create or replace function public.honor_bracket_of(p_level int) returns smallint
language sql immutable as $$
  select case when p_level <= 9 then 1 when p_level <= 17 then 2 when p_level <= 25 then 3 else 4 end::smallint
$$;

-- Rank title from a hero's all-time honor in a bracket. Keep in step with Net.HONOR_RANKS in js/net.js.
create or replace function public.honor_rank(p_honor bigint) returns text
language sql immutable as $$
  select case when p_honor >= 7500 then 'Warlord' when p_honor >= 3000 then 'Champion' when p_honor >= 1200 then 'Warden'
              when p_honor >= 400 then 'Vanguard' when p_honor >= 100 then 'Skirmisher' else 'Recruit' end
$$;

create or replace function public._knob(p_key text, p_default double precision) returns double precision
language sql stable security definer set search_path = public as $$
  select coalesce((select value from public.game_knobs where key = p_key), p_default)
$$;

-- ---------------------------------------------------------------- submit_honor
-- Returns {ok:true, awarded, capped, total, weekly, rank, week} or {ok:false, error:'...'}.
create or replace function public.submit_honor(p_char text, p_bracket int, p_amount int, p_match jsonb default '{}'::jsonb, p_session uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  u uuid := auth.uid(); c_user uuid; c_level int; cl_session uuid;
  wk text := public.honor_week_key(); cap int; per_min int; per_hour int;
  n_min int; sum_hour bigint; amt int; tot bigint; wkly bigint;
begin
  if u is null then return jsonb_build_object('ok', false, 'error', 'not signed in'); end if;
  if p_bracket is null or p_bracket not between 1 and 4 then return jsonb_build_object('ok', false, 'error', 'bad bracket'); end if;
  if p_amount is null or p_amount <= 0 then return jsonb_build_object('ok', false, 'error', 'bad amount'); end if;
  if p_match is not null and (jsonb_typeof(p_match) <> 'object' or pg_column_size(p_match) >= 4000) then p_match := '{}'::jsonb; end if;

  select user_id, level into c_user, c_level from public.characters where id = p_char;
  if c_user is null or c_user <> u then return jsonb_build_object('ok', false, 'error', 'not your hero'); end if;

  select session_id into cl_session from public.account_sessions where user_id = u;
  if cl_session is null or cl_session is distinct from p_session then return jsonb_build_object('ok', false, 'error', 'session'); end if;

  -- level must fit the bracket (one level of slack: a hero can level up during the match before its save lands)
  if public.honor_bracket_of(c_level) <> p_bracket and public.honor_bracket_of(greatest(1, c_level - 1)) <> p_bracket then
    return jsonb_build_object('ok', false, 'error', 'level not in bracket', 'level', c_level);
  end if;

  cap      := greatest(1, public._knob('honorMaxPerMatch', 150)::int);
  per_min  := greatest(1, public._knob('honorMatchesPerMinute', 4)::int);
  per_hour := greatest(1, public._knob('honorPerHour', 2500)::int);

  perform pg_advisory_xact_lock(hashtext('honor:' || u::text));   -- serialize one account's submissions
  select count(*) into n_min from public.honor_log where user_id = u and at > now() - interval '1 minute';
  if n_min >= per_min then return jsonb_build_object('ok', false, 'error', 'rate', 'retry_in', 60); end if;
  select coalesce(sum(amount), 0) into sum_hour from public.honor_log where user_id = u and at > now() - interval '1 hour';
  amt := least(p_amount, cap, per_hour - sum_hour)::int;
  if amt <= 0 then return jsonb_build_object('ok', false, 'error', 'hourly cap'); end if;

  insert into public.honor_log (user_id, char_id, bracket, amount, asked, match) values (u, p_char, p_bracket, amt, p_amount, coalesce(p_match, '{}'::jsonb));
  insert into public.honor_totals (char_id, bracket, user_id, honor, matches, updated_at) values (p_char, p_bracket, u, amt, 1, now())
  on conflict (char_id, bracket) do update set honor = public.honor_totals.honor + excluded.honor, matches = public.honor_totals.matches + 1, updated_at = now()
  returning honor into tot;
  insert into public.honor_weekly (char_id, bracket, week_key, user_id, honor, matches, updated_at) values (p_char, p_bracket, wk, u, amt, 1, now())
  on conflict (char_id, bracket, week_key) do update set honor = public.honor_weekly.honor + excluded.honor, matches = public.honor_weekly.matches + 1, updated_at = now()
  returning honor into wkly;
  if random() < 0.01 then delete from public.honor_log where at < now() - interval '90 days'; end if;
  return jsonb_build_object('ok', true, 'awarded', amt, 'capped', amt < p_amount, 'total', tot, 'weekly', wkly,
                            'rank', public.honor_rank(tot), 'week', wk, 'bracket', p_bracket);
end $$;

-- ---------------------------------------------------------------- leaderboards
-- p_period: 'week' (this week), 'lastweek', 'all'. Public (anon too): no emails or user ids, only heroes.
-- Returns {bracket, period, week, rows:[{rank, char_id, name, cls, level, honor, matches, title}], me:[same, caller's heroes]}.
create or replace function public.honor_leaderboard(p_bracket int, p_period text default 'week', p_limit int default 50) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare wk text; lim int := greatest(1, least(coalesce(p_limit, 50), 200)); r jsonb; u uuid := auth.uid();
begin
  if p_bracket is null or p_bracket not between 1 and 4 then raise exception 'bad bracket'; end if;
  wk := case when p_period = 'lastweek' then public.honor_week_key(now() - interval '7 days') else public.honor_week_key() end;
  with base as (
    select h.char_id, h.honor, h.matches, h.user_id from public.honor_totals h where p_period = 'all' and h.bracket = p_bracket and h.honor > 0
    union all
    select w.char_id, w.honor, w.matches, w.user_id from public.honor_weekly w where p_period <> 'all' and w.bracket = p_bracket and w.week_key = wk and w.honor > 0
  ), ranked as (
    select rank() over (order by b.honor desc) as rnk, b.*, c.name, c.cls, c.level,
           coalesce((select t.honor from public.honor_totals t where t.char_id = b.char_id and t.bracket = p_bracket), 0) as alltime
      from base b join public.characters c on c.id = b.char_id
  )
  select jsonb_build_object('bracket', p_bracket, 'period', coalesce(p_period, 'week'), 'week', wk,
    'rows', coalesce((select jsonb_agg(jsonb_build_object('rank', rnk, 'char_id', char_id, 'name', name, 'cls', cls, 'level', level,
                       'honor', honor, 'matches', matches, 'title', public.honor_rank(alltime)) order by rnk, name)
                      from (select * from ranked order by rnk, name limit lim) q), '[]'::jsonb),
    'me', coalesce((select jsonb_agg(jsonb_build_object('rank', rnk, 'char_id', char_id, 'name', name, 'cls', cls, 'level', level,
                       'honor', honor, 'matches', matches, 'title', public.honor_rank(alltime)) order by rnk)
                    from ranked where u is not null and user_id = u), '[]'::jsonb))
  into r;
  return r;
end $$;

-- A hero's honor in every bracket (for the hero sheet / rank badge). Own heroes only.
create or replace function public.my_honor(p_char text default null) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('char_id', t.char_id, 'bracket', t.bracket, 'honor', t.honor, 'matches', t.matches,
           'title', public.honor_rank(t.honor),
           'weekly', coalesce((select w.honor from public.honor_weekly w where w.char_id = t.char_id and w.bracket = t.bracket and w.week_key = public.honor_week_key()), 0))
           order by t.char_id, t.bracket), '[]'::jsonb)
    from public.honor_totals t where t.user_id = auth.uid() and (p_char is null or t.char_id = p_char)
$$;

-- ---------------------------------------------------------------- admin
-- Same board with player emails, plus the latest submissions (to spot abuse).
create or replace function public.admin_honor_board(p_bracket int, p_period text default 'week', p_limit int default 100) returns jsonb
language plpgsql security definer set search_path = public as $$
declare b jsonb; wk text;
begin
  perform public._staff_check();
  b := public.honor_leaderboard(p_bracket, p_period, p_limit);
  wk := b->>'week';
  return b || jsonb_build_object(
    'rows', coalesce((select jsonb_agg(x || jsonb_build_object('user_id', c.user_id, 'email', p.email) order by (x->>'rank')::int, x->>'name')
                      from jsonb_array_elements(b->'rows') x
                      join public.characters c on c.id = x->>'char_id' left join public.profiles p on p.user_id = c.user_id), '[]'::jsonb),
    'recent', coalesce((select jsonb_agg(jsonb_build_object('at', l.at, 'char_id', l.char_id, 'name', c.name, 'level', c.level, 'email', p.email,
                         'amount', l.amount, 'asked', l.asked, 'match', l.match) order by l.at desc)
                        from (select * from public.honor_log where bracket = p_bracket order by at desc limit 60) l
                        left join public.characters c on c.id = l.char_id left join public.profiles p on p.user_id = l.user_id), '[]'::jsonb),
    'caps', jsonb_build_object('honorMaxPerMatch', public._knob('honorMaxPerMatch', 150), 'honorMatchesPerMinute', public._knob('honorMatchesPerMinute', 4),
                               'honorPerHour', public._knob('honorPerHour', 2500)));
end $$;

-- Reset a hero's leaderboard honor in one bracket (or all brackets when p_bracket is null): all-time and every week.
create or replace function public.admin_honor_reset(p_char text, p_bracket int default null, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare prev jsonb; owner uuid;
begin
  perform public._staff_check();
  select user_id into owner from public.characters where id = p_char;
  select coalesce(jsonb_agg(jsonb_build_object('bracket', bracket, 'honor', honor, 'matches', matches)), '[]'::jsonb) into prev
    from public.honor_totals where char_id = p_char and (p_bracket is null or bracket = p_bracket);
  delete from public.honor_totals where char_id = p_char and (p_bracket is null or bracket = p_bracket);
  delete from public.honor_weekly where char_id = p_char and (p_bracket is null or bracket = p_bracket);
  insert into public.admin_actions (admin_id, action, target_user, target_char, detail)
  values (auth.uid(), 'honor_reset', owner, p_char, jsonb_build_object('bracket', p_bracket, 'previous', prev, 'reason', left(p_reason, 300)));
  return jsonb_build_object('ok', true, 'previous', prev);
end $$;

-- ---------------------------------------------------------------- grants
revoke all on function public.submit_honor(text, int, int, jsonb, uuid) from public, anon;
revoke all on function public.my_honor(text) from public, anon;
revoke all on function public.admin_honor_board(int, text, int) from public, anon;
revoke all on function public.admin_honor_reset(text, int, text) from public, anon;
revoke all on function public._knob(text, double precision) from public, anon, authenticated;
grant execute on function public.submit_honor(text, int, int, jsonb, uuid) to authenticated;
grant execute on function public.my_honor(text) to authenticated;
grant execute on function public.honor_leaderboard(int, text, int) to anon, authenticated;
grant execute on function public.admin_honor_board(int, text, int) to authenticated;
grant execute on function public.admin_honor_reset(text, int, text) to authenticated;

notify pgrst, 'reload schema';
