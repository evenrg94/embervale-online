-- Embervale Online: schema v9 — Level 60 expansion (run at the cap-45 release, NOT before).
-- Adds PvP brackets 5 (Lv36-47) and 6 (Lv48-60) to the honor tables and the bracket function. Safe to re-run.
alter table public.honor_totals drop constraint if exists honor_totals_bracket_check;
alter table public.honor_totals add constraint honor_totals_bracket_check check (bracket between 1 and 6);
alter table public.honor_weekly drop constraint if exists honor_weekly_bracket_check;
alter table public.honor_weekly add constraint honor_weekly_bracket_check check (bracket between 1 and 6);
create or replace function public.honor_bracket_of(p_level int) returns smallint
language sql immutable as $$
  select case when p_level <= 9 then 1 when p_level <= 17 then 2 when p_level <= 25 then 3 when p_level <= 35 then 4
              when p_level <= 47 then 5 else 6 end::smallint
$$;
-- Release step: set the cap knob for the release (admin Tuning: levelCap). Example for the first release:
-- select public.set_knob('levelCap', 45);

-- submit_honor and honor_leaderboard from schema_v4, bracket range widened to 1-6 (no other change)
create or replace function public.submit_honor(p_char text, p_bracket int, p_amount int, p_match jsonb default '{}'::jsonb, p_session uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  u uuid := auth.uid(); c_user uuid; c_level int; cl_session uuid;
  wk text := public.honor_week_key(); cap int; per_min int; per_hour int;
  n_min int; sum_hour bigint; amt int; tot bigint; wkly bigint;
begin
  if u is null then return jsonb_build_object('ok', false, 'error', 'not signed in'); end if;
  if p_bracket is null or p_bracket not between 1 and 6 then return jsonb_build_object('ok', false, 'error', 'bad bracket'); end if;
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
  if p_bracket is null or p_bracket not between 1 and 6 then raise exception 'bad bracket'; end if;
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
