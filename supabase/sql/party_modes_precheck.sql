-- party_modes_precheck.sql — READ-ONLY diagnosis for all five Party modes
-- (Party/Crew, Paar, Wer hat das gesagt?, Der Hochstapler, Errate meine
-- Antwort). Changes nothing; one SELECT. Paste the whole result back.
--
-- Why: "Fehler beim Erstellen/Beitreten" and "Start geht nicht" for the
-- three newer modes can come from the app, the edge function OR a missing
-- piece in this database (an enum value, a phase, a function, the impostor
-- question pairs …). Each of those modes shipped as its own SQL files; if
-- one of them was never run here, creating or starting that mode fails
-- with a generic error. This tells us exactly which, in one run.
--
-- Columns:
--   ergebnis  OK             — present and as expected
--             FEHLT          — missing; "hinweis" names the file to run
--             WIRD REPARIERT — broken, but party_rescue.sql fixes it itself
--             NEU            — not there yet, and that's expected:
--                              party_rescue.sql creates it
--             OPTIONAL       — nice to have (spam limit); the game works
--                              without it
--   details   what was actually found
--
-- Run order for the whole pass: this file → party_rescue.sql → deploy
-- room-actions → app update. See party_rescue.sql's header.

with
enum_vals as (
  select coalesce(array_agg(e.enumlabel::text order by e.enumsortorder), '{}') as vals
  from pg_type t
  join pg_enum e on e.enumtypid = t.oid
  join pg_namespace n on n.oid = t.typnamespace
  where n.nspname = 'public' and t.typname = 'game_mode'
),
phase_check as (
  select coalesce(string_agg(pg_get_constraintdef(c.oid), ' '), '') as def
  from pg_constraint c
  where c.conrelid = to_regclass('public.rooms') and c.contype = 'c' and c.conname = 'rooms_phase_check'
),
cols as (
  select column_name::text as name, is_nullable::text as nullable
  from information_schema.columns
  where table_schema = 'public' and table_name = 'rooms'
),
fn as (
  select p.oid, p.proname::text as name, pg_get_function_identity_arguments(p.oid) as args
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
),
need_fn(nr, bereich, name, args, hinweis) as (
  values
    (10, 'Basis',    'generate_room_code',             '',                                                          'party_rooms.sql'),
    (11, 'Basis',    'get_random_question',             'exclude_ids uuid[], p_category text, p_sub_level integer', 'couple_sublevels.sql bzw. impostor_mode.sql'),
    (12, 'Basis',    'check_and_increment_rate_limit',  'p_user_id uuid, p_action text, p_max integer, p_window_seconds integer', 'rate_limit.sql (optional: Spam-Limit)'),
    (13, 'Basis',    'get_room_mode_by_code',           'p_code text',                                               'room_join_routing.sql'),
    (14, 'Basis',    'is_room_participant',             'p_room_id uuid',                                            'rls_answer_visibility.sql'),
    (15, 'Basis',    '_apply_xp_award',                 'p_user_id uuid, p_xp integer',                              'whosaidit_mode.sql'),
    (20, 'Wer hat das gesagt?', 'submit_guesses',       'p_room_id uuid, p_round_number integer, p_guesses jsonb',   'whosaidit_mode.sql'),
    (21, 'Wer hat das gesagt?', 'close_guessing_round', 'p_room_id uuid, p_round_number integer',                    'whosaidit_mode.sql'),
    (30, 'Hochstapler', 'start_impostor_round',         'p_room_id uuid, p_round_number integer',                    'impostor_mode.sql, danach multiplayer_stall_hardening.sql'),
    (31, 'Hochstapler', 'get_my_question',              'p_room_id uuid, p_round_number integer',                    'impostor_mode.sql, danach question_attribution_display.sql'),
    (32, 'Hochstapler', 'get_round_answers',            'p_room_id uuid, p_round_number integer',                    'impostor_mode.sql'),
    (33, 'Hochstapler', 'submit_impostor_vote',         'p_room_id uuid, p_round_number integer, p_suspected_user_id uuid', 'impostor_mode.sql'),
    (34, 'Hochstapler', 'close_impostor_round',         'p_room_id uuid, p_round_number integer',                    'impostor_mode.sql'),
    (40, 'Errate meine Antwort', 'start_guessme_round', 'p_room_id uuid, p_round_number integer',                    'guessme_mode.sql, danach multiplayer_stall_hardening.sql'),
    (41, 'Errate meine Antwort', 'submit_prediction',   'p_room_id uuid, p_round_number integer, p_text text',       'guessme_mode.sql'),
    (42, 'Errate meine Antwort', 'judge_predictions',   'p_room_id uuid, p_round_number integer, p_results jsonb',   'guessme_mode.sql, danach multiplayer_stall_hardening.sql'),
    (43, 'Errate meine Antwort', 'host_force_judge_predictions', 'p_room_id uuid, p_round_number integer',          'multiplayer_stall_hardening.sql'),
    (50, 'Paar',     'couple_agreement_bonus',          'p_room_id uuid, p_round_number integer',                    'couple_agreements.sql')
),
need_tbl(nr, bereich, name, hinweis) as (
  values
    (16, 'Basis',    'room_participants',   'database/schema.sql'),
    (22, 'Wer hat das gesagt?', 'answer_guesses', 'whosaidit_mode.sql'),
    (35, 'Hochstapler', 'question_pairs',   'impostor_mode.sql'),
    (36, 'Hochstapler', 'impostor_rounds',  'impostor_mode.sql'),
    (37, 'Hochstapler', 'impostor_votes',   'impostor_mode.sql'),
    (44, 'Errate meine Antwort', 'guessme_rounds',      'guessme_mode.sql'),
    (45, 'Errate meine Antwort', 'guessme_predictions', 'guessme_mode.sql'),
    (51, 'Paar',     'couple_agreements',   'couple_agreements.sql'),
    (17, 'Basis',    'request_counts',      'rate_limit.sql (optional: Spam-Limit)')
),
rows as (
  -- 1–3: enum values, phases, room columns
  select 1 as nr, 'Basis' as bereich, 'Spielmodi im Enum game_mode' as pruefung,
         (select vals from enum_vals) @> array['party','couple','whosaidit','impostor','guessme'] as ok,
         false as is_new,
         'vorhanden: ' || array_to_string((select vals from enum_vals), ', ') as details,
         'fehlende Werte: whosaidit_mode_enum.sql / impostor_mode_enum.sql / guessme_mode_enum.sql / couple_mode_enum.sql — jede Enum-Datei ALLEIN ausführen' as hinweis
  union all
  select 2, 'Basis', 'Raum-Phasen (rooms_phase_check)',
         (select def from phase_check) like all (array['%''lobby''%','%''playing''%','%''scoring''%','%''guessing''%','%''accusing''%','%''predicting''%','%''judging''%','%''ended''%','%''closed''%']),
         false,
         left((select def from phase_check), 220),
         'party_rescue.sql repariert das automatisch'
  union all
  select 3, 'Basis', 'rooms-Spalten (round_advanced_at, question_skipped_round, category, used_question_ids)',
         (select count(*) from cols where name in ('round_advanced_at','question_skipped_round','category','used_question_ids')) = 4,
         false,
         'gefunden: ' || coalesce((select string_agg(name, ', ' order by name) from cols where name in ('round_advanced_at','question_skipped_round','category','used_question_ids')), '–'),
         'party_round_advance_sync.sql, party_skip_question.sql, arena_categories.sql'
  union all
  select 4, 'Basis', 'rooms.voting_seconds darf leer sein (sonst scheitert jedes Raum-Erstellen außer Big Party)',
         coalesce((select nullable = 'YES' from cols where name = 'voting_seconds'), true),
         false,
         coalesce('nullable = ' || (select nullable from cols where name = 'voting_seconds'), 'Spalte nicht vorhanden (ok)'),
         'party_rescue.sql repariert das automatisch'
  union all
  select 5, 'Basis', 'room_participants: ein Eintrag pro Spieler und Raum',
         exists (select 1 from pg_indexes
                 where schemaname = 'public' and tablename = 'room_participants'
                   and indexdef ilike '%unique%' and indexdef ilike '%(room_id, user_id)%'),
         false,
         coalesce((select string_agg(indexname, ', ') from pg_indexes
                   where schemaname = 'public' and tablename = 'room_participants' and indexdef ilike '%unique%'), 'kein eindeutiger Index'),
         'room_participants_unique_fix.sql'
  union all
  select 6, 'Basis', 'answers.guest_name (Name von Gästen an ihrer Antwort)',
         exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'answers' and column_name = 'guest_name'),
         false,
         case when exists (select 1 from information_schema.columns
                           where table_schema = 'public' and table_name = 'answers' and column_name = 'guest_name')
              then 'vorhanden' else 'nicht vorhanden' end,
         'guest_answers_fix.sql'
  union all
  -- functions
  select nf.nr, nf.bereich, 'Funktion ' || nf.name || '(' || nf.args || ')',
         exists (select 1 from fn where fn.name = nf.name and fn.args = nf.args),
         false,
         coalesce((select string_agg(fn.name || '(' || fn.args || ')', ' | ') from fn where fn.name = nf.name), 'nicht vorhanden'),
         nf.hinweis
  from need_fn nf
  union all
  -- tables
  select nt.nr, nt.bereich, 'Tabelle ' || nt.name,
         to_regclass('public.' || nt.name) is not null,
         false,
         case when to_regclass('public.' || nt.name) is null then 'nicht vorhanden' else 'vorhanden' end,
         nt.hinweis
  from need_tbl nt
  union all
  -- content (tables that may not exist are only read through
  -- query_to_xml, which runs its query string at execution time — a plain
  -- reference would fail the whole check before any row is shown)
  select 38, 'Hochstapler', 'Fragen-Paare (aktiv, beide Fragen vorhanden, mind. 10)',
         coalesce((case when to_regclass('public.question_pairs') is null then null
              else (xpath('/row/c/text()', query_to_xml(
                'select count(*) as c from public.question_pairs qp
                   join public.questions qa on qa.id = qp.question_a_id
                   join public.questions qb on qb.id = qp.question_b_id
                  where qp.is_active', false, true, '')))[1]::text::integer end) >= 10, false),
         false,
         case when to_regclass('public.question_pairs') is null then 'Tabelle fehlt'
              else (xpath('/row/c/text()', query_to_xml(
                'select count(*) as c from public.question_pairs qp where qp.is_active', false, true, '')))[1]::text || ' aktive Paare' end,
         'impostor_pairs.sql, impostor_pairs_revision.sql, impostor_pairs_fix2.sql'
  union all
  select 52, 'Paar', 'Paar-Fragen: alle 8 Stufen haben mind. 3 Fragen',
         (select count(*) from (
            select q.category, to_jsonb(q) ->> 'sub_level' as sub_level from public.questions q
            where q.is_active and q.category in ('couple_icebreaker','couple_flirt','couple_closer','couple_deep')
              and to_jsonb(q) ->> 'sub_level' in ('1', '2')
            group by 1, 2
            having count(*) >= 3) lv) = 8,
         false,
         coalesce((select string_agg(lv.category || '/' || coalesce(lv.sub_level, '–') || ': ' || lv.n, ', ' order by lv.category, lv.sub_level) from (
            select q.category, to_jsonb(q) ->> 'sub_level' as sub_level, count(*) as n from public.questions q
            where q.is_active and q.category like 'couple_%'
            group by 1, 2) lv), 'keine Paar-Fragen'),
         'couple_mode.sql, couple_sublevels.sql, couple_new_questions.sql'
  union all
  select 18, 'Basis', 'Allgemeiner Fragen-Pool hat Fragen (Gemischt)',
         (select count(*) from public.questions q
          where q.is_active and (q.category = 'debate' or q.tier::text = 'standard')
            and (q.category is null or (q.category not like 'couple_%' and q.category not like 'impostor%'))) > 20,
         false,
         (select count(*)::text from public.questions q
          where q.is_active and (q.category = 'debate' or q.tier::text = 'standard')
            and (q.category is null or (q.category not like 'couple_%' and q.category not like 'impostor%'))) || ' Fragen',
         'debate_questions_seed.sql bzw. new_questions_batch.sql'
  union all
  -- new objects (created by party_rescue.sql)
  select 60, 'Neu', 'rooms.timer_seconds (Zeitdruck pro Raum)',
         exists (select 1 from cols where name = 'timer_seconds'),
         true, case when exists (select 1 from cols where name = 'timer_seconds') then 'vorhanden' else 'noch nicht da' end,
         'party_rescue.sql'
  union all
  select 61, 'Neu', 'Tabelle room_presence (Anwesenheit)',
         to_regclass('public.room_presence') is not null,
         true, case when to_regclass('public.room_presence') is null then 'noch nicht da' else 'vorhanden' end,
         'party_rescue.sql'
  union all
  select 62, 'Neu', 'Funktionen room_heartbeat / get_room_presence / room_presence_leave / get_round_progress',
         (select count(*) from fn where fn.name in ('room_heartbeat','get_room_presence','room_presence_leave','get_round_progress') and fn.args = 'p_room_id uuid') = 4,
         true, coalesce((select string_agg(fn.name, ', ') from fn where fn.name in ('room_heartbeat','get_room_presence','room_presence_leave','get_round_progress')), 'noch nicht da'),
         'party_rescue.sql'
)
select nr, bereich, pruefung,
       case when ok then 'OK'
            when is_new then 'NEU'
            when nr in (12, 17) then 'OPTIONAL'
            when nr in (2, 4) then 'WIRD REPARIERT'
            else 'FEHLT' end as ergebnis,
       details,
       case when ok then null else hinweis end as hinweis
from rows
order by nr;
