-- ============================================================
-- EFRED Phase 5 — Analytics Audit: Query Set
-- ============================================================
-- READ-ONLY. Every statement in this file is a SELECT — nothing here
-- inserts, updates, deletes, creates, or alters anything. Safe to run
-- as-is, in any order, any number of times.
--
-- Run these in the Supabase SQL Editor using dashboard/service-role
-- access. public.analytics_events has no SELECT policy for
-- `authenticated`/`anon` by design (see supabase/sql/analytics_events.sql
-- — it's a write-only log from any client's point of view), so a normal
-- app session cannot read it back; only the service role / the
-- dashboard's own Postgres connection can run these successfully.
--
-- Source tables:
--   public.analytics_events  — see supabase/sql/analytics_events.sql
--     (id, user_id, session_id, event_name, properties jsonb, created_at)
--   public.feed_impressions  — see supabase/sql/feed_impressions.sql
--     (id, user_id, answer_id, seen_at)
--   public.reactions / public.comments — existing, unrelated to this
--     phase, joined here only to correlate engagement with analytics.
--
-- Event names in use today (see lib/analytics.ts / app/(tabs)/feed.tsx):
--   session_started, feed_opened, feed_item_viewed, feed_item_skipped,
--   profile_opened. (reaction_added, comment_created, follow_created,
--   share_created, answer_opened are defined in the type but not yet
--   wired to any call site — expect zero rows for those.)
--
-- Known property gaps, verified from the client code (not from data —
-- see EFRED_PHASE_5_ANALYTICS_AUDIT's data-quality section once it's
-- written): feed_item_skipped never includes rank_position; a
-- feed_item_viewed event CAN be missing rank_position if RN's ViewToken
-- .index was null at fire time. The queries in section 6 below quantify
-- both directly rather than assuming.
-- ============================================================


-- ============================================================
-- 1. DATA VOLUME
-- ============================================================

-- Distinct users who have generated at least one analytics event
-- (excludes guest/anonymous events, where user_id is null by design).
select count(distinct user_id) as users_with_activity
from public.analytics_events
where user_id is not null;

-- Distinct users INCLUDING guests, for contrast — a guest is only ever
-- distinguishable by session_id, never by identity, so this is a
-- session count, not a user count; included so "users_with_activity"
-- above isn't mistaken for "everyone who touched the app."
select count(distinct session_id) as sessions_with_any_activity
from public.analytics_events;

-- Total sessions (same as above, restated as its own labeled query per
-- the requested report shape).
select count(distinct session_id) as total_sessions
from public.analytics_events;

-- Total feed_opened events.
select count(*) as total_feed_opened
from public.analytics_events
where event_name = 'feed_opened';

-- Total feed_item_viewed events.
select count(*) as total_feed_item_viewed
from public.analytics_events
where event_name = 'feed_item_viewed';

-- Total feed_item_skipped events.
select count(*) as total_feed_item_skipped
from public.analytics_events
where event_name = 'feed_item_skipped';

-- Date range of all available analytics data.
select
  min(created_at) as first_event_at,
  max(created_at) as last_event_at,
  max(created_at) - min(created_at) as span
from public.analytics_events;

-- Row-count shape across every event_name that exists in the data,
-- for a one-glance sanity check of what's actually been captured
-- (includes any event names beyond the five known-wired ones, in case
-- something unexpected is present).
select
  event_name,
  count(*) as n,
  count(distinct user_id) as distinct_users,
  count(distinct session_id) as distinct_sessions,
  min(created_at) as first_seen,
  max(created_at) as last_seen
from public.analytics_events
group by event_name
order by n desc;


-- ============================================================
-- 2. FOR YOU vs FOLLOWING
-- ============================================================

-- Views and skips split by source_tab.
select
  coalesce(properties->>'source_tab', '(missing)') as source_tab,
  event_name,
  count(*) as n
from public.analytics_events
where event_name in ('feed_item_viewed', 'feed_item_skipped')
group by 1, 2
order by 1, 2;

-- View/skip ratio per source_tab, in one row per tab.
with vs as (
  select
    coalesce(properties->>'source_tab', '(missing)') as source_tab,
    event_name,
    count(*) as n
  from public.analytics_events
  where event_name in ('feed_item_viewed', 'feed_item_skipped')
  group by 1, 2
)
select
  source_tab,
  sum(case when event_name = 'feed_item_viewed'  then n else 0 end) as viewed,
  sum(case when event_name = 'feed_item_skipped' then n else 0 end) as skipped,
  round(
    sum(case when event_name = 'feed_item_viewed' then n else 0 end)::numeric
    / nullif(sum(case when event_name = 'feed_item_skipped' then n else 0 end), 0),
    2
  ) as view_to_skip_ratio,
  round(100.0 * sum(case when event_name = 'feed_item_viewed' then n else 0 end)
    / nullif(sum(n), 0), 1) as view_rate_pct,
  round(100.0 * sum(case when event_name = 'feed_item_skipped' then n else 0 end)
    / nullif(sum(n), 0), 1) as skip_rate_pct
from vs
group by source_tab
order by source_tab;

-- Average dwell time (ms), viewed vs skipped, per source_tab.
select
  coalesce(properties->>'source_tab', '(missing)') as source_tab,
  event_name,
  count(*) as n,
  round(avg((properties->>'dwell_ms')::numeric)) as avg_dwell_ms
from public.analytics_events
where event_name in ('feed_item_viewed', 'feed_item_skipped')
  and properties ? 'dwell_ms'
group by 1, 2
order by 1, 2;

-- Median dwell time (ms), viewed vs skipped, per source_tab — median is
-- more robust than average against one extreme outlier skewing a small
-- (~5-user) sample.
select
  coalesce(properties->>'source_tab', '(missing)') as source_tab,
  event_name,
  count(*) as n,
  percentile_cont(0.5) within group (order by (properties->>'dwell_ms')::numeric) as median_dwell_ms
from public.analytics_events
where event_name in ('feed_item_viewed', 'feed_item_skipped')
  and properties ? 'dwell_ms'
group by 1, 2
order by 1, 2;


-- ============================================================
-- 3. RANK POSITION
-- ============================================================

-- Viewed events by rank_position, with count and average dwell at each
-- position — the core "does engagement fall off with position" query.
select
  (properties->>'rank_position')::int as rank_position,
  count(*) as views,
  round(avg((properties->>'dwell_ms')::numeric)) as avg_dwell_ms
from public.analytics_events
where event_name = 'feed_item_viewed'
  and properties ? 'rank_position'
group by 1
order by 1;

-- Skip counts by rank_position, "where possible": feed_item_skipped
-- does NOT currently include rank_position at all (verified against
-- app/(tabs)/feed.tsx's handleEnterExit — it only sends answer_id,
-- dwell_ms, source_tab). This query is included for completeness and
-- will return zero rows today; a non-empty result here would itself be
-- worth investigating (it would mean the client code doesn't match what
-- was reviewed for this file).
select
  (properties->>'rank_position')::int as rank_position,
  count(*) as skips
from public.analytics_events
where event_name = 'feed_item_skipped'
  and properties ? 'rank_position'
group by 1
order by 1;

-- Views AND (structurally absent) skips by rank_position side by side,
-- via source_tab, in case a future client build starts sending
-- rank_position on skips too — this query will pick that up without
-- needing to be rewritten.
select
  (properties->>'rank_position')::int as rank_position,
  coalesce(properties->>'source_tab', '(missing)') as source_tab,
  count(*) filter (where event_name = 'feed_item_viewed')  as views,
  count(*) filter (where event_name = 'feed_item_skipped') as skips
from public.analytics_events
where event_name in ('feed_item_viewed', 'feed_item_skipped')
  and properties ? 'rank_position'
group by 1, 2
order by 1, 2;


-- ============================================================
-- 4. SESSION BEHAVIOR
-- ============================================================

-- Every session: total events, span, associated user.
select
  session_id,
  user_id,
  count(*) as event_count,
  min(created_at) as session_start,
  max(created_at) as session_end,
  extract(epoch from (max(created_at) - min(created_at))) as session_span_seconds
from public.analytics_events
group by session_id, user_id
order by session_start;

-- feed_opened events per session (how many times Feed was "opened" —
-- mount + every re-focus — within one continuous app session).
select
  session_id,
  user_id,
  count(*) as feed_opened_count
from public.analytics_events
where event_name = 'feed_opened'
group by session_id, user_id
order by feed_opened_count desc;

-- Longest sessions by wall-clock span (top 10).
select
  session_id,
  user_id,
  extract(epoch from (max(created_at) - min(created_at))) as session_span_seconds,
  count(*) as event_count
from public.analytics_events
group by session_id, user_id
order by session_span_seconds desc nulls last
limit 10;

-- Longest sessions by event count (top 10) — a different notion of
-- "longest" than wall-clock span; a short but event-dense session (fast
-- scrolling) can rank highly here while ranking low above, or vice versa.
select
  session_id,
  user_id,
  count(*) as event_count,
  extract(epoch from (max(created_at) - min(created_at))) as session_span_seconds
from public.analytics_events
group by session_id, user_id
order by event_count desc
limit 10;

-- Repeat feed opens per user — feed_opened count AND distinct session
-- count together answer "does this user come back to Feed across
-- multiple separate app visits," not just multiple times within one
-- open session.
select
  user_id,
  count(*) as feed_opened_count,
  count(distinct session_id) as distinct_sessions_with_feed_opened
from public.analytics_events
where event_name = 'feed_opened'
group by user_id
order by feed_opened_count desc;


-- ============================================================
-- 5. CONTENT SIGNALS
-- ============================================================

-- Reaction count vs. views: for each answer that has at least one
-- feed_item_viewed event, how many total reactions does it currently
-- have. (Current counts, not counts "as of the view" — reactions/
-- comments aren't timestamped against a specific analytics event.)
select
  ae.properties->>'answer_id' as answer_id,
  count(*) as view_count,
  coalesce(r.reaction_count, 0) as current_reaction_count
from public.analytics_events ae
left join (
  select answer_id, count(*) as reaction_count
  from public.reactions
  group by answer_id
) r on r.answer_id = (ae.properties->>'answer_id')::uuid
where ae.event_name = 'feed_item_viewed'
  and ae.properties ? 'answer_id'
group by 1, r.reaction_count
order by current_reaction_count desc nulls last, view_count desc;

-- Comment count vs. views: same idea, for comments (excluding flagged
-- ones, consistent with how comment counts are treated everywhere else
-- in this codebase's ranking/display logic).
select
  ae.properties->>'answer_id' as answer_id,
  count(*) as view_count,
  coalesce(c.comment_count, 0) as current_comment_count
from public.analytics_events ae
left join (
  select answer_id, count(*) as comment_count
  from public.comments
  where is_flagged = false
  group by answer_id
) c on c.answer_id = (ae.properties->>'answer_id')::uuid
where ae.event_name = 'feed_item_viewed'
  and ae.properties ? 'answer_id'
group by 1, c.comment_count
order by current_comment_count desc nulls last, view_count desc;

-- Reaction count vs. dwell time: does an answer with more reactions
-- tend to hold attention longer once viewed. Bucketed by reaction count
-- rather than left as one row per answer, since with ~5 users the
-- per-answer view counts are individually too small to read on their own.
select
  coalesce(r.reaction_count, 0) as current_reaction_count,
  count(*) as view_events,
  round(avg((ae.properties->>'dwell_ms')::numeric)) as avg_dwell_ms
from public.analytics_events ae
left join (
  select answer_id, count(*) as reaction_count
  from public.reactions
  group by answer_id
) r on r.answer_id = (ae.properties->>'answer_id')::uuid
where ae.event_name = 'feed_item_viewed'
  and ae.properties ? 'answer_id'
  and ae.properties ? 'dwell_ms'
group by 1
order by 1;

-- Comment count vs. dwell time: same idea, for comments.
select
  coalesce(c.comment_count, 0) as current_comment_count,
  count(*) as view_events,
  round(avg((ae.properties->>'dwell_ms')::numeric)) as avg_dwell_ms
from public.analytics_events ae
left join (
  select answer_id, count(*) as comment_count
  from public.comments
  where is_flagged = false
  group by answer_id
) c on c.answer_id = (ae.properties->>'answer_id')::uuid
where ae.event_name = 'feed_item_viewed'
  and ae.properties ? 'answer_id'
  and ae.properties ? 'dwell_ms'
group by 1
order by 1;

-- Combined per-answer view: event type, count, avg dwell, current
-- reaction + comment counts together in one row per answer — useful
-- for eyeballing the whole picture per item rather than one signal at a
-- time (covers both "views" and "skips" in the same result set).
select
  ae.properties->>'answer_id' as answer_id,
  ae.event_name,
  count(*) as event_count,
  round(avg((ae.properties->>'dwell_ms')::numeric)) as avg_dwell_ms,
  coalesce(r.reaction_count, 0) as current_reaction_count,
  coalesce(c.comment_count, 0) as current_comment_count
from public.analytics_events ae
left join (
  select answer_id, count(*) as reaction_count
  from public.reactions group by answer_id
) r on r.answer_id = (ae.properties->>'answer_id')::uuid
left join (
  select answer_id, count(*) as comment_count
  from public.comments where is_flagged = false group by answer_id
) c on c.answer_id = (ae.properties->>'answer_id')::uuid
where ae.event_name in ('feed_item_viewed', 'feed_item_skipped')
  and ae.properties ? 'answer_id'
group by 1, 2, r.reaction_count, c.comment_count
order by current_reaction_count desc nulls last, answer_id, ae.event_name;


-- ============================================================
-- 6. DATA QUALITY
-- ============================================================

-- Missing answer_id on view/skip events (both event types should
-- always carry one — see app/(tabs)/feed.tsx's handleEnterExit /
-- handleMeaningfulView, which always pass `id` from the FlatList item).
select
  event_name,
  count(*) as missing_answer_id
from public.analytics_events
where event_name in ('feed_item_viewed', 'feed_item_skipped')
  and not (properties ? 'answer_id')
group by event_name;

-- Missing source_tab on any feed-related event (feed_opened,
-- feed_item_viewed, feed_item_skipped all pass it unconditionally in
-- current code — a nonzero count here would predate this property
-- being added, or indicate a client version drift).
select
  event_name,
  count(*) as missing_source_tab
from public.analytics_events
where event_name in ('feed_opened', 'feed_item_viewed', 'feed_item_skipped')
  and not (properties ? 'source_tab')
group by event_name;

-- Missing rank_position — split by event_name deliberately.
-- feed_item_skipped is EXPECTED to be 100% missing (see the section 3
-- note above — this property is never sent for skips by current
-- client code, not a bug in the data). feed_item_viewed missing it
-- would mean RN's ViewToken.index was null when that event fired —
-- worth knowing the rate of, not necessarily a bug on its own.
select
  event_name,
  count(*) as missing_rank_position,
  count(*) filter (where properties ? 'rank_position') as has_rank_position
from public.analytics_events
where event_name in ('feed_item_viewed', 'feed_item_skipped')
group by event_name;

-- Missing dwell_ms on view/skip events (both should always carry one —
-- computed from Date.now() - enteredAt in current code).
select
  event_name,
  count(*) as missing_dwell_ms
from public.analytics_events
where event_name in ('feed_item_viewed', 'feed_item_skipped')
  and not (properties ? 'dwell_ms')
group by event_name;

-- Impossible or negative dwell values. A negative value would indicate
-- a clock-skew or ordering bug; an absurdly large one (> 1 hour, chosen
-- as a generous upper bound — no real "meaningfully viewed" dwell
-- should approach this) would suggest a backgrounded/suspended app
-- inflating Date.now() deltas rather than genuine attention time.
select
  event_name,
  id,
  user_id,
  session_id,
  created_at,
  (properties->>'dwell_ms')::numeric as dwell_ms
from public.analytics_events
where event_name in ('feed_item_viewed', 'feed_item_skipped')
  and properties ? 'dwell_ms'
  and (
    (properties->>'dwell_ms')::numeric < 0
    or (properties->>'dwell_ms')::numeric > 3600000
  )
order by dwell_ms desc nulls last;

-- Duplicate-looking events: the SAME user + session + event_name +
-- answer_id appearing more than once. app/(tabs)/feed.tsx's
-- viewedIdsRef/skippedIdsRef are supposed to guarantee each fires at
-- most once per item per session — a nonzero result here would be a
-- real client-side tracking bug, not expected/benign duplication.
select
  user_id,
  session_id,
  event_name,
  properties->>'answer_id' as answer_id,
  count(*) as n
from public.analytics_events
where event_name in ('feed_item_viewed', 'feed_item_skipped')
  and properties ? 'answer_id'
group by 1, 2, 3, 4
having count(*) > 1
order by n desc;

-- Sanity: view/skip events whose session_id never has a matching
-- feed_opened event at all — would indicate the session/event
-- lifecycle isn't behaving as designed (e.g. an event firing outside
-- the Feed screen's own mount lifecycle).
select distinct ae.session_id
from public.analytics_events ae
where ae.event_name in ('feed_item_viewed', 'feed_item_skipped')
  and not exists (
    select 1 from public.analytics_events fo
    where fo.session_id = ae.session_id
      and fo.event_name = 'feed_opened'
  );

-- Sanity: any answer_id referenced by an analytics event that no longer
-- exists in public.answers (would indicate a hard-deleted answer whose
-- historical events are now orphaned — expected to be rare/zero, worth
-- confirming before trusting section 5's join results).
select
  ae.properties->>'answer_id' as answer_id,
  count(*) as event_count
from public.analytics_events ae
where ae.event_name in ('feed_item_viewed', 'feed_item_skipped')
  and ae.properties ? 'answer_id'
  and not exists (
    select 1 from public.answers a
    where a.id = (ae.properties->>'answer_id')::uuid
  )
group by 1;


-- ============================================================
-- 7. FEED IMPRESSIONS (public.feed_impressions)
-- ============================================================
-- Distinct from analytics_events: this is the durable "has this user
-- seen this answer" table (Phase 2), written once per (user, answer)
-- pair the moment an item is meaningfully viewed — see
-- supabase/sql/feed_impressions.sql. It has no dwell/rank_position/
-- source_tab detail; it's a flag, not an event log.

-- Total impressions recorded.
select count(*) as total_impressions
from public.feed_impressions;

-- Distinct users with at least one impression.
select count(distinct user_id) as distinct_users_with_impressions
from public.feed_impressions;

-- Distinct answers that have been impressed at least once.
select count(distinct answer_id) as distinct_answers_impressed
from public.feed_impressions;

-- Impressions per user (how many distinct answers each user has seen).
select
  user_id,
  count(*) as impression_count
from public.feed_impressions
group by user_id
order by impression_count desc;

-- Impressions per answer (how many distinct users have seen each
-- answer) — the mirror image of the query above, useful for spotting
-- whether impressions are concentrated on a small set of answers.
select
  answer_id,
  count(*) as impression_count
from public.feed_impressions
group by answer_id
order by impression_count desc
limit 20;

-- Recent vs. older impressions — a coarse split at 24 hours, to see
-- whether impression activity is still ongoing/recent or mostly
-- historical. Adjust the interval if the real date range from section 1
-- suggests a different natural cutoff.
select
  case when seen_at >= now() - interval '24 hours' then 'last_24h' else 'older' end as recency_bucket,
  count(*) as impression_count,
  count(distinct user_id) as distinct_users,
  count(distinct answer_id) as distinct_answers
from public.feed_impressions
group by 1
order by 1;

-- Date range of impression activity, for direct comparison against
-- section 1's analytics_events date range (they should broadly overlap
-- — a large mismatch would be worth investigating).
select
  min(seen_at) as first_impression_at,
  max(seen_at) as last_impression_at
from public.feed_impressions;

-- Cross-check: feed_item_viewed events (analytics_events) vs. actual
-- feed_impressions rows for the same (user, answer) pair — every
-- meaningfully-viewed item should have written both. A large gap here
-- would mean one of the two write paths (trackEvent vs.
-- recordFeedImpression, both fired from the same handleMeaningfulView
-- callback) is failing silently more often than the other.
select
  (
    select count(distinct (user_id, properties->>'answer_id'))
    from public.analytics_events
    where event_name = 'feed_item_viewed'
      and user_id is not null
      and properties ? 'answer_id'
  ) as distinct_viewed_pairs_in_analytics_events,
  (
    select count(distinct (user_id, answer_id))
    from public.feed_impressions
  ) as distinct_pairs_in_feed_impressions;
