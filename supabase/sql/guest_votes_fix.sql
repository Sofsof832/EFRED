-- Guests can submit answers (see guest_answers_fix.sql) but voting was
-- still silently broken for them: same drift-from-source bug as
-- answers_insert_own had. The live "votes_insert_own" policy's with_check
-- was
--
--   auth.uid() = voter_id
--
-- with no `voter_id is null or` branch, even though schema.sql's source
-- has always documented guests voting anonymously (voter_id null) as
-- supported ("Votes: read all, insert own or anonymous (one per answer
-- enforced by unique)"). For a guest, auth.uid() is null and voter_id is
-- null, and `null = null` isn't true in SQL, so every guest vote insert
-- was rejected by RLS — swallowed by handleVote's catch block in both
-- app/(tabs)/index.tsx and app/(tabs)/play/party.tsx, so it looked like
-- the vote "took" locally (optimistic UI) but never reached Postgres.
--
-- Found while reproducing the close_round tie/winner race (see
-- room-actions/index.ts's atomic-claim fix) — a scripted 2-vote test
-- against the live DB failed at the voting step itself, before the race
-- being investigated was even reachable.

drop policy if exists "votes_insert_own" on public.votes;
create policy "votes_insert_own" on public.votes
  for insert with check (
    voter_id is null or auth.uid() = voter_id
  );
