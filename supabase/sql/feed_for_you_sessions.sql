-- EFRED Phase 4 (pagination redesign) — For You ranking snapshots.
--
-- Backs get_for_you_feed's session-scoped pagination (see
-- supabase/sql/feed_for_you.sql, which this table is a dependency of —
-- run this file FIRST). Replaces the earlier "recompute the ranking on
-- every page request" design, which could not guarantee page 2 never
-- repeats a page-1 item: a rank recomputed live from a mutable candidate
-- pool (new answers arriving, reactions/comments/impressions changing
-- between calls) is not an intrinsic, stable property of a row — see
-- this phase's bugfix history for the two narrower patches that turned
-- out to be treating symptoms of that same structural issue.
--
-- The fix: compute the full For You ranking EXACTLY ONCE per scroll
-- session, persist the result here, and page through the STORED rows
-- for every subsequent request in that session — zero re-ranking, hence
-- immune by construction to whatever changes in the live tables while
-- the session is open. A row's rank_position here is no longer a
-- "position as of this particular query," it's a fact, written once.
--
-- One row per (session, position) — a session is a full, ordered list of
-- up to however many candidates get_for_you_feed's ranking produced
-- (bounded by that function's own 500-candidate pool, unchanged).
create table if not exists public.for_you_feed_sessions (
  session_id    uuid not null,
  user_id       uuid not null references public.users(id) on delete cascade,
  rank_position int not null,
  answer_id     uuid not null references public.answers(id) on delete cascade,
  created_at    timestamptz not null default now(),
  primary key (session_id, rank_position)
);

-- Supports the cleanup delete (a user's own stale sessions, by age) —
-- see get_for_you_feed's opportunistic TTL sweep. The primary key above
-- already covers "read this session's rows in rank order" (its leading
-- column is session_id), so no separate index is needed for the read path.
create index if not exists idx_for_you_feed_sessions_user_created
  on public.for_you_feed_sessions (user_id, created_at);

alter table public.for_you_feed_sessions enable row level security;

-- A user can read their own session snapshots. Not exercised by any
-- direct client query today (get_for_you_feed does the read, as
-- SECURITY DEFINER, which bypasses RLS) — kept anyway, same "RLS holds
-- even though SECURITY DEFINER bypasses it" discipline used throughout
-- this schema (see e.g. reactions.sql's reactions_delete_own).
drop policy if exists "for_you_feed_sessions_select_own" on public.for_you_feed_sessions;
create policy "for_you_feed_sessions_select_own" on public.for_you_feed_sessions
  for select using (auth.uid() = user_id);

-- No insert/update/delete policy for authenticated/anon — every write
-- (creating a session's rows, or sweeping stale ones) happens only
-- inside get_for_you_feed, as SECURITY DEFINER. A client can never
-- write or fabricate a ranking snapshot directly.
