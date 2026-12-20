-- Embervale Online: schema v10 (v0.19.7) — admin portal dashboards for the Lv60 expansion. Run after schema_v9_lv60.sql.
-- Safe to re-run: only `create index if not exists` and `create or replace function`. No table changes, nothing is deleted.
--
-- Adds (all staff-only, read-only, every one takes p_ver = a game VERSION like 'v0.19.7', or a LIKE pattern like 'v0.19.%', null = all):
--   admin_telemetry(days, ver)   versions seen (players / events / first / last), event types (count, players, last seen, last version)
--   admin_stats2(days, ver)      Live stats: players, online now, heroes by class x promotion, level bands to 60, level cap, per-day series
--   admin_drops2(days, ver)      Drops: rarity incl. orange, source (mob / elite / champion / boss / raid / colo / colo_wave), weapon type,
--                                item-level bands, lost / storage / held, rare consumables (Re-roll Stones, return scrolls), notable drops
--   admin_combat2(days, ver)     Combat: bosses + champions, deaths by zone / monster / level band / auto-play, raid + Colosseum runs,
--                                encounters (escort / defend / survival), Trial of the Mirror, PvP + Warfront matches
--   admin_progress(days, ver)    Enhancement / re-roll / salvage outcomes, promotions (tier 1 + 2), auto-play, hotbar, weapon types,
--                                sessions per version / quality / device, mercenaries, respecs, XP locks
--   admin_boards(kind, limit)    Leaderboards from saves: 'level' | 'gear' | 'raid' | 'colo'
-- Replaces admin_player (same output plus 'ver' on events and promo / path / gs on heroes).
-- The old admin_stats / admin_drops / admin_combat stay (older admin pages keep working).

create index if not exists events_ver_at_idx on public.events (ver, at);

-- version filter: null / '' = all; a pattern with % = LIKE; else exact
create or replace function public._ver_ok(v text, p text) returns boolean
language sql immutable as $$ select p is null or p = '' or coalesce(v, '') like p $$;

-- 5-level band start (1, 6, 11, ... 56) for a level
create or replace function public._band5(l numeric) returns int
language sql immutable as $$ select ((greatest(coalesce(l, 1), 1)::int - 1) / 5) * 5 + 1 $$;

-- ------------------------------------------------------------------ telemetry health
create or replace function public.admin_telemetry(p_days int default 7, p_ver text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare since timestamptz := now() - make_interval(days => greatest(1, least(coalesce(p_days, 7), 365))); r jsonb;
begin
  perform public._staff_check();
  with ev as (select at, user_id, type, ver from public.events where at > since)
  select jsonb_build_object(
    'since', since, 'now', now(),
    'versions', coalesce((select jsonb_agg(jsonb_build_object('ver', v, 'n', n, 'players', pl, 'first', f, 'last', l) order by l desc)
                          from (select coalesce(ver, '?') v, count(*) n, count(distinct user_id) pl, min(at) f, max(at) l from ev group by 1) q), '[]'::jsonb),
    'types', coalesce((select jsonb_agg(jsonb_build_object('type', t, 'n', n, 'players', pl, 'last', l, 'last_ver', lv) order by n desc)
                       from (select type t, count(*) n, count(distinct user_id) pl, max(at) l,
                                    (array_agg(ver order by at desc))[1] lv
                               from ev where public._ver_ok(ver, p_ver) group by 1) q), '[]'::jsonb),
    'last_event', (select max(at) from public.events),
    'diag_versions', coalesce((select jsonb_agg(jsonb_build_object('ver', v, 'n', n, 'last', l) order by l desc)
                               from (select coalesce(ver, '?') v, count(*) n, max(at) l from public.diag_reports where at > since group by 1) q), '[]'::jsonb)
  ) into r;
  return r;
end $$;

-- ------------------------------------------------------------------ live stats
create or replace function public.admin_stats2(p_days int default 7, p_ver text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare since timestamptz := now() - make_interval(days => greatest(1, least(coalesce(p_days, 7), 365))); r jsonb;
begin
  perform public._staff_check();
  with real_users as (select id, created_at from auth.users where not coalesce(is_anonymous, false)),
       heroes as (select c.id, c.user_id, c.name, c.cls, c.level, c.updated_at,
                         coalesce(public._num(c.data->>'promo'), 0)::int promo,
                         coalesce(c.data->>'promoPath2', c.data->>'promoPath') path
                    from public.characters c join real_users ru on ru.id = c.user_id),
       ev as (select at, user_id, type, zone, level, data from public.events where at > since and public._ver_ok(ver, p_ver))
  select jsonb_build_object(
    'since', since, 'now', now(),
    'level_cap', public._knob('levelCap', 45),
    'players', jsonb_build_object(
       'total', (select count(*) from real_users),
       'new', (select count(*) from real_users where created_at > since),
       'active', (select count(distinct user_id) from ev),
       'active_today', (select count(*) from public.profiles where last_seen > now() - interval '1 day'),
       'online', (select count(*) from public.profiles where last_seen > now() - interval '15 minutes'),
       'heroes', (select count(*) from heroes),
       'at_cap', (select count(*) from heroes where level >= public._knob('levelCap', 45)),
       'staff', (select count(*) from public.profiles where role in ('owner','mod'))),
    'classes', coalesce((select jsonb_agg(jsonb_build_object('cls', cls, 'n', n, 'p0', p0, 'p1', p1, 'p2', p2) order by n desc)
                         from (select cls, count(*) n, count(*) filter (where promo = 0) p0, count(*) filter (where promo = 1) p1,
                                      count(*) filter (where promo >= 2) p2 from heroes group by cls) q), '[]'::jsonb),
    'paths', coalesce((select jsonb_agg(jsonb_build_object('cls', cls, 'promo', promo, 'path', path, 'n', n) order by promo, n desc)
                       from (select cls, promo, path, count(*) n from heroes where promo > 0 group by 1, 2, 3) q), '[]'::jsonb),
    'levels', coalesce((select jsonb_agg(jsonb_build_object('band', b, 'n', n) order by b)
                        from (select public._band5(level) b, count(*) n from heroes group by 1) q), '[]'::jsonb),
    'kills', (select count(*) from ev where type = 'kill'),
    'deaths', (select count(*) from ev where type = 'death'),
    'levelups', (select count(*) from ev where type = 'levelup'),
    'sessions', (select count(*) from ev where type = 'play'),
    'deaths_zone', coalesce((select jsonb_agg(jsonb_build_object('zone', zone, 'n', n) order by n desc)
                             from (select coalesce(zone, '?') zone, count(*) n from ev where type = 'death' group by 1 order by 2 desc limit 25) q), '[]'::jsonb),
    'deaths_by', coalesce((select jsonb_agg(jsonb_build_object('by', k, 'n', n) order by n desc)
                           from (select coalesce(data->>'by', '?') k, count(*) n from ev where type = 'death' group by 1 order by 2 desc limit 15) q), '[]'::jsonb),
    'top', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'cls', cls, 'level', level, 'promo', promo, 'path', path, 'user_id', user_id) order by level desc, updated_at desc)
                     from (select * from heroes order by level desc, updated_at desc limit 15) q), '[]'::jsonb),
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

-- ------------------------------------------------------------------ drops
create or replace function public.admin_drops2(p_days int default 7, p_ver text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare since timestamptz := now() - make_interval(days => greatest(1, least(coalesce(p_days, 7), 365))); r jsonb;
begin
  perform public._staff_check();
  with d as (select at, user_id, zone, level, cls, char_name, data,
                    coalesce(data->>'rarity', '?') rar,
                    coalesce(data->>'src', case when data ? 'boss' then 'boss' else '?' end) src,
                    coalesce(public._num(data->>'lvl'), level) ilvl
               from public.events where type = 'drop' and at > since and public._ver_ok(ver, p_ver)),
       c as (select data from public.events where type = 'loot_cons' and at > since and public._ver_ok(ver, p_ver))
  select jsonb_build_object(
    'since', since, 'now', now(),
    'total', (select count(*) from d),
    'rarity', coalesce((select jsonb_object_agg(k, n) from (select rar k, count(*) n from d group by 1) q), '{}'::jsonb),
    'slots', coalesce((select jsonb_agg(jsonb_build_object('slot', k, 'n', n, 'blue', b, 'orange', o) order by n desc)
                       from (select coalesce(data->>'slot', '?') k, count(*) n, count(*) filter (where rar = 'blue') b, count(*) filter (where rar = 'orange') o
                               from d group by 1) q), '[]'::jsonb),
    'zones', coalesce((select jsonb_agg(jsonb_build_object('zone', k, 'n', n, 'blue', b, 'orange', o) order by n desc)
                       from (select coalesce(zone, '?') k, count(*) n, count(*) filter (where rar = 'blue') b, count(*) filter (where rar = 'orange') o
                               from d group by 1) q), '[]'::jsonb),
    'sources', coalesce((select jsonb_agg(jsonb_build_object('src', k, 'n', n, 'blue', b, 'orange', o) order by n desc)
                         from (select src k, count(*) n, count(*) filter (where rar = 'blue') b, count(*) filter (where rar = 'orange') o
                                 from d group by 1) q), '[]'::jsonb),
    'wtypes', coalesce((select jsonb_agg(jsonb_build_object('wtype', k, 'n', n, 'blue', b, 'orange', o) order by n desc)
                        from (select data->>'wtype' k, count(*) n, count(*) filter (where rar = 'blue') b, count(*) filter (where rar = 'orange') o
                                from d where data->>'slot' = 'weapon' and data->>'wtype' is not null group by 1) q), '[]'::jsonb),
    'bands', coalesce((select jsonb_agg(jsonb_build_object('band', k, 'n', n, 'blue', b, 'orange', o) order by k)
                       from (select public._band5(ilvl) k, count(*) n, count(*) filter (where rar = 'blue') b, count(*) filter (where rar = 'orange') o
                               from d group by 1) q), '[]'::jsonb),
    'bag', coalesce((select jsonb_object_agg(k, n) from (select coalesce(data->>'bag', 'bag') k, count(*) n from d group by 1) q), '{}'::jsonb),
    'cons', coalesce((select jsonb_agg(jsonb_build_object('key', k, 'drops', n, 'qty', qt, 'lost', l) order by n desc)
                      from (select coalesce(data->>'key', '?') k, count(*) n, sum(coalesce(public._num(data->>'qty'), 1)) qt,
                                   count(*) filter (where data->>'bag' = 'lost') l from c group by 1) q), '[]'::jsonb),
    'sets', coalesce((select jsonb_agg(jsonb_build_object('set', k, 'n', n) order by n desc)
                      from (select data->>'set' k, count(*) n from d where data->>'set' is not null group by 1) q), '[]'::jsonb),
    'days', (select coalesce(jsonb_agg(jsonb_build_object('d', to_char(g.day, 'YYYY-MM-DD'), 'n', coalesce(x.n, 0), 'blue', coalesce(x.b, 0), 'orange', coalesce(x.o, 0)) order by g.day), '[]'::jsonb)
               from generate_series(date_trunc('day', since), date_trunc('day', now()), interval '1 day') as g(day)
               left join (select date_trunc('day', at) dd, count(*) n, count(*) filter (where rar = 'blue') b, count(*) filter (where rar = 'orange') o
                            from d group by 1) x on x.dd = g.day),
    'notable', coalesce((select jsonb_agg(jsonb_build_object(
                  'at', x.at, 'name', x.data->>'name', 'rarity', x.rar, 'slot', x.data->>'slot', 'wtype', x.data->>'wtype',
                  'set', x.data->>'set', 'jewel', coalesce(x.data->>'jewel' = 'true', false), 'boss', x.data->>'boss', 'src', x.src,
                  'bag', x.data->>'bag', 'ilvl', x.ilvl, 'zone', x.zone, 'char_name', x.char_name, 'level', x.level, 'cls', x.cls,
                  'user_id', x.user_id, 'email', p.email) order by x.at desc)
               from (select * from d where rar in ('blue', 'orange') or data ? 'set' or data->>'jewel' = 'true' or data->>'bag' in ('lost', 'held')
                     order by at desc limit 200) x
               left join public.profiles p on p.user_id = x.user_id), '[]'::jsonb)
  ) into r;
  return r;
end $$;

-- ------------------------------------------------------------------ combat
create or replace function public.admin_combat2(p_days int default 7, p_ver text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare since timestamptz := now() - make_interval(days => greatest(1, least(coalesce(p_days, 7), 365))); r jsonb;
begin
  perform public._staff_check();
  with ev as (select at, user_id, type, zone, level, cls, char_name, data from public.events
               where at > since and public._ver_ok(ver, p_ver)
                 and type in ('boss', 'death', 'pvp', 'kill', 'pvp_match', 'raid_pull', 'raid_kill', 'raid_end',
                              'colo_start', 'colo_wave', 'colo_kill', 'colo_wipe', 'enc_start', 'enc_end', 'mirror', 'merc_death')),
       de as (select * from ev where type = 'death' and coalesce(data->>'pvp', '') <> 'true')
  select jsonb_build_object(
    'since', since, 'now', now(),
    'bosses', coalesce((select jsonb_agg(jsonb_build_object('boss', k, 'champion', ch, 'kills', n, 'players', pl, 'avg_secs', a, 'best_secs', b, 'avg_fight', af, 'avg_level', lv, 'last', l) order by n desc)
                        from (select coalesce(data->>'boss', '?') k, bool_or(data->>'champion' = 'true') ch, count(*) n, count(distinct user_id) pl,
                                     round(avg(public._num(data->>'secs'))) a, min(public._num(data->>'secs')) b, round(avg(public._num(data->>'fightSecs'))) af,
                                     round(avg(level)) lv, max(at) l
                                from ev where type = 'boss' group by 1) q), '[]'::jsonb),
    'boss_recent', coalesce((select jsonb_agg(jsonb_build_object('at', x.at, 'boss', x.data->>'boss', 'champion', x.data->>'champion' = 'true', 'secs', x.data->'secs',
                                  'char_name', x.char_name, 'level', x.level, 'cls', x.cls, 'zone', x.zone, 'email', p.email) order by x.at desc)
                             from (select * from ev where type = 'boss' order by at desc limit 40) x
                             left join public.profiles p on p.user_id = x.user_id), '[]'::jsonb),
    'deaths_zone', coalesce((select jsonb_agg(jsonb_build_object('zone', k, 'n', n, 'players', pl, 'avg_level', lv, 'auto', au, 'kills', ki) order by n desc)
                             from (select coalesce(d.zone, '?') k, count(*) n, count(distinct d.user_id) pl, round(avg(d.level)) lv,
                                          count(*) filter (where d.data ? 'auto') au,
                                          (select count(*) from ev k2 where k2.type = 'kill' and k2.zone = d.zone) ki
                                     from de d group by d.zone) q), '[]'::jsonb),
    'deadliest', coalesce((select jsonb_agg(jsonb_build_object('mob', k, 'by', nm, 'zone', z, 'n', n, 'players', pl, 'avg_level', lv, 'mob_level', ml,
                                    'elite', el, 'boss', bo, 'auto', au) order by n desc)
                           from (select coalesce(data->>'mob', data->>'by', '?') k, max(data->>'by') nm, mode() within group (order by zone) z, count(*) n,
                                        count(distinct user_id) pl, round(avg(level)) lv, round(avg(public._num(data->>'mlvl'))) ml,
                                        bool_or(data ? 'elite' or data ? 'champ') el, bool_or(data ? 'boss') bo, count(*) filter (where data ? 'auto') au
                                   from de group by 1 order by 4 desc limit 30) q), '[]'::jsonb),
    'deaths_band', coalesce((select jsonb_agg(jsonb_build_object('band', b, 'n', n, 'auto', au, 'players', pl) order by b)
                             from (select public._band5(level) b, count(*) n, count(*) filter (where data ? 'auto') au, count(distinct user_id) pl
                                     from de group by 1) q), '[]'::jsonb),
    'deaths_kind', coalesce((select jsonb_object_agg(k, n) from (select coalesce(data->>'kind', '?') k, count(*) n from de group by 1) q), '{}'::jsonb),
    'deaths_auto', coalesce((select jsonb_object_agg(k, n) from (select coalesce(data->>'auto', 'manual') k, count(*) n from de group by 1) q), '{}'::jsonb),
    'raid', jsonb_build_object(
       'pulls', (select count(*) from ev where type = 'raid_pull'),
       'kills', (select count(*) from ev where type = 'raid_kill'),
       'players', (select count(distinct user_id) from ev where type in ('raid_pull', 'raid_kill')),
       'avg_secs', (select round(avg(public._num(data->>'secs'))) from ev where type = 'raid_kill'),
       'best_secs', (select min(public._num(data->>'secs')) from ev where type = 'raid_kill'),
       'avg_gs', (select round(avg(public._num(data->>'gs'))) from ev where type = 'raid_pull'),
       'avg_party', (select round(avg(public._num(data->>'party')), 1) from ev where type = 'raid_pull'),
       'ends', coalesce((select jsonb_object_agg(k, n) from (select coalesce(data->>'why', '?') k, count(*) n from ev where type = 'raid_end' group by 1) q), '{}'::jsonb)),
    'colo', jsonb_build_object(
       'starts', (select count(*) from ev where type = 'colo_start'),
       'kills', (select count(*) from ev where type = 'colo_kill'),
       'players', (select count(distinct user_id) from ev where type in ('colo_start', 'colo_kill')),
       'avg_secs', (select round(avg(public._num(data->>'secs'))) from ev where type = 'colo_kill'),
       'best_secs', (select min(public._num(data->>'secs')) from ev where type = 'colo_kill'),
       'avg_gs', (select round(avg(public._num(data->>'gs'))) from ev where type = 'colo_start'),
       'chests', (select count(*) from ev where type = 'colo_kill' and data->>'chest' = 'true'),
       'waves', coalesce((select jsonb_agg(jsonb_build_object('stage', st, 'key', k, 'cleared', n, 'wipes', w, 'avg_secs', a) order by st)
                          from (select coalesce(c.st, w.st) st, c.k, coalesce(c.n, 0) n, coalesce(w.n, 0) w, c.a
                                  from (select public._num(data->>'stage')::int st, max(data->>'key') k, count(*) n, round(avg(public._num(data->>'secs'))) a
                                          from ev where type = 'colo_wave' group by 1) c
                                  full join (select public._num(data->>'stage')::int st, count(*) n from ev where type = 'colo_wipe' group by 1) w on w.st = c.st) q), '[]'::jsonb),
       'wipes', coalesce((select jsonb_object_agg(k, n) from (select coalesce(data->>'why', '?') k, count(*) n from ev where type = 'colo_wipe' group by 1) q), '{}'::jsonb)),
    'enc', coalesce((select jsonb_agg(jsonb_build_object('type', k, 'starts', s, 'wins', w, 'fails', f, 'avg_t', a) order by s desc)
                     from (select coalesce(data->>'type', '?') k, count(*) filter (where type = 'enc_start') s,
                                  count(*) filter (where type = 'enc_end' and data->>'win' = 'true') w,
                                  count(*) filter (where type = 'enc_end' and data->>'win' = 'false') f,
                                  round(avg(public._num(data->>'t')) filter (where type = 'enc_end' and data->>'win' = 'true')) a
                             from ev where type in ('enc_start', 'enc_end') group by 1) q), '[]'::jsonb),
    'enc_fail', coalesce((select jsonb_agg(jsonb_build_object('why', k, 'n', n) order by n desc)
                          from (select coalesce(data->>'why', '?') k, count(*) n from ev where type = 'enc_end' and data->>'win' = 'false' group by 1 order by 2 desc limit 10) q), '[]'::jsonb),
    'mirror', coalesce((select jsonb_object_agg(k, n) from (select coalesce(data->>'phase', '?') k, count(*) n from ev where type = 'mirror' group by 1) q), '{}'::jsonb),
    'merc_deaths', (select count(*) from ev where type = 'merc_death'),
    'pvp', jsonb_build_object(
       'wins', (select count(*) from ev where type = 'pvp' and coalesce(data->>'won', 'true') <> 'false'),
       'deaths', (select count(*) from ev where type = 'death' and data->>'pvp' = 'true'),
       'matches', (select count(*) from ev where type = 'pvp_match'),
       'avg_honor', (select round(avg(public._num(data->>'honor'))) from ev where type = 'pvp_match'),
       'brackets', coalesce((select jsonb_agg(jsonb_build_object('bracket', b, 'matches', n, 'honor', h, 'players', pl) order by b)
                             from (select public._num(data->>'bracket')::int b, count(*) n, sum(public._num(data->>'honor')) h, count(distinct user_id) pl
                                     from ev where type = 'pvp_match' group by 1) q), '[]'::jsonb),
       'top', coalesce((select jsonb_agg(jsonb_build_object('char_name', k, 'cls', c, 'level', lv, 'wins', n) order by n desc)
                        from (select char_name k, max(cls) c, max(level) lv, count(*) n from ev
                               where type = 'pvp' and coalesce(data->>'won', 'true') <> 'false' group by char_name order by 4 desc limit 10) q), '[]'::jsonb),
       'recent', coalesce((select jsonb_agg(jsonb_build_object('at', at, 'type', type, 'char_name', char_name, 'level', level, 'zone', zone, 'data', data) order by at desc)
                           from (select * from ev where type = 'pvp' or (type = 'death' and data->>'pvp' = 'true')
                                 order by at desc limit 30) q), '[]'::jsonb)),
    'days', (select coalesce(jsonb_agg(jsonb_build_object('d', to_char(g.day, 'YYYY-MM-DD'), 'kills', coalesce(x.k, 0), 'deaths', coalesce(x.de, 0), 'bosses', coalesce(x.bo, 0)) order by g.day), '[]'::jsonb)
               from generate_series(date_trunc('day', since), date_trunc('day', now()), interval '1 day') as g(day)
               left join (select date_trunc('day', at) dd, count(*) filter (where type = 'kill') k,
                                 count(*) filter (where type = 'death') de, count(*) filter (where type = 'boss') bo
                            from ev group by 1) x on x.dd = g.day)
  ) into r;
  return r;
end $$;

-- ------------------------------------------------------------------ progression systems
create or replace function public.admin_progress(p_days int default 7, p_ver text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare since timestamptz := now() - make_interval(days => greatest(1, least(coalesce(p_days, 7), 365))); r jsonb;
begin
  perform public._staff_check();
  with ev as (select at, user_id, char_id, type, zone, level, cls, ver, data from public.events
               where at > since and public._ver_ok(ver, p_ver)
                 and type in ('enhance', 'reroll', 'salvage', 'promote', 'autoplay', 'play', 'wtype_equip', 'autoequip', 'respec', 'xplock',
                              'merc_hire', 'focus', 'held', 'raid_buy', 'colo_buy', 'honor_buy', 'quest', 'levelup'))
  select jsonb_build_object(
    'since', since, 'now', now(),
    'enhance', coalesce((select jsonb_agg(jsonb_build_object('to', t, 'tries', n, 'ok', ok, 'protected', pr, 'players', pl) order by t)
                         from (select coalesce(public._num(data->>'from'), -1)::int + 1 t, count(*) n,
                                      count(*) filter (where data->>'success' = 'true') ok, count(*) filter (where data->>'protect' = 'true') pr,
                                      count(distinct user_id) pl
                                 from ev where type = 'enhance' group by 1) q), '[]'::jsonb),
    'enhance_rar', coalesce((select jsonb_object_agg(k, n) from (select coalesce(data->>'rarity', '?') k, count(*) n from ev where type = 'enhance' group by 1) q), '{}'::jsonb),
    'reroll', coalesce((select jsonb_agg(jsonb_build_object('rarity', k, 'n', n, 'stones', st, 'avg_n', an, 'maxed', mx, 'players', pl) order by n desc)
                        from (select coalesce(data->>'rarity', '?') k, count(*) n, sum(coalesce(public._num(data->>'cost'), 0)) st,
                                     round(avg(public._num(data->>'n')), 1) an, count(*) filter (where public._num(data->>'n') >= public._knob('rerollMax', 10)) mx,
                                     count(distinct user_id) pl
                                from ev where type = 'reroll' group by 1) q), '[]'::jsonb),
    'salvage', jsonb_build_object('actions', (select count(*) from ev where type = 'salvage'),
                                  'items', (select coalesce(sum(coalesce(public._num(data->>'n'), 1)), 0) from ev where type = 'salvage'),
                                  'shards', (select coalesce(sum(public._num(data->>'shards')), 0) from ev where type = 'salvage'),
                                  'players', (select count(distinct user_id) from ev where type = 'salvage')),
    'promotions', coalesce((select jsonb_agg(jsonb_build_object('cls', c, 'promo', pm, 'path', pa, 'n', n, 'avg_level', lv) order by pm, n desc)
                            from (select coalesce(data->>'cls', cls) c, coalesce(public._num(data->>'promo'), 1)::int pm, data->>'path' pa, count(*) n,
                                         round(avg(coalesce(public._num(data->>'lvl'), level))) lv
                                    from ev where type = 'promote' group by 1, 2, 3) q), '[]'::jsonb),
    'autoplay', coalesce((select jsonb_agg(jsonb_build_object('mode', k, 'starts', n, 'players', pl) order by n desc)
                          from (select coalesce(data->>'mode', '?') k, count(*) n, count(distinct user_id) pl
                                  from ev where type = 'autoplay' and data->>'on' = 'true' group by 1) q), '[]'::jsonb),
    'autoplay_stop', coalesce((select jsonb_agg(jsonb_build_object('reason', k, 'n', n) order by n desc)
                               from (select coalesce(data->>'reason', '?') k, count(*) n from ev where type = 'autoplay' and data->>'on' = 'false' group by 1 order by 2 desc limit 15) q), '[]'::jsonb),
    'autoplay_zones', coalesce((select jsonb_agg(jsonb_build_object('zone', k, 'n', n) order by n desc)
                                from (select coalesce(data->>'zone', zone, '?') k, count(*) n from ev where type = 'autoplay' and data->>'on' = 'true' group by 1 order by 2 desc limit 20) q), '[]'::jsonb),
    'sessions', jsonb_build_object(
       'n', (select count(*) from ev where type = 'play'),
       'players', (select count(distinct user_id) from ev where type = 'play'),
       'hotbar', coalesce((select jsonb_agg(jsonb_build_object('hb', k, 'n', n, 'used', u) order by k)
                           from (select coalesce(data->>'hb', '?') k, count(*) n, round(avg(public._num(data->>'hbUsed')), 1) u from ev where type = 'play' group by 1) q), '[]'::jsonb),
       'quality', coalesce((select jsonb_object_agg(k, n) from (select coalesce(data->>'q', '?') k, count(*) n from ev where type = 'play' group by 1) q), '{}'::jsonb),
       'touch', coalesce((select jsonb_object_agg(k, n) from (select case when data->>'touch' = 'true' then 'phone / tablet' else 'mouse' end k, count(*) n from ev where type = 'play' group by 1) q), '{}'::jsonb),
       'versions', coalesce((select jsonb_agg(jsonb_build_object('ver', k, 'n', n, 'players', pl, 'last', l) order by l desc)
                             from (select coalesce(ver, '?') k, count(*) n, count(distinct user_id) pl, max(at) l from ev where type = 'play' group by 1) q), '[]'::jsonb),
       'held', (select count(*) from ev where type = 'play' and public._num(data->>'held') > 0)),
    'wtypes', coalesce((select jsonb_agg(jsonb_build_object('wtype', k, 'heroes', n) order by n desc)
                        from (select k, count(*) n from (select distinct on (char_id) char_id, data->>'wtype' k from ev where type = 'play' and data ? 'wtype' order by char_id, at desc) z group by 1) q), '[]'::jsonb),
    'wtype_switch', coalesce((select jsonb_agg(jsonb_build_object('from', f, 'to', t, 'n', n) order by n desc)
                              from (select coalesce(data->>'from', '–') f, coalesce(data->>'wtype', '?') t, count(*) n from ev where type = 'wtype_equip' group by 1, 2 order by 3 desc limit 25) q), '[]'::jsonb),
    'gs', coalesce((select jsonb_agg(jsonb_build_object('band', b, 'avg_gs', a, 'heroes', n) order by b)
                    from (select public._band5(level) b, round(avg(gs)) a, count(*) n
                            from (select distinct on (char_id) char_id, level, public._num(data->>'gs') gs from ev where type = 'play' and public._num(data->>'gs') > 0 order by char_id, at desc) z
                           group by 1) q), '[]'::jsonb),
    'misc', jsonb_build_object(
       'respec_stats', (select count(*) from ev where type = 'respec' and data->>'kind' = 'stats'),
       'respec_skills', (select count(*) from ev where type = 'respec' and data->>'kind' = 'skills'),
       'xplock_on', (select count(*) from ev where type = 'xplock' and data->>'on' = 'true'),
       'held', (select count(*) from ev where type = 'held'),
       'raid_buys', (select count(*) from ev where type = 'raid_buy'),
       'colo_buys', (select count(*) from ev where type = 'colo_buy'),
       'honor_buys', (select count(*) from ev where type = 'honor_buy'),
       'quests', (select count(*) from ev where type = 'quest'),
       'autoequips', (select count(*) from ev where type = 'autoequip')),
    'mercs', coalesce((select jsonb_agg(jsonb_build_object('role', k, 'n', n, 'gold', g) order by n desc)
                       from (select coalesce(data->>'role', '?') k, count(*) n, sum(public._num(data->>'cost')) g from ev where type = 'merc_hire' group by 1) q), '[]'::jsonb),
    'focus', coalesce((select jsonb_object_agg(k, n) from (select coalesce(data->>'focus', '?') k, count(*) n from ev where type = 'focus' group by 1) q), '{}'::jsonb)
  ) into r;
  return r;
end $$;

-- ------------------------------------------------------------------ leaderboards from saves
-- p_kind: 'level' (level, then most recent), 'gear' (saved gear score, hero.gs from v0.19.7), 'raid' (Vyrnax kills), 'colo' (Colosseum clears)
create or replace function public.admin_boards(p_kind text default 'level', p_limit int default 100) returns jsonb
language plpgsql security definer set search_path = public as $$
declare lim int := greatest(1, least(coalesce(p_limit, 100), 500)); r jsonb;
begin
  perform public._staff_check();
  with h as (select c.id, c.user_id, c.name, c.cls, c.level, c.updated_at,
                    coalesce(public._num(c.data->>'promo'), 0)::int promo, coalesce(c.data->>'promoPath2', c.data->>'promoPath') path,
                    public._num(c.data->>'gs') gs,
                    coalesce(public._num(c.data->'raid'->>'kills'), 0) raid_kills, c.data->'raid'->>'first' raid_first,
                    coalesce(public._num(c.data->'colo'->>'clears'), 0) colo_clears, coalesce(public._num(c.data->'colo'->>'runs'), 0) colo_runs,
                    public._num(c.data->'colo'->>'best') colo_best, coalesce(public._num(c.data->'colo'->>'waves'), 0) colo_waves
               from public.characters c join auth.users u on u.id = c.user_id
              where not coalesce(u.is_anonymous, false)),
       v as (select h.*, case p_kind when 'gear' then coalesce(gs, 0) when 'raid' then raid_kills when 'colo' then colo_clears else level end val
               from h
              where case p_kind when 'gear' then coalesce(gs, 0) > 0 when 'raid' then raid_kills > 0 when 'colo' then colo_clears > 0 or colo_waves > 0 else true end),
       ranked as (select rank() over (order by val desc, case when p_kind = 'colo' then -coalesce(colo_best, 1e9) else 0 end desc) rnk, v.* from v
                  order by val desc, updated_at desc limit lim)
  select jsonb_build_object('kind', coalesce(p_kind, 'level'), 'now', now(),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('rank', x.rnk, 'char_id', x.id, 'name', x.name, 'cls', x.cls, 'level', x.level, 'promo', x.promo, 'path', x.path,
                       'value', x.val, 'gs', x.gs, 'raid_kills', x.raid_kills, 'colo_clears', x.colo_clears, 'colo_runs', x.colo_runs, 'colo_best', x.colo_best,
                       'colo_waves', x.colo_waves, 'updated_at', x.updated_at, 'user_id', x.user_id, 'email', p.email) order by x.rnk, x.updated_at desc)
                      from ranked x left join public.profiles p on p.user_id = x.user_id), '[]'::jsonb),
    'total', (select count(*) from v))
  into r;
  return r;
end $$;

-- ------------------------------------------------------------------ player detail (schema_v2 version + game version on events, promotion / gear score on heroes)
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
               'promo', coalesce(public._num(c.data->>'promo'), 0), 'path', coalesce(c.data->>'promoPath2', c.data->>'promoPath'), 'gs', public._num(c.data->>'gs'),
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
                                          'cls', e.cls, 'zone', e.zone, 'ver', e.ver, 'data', e.data) order by e.at desc)
        from (select * from public.events where user_id = u.id order by at desc limit 80) e), '[]'::jsonb),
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

do $$ declare f text; begin
  foreach f in array array['public.admin_telemetry(int, text)', 'public.admin_stats2(int, text)', 'public.admin_drops2(int, text)',
                           'public.admin_combat2(int, text)', 'public.admin_progress(int, text)', 'public.admin_boards(text, int)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
