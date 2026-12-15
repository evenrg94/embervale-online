-- Embervale Online: schema v7 — legendary mercenaries (real heroes other players can hire).
-- Run in Supabase -> SQL Editor after schema_v6.sql. Safe to re-run.
-- legend_hero(key) returns only the combat build of the listed hero (name, class, level, points, skills, look, equipped gear):
-- no bag, storage, gold, account or position. Readable by anyone (it is shown to every player who hires him).
create table if not exists public.legends (
  key text primary key,
  char_id text not null,
  enabled boolean not null default true,
  added_at timestamptz not null default now()
);
alter table public.legends enable row level security;
insert into public.legends (key, char_id) values ('bane', 'hmxizmhq8j11mg')
  on conflict (key) do update set char_id = excluded.char_id;

create or replace function public.legend_hero(p_key text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('name', c.name, 'cls', c.data->'cls', 'level', c.data->'level', 'alloc', c.data->'alloc', 'promo', c.data->'promo',
    'promoPath', c.data->'promoPath', 'skills', c.data->'skills', 'hotbar', c.data->'hotbar', 'wstyle', c.data->'wstyle', 'look', c.data->'look', 'equip', c.data->'equip')
  from public.legends l join public.characters c on c.id = l.char_id
  where l.key = p_key and l.enabled;
$$;
revoke all on function public.legend_hero(text) from public;
grant execute on function public.legend_hero(text) to anon, authenticated;
