-- companion_test_auswertung.sql — READ-ONLY.
-- Erfolgskriterien für den 7-Tage-Companion-Test (~17.–24.10.2026).
-- Ändert keine Daten. Safe inside `begin transaction read only; ... rollback;`
-- Ausführung: Supabase SQL Editor → gewünschten Abschnitt markieren → Run.
--
-- PARAMETER VOR JEDER AUSWERTUNG SETZEN:
--   • test_start   : erster Tag, an dem Testnutzer tatsächlich gespielt haben
--                    (UTC-Datum, Format 'YYYY-MM-DD') — in JEDEN Abschnitt!
--   • team_ids     : UUID-Liste aller Team- und Demo-Accounts → aus Ergebnissen
--                    ausschließen. Placeholder durch echte UUIDs ersetzen.
--
-- ABSCHNITTE (je eigenständige SELECT-Anweisung):
--   A. Überblick        — aktive Tester, Evolutions, ∅ Reaktionen
--   B. Evolutions       — wer, wann, welcher Style/Stage-Sprung
--   C. Reaktionsdeckung — % Tester mit ≥1 empfangener Reaktion
--   D. Tagesaktivität   — Today-Answerer & Reaktionen je Tag
--   E. D1-Retention     — kommt Tester am Folgetag zurück?
--   F. Style-Verteilung — welcher Companion-Typ dominiert?
--
-- ERFOLGSKRITERIEN (aus dem Produktplan 14.10.2026):
--   • ≥ 30 % D1-Retention (alle Testtage, Durchschnitt)
--   • ≥ 60 % aktiver Tester erhalten ≥1 Reaktion im Testzeitraum  ← Abschnitt C
--   • ≥ 15 Companion-Evolutions im Testzeitraum insgesamt          ← Abschnitt A+B
--   Entscheidung: 28.10.2026

-- ====================================================================
-- A. ÜBERBLICK: aktive Tester, Evolutions, Reaktionskennzahlen
-- ====================================================================
with
-- !! PARAMETER SETZEN !!
params as (
  select '2026-10-17'::date                      as test_start,
         (now() at time zone 'utc')::date - 1    as last_day
),
team_ids(uid) as (
  -- !! Durch echte UUIDs ersetzen. Mehrere Zeilen möglich. !!
  -- Leer lassen: diese Zeile entfernen und stattdessen `select null::uuid where false`
  values ('00000000-0000-0000-0000-000000000001'::uuid)
        ,('00000000-0000-0000-0000-000000000002'::uuid)
),
test_active as (
  select distinct a.user_id
  from public.answers a
  join public.daily_question_log l
    on  l.question_id = a.question_id
    and l.daily_date  = (a.created_at at time zone 'utc')::date
  cross join params p
  where a.room_id             is null
    and a.is_profile_question  = false
    and a.user_id             is not null
    and (a.created_at at time zone 'utc')::date
        between p.test_start and p.last_day
    and not exists (select 1 from team_ids t where t.uid = a.user_id)
),
evolutions as (
  select ce.*
  from public.companion_evolutions ce
  cross join params p
  where (ce.created_at at time zone 'utc')::date >= p.test_start
    and not exists (select 1 from team_ids t where t.uid = ce.user_id)
),
reactions_in_test as (
  select r.id, r.emoji, a.user_id as answer_author_id
  from public.reactions r
  join public.answers   a on a.id = r.answer_id
  cross join params p
  where (r.created_at at time zone 'utc')::date >= p.test_start
    and not exists (select 1 from team_ids t where t.uid = r.user_id)   -- Reaktion nicht von Team
    and not exists (select 1 from team_ids t where t.uid = a.user_id)   -- Antwort nicht von Team
)
select
  (select count(*) from test_active)               as aktive_tester,
  (select count(*) from evolutions)                as evolutions_gesamt,
  (select count(distinct user_id) from evolutions) as tester_mit_evolution,
  (select count(distinct answer_author_id)
   from reactions_in_test)                         as tester_mit_reaktion_erhalten,
  round(
    100.0 * (select count(distinct answer_author_id) from reactions_in_test)
          / nullif((select count(*) from test_active), 0), 1
  )                                                as reaktionsdeckung_pct,
  (select round(avg(cnt)::numeric, 1) from (
    select count(*) cnt
    from reactions_in_test
    group by answer_author_id
  ) sub)                                           as avg_reaktionen_pro_tester,
  (select count(*) from evolutions where is_companion_change = true)
                                                   as companion_wechsel;


-- ====================================================================
-- B. EVOLUTIONS: wer, wann, welcher Sprung?
-- ====================================================================
with
params as (
  select '2026-10-17'::date                   as test_start,
         (now() at time zone 'utc')::date - 1 as last_day
),
team_ids(uid) as (
  values ('00000000-0000-0000-0000-000000000001'::uuid)
        ,('00000000-0000-0000-0000-000000000002'::uuid)
)
select
  (ce.created_at at time zone 'UTC+4')::date  as datum_dubai,
  to_char(ce.created_at at time zone 'UTC+4', 'HH24:MI') as uhrzeit,
  ce.user_id,
  coalesce(ce.previous_style::text, '(neu)')  as von_style,
  ce.previous_stage                           as von_stage,
  ce.new_style::text                          as zu_style,
  ce.new_stage                                as zu_stage,
  ce.is_companion_change                      as companion_wechsel,
  ce.celebrated_at is not null                as gefeiert
from public.companion_evolutions ce
cross join params p
where (ce.created_at at time zone 'utc')::date >= p.test_start
  and not exists (select 1 from team_ids t where t.uid = ce.user_id)
order by ce.created_at desc;


-- ====================================================================
-- C. REAKTIONSDECKUNG: % aktiver Tester mit ≥1 empfangener Reaktion
-- ====================================================================
with
params as (
  select '2026-10-17'::date                   as test_start,
         (now() at time zone 'utc')::date - 1 as last_day
),
team_ids(uid) as (
  values ('00000000-0000-0000-0000-000000000001'::uuid)
        ,('00000000-0000-0000-0000-000000000002'::uuid)
),
test_active as (
  select distinct a.user_id
  from public.answers a
  join public.daily_question_log l
    on  l.question_id = a.question_id
    and l.daily_date  = (a.created_at at time zone 'utc')::date
  cross join params p
  where a.room_id             is null
    and a.is_profile_question  = false
    and a.user_id             is not null
    and (a.created_at at time zone 'utc')::date between p.test_start and p.last_day
    and not exists (select 1 from team_ids t where t.uid = a.user_id)
),
received as (
  select distinct a.user_id
  from public.reactions r
  join public.answers a on a.id = r.answer_id
  join test_active u on u.user_id = a.user_id
  cross join params p
  where (r.created_at at time zone 'utc')::date >= p.test_start
    and not exists (select 1 from team_ids t where t.uid = r.user_id)
)
select
  count(*)                                        as aktive_tester,
  (select count(*) from received)                 as mit_reaktion_erhalten,
  round(
    100.0 * (select count(*) from received)
          / nullif(count(*), 0), 1
  )                                               as deckung_pct,
  -- Ziel: ≥ 60 %
  case when round(100.0 * (select count(*) from received) / nullif(count(*), 0), 1) >= 60
    then '✅ Ziel erreicht (≥60 %)'
    else '❌ Unter Ziel (< 60 %)'
  end                                             as status
from test_active;


-- ====================================================================
-- D. TAGESAKTIVITÄT: Today-Answerer & Reaktionen je Testtag
-- ====================================================================
with
params as (
  select '2026-10-17'::date                   as test_start,
         (now() at time zone 'utc')::date - 1 as last_day
),
team_ids(uid) as (
  values ('00000000-0000-0000-0000-000000000001'::uuid)
        ,('00000000-0000-0000-0000-000000000002'::uuid)
)
select
  (a.created_at at time zone 'utc')::date          as tag_utc,
  count(distinct a.user_id)                        as today_answerer,
  count(r.id)                                      as reaktionen_gesamt,
  count(distinct r.user_id)                        as reaktions_geber,
  round(
    count(r.id)::numeric / nullif(count(distinct a.user_id), 0), 2
  )                                                as reaktionen_pro_answerer
from public.answers a
join public.daily_question_log l
  on  l.question_id = a.question_id
  and l.daily_date  = (a.created_at at time zone 'utc')::date
left join public.reactions r
  on  r.answer_id = a.id
  and (r.created_at at time zone 'utc')::date = (a.created_at at time zone 'utc')::date
  and not exists (select 1 from team_ids t where t.uid = r.user_id)
cross join params p
where a.room_id             is null
  and a.is_profile_question  = false
  and a.user_id             is not null
  and (a.created_at at time zone 'utc')::date between p.test_start and p.last_day
  and not exists (select 1 from team_ids t where t.uid = a.user_id)
group by 1
order by 1 desc;


-- ====================================================================
-- E. D1-RETENTION: kommt der Tester am Folgetag zurück?
-- ====================================================================
with
params as (
  select '2026-10-17'::date                   as test_start,
         (now() at time zone 'utc')::date - 1 as last_day
),
team_ids(uid) as (
  values ('00000000-0000-0000-0000-000000000001'::uuid)
        ,('00000000-0000-0000-0000-000000000002'::uuid)
),
today_answers as (
  select distinct a.user_id,
         (a.created_at at time zone 'utc')::date as tag
  from public.answers a
  join public.daily_question_log l
    on  l.question_id = a.question_id
    and l.daily_date  = (a.created_at at time zone 'utc')::date
  cross join params p
  where a.room_id             is null
    and a.is_profile_question  = false
    and a.user_id             is not null
    and (a.created_at at time zone 'utc')::date between p.test_start and p.last_day
    and not exists (select 1 from team_ids t where t.uid = a.user_id)
),
days as (
  select d::date as tag
  from params p,
    generate_series(p.test_start, p.last_day - 1, interval '1 day') d
)
select
  d.tag                                        as tag_utc,
  count(distinct t.user_id)                   as base,
  count(distinct t2.user_id)                  as d1_retained,
  round(
    100.0 * count(distinct t2.user_id)
          / nullif(count(distinct t.user_id), 0), 1
  )                                            as d1_pct,
  -- Ziel: Ø ≥ 30 % (Durchschnitt erst in der Zusammenfassung aussagekräftig)
  case when round(100.0 * count(distinct t2.user_id) / nullif(count(distinct t.user_id), 0), 1) >= 30
    then '✅' else '❌'
  end                                          as ziel
from days d
join today_answers t  on t.tag = d.tag
left join today_answers t2
  on  t2.user_id = t.user_id
  and t2.tag     = d.tag + 1
group by d.tag
-- Zusammenfassung unten
union all
select
  null                                         as tag_utc,
  sum(sub.base)                               as base,
  sum(sub.retained)                           as d1_retained,
  round(
    100.0 * sum(sub.retained) / nullif(sum(sub.base), 0), 1
  )                                            as d1_pct_gesamt,
  case when round(100.0 * sum(sub.retained) / nullif(sum(sub.base), 0), 1) >= 30
    then '✅ Ø ≥ 30 %' else '❌ Ø < 30 %'
  end                                          as ziel
from (
  select d.tag,
         count(distinct t.user_id)  as base,
         count(distinct t2.user_id) as retained
  from days d
  join today_answers t  on t.tag = d.tag
  left join today_answers t2
    on t2.user_id = t.user_id and t2.tag = d.tag + 1
  group by d.tag
) sub
order by tag_utc desc nulls first;


-- ====================================================================
-- F. STYLE-VERTEILUNG: welcher Companion-Typ überwiegt?
-- ====================================================================
with
params as (
  select '2026-10-17'::date as test_start
),
team_ids(uid) as (
  values ('00000000-0000-0000-0000-000000000001'::uuid)
        ,('00000000-0000-0000-0000-000000000002'::uuid)
),
-- Aktuelle companion_state (lebende Zustände, nicht historische Evolutions)
styles as (
  select
    -- ::text, damit die Abfrage auch VOR cheeky_reaction_enum.sql läuft
    -- (ein Enum-Vergleich mit 'cheeky' würde sonst schon beim Parsen scheitern).
    case cs.style::text
      when 'funny'   then '😂 funny'
      when 'brave'   then '🔥 brave'
      when 'honest'  then '💯 honest'
      when 'empathy' then '🤝 empathy'
      when 'cheeky'  then '😈 cheeky'
      else             '(kein)' -- style IS NULL = noch keine Reaktionen
    end                                  as style,
    cs.stage,
    cs.user_id
  from public.companion_state cs
  where not exists (select 1 from team_ids t where t.uid = cs.user_id)
)
select
  style,
  count(*)                               as nutzer,
  round(100.0 * count(*) / sum(count(*)) over (), 1) as anteil_pct,
  round(avg(stage), 1)                   as avg_stage,
  max(stage)                             as max_stage
from styles
group by style
order by nutzer desc;
