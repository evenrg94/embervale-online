-- Embervale Online: schema v8 — mail recipient picker. Run after schema_v7.sql. Safe to re-run.
-- mail_recipients(char, search): up to 25 heroes on real (non-guest) accounts that can receive mail, matching the
-- typed text (prefix first, then anywhere), most recently played first. Returns name / class / level only.
create or replace function public.mail_recipients(p_char text, p_search text default '') returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('name', x.name, 'cls', x.cls, 'lvl', x.lvl, 'dup', x.dup) order by x.pre desc, x.updated_at desc), '[]'::jsonb)
  from (
    select c.name, c.cls, c.level as lvl, c.updated_at,
           (lower(c.name) like lower(coalesce(p_search, '')) || '%') as pre,
           (select count(*) from public.characters c2 where lower(c2.name) = lower(c.name)) > 1 as dup
      from public.characters c join auth.users au on au.id = c.user_id
     where auth.uid() is not null and c.id <> p_char and not coalesce(au.is_anonymous, false)
       and c.name is not null and length(trim(c.name)) > 0
       and (coalesce(p_search, '') = '' or c.name ilike '%' || p_search || '%')
     order by (lower(c.name) like lower(coalesce(p_search, '')) || '%') desc, c.updated_at desc
     limit 25) x;
$$;
revoke all on function public.mail_recipients(text, text) from public;
grant execute on function public.mail_recipients(text, text) to authenticated;
