-- engagement_v2_functions_precheck.sql — READ-ONLY build precheck.
-- Changes nothing: ONE single SELECT on the system catalogs. Safe inside
-- `begin transaction read only; … rollback;`. Reads no table data.
--
-- PURPOSE: before an internal test build, confirm that the four RPCs the app
-- calls (lib/supabase.ts) exist in production with the signature, return
-- type and EXECUTE rights from engagement_notifications_v2.sql:
--   toggle_comment_reaction(p_comment_id uuid, p_emoji text) -> boolean
--       client: CommentReactionBar (signed-in only)  -> authenticated
--   get_comment_reactions(p_comment_id uuid) -> table(emoji, count, reacted_by_me)
--       client: comment threads, also visible to guests -> authenticated + anon
--   get_pending_companion_evolution() -> table(id, previous_style, …)
--       client: CompanionEvolutionOverlay (signed-in) -> authenticated
--   mark_companion_evolutions_celebrated() -> void
--       client: CompanionEvolutionOverlay (signed-in) -> authenticated
--
-- HOW TO RUN: paste into the Supabase SQL editor, copy the 4 result rows.
-- READING IT (column verdict):
--   GO       exact signature present, return type matches, every role the
--            app needs has EXECUTE
--   WARNING  works for the app, but rights differ from the migration
--            (e.g. PUBLIC/anon can execute something meant for signed-in
--            users) — not a build blocker, worth a look
--   NO-GO    missing, different signature/return type, or a required role
--            lacks EXECUTE -> the matching feature fails in the test build
with expected(fn, args, result, need_anon, ord) as (
  values
    ('toggle_comment_reaction',              'p_comment_id uuid, p_emoji text', 'boolean',                                                                                                                                       false, 1),
    ('get_comment_reactions',                'p_comment_id uuid',               'TABLE(emoji text, count bigint, reacted_by_me boolean)',                                                                                       true,  2),
    ('get_pending_companion_evolution',      '',                                'TABLE(id uuid, previous_style answer_style, new_style answer_style, previous_stage integer, new_stage integer, is_companion_change boolean, created_at timestamp with time zone)', false, 3),
    ('mark_companion_evolutions_celebrated', '',                                'void',                                                                                                                                          false, 4)
),
found as (
  select e.fn, e.args, e.result, e.need_anon, e.ord,
         p.oid,
         pg_get_function_identity_arguments(p.oid) as live_identity_args,
         pg_get_function_arguments(p.oid)          as live_args,
         pg_get_function_result(p.oid)             as live_result,
         p.prosecdef                               as security_definer,
         p.proconfig                               as config,
         (select count(*) from pg_proc p2
            join pg_namespace n2 on n2.oid = p2.pronamespace
           where n2.nspname = 'public' and p2.proname = e.fn) as overloads
  from expected e
  left join lateral (
    select p.* from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = e.fn
    order by (pg_get_function_arguments(p.oid) = e.args) desc
    limit 1
  ) p on true
),
rights as (
  select f.*,
         case when f.oid is null then null else has_function_privilege('authenticated', f.oid, 'EXECUTE') end as exec_authenticated,
         case when f.oid is null then null else has_function_privilege('anon', f.oid, 'EXECUTE') end          as exec_anon,
         case when f.oid is null then null else
           exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                   where p.oid = f.oid and a.grantee = 0 and a.privilege_type = 'EXECUTE') end            as exec_public
  from found f
),
judged as (
  select r.*,
    array_remove(array[
      case when r.oid is null                                   then 'fehlt in public' end,
      case when r.oid is not null and r.live_args <> r.args     then 'Signatur abweichend' end,
      case when r.oid is not null
            and replace(r.live_result, 'public.', '') <> r.result then 'Rückgabetyp abweichend' end,
      case when r.exec_authenticated is false                   then 'authenticated ohne EXECUTE' end,
      case when r.need_anon and r.exec_anon is false            then 'anon ohne EXECUTE (Gäste)' end
    ], null) as blockers,
    array_remove(array[
      case when r.overloads > 1                                 then 'mehrere Überladungen (' || r.overloads || ')' end,
      case when r.exec_public                                   then 'PUBLIC hat EXECUTE' end,
      case when not r.need_anon and r.exec_anon                 then 'anon hat EXECUTE (Migration: nur authenticated)' end,
      case when r.oid is not null and not r.security_definer    then 'nicht SECURITY DEFINER' end,
      case when r.oid is not null
            and not coalesce(exists (select 1 from unnest(r.config) c where c like 'search_path=%'), false)
                                                                then 'search_path nicht gesetzt' end
    ], null) as warnings
  from rights r
)
select ord                                   as nr,
       fn                                    as funktion,
       case when cardinality(blockers) > 0 then 'NO-GO'
            when cardinality(warnings) > 0 then 'WARNING'
            else 'GO' end                    as verdict,
       oid is not null                       as vorhanden,
       live_args                             as signatur_live,
       args                                  as signatur_erwartet,
       live_result                           as rueckgabe_live,
       security_definer,
       exec_authenticated,
       exec_anon,
       exec_public,
       nullif(array_to_string(blockers || warnings, '; '), '') as hinweis
from judged
order by ord;
