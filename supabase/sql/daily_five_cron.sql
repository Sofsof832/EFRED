-- daily_five_cron.sql — evening schedule for the KI-Vorschläge: every day
-- at 15:10 UTC (19:10 Dubai) the database asks the world-drafts Edge
-- Function for new drafts for tomorrow; the admins get a push and approve
-- them in the admin panel before 00:05 UTC, when ensure-daily-questions
-- (daily_cron.sql) fills the day.
-- DRAFT — NOT YET RUN IN PRODUCTION. Run after daily_five.sql and after
-- deploying the function (npx supabase functions deploy world-drafts --no-verify-jwt).
--
-- NO SECRET IN THIS FILE. The job reads two values from Supabase Vault at
-- run time. Create them once in the dashboard (Project Settings -> Vault ->
-- "Add new secret"), typing the values there:
--   name efred_functions_url  value https://<project-ref>.supabase.co/functions/v1
--   name efred_cron_secret    value the same value as the CRON_SECRET
--                             function secret (npx supabase secrets list
--                             shows that it exists, not its value)
-- This file stops without changing anything if either is missing.
--
-- Needs the pg_cron and pg_net extensions (enabled below if possible; on
-- Supabase they can also be switched on under Database -> Extensions).
-- Idempotent: the job is replaced, never duplicated.
-- Remove: select cron.unschedule(jobid) from cron.job where jobname = 'world-drafts-evening';

do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    create extension pg_cron;
    raise notice 'pg_cron: extension created';
  end if;
  if not exists (select 1 from pg_extension where extname = 'pg_net') then
    create extension pg_net;
    raise notice 'pg_net: extension created';
  end if;
end;
$$;

do $$
begin
  if to_regclass('vault.decrypted_secrets') is null then
    raise exception 'daily_five_cron: Supabase Vault is not available — nothing changed';
  end if;
  if not exists (select 1 from vault.decrypted_secrets where name = 'efred_functions_url'
                 and decrypted_secret like 'https://%/functions/v1') then
    raise exception 'daily_five_cron: Vault secret efred_functions_url (https://<ref>.supabase.co/functions/v1) missing — nothing changed';
  end if;
  if not exists (select 1 from vault.decrypted_secrets where name = 'efred_cron_secret'
                 and length(decrypted_secret) >= 16) then
    raise exception 'daily_five_cron: Vault secret efred_cron_secret missing or shorter than 16 characters — nothing changed';
  end if;
end;
$$;

do $$
declare
  v_jobid bigint;
begin
  select jobid into v_jobid from cron.job where jobname = 'world-drafts-evening';
  if v_jobid is not null then
    perform cron.unschedule(v_jobid);
  end if;
end;
$$;

select cron.schedule(
  'world-drafts-evening',
  '10 15 * * *',
  $job$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'efred_functions_url') || '/world-drafts',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'efred_cron_secret')
    ),
    body := '{"source": "cron"}'::jsonb,
    timeout_milliseconds := 10000
  );
  $job$
);

-- Check (read-only): the job exists, plus the last runs once it has fired.
select jobname, schedule, active from cron.job where jobname = 'world-drafts-evening';
-- Later: select status, return_message, start_time from cron.job_run_details
--        where jobid = (select jobid from cron.job where jobname = 'world-drafts-evening')
--        order by start_time desc limit 5;
-- The function's answer to each call: select status_code, content from net._http_response order by id desc limit 5;
