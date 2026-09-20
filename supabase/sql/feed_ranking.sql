-- EFRED Phase 3 — Smarter Following Feed (engagement + affinity ranking).
--
-- Supersedes get_feed's pure "ORDER BY created_at DESC" cursor pagination
-- from supabase/sql/feed_pagination.sql with a ranked ordering. Nothing
-- about WHO is eligible changes: still only followed users' answers (no
-- non-follow candidates — that's the separate, not-yet-built For You
-- feed), same eligibility rules as before (not flagged, not room-scoped,
-- author not blocked). Only the ORDER BY changes.
--
-- ============================================================
-- RANKING FORMULA
-- ============================================================
--   score = author_diversity_decay ×
--           ( 5.0 × recency_factor
--           + 1.0 × ln(1 + reaction_count)
--           + 1.2 × ln(1 + comment_count)
--           + 2.0 × ln(1 + affinity_count) )
--
--   recency_factor — exp(-age_hours / 18), clamped so a clock-skewed or
--     just-posted "negative age" can't blow it up past its max of 1.0.
--     Halves roughly every 12.5h, ~2% left after 72h. This is the
--     dominant term while an answer is fresh (max weighted contribution
--     5.0 at age 0) — "keep recency a strong signal" — and fades toward
--     0 after a few days so engagement/affinity, not age, decide ranking
--     among older content instead of pinning it at the bottom forever.
--
--   reaction_count / comment_count — live counts from public.reactions /
--     public.comments (comments already exclude is_flagged ones, same
--     moderation behavior as everywhere else this data is shown).
--     Log-scaled (ln(1+n)) so a first reaction matters far more than the
--     jump from 40 to 41 — a small, popular-content boost, not a popularity
--     contest where one viral answer buries everything else.
--
--   affinity_count — how many times THIS VIEWER has reacted to or
--     commented on this same author's answers, in total (computed once
--     per distinct followed author among the candidates, not once per
--     answer — it's an "how much do I engage with this person" number,
--     the same for every one of their answers in this page). The one
--     signal here a plain "trending" score wouldn't have: two people who
--     follow the same account can see that account's content ranked
--     differently, based on their own past engagement with them —
--     "light... affinity where existing data supports it," using only
--     reactions/comments that already exist, no new table.
--
--   author_diversity_decay — 0.6 ^ (author_recency_rank - 1), where
--     author_recency_rank is this answer's 1-indexed position among the
--     SAME author's own eligible answers ordered by created_at DESC (1 =
--     their newest). An author's 2nd-newest answer counts 60%, 3rd counts
--     36%, and so on. This is what stops one very active followed account
--     from filling a page: nothing of theirs is ever hard-excluded (nothing
--     becomes permanently unreachable, unlike a hard per-author cap would),
--     it just stops winning top placement once a few of their own answers
--     already outrank the rest of their catalog.
--
-- No machine learning, no external model, no training data — every term
-- above is a fixed, hand-picked constant applied to counts that already
-- exist in the database. Change a weight, re-run this file, done.
--
-- ============================================================
-- CANDIDATE POOL BOUND
-- ============================================================
-- The eligible set is capped to the 500 most recent answers
-- (chronologically) before any scoring happens — not because current
-- data volume needs it (EFRED_PHASE_1_SOCIAL_BLUEPRINT.md's performance
-- section is explicit that it doesn't, today), but because scoring is
-- real per-row work (4 correlated-subquery aggregates + a window
-- function) that the old plain "ORDER BY created_at DESC" never paid —
-- that query was O(matching rows), cheap regardless of history size.
-- This one isn't, so it gets a fixed ceiling instead of scaling with
-- however much history a user's follow graph has accumulated. 500 is far
-- deeper than any realistic scroll session reaches, so this doesn't
-- change what a real user actually sees.
--
-- ============================================================
-- CURSOR / PAGINATION
-- ============================================================
-- Still keyset, not OFFSET (see feed_pagination.sql's header for why) —
-- just on (score, id) instead of (created_at, id). Compare against the
-- EXACT (score, id) the previous page returned, never recompute it
-- independently, so a page can't duplicate or skip a row regardless of
-- what happens to the data in between calls — same technique, extended
-- from a stored column to a computed one.
--
-- What's new: p_now. The caller freezes ONE timestamp for an entire
-- scroll session (generated client-side, echoed back in every page
-- request, and only replaced by a fresh one on refresh — see
-- lib/supabase.ts's social.getFeed and app/(tabs)/feed.tsx). Without
-- that, recency_factor would shift by however many seconds elapsed
-- between page requests, and could reorder items across a page boundary
-- mid-scroll. Reaction/comment/affinity counts are NOT frozen — they're
-- read live on every call, so they can drift a little during one
-- session (someone reacts to something while you're scrolling). That's
-- normal for any live ranked feed and this design doesn't try to
-- eliminate it, only the drift that would come from recency alone.
--
-- Run this AFTER feed_pagination.sql (which owns the get_feed definition
-- this replaces) in the Supabase dashboard's SQL editor. Idempotent.

drop function if exists public.get_feed(uuid, int, timestamptz, uuid);
drop function if exists public.get_feed(uuid, int, double precision, uuid, timestamptz);

create or replace function public.get_feed(
  p_user_id      uuid,
  p_limit        int default 20,
  p_cursor_score double precision default null,
  p_cursor_id    uuid default null,
  p_now          timestamptz default now()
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
  level             integer,
  score             double precision
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with eligible as (
    select
      a.id, a.text, a.style, a.vote_count, a.is_winner, a.created_at, a.user_id,
      q.text_de as question_text_de,
      q.text_ar as question_text_ar,
      u.username, u.avatar_url, u.level
    from public.answers a
    join public.questions q on q.id = a.question_id
    join public.users u on u.id = a.user_id
    where a.user_id in (
      select following_id from public.follows where follower_id = p_user_id
    )
    and a.is_flagged = false
    and a.room_id is null
    -- Profile Daily Question (profile_daily_question.sql): room_id is
    -- null already covers "not a room answer," but as of that file it no
    -- longer means "Daily answer" on its own — a profile-question answer
    -- also has room_id null. V1 explicitly does not put those in Feed.
    and a.is_profile_question = false
    and not exists (
      select 1 from public.blocked_users b
      where b.blocker_user_id = p_user_id and b.blocked_user_id = a.user_id
    )
    order by a.created_at desc
    limit 500
  ),
  -- Affinity is an author-level number, not an answer-level one ("how
  -- much do I engage with this person"), so it's computed once per
  -- distinct followed author appearing in `eligible` — a handful of rows
  -- (however many people the viewer follows who show up here), not once
  -- per candidate answer. Cheaper than a per-answer correlated subquery
  -- and matches the formula's own definition above.
  author_affinity as (
    select
      d.user_id as author_id,
      (
        (select count(*) from public.reactions r
          join public.answers ra on ra.id = r.answer_id
          where ra.user_id = d.user_id and r.user_id = p_user_id)
        +
        (select count(*) from public.comments c
          join public.answers ca on ca.id = c.answer_id
          where ca.user_id = d.user_id and c.user_id = p_user_id and c.is_flagged = false)
      ) as affinity_count
    from (select distinct user_id from eligible) d
  ),
  candidates as (
    select
      e.*,
      (select count(*) from public.reactions r where r.answer_id = e.id) as reaction_count,
      (select count(*) from public.comments  c where c.answer_id = e.id and c.is_flagged = false) as comment_count,
      aa.affinity_count,
      row_number() over (partition by e.user_id order by e.created_at desc) as author_recency_rank
    from eligible e
    join author_affinity aa on aa.author_id = e.user_id
  ),
  scored as (
    select
      c.*,
      power(0.6::double precision, (c.author_recency_rank - 1)::double precision) *
      (
        5.0 * exp(- greatest(0.0, extract(epoch from (p_now - c.created_at))) / 3600.0 / 18.0)
        + 1.0 * ln(1 + c.reaction_count)
        + 1.2 * ln(1 + c.comment_count)
        + 2.0 * ln(1 + c.affinity_count)
      ) as score
    from candidates c
  )
  select
    s.id, s.text, s.style, s.vote_count, s.is_winner, s.created_at, s.user_id,
    s.question_text_de, s.question_text_ar, s.username, s.avatar_url, s.level,
    s.score
  from scored s
  where p_cursor_score is null
     or (s.score, s.id) < (p_cursor_score, p_cursor_id)
  order by s.score desc, s.id desc
  limit p_limit;
$$;

revoke all on function public.get_feed(uuid, int, double precision, uuid, timestamptz) from public;
grant execute on function public.get_feed(uuid, int, double precision, uuid, timestamptz) to authenticated;
