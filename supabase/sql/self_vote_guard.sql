-- Server-side defense: block a user from voting for their own answer.
--
-- Client-side, both app/(tabs)/index.tsx and app/(tabs)/play/party.tsx
-- already disable/hide the vote button on your own answer card (isOwn).
-- But voting goes through a plain RLS-gated insert into public.votes
-- (lib/supabase.ts's answers.vote) rather than an RPC — there's no single
-- function to add a check to the way reactions.sql's toggle_reaction has,
-- so a BEFORE INSERT trigger is the equivalent backstop for a direct
-- table insert a buggy or malicious client could otherwise still send.
--
-- Guests (voter_id null) are NOT covered here — same reasoning as
-- guest_votes_fix.sql's anonymous-voting support: there's no server-side
-- identity to compare against answers.user_id for a guest voter.
--
-- Run this in the Supabase dashboard's SQL editor. Idempotent.

create or replace function public.prevent_self_vote()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.voter_id is not null and exists (
    select 1 from public.answers where id = new.answer_id and user_id = new.voter_id
  ) then
    raise exception 'Cannot vote for your own answer';
  end if;
  return new;
end;
$$;

drop trigger if exists prevent_self_vote_trigger on public.votes;
create trigger prevent_self_vote_trigger
  before insert on public.votes
  for each row execute procedure public.prevent_self_vote();
