-- daily_picker_exclusions_precheck.sql — READ-ONLY production precheck for
-- daily_picker_exclusions.sql (Block 2A). Changes nothing: only SELECTs
-- against catalog views and public tables.
--
-- HOW TO RUN: the Supabase SQL editor shows only the LAST result set of a
-- multi-statement paste, so run each numbered block ON ITS OWN and copy
-- the result back. Order: 1 → 2 → 3 → A → B → C → D (→ 4 optional).
--
-- Expected values below were computed locally (PGlite, real Postgres
-- semantics) with EXACTLY the hash expressions of check 2 below — if you
-- edit those expressions, recompute these constants. Computed from the
-- repo files:
--   body = pg_proc.prosrc of _pick_daily_fallback_candidate(date, question_type[])
--   norm_md5  = md5 of the body with CR removed and all whitespace collapsed
--   logic_md5 = same, but with "--" comments removed first (so a pure
--               comment difference is told apart from a logic difference)
--
--   version                                   norm_md5                          logic_md5
--   current repo (new_questions_priority.sql,  285049998bfb300352f7d156466a7a1a  1328c51026b0d6810163f98d30bd7996
--     = daily_picker_exclusions_rollback.sql)
--   already migrated (daily_picker_exclusions) 1e9c63824a3f209b6b6f51b12c2d2ce6  88ab700897866d7549accd22b48cc0f4
--   older, no Tier 0 (daily_slot_groups.sql)   b4a3493e2d1ebfa135567c44343870bf  a9d5ba94588014304c07f95e2fdb0f6c

-- ============================================================
-- 1. Signature: every overload of the picker.
--    Expected: exactly ONE row, identity_args =
--    "p_today date, p_allowed_types question_type[]", security_definer = true,
--    config = {search_path=public, pg_temp}.
-- ============================================================
select p.oid::regprocedure                        as signature,
       pg_get_function_identity_arguments(p.oid)  as identity_args,
       pg_get_function_result(p.oid)              as result_type,
       p.prosecdef                                as security_definer,
       p.provolatile                              as volatility,
       p.proconfig                                as config,
       p.proacl                                   as acl
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname = '_pick_daily_fallback_candidate'
order by 1;

-- ============================================================
-- 2. One-table diagnosis (single result set). status: OK / CHECK / FAIL.
-- ============================================================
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
  select 5, 'picker_not_executable_by_public',
         case when (select not has_function_privilege('public', oid, 'execute') from picker) then 'OK' else 'CHECK' end,
         coalesce((select proacl::text from pg_proc where oid = (select oid from picker)), 'default acl (PUBLIC can execute)')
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

-- ============================================================
-- 3. Full live definition (for a by-hand comparison with
--    daily_picker_exclusions_rollback.sql if check 3 is not OK).
-- ============================================================
select pg_get_functiondef('public._pick_daily_fallback_candidate(date, public.question_type[])'::regprocedure);

-- ============================================================
-- A. Is Tier 0 (is_new) affected? Expected: 0.
--    >0 means some is_new rows would no longer be auto-picked (they'd
--    still be usable manually and in Party).
-- ============================================================
select count(*) as is_new_excluded
from public.questions q
where q.is_new and q.is_active and not q.is_daily
  and (q.profile_owner_id is not null or q.submitted_by_user_id is not null
       or q.category in ('profile','community','debate') or q.tier = 'adult');

-- ============================================================
-- B. Eligible automatic pool per slot group AFTER the change.
--    Every slot needs total_pool well above 0 (else the cron leaves it
--    empty). is_new_pool = how long Tier 0 still drives that slot.
-- ============================================================
select case when q.question_type in ('hot_take','judgment','dilemma','persuade','prediction') then 1
            when q.question_type in ('hypothetical','superlative','perspective') then 2
            else 3 end as slot,
       count(*) filter (where q.is_new) as is_new_pool,
       count(*) as total_pool
from public.questions q
where q.is_active and not q.is_daily
  and (q.category is null or (q.category not like 'couple_%' and q.category not like 'impostor%'
       and q.category not in ('profile','community','debate')))
  and q.profile_owner_id is null and q.submitted_by_user_id is null and q.tier <> 'adult'
group by 1 order by 1;

-- ============================================================
-- C. What the change removes from the AUTOMATIC pool (rows stay intact).
-- ============================================================
select q.category, q.tier, (q.profile_owner_id is not null) as profile_q,
       (q.submitted_by_user_id is not null) as community_q, count(*)
from public.questions q
where q.is_active and not q.is_daily
  and (q.profile_owner_id is not null or q.submitted_by_user_id is not null
       or q.category in ('profile','community','debate') or q.tier = 'adult')
group by 1,2,3,4 order by 5 desc;

-- ============================================================
-- D. History: were excluded kinds already published as daily questions?
--    source 'auto' = by the cron/picker (the risk this fixes),
--    'admin' = picked by hand (stays possible after the change).
--    Note: questions.source is the CURRENT value (cleared on demotion),
--    so for past days it is usually null — the category/tier columns are
--    the informative part.
-- ============================================================
select q.category, q.tier, q.source, count(*) as days_published, max(dl.daily_date) as last_date
from public.daily_question_log dl
join public.questions q on q.id = dl.question_id
where q.profile_owner_id is not null or q.submitted_by_user_id is not null
   or q.category in ('profile','community','debate') or q.tier = 'adult'
group by 1,2,3 order by 4 desc;

-- ============================================================
-- 4. (optional) Cron job present and active. Needs read access to the
--    cron schema; skip if it errors with "permission denied".
-- ============================================================
select jobid, jobname, schedule, command, active
from cron.job
where command like '%ensure_daily_questions%';
