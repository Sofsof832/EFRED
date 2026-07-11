-- ============================================================
-- Migration 002 — fix the signup 406 bug + missing policies/RPC
--
-- Run this once against the existing live database (Supabase
-- SQL editor, or `supabase db execute -f <this file>`). It only
-- adds what the original schema.sql was missing — safe to run on
-- a database that already has the base schema applied.
--
-- Root cause of the 406: `public.users` had RLS enabled but no
-- INSERT policy, so the profile-row insert in auth.signUp() was
-- silently rejected. The row never existed, and the next
-- `.select().single()` in auth.getUser() got back zero rows —
-- PostgREST returns 406 Not Acceptable when `.single()` matches
-- anything other than exactly one row. Adding the INSERT policy
-- lets the row actually get created, permanently closing the gap.
-- ============================================================

-- 1) THE FIX: users can insert their own profile row.
-- (CREATE POLICY has no IF NOT EXISTS in Postgres — drop-then-create
-- keeps this file safe to re-run.)
drop policy if exists "users_insert_own" on public.users;
create policy "users_insert_own" on public.users
  for insert with check (auth.uid() = id);

-- 2) Allow anonymous (user_id null) answers alongside authenticated ones,
--    so guests can play the Heute loop without an account.
drop policy if exists "answers_insert_own" on public.answers;
create policy "answers_insert_own" on public.answers
  for insert with check (
    (user_id is null or auth.uid() = user_id)
    and moderated = false
  );

-- 3) Same anonymous allowance for casting a vote.
drop policy if exists "votes_insert_own" on public.votes;
create policy "votes_insert_own" on public.votes
  for insert with check (voter_id is null or auth.uid() = voter_id);

-- 4) daily_stats had RLS enabled with zero policies (= always denied),
--    so the WorldEmotionBar could never read it.
drop policy if exists "daily_stats_select_public" on public.daily_stats;
create policy "daily_stats_select_public" on public.daily_stats
  for select using (true);

-- 5) increment_votes RPC — referenced by the client's vote flow but
--    was never defined server-side.
create or replace function increment_votes(answer_id uuid)
returns void language sql security definer as $$
  update public.answers set vote_count = vote_count + 1 where id = answer_id;
$$;
