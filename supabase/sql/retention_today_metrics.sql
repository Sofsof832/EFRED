-- retention_today_metrics.sql — READ-ONLY retention metrics for Today (Heute).
-- Changes nothing: ONE single SELECT. Safe inside
-- `begin transaction read only; … rollback;`. Returns only aggregated
-- counts per day — no user IDs, names, e-mails or answer texts.
--
-- HOW TO RUN: paste the whole file into the Supabase SQL editor (runs as the
-- owner, so RLS on daily_question_log does not hide rows), copy the result.
--
-- WHAT COUNTS AS A "TODAY ANSWER" (checked against the repo, not assumed):
--   public.answers row with
--     room_id IS NULL                not Party/Couple/Impostor/Who-said-it/
--                                    Guess-me (they all set room_id)
--     is_profile_question = false    not a Profile Daily Question answer
--                                    (profile_daily_question.sql)
--     user_id IS NOT NULL            signed-in account; guests (old rows,
--                                    daily_answers_require_account.sql) and
--                                    deleted accounts (user_id SET NULL) are out
--   AND its question was published on Today on the SAME UTC day the answer
--   was written: daily_question_log(question_id, daily_date) with
--   daily_date = (answers.created_at at time zone 'UTC')::date.
--   This excludes Weekly-Archive catch-ups (answered on a later day) and does
--   NOT rely on answers.daily_date (daily_answer_publication.sql is a draft,
--   the column may not exist). Supabase runs in UTC; ensure_daily_questions
--   writes daily_question_log with current_date (UTC) — same calendar.
--   An "active day" = a user gave >= 1 Today answer that UTC day.
--
-- OBSERVATION WINDOW: from the first daily_question_log day (the log only
-- exists since its migration) to YESTERDAY (UTC) — today is incomplete and
-- never counted. A metric is only reported for a day whose whole follow-up
-- window lies inside that range (otherwise NULL):
--   D1 needs day+1 <= yesterday; D7 needs day+13 <= yesterday;
--   activation needs signup day+6 <= yesterday.
--
-- COLUMNS (one row per day, then summary rows):
--   today_answerers     distinct users with a Today answer that day        (1)
--                       (summary rows: average per day)
--   new_answerers       of those: first Today answer ever (no earlier Today
--                       answer, and no room-less non-profile answer before
--                       the log existed — those users are not "new")
--   d1_base/d1_retained answerers of the day / of them active the next day (2)
--   new_d1_*            same, only for new_answerers (first-answer cohort)
--   new_d7_*            new_answerers / of them active on ANY day in
--                       [first day + 7, first day + 13]                     (3)
--   signups             public.users created that day (UTC)
--   activated_7d        of them: first Today answer within days 0–6 after signup
--   *_pct               hit / base in %, 1 decimal; NULL if base = 0 or the
--                       window is not complete
-- SUMMARY ROWS: 'gesamt' (all complete days, pooled = sum of hits / sum of
-- bases) and 'letzte 28 Tage' (days in the last 28 complete days).
--
-- READING IT (first answer vs. coming back):
--   low activation_7d_pct           -> bottleneck is the FIRST answer
--   ok activation, low new_d1/new_d7 -> bottleneck is COMING BACK
--   d1_pct (all answerers) mixes regulars and newcomers; new_d1/new_d7 are
--   the cleaner newcomer signals. Small daily bases are noisy: judge the
--   summary rows first, days only for trends.
-- KNOWN LIMITS: deleted accounts lose their answers' user_id (slightly
-- understates retention); admin/test accounts are included; an answer sent
-- just after 00:00 UTC to the previous day's still-open question counts as
-- a catch-up, not as Today.
with
bounds as (
  select (select min(daily_date) from public.daily_question_log) as first_day,
         (now() at time zone 'utc')::date - 1 as last_day
),
today_answers as (
  select distinct a.user_id, (a.created_at at time zone 'utc')::date as day
  from public.answers a
  join public.daily_question_log l
    on l.question_id = a.question_id
   and l.daily_date = (a.created_at at time zone 'utc')::date
  cross join bounds b
  where a.room_id is null
    and a.is_profile_question = false
    and a.user_id is not null
    and (a.created_at at time zone 'utc')::date between b.first_day and b.last_day
),
pre_log_users as (
  -- answered room-less, non-profile before the log existed -> not "new" later
  select distinct a.user_id
  from public.answers a cross join bounds b
  where a.room_id is null and a.is_profile_question = false and a.user_id is not null
    and (a.created_at at time zone 'utc')::date < b.first_day
),
first_answer as (
  select t.user_id, min(t.day) as first_day
  from today_answers t
  where not exists (select 1 from pre_log_users p where p.user_id = t.user_id)
  group by t.user_id
),
days as (
  select d::date as day
  from bounds b, generate_series(b.first_day, b.last_day, interval '1 day') d
),
per_day as (
  select d.day,
    (select count(*) from today_answers t where t.day = d.day) as today_answerers,
    (select count(*) from first_answer f where f.first_day = d.day) as new_answerers,
    -- (2) D1, all answerers of the day
    case when d.day + 1 <= b.last_day then
      (select count(*) from today_answers t where t.day = d.day) end as d1_base,
    case when d.day + 1 <= b.last_day then
      (select count(*) from today_answers t
        where t.day = d.day
          and exists (select 1 from today_answers n where n.user_id = t.user_id and n.day = d.day + 1)) end as d1_retained,
    -- D1, first-answer cohort
    case when d.day + 1 <= b.last_day then
      (select count(*) from first_answer f where f.first_day = d.day) end as new_d1_base,
    case when d.day + 1 <= b.last_day then
      (select count(*) from first_answer f
        where f.first_day = d.day
          and exists (select 1 from today_answers n where n.user_id = f.user_id and n.day = d.day + 1)) end as new_d1_retained,
    -- (3) D7 window [day+7, day+13], first-answer cohort
    case when d.day + 13 <= b.last_day then
      (select count(*) from first_answer f where f.first_day = d.day) end as new_d7_base,
    case when d.day + 13 <= b.last_day then
      (select count(*) from first_answer f
        where f.first_day = d.day
          and exists (select 1 from today_answers n
                      where n.user_id = f.user_id and n.day between d.day + 7 and d.day + 13)) end as new_d7_retained,
    -- activation: signups of the day -> first Today answer within days 0–6
    (select count(*) from public.users u where (u.created_at at time zone 'utc')::date = d.day) as signups,
    case when d.day + 6 <= b.last_day then
      (select count(*) from public.users u where (u.created_at at time zone 'utc')::date = d.day) end as act_base,
    case when d.day + 6 <= b.last_day then
      (select count(*) from public.users u
        where (u.created_at at time zone 'utc')::date = d.day
          and exists (select 1 from today_answers t
                      where t.user_id = u.id and t.day between d.day and d.day + 6)) end as activated_7d
  from days d cross join bounds b
),
pct as (
  select *, 1 as ord, 'tag'::text as scope from per_day
  union all
  select null, round(avg(today_answerers), 1), sum(new_answerers), sum(d1_base), sum(d1_retained), sum(new_d1_base), sum(new_d1_retained),
         sum(new_d7_base), sum(new_d7_retained), sum(signups), sum(act_base), sum(activated_7d), 2, 'gesamt'
  from per_day
  union all
  select null, round(avg(today_answerers), 1), sum(new_answerers), sum(d1_base), sum(d1_retained), sum(new_d1_base), sum(new_d1_retained),
         sum(new_d7_base), sum(new_d7_retained), sum(signups), sum(act_base), sum(activated_7d), 3, 'letzte 28 Tage'
  from per_day, bounds b
  where per_day.day > b.last_day - 28
)
select scope, day,
       today_answerers, new_answerers,
       d1_base, d1_retained, round(100.0 * d1_retained / nullif(d1_base, 0), 1) as d1_pct,
       new_d1_base, new_d1_retained, round(100.0 * new_d1_retained / nullif(new_d1_base, 0), 1) as new_d1_pct,
       new_d7_base, new_d7_retained, round(100.0 * new_d7_retained / nullif(new_d7_base, 0), 1) as new_d7_pct,
       signups, act_base as activation_base, activated_7d,
       round(100.0 * activated_7d / nullif(act_base, 0), 1) as activation_7d_pct
from pct
order by ord, day desc nulls last;
