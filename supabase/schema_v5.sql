-- Embervale Online · schema v5 (v0.13.2): connection diagnostics log.
-- Requires schema.sql … schema_v4.sql. Idempotent. Postgres 15 / Supabase.
--
-- Players who can't log in run a connection test (diag.html, or automatically after a failed login).
-- The result is a short code (e.g. GJBBB-7K2Q) and a report. Reports are sent through submit_diag(), which
-- works without an account (anon key), so a player who can't sign in can still be logged.
-- Reports that couldn't be sent at the time are queued on the device and sent the next time it reaches Supabase.
-- Only staff can read them: admin_diags().

create table if not exists public.diag_reports (
  id       bigserial primary key,
  at       timestamptz not null default now(),          -- when the server received it
  ran_at   timestamptz,                                 -- when the test ran on the device
  code     text not null check (char_length(code) between 3 and 24),
  rid      text check (rid is null or char_length(rid) <= 16),
  user_id  uuid,                                        -- set when the sender was signed in
  email    text check (email is null or char_length(email) <= 254),
  ver      text check (ver is null or char_length(ver) <= 32),
  ua       text check (ua is null or char_length(ua) <= 400),
  source   text check (source is null or char_length(source) <= 24), -- 'login', 'diag-page', 'boot'
  data     jsonb not null default '{}'::jsonb check (pg_column_size(data) < 6000)
);
create index if not exists diag_reports_at_idx on public.diag_reports (at desc);
create index if not exists diag_reports_rid_idx on public.diag_reports (rid);
alter table public.diag_reports enable row level security; -- no policies: only the functions below touch it
revoke all on public.diag_reports from anon, authenticated;

create or replace function public.submit_diag(p_code text, p_rid text, p_data jsonb, p_email text default null,
                                              p_ver text default null, p_ua text default null, p_source text default null,
                                              p_ran_at timestamptz default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if p_code is null or char_length(p_code) not between 3 and 24 then return jsonb_build_object('ok', false, 'error', 'bad code'); end if;
  -- the same report (rid) is only stored once (queued resends)
  if p_rid is not null and exists (select 1 from public.diag_reports where rid = left(p_rid, 16)) then return jsonb_build_object('ok', true, 'dup', true); end if;
  -- gentle global flood guard: at most 300 reports per 10 minutes
  select count(*) into n from public.diag_reports where at > now() - interval '10 minutes';
  if n >= 300 then return jsonb_build_object('ok', false, 'error', 'rate'); end if;
  insert into public.diag_reports (ran_at, code, rid, user_id, email, ver, ua, source, data)
  values (least(coalesce(p_ran_at, now()), now()), left(p_code, 24), left(p_rid, 16), auth.uid(),
          nullif(left(lower(trim(coalesce(p_email, ''))), 254), ''), left(p_ver, 32), left(p_ua, 400), left(p_source, 24),
          case when pg_column_size(coalesce(p_data, '{}'::jsonb)) < 6000 then coalesce(p_data, '{}'::jsonb) else jsonb_build_object('truncated', true) end);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.submit_diag(text, text, jsonb, text, text, text, text, timestamptz) from public;
grant execute on function public.submit_diag(text, text, jsonb, text, text, text, text, timestamptz) to anon, authenticated;

create or replace function public.admin_diags(p_days int default 14, p_search text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare since timestamptz := now() - make_interval(days => greatest(1, least(coalesce(p_days, 14), 365)));
begin
  perform public._staff_check();
  return coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'at', d.at, 'ran_at', d.ran_at, 'code', d.code, 'rid', d.rid,
                                    'email', coalesce(d.email, p.email), 'ver', d.ver, 'ua', d.ua, 'source', d.source, 'data', d.data) order by d.at desc)
                   from (select * from public.diag_reports
                          where at > since
                            and (p_search is null or p_search = '' or code ilike '%' || p_search || '%' or rid ilike '%' || p_search || '%'
                                 or coalesce(email, '') ilike '%' || p_search || '%')
                          order by at desc limit 300) d
                   left join public.profiles p on p.user_id = d.user_id), '[]'::jsonb);
end $$;
revoke all on function public.admin_diags(int, text) from public;
grant execute on function public.admin_diags(int, text) to authenticated;
