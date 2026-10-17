-- today_approval_m1_precheck.sql — READ-ONLY production precheck for
-- today_approval_m1.sql. Changes nothing: ONE single SELECT over catalog
-- views (plus a count of staged daily rows). Safe inside
-- `begin transaction read only; … rollback;`.
--
-- HOW TO RUN: paste the whole file into the Supabase SQL editor, run it,
-- copy the one result table back:  nr | sub | check_name | status | detail
-- status: PASS / WARNING / FAIL / INFO. Run it BEFORE M1 and again AFTER
-- M1: check 0 must flip from "not applied" to "fully applied", check 8
-- (picker + ensure fingerprints) must stay identical — M1 must not change
-- the live Today selection.
--
-- Nothing is assumed: every function, signature, grant, trigger and policy
-- is looked up in the catalog. No answer or question texts are returned.
-- Not inspectable from here: pg_cron jobs (cron schema may be absent or
-- unreadable) — check `select jobname, command from cron.job` separately
-- before retiring admin_set_daily_question.
with
qcols as (
  select a.attname::text as col from pg_attribute a
  where a.attrelid = 'public.questions'::regclass and a.attnum > 0 and not a.attisdropped
),
m1 as (
  select
    (select count(*) from qcols where col in ('today_status', 'today_reviewed_at', 'today_reviewed_by', 'today_review_note')) as cols,
    exists (select 1 from pg_constraint where conrelid = 'public.questions'::regclass and conname = 'questions_today_status_check') as constraint_ok,
    to_regclass('public.idx_questions_today_approved') is not null as index_ok,
    exists (select 1 from pg_trigger where tgrelid = 'public.questions'::regclass and tgname = 'questions_today_status_guard' and not tgisinternal) as trigger_ok,
    to_regprocedure('public.questions_today_status_guard()') is not null as guard_fn_ok,
    to_regprocedure('public.admin_set_today_status(uuid, text, text)') is not null as rpc_ok
),
roles as (
  select exists (select 1 from pg_roles where rolname = 'anon') as anon,
         exists (select 1 from pg_roles where rolname = 'authenticated') as auth,
         exists (select 1 from pg_roles where rolname = 'service_role') as service
),
fns as (
  select p.oid, n.nspname, p.proname, pg_get_function_identity_arguments(p.oid) as args,
         p.prosecdef, coalesce(array_to_string(p.proconfig, ','), 'no config') as config, p.prosrc
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'auth')
),
priv as (
  select f.oid, f.proname, f.args,
         case when (select anon from roles) then has_function_privilege('anon', f.oid, 'execute') end as anon_x,
         case when (select auth from roles) then has_function_privilege('authenticated', f.oid, 'execute') end as auth_x,
         has_function_privilege('public', f.oid, 'execute') as public_x
  from fns f where f.nspname = 'public'
),
content_writers as (
  select f.proname, f.args, f.prosecdef from fns f
  where f.nspname = 'public'
    and f.prosrc ~* 'update\s+public\.questions'
    and f.prosrc ~* '(text_de|text_ar|text_en|question_type)\s*='
),
trg as (
  select t.tgname,
         case when t.tgtype & 2 = 2 then 'BEFORE' else 'AFTER' end as timing,
         concat_ws('/', case when t.tgtype & 4 = 4 then 'INSERT' end, case when t.tgtype & 16 = 16 then 'UPDATE' end,
                        case when t.tgtype & 8 = 8 then 'DELETE' end) as events,
         pn.nspname || '.' || p.proname as fn, t.tgenabled::text as enabled
  from pg_trigger t join pg_proc p on p.oid = t.tgfoid join pg_namespace pn on pn.oid = p.pronamespace
  where t.tgrelid = 'public.questions'::regclass and not t.tgisinternal
),
pol as (
  select policyname, cmd, array_to_string(roles, ',') as roles from pg_policies
  where schemaname = 'public' and tablename = 'questions'
),
rel as (
  select c.relrowsecurity, c.relforcerowsecurity, pg_get_userbyid(c.relowner) as owner
  from pg_class c where c.oid = 'public.questions'::regclass
),
fp as (
  select 'picker' as fn,
         md5(btrim(regexp_replace(regexp_replace(replace(prosrc, E'\r', ''), '--[^\n]*', '', 'g'), '\s+', ' ', 'g'))) as logic
  from pg_proc where oid = to_regprocedure('public._pick_daily_fallback_candidate(date, public.question_type[])')
  union all
  select 'ensure', md5(btrim(regexp_replace(regexp_replace(replace(prosrc, E'\r', ''), '--[^\n]*', '', 'g'), '\s+', ' ', 'g')))
  from pg_proc where oid = to_regprocedure('public.ensure_daily_questions()')
)
select * from (

  -- ── 0. M1 state ──
  select 0 as nr, 0 as sub, 'm1_state' as check_name,
         case when cols = 0 and not constraint_ok and not index_ok and not trigger_ok and not guard_fn_ok and not rpc_ok then 'PASS'
              when cols = 4 and constraint_ok and index_ok and trigger_ok and guard_fn_ok and rpc_ok then 'PASS'
              else 'WARNING' end as status,
         case when cols = 0 and not constraint_ok and not index_ok and not trigger_ok and not guard_fn_ok and not rpc_ok then 'M1 not applied yet'
              when cols = 4 and constraint_ok and index_ok and trigger_ok and guard_fn_ok and rpc_ok then 'M1 fully applied'
              else 'M1 PARTIALLY present — review before (re)running' end
         || ': today_* columns=' || cols || '/4, check constraint=' || constraint_ok || ', index=' || index_ok
         || ', guard trigger=' || trigger_ok || ', guard function=' || guard_fn_ok || ', admin_set_today_status=' || rpc_ok as detail
  from m1

  -- ── 1. prerequisites: is_admin(), auth.uid(), roles, admin_flags ──
  union all
  select 1, 0, 'prerequisites',
         case when to_regprocedure('public.is_admin()') is null or to_regprocedure('auth.uid()') is null then 'FAIL'
              when not (select anon and auth from roles) then 'WARNING'
              else 'PASS' end,
         'is_admin()=' || coalesce((select 'present, security_definer=' || prosecdef || ', ' || config || ', returns '
                                           || pg_get_function_result(oid) from fns where nspname = 'public' and proname = 'is_admin' and args = ''), 'MISSING')
         || '; auth.uid()=' || case when to_regprocedure('auth.uid()') is null then 'MISSING' else 'present' end
         || '; admin_flags table=' || (to_regclass('public.admin_flags') is not null)
         || '; roles anon/authenticated/service_role=' || (select anon || '/' || auth || '/' || service from roles)
  union all
  select 1, 1, 'prerequisites', 'INFO',
         'is_admin() execute: anon=' || coalesce(anon_x::text, 'role missing') || ', authenticated=' || coalesce(auth_x::text, 'role missing') || ', PUBLIC=' || public_x
  from priv where proname = 'is_admin' and args = ''

  -- ── 2. admin_update_question overloads (content write path) ──
  union all
  select 2, 0, 'admin_update_question',
         case when (select count(*) from fns where nspname = 'public' and proname = 'admin_update_question') = 0 then 'WARNING'
              when (select count(*) from fns where nspname = 'public' and proname = 'admin_update_question') > 1 then 'WARNING'
              else 'PASS' end,
         'overloads=' || (select count(*) from fns where nspname = 'public' and proname = 'admin_update_question')
         || ' (repo expects exactly 1: the 7-arg version; any overload is still covered by the table trigger)'
  union all
  select 2, row_number() over (order by p.args)::int, 'admin_update_question', 'INFO',
         'admin_update_question(' || p.args || ') security_definer=' || f.prosecdef || ' execute anon=' || coalesce(p.anon_x::text, '-')
         || ' authenticated=' || coalesce(p.auth_x::text, '-') || ' PUBLIC=' || p.public_x
  from priv p join fns f on f.oid = p.oid where p.proname = 'admin_update_question'

  -- ── 3. every function that writes question content ──
  union all
  select 3, 0, 'content_write_paths', 'INFO',
         'functions writing text_de/text_ar/text_en/question_type on public.questions=' || (select count(*) from content_writers)
         || ' — all covered by the M1 table trigger (it does not depend on which RPC writes)'
  union all
  select 3, row_number() over (order by proname, args)::int, 'content_write_paths', 'INFO',
         proname || '(' || args || ') security_definer=' || prosecdef
  from content_writers

  -- ── 4. triggers on public.questions ──
  union all
  select 4, 0, 'questions_triggers',
         case when exists (select 1 from trg where tgname = 'questions_today_status_guard') and not (select trigger_ok from m1) then 'WARNING'
              else 'PASS' end,
         'triggers=' || (select count(*) from trg) || '; BEFORE INSERT/UPDATE: '
         || coalesce((select string_agg(tgname, ', ' order by tgname) from trg where timing = 'BEFORE'), 'none')
         || ' — M1 adds questions_today_status_guard (independent of updated_at / is_new triggers)'
  union all
  select 4, row_number() over (order by timing, tgname)::int, 'questions_triggers', 'INFO',
         tgname || ' | ' || timing || ' ' || events || ' | fn=' || fn || ' | enabled=' || enabled
  from trg

  -- ── 5. RLS, policies, table privileges on public.questions ──
  union all
  select 5, 0, 'questions_access',
         case when not (select relrowsecurity from rel) then 'FAIL'
              when exists (select 1 from pol where cmd in ('UPDATE', 'INSERT', 'ALL') and roles ~ '(^|,)(public|anon|authenticated)(,|$)') then 'WARNING'
              else 'PASS' end,
         'rls=' || (select relrowsecurity from rel) || ' force=' || (select relforcerowsecurity from rel) || ' owner=' || (select owner from rel)
         || '; client write policies (INSERT/UPDATE/ALL for public/anon/authenticated)='
         || (select count(*) from pol where cmd in ('UPDATE', 'INSERT', 'ALL') and roles ~ '(^|,)(public|anon|authenticated)(,|$)')
         || '; table privileges authenticated insert/update='
         || case when (select auth from roles) then has_table_privilege('authenticated', 'public.questions', 'INSERT') || '/' || has_table_privilege('authenticated', 'public.questions', 'UPDATE') else 'role missing' end
         || ', anon insert/update='
         || case when (select anon from roles) then has_table_privilege('anon', 'public.questions', 'INSERT') || '/' || has_table_privilege('anon', 'public.questions', 'UPDATE') else 'role missing' end
         || ' (privileges alone are harmless while RLS has no write policy; the M1 trigger blocks today_* writes by anon/authenticated regardless)'
  union all
  select 5, row_number() over (order by policyname)::int, 'questions_access',
         case when cmd in ('UPDATE', 'INSERT', 'ALL') and roles ~ '(^|,)(public|anon|authenticated)(,|$)' then 'WARNING' else 'PASS' end,
         policyname || ' | ' || cmd || ' | roles=' || roles
  from pol

  -- ── 6. legacy admin_set_daily_question (to be retired later, not in M1) ──
  union all
  select 6, 0, 'legacy_admin_set_daily_question',
         case when not exists (select 1 from fns where nspname = 'public' and proname = 'admin_set_daily_question') then 'PASS'
              when exists (select 1 from priv where proname = 'admin_set_daily_question' and (coalesce(anon_x, false) or public_x)) then 'WARNING'
              else 'INFO' end,
         case when not exists (select 1 from fns where nspname = 'public' and proname = 'admin_set_daily_question') then 'not present live'
              else 'present: ' || (select string_agg('admin_set_daily_question(' || p.args || ') security_definer=' || f.prosecdef
                                                     || ' execute anon=' || coalesce(p.anon_x::text, '-') || ' authenticated=' || coalesce(p.auth_x::text, '-')
                                                     || ' PUBLIC=' || p.public_x, '; ')
                                   from priv p join fns f on f.oid = p.oid where p.proname = 'admin_set_daily_question')
                   || '; referenced by other functions: '
                   || coalesce((select string_agg(proname || '(' || args || ')', ', ') from fns
                                where nspname = 'public' and proname <> 'admin_set_daily_question'
                                  and prosrc ilike '%admin_set_daily_question%'), 'none')
                   || ' (app repo: no caller; cron jobs: check separately)' end

  -- ── 7. daily RPCs that M3 will change later (signatures only) ──
  union all
  select 7, row_number() over (order by f.proname, f.args)::int, 'daily_rpcs_for_m3', 'INFO',
         f.proname || '(' || f.args || ') security_definer=' || f.prosecdef || ' ' || f.config
         || ' execute anon=' || coalesce(p.anon_x::text, '-') || ' authenticated=' || coalesce(p.auth_x::text, '-')
  from fns f join priv p on p.oid = f.oid
  where f.proname in ('admin_set_daily_slot', 'admin_confirm_daily_questions', 'ensure_daily_questions', '_pick_daily_fallback_candidate', 'get_random_question')

  -- ── 8. picker / ensure fingerprints (must be identical before and after M1) ──
  union all
  select 8, 0, 'today_selection_unchanged',
         case when (select logic from fp where fn = 'picker') = '88ab700897866d7549accd22b48cc0f4'
               and (select logic from fp where fn = 'ensure') = '36a763580a830db9720773c664dcf330' then 'PASS' else 'WARNING' end,
         'picker logic_md5=' || coalesce((select logic from fp where fn = 'picker'), 'MISSING')
         || case (select logic from fp where fn = 'picker') when '88ab700897866d7549accd22b48cc0f4' then ' (daily_picker_exclusions.sql, Block 2A)' else ' (not the expected 2A version)' end
         || '; ensure logic_md5=' || coalesce((select logic from fp where fn = 'ensure'), 'MISSING')
         || case (select logic from fp where fn = 'ensure') when '36a763580a830db9720773c664dcf330' then ' (daily_slot_groups.sql)' else ' (not the expected version)' end
         || ' — M1 must leave both unchanged'

  -- ── 9. staged rows without slot (left untouched by M1) ──
  union all
  select 9, 0, 'staged_without_slot', 'INFO',
         'is_daily and daily_slot null=' || (select count(*) from public.questions where is_daily and daily_slot is null)
         || ', of which daily_date null=' || (select count(*) from public.questions where is_daily and daily_slot is null and daily_date is null)
         || ' — not touched by M1 (separate cleanup decision)'
  union all
  select 9, row_number() over (order by id)::int, 'staged_without_slot', 'INFO',
         'id=' || id || ' daily_date=' || coalesce(daily_date::text, 'null') || ' category=' || category
  from public.questions where is_daily and daily_slot is null

) checks
order by nr, sub;
