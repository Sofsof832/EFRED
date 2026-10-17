-- account_deletion_profile_question_fix.sql
--
-- App Store readiness (2026-10-04) — P0: account deletion failed for every
-- user who ever published a Profile Question.
--
-- Root cause (live, confirmed read-only):
--   questions.profile_owner_id -> users(id) has ON DELETE NO ACTION
--   (added by profile_daily_question.sql, AFTER
--   account_deletion_fk_hardening.sql had hardened every other FK), and
--   delete-account never touched questions. auth.admin.deleteUser() cascades
--   auth.users -> public.users, the NO ACTION FK rejects that, the whole
--   deletion rolls back.
--
-- Why not just "ON DELETE SET NULL": questions has a CHECK
-- (questions_profile_fields_check / questions_profile_pair_check) that
-- requires profile_owner_id and profile_question_date to be BOTH null or
-- BOTH set. SET NULL only nulls the FK column -> check violation -> the
-- deletion still fails. And the question can't be deleted either: other
-- users' answers reference it (answers.question_id, NO ACTION), and the
-- deletion policy keeps other people's contributions (same as answers/
-- votes in account_deletion_fk_hardening.sql).
--
-- FIX: a BEFORE DELETE trigger on public.users anonymises the user's
-- profile questions first — owner + date nulled together (satisfies the
-- CHECK), deactivated so they never surface as anyone's "current" question
-- again. Fires on every deletion path (delete-account's auth cascade, a
-- dashboard delete, ...). The question text stays as an anonymised remnant
-- carrying other users' answers — the same treatment answers get.
--
-- Plus delete_user_account_data(p_user_id): delete-account's personal-data
-- deletes in ONE transaction (previously ~13 separate requests from the
-- edge function — a failure halfway left a half-deleted account).
-- Idempotent: running it again deletes nothing and succeeds.
-- service_role only.
--
-- Run in the Supabase SQL editor BEFORE deploying the updated
-- supabase/functions/delete-account (it calls the function below).
-- Idempotent. Verify with supabase/sql/tests/app_store_readiness_tests.sql.

begin;

-- ============================================================
-- 1. Profile questions are anonymised before their owner row goes away
-- ============================================================
create or replace function public.anonymize_profile_questions_on_user_delete()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.questions
     set profile_owner_id = null,
         profile_question_date = null,
         is_active = false
   where profile_owner_id = old.id;
  return old;
end;
$$;

revoke all on function public.anonymize_profile_questions_on_user_delete() from public, anon, authenticated;

drop trigger if exists anonymize_profile_questions_before_user_delete on public.users;
create trigger anonymize_profile_questions_before_user_delete
  before delete on public.users
  for each row execute procedure public.anonymize_profile_questions_on_user_delete();

-- ============================================================
-- 2. Personal data — one transaction, idempotent, service_role only
-- ============================================================
-- Same tables delete-account deleted one request at a time (see that
-- function's "Purely personal data" comment). Everything else either
-- cascades from public.users (reactions, comment_reactions, blocked_users,
-- companion_*, feed_impressions, ...) or is deliberately kept anonymised
-- via ON DELETE SET NULL (answers, votes, rooms, reports, ...) — see
-- account_deletion_fk_hardening.sql.
create or replace function public.delete_user_account_data(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_user_id is null then
    raise exception 'p_user_id is required';
  end if;

  -- Profile questions: anonymised (also done by the trigger above, kept
  -- here so this function alone leaves no owner reference behind).
  update public.questions
     set profile_owner_id = null, profile_question_date = null, is_active = false
   where profile_owner_id = p_user_id;

  delete from public.comments              where user_id = p_user_id;
  delete from public.user_achievements     where user_id = p_user_id;
  delete from public.xp_events             where user_id = p_user_id;
  delete from public.user_badges           where user_id = p_user_id;
  delete from public.time_capsule_entries  where user_id = p_user_id;
  delete from public.journey_progress      where user_id = p_user_id;
  delete from public.journey_answers       where user_id = p_user_id;
  delete from public.follows               where follower_id = p_user_id or following_id = p_user_id;
  delete from public.notifications         where recipient_user_id = p_user_id or actor_user_id = p_user_id;
  delete from public.push_tokens           where user_id = p_user_id;
  delete from public.push_registration_log where user_id = p_user_id;
end;
$$;

-- Supabase grants EXECUTE on new public functions to anon/authenticated by
-- default — this one must never be callable by a user (it would delete
-- anyone's data).
revoke all on function public.delete_user_account_data(uuid) from public, anon, authenticated;
grant execute on function public.delete_user_account_data(uuid) to service_role;

commit;
