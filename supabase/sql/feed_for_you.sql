-- EFRED Phase 4 — For You feed.
--
-- get_for_you_feed — does NOT replace or modify get_feed
-- (supabase/sql/feed_ranking.sql), which keeps powering the Following
-- tab exactly as it did in Phase 3. Same output row shape as before (so
-- the client's row-mapping stays shared — see lib/supabase.ts), same
-- candidate pool and ranking formula as originally shipped — only HOW
-- pagination works changed, see "PAGINATION DESIGN" below.
--
-- Depends on supabase/sql/feed_for_you_sessions.sql (the
-- for_you_feed_sessions table) — run that file first.
--
-- ============================================================
-- WHAT'S DIFFERENT FROM FOLLOWING (get_feed)
-- ============================================================
-- Candidate pool is NOT restricted to followed authors — any eligible
-- answer app-wide is a candidate (still: not flagged, not room-scoped,
-- author not blocked — identical safety filters to get_feed; see
-- EFRED_PHASE_1_SOCIAL_BLUEPRINT.md §2.4/§5.6). The viewer's own answers
-- are excluded (a "for you" feed showing your own content back to you
-- isn't discovery). Being followed is now just one input INTO the score
-- (a bonus), not an eligibility gate.
--
-- ============================================================
-- RANKING FORMULA — unchanged since this feed first shipped
-- ============================================================
-- Every candidate is assigned to exactly one of two LANES, by a stable
-- hash of its own answer id (NOT randomized per request — the same
-- answer is always in the same lane, every call, for every viewer):
--
--   is_explore_lane = (abs(hashtext(answer_id)) % 4 = 0)   -- ~25% of candidates
--
-- 1 in 4 candidate answers is permanently earmarked for the EXPLORE
-- lane and ranked WITHOUT any personalization at all; the two lanes are
-- interleaved 3 personalized : 1 explore (see INTERLEAVING below) — a
-- guaranteed allocation, not a probabilistic nudge.
--
--   EXPLORE lane score (no personalization — pure freshness + engagement):
--     5.0 × recency_factor + 1.0 × ln(1+reaction_count) + 1.2 × ln(1+comment_count)
--
--   PERSONALIZED lane score (freshness + engagement + affinity):
--     5.0 × recency_factor
--     + 1.0 × ln(1+reaction_count)
--     + 1.2 × ln(1+comment_count)
--     + 2.5 × ln(1+author_affinity_count)   -- viewer's past reactions+comments on this author's other answers
--     + 1.5 × is_followed                    -- flat bonus if the viewer already follows this author
--     + 1.0 × ln(1+topic_affinity_count)     -- viewer's own answers + reactions + comments on this question_type
--     + 0.5 × language_match                 -- flat bonus if this answer's language matches the viewer's
--
-- recency_factor, reaction_count, comment_count are defined identically
-- to get_feed's (see feed_ranking.sql's header) — same constants, same
-- reasoning, kept consistent on purpose so both feeds can be tuned
-- together. author_affinity_count / topic_affinity_count are each
-- computed once per distinct author / distinct question_type appearing
-- in the candidate pool (not once per answer) — see CANDIDATES below.
--
-- On top of whichever lane's score applies, two more multiplicative
-- diversity factors apply to every candidate regardless of lane:
--   × author_diversity_decay   = 0.6 ^ (author_recency_rank - 1)
--   × question_diversity_decay = 0.7 ^ (question_recency_rank - 1)
-- (this answer's 1-indexed position among the SAME author's / SAME
-- question's own eligible answers, newest first — prevents one author
-- or one question from dominating; question decay is gentler since
-- several different people's takes on one popular question is normal,
-- unlike several answers from the same person.)
--
-- ...and seen_penalty: 1.0 if this viewer has never meaningfully viewed
-- this answer; otherwise 1.0 - 0.7 × exp(-hours_since_seen / 48) — cut
-- to 30% right after being seen, fading back toward 1.0 over ~2 days.
-- Nothing is ever hard-excluded — a genuinely good answer can resurface.
--
-- No machine learning, no external model — every term is a fixed
-- constant applied to counts that already exist.
--
-- ============================================================
-- INTERLEAVING — unchanged
-- ============================================================
-- Within EACH lane, candidates are ranked by that lane's score
-- (lane_rank = ROW_NUMBER() partitioned by is_explore_lane), then woven
-- 3 personalized : 1 explore into one sequence (personalized lane_rank
-- 1,2,3 -> positions 1,2,3; explore lane_rank 1 -> position 4;
-- personalized 4,5,6 -> positions 5,6,7; explore 2 -> position 8; ...).
-- That output position is what gets written as rank_position below.
--
-- ============================================================
-- PAGINATION DESIGN: a per-session ranking snapshot
-- ============================================================
-- Two rounds of live bugs (see git history: a p_now-drift issue, then a
-- seen_penalty feedback-loop issue) both turned out to be symptoms of
-- the same structural problem: computing rank_position by re-ranking the
-- ENTIRE live candidate pool on every single page request. A row's rank
-- was never an intrinsic property of that row — it was a description of
-- where it sat relative to every other candidate at the exact moment of
-- that particular query. Freezing individual inputs (p_now, seen_at)
-- patched two specific ways that description could drift between calls,
-- but ANY live input changing between page 1 and page 2 (a new answer
-- arriving, a reaction/comment landing on any candidate) could still
-- shift ROW_NUMBER()-based ranks and let an already-returned row cross
-- the cursor boundary again. No amount of freezing individual inputs
-- closes that off — the recomputation itself has to leave the
-- pagination path.
--
-- Fix: compute the ranking EXACTLY ONCE per scroll session and persist
-- the result in public.for_you_feed_sessions (see that file). Every
-- subsequent page of that session reads the STORED rows — no
-- re-ranking, no window functions, no live aggregates — so it is immune
-- by construction to anything changing in answers/reactions/comments/
-- follows/feed_impressions while the session is open.
--
--   FIRST call of a session (p_session_id is null): generate a new
--   session_id, sweep this user's own stale sessions (see CLEANUP
--   below), run the exact ranking pipeline above ONCE, INSERT the
--   ordered result into for_you_feed_sessions, then read back and
--   return the first p_limit rows.
--
--   EVERY LATER call (p_session_id supplied): skip the ranking pipeline
--   entirely — a single indexed SELECT from for_you_feed_sessions where
--   session_id = $1 and rank_position > $2 (the previous page's last
--   rank_position) order by rank_position limit $3. This can never
--   return a row already returned earlier in the same session: a row's
--   rank_position is a fact written once, not recomputed.
--
--   REFRESH: the client mints a brand-new session_id (p_session_id =
--   null again) — a fresh ranking snapshot, same as a first call.
--
-- p_now is still a required parameter — it's the recency/seen_penalty
-- reference point for the ONE computation that happens when a session
-- is created. It is simply unused on every later call for that session
-- (nothing gets recomputed, so there's nothing left for it to feed).
--
-- ============================================================
-- CLEANUP: opportunistic TTL, no cron
-- ============================================================
-- Every time a NEW session is created for a user, that same call first
-- deletes that user's own sessions older than 2 hours (far longer than
-- any real scroll session). No scheduled job, no separate cleanup path —
-- the natural cadence of people opening For You is what drives cleanup,
-- consistent with "don't add cron infrastructure unless required."
--
-- ============================================================
-- CANDIDATE POOL BOUND — unchanged
-- ============================================================
-- The eligible set is still capped to the 500 most recent answers
-- app-wide before scoring (see feed_ranking.sql's "CANDIDATE POOL
-- BOUND" for the full reasoning) — this bounds the cost of the ONE
-- computation a session now does, same as it always bounded the cost of
-- what used to be a per-page computation.
--
-- Run this AFTER feed_for_you_sessions.sql. Idempotent.

drop function if exists public.get_for_you_feed(uuid, int, double precision, uuid, timestamptz);
drop function if exists public.get_for_you_feed(uuid, timestamptz, int, double precision, uuid);
drop function if exists public.get_for_you_feed(uuid, timestamptz, uuid, int, int);

create or replace function public.get_for_you_feed(
  p_user_id              uuid,
  p_now                  timestamptz,
  p_session_id           uuid default null,
  p_cursor_rank_position int  default null,
  p_limit                int  default 20
)
returns table (
  session_id        uuid,
  rank_position     int,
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
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_session_id uuid;
begin
  if p_session_id is null then
    -- ============================================================
    -- New session: rank exactly once, persist it.
    -- ============================================================
    -- gen_random_uuid() — uuid_generate_v4() (uuid-ossp) was tried first
    -- since it's what most of this schema's `id default` columns use on
    -- paper (see database/schema.sql's extension setup), but a live-DB
    -- test came back "function uuid_generate_v4() does not exist": the
    -- uuid-ossp extension isn't actually enabled on this project despite
    -- that schema.sql line, whatever the historical reason.
    -- gen_random_uuid() needs no extension (built into Postgres core
    -- since v13) and is already proven working on this exact database —
    -- supabase/sql/couple_agreements.sql's table default and
    -- supabase/sql/new_questions_batch.sql's 900 literal inserts both
    -- use it successfully.
    v_session_id := gen_random_uuid();

    delete from public.for_you_feed_sessions s
    where s.user_id = p_user_id
      and s.created_at < now() - interval '2 hours';

    -- The WITH clause must precede INSERT INTO (Postgres attaches a CTE
    -- chain to the statement as a whole, not to its SELECT sub-part) —
    -- see "with_query ... insert into" in the INSERT grammar.
    with eligible as (
      select
        a.id, a.text, a.style, a.vote_count, a.is_winner, a.created_at, a.user_id,
        a.language,
        q.id as question_id,
        q.text_de as question_text_de,
        q.text_ar as question_text_ar,
        q.question_type,
        u.username, u.avatar_url, u.level
      from public.answers a
      join public.questions q on q.id = a.question_id
      join public.users u on u.id = a.user_id
      where a.is_flagged = false
        and a.room_id is null
        -- Profile Daily Question (profile_daily_question.sql): see
        -- feed_ranking.sql's matching comment — room_id is null no
        -- longer means "Daily answer" alone. V1 excludes these from Feed.
        and a.is_profile_question = false
        and a.user_id <> p_user_id
        and not exists (
          select 1 from public.blocked_users b
          where b.blocker_user_id = p_user_id and b.blocked_user_id = a.user_id
        )
      order by a.created_at desc
      limit 500
    ),
    viewer as (
      select coalesce(
        (select u.language from public.users u where u.id = p_user_id),
        'de'::language_code
      ) as language
    ),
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
      -- Explicitly qualified (eligible e2) — RETURNS TABLE declares an
      -- output column literally named user_id, which PL/pgSQL exposes
      -- as an implicit variable inside this function's body; a bare
      -- `user_id` here is genuinely ambiguous between that variable and
      -- eligible's own user_id column (this was the live "column
      -- reference is ambiguous" failure). Qualifying removes the
      -- ambiguity outright rather than relying on which one Postgres
      -- happens to prefer.
      from (select distinct e2.user_id from eligible e2) d
    ),
    topic_affinity as (
      select
        d.question_type as qtype,
        (
          (select count(*) from public.answers a2
            join public.questions q2 on q2.id = a2.question_id
            where a2.user_id = p_user_id and q2.question_type = d.question_type)
          +
          (select count(*) from public.reactions r
            join public.answers a3 on a3.id = r.answer_id
            join public.questions q3 on q3.id = a3.question_id
            where r.user_id = p_user_id and q3.question_type = d.question_type)
          +
          (select count(*) from public.comments c
            join public.answers a4 on a4.id = c.answer_id
            join public.questions q4 on q4.id = a4.question_id
            where c.user_id = p_user_id and q4.question_type = d.question_type and c.is_flagged = false)
        ) as topic_affinity_count
      -- question_type isn't a RETURNS TABLE column (so this specific
      -- line wasn't part of the live failure), but it's the identical
      -- pattern as author_affinity's fix above — qualified for the same
      -- reason and for consistency, not left as a latent landmine.
      from (select distinct e3.question_type from eligible e3) d
    ),
    candidates as (
      select
        e.*,
        (select count(*) from public.reactions r where r.answer_id = e.id) as reaction_count,
        (select count(*) from public.comments  c where c.answer_id = e.id and c.is_flagged = false) as comment_count,
        aa.affinity_count as author_affinity_count,
        ta.topic_affinity_count,
        exists(
          select 1 from public.follows f
          where f.follower_id = p_user_id and f.following_id = e.user_id
        ) as is_followed,
        (e.language = v.language) as language_match,
        (
          select fi.seen_at from public.feed_impressions fi
          where fi.user_id = p_user_id and fi.answer_id = e.id and fi.seen_at < p_now
        ) as seen_at,
        row_number() over (partition by e.user_id order by e.created_at desc) as author_recency_rank,
        row_number() over (partition by e.question_id order by e.created_at desc) as question_recency_rank,
        (abs(hashtext(e.id::text)) % 4 = 0) as is_explore_lane
      from eligible e
      join author_affinity aa on aa.author_id = e.user_id
      join topic_affinity ta on ta.qtype = e.question_type
      cross join viewer v
    ),
    scored as (
      select
        c.*,
        power(0.6::double precision, (c.author_recency_rank - 1)::double precision)
        * power(0.7::double precision, (c.question_recency_rank - 1)::double precision)
        * (case
            when c.seen_at is null then 1.0
            else 1.0 - 0.7 * exp(
              - greatest(0.0, extract(epoch from (p_now - c.seen_at))) / 3600.0 / 48.0
            )
          end)
        * (
            5.0 * exp(- greatest(0.0, extract(epoch from (p_now - c.created_at))) / 3600.0 / 18.0)
            + 1.0 * ln(1 + c.reaction_count)
            + 1.2 * ln(1 + c.comment_count)
            + case when c.is_explore_lane then 0.0 else
                2.5 * ln(1 + c.author_affinity_count)
                + 1.5 * (case when c.is_followed then 1.0 else 0.0 end)
                + 1.0 * ln(1 + c.topic_affinity_count)
                + 0.5 * (case when c.language_match then 1.0 else 0.0 end)
              end
          ) as lane_score
      from candidates c
    ),
    ranked as (
      select
        s.*,
        row_number() over (partition by s.is_explore_lane order by s.lane_score desc, s.id desc) as lane_rank
      from scored s
    ),
    interleaved as (
      select
        r.*,
        (case
          when r.is_explore_lane then r.lane_rank * 4
          else (((r.lane_rank - 1) / 3) * 4) + (((r.lane_rank - 1) % 3) + 1)
        end)::double precision as interleave_key
      from ranked r
    )
    insert into public.for_you_feed_sessions (session_id, user_id, rank_position, answer_id, created_at)
    select v_session_id, p_user_id, i.interleave_key::int, i.id, now()
    from interleaved i;
  else
    -- Continue an existing session — nothing is recomputed.
    v_session_id := p_session_id;
  end if;

  return query
  select
    s.session_id, s.rank_position,
    a.id, a.text, a.style, a.vote_count, a.is_winner, a.created_at, a.user_id,
    q.text_de, q.text_ar, u.username, u.avatar_url, u.level
  from public.for_you_feed_sessions s
  join public.answers a on a.id = s.answer_id
  join public.questions q on q.id = a.question_id
  join public.users u on u.id = a.user_id
  where s.session_id = v_session_id
    and s.user_id = p_user_id
    and (p_cursor_rank_position is null or s.rank_position > p_cursor_rank_position)
  order by s.rank_position asc
  limit p_limit;
end;
$$;

revoke all on function public.get_for_you_feed(uuid, timestamptz, uuid, int, int) from public;
grant execute on function public.get_for_you_feed(uuid, timestamptz, uuid, int, int) to authenticated;
