-- Fixes: votes stay at 0 for every player, always, in every mode (Solo
-- and Party both go through answers.vote() in lib/supabase.ts).
--
-- Root cause, confirmed directly against the live DB (not just read from
-- database/schema.sql): the increment_votes(uuid) function referenced by
-- the client's vote() call does not exist on the live database at all.
-- A direct REST call to
--   POST /rest/v1/rpc/increment_votes  { "answer_id": "<any uuid>" }
-- returned:
--   PGRST202 "Could not find the function public.increment_votes(answer_id)
--   in the schema cache"
-- and a sample of live `answers` rows (including ones with a real
-- room_id, i.e. actual Party rounds) all show vote_count: 0.
--
-- The client's votes insert (public.votes) succeeds every time — that part
-- was never broken — but the client discarded the RPC call's error instead
-- of checking it (fixed separately in lib/supabase.ts), so this 404 was
-- completely silent. This file just (re)creates the function that
-- database/schema.sql defines but that was apparently never actually run
-- against this project. `create or replace` makes it safe to run even if
-- it turns out to already exist under a different signature.
--
-- Run this in the Supabase dashboard's SQL editor.

create or replace function increment_votes(answer_id uuid)
returns void language sql security definer as $$
  update public.answers set vote_count = vote_count + 1 where id = answer_id;
$$;
