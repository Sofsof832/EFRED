-- vote_requires_answer.sql
--
-- Casting a vote on a daily question now requires having submitted an
-- answer to that same question — otherwise "Antwort des Tages" could be
-- decided by people who never played. Client-side, app/(tabs)/index.tsx
-- already enforces this (handleVote's hasAnsweredCurrent guard, and the
-- voting-phase card's onPress routes an unanswered tap to the sign-up
-- nudge or a short explanation instead of ever calling handleVote) — this
-- is the server-side backstop. votes goes through a plain RLS-gated
-- insert (lib/supabase.ts's answers.vote), not an RPC, so a BEFORE INSERT
-- trigger is the only place to add a check like this — same pattern
-- self_vote_guard.sql already established for this exact table.
--
-- Scoped to room_id is null (the Today screen / daily questions) only.
-- Party-room voting (room_id is not null) is untouched — that mode
-- intentionally still allows anonymous guests to both answer and vote
-- (guest_answers_fix.sql, guest_votes_fix.sql), and has its own
-- round-based integrity rules already (vote_round_integrity_fix.sql).
-- Applying "must have answered" there too would be a real product change
-- to Party, not something this task asked for.
--
-- Guests (voter_id null) on the room_id is null path: not specially
-- handled, and don't need to be. daily_answers_require_account.sql
-- already requires an account to submit a room_id-null answer, so a guest
-- can never have a matching row in public.answers — the "exists an answer
-- by this voter for this question" check below fails for them
-- automatically (user_id = null is never true in SQL, regardless of
-- whether some answers row also happens to have a null user_id — e.g. an
-- answering account later deleted, see account_deletion_fk_hardening.sql
-- — that's still `null = null`, which is NULL, not TRUE). This closes
-- anonymous daily voting as a side effect of the real check, not as a
-- separate special case. guest_votes_fix.sql's "voter_id is null or
-- auth.uid() = voter_id" RLS with_check still lets the insert attempt
-- reach this trigger either way; this is what actually stops it now for
-- the room_id is null path.
--
-- Run this in the Supabase dashboard's SQL editor. Idempotent.

create or replace function public.require_answer_to_vote()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  target_question_id uuid;
begin
  if new.room_id is not null then
    return new;
  end if;

  select question_id into target_question_id
  from public.answers
  where id = new.answer_id;

  if target_question_id is null then
    raise exception 'Answer not found';
  end if;

  if not exists (
    select 1 from public.answers
    where question_id = target_question_id
      and room_id is null
      and user_id = new.voter_id
  ) then
    raise exception 'Must have answered this question to vote';
  end if;

  return new;
end;
$$;

drop trigger if exists require_answer_to_vote_trigger on public.votes;
create trigger require_answer_to_vote_trigger
  before insert on public.votes
  for each row execute procedure public.require_answer_to_vote();

-- Verification — run after applying:
-- 1. Expect an exception ('Must have answered this question to vote') when
--    inserting a room_id-null vote for a (voter_id, answer_id) pair where
--    that voter has no answers row on that answer's question_id.
-- 2. Expect success for a voter who does have one.
-- 3. Expect party-room votes (room_id not null) completely unaffected —
--    this trigger returns immediately for them.
