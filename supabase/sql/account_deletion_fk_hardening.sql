-- account_deletion_fk_hardening.sql
--
-- Follow-up to question_attribution_fk_fix.sql, which fixed exactly one
-- instance of this bug class (questions.submitted_by_user_id had a bare
-- `references public.users(id)`, defaulting to ON DELETE NO ACTION, which
-- made auth.admin.deleteUser() fail outright for any account holding an
-- approved, attributed community question).
--
-- A full audit of pg_constraint against the LIVE schema (not the SQL files
-- in this repo, which can drift from what's actually deployed) found NINE
-- foreign keys to public.users(id) with no delete action, not one:
--   answers.user_id, comment_reports.reporter_id,
--   guessme_rounds.target_user_id, impostor_rounds.impostor_user_id,
--   reports.reporter_id, room_participants.user_id, rooms.host_id,
--   user_achievements.user_id, votes.voter_id
--
-- Six of these (answers, reports, room_participants, rooms,
-- user_achievements, votes) don't fail delete-account TODAY only because
-- supabase/functions/delete-account/index.ts happens to manually delete
-- those rows before calling auth.admin.deleteUser(). That's exactly the
-- fragility that caused the original bug: correctness depending on an edge
-- function staying in sync with the schema, rather than the constraint
-- itself being correct. This file fixes all nine at the database level so
-- account deletion no longer depends on that edge function's step list.
--
-- Decision per table — SET NULL where the row has value independent of the
-- deleted user (their own removal shouldn't take other people's votes,
-- comments, reactions, or round history with it), CASCADE where the row is
-- purely about that one user and nothing else references it:
--
--   SET NULL: answers.user_id, comment_reports.reporter_id,
--     guessme_rounds.target_user_id, impostor_rounds.impostor_user_id,
--     reports.reporter_id, room_participants.user_id, rooms.host_id,
--     votes.voter_id
--   CASCADE:  user_achievements.user_id (an "earned this badge at this
--     time" row has no meaning and no other referrer once the user is
--     gone — nothing cascades further from it)
--
-- Four of the SET NULL columns (comment_reports.reporter_id,
-- guessme_rounds.target_user_id, impostor_rounds.impostor_user_id,
-- reports.reporter_id) are currently NOT NULL and must be loosened first —
-- SET NULL cannot fire against a NOT NULL column, Postgres would raise a
-- constraint violation the first time it tried. This is safe: dropping
-- NOT NULL never rejects existing rows (they're all currently non-null
-- anyway) and every INSERT path for these columns already supplies a real
-- caller/target id, so no code starts writing NULLs here as a result of
-- this change — only the delete-time backfill does.
--
-- Constraint names below are Postgres's own auto-generated
-- "<table>_<column>_fkey" names, confirmed against the live schema via
-- pg_constraint, not guessed.
--
-- Idempotent: every statement is DROP ... IF EXISTS before ADD, or a
-- DROP NOT NULL (a no-op if already nullable) — safe to re-run.

-- ============================================================
-- 1. Loosen the four NOT NULL columns that need to accept NULL after
--    SET NULL fires.
-- ============================================================
alter table public.comment_reports  alter column reporter_id        drop not null;
alter table public.guessme_rounds   alter column target_user_id     drop not null;
alter table public.impostor_rounds  alter column impostor_user_id   drop not null;
alter table public.reports          alter column reporter_id        drop not null;

-- ============================================================
-- 2. SET NULL group — row survives, author/participant is anonymized.
-- ============================================================
alter table public.answers
  drop constraint if exists answers_user_id_fkey;
alter table public.answers
  add constraint answers_user_id_fkey
  foreign key (user_id) references public.users(id) on delete set null;

alter table public.comment_reports
  drop constraint if exists comment_reports_reporter_id_fkey;
alter table public.comment_reports
  add constraint comment_reports_reporter_id_fkey
  foreign key (reporter_id) references public.users(id) on delete set null;

alter table public.guessme_rounds
  drop constraint if exists guessme_rounds_target_user_id_fkey;
alter table public.guessme_rounds
  add constraint guessme_rounds_target_user_id_fkey
  foreign key (target_user_id) references public.users(id) on delete set null;

alter table public.impostor_rounds
  drop constraint if exists impostor_rounds_impostor_user_id_fkey;
alter table public.impostor_rounds
  add constraint impostor_rounds_impostor_user_id_fkey
  foreign key (impostor_user_id) references public.users(id) on delete set null;

alter table public.reports
  drop constraint if exists reports_reporter_id_fkey;
alter table public.reports
  add constraint reports_reporter_id_fkey
  foreign key (reporter_id) references public.users(id) on delete set null;

alter table public.room_participants
  drop constraint if exists room_participants_user_id_fkey;
alter table public.room_participants
  add constraint room_participants_user_id_fkey
  foreign key (user_id) references public.users(id) on delete set null;

alter table public.rooms
  drop constraint if exists rooms_host_id_fkey;
alter table public.rooms
  add constraint rooms_host_id_fkey
  foreign key (host_id) references public.users(id) on delete set null;

alter table public.votes
  drop constraint if exists votes_voter_id_fkey;
alter table public.votes
  add constraint votes_voter_id_fkey
  foreign key (voter_id) references public.users(id) on delete set null;

-- ============================================================
-- 3. CASCADE group — row is meaningless without the user, nothing else
--    references it.
-- ============================================================
alter table public.user_achievements
  drop constraint if exists user_achievements_user_id_fkey;
alter table public.user_achievements
  add constraint user_achievements_user_id_fkey
  foreign key (user_id) references public.users(id) on delete cascade;

-- ============================================================
-- Verification — run after applying. Expect ZERO rows back: every FK to
-- public.users(id) should now have an explicit CASCADE or SET NULL, none
-- left as the implicit NO ACTION default.
-- ============================================================
-- select
--   tc.conrelid::regclass::text as source_table,
--   a.attname as source_column,
--   case tc.confdeltype
--     when 'a' then 'NO ACTION'
--     when 'r' then 'RESTRICT'
--     when 'c' then 'CASCADE'
--     when 'n' then 'SET NULL'
--     when 'd' then 'SET DEFAULT'
--   end as on_delete
-- from pg_constraint tc
-- join unnest(tc.conkey) with ordinality as k(attnum, ord) on true
-- join pg_attribute a on a.attrelid = tc.conrelid and a.attnum = k.attnum
-- where tc.contype = 'f'
--   and tc.confrelid = 'public.users'::regclass
--   and tc.confdeltype = 'a'
-- order by source_table, source_column;
