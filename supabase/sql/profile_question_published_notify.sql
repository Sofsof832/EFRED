-- profile_question_published_notify.sql
--
-- Feature (2026-09-26): when B publishes a new Profile Question, everyone who
-- FOLLOWS B gets a notification ("B hat eine neue Frage veröffentlicht").
--
-- Social graph: the existing public.follows table (follows_table.sql) —
-- recipients are follows.follower_id where follows.following_id = B. That is
-- the same direction the rest of the app uses ("A folgt B" -> A sees B's
-- content; see get_friends_leaderboard / Feed "Following"). No new social
-- infrastructure. Recipients who have blocked B (public.blocked_users) are
-- skipped, same filter comment_thread_participants_notify.sql applies.
--
-- Server-side: an AFTER INSERT trigger on public.questions, not an edit to
-- publish_profile_question — same pattern as every other notification in
-- this schema (the action's own table triggers it). publish_profile_question
-- is the only path that inserts a row with profile_owner_id set, and the
-- one-per-user-per-UTC-day unique index (profile_daily_question.sql) means
-- a trigger on INSERT fires at most once per owner per day.
--
-- Duplicate protection (belt and braces on top of that index):
--   - trigger only on INSERT, only for profile_owner_id is not null
--   - `not exists` on (recipient, actor, type, same UTC day)
--   - insert ... select distinct
-- Never a self-notification: follows can't contain follower = following
-- (follows_table.sql's own check), and recipient <> owner is filtered anyway.
--
-- Exception-wrapped: a notification failure must never roll back the
-- publish itself.
--
-- Shape: type 'profile_question_published', actor_user_id = B, no
-- answer_id/comment_id. Client deep link: /player/<actor_user_id>, where
-- ProfileQuestionSection shows B's current question.
--
-- Push: publisher's client calls notify-engagement (type
-- 'profile_question_published', question_id) right after publishing; the
-- edge function pushes to exactly the recipients of the rows this trigger
-- inserted — it never rebuilds the follower list itself.
--
-- RUN ORDER: notifications_check_fix.sql first (guarded below).
-- Run in the Supabase dashboard's SQL editor. Idempotent.

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.notifications'::regclass
      and conname = 'notifications_type_check'
      and pg_get_constraintdef(oid) ilike '%profile_question_published%'
  ) then
    raise exception 'notifications constraint not updated yet — run notifications_check_fix.sql first.';
  end if;
end $$;

create or replace function public.on_profile_question_published_notify()
returns trigger language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  if new.profile_owner_id is null then
    return new;
  end if;

  begin
    insert into public.notifications (recipient_user_id, actor_user_id, type)
    select distinct f.follower_id, new.profile_owner_id, 'profile_question_published'
    from public.follows f
    where f.following_id = new.profile_owner_id
      and f.follower_id <> new.profile_owner_id
      and not exists (
        select 1 from public.blocked_users bu
        where bu.blocker_user_id = f.follower_id and bu.blocked_user_id = new.profile_owner_id
      )
      and not exists (
        select 1 from public.notifications n
        where n.recipient_user_id = f.follower_id
          and n.actor_user_id = new.profile_owner_id
          and n.type = 'profile_question_published'
          and (n.created_at at time zone 'utc')::date = (now() at time zone 'utc')::date
      );
  exception when others then
    raise warning 'on_profile_question_published_notify: question % failed: % (%)', new.id, sqlerrm, sqlstate;
  end;

  return new;
end;
$$;

drop trigger if exists on_profile_question_published_notify on public.questions;
create trigger on_profile_question_published_notify
  after insert on public.questions
  for each row
  when (new.profile_owner_id is not null)
  execute procedure public.on_profile_question_published_notify();

-- ============================================================
-- Verification — run after applying:
-- 1. select tgname from pg_trigger where tgname = 'on_profile_question_published_notify'; -- 1 row
-- 2. A follows B. B publishes today's Profile Question:
--      select recipient_user_id, actor_user_id, type, created_at
--      from public.notifications where type = 'profile_question_published'
--      order by created_at desc limit 10;
--    exactly one row per follower of B, none for B, none for followers
--    who blocked B.
-- ============================================================
