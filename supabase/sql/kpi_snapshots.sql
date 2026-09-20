-- EFRED Phase 6 P2 — lightweight KPI snapshot system.
--
-- Makes the agreed KPI set (see the Phase 6 KPI framework report) durably
-- reproducible over time, so weekly/daily comparisons stop requiring a
-- manual re-run + eyeball-diff of the one-off snapshot query. Deliberately
-- the smallest thing that does that: one table, one write RPC, one
-- read-only diff RPC. No backfill, no UI, no new analytics events, no
-- change to ranking/pagination/feed snapshots/onboarding/follow/profile
-- UX — every metric here is read-only aggregation over tables that
-- already exist (users, answers, reactions, comments, follows,
-- analytics_events).
--
-- Run this in the Supabase dashboard's SQL editor — see
-- users_public_read_policy.sql for why (no migration runner wired up).
-- Idempotent: safe to re-run.

-- ============================================================
-- 1. kpi_snapshot_day(): a genuinely IMMUTABLE UTC day-truncation helper.
--
-- Needed because date_trunc('day', timestamptz) and any timestamptz::date
-- cast are both cataloged STABLE, not IMMUTABLE, in Postgres — their
-- result depends on the session's TimeZone setting. A plain expression
-- index can only be built on an IMMUTABLE expression, so
-- `create unique index ... (date_trunc('day', snapshot_at))` fails
-- outright. Fixing the zone to 'utc' *inside* the function removes that
-- dependency for real (UTC has no DST, so this conversion has no hidden
-- external input) — marking it immutable here is accurate, not a
-- workaround-lie, and is the standard pattern for this exact situation.
-- ============================================================
create or replace function public.kpi_snapshot_day(ts timestamptz)
returns date
language sql immutable
as $$
  select (ts at time zone 'utc')::date;
$$;

-- ============================================================
-- 2. kpi_snapshots table.
--
-- One row per (metric, day) — see the unique index below for the
-- duplicate-prevention mechanism. numerator/denominator/rate/sample_size
-- are nullable: a handful of the secondary metrics have no natural
-- denominator (e.g. onboarding completion volume), and forcing a fake
-- value there would misrepresent "not applicable" as "zero."
-- ============================================================
-- id default uses gen_random_uuid(), not uuid_generate_v4(): the uuid-ossp
-- extension isn't enabled on this project (see feed_for_you.sql's header
-- for the prior incident where uuid_generate_v4() failed live).
create table if not exists public.kpi_snapshots (
  id           uuid primary key default gen_random_uuid(),
  snapshot_at  timestamptz not null default now(),
  -- Analytics-dependent metrics (sourced from analytics_events, which is
  -- fire-and-forget on write — see that table's own header) are prefixed
  -- "[analytics] " in metric_name below, so they stay identifiable as
  -- such wherever this table is read, without needing an extra column.
  metric_name  text not null,
  kpi_group    text not null check (kpi_group in ('Primary', 'Secondary')),
  numerator    bigint,
  denominator  bigint,
  rate         numeric,
  sample_size  bigint
);

-- Idempotent safety net: if a prior failed run of this file already
-- created the table with the old broken uuid_generate_v4() default
-- (CREATE TABLE IF NOT EXISTS wouldn't fix that on re-run), correct it.
alter table public.kpi_snapshots alter column id set default gen_random_uuid();

create index if not exists idx_kpi_snapshots_metric_snapshot_at
  on public.kpi_snapshots (metric_name, snapshot_at desc);

-- Duplicate-prevention: at most one row per (metric_name, UTC calendar
-- day). create_kpi_snapshot() below relies on this via
-- ON CONFLICT ... DO NOTHING — running it twice on the same day inserts
-- zero new rows the second time, per requirement 3.
create unique index if not exists idx_kpi_snapshots_metric_day
  on public.kpi_snapshots (metric_name, public.kpi_snapshot_day(snapshot_at));

alter table public.kpi_snapshots enable row level security;

-- Admin-only read, same shape as comment_reports_select_own_or_admin
-- (supabase/sql/comments.sql) — this data isn't user-owned, it's a
-- global aggregate, so there's no "own" case, just admin-or-nothing.
-- No insert/update/delete policy for authenticated/anon: the only write
-- path is create_kpi_snapshot() below, SECURITY DEFINER, itself gated by
-- is_admin() — same "RLS holds even though SECURITY DEFINER bypasses it"
-- discipline used throughout this schema (see e.g. reactions.sql).
drop policy if exists "kpi_snapshots_select_admin" on public.kpi_snapshots;
create policy "kpi_snapshots_select_admin" on public.kpi_snapshots
  for select using (public.is_admin());

-- ============================================================
-- 3. create_kpi_snapshot(): computes the agreed KPI set from current
-- data and inserts one row per metric. Admin-gated (same pattern as
-- get_admin_stats in admin_stats.sql). Returns only the rows actually
-- inserted — RETURNING with ON CONFLICT DO NOTHING yields zero rows for
-- a metric that already has a snapshot for today's UTC day, which is the
-- caller-visible signal that a re-run was a no-op.
--
-- Every metric's numerator/denominator/rate logic is copied verbatim
-- from the KPI framework's own read-only report (no redefinition) — see
-- that report for the per-metric caveats this file doesn't repeat.
--
-- Admin guard: `auth.uid() is not null and not is_admin()` rather than a
-- plain `not is_admin()`. This function has no UI caller yet (out of
-- scope by requirement) — its only intended caller right now IS the
-- Supabase SQL Editor / dashboard connection, where auth.uid() is null
-- (there's no signed-in app session), so a plain is_admin() check would
-- make it uncallable from the one place it's actually meant to run. A
-- null auth.uid() means "trusted dashboard/service-role connection,"
-- already equivalent to raw SQL access — the check still fully blocks a
-- signed-in-but-non-admin app user, which is the actual threat model.
-- ============================================================
create or replace function public.create_kpi_snapshot()
returns setof public.kpi_snapshots
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_snapshot_at timestamptz := now();
begin
  if auth.uid() is not null and not public.is_admin() then
    raise exception 'Forbidden: admin only';
  end if;

  return query
  with

    -- Primary 1: First answer rate (7-day post-signup)
    cohort_7d as (
      select id, created_at from public.users
      where created_at <= v_snapshot_at - interval '7 days'
    ),
    cohort_7d_answered as (
      select
        count(*) as cohort_size,
        count(*) filter (
          where exists (
            select 1 from public.answers a
            where a.user_id = cohort_7d.id
              and a.created_at <= cohort_7d.created_at + interval '7 days'
          )
        ) as answered_within_7d
      from cohort_7d
    ),

    -- Primary 2: Returning-user rate
    returning_users as (
      select
        count(*) filter (where total_answers >= 1) as ever_answered,
        count(*) filter (where total_answers >= 1 and streak_last > created_at::date) as returned_later
      from public.users
    ),

    -- Primary 3: Answer -> received reaction/comment rate (30d)
    recent_answers as (
      select id from public.answers where created_at >= v_snapshot_at - interval '30 days'
    ),
    answer_engagement as (
      select
        count(*) as answers_in_period,
        count(*) filter (
          where exists (select 1 from public.reactions r where r.answer_id = recent_answers.id)
             or exists (select 1 from public.comments c where c.answer_id = recent_answers.id and c.is_flagged = false)
        ) as answers_with_engagement
      from recent_answers
    ),

    -- Primary 4 & 5: Reactions / Comments per core-active user (30d).
    -- user_id filtered NOT NULL on every branch — answers.user_id and
    -- comments.user_id are both nullable (guest rows); without this a
    -- guest row adds a phantom NULL "active user" and understates every
    -- per-user ratio.
    core_active as (
      select distinct user_id from public.answers   where created_at >= v_snapshot_at - interval '30 days' and user_id is not null
      union
      select distinct user_id from public.reactions where created_at >= v_snapshot_at - interval '30 days' and user_id is not null
      union
      select distinct user_id from public.comments  where created_at >= v_snapshot_at - interval '30 days' and user_id is not null
    ),
    core_active_count as ( select count(*) as n from core_active ),
    reactions_30d as (
      select count(*) as n from public.reactions where created_at >= v_snapshot_at - interval '30 days'
    ),
    comments_30d as (
      select count(*) as n from public.comments where created_at >= v_snapshot_at - interval '30 days' and is_flagged = false
    ),

    -- Primary 6: Follow -> subsequent return rate
    follow_return as (
      select
        count(distinct f.follower_id) as users_who_followed,
        count(distinct f.follower_id) filter (
          where exists (select 1 from public.answers a   where a.user_id = f.follower_id and a.created_at > f.created_at)
             or exists (select 1 from public.reactions r where r.user_id = f.follower_id and r.created_at > f.created_at)
             or exists (select 1 from public.comments c  where c.user_id = f.follower_id and c.created_at > f.created_at)
        ) as returned_after_follow
      from public.follows f
    ),

    -- Secondary: onboarding completion volume — deliberately not a rate
    -- (fires once per device; see the KPI framework's own caveat).
    onboarding_vol as (
      select count(*) as n from public.analytics_events where event_name = 'onboarding_completed'
    ),

    -- Secondary: daily_question_opened -> answer conversion.
    --
    -- Phase 9: the app-side daily_question_opened event now only fires for
    -- a genuine, still-open opportunity (app/(tabs)/index.tsx no longer
    -- fires it when a question resolves straight to "results" because the
    -- player already answered it). Pre-fix client builds could still emit
    -- an "opened" row for a re-open of an already-answered question,
    -- which both inflates opened_events and, because that re-open's own
    -- timestamp comes AFTER the existing answer, can never show as
    -- converted (a.created_at >= ae.created_at fails), deflating the rate.
    -- The `not exists` guard below re-derives "genuine opportunity" from
    -- the answers table itself rather than trusting the event alone, so
    -- it corrects this for historical rows too without rewriting
    -- analytics_events — no historical data is altered, only how this
    -- read-only query interprets it.
    daily_q_conv as (
      select
        count(*) as opened_events,
        count(*) filter (
          where exists (
            select 1 from public.answers a
            where a.user_id = ae.user_id
              and a.question_id = (ae.properties->>'question_id')::uuid
              and a.created_at >= ae.created_at
          )
        ) as followed_by_answer
      from public.analytics_events ae
      where ae.event_name = 'daily_question_opened'
        and ae.user_id is not null
        and ae.properties ? 'question_id'
        and not exists (
          select 1 from public.answers a2
          where a2.user_id = ae.user_id
            and a2.question_id = (ae.properties->>'question_id')::uuid
            and a2.created_at < ae.created_at
        )
    ),

    -- Secondary: analytics data freshness. Re-expressed numerically (so
    -- it fits this table's numeric rate column and can be trended like
    -- every other row) without changing what it measures: numerator =
    -- total event volume, denominator = distinct event names seen,
    -- rate = hours since the last recorded event (lower = fresher),
    -- sample_size = total event volume.
    freshness as (
      select
        min(created_at) as earliest_event,
        max(created_at) as latest_event,
        count(distinct event_name) as distinct_event_names,
        count(*) as total_events
      from public.analytics_events
    ),

    -- Every branch below feeds this single named CTE, so the final
    -- INSERT can select by column name instead of position — no alias
    -- list to keep in sync with a separate derived-table column order.
    computed as (

    select 'Primary'::text as kpi_group,
      'First answer rate (7-day post-signup)'::text as metric_name,
      answered_within_7d as numerator,
      cohort_size as denominator,
      case when cohort_size = 0 then null else round(100.0 * answered_within_7d / cohort_size, 1) end as rate,
      cohort_size as sample_size
    from cohort_7d_answered

    union all

    select 'Primary', 'Returning-user rate (streak_last > signup date)',
      returned_later, ever_answered,
      case when ever_answered = 0 then null else round(100.0 * returned_later / ever_answered, 1) end,
      ever_answered
    from returning_users

    union all

    select 'Primary', 'Answer -> received reaction/comment rate (30d)',
      answers_with_engagement, answers_in_period,
      case when answers_in_period = 0 then null else round(100.0 * answers_with_engagement / answers_in_period, 1) end,
      answers_in_period
    from answer_engagement

    union all

    select 'Primary', 'Reactions per core-active user (30d)',
      (select n from reactions_30d), (select n from core_active_count),
      case when (select n from core_active_count) = 0 then null
           else round((select n from reactions_30d)::numeric / (select n from core_active_count), 2) end,
      (select n from core_active_count)

    union all

    select 'Primary', 'Comments per core-active user (30d)',
      (select n from comments_30d), (select n from core_active_count),
      case when (select n from core_active_count) = 0 then null
           else round((select n from comments_30d)::numeric / (select n from core_active_count), 2) end,
      (select n from core_active_count)

    union all

    select 'Primary', 'Follow -> subsequent return rate',
      returned_after_follow, users_who_followed,
      case when users_who_followed = 0 then null else round(100.0 * returned_after_follow / users_who_followed, 1) end,
      users_who_followed
    from follow_return

    union all

    select 'Secondary', '[analytics] Onboarding completion volume (not a rate — see caveat)',
      n, null, null, n
    from onboarding_vol

    union all

    select 'Secondary', '[analytics] daily_question_opened -> answer conversion',
      followed_by_answer, opened_events,
      case when opened_events = 0 then null else round(100.0 * followed_by_answer / opened_events, 1) end,
      opened_events
    from daily_q_conv

    union all

    select 'Secondary', '[analytics] Analytics data freshness (rate = hours since last event)',
      total_events, distinct_event_names,
      case when latest_event is null then null
           else round((extract(epoch from (v_snapshot_at - latest_event)) / 3600.0)::numeric, 2) end,
      total_events
    from freshness

    ),

    -- Writable CTE: the actual insert. WITH...INSERT (not INSERT after a
    -- WITH-containing derived table) — same ordering this codebase's own
    -- feed_for_you.sql already had to fix once (WITH must precede
    -- INSERT). RETURNING here, then a plain SELECT * from this CTE below,
    -- avoids relying on RETURN QUERY wrapping a DML statement directly.
    ins as (
      insert into public.kpi_snapshots (snapshot_at, metric_name, kpi_group, numerator, denominator, rate, sample_size)
      select v_snapshot_at, metric_name, kpi_group, numerator, denominator, rate, sample_size
      from computed
      on conflict (metric_name, (public.kpi_snapshot_day(snapshot_at))) do nothing
      returning *
    )

  select * from ins;
end;
$$;

revoke all on function public.create_kpi_snapshot() from public;
grant execute on function public.create_kpi_snapshot() to authenticated;
grant execute on function public.create_kpi_snapshot() to service_role;

-- ============================================================
-- 4. get_kpi_trend(): read-only. Latest snapshot vs. the one immediately
-- before it, per metric. A metric with only one snapshot so far returns
-- nulls for every "previous_*"/"*_change" column (left join) rather than
-- fabricating a comparison point — consistent with requirement 6 ("the
-- first snapshot represents the current state").
--
-- Same admin guard reasoning as create_kpi_snapshot() above — a null
-- auth.uid() (SQL Editor / dashboard / service_role) is treated as
-- already-trusted, since this function has no UI caller yet either.
-- ============================================================
drop function if exists public.get_kpi_trend();
create or replace function public.get_kpi_trend()
returns table (
  kpi_group             text,
  metric_name           text,
  latest_snapshot_at    timestamptz,
  previous_snapshot_at  timestamptz,
  latest_numerator      bigint,
  previous_numerator    bigint,
  numerator_abs_change  numeric,
  latest_denominator    bigint,
  previous_denominator  bigint,
  latest_rate           numeric,
  previous_rate         numeric,
  rate_change           numeric,
  latest_sample_size    bigint,
  previous_sample_size  bigint
)
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    raise exception 'Forbidden: admin only';
  end if;

  return query
  with ranked as (
    select k.*, row_number() over (partition by k.metric_name order by k.snapshot_at desc) as rn
    from public.kpi_snapshots k
  ),
  latest as (select * from ranked where rn = 1),
  previous as (select * from ranked where rn = 2)
  select
    l.kpi_group,
    l.metric_name,
    l.snapshot_at,
    p.snapshot_at,
    l.numerator,
    p.numerator,
    (l.numerator - p.numerator)::numeric,
    l.denominator,
    p.denominator,
    l.rate,
    p.rate,
    (l.rate - p.rate),
    l.sample_size,
    p.sample_size
  from latest l
  left join previous p on p.metric_name = l.metric_name
  order by l.kpi_group, l.metric_name;
end;
$$;

revoke all on function public.get_kpi_trend() from public;
grant execute on function public.get_kpi_trend() to authenticated;
grant execute on function public.get_kpi_trend() to service_role;
