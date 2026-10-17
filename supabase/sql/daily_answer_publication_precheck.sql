-- daily_answer_publication_precheck.sql — READ-ONLY production precheck for
-- daily_answer_publication.sql. Changes nothing: one single SELECT over
-- catalog views and public tables (no INSERT/UPDATE/DELETE/DDL). Safe to run
-- inside `begin transaction read only; … rollback;`.
--
-- HOW TO RUN: paste the whole file into the Supabase SQL editor and run it.
-- It is ONE statement, so the editor shows its one result table:
--   nr | sub | check_name | status | detail
-- status is PASS, WARNING or FAIL. Copy the whole table back for review.
-- Rows with sub > 0 are details of their check (one per answer/trigger/
-- policy/...). No answer texts are returned — only ids, days and counts.
--
-- Works before AND after the migration: answers.daily_date is read via
-- to_jsonb(a)->>'daily_date' (NULL while the column doesn't exist yet), so
-- the projection always reflects the live state, not earlier results.
-- Uses the session's current_date / time zone exactly like the migration.
--
-- WHAT EACH CHECK EXPECTS (current repo + known production state):
--  0  migration_state            PASS  nothing of the migration exists yet;
--                                      FAIL if the OBSOLETE (question, user)
--                                      index idx_answers_one_daily_per_user_per_question
--                                      exists (must be clarified first)
--  1  publication_log            PASS  every live is_daily question with a
--                                      daily_date has its daily_question_log
--                                      row; trg_log_daily_question_use sits on
--                                      public.questions, calls
--                                      public.log_daily_question_use() and is
--                                      enabled (a same-named trigger elsewhere
--                                      does not count)
--  2  backfill_duplicate_pairs   PASS  exactly 8 (user, question) pairs /
--                                      16 rows: 7 pairs dated + left_null,
--                                      aede6b73… dated on 2026-08-08 and
--                                      2026-09-09. WARNING = unexpected extra
--                                      pairs/rows (listed), FAIL = aede6b73
--                                      not resolved to its two days
--  3  backfill_conflicts         PASS  0 keys (user, question, daily_date)
--                                      with more than one dated row
--  4  unmapped_answers           WARNING if > 0 answers have no publication
--                                      on/before their day (expected: only
--                                      answers older than daily_question_log,
--                                      i.e. before 2026-07-26); FAIL if any of
--                                      them is from the last 8 days
--  5  answers_triggers           PASS  the known triggers exist; nothing named
--                                      set_answer_daily_date yet; no BEFORE
--                                      INSERT trigger sorts after it
--  6  policies_and_privileges    PASS  no client UPDATE policy on answers; RLS
--                                      on daily_question_log without FORCE;
--                                      the migration's role can read it;
--                                      authenticated has table-level INSERT/
--                                      SELECT on answers (covers the new column)
--  7  timezone                   PASS  session and role/database settings UTC
--  8  get_weekly_archive         PASS  live body = question_attribution_display
--                                      .sql (the version migration + rollback
--                                      replace); WARNING = already migrated;
--                                      FAIL = differs, compare by hand
with
-- ── answers in the rule's scope, with the projected publication day ──
ans as (
  select a.id, a.user_id, a.question_id, a.created_at,
         nullif(to_jsonb(a) ->> 'daily_date', '')::date as existing_pub
  from public.answers a
  where a.room_id is null and a.is_profile_question = false and a.user_id is not null
),
proj as (
  select s.*,
         coalesce(s.existing_pub,
           (select max(l.daily_date) from public.daily_question_log l
             where l.question_id = s.question_id and l.daily_date <= s.created_at::date)) as pub
  from ans s
),
ranked as (
  select p.*,
         row_number() over (partition by p.user_id, p.question_id, p.pub
                            order by (p.existing_pub is null), p.created_at, p.id) as rn,
         count(*) over (partition by p.user_id, p.question_id) as per_question
  from proj p
),
outcome as (
  select r.*,
         case when r.pub is null then 'unmapped'
              when r.rn = 1 then 'dated'
              else 'left_null' end as backfill
  from ranked r
),
pairs as (
  select o.user_id, o.question_id,
         count(*) as n,
         count(*) filter (where o.backfill = 'dated') as dated,
         count(*) filter (where o.backfill = 'left_null') as left_null,
         count(*) filter (where o.backfill = 'unmapped') as unmapped,
         count(distinct o.pub) filter (where o.backfill = 'dated') as dated_days,
         string_agg(o.pub::text, ',' order by o.pub) filter (where o.backfill = 'dated') as dated_list
  from outcome o
  where o.per_question > 1
  group by o.user_id, o.question_id
),
pair_status as (
  select pr.*,
         case
           when pr.question_id = 'aede6b73-0cc6-49d4-9731-2b08210e693e'::uuid then
             case when pr.n = 2 and pr.dated = 2 and pr.dated_list = '2026-08-08,2026-09-09' then 'PASS' else 'FAIL' end
           when pr.n = 2 and pr.dated = 1 and pr.left_null = 1 then 'PASS'
           when pr.n = 2 and pr.dated = 2 and pr.dated_days = 2 then 'WARNING' -- another re-publication pair (legitimate, but not in the known list)
           else 'WARNING'
         end as status
  from pairs pr
),
-- ── catalog facts ──
trg as (
  select t.tgname,
         case when t.tgtype & 2 = 2 then 'BEFORE' when t.tgtype & 64 = 64 then 'INSTEAD OF' else 'AFTER' end as timing,
         concat_ws('/',
           case when t.tgtype & 4 = 4 then 'INSERT' end,
           case when t.tgtype & 16 = 16 then 'UPDATE' end,
           case when t.tgtype & 8 = 8 then 'DELETE' end,
           case when t.tgtype & 32 = 32 then 'TRUNCATE' end) as events,
         t.tgtype & 2 = 2 and t.tgtype & 4 = 4 as before_insert,
         t.tgenabled,
         pn.nspname || '.' || p.proname as fn,
         p.prosecdef,
         coalesce(array_to_string(p.proconfig, ','), 'no config') as config
  from pg_trigger t
  join pg_proc p on p.oid = t.tgfoid
  join pg_namespace pn on pn.oid = p.pronamespace
  where t.tgrelid = 'public.answers'::regclass and not t.tgisinternal
),
pol as (
  select tablename, policyname, cmd, array_to_string(roles, ',') as roles, permissive
  from pg_policies
  where schemaname = 'public' and tablename in ('answers', 'daily_question_log')
),
rel as (
  select c.relname, c.relrowsecurity, c.relforcerowsecurity, pg_get_userbyid(c.relowner) as owner
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relname in ('answers', 'daily_question_log')
),
role_exists as (
  select exists (select 1 from pg_roles where rolname = 'anon') as anon,
         exists (select 1 from pg_roles where rolname = 'authenticated') as auth
),
col as (
  select exists (
    select 1 from pg_attribute
    where attrelid = 'public.answers'::regclass and attname = 'daily_date' and not attisdropped
  ) as daily_date_exists
),
archive as (
  select p.oid,
         md5(btrim(regexp_replace(replace(p.prosrc, E'\r', ''), '\s+', ' ', 'g'))) as norm_md5,
         pg_get_function_identity_arguments(p.oid) as args,
         replace(pg_get_function_result(p.oid), 'public.', '') as result,
         p.prosecdef,
         coalesce(array_to_string(p.proconfig, ','), 'no config') as config
  from pg_proc p
  where p.oid = to_regprocedure('public.get_weekly_archive(int)')
),
-- The publication-log trigger, identified by table + function, not by name
-- alone: it only counts if it sits on public.questions, calls
-- public.log_daily_question_use() and is enabled. A same-named trigger on
-- another table (or calling another function) is listed but not valid.
logtrg as (
  select t.tgrelid::regclass::text as on_table,
         pn.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as fn,
         t.tgenabled::text as enabled,
         coalesce(t.tgrelid = to_regclass('public.questions')
                  and t.tgfoid = to_regprocedure('public.log_daily_question_use()')
                  and t.tgenabled <> 'D', false) as valid
  from pg_trigger t
  join pg_proc p on p.oid = t.tgfoid
  join pg_namespace pn on pn.oid = p.pronamespace
  where t.tgname = 'trg_log_daily_question_use' and not t.tgisinternal
),
tz as (
  select current_setting('TimeZone') as session_tz,
         (select string_agg(coalesce(r.rolname, '(all roles)') || '@' || coalesce(d.datname, '(all dbs)') || ':' || c, '; ')
            from pg_db_role_setting s
            left join pg_roles r on r.oid = s.setrole
            left join pg_database d on d.oid = s.setdatabase
            cross join lateral unnest(s.setconfig) c
           where c ilike 'timezone=%') as overrides,
         (select count(*)
            from pg_db_role_setting s
            cross join lateral unnest(s.setconfig) c
           where c ilike 'timezone=%'
             and lower(btrim(split_part(c, '=', 2), '"')) not in ('utc', 'etc/utc', 'gmt', 'etc/gmt')) as bad_overrides
)
select * from (

  -- ── 0. migration state ──
  select 0 as nr, 0 as sub, 'migration_state' as check_name,
         -- The OBSOLETE (question, user) index from daily_answer_unique.sql
         -- must not exist: it would keep blocking a re-published question
         -- (aede6b73 2026-08-08 / 2026-09-09) even after this migration.
         case when to_regclass('public.idx_answers_one_daily_per_user_per_question') is not null
                then 'FAIL'
              when not (select daily_date_exists from col)
                   and to_regclass('public.idx_answers_one_per_user_per_daily_publication') is null
                   and to_regprocedure('public.set_answer_daily_date()') is null
                   and not exists (select 1 from trg where tgname = 'set_answer_daily_date')
              then 'PASS' else 'WARNING' end as status,
         case when to_regclass('public.idx_answers_one_daily_per_user_per_question') is not null
              then 'OBSOLETE index idx_answers_one_daily_per_user_per_question EXISTS (from daily_answer_unique.sql, keyed on question+user only): it blocks a question published again on a later day. Clarify BEFORE the migration whether it has to be dropped — this precheck changes nothing. '
              else '' end
         || 'column answers.daily_date=' || (select daily_date_exists from col)::text
         || ', unique index=' || (to_regclass('public.idx_answers_one_per_user_per_daily_publication') is not null)::text
         || ', function set_answer_daily_date=' || (to_regprocedure('public.set_answer_daily_date()') is not null)::text
         || ', trigger=' || (exists (select 1 from trg where tgname = 'set_answer_daily_date'))::text
         || ' (all false = not applied yet); obsolete idx_answers_one_daily_per_user_per_question present='
         || (to_regclass('public.idx_answers_one_daily_per_user_per_question') is not null)::text as detail

  -- ── 1. publication log completeness ──
  union all
  select 1, 0, 'publication_log',
         case when not exists (select 1 from logtrg where valid)
                then 'FAIL'
              when exists (select 1 from public.questions q
                           where q.is_daily and q.daily_date is not null
                             and not exists (select 1 from public.daily_question_log l
                                             where l.question_id = q.id and l.daily_date = q.daily_date))
                then 'FAIL'
              else 'PASS' end,
         'trg_log_daily_question_use valid (on public.questions, calls public.log_daily_question_use(), enabled)='
         || (exists (select 1 from logtrg where valid))::text
         || ' [found: ' || coalesce((select string_agg(on_table || ' fn=' || fn || ' enabled=' || enabled || ' valid=' || valid::text, '; ' order by on_table)
                                    from logtrg), 'none') || ']'
         || '; live daily questions with daily_date=' || (select count(*) from public.questions where is_daily and daily_date is not null)::text
         || ', of which published today=' || (select count(*) from public.questions where is_daily and daily_date = current_date)::text
         || ', missing log row=' || (select count(*) from public.questions q
                                     where q.is_daily and q.daily_date is not null
                                       and not exists (select 1 from public.daily_question_log l
                                                       where l.question_id = q.id and l.daily_date = q.daily_date))::text
         || '; log rows per day (current_date-7..today): '
         || coalesce((select string_agg(d::date::text || '=' || (select count(*) from public.daily_question_log l where l.daily_date = d::date)::text, ', ' order by d)
                      from generate_series(current_date - 7, current_date, interval '1 day') d), 'none')
  union all
  select 1, row_number() over (order by q.daily_date, q.id)::int, 'publication_log', 'FAIL',
         'missing log row: question=' || q.id || ' daily_date=' || q.daily_date || ' slot=' || coalesce(q.daily_slot::text, 'null')
  from public.questions q
  where q.is_daily and q.daily_date is not null
    and not exists (select 1 from public.daily_question_log l where l.question_id = q.id and l.daily_date = q.daily_date)

  -- ── 2. projected backfill for every (user, question) with > 1 daily answer ──
  union all
  select 2, 0, 'backfill_duplicate_pairs',
         case when exists (select 1 from pair_status where status = 'FAIL') then 'FAIL'
              when not exists (select 1 from pair_status where question_id = 'aede6b73-0cc6-49d4-9731-2b08210e693e'::uuid) then 'FAIL'
              when (select count(*) from pairs) = 8
                   and (select coalesce(sum(n), 0) from pairs) = 16
                   and (select coalesce(sum(left_null), 0) from pairs) = 7
                   and not exists (select 1 from pair_status where status <> 'PASS')
                then 'PASS'
              else 'WARNING' end,
         'pairs=' || (select count(*) from pairs)::text || ' (expected 8)'
         || ', rows=' || (select coalesce(sum(n), 0) from pairs)::text || ' (expected 16)'
         || ', would be dated=' || (select coalesce(sum(dated), 0) from pairs)::text || ' (expected 9)'
         || ', left NULL=' || (select coalesce(sum(left_null), 0) from pairs)::text || ' (expected 7)'
         || ', unmapped in pairs=' || (select coalesce(sum(unmapped), 0) from pairs)::text || ' (expected 0)'
         || ', aede6b73 pair=' || coalesce((select dated_list || ' -> ' || status from pair_status
                                            where question_id = 'aede6b73-0cc6-49d4-9731-2b08210e693e'::uuid), 'NOT FOUND')
  union all
  select 2, row_number() over (order by o.question_id, o.user_id, o.created_at, o.id)::int, 'backfill_duplicate_pairs',
         ps.status,
         'question=' || o.question_id || ' user=' || o.user_id || ' answer=' || o.id
         || ' created=' || to_char(o.created_at, 'YYYY-MM-DD HH24:MI:SS') || ' pub=' || coalesce(o.pub::text, 'none')
         || ' -> ' || o.backfill
         || case when o.existing_pub is not null then ' (already dated ' || o.existing_pub || ')' else '' end
  from outcome o
  join pair_status ps on ps.user_id = o.user_id and ps.question_id = o.question_id
  where o.per_question > 1

  -- ── 3. conflicts under the projected key ──
  union all
  select 3, 0, 'backfill_conflicts',
         case when exists (select 1 from outcome where backfill = 'dated'
                           group by user_id, question_id, pub having count(*) > 1)
              then 'FAIL' else 'PASS' end,
         'keys (user, question, daily_date) with >1 dated row after backfill='
         || (select count(*) from (select 1 from outcome where backfill = 'dated'
                                    group by user_id, question_id, pub having count(*) > 1) k)::text
         || ' (expected 0); scoped answers=' || (select count(*) from outcome)::text
         || ', dated=' || (select count(*) from outcome where backfill = 'dated')::text
         || ', left NULL as duplicates=' || (select count(*) from outcome where backfill = 'left_null')::text
         || ', unmapped=' || (select count(*) from outcome where backfill = 'unmapped')::text

  -- ── 4. answers without any publication on/before their day ──
  union all
  select 4, 0, 'unmapped_answers',
         case when exists (select 1 from outcome where backfill = 'unmapped' and created_at >= current_date - 8) then 'FAIL'
              when exists (select 1 from outcome where backfill = 'unmapped') then 'WARNING'
              else 'PASS' end,
         'unmapped=' || (select count(*) from outcome where backfill = 'unmapped')::text
         || ', created between ' || coalesce((select min(created_at)::date::text from outcome where backfill = 'unmapped'), '-')
         || ' and ' || coalesce((select max(created_at)::date::text from outcome where backfill = 'unmapped'), '-')
         || ', distinct questions=' || (select count(distinct question_id) from outcome where backfill = 'unmapped')::text
         || ', of which from the last 8 days=' || (select count(*) from outcome where backfill = 'unmapped' and created_at >= current_date - 8)::text
         || ' (expected 0); first log day=' || coalesce((select min(daily_date)::text from public.daily_question_log), 'none')
  union all
  select 4, row_number() over (order by o.created_at desc, o.id)::int, 'unmapped_answers', 'FAIL',
         'recent unmapped: answer=' || o.id || ' question=' || o.question_id || ' created=' || to_char(o.created_at, 'YYYY-MM-DD HH24:MI:SS')
  from outcome o
  where o.backfill = 'unmapped' and o.created_at >= current_date - 8

  -- ── 5. live triggers on public.answers ──
  union all
  select 5, 0, 'answers_triggers',
         case when exists (select 1 from trg where tgname = 'set_answer_daily_date') then 'WARNING'
              when exists (select 1 from trg where before_insert and tgname > 'set_answer_daily_date') then 'WARNING'
              when (select count(*) from trg where tgname in ('enforce_answer_content_filter', 'enforce_not_suspended',
                      'enforce_block_on_profile_question_answer', 'on_answer_inserted', 'on_profile_question_answer_insert_notify')) < 5
                then 'WARNING'
              else 'PASS' end,
         'triggers=' || (select count(*) from trg)::text
         || '; BEFORE INSERT in firing order: ' || coalesce((select string_agg(tgname, ' > ' order by tgname) from trg where before_insert), 'none')
         || ' (set_answer_daily_date would fire after: '
         || coalesce((select string_agg(tgname, ',' order by tgname) from trg where before_insert and tgname < 'set_answer_daily_date'), 'none')
         || '; before it: ' || coalesce((select string_agg(tgname, ',' order by tgname) from trg where before_insert and tgname > 'set_answer_daily_date'), 'none')
         || '); missing known: ' || coalesce((select string_agg(k, ',') from unnest(array['enforce_answer_content_filter', 'enforce_not_suspended',
               'enforce_block_on_profile_question_answer', 'on_answer_inserted', 'on_profile_question_answer_insert_notify']) k
               where not exists (select 1 from trg where tgname = k)), 'none')
  union all
  select 5, row_number() over (order by (timing <> 'BEFORE'), tgname)::int, 'answers_triggers', 'PASS',
         tgname || ' | ' || timing || ' ' || events || ' | fn=' || fn || ' | security_definer=' || prosecdef::text
         || ' | ' || config || ' | enabled=' || tgenabled::text
  from trg

  -- ── 6. policies, RLS and privileges ──
  union all
  select 6, 0, 'policies_and_privileges',
         case
           when (select relforcerowsecurity from rel where relname = 'daily_question_log') then 'FAIL'
           when not (select relrowsecurity from rel where relname = 'daily_question_log') then 'WARNING'
           when not ((select rolsuper or rolbypassrls from pg_roles where rolname = current_user)
                     or (select owner from rel where relname = 'daily_question_log') = current_user) then 'FAIL'
           when exists (select 1 from pol where tablename = 'answers' and cmd in ('UPDATE', 'ALL')
                          and (roles ~ '(^|,)(public|anon|authenticated)(,|$)')) then 'WARNING'
           when (select auth from role_exists)
                and not (has_table_privilege('authenticated', 'public.answers', 'INSERT')
                         and has_table_privilege('authenticated', 'public.answers', 'SELECT')) then 'FAIL'
           else 'PASS' end,
         'answers: rls=' || coalesce((select relrowsecurity::text from rel where relname = 'answers'), '?')
         || ' owner=' || coalesce((select owner from rel where relname = 'answers'), '?')
         || '; daily_question_log: rls=' || coalesce((select relrowsecurity::text from rel where relname = 'daily_question_log'), '?')
         || ' force_rls=' || coalesce((select relforcerowsecurity::text from rel where relname = 'daily_question_log'), '?')
         || ' owner=' || coalesce((select owner from rel where relname = 'daily_question_log'), '?')
         || ' policies=' || (select count(*) from pol where tablename = 'daily_question_log')::text
         || '; running as ' || current_user || ' (superuser/bypassrls='
         || coalesce((select (rolsuper or rolbypassrls)::text from pg_roles where rolname = current_user), '?')
         || ') — the SECURITY DEFINER trigger runs as this role and must be able to read daily_question_log'
         || '; client UPDATE/ALL policies on answers=' || (select count(*) from pol where tablename = 'answers' and cmd in ('UPDATE', 'ALL'))::text
         || '; authenticated on answers: insert=' || case when (select auth from role_exists) then has_table_privilege('authenticated', 'public.answers', 'INSERT')::text else 'role missing' end
         || ' select=' || case when (select auth from role_exists) then has_table_privilege('authenticated', 'public.answers', 'SELECT')::text else 'role missing' end
         || ' update=' || case when (select auth from role_exists) then has_table_privilege('authenticated', 'public.answers', 'UPDATE')::text else 'role missing' end
         || '; anon on answers: insert=' || case when (select anon from role_exists) then has_table_privilege('anon', 'public.answers', 'INSERT')::text else 'role missing' end
         || '; new column daily_date: ' || case
              when (select daily_date_exists from col) and (select auth from role_exists) then
                'exists, authenticated insert=' || has_column_privilege('authenticated', 'public.answers', 'daily_date', 'INSERT')::text
                || ' select=' || has_column_privilege('authenticated', 'public.answers', 'daily_date', 'SELECT')::text
              when (select daily_date_exists from col) then 'exists'
              else 'not yet created — covered by the table-level grants above' end
  union all
  select 6, row_number() over (order by tablename, policyname)::int, 'policies_and_privileges',
         case when tablename = 'answers' and cmd in ('UPDATE', 'ALL') and roles ~ '(^|,)(public|anon|authenticated)(,|$)' then 'WARNING'
              when tablename = 'daily_question_log' then 'WARNING'
              else 'PASS' end,
         tablename || ' | ' || policyname || ' | ' || cmd || ' | roles=' || roles || ' | ' || permissive
  from pol

  -- ── 7. time zone (current_date in the trigger) ──
  union all
  select 7, 0, 'timezone',
         case when (select session_tz from tz) in ('UTC', 'Etc/UTC', 'GMT', 'Etc/GMT')
                   and (select bad_overrides from tz) = 0
              then 'PASS' else 'WARNING' end,
         'session TimeZone=' || (select session_tz from tz)
         || '; role/database overrides=' || coalesce((select overrides from tz), 'none')
         || '; current_date=' || current_date::text || ' now()=' || to_char(now() at time zone 'UTC', 'YYYY-MM-DD HH24:MI') || ' UTC'

  -- ── 8. get_weekly_archive live vs. the version migration/rollback replace ──
  union all
  select 8, 0, 'get_weekly_archive',
         case
           when not exists (select 1 from archive) then 'FAIL'
           when (select norm_md5 from archive) = 'b88ea82cad277c3d1d20cb85f6c77f2e'
                and (select args from archive) = 'p_days integer'
                and (select prosecdef from archive)
                and (select config from archive) = 'search_path=public, pg_temp'
             then 'PASS'
           when (select norm_md5 from archive) = '6bf84e4b571252eb360dd7eb1dc202c3' then 'WARNING'
           else 'FAIL' end,
         coalesce((select
           case norm_md5
             when 'b88ea82cad277c3d1d20cb85f6c77f2e' then 'body = question_attribution_display.sql (expected; the migration replaces exactly this, the rollback restores it)'
             when '6bf84e4b571252eb360dd7eb1dc202c3' then 'body = daily_answer_publication.sql (ALREADY MIGRATED)'
             else 'UNKNOWN body (norm_md5=' || norm_md5 || ') — compare pg_get_functiondef by hand before running the migration'
           end
           || '; args=' || args || '; security_definer=' || prosecdef::text || '; ' || config
           || '; result matches=' || (result = 'TABLE(question_id uuid, text_de text, text_ar text, text_en text, daily_date date, daily_slot smallint, answer_count integer, comment_count integer, top_answer_text text, top_answer_username text, top_answer_style answer_style, top_answer_votes integer, my_answer_id uuid, my_answer_text text, submitted_by_user_id uuid, show_author boolean, submitter_username text)')::text
           from archive), 'get_weekly_archive(int) not found')
         || '; overloads=' || (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                               where n.nspname = 'public' and p.proname = 'get_weekly_archive')::text

) checks
order by nr, sub;
