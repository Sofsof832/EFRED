-- EFRED Phase 2 — Feed impressions.
--
-- Minimal durable record of which Feed items a user has meaningfully
-- seen — the "seen-content" gap identified in
-- EFRED_PHASE_1_SOCIAL_BLUEPRINT.md §2.8/§8 ("already-seen content can
-- reappear, unconditionally, every time"). Deliberately narrow: one row
-- per (user, answer), no rank/position/dwell-time history — this table
-- only needs to answer "has this user already seen this item," which is
-- all a future ranker needs to exclude already-shown content. Richer
-- per-view detail (dwell time, rank position, viewed vs. skipped) lives
-- in the separate analytics_events log instead — see
-- supabase/sql/analytics_events.sql. Keeping the two apart is the "do
-- not over-engineer this" call for this table specifically: it stays a
-- flag, not a log.
--
-- Written by the client (app/(tabs)/feed.tsx, via
-- social.recordFeedImpression in lib/supabase.ts) at the same moment an
-- item crosses the "meaningfully viewed" threshold that also fires the
-- feed_item_viewed analytics event — not on every render, so scrolling
-- past an item without pausing on it never creates a row here.
--
-- Run this in the Supabase dashboard's SQL editor. Idempotent.

create table if not exists public.feed_impressions (
  id         uuid primary key default uuid_generate_v4(),
  user_id    uuid not null references public.users(id) on delete cascade,
  answer_id  uuid not null references public.answers(id) on delete cascade,
  seen_at    timestamptz not null default now(),
  -- One row per (user, answer) — re-viewing something already seen
  -- doesn't need a second row for this table's purpose (a durable "have
  -- they seen it" flag, not an event log). The client upserts with
  -- ignoreDuplicates, so a repeat view is a silent no-op here rather
  -- than an error or a growing row count.
  unique (user_id, answer_id)
);

create index if not exists idx_feed_impressions_user on public.feed_impressions(user_id);

alter table public.feed_impressions enable row level security;

-- A user can read their own impression history. Not consumed by any
-- screen yet (this phase only writes it), but harmless and consistent
-- with xp_events' "read your own log" precedent (supabase/sql/leaderboard.sql).
drop policy if exists "feed_impressions_select_own" on public.feed_impressions;
create policy "feed_impressions_select_own" on public.feed_impressions
  for select using (auth.uid() = user_id);

-- A user can only record impressions as themselves. Feed is already
-- gated on a real session client-side (feed.tsx returns early for
-- guests), so this policy is the server-side backstop, same pattern as
-- follows_insert_own/reactions_insert_own.
drop policy if exists "feed_impressions_insert_own" on public.feed_impressions;
create policy "feed_impressions_insert_own" on public.feed_impressions
  for insert with check (auth.uid() = user_id);
