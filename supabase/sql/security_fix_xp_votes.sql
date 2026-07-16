-- Security hardening: XP awarding and vote integrity.
--
-- Two exploits fixed here:
-- 1. award_xp(p_user_id, p_xp) let any authenticated client credit
--    arbitrary XP to an arbitrary user — both the target and the amount
--    were client-supplied. Replaced with award_xp_event(event_type), which
--    only ever targets auth.uid() and only ever awards a fixed,
--    server-defined amount per event type.
-- 2. vote_count was incremented by an RPC call the client controlled the
--    invocation of, with no server-side check that a given voter hadn't
--    already voted for a given answer. Replaced with a real uniqueness
--    constraint on votes(voter_id, answer_id) plus triggers that derive
--    vote_count from actual vote rows, so it can never drift from ground
--    truth again.
--
-- Deployment note: this drops award_xp, which supabase/functions/
-- room-actions/index.ts's close_round used to call. Redeploy room-actions
-- (updated to write users.xp/level directly) in the same step as running
-- this file — ideally redeploy room-actions first, since its new version
-- no longer references award_xp at all.

-- ============================================================
-- XP: award_xp_event replaces award_xp
-- ============================================================

drop function if exists public.award_xp(uuid, integer);

create or replace function public.award_xp_event(event_type text)
returns void language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  p_user_id uuid := auth.uid();
  p_xp integer;
  current_xp integer;
  new_xp integer;
  new_level integer;
begin
  if p_user_id is null then
    raise exception 'Not authenticated';
  end if;

  p_xp := case event_type
    when 'answer' then 10
    when 'vote' then 25
    when 'win' then 100
    else null
  end;

  if p_xp is null then
    raise exception 'Unknown XP event type: %', event_type;
  end if;

  select xp into current_xp from public.users where id = p_user_id;
  if current_xp is null then
    raise exception 'User not found';
  end if;

  new_xp := current_xp + p_xp;

  -- Same lookup award_xp used: highest threshold row whose xp_required is
  -- still <= new_xp. Levels 1/2/3/5/10 are the ones this task specifies;
  -- 20 and 50 already exist in level_thresholds as the "extrapolate
  -- beyond" rows, so nothing else needs to change here.
  select level into new_level
  from public.level_thresholds
  where xp_required <= new_xp
  order by xp_required desc
  limit 1;

  update public.users set
    xp = new_xp,
    level = coalesce(new_level, 1),
    updated_at = now()
  where id = p_user_id;
end;
$$;

revoke all on function public.award_xp_event(text) from public;
grant execute on function public.award_xp_event(text) to authenticated;

-- ============================================================
-- VOTES: unique constraint + derived vote_count
-- ============================================================

drop function if exists public.increment_votes(uuid);

-- If the table-level unique(answer_id, voter_id) constraint from
-- database/schema.sql never actually made it onto the live DB (the same
-- kind of drift vote_count_fix.sql found for increment_votes), duplicate
-- signed-in votes on the same answer may already exist — and CREATE
-- UNIQUE INDEX aborts on duplicates. Dedup first (harmless no-op if the
-- constraint already held) so the index below always succeeds.
delete from public.votes v using public.votes v2
where v.voter_id is not null
  and v.voter_id = v2.voter_id
  and v.answer_id = v2.answer_id
  and v.id > v2.id;

-- One vote per signed-in user per answer. Guests (voter_id null) are
-- deliberately excluded, same as the existing table-level constraint in
-- database/schema.sql — this is written as an explicit partial index so
-- it's guaranteed to exist regardless of whether that constraint actually
-- made it onto the live DB.
create unique index if not exists votes_voter_answer_unique
  on public.votes (voter_id, answer_id)
  where voter_id is not null;

create or replace function public.handle_vote_insert()
returns trigger language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  update public.answers set vote_count = vote_count + 1 where id = new.answer_id;
  return new;
end;
$$;

create or replace function public.handle_vote_delete()
returns trigger language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  update public.answers set vote_count = greatest(vote_count - 1, 0) where id = old.answer_id;
  return old;
end;
$$;

drop trigger if exists on_vote_insert on public.votes;
create trigger on_vote_insert
  after insert on public.votes
  for each row execute procedure public.handle_vote_insert();

drop trigger if exists on_vote_delete on public.votes;
create trigger on_vote_delete
  after delete on public.votes
  for each row execute procedure public.handle_vote_delete();

-- One-time backfill: existing vote_count values predate the trigger (and,
-- per vote_count_fix.sql, may have been stuck at 0 for every row) so they
-- need to be reset from the real votes rows once, here, for the "derived
-- from real vote rows only" guarantee to actually hold from this point on.
update public.answers a
set vote_count = (select count(*) from public.votes v where v.answer_id = a.id)
where a.vote_count <> (select count(*) from public.votes v where v.answer_id = a.id);
