-- notifications_check_fix.sql
--
-- Fix (2026-09-26): answering someone's Profile Question failed with
--   new row for relation "notifications" violates check constraint "notifications_check"
--
-- ROOT CAUSE: notifications.sql created TWO check constraints on
-- public.notifications, not one:
--   1. the column-level `type text not null check (type in (...))`
--      -> auto-named notifications_type_check
--   2. the unnamed table-level paired-field check
--        (type = 'follow'   and answer_id is null     and comment_id is null)
--     or (type = 'reaction' and answer_id is not null and comment_id is null)
--     or (type = 'comment'  and answer_id is not null and comment_id is not null)
--      -> auto-named notifications_check
-- profile_daily_question.sql (section 6) and engagement_notifications_v2.sql
-- (section 0) only ever dropped/re-added #1. #2 was never touched, so every
-- row whose type is not follow/reaction/comment still fails it:
--   - 'profile_question_answer' (on_profile_question_answer_insert_notify)
--     -> the whole submit_profile_question_answer transaction rolls back,
--        answer included. That is the reported error.
--   - 'comment_reaction' (on_comment_reaction_insert_notify, NOT exception-
--     wrapped) -> every comment reaction is rolled back the same way.
--   - 'evolution' (check_and_record_companion_evolution) -> fails inside
--     on_reaction_change_check_evolution's exception block, so the answer
--     reaction itself survives, but companion_evolutions never gets a row.
--
-- FIX: drop EVERY check constraint on public.notifications (looked up by
-- catalog, not guessed by name — same approach reaction_companion_migration.sql
-- uses for reactions' emoji check) and re-add exactly two NAMED ones:
--   notifications_type_check    — allowed types (all existing + new ones)
--   notifications_payload_check — which of answer_id/comment_id each type
--                                 carries (replaces notifications_check)
-- No existing type is removed. New types, used by
-- content_removed_notifications.sql and profile_question_published_notify.sql:
--   'answer_removed'             answer_id set   (the removed answer)
--   'comment_removed'            comment_id set  (the removed comment)
--   'profile_question_published' neither set     (actor = question owner)
--
-- RUN ORDER: run this file BEFORE content_removed_notifications.sql and
-- profile_question_published_notify.sql (both refuse to run without it).
-- Never re-run profile_daily_question.sql section 6 or
-- engagement_notifications_v2.sql section 0 after this file — both
-- re-create a narrower notifications_type_check.
--
-- Run this in the Supabase dashboard's SQL editor. Idempotent.

-- ============================================================
-- 0. Diagnose (optional, read-only) — what is live right now:
--    select conname, pg_get_constraintdef(oid)
--    from pg_constraint
--    where conrelid = 'public.notifications'::regclass and contype = 'c';
--    Expected BEFORE this fix: notifications_type_check AND notifications_check.
-- ============================================================

do $$
declare
  v_con record;
begin
  for v_con in
    select con.conname
    from pg_constraint con
    where con.conrelid = 'public.notifications'::regclass
      and con.contype = 'c'
  loop
    execute format('alter table public.notifications drop constraint %I', v_con.conname);
  end loop;
end $$;

alter table public.notifications
  add constraint notifications_type_check
  check (
    type = any (
      array[
        'follow',
        'comment',
        'reaction',
        'profile_question_answer',
        'comment_reaction',
        'evolution',
        'answer_removed',
        'comment_removed',
        'profile_question_published'
      ]
    )
  );

alter table public.notifications
  add constraint notifications_payload_check
  check (
       (type = 'follow'                     and answer_id is null     and comment_id is null)
    or (type = 'reaction'                   and answer_id is not null and comment_id is null)
    or (type = 'comment'                    and answer_id is not null and comment_id is not null)
    or (type = 'profile_question_answer'    and answer_id is not null and comment_id is null)
    -- answer_id is the comment's parent answer (on_comment_reaction_insert_notify)
    or (type = 'comment_reaction'           and comment_id is not null)
    or (type = 'evolution'                  and answer_id is null     and comment_id is null)
    or (type = 'answer_removed'             and answer_id is not null and comment_id is null)
    or (type = 'comment_removed'            and comment_id is not null)
    or (type = 'profile_question_published' and answer_id is null     and comment_id is null)
  );

-- ============================================================
-- Verification — run after applying:
-- ============================================================
select conname, pg_get_constraintdef(oid) as def
from pg_constraint
where conrelid = 'public.notifications'::regclass and contype = 'c'
order by conname;
-- expect exactly 2 rows: notifications_payload_check, notifications_type_check
--
-- End-to-end: as user B, answer user A's active Profile Question — the
-- answer must save and A must get a 'profile_question_answer' row:
--   select * from public.notifications where type = 'profile_question_answer'
--   order by created_at desc limit 5;
