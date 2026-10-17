-- block_enforcement.sql
--
-- App Store readiness (2026-10-04) — P0, Guideline 1.2: blocking was only
-- partial. Feed, For You, comment lists and two notification triggers
-- filtered blocked users, but a blocked user could still comment on,
-- react to, follow, and notify the person who blocked them.
--
-- RULE (both directions, server-side): once A has blocked B — or B has
-- blocked A — neither can create a social interaction aimed at the other:
--   comments           commenter            <-> answer author
--   reactions          reactor              <-> answer author
--   comment_reactions  reactor              <-> comment author
--   follows            follower             <-> followed user
--   answers            Profile-Question answerer <-> question owner
--                      (only is_profile_question rows — Daily/Party
--                      answers aren't aimed at anyone)
-- and no notification is ever created between the two (central guard on
-- notifications — covers every existing and future notification trigger).
-- A new block also removes any follow between the two.
--
-- Enforced as BEFORE INSERT triggers on the tables themselves, not inside
-- post_comment / toggle_reaction / ... — those RPCs have been redefined
-- across several SQL files over time (no migration runner); a trigger
-- can't be silently dropped by a later redefinition, and it also covers
-- direct inserts (follows are inserted directly by the client).
--
-- Reactions/comment reactions are guarded on UPDATE too: toggle_reaction
-- switches an existing reaction's emoji with an UPDATE, which would
-- otherwise let a reaction made before the block keep changing.
-- Not retroactive: comments/reactions created BEFORE a block stay (hidden
-- from the blocker where the existing filters apply); a block also does
-- not keep two users out of the same Party room.
--
-- Guest content (user_id null) has no account to block — skipped.
-- Error contract: raises 'Interaction blocked' — mapped to a localized
-- message by the app (lib/ugcErrors.ts).
--
-- Existing visibility filters (get_feed, get_for_you_feed,
-- get_comments_for_answer, comment/profile-question notification fan-out)
-- are untouched; this only adds what was missing.
--
-- Run in the Supabase SQL editor. Idempotent.

begin;

-- ============================================================
-- 1. Helper — SECURITY DEFINER: blocked_users RLS only shows a blocker
--    their own rows, so an invoker-rights check made during B's insert
--    could never see A's block of B.
-- ============================================================
create or replace function public.is_blocked_between(p_a uuid, p_b uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p_a is not null and p_b is not null and p_a <> p_b and exists (
    select 1 from public.blocked_users b
    where (b.blocker_user_id = p_a and b.blocked_user_id = p_b)
       or (b.blocker_user_id = p_b and b.blocked_user_id = p_a)
  );
$$;

-- Not callable by users: it would reveal who blocked whom.
revoke all on function public.is_blocked_between(uuid, uuid) from public, anon, authenticated;
grant execute on function public.is_blocked_between(uuid, uuid) to service_role;

-- ============================================================
-- 2. Interaction guards
-- ============================================================
create or replace function public.enforce_block_on_comment()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare v_author uuid;
begin
  select a.user_id into v_author from public.answers a where a.id = new.answer_id;
  if public.is_blocked_between(new.user_id, v_author) then
    raise exception 'Interaction blocked';
  end if;
  return new;
end;
$$;

create or replace function public.enforce_block_on_reaction()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare v_author uuid;
begin
  select a.user_id into v_author from public.answers a where a.id = new.answer_id;
  if public.is_blocked_between(new.user_id, v_author) then
    raise exception 'Interaction blocked';
  end if;
  return new;
end;
$$;

create or replace function public.enforce_block_on_comment_reaction()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare v_author uuid;
begin
  select c.user_id into v_author from public.comments c where c.id = new.comment_id;
  if public.is_blocked_between(new.user_id, v_author) then
    raise exception 'Interaction blocked';
  end if;
  return new;
end;
$$;

create or replace function public.enforce_block_on_follow()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if public.is_blocked_between(new.follower_id, new.following_id) then
    raise exception 'Interaction blocked';
  end if;
  return new;
end;
$$;

create or replace function public.enforce_block_on_profile_question_answer()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare v_owner uuid;
begin
  if not coalesce(new.is_profile_question, false) then
    return new;
  end if;
  select q.profile_owner_id into v_owner from public.questions q where q.id = new.question_id;
  if public.is_blocked_between(new.user_id, v_owner) then
    raise exception 'Interaction blocked';
  end if;
  return new;
end;
$$;

-- Central notification guard: silently drops (RETURN NULL) any
-- notification between two users with a block in either direction.
-- Self-notifications (answer_removed / comment_removed / evolution use
-- actor = recipient) are never affected (is_blocked_between is false for
-- p_a = p_b). Checked read-only before writing this: no function relies on
-- a notification insert's RETURNING/row_count.
create or replace function public.enforce_block_on_notification()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if public.is_blocked_between(new.recipient_user_id, new.actor_user_id) then
    return null;
  end if;
  return new;
end;
$$;

-- A new block ends any follow relationship between the two, both ways.
-- SECURITY DEFINER: follows_delete_own only lets the follower delete.
create or replace function public.remove_follows_on_block()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  delete from public.follows
   where (follower_id = new.blocker_user_id and following_id = new.blocked_user_id)
      or (follower_id = new.blocked_user_id and following_id = new.blocker_user_id);
  return new;
end;
$$;

revoke all on function public.enforce_block_on_comment() from public, anon, authenticated;
revoke all on function public.enforce_block_on_reaction() from public, anon, authenticated;
revoke all on function public.enforce_block_on_comment_reaction() from public, anon, authenticated;
revoke all on function public.enforce_block_on_follow() from public, anon, authenticated;
revoke all on function public.enforce_block_on_profile_question_answer() from public, anon, authenticated;
revoke all on function public.enforce_block_on_notification() from public, anon, authenticated;
revoke all on function public.remove_follows_on_block() from public, anon, authenticated;

drop trigger if exists enforce_block_on_comment on public.comments;
create trigger enforce_block_on_comment
  before insert on public.comments
  for each row execute procedure public.enforce_block_on_comment();

drop trigger if exists enforce_block_on_reaction on public.reactions;
create trigger enforce_block_on_reaction
  before insert or update on public.reactions
  for each row execute procedure public.enforce_block_on_reaction();

drop trigger if exists enforce_block_on_comment_reaction on public.comment_reactions;
create trigger enforce_block_on_comment_reaction
  before insert or update on public.comment_reactions
  for each row execute procedure public.enforce_block_on_comment_reaction();

drop trigger if exists enforce_block_on_follow on public.follows;
create trigger enforce_block_on_follow
  before insert on public.follows
  for each row execute procedure public.enforce_block_on_follow();

drop trigger if exists enforce_block_on_profile_question_answer on public.answers;
create trigger enforce_block_on_profile_question_answer
  before insert on public.answers
  for each row execute procedure public.enforce_block_on_profile_question_answer();

drop trigger if exists enforce_block_on_notification on public.notifications;
create trigger enforce_block_on_notification
  before insert on public.notifications
  for each row execute procedure public.enforce_block_on_notification();

drop trigger if exists remove_follows_on_block on public.blocked_users;
create trigger remove_follows_on_block
  after insert on public.blocked_users
  for each row execute procedure public.remove_follows_on_block();

commit;
