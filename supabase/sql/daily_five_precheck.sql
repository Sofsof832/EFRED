-- daily_five_precheck.sql — READ-ONLY. Run before daily_five.sql (and
-- again after it). Changes nothing.
--
-- ergebnis:
--   OK         present / fine
--   FEHLT      a prerequisite is missing — daily_five.sql would stop
--              without changing anything; send the result first
--   NEU        will be created by daily_five.sql
--   ERWEITERT  exists, daily_five.sql extends it
--   INFO       for reading, nothing to do
select nr, pruefung, ergebnis, detail
from (
  -- ── prerequisites ─────────────────────────────────────────────
  select 1 as nr, 'is_admin() vorhanden'::text as pruefung,
    case when to_regprocedure('public.is_admin()') is not null then 'OK' else 'FEHLT' end as ergebnis,
    'admin_setup.sql'::text as detail
  union all
  select 2, 'ensure_daily_questions() vorhanden + SECURITY DEFINER',
    case when to_regprocedure('public.ensure_daily_questions()') is null then 'FEHLT'
         when (select p.prosecdef from pg_proc p where p.oid = to_regprocedure('public.ensure_daily_questions()')) then 'OK'
         else 'FEHLT' end,
    'daily_fallback.sql / daily_slot_groups.sql'
  union all
  select 3, 'Auswahl-Funktion: genau eine Fassung (date, question_type[])',
    case when (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
               where n.nspname = 'public' and p.proname = '_pick_daily_fallback_candidate') = 1
          and to_regprocedure('public._pick_daily_fallback_candidate(date, public.question_type[])') is not null
         then 'OK' else 'FEHLT' end,
    coalesce((select string_agg(p.oid::regprocedure::text, '; ') from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname = '_pick_daily_fallback_candidate'), 'keine')
  union all
  select 4, 'daily_question_log vorhanden',
    case when to_regclass('public.daily_question_log') is not null then 'OK' else 'FEHLT' end,
    'daily_fallback.sql'
  union all
  select 5, 'questions: Spalten für die Tagesrotation',
    case when (select count(*) from pg_attribute a where a.attrelid = 'public.questions'::regclass and not a.attisdropped
               and a.attname in ('question_type', 'is_new', 'source', 'daily_slot', 'daily_date', 'is_daily',
                                 'profile_owner_id', 'submitted_by_user_id', 'tier', 'category', 'text_en')) = 11
         then 'OK' else 'FEHLT' end,
    'fehlend: ' || coalesce((select string_agg(c, ', ') from unnest(array['question_type', 'is_new', 'source', 'daily_slot',
        'daily_date', 'is_daily', 'profile_owner_id', 'submitted_by_user_id', 'tier', 'category', 'text_en']) c
      where not exists (select 1 from pg_attribute a where a.attrelid = 'public.questions'::regclass
                        and a.attname = c and not a.attisdropped)), '—')
  union all
  select 6, 'answers: is_profile_question / room_id / is_flagged',
    case when (select count(*) from pg_attribute a where a.attrelid = 'public.answers'::regclass and not a.attisdropped
               and a.attname in ('is_profile_question', 'room_id', 'is_flagged')) = 3 then 'OK' else 'FEHLT' end,
    'profile_daily_question.sql'
  union all
  select 7, 'Ein Platz pro Tagesfrage (Index)',
    case when to_regclass('public.questions_one_per_daily_slot') is not null then 'OK' else 'FEHLT' end,
    'daily_slots.sql'
  union all
  select 8, 'App-Rolle darf answers lesen/schreiben (Tabellenrecht)',
    case when has_table_privilege('authenticated', 'public.answers', 'INSERT')
          and has_table_privilege('authenticated', 'public.answers', 'SELECT') then 'OK' else 'INFO' end,
    'sonst vergibt daily_five.sql das Spaltenrecht für answers.choice'
  -- ── what daily_five.sql adds or extends ───────────────────────
  union all
  select 20, 'Schalter Karten pro Tag (app_settings)',
    case when to_regclass('public.app_settings') is null then 'NEU' else 'OK' end,
    -- query_to_xml runs the inner query only when this branch is reached,
    -- so the precheck also works before the table exists.
    case when to_regclass('public.app_settings') is null then 'startet mit 3'
         else 'aktuell: ' || coalesce(nullif((xpath('string(/row/v)', query_to_xml(
                $q$select string_agg(value::text, '') as v from public.app_settings where key = 'daily_slot_count'$q$,
                false, true, '')))[1]::text, ''), '3') || ' Karten' end
  union all
  select 21, 'Tagesfragen-Plätze (Check)',
    case when coalesce((select pg_get_constraintdef(c.oid) from pg_constraint c
                        where c.conrelid = 'public.questions'::regclass and c.conname = 'questions_daily_slot_check'), '') like '%5%'
         then 'OK' else 'ERWEITERT' end,
    coalesce((select pg_get_constraintdef(c.oid) from pg_constraint c
              where c.conrelid = 'public.questions'::regclass and c.conname = 'questions_daily_slot_check'), 'kein Check')
  union all
  select 22, 'questions: Thema / Zeitraum / Kontext / Quelle / Antwortoptionen',
    case (select count(*) from pg_attribute a where a.attrelid = 'public.questions'::regclass and not a.attisdropped
          and a.attname in ('topic', 'valid_from', 'valid_until', 'news_context_de', 'news_context_ar', 'news_context_en',
                            'news_source_name', 'news_source_url', 'content_key', 'answer_options'))
      when 10 then 'OK' when 0 then 'NEU' else 'ERWEITERT' end,
    '10 Spalten'
  union all
  select 23, 'answers.choice',
    case when exists (select 1 from pg_attribute a where a.attrelid = 'public.answers'::regclass
                      and a.attname = 'choice' and not a.attisdropped) then 'OK' else 'NEU' end,
    'gewählte Antwortoption (0–3)'
  union all
  select 24, 'KI-Vorschläge (world_question_drafts)',
    case when to_regclass('public.world_question_drafts') is null then 'NEU' else 'OK' end,
    case when to_regclass('public.world_question_drafts') is null then '—'
         else (xpath('string(/row/v)', query_to_xml(
                $q$select count(*)::text || ' Entwürfe, ' || (count(*) filter (where status = 'pending'))::text || ' offen' as v
                   from public.world_question_drafts$q$, false, true, '')))[1]::text end
  union all
  select 25, 'Block 2A (Ausschlüsse im Auto-Picker) schon live',
    case when coalesce((select p.prosrc from pg_proc p
                        where p.oid = to_regprocedure('public._pick_daily_fallback_candidate(date, public.question_type[])')), '')
              like '%profile_owner_id%' then 'OK' else 'INFO' end,
    'daily_five.sql enthält ihn ohnehin'
  union all
  select 26, 'anon/authenticated dürfen den Auto-Picker direkt aufrufen',
    case when to_regprocedure('public._pick_daily_fallback_candidate(date, public.question_type[])') is null then 'INFO'
         when has_function_privilege('anon', to_regprocedure('public._pick_daily_fallback_candidate(date, public.question_type[])'), 'EXECUTE')
           or has_function_privilege('authenticated', to_regprocedure('public._pick_daily_fallback_candidate(date, public.question_type[])'), 'EXECUTE')
         then 'INFO' else 'OK' end,
    'INFO = ja, daily_five.sql entzieht das Recht'
  -- ── for reading ───────────────────────────────────────────────
  union all
  select 40, 'Heute veröffentlicht (Platz: Typ)',
    'INFO',
    coalesce((select string_agg(q.daily_slot::text || ': ' || q.question_type::text || ' (' || coalesce(q.source, '?') || ')', ', '
                                order by q.daily_slot)
              from public.questions q where q.is_daily and q.daily_date = current_date and q.daily_slot is not null), 'nichts')
  union all
  select 41, 'Fragen-Vorrat Karte 4 Meinung (aktiv, frei)',
    'INFO',
    (select count(*)::text from public.questions q
     where q.is_active and not q.is_daily and q.tier <> 'adult'
       and q.question_type::text in ('hot_take', 'judgment', 'dilemma', 'persuade', 'prediction', 'hypothetical', 'superlative', 'perspective')
       and (q.category is null or (q.category not like 'couple_%' and q.category not like 'impostor%'
            and q.category not in ('profile', 'community', 'debate')))
       and q.profile_owner_id is null and q.submitted_by_user_id is null)
  union all
  select 42, 'Fragen-Vorrat Karte 5 Story (aktiv, frei)',
    'INFO',
    (select count(*)::text from public.questions q
     where q.is_active and not q.is_daily and q.tier <> 'adult'
       and q.question_type::text in ('confession', 'memory')
       and (q.category is null or (q.category not like 'couple_%' and q.category not like 'impostor%'
            and q.category not in ('profile', 'community', 'debate')))
       and q.profile_owner_id is null and q.submitted_by_user_id is null)
  union all
  select 43, 'Zeitpläne (pg_cron)',
    'INFO',
    case when to_regclass('cron.job') is null then 'pg_cron nicht aktiv'
         else coalesce(nullif((xpath('string(/row/v)', query_to_xml(
                $q$select string_agg(jobname || ' ' || schedule, '; ') as v from cron.job
                   where jobname in ('ensure-daily-questions', 'world-drafts-evening')$q$,
                false, true, '')))[1]::text, ''), 'kein Job') end
  union all
  select 44, 'answers.daily_date (Antworten pro Veröffentlichung)',
    case when exists (select 1 from pg_attribute a where a.attrelid = 'public.answers'::regclass
                      and a.attname = 'daily_date' and not a.attisdropped) then 'OK' else 'INFO' end,
    'ohne die Spalte zählt die Verteilung alle Tage dieser Frage zusammen'
) checks
order by nr;
