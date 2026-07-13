-- Follow system: lets a user follow other players so their Feed tab can
-- show recent answers from people they follow (see social.getFeed in
-- lib/supabase.ts). Run this manually in the Supabase dashboard's SQL
-- editor — see users_public_read_policy.sql for why (no migration runner
-- wired up).

create table if not exists public.follows (
  id           uuid primary key default uuid_generate_v4(),
  follower_id  uuid not null references public.users(id) on delete cascade,
  following_id uuid not null references public.users(id) on delete cascade,
  created_at   timestamptz not null default now(),
  unique (follower_id, following_id),
  check (follower_id <> following_id)
);

create index if not exists idx_follows_follower  on public.follows(follower_id);
create index if not exists idx_follows_following on public.follows(following_id);

alter table public.follows enable row level security;

-- Anyone can read follow relationships (needed to show follower/following
-- counts and feed membership on public profiles).
drop policy if exists "follows_select_all" on public.follows;
create policy "follows_select_all" on public.follows
  for select using (true);

-- A user can only create a follow row where they are the follower.
drop policy if exists "follows_insert_own" on public.follows;
create policy "follows_insert_own" on public.follows
  for insert with check (auth.uid() = follower_id);

-- A user can only remove their own follow rows (unfollow).
drop policy if exists "follows_delete_own" on public.follows;
create policy "follows_delete_own" on public.follows
  for delete using (auth.uid() = follower_id);
