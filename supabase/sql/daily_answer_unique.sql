-- ############################################################
-- OBSOLETE — DO NOT RUN. Superseded by daily_answer_publication.sql.
-- This file keyed uniqueness on (question_id, user_id) only. That would
-- block a question that is legitimately published again on a later day
-- (production example: aede6b73-0cc6-49d4-9731-2b08210e693e on 2026-08-08
-- and 2026-09-09) and it cannot be applied to the existing data anyway.
-- Kept only for history; the statement below aborts any accidental run
-- before anything else in this file executes.
-- ############################################################
do $$ begin
  raise exception 'daily_answer_unique.sql is OBSOLETE — run daily_answer_publication.sql instead. Nothing was changed.';
end $$;

-- daily_answer_unique.sql — at most ONE daily answer per (question, user).
-- DRAFT — NOT YET RUN IN PRODUCTION. Run only after the precheck below
-- returns zero rows.
--
-- WHY
--   Manual test of Block 2B found a double answer: answer a Today question
--   with an account, answer the same question again as a guest (the signup
--   gate stores the draft), log back into the same account -> the draft is
--   restored and can be sent a second time. Nothing server-side stopped it:
--     - every daily insert goes through lib/supabase.ts answers.submit() ->
--       a plain INSERT into public.answers (no RPC);
--     - RLS "answers_insert_own" (daily_answers_require_account.sql) only
--       checks moderated = false and auth.uid() = user_id;
--     - the only uniqueness on answers is the partial index for PROFILE
--       questions (idx_answers_one_per_user_per_profile_question,
--       profile_daily_question.sql) — daily answers had none;
--     - award_xp_event('answer', p_answer_id) (award_xp_event_consolidated
--       .sql) pays +10 for ANY persisted answer row of the caller, so a
--       second row meant a second +10.
--   The client now checks before restoring/sending (app/(tabs)/index.tsx),
--   but a client check is not a guarantee (two devices, old app builds,
--   direct API calls). This partial unique index is.
--
-- SCOPE — exactly the daily context, nothing else:
--     room_id IS NULL               not a Party/Couple/Impostor/Who-said-it/
--                                   Guess-me round (those always set room_id)
--     is_profile_question = false   not a Profile Question answer (those
--                                   have their own index already)
--     user_id IS NOT NULL           real account answers only (a deleted
--                                   account's rows have user_id NULL via
--                                   ON DELETE SET NULL and are left alone)
--   That set is Today answers AND WeeklyArchive catch-ups — both are answers
--   to the same daily question by the same account, so one answer per
--   (question, user) is the right rule for both. Party rooms may reuse the
--   same question_id any number of times; they are outside the predicate.
--
-- WHAT IT DOES NOT DO
--   No row is deleted, updated or merged. XP, companions, stats, reactions
--   are untouched. If duplicates already exist, the guard below raises and
--   NOTHING is created — clean them up deliberately first (keep the oldest
--   row, which carries the reactions/comments), then re-run.
--
-- ORDER: no dependency on other Block 2 files. Requires
--   answers.is_profile_question (profile_daily_question.sql).
-- Idempotent: guard is read-only; CREATE UNIQUE INDEX IF NOT EXISTS.
-- Rollback: drop index if exists public.idx_answers_one_daily_per_user_per_question;
-- Local test (PGlite): supabase/sql/tests/local/daily_answer_unique.test.mjs
--
-- ============================================================
-- PRECHECK (read-only, run first; expect ZERO rows):
--   select question_id, user_id, count(*) as answers,
--          min(created_at) as first_at, max(created_at) as last_at
--   from public.answers
--   where room_id is null and is_profile_question = false and user_id is not null
--   group by question_id, user_id
--   having count(*) > 1
--   order by answers desc, last_at desc;
-- ============================================================

-- Guard: refuse (and change nothing) while duplicates exist — a unique
-- index build would fail on them anyway, this just says why, clearly.
do $$
declare
  v_pairs int;
  v_rows  int;
begin
  select count(*), coalesce(sum(n), 0) into v_pairs, v_rows
  from (
    select count(*) as n
    from public.answers
    where room_id is null and is_profile_question = false and user_id is not null
    group by question_id, user_id
    having count(*) > 1
  ) d;
  if v_pairs > 0 then
    raise exception 'daily_answer_unique: % (question, user) pairs already have more than one daily answer (% rows). Nothing changed — run the PRECHECK query in this file and resolve them first.', v_pairs, v_rows;
  end if;
end;
$$;

create unique index if not exists idx_answers_one_daily_per_user_per_question
  on public.answers (question_id, user_id)
  where room_id is null and is_profile_question = false and user_id is not null;

-- ============================================================
-- VERIFICATION (read-only, after running):
-- 1. Index present with the right predicate:
--      select indexdef from pg_indexes
--      where schemaname = 'public' and indexname = 'idx_answers_one_daily_per_user_per_question';
--    Expect: ... (question_id, user_id) WHERE ((room_id IS NULL) AND
--    (is_profile_question = false) AND (user_id IS NOT NULL))
-- 2. A second daily insert for the same (question, user) now fails with
--    SQLSTATE 23505 and this index name in the message — the client maps
--    that to "already answered" (lib/dailyAnswerGuard.ts).
-- ============================================================
