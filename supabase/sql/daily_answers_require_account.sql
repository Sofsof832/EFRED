-- daily_answers_require_account.sql
--
-- Requires an account to submit an answer to a daily/solo question
-- (room_id IS NULL). Party-room answers (room_id IS NOT NULL) keep
-- allowing anonymous guests unchanged — this only closes the room_id IS
-- NULL path.
--
-- Why: an anonymous daily answer can't be blocked, rate-limited, or held
-- accountable, and moderate-answer/index.ts fails OPEN on error (auto-
-- approves rather than blocking), so it's an open door once the app is
-- public. It also gives the guest nothing — no XP, streak, companion, or
-- profile — so it shows first-time players the weakest version of the
-- app for no benefit to them either. Live data checked before this
-- change: 4 guest daily answers out of 115 total (public.answers where
-- room_id is null and user_id is null) — nobody is using it. Those 4 rows
-- are left as-is; they're valid historical rows and deleting them would
-- remove votes/comments other people left on them.
--
-- Depends on public.is_room_participant(uuid) — see
-- supabase/sql/rls_answer_visibility.sql. Run that file first if this is
-- a fresh project (it already is here).
--
-- SECOND PASS on this file, before it ever shipped: the first version's
-- guest branch was `room_id is not null and user_id is null` — it checked
-- ONLY that some room_id was present, not that the anonymous caller
-- actually belongs to that room. Since RLS with_check has no way to
-- verify a client-supplied room_id against anything by default, that
-- would have let any unauthenticated caller insert an answer tagged with
-- ANY room's id — including a room they were never in — and the account
-- requirement above would never even fire, because it only applies when
-- room_id IS NULL. Same bug shape as the read-side gap
-- rls_answer_visibility.sql closed for SELECT (§ "any caller could read
-- any room's answers regardless of participation") — this would have been
-- that same hole reopened on the INSERT side. Caught before landing, not
-- after. Fixed by routing the guest branch through
-- public.is_room_participant(room_id), the same SECURITY DEFINER helper
-- rls_answer_visibility.sql already established as this project's one
-- source of truth for "is this caller actually in this room" — not a
-- second copy of that logic.
--
-- is_room_participant's own documented limitation applies here
-- unchanged, not newly introduced: for an anonymous caller it verifies
-- "this room has at least one guest participant row AND is party mode",
-- not "this caller IS that specific guest" (a guest has no stable
-- identity to check against — see that function's header comment). A
-- second guest who is NOT actually in a given party room could still
-- piggyback an answer into it if that room already has some other guest
-- in it. That is an accepted, already-documented residual exposure this
-- file inherits rather than introduces (rls_answer_visibility.sql's
-- RESIDUAL EXPOSURE section already accepts it for reading that same
-- room's answers) — narrower than "any room, any mode, guest-having or
-- not" by a wide margin, and the honest ceiling of what's checkable
-- without giving guests a stable per-session identity token, which is a
-- real auth-architecture addition, not a policy tweak.
--
-- The authenticated branch (auth.uid() = user_id) is left exactly as it
-- was — this file does not require an authenticated submitter to also be
-- a verified participant of the room they're posting into. That is a
-- narrower, pre-existing gap of the same general shape, not something
-- this pass touches; flagged, not silently bundled in here.
--
-- Every insert into public.answers goes through this exact policy — there
-- is no SECURITY DEFINER RPC that writes to public.answers (confirmed: no
-- `insert into public.answers` anywhere in supabase/sql/ or
-- supabase/functions/), so this single RLS change is complete server-side
-- enforcement, not one of several paths that all need the same guard.
-- Both call sites that reach this policy — app/(tabs)/index.tsx's
-- syncAnswerToBackend (today's daily questions) and
-- components/WeeklyArchive.tsx's handleCatchUpSubmit (past daily
-- questions via "Letzte Woche") — go through the same lib/supabase.ts
-- answers.submit(), so both are covered by this one policy without any
-- separate guard needed. Neither call site passes room_id, so both are
-- squarely in the now-restricted branch.
--
-- Consequence, noted here since this is the source of truth for the
-- invariant: going forward, room_id IS NULL AND user_id IS NULL can only
-- mean "the answering account was later deleted" (see
-- account_deletion_fk_hardening.sql's ON DELETE SET NULL on
-- answers.user_id) — a guest can no longer produce that shape. This does
-- NOT retroactively disambiguate the 4 existing guest rows from before
-- this change, so the "answers/votes can't be told apart from data alone"
-- display-site gap documented earlier this session stays open for rows
-- that predate this migration. A discriminator column is no longer
-- needed for any row created after this ships.
--
-- Idempotent: DROP POLICY IF EXISTS + CREATE POLICY is safe to re-run.

drop policy if exists "answers_insert_own" on public.answers;
create policy "answers_insert_own" on public.answers
  for insert with check (
    moderated = false
    and (
      auth.uid() = user_id
      or (user_id is null and public.is_room_participant(room_id))
    )
  );

-- Verification — run after applying. Expect ZERO rows: no anonymous daily
-- answer should be insertable going forward (this only checks the policy
-- text landed; it doesn't attempt a real insert).
-- select policyname, with_check from pg_policies
-- where tablename = 'answers' and policyname = 'answers_insert_own';
