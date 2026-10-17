-- daily_picker_exclusions_precheck_block2.sql — READ-ONLY. Block 2 of
-- daily_picker_exclusions_precheck.sql as a standalone file, so it can be
-- pasted into the Supabase SQL editor as-is: ONE statement, ONE result set
-- of exactly 12 rows (nr, check_name, status, detail). Changes nothing —
-- only SELECTs against catalog views and public.questions.
--
-- Rows 1-4 and 6-12 are identical to Block 2 of the precheck (same call
-- check, same hash expressions, same expected constants — recompute those
-- constants if you edit the h CTE). Only row 5 differs; see below.
--
--   version                                   norm_md5                          logic_md5
--   current repo (new_questions_priority.sql,  285049998bfb300352f7d156466a7a1a  1328c51026b0d6810163f98d30bd7996
--     = daily_picker_exclusions_rollback.sql)
--   already migrated (daily_picker_exclusions) 1e9c63824a3f209b6b6f51b12c2d2ce6  88ab700897866d7549accd22b48cc0f4
--   older, no Tier 0 (daily_slot_groups.sql)   b4a3493e2d1ebfa135567c44343870bf  a9d5ba94588014304c07f95e2fdb0f6c
--
-- Row 5 (picker_execute_privileges) checks EXECUTE separately for PUBLIC,
-- anon, authenticated and service_role. A missing PUBLIC grant proves
-- nothing about anon/authenticated: Supabase's default privileges grant
-- EXECUTE on new functions in public to those roles directly, and
-- "revoke ... from public" does not touch those grants. Each role is
-- looked up in pg_roles (a missing role is reported, not an error) and
-- tested with has_function_privilege(role_oid, ...), which also counts
-- privileges held via PUBLIC or role membership.
--   status OK    = PUBLIC, anon and authenticated all cannot execute
--   status CHECK = at least one of them can (or the picker is missing)
--   service_role is informational only and never changes the status.
--   acl shows the effective ACL (NULL proacl = owner default, PUBLIC can execute).

with picker as (
  -- Resolved by type, not by the printed argument text (that text depends
  -- on the session's search_path).
  select p.oid, p.prosrc
  from pg_proc p
  where p.oid = to_regprocedure('public._pick_daily_fallback_candidate(date, public.question_type[])')
),
h as (
  select md5(btrim(regexp_replace(replace(prosrc, E'\r', ''), '\s+', ' ', 'g'))) as norm_md5,
         md5(btrim(regexp_replace(regexp_replace(replace(prosrc, E'\r', ''), '--[^\n]*', '', 'g'), '\s+', ' ', 'g'))) as logic_md5
  from picker
),
ensure_fn as (
  select p.prosrc from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'ensure_daily_questions'
),
privs as (
  -- Effective EXECUTE per role, each evaluated on its own.
  select r.ord, r.label,
         r.label = 'PUBLIC' or exists (select 1 from pg_roles ro where ro.rolname = r.label) as role_exists,
         case when r.label = 'PUBLIC'
              then (select has_function_privilege('public', pk.oid, 'execute') from picker pk)
              else (select has_function_privilege(ro.oid, pk.oid, 'execute')
                    from pg_roles ro cross join picker pk where ro.rolname = r.label)
         end as can_exec
  from (values (1, 'PUBLIC'), (2, 'anon'), (3, 'authenticated'), (4, 'service_role')) as r(ord, label)
)
select * from (
  select 1 as nr, 'picker_overload_count' as check_name,
         case when (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                    where n.nspname = 'public' and p.proname = '_pick_daily_fallback_candidate') = 1
              then 'OK' else 'CHECK' end as status,
         (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'public' and p.proname = '_pick_daily_fallback_candidate')::text as detail
  union all
  select 2, 'picker_2arg_exists',
         case when exists (select 1 from picker) then 'OK' else 'FAIL' end,
         coalesce((select oid::regprocedure::text from picker), 'missing')
  union all
  select 3, 'picker_live_version',
         case (select logic_md5 from h)
           when '1328c51026b0d6810163f98d30bd7996' then 'OK'
           when '88ab700897866d7549accd22b48cc0f4' then 'CHECK'
           else 'FAIL' end,
         case (select logic_md5 from h)
           when '1328c51026b0d6810163f98d30bd7996' then 'logic = current repo (new_questions_priority.sql)'
             || case when (select norm_md5 from h) = '285049998bfb300352f7d156466a7a1a' then ', comments identical' else ', comments differ only' end
           when '88ab700897866d7549accd22b48cc0f4' then 'ALREADY MIGRATED (daily_picker_exclusions.sql is live)'
           when 'a9d5ba94588014304c07f95e2fdb0f6c' then 'OLDER version without Tier 0 (daily_slot_groups.sql) — new_questions_priority.sql never applied'
           else 'UNKNOWN body, logic_md5=' || coalesce((select logic_md5 from h), 'n/a') || ' — compare query 3 by hand'
         end
  union all
  select 4, 'picker_security_definer_and_search_path',
         case when (select p.prosecdef and p.proconfig = array['search_path=public, pg_temp'] from pg_proc p where p.oid = (select oid from picker))
              then 'OK' else 'CHECK' end,
         coalesce((select p.prosecdef::text || ' / ' || coalesce(array_to_string(p.proconfig, ','), 'no config') from pg_proc p where p.oid = (select oid from picker)), 'n/a')
  union all
  select 5, 'picker_execute_privileges',
         case when not exists (select 1 from picker) then 'CHECK'
              when exists (select 1 from privs where label <> 'service_role' and can_exec) then 'CHECK'
              else 'OK' end,
         case when not exists (select 1 from picker) then 'picker missing'
              else (select string_agg(label || '=' || case when not role_exists then 'role missing'
                                                           when can_exec then 'YES' else 'no' end,
                                      ' ' order by ord) from privs)
                   || ' | acl=' || (select coalesce(p.proacl, acldefault('f', p.proowner))::text
                                    from pg_proc p where p.oid = (select oid from picker))
         end
  union all
  select 6, 'ensure_daily_questions_calls_2arg_picker',
         case when (select prosrc from ensure_fn) like '%_pick_daily_fallback_candidate(v_today, v_allowed_types)%'
              then 'OK' else 'FAIL' end,
         case when exists (select 1 from ensure_fn) then 'ensure_daily_questions found' else 'ensure_daily_questions missing' end
  union all
  select 7, 'other_functions_calling_picker',
         case when exists (
           select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname not in ('_pick_daily_fallback_candidate', 'ensure_daily_questions')
             and p.prosrc like '%_pick_daily_fallback_candidate%') then 'CHECK' else 'OK' end,
         coalesce((select string_agg(p.proname, ', ') from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname not in ('_pick_daily_fallback_candidate', 'ensure_daily_questions')
             and p.prosrc like '%_pick_daily_fallback_candidate%'), 'none')
  union all
  select 8, 'columns_used_by_migration_exist',
         case when (select count(*) from information_schema.columns
                    where table_schema = 'public' and table_name = 'questions'
                      and column_name in ('profile_owner_id', 'submitted_by_user_id', 'tier', 'category',
                                          'is_new', 'question_type', 'is_active', 'is_daily')) = 8
              then 'OK' else 'FAIL' end,
         (select string_agg(column_name || ':' || data_type, ', ' order by column_name) from information_schema.columns
          where table_schema = 'public' and table_name = 'questions'
            and column_name in ('profile_owner_id', 'submitted_by_user_id', 'tier', 'category',
                                'is_new', 'question_type', 'is_active', 'is_daily'))
  union all
  select 9, 'question_tier_has_adult',
         case when exists (select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid
                           where t.typname = 'question_tier' and e.enumlabel = 'adult') then 'OK' else 'FAIL' end,
         (select string_agg(e.enumlabel, ',' order by e.enumsortorder) from pg_enum e join pg_type t on t.oid = e.enumtypid
          where t.typname = 'question_tier')
  union all
  select 10, 'daily_question_log_exists',
         case when to_regclass('public.daily_question_log') is not null then 'OK' else 'FAIL' end,
         coalesce(to_regclass('public.daily_question_log')::text, 'missing')
  union all
  select 11, 'is_new_trigger_present',
         case when exists (select 1 from pg_trigger where tgname = 'trg_clear_is_new_on_daily_publish' and not tgisinternal)
              then 'OK' else 'CHECK' end,
         'trg_clear_is_new_on_daily_publish'
  union all
  select 12, 'todays_published_slots',
         case when (select count(*) from public.questions where is_daily and daily_slot in (1,2,3) and daily_date = current_date) = 3
              then 'OK' else 'CHECK' end,
         (select coalesce(string_agg(daily_slot::text || ':' || coalesce(source, 'null') || ':' || coalesce(category, 'null') || ':' || tier::text, ' | ' order by daily_slot), 'none')
          from public.questions where is_daily and daily_slot in (1,2,3))
          || ' (current_date=' || current_date::text || ', tz=' || current_setting('TimeZone') || ')'
) checks
order by nr;
