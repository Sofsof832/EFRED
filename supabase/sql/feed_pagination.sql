-- EFRED Phase 2 — Feed pagination.
--
-- Replaces get_feed's fixed "ORDER BY created_at DESC LIMIT 20" (last
-- redefined in supabase/sql/comments.sql, section 7) with cursor/keyset
-- pagination, so app/(tabs)/feed.tsx can page past the first 20 items —
-- previously structurally impossible (see
-- EFRED_PHASE_1_SOCIAL_BLUEPRINT.md §2.5).
--
-- Cursor, not OFFSET: the client passes the (created_at, id) of the last
-- item it already has, not a page number. OFFSET pagination re-scans and
-- discards N rows on every page (gets more expensive per page) and shifts
-- under concurrent inserts — a new answer posted while the user is
-- scrolling pushes the whole numbered window down by one, which either
-- skips a row or repeats one on the next OFFSET page. Keyset pagination
-- has neither problem: every page is a plain indexed range scan, and a
-- new answer arriving above the cursor never affects rows already below
-- it, so no duplicates and no gaps.
--
-- id is part of the cursor, not just created_at, to make the ordering
-- fully stable: created_at can collide (multiple answers inserted in the
-- same statement/transaction share a timestamp), and without a
-- tiebreaker "ORDER BY created_at DESC" alone is not a stable sort — a
-- tied group could be split across two pages, silently dropping or
-- repeating rows depending on where the LIMIT happened to cut.
--
-- Signature-changed redefinition (2 new trailing params) — the old
-- get_feed(uuid, int) is dropped explicitly rather than relying on
-- CREATE OR REPLACE, which would otherwise silently create a second,
-- never-called overload instead of replacing anything. This exact
-- landmine is already documented as a real incident risk for this
-- codebase — see TECHNICAL_HANDOFF.md §7.2's
-- _pick_daily_fallback_candidate signature-collision note.
--
-- Run this AFTER comments.sql (which owns the get_feed definition this
-- replaces) in the Supabase dashboard's SQL editor. Idempotent.

drop function if exists public.get_feed(uuid, int);
drop function if exists public.get_feed(uuid, int, timestamptz, uuid);

create or replace function public.get_feed(
  p_user_id           uuid,
  p_limit             int default 20,
  p_cursor_created_at timestamptz default null,
  p_cursor_id         uuid default null
)
returns table (
  id                uuid,
  text              text,
  style             public.answer_style,
  vote_count        integer,
  is_winner         boolean,
  created_at        timestamptz,
  user_id           uuid,
  question_text_de  text,
  question_text_ar  text,
  username          text,
  avatar_url        text,
  level             integer
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    a.id,
    a.text,
    a.style,
    a.vote_count,
    a.is_winner,
    a.created_at,
    a.user_id,
    q.text_de as question_text_de,
    q.text_ar as question_text_ar,
    u.username,
    u.avatar_url,
    u.level
  from public.answers a
  join public.questions q on q.id = a.question_id
  join public.users u on u.id = a.user_id
  where a.user_id in (
    select following_id from public.follows where follower_id = p_user_id
  )
  and a.is_flagged = false
  and a.room_id is null
  and not exists (
    select 1 from public.blocked_users b
    where b.blocker_user_id = p_user_id and b.blocked_user_id = a.user_id
  )
  -- No cursor (first page): every row qualifies. With a cursor: only
  -- rows strictly "older" than it in (created_at, id) DESC order — a row
  -- comparison, not two separate conditions, so the id tiebreak only
  -- applies among rows that tie on created_at (see header).
  and (
    p_cursor_created_at is null
    or (a.created_at, a.id) < (p_cursor_created_at, p_cursor_id)
  )
  order by a.created_at desc, a.id desc
  limit p_limit;
$$;

revoke all on function public.get_feed(uuid, int, timestamptz, uuid) from public;
grant execute on function public.get_feed(uuid, int, timestamptz, uuid) to authenticated;

-- Composite index so both the ORDER BY and the cursor's row comparison
-- are satisfied by one index scan instead of an extra sort step. The
-- existing idx_answers_created (created_at desc only, from
-- database/schema.sql) still helps other queries; this one is specific
-- to the new keyset pattern.
create index if not exists idx_answers_created_id on public.answers(created_at desc, id desc);
