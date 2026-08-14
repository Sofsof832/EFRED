-- daily_cron.sql: schedules ensure_daily_questions() (supabase/sql/
-- daily_fallback.sql) to run once a day via pg_cron, independent of
-- anyone opening the app. Before this, the function only ever fired from
-- questions.getDaily() (lib/supabase.ts) on the first fetch of the day,
-- so a day nobody played produced no daily_question_log row at all —
-- confirmed missing in the live data for 2026-08-07, 09, 10, 11 and 12.
-- That in turn means those five days can never show up in
-- get_weekly_archive (supabase/sql/weekly_archive.sql), which reads only
-- from daily_question_log. This file does not and cannot backfill those
-- five days — there is no record anywhere of what would have been asked
-- on them. It only stops the gap from growing going forward.
--
-- Timezone, read before touching the schedule string below: the
-- database's TIMEZONE setting is UTC (confirmed via
-- current_setting('TIMEZONE') on 2026-08-14), and
-- ensure_daily_questions() keys entirely on current_date with no
-- timezone conversion of its own, so its notion of "today" has always
-- rolled over at 00:00 UTC — i.e. 04:00 Asia/Dubai, not Dubai midnight.
-- This is pre-existing behavior of the function; this file does not
-- change it. '5 0 * * *' (00:05 UTC) is chosen specifically to fire just
-- after that existing UTC rollover. Scheduling at Dubai midnight instead
-- (20:05 UTC) would fire while current_date in the database is still
-- yesterday, find 3 already-published slots, and no-op every single
-- night. Do not "fix" this to Dubai time without also changing
-- ensure_daily_questions()'s day-boundary logic itself — that's a
-- separate product decision, not part of this job.

-- Enable pg_cron if needed, and report whether it already was — this is
-- a schema-level change worth surfacing, not something to silently do.
do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    create extension pg_cron;
    raise notice 'pg_cron: extension created (was NOT previously enabled)';
  else
    raise notice 'pg_cron: extension already enabled, left as-is';
  end if;
end;
$$;

-- Idempotent (re)scheduling: unschedule any existing job with this name
-- first (by jobid, the overload guaranteed to exist across pg_cron
-- versions) so re-running this file replaces the job instead of
-- duplicating it.
do $$
declare
  existing_jobid bigint;
begin
  select jobid into existing_jobid
  from cron.job
  where jobname = 'ensure-daily-questions';

  if existing_jobid is not null then
    perform cron.unschedule(existing_jobid);
    raise notice 'ensure-daily-questions: existing job (id %) unscheduled, will be replaced', existing_jobid;
  else
    raise notice 'ensure-daily-questions: no existing job found, scheduling fresh';
  end if;
end;
$$;

-- Safety note on why this is fine to fire mid-session: verified in
-- ensure_daily_questions()'s own source (supabase/sql/daily_fallback.sql)
-- that it counts today's published slots first and returns immediately
-- if all 3 already exist — it never reaches the advisory lock or any
-- update statement in that case. A cron fire on a day someone already
-- opened the app (or answered) touches nothing.
select cron.schedule(
  'ensure-daily-questions',
  '5 0 * * *',
  $$select public.ensure_daily_questions();$$
);
