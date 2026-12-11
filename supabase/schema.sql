-- Embervale Online: cloud saves. Run this in Supabase -> SQL Editor.
-- Then: Authentication -> Sign In / Providers -> enable "Anonymous sign-ins".
create table if not exists public.characters (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  cls text not null,
  level int not null default 1,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
create index if not exists characters_user_idx on public.characters(user_id);
alter table public.characters enable row level security;
drop policy if exists "own characters" on public.characters;
create policy "own characters" on public.characters
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
