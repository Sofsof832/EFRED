-- analytics_funnel_first_answer_party.sql — READ-ONLY funnel readout for the
-- first-answer → social-payoff events and the Party → Today handoff.
-- Changes nothing: ONE single SELECT. Safe inside
-- `begin transaction read only; … rollback;`. Aggregates only — no user IDs,
-- session IDs, room IDs, names or texts are returned.
--
-- HOW TO RUN: Supabase SQL editor (owner/service role — analytics_events has
-- RLS with no SELECT policy, so app roles see nothing). Copy the result back.
--
-- SOURCE (verified in the repo):
--   public.analytics_events (supabase/sql/analytics_events.sql)
--     user_id     NULL for guests and pre-auth moments; also NULL after an
--                 account was deleted (FK on delete set null)
--     session_id  client id per APP PROCESS (lib/analytics.ts getSessionId),
--                 regenerated on cold start — a "session" here = one app run
--     event_name, properties jsonb, created_at timestamptz (server default)
--   Written fire-and-forget by lib/analytics.ts trackEvent; failed inserts are
--   dropped silently, so counts are lower bounds.
--
-- EVENTS (semantics from lib/firstAnswer.ts, lib/partyAnalytics.ts):
--   first_answer_completed      account's FIRST answer outside a party room
--                               persisted (server check). props answer_id,
--                               entry_point 'heute' | 'weekly_archive'.
--                               Signed-in only. At most once per account per
--                               device.
--   first_answer_payoff_viewed  the author was SHOWN the "your answer is
--                               live" card for that answer (props answer_id,
--                               other_answers_count). Not proof others saw it.
--   first_answer_reaction_seen  the author was SHOWN a reaction on that answer
--                               (props answer_id, source heute_own_answer_card
--                               | notifications_list | push_opened; old rows
--                               may say heute_winner_card). Perception, not
--                               receipt — receipt is public.reactions.
--   party_to_daily_cta_viewed   handoff card rendered on a room's game-over
--                               screen; once per room per app process
--                               (props mode, room_id). Guests possible.
--   party_to_daily_cta_clicked  tap on that card's Today CTA — EVERY tap
--                               (props mode, room_id). Guests possible.
--
-- UNITS — never mixed:
--   nutzer     distinct user_id (signed-in accounts)
--   events     raw rows
--   sitzungen  distinct session_id (app runs)
--   paare      Party only: distinct (actor, room_id), actor = user_id, or the
--              session_id for guests — the dedupe unit the code documents.
--
-- FUNNEL LINKING (1 → 2 → 3): steps 2 and 3 count a user only if their event
-- carries the SAME answer_id as their first_answer_completed. Events of
-- step 2/3 without a matching step 1 are reported separately ("ohne
-- passendes completed"), never added to the funnel.
-- REACTION MATURITY: reaction_seen can lag days behind the answer, so it is
-- also reported for users whose first answer is >= 7 days old.
-- GROUND TRUTH (server tables, not events):
--   - coverage: accounts whose earliest room-less, non-profile answer
--     (the code's own "first answer" definition) falls inside the period in
--     which first_answer_completed exists → share that produced the event
--     (low = old app versions without the event, or lost writes);
--   - reaction received: first answer got >= 1 reaction from ANOTHER user
--     (public.reactions) → seen / received = perception rate;
--   - Party clickers who then gave a Today answer within 24 h (answers with
--     room_id NULL, not profile, question published on Today that UTC day per
--     daily_question_log) — signed-in clickers only.
--
-- SMALL SAMPLES: column hinweis says 'KLEINE STICHPROBE (n<30)' or
-- 'begrenzt (n<100)' for the base of every share. Read those as anecdotes.
-- ZERO ROWS for an event = that event was never written in production —
-- most likely no installed app version sends it yet (the event code is
-- newer than the last commit, 2026-09-20). Admin/test accounts are included.
with
ev as (
  select e.event_name, e.user_id, e.session_id, e.properties as p, e.created_at
  from public.analytics_events e
  where e.event_name in ('first_answer_completed', 'first_answer_payoff_viewed', 'first_answer_reaction_seen',
                         'party_to_daily_cta_viewed', 'party_to_daily_cta_clicked')
),
names(nr, event_name) as (
  values (1, 'first_answer_completed'), (2, 'first_answer_payoff_viewed'), (3, 'first_answer_reaction_seen'),
         (4, 'party_to_daily_cta_viewed'), (5, 'party_to_daily_cta_clicked')
),
uuid_ok as (select '^[0-9a-fA-F]{8}-([0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}$'::text as rx),
-- step 1: one row per account (earliest event)
fac as (
  select distinct on (e.user_id) e.user_id, e.p->>'answer_id' as answer_id, e.p->>'entry_point' as entry_point, e.created_at
  from ev e where e.event_name = 'first_answer_completed' and e.user_id is not null
  order by e.user_id, e.created_at
),
pay as (
  select distinct e.user_id, e.p->>'answer_id' as answer_id
  from ev e where e.event_name = 'first_answer_payoff_viewed' and e.user_id is not null
),
seen as (
  select distinct on (e.user_id) e.user_id, e.p->>'answer_id' as answer_id, e.p->>'source' as source, e.created_at
  from ev e where e.event_name = 'first_answer_reaction_seen' and e.user_id is not null
  order by e.user_id, e.created_at
),
funnel as (
  select f.user_id, f.entry_point, f.created_at,
         exists (select 1 from pay x where x.user_id = f.user_id and x.answer_id = f.answer_id) as paid,
         s.source as seen_source,
         (s.user_id is not null) as seen,
         (f.answer_id ~ (select rx from uuid_ok)) and exists (
           select 1 from public.reactions r
           where r.answer_id = case when f.answer_id ~ (select rx from uuid_ok) then f.answer_id::uuid end
             and r.user_id <> f.user_id) as received,
         f.created_at <= now() - interval '7 days' as mature
  from fac f
  left join seen s on s.user_id = f.user_id and s.answer_id = f.answer_id
),
truth as (
  -- accounts whose earliest room-less, non-profile answer lies in the period
  -- covered by first_answer_completed
  select count(*) as n
  from (select a.user_id, min(a.created_at) as first_at
        from public.answers a
        where a.room_id is null and a.is_profile_question = false and a.user_id is not null
        group by a.user_id) t
  -- day granularity: the event is written just AFTER its answer row, so a
  -- timestamp comparison would drop the very first instrumented answer
  where (t.first_at at time zone 'utc')::date >= (select (min(created_at) at time zone 'utc')::date from fac)
),
pv as (
  select coalesce(e.user_id::text, 's:' || e.session_id) as actor, e.user_id, e.p->>'room_id' as room, e.p->>'mode' as mode, e.created_at
  from ev e where e.event_name = 'party_to_daily_cta_viewed'
),
pc as (
  select coalesce(e.user_id::text, 's:' || e.session_id) as actor, e.user_id, e.p->>'room_id' as room, e.p->>'mode' as mode, e.created_at
  from ev e where e.event_name = 'party_to_daily_cta_clicked'
),
clicker_answered as (
  select count(distinct c.user_id) filter (where exists (
           select 1 from public.answers a
           join public.daily_question_log l
             on l.question_id = a.question_id and l.daily_date = (a.created_at at time zone 'utc')::date
           where a.user_id = c.user_id and a.room_id is null and a.is_profile_question = false
             and a.created_at > c.created_at and a.created_at <= c.created_at + interval '24 hours')) as answered,
         count(distinct c.user_id) as base
  from pc c where c.user_id is not null
),
rows_ as (
  -- A. inventory per event: units side by side, period
  select 10 + n.nr as ord, 'A Bestand'::text as bereich, n.event_name as kennzahl,
         count(distinct e.user_id) as nutzer, count(e.*) as events, count(distinct e.session_id) as sitzungen,
         null::bigint as basis, null::numeric as anteil_pct,
         coalesce(to_char(min(e.created_at) at time zone 'utc', 'YYYY-MM-DD') || ' – ' || to_char(max(e.created_at) at time zone 'utc', 'YYYY-MM-DD'), 'keine Daten') as zeitraum,
         case when count(e.*) = 0 then 'nie geschrieben — vermutlich in keiner ausgelieferten App-Version'
              else format('Gast-/ohne-Konto-Events: %s', count(e.*) filter (where e.user_id is null)) end as hinweis
  from names n left join ev e on e.event_name = n.event_name
  group by n.nr, n.event_name
  union all
  -- B. first-answer funnel (signed-in accounts, linked by answer_id)
  select 21, 'B Erste Antwort', '1 first_answer_completed (Konten)', count(*), null, null, null, null, null,
         format('davon heute: %s, weekly_archive: %s, sonstige: %s',
                count(*) filter (where entry_point = 'heute'), count(*) filter (where entry_point = 'weekly_archive'),
                count(*) filter (where entry_point is distinct from 'heute' and entry_point is distinct from 'weekly_archive'))
  from funnel
  union all
  select 22, 'B Erste Antwort', '1a nur Today (entry_point heute)', count(*) filter (where entry_point = 'heute'), null, null,
         count(*), round(100.0 * count(*) filter (where entry_point = 'heute') / nullif(count(*), 0), 1), null, 'Anteil an allen Erstantworten'
  from funnel
  union all
  select 23, 'B Erste Antwort', '2 first_answer_payoff_viewed (gleiche Antwort)', count(*) filter (where paid), null, null,
         count(*), round(100.0 * count(*) filter (where paid) / nullif(count(*), 0), 1), null, null
  from funnel
  union all
  select 24, 'B Erste Antwort', '3 first_answer_reaction_seen (gleiche Antwort)', count(*) filter (where seen), null, null,
         count(*), round(100.0 * count(*) filter (where seen) / nullif(count(*), 0), 1), null,
         format('Quelle: Heute-Karte %s, Mitteilungen %s, Push %s, alt/sonstige %s',
                count(*) filter (where seen_source = 'heute_own_answer_card'), count(*) filter (where seen_source = 'notifications_list'),
                count(*) filter (where seen_source = 'push_opened'),
                count(*) filter (where seen and seen_source not in ('heute_own_answer_card', 'notifications_list', 'push_opened')))
  from funnel
  union all
  select 25, 'B Erste Antwort', '3a reaction_seen, nur Erstantworten >= 7 Tage alt', count(*) filter (where seen and mature), null, null,
         count(*) filter (where mature), round(100.0 * count(*) filter (where seen and mature) / nullif(count(*) filter (where mature), 0), 1), null,
         'reife Kohorte — jüngere Antworten hatten noch keine Zeit'
  from funnel
  union all
  select 26, 'B Erste Antwort', 'Server: Erstantwort hat >= 1 fremde Reaktion erhalten', count(*) filter (where received), null, null,
         count(*), round(100.0 * count(*) filter (where received) / nullif(count(*), 0), 1), null,
         'Empfang laut public.reactions (unabhängig vom Event)'
  from funnel
  union all
  select 27, 'B Erste Antwort', 'Wahrnehmung: reaction_seen unter Empfängern', count(*) filter (where seen and received), null, null,
         count(*) filter (where received), round(100.0 * count(*) filter (where seen and received) / nullif(count(*) filter (where received), 0), 1), null,
         'erhalten, aber nie gesehen = verpasster Payoff'
  from funnel
  union all
  select 28, 'B Erste Antwort', 'Abdeckung: Konten mit Erstantwort im Event-Zeitraum (Server)', (select count(*) from funnel), null, null,
         (select n from truth), round(100.0 * (select count(*) from funnel) / nullif((select n from truth), 0), 1),
         null, 'Event-Konten / echte Erstantworten seit dem ersten completed-Event; niedrig = alte App-Versionen oder verlorene Writes'
  union all
  select 29, 'B Erste Antwort', 'payoff/reaction_seen ohne passendes completed', null,
         (select count(*) from ev e where e.event_name in ('first_answer_payoff_viewed', 'first_answer_reaction_seen')
            and not exists (select 1 from fac f where f.user_id = e.user_id and f.answer_id = e.p->>'answer_id')),
         null, null, null, null, 'nicht im Funnel gezählt'
  union all
  -- C. Party → Today
  select 31, 'C Party → Today', 'CTA gesehen', count(distinct user_id), count(*), null,
         count(distinct (actor, room)), null, null,
         format('Paare (Akteur, Raum) in basis; Gast-Akteure: %s; Modi: %s',
                count(distinct actor) filter (where user_id is null),
                coalesce((select string_agg(m.mode || ' ' || m.k, ', ' order by m.k desc)
                          from (select coalesce(mode, '?') as mode, count(distinct (actor, room)) as k from pv group by 1) m), '–'))
  from pv
  union all
  select 32, 'C Party → Today', 'CTA geklickt (Taps)', count(distinct user_id), count(*), null,
         count(distinct (actor, room)), null, null, 'events = jeder Tap; basis = Paare (Akteur, Raum)'
  from pc
  union all
  select 33, 'C Party → Today', 'Klickrate (Paare mit Klick / Paare mit Ansicht)',
         null, null, null, (select count(distinct (actor, room)) from pv),
         round(100.0 * (select count(distinct (c.actor, c.room)) from pc c
                        where exists (select 1 from pv v where v.actor = c.actor and v.room = c.room))
               / nullif((select count(distinct (actor, room)) from pv), 0), 1),
         null, 'Klicks ohne erfasste Ansicht werden nicht gezählt'
  union all
  select 34, 'C Party → Today', 'Klicker mit Today-Antwort <= 24 h (Server, nur Konten)', ca.answered, null, null,
         ca.base, round(100.0 * ca.answered / nullif(ca.base, 0), 1), null, 'Gäste können nicht antworten und fehlen hier'
  from clicker_answered ca
)
select bereich, kennzahl, nutzer, events, sitzungen, basis, anteil_pct,
       coalesce(zeitraum, (select coalesce(to_char(min(created_at) at time zone 'utc', 'YYYY-MM-DD') || ' – ' || to_char(max(created_at) at time zone 'utc', 'YYYY-MM-DD'), 'keine Daten') from ev)) as zeitraum,
       concat_ws(' · ',
         case when basis is not null and basis < 30 then 'KLEINE STICHPROBE (n<30)'
              when basis is not null and basis < 100 then 'begrenzt (n<100)' end,
         hinweis) as hinweis
from rows_
order by ord;
