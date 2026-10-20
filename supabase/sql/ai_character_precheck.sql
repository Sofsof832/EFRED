-- ai_character_precheck.sql — READ-ONLY. Run before ai_character.sql (and
-- again after it). Changes nothing.
--
-- ergebnis:
--   OK     present / fine
--   FEHLT  a prerequisite is missing — ai_character.sql would stop without
--          changing anything; send the result first
--   NEU    will be created by ai_character.sql
--   INFO   for reading, nothing to do
select nr, pruefung, ergebnis, detail
from (
  -- ── prerequisites ─────────────────────────────────────────────
  select 1 as nr, 'is_admin() + admin_flags vorhanden'::text as pruefung,
    case when to_regprocedure('public.is_admin()') is not null and to_regclass('public.admin_flags') is not null
         then 'OK' else 'FEHLT' end as ergebnis,
    'admin_setup.sql'::text as detail
  union all
  select 2, 'daily_five.sql eingespielt (Schalter, App-Konfiguration, Themen)',
    case when to_regclass('public.app_settings') is not null
          and to_regprocedure('public.get_app_config()') is not null
          and to_regprocedure('public.daily_lane_for_topic(text)') is not null then 'OK' else 'FEHLT' end,
    'zuerst daily_five.sql'
  union all
  select 3, 'questions.topic / answer_options, answers.choice',
    case when (select count(*) from pg_attribute a where a.attrelid = 'public.questions'::regclass and not a.attisdropped
               and a.attname in ('topic', 'answer_options')) = 2
          and exists (select 1 from pg_attribute a where a.attrelid = 'public.answers'::regclass
                      and a.attname = 'choice' and not a.attisdropped) then 'OK' else 'FEHLT' end,
    'daily_five.sql'
  union all
  select 4, 'answers.daily_date / room_id / is_flagged',
    case when (select count(*) from pg_attribute a where a.attrelid = 'public.answers'::regclass and not a.attisdropped
               and a.attname in ('daily_date', 'room_id', 'is_flagged')) = 3 then 'OK' else 'FEHLT' end,
    'daily_answer_publication.sql'
  union all
  select 5, 'Rate-Limit-Funktion (für die Edge Function twin)',
    case when to_regprocedure('public.check_and_increment_rate_limit(uuid, text, integer, integer)') is not null
         then 'OK' else 'FEHLT' end,
    'rate_limit.sql'
  union all
  select 6, 'reactions vorhanden (Statistik)',
    case when to_regclass('public.reactions') is not null then 'OK' else 'FEHLT' end,
    'reactions.sql'
  union all
  select 7, 'gen_random_uuid() verfügbar',
    case when to_regproc('gen_random_uuid') is not null or to_regproc('public.gen_random_uuid') is not null
         then 'OK' else 'FEHLT' end,
    'PostgreSQL 13+ / pgcrypto'
  union all
  select 8, 'Rolle service_role vorhanden',
    case when exists (select 1 from pg_roles where rolname = 'service_role') then 'OK' else 'FEHLT' end,
    'Supabase-Standard'
  -- ── what ai_character.sql adds ────────────────────────────────
  union all
  select 20, 'Tabellen ai_consents / user_personas / twin_messages / twin_predictions',
    case (select count(*) from pg_class c where c.oid in (
            to_regclass('public.ai_consents'), to_regclass('public.user_personas'),
            to_regclass('public.twin_messages'), to_regclass('public.twin_predictions')))
      when 4 then 'OK' when 0 then 'NEU' else 'INFO' end,
    'INFO = nur ein Teil vorhanden, ai_character.sql legt den Rest an'
  union all
  select 21, 'Schalter KI-Zwilling',
    case when to_regprocedure('public.twin_mode()') is null then 'NEU' else 'OK' end,
    case when to_regprocedure('public.twin_mode()') is null then 'startet mit: aus'
         else 'aktuell: ' || (xpath('string(/row/v)', query_to_xml(
                $q$select public.twin_mode() as v$q$, false, true, '')))[1]::text end
  union all
  select 22, 'Zustimmungen (aktiv / widerrufen)',
    'INFO',
    case when to_regclass('public.ai_consents') is null then '—'
         else (xpath('string(/row/v)', query_to_xml(
                $q$select (count(*) filter (where revoked_at is null))::text || ' aktiv, '
                          || (count(*) filter (where revoked_at is not null))::text || ' widerrufen' as v
                   from public.ai_consents$q$, false, true, '')))[1]::text end
  union all
  select 23, 'App-Konfiguration liefert twin_mode',
    case when to_regprocedure('public.get_app_config()') is null then 'FEHLT'
         when (select p.prosrc from pg_proc p where p.oid = to_regprocedure('public.get_app_config()')) like '%twin_mode%'
         then 'OK' else 'NEU' end,
    'ai_character.sql erweitert get_app_config()'
) checks
order by nr;
