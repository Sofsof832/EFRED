-- comment_thread_participants_notify.sql
--
-- QA fix (2026-09-22, live-test finding): a discussion under an answer
-- only ever notified the ANSWER'S OWNER when someone commented — every
-- other participant in that same thread got nothing.
--
-- ROOT CAUSE: notifications.sql's on_comment_insert_notify (unchanged
-- since it first shipped) only ever looks up the answer's author and
-- inserts exactly one notification row for them. It never looks at who
-- ELSE has already commented in that thread. Reproduced exactly as
-- reported: B comments on A's answer -> A is notified (correct, single
-- recipient happens to be right). A then replies in the same thread -> B
-- (a real participant, just not the answer's owner) gets nothing, because
-- the function was never told to look past answer_author_id.
--
-- FIX: redefine on_comment_insert_notify (same name, same trigger, same
-- table — CREATE OR REPLACE, not a new trigger) to fan out to every
-- DISTINCT participant of the thread under this answer: the answer's
-- owner, plus everyone who has a non-flagged comment on that answer
-- (comments.sql's own comments table — no new table, no new trigger
-- infrastructure). "Discussion" is defined exactly as the task's own
-- constraint states it: there is no parent_comment_id/reply structure
-- today, so a thread IS the full set of comments under one answer_id.
-- Also excludes any participant who has blocked the commenter
-- (public.blocked_users) — a widening of exposure this fan-out would
-- otherwise introduce (before this fix, only the answer's OWNER was ever
-- notified, so a block barely mattered here); see the filter itself
-- below for why.
--
-- Explicitly NOT done in this file (deliberate scope decision, not an
-- oversight — see this feature's report):
--   - Reactions (on_reaction_insert_notify / comment_reactions' trigger,
--     engagement_notifications_v2.sql) are left exactly as they are —
--     answer-reaction notifies the answer's owner, comment-reaction
--     notifies the comment's owner, neither fans out to the wider
--     thread. The task's own spec gates a reaction fan-out behind "sofern
--     das ohne unnötige Notification-Flut sinnvoll abbildbar ist" and
--     asks it only be added "wenn ihr das implementiert" — a reaction is
--     a much higher-frequency action per thread than a comment, and
--     fanning every tap out to every participant risks exactly the
--     "Notification-Flut" the spec warns against. The concrete reported
--     bug is comment-only; this file fixes exactly that.
--   - No participant cap / no separate rate limit on the fan-out itself.
--     comments.sql's post_comment already rate-limits POSTING (20/hour/
--     user, check_and_increment_rate_limit) — that's what bounds how
--     often this trigger can even fire, so a second cap on the fan-out
--     width wasn't asked for and isn't added speculatively.
--
-- No new notifications table, type, or client-side routing needed:
-- every fanned-out row is still type='comment', answer_id=the same
-- answer, comment_id=the just-posted comment — identical shape to what
-- one recipient already got before this fix, just correctly sent to more
-- than one person now. app/notifications.tsx's existing TYPE_ICON/
-- actionText/handlePress for 'comment' need no changes; neither does the
-- red Feed-badge (lib/useUnreadNotifications.ts — same
-- get_unread_notification_count query, now correctly counting these).
--
-- Run this in the Supabase dashboard's SQL editor. Idempotent.

create or replace function public.on_comment_insert_notify()
returns trigger language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_answer_author_id uuid;
begin
  select user_id into v_answer_author_id from public.answers where id = new.answer_id;

  -- Discussion participants = the answer's owner UNION everyone with a
  -- non-flagged comment on this answer (this row, the one that just
  -- fired the trigger, is already visible to this query — AFTER triggers
  -- see their own just-inserted row within the same statement — so it
  -- doesn't need to be unioned in separately). Plain UNION (not UNION
  -- ALL) dedupes the whole set on its own: a participant who commented
  -- three times, or who is both the answer's owner AND a commenter,
  -- still gets exactly one row out of this subquery.
  --
  -- recipient <> new.user_id in the outer filter is what makes this safe
  -- against self-notification AND against re-notifying the very person
  -- who just commented (B's own new comment can't make B "a participant
  -- who gets notified about B's own comment") — same "never notify
  -- someone about their own action" rule every other trigger in this
  -- schema follows.
  insert into public.notifications (recipient_user_id, actor_user_id, type, answer_id, comment_id)
  select distinct participants.recipient, new.user_id, 'comment', new.answer_id, new.id
  from (
    select v_answer_author_id as recipient
    union
    select c.user_id as recipient
    from public.comments c
    where c.answer_id = new.answer_id
      and c.is_flagged = false
  ) participants
  where participants.recipient is not null
    and participants.recipient <> new.user_id
    -- Widened exposure this fan-out would otherwise introduce: before
    -- this fix, only the answer's owner was ever notified, so a block
    -- barely mattered here. Now that every participant can be notified,
    -- a recipient who has blocked the commenter must be skipped — same
    -- filter get_comments_for_answer/get_feed (comments.sql) already
    -- apply to every other read path in this schema.
    and not exists (
      select 1 from public.blocked_users bu
      where bu.blocker_user_id = participants.recipient and bu.blocked_user_id = new.user_id
    );

  return new;
end;
$$;

-- Trigger itself is unchanged (same name, same table, same timing) —
-- re-declared only for idempotency/safety, not because anything about it
-- actually changed.
drop trigger if exists on_comment_insert_notify on public.comments;
create trigger on_comment_insert_notify
  after insert on public.comments
  for each row execute procedure public.on_comment_insert_notify();

-- ============================================================
-- Manual verification — the exact scenario from this task's spec. Run as
-- three different real authenticated accounts (A owns an answer, B and C
-- both comment), checking public.notifications between each step:
--
--   select recipient_user_id, actor_user_id, type, comment_id, created_at
--   from public.notifications
--   where answer_id = '<the answer id>'
--   order by created_at asc;
--
-- 1. B comments -> exactly one new row: recipient=A.
-- 2. A comments -> exactly one new row: recipient=B. (not A itself)
-- 3. C comments -> exactly two new rows: recipient=A, recipient=B.
--    (C gets none for its own comment)
-- 4. B comments again -> exactly two new rows: recipient=A, recipient=C.
-- Every row's answer_id/comment_id must point at the SAME just-posted
-- comment for that step — confirms a single event never produces more
-- than one row per recipient.
-- ============================================================
