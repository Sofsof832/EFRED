-- Guest answers in Party mode never appeared in the voting phase.
--
-- Root cause (confirmed by querying pg_policies on the live DB — this repo
-- has no migration runner, so the live policy can drift from schema.sql's
-- source): the deployed "answers_insert_own" policy's with_check was
--
--   (auth.uid() = user_id) AND (moderated = false)
--
-- not schema.sql's documented `(user_id is null or auth.uid() = user_id)`.
-- For a guest, both auth.uid() and user_id are null, and `null = null` is
-- null (not true) in SQL — so RLS silently rejected every guest insert.
-- answers.submit()'s caller (party.tsx submitAnswer) swallows the error in
-- a catch block, so the guest saw their own answer appear to submit fine
-- locally, but the row never reached Postgres: nobody else's client (nor
-- the guest's own, on refetch) ever saw it, because it never existed.
--
-- Also adds answers.guest_name so a guest's own display name survives on
-- their answer row — until now there was no way to label a guest's answer
-- with anything but a generic "Spieler N", since answers had no guest
-- identity at all (only user_id, null for every guest, indistinguishable
-- from one another).

drop policy if exists "answers_insert_own" on public.answers;
create policy "answers_insert_own" on public.answers
  for insert with check (
    (user_id is null or auth.uid() = user_id)
    and moderated = false
  );

alter table public.answers
  add column if not exists guest_name text;
