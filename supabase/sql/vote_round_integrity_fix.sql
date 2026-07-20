-- Party voting integrity fix.
--
-- security_fix_xp_votes.sql added votes_voter_answer_unique on
-- (voter_id, answer_id) — that only stops a signed-in voter from voting
-- twice for the SAME answer. It does nothing to stop them voting for
-- every OTHER answer in the same round too: each insert targets a
-- different answer_id, so none of them collide with that index. A crafted
-- client (not the app UI — the UI only ever lets you tap one card, see
-- handleVote in app/(tabs)/play/party.tsx) can cast up to N votes in a
-- single round (N = number of answers), inflating vote_count and forging
-- the round's winner — exactly the kind of "single source of truth"
-- winner determination close_round (room-actions/index.ts) and
-- applyRoundEnd (party.tsx) otherwise go out of their way to guarantee.
--
-- Also closes the same-class hole where nothing server-side stops a
-- signed-in voter from voting for their own answer in a Party round (the
-- UI's `!isOwn` guard on the vote button is client-side only, same as
-- hasVoted). Deliberately scoped to room votes only (room_id is not
-- null) — the Today screen's vote path (app/(tabs)/index.tsx,
-- syncVoteToBackend) was never audited for whether it already excludes
-- voting on your own answer, so this doesn't touch it.
--
-- Fix: one vote per (voter_id, room_id, round_number) — round_number is
-- looked up server-side from rooms.round_number at insert time, never
-- trusted from the client, so it can't be spoofed to dodge the
-- constraint by claiming a fake round. Votes cast outside a room
-- (room_id null — see app/(tabs)/index.tsx's Today screen, which calls
-- answers.vote() with no room_id) are untouched: they keep relying on the
-- existing per-answer unique index, same as before this migration.
--
-- No client-side changes needed: answers.vote() in lib/supabase.ts already
-- treats any insert failure as "someone already voted" and no-ops
-- (23505 explicitly, everything else via handleVote's catch-all) — a
-- rejected multi-vote or self-vote attempt is silently absorbed exactly
-- like an already-voted retry is today.

alter table public.votes add column if not exists round_number integer;

-- Derives round_number server-side and rejects a self-vote, both before
-- the row (and therefore the unique index below) ever sees it.
create or replace function public.set_vote_round_number()
returns trigger language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  answer_owner uuid;
begin
  if new.voter_id is not null and new.room_id is not null then
    select user_id into answer_owner from public.answers where id = new.answer_id;
    if answer_owner is not null and answer_owner = new.voter_id then
      raise exception 'Cannot vote for your own answer';
    end if;

    select round_number into new.round_number from public.rooms where id = new.room_id;
  end if;

  return new;
end;
$$;

drop trigger if exists on_vote_set_round on public.votes;
create trigger on_vote_set_round
  before insert on public.votes
  for each row execute procedure public.set_vote_round_number();

-- One vote per signed-in user per room per round. Guests (voter_id null)
-- and non-room votes (room_id null, e.g. the Today screen) are
-- deliberately excluded — same scope as votes_voter_answer_unique.
create unique index if not exists votes_voter_room_round_unique
  on public.votes (voter_id, room_id, round_number)
  where voter_id is not null and room_id is not null;
