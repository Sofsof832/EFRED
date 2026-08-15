-- question_attribution_fk_fix.sql
-- Fixes a live, currently-unhit bug: public.questions.submitted_by_user_id
-- (added question_submissions.sql:17, 2026-07-23 — "💡 Frage vorschlagen"
-- community submissions) was created with a bare `references
-- public.users(id)`, which Postgres defaults to ON DELETE NO ACTION. Nobody
-- has hit this yet because the submission entry point was buried in
-- Settings until this session moved it onto Heute — but as soon as anyone
-- who has an approved, attributed community question tries to delete their
-- account, it fails outright: supabase/functions/delete-account/index.ts
-- calls supabase.auth.admin.deleteUser(userId), which cascades into
-- deleting the public.users row (that FK, unlike this one, already has ON
-- DELETE CASCADE — see delete-account's own header comment), and Postgres
-- then refuses that delete because questions_submitted_by_user_id_fkey
-- still points at the row being removed, with no action telling it what to
-- do instead. The fix: ON DELETE SET NULL — the account goes, the question
-- stays, and the display layer's existing gate (submitted_by_user_id is
-- null => no credit line rendered) already makes that read as anonymous
-- with zero extra logic needed on the display side.
--
-- Idempotent: safe to re-run. Constraint name confirmed against the live
-- schema (lib/database.types.ts's Relationships block for `questions`,
-- foreignKeyName: "questions_submitted_by_user_id_fkey") — this is
-- Postgres's own auto-generated name for a bare column-level `references`,
-- not a guess.
alter table public.questions
  drop constraint if exists questions_submitted_by_user_id_fkey;

alter table public.questions
  add constraint questions_submitted_by_user_id_fkey
  foreign key (submitted_by_user_id)
  references public.users(id)
  on delete set null;
