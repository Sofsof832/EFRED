-- In-app notification center: a bell in the Feed header (app/(tabs)/feed.tsx)
-- that lists "X follows you now" / "X commented on your answer" / "X
-- reacted to your answer" events. See app/notifications.tsx, lib/
-- supabase.ts's `notifications` export, and lib/i18n.ts's
-- `notificationCenter` strings for the client side.
--
-- Depends on (run first if this is a fresh project):
--   - database/schema.sql            (public.users, public.answers)
--   - supabase/sql/follows_table.sql (public.follows)
--   - supabase/sql/comments.sql      (public.comments)
--   - supabase/sql/reactions.sql     (public.reactions)
--
-- Run this whole file in the Supabase dashboard's SQL editor. Idempotent —
-- every statement is safe to re-run.

-- ============================================================
-- 1. notifications table
-- ============================================================
create table if not exists public.notifications (
  id                uuid primary key default uuid_generate_v4(),
  recipient_user_id uuid not null references public.users(id) on delete cascade,
  actor_user_id     uuid not null references public.users(id) on delete cascade,
  type              text not null check (type in ('follow', 'comment', 'reaction')),
  -- Only set for comment/reaction (the answer the actor engaged with);
  -- comment_id only for 'comment' (which specific comment). Kept as a
  -- table CHECK, not just trigger discipline, so a future buggy insert
  -- path can't silently write a 'comment' row with no comment_id — same
  -- "defense in depth" reasoning as reactions.sql's emoji CHECK.
  answer_id         uuid references public.answers(id) on delete cascade,
  comment_id        uuid references public.comments(id) on delete cascade,
  is_read           boolean not null default false,
  created_at        timestamptz not null default now(),
  check (
    (type = 'follow'    and answer_id is null     and comment_id is null)
    or (type = 'reaction' and answer_id is not null and comment_id is null)
    or (type = 'comment'  and answer_id is not null and comment_id is not null)
  )
);

-- get_notifications' own ordering (newest first, scoped to one recipient).
create index if not exists idx_notifications_recipient on public.notifications(recipient_user_id, created_at desc);
-- get_unread_notification_count / mark_notifications_read's own filter.
create index if not exists idx_notifications_unread on public.notifications(recipient_user_id) where is_read = false;

alter table public.notifications enable row level security;

-- A user can only ever see their own notifications.
drop policy if exists "notifications_select_own" on public.notifications;
create policy "notifications_select_own" on public.notifications
  for select using (auth.uid() = recipient_user_id);

-- A user can only ever mark their own notifications read (mark_notifications_read
-- below is SECURITY DEFINER and would bypass this anyway, but this is kept
-- for the same "RLS holds even if security definer weren't there"
-- discipline the rest of this schema follows — see comments.sql/reactions.sql).
drop policy if exists "notifications_update_own" on public.notifications;
create policy "notifications_update_own" on public.notifications
  for update using (auth.uid() = recipient_user_id) with check (auth.uid() = recipient_user_id);

-- Deliberately NO insert or delete policy at all — every notification is
-- created exclusively by the three SECURITY DEFINER triggers below (which
-- bypass RLS as their owning role), so a client can never forge a
-- notification (e.g. faking a "so-and-so followed you" to phish/spam
-- another player) even via a direct PostgREST call.

-- ============================================================
-- 2. Triggers — one notification row per follow/comment/reaction, created
--    automatically by the same insert that creates the underlying row.
--    All three are SECURITY DEFINER (owned by a privileged role, same as
--    every other trigger function in this schema — see comments.sql's
--    on_comment_report_insert) so they can insert into notifications
--    despite it having no insert policy for authenticated/anon.
-- ============================================================

-- follows: a self-follow is already impossible (follows_table.sql's own
-- `check (follower_id <> following_id)`), so no self-notify guard needed
-- here, unlike the comment/reaction triggers below.
create or replace function public.on_follow_insert_notify()
returns trigger language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.notifications (recipient_user_id, actor_user_id, type)
  values (new.following_id, new.follower_id, 'follow');
  return new;
end;
$$;

drop trigger if exists on_follow_insert_notify on public.follows;
create trigger on_follow_insert_notify
  after insert on public.follows
  for each row execute procedure public.on_follow_insert_notify();

-- comments: skipped (no row inserted) when the answer is a guest answer
-- (user_id null — no account to notify) or the commenter is commenting on
-- their own answer. `answer_author_id <> new.user_id` is null (falsy) when
-- either side is null, which naturally covers both the guest-answer case
-- and comments.user_id someday being null (guest comments — schema
-- allows it, though post_comment never produces one today), with no extra
-- branching needed.
create or replace function public.on_comment_insert_notify()
returns trigger language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  answer_author_id uuid;
begin
  select user_id into answer_author_id from public.answers where id = new.answer_id;

  if answer_author_id is not null and answer_author_id <> new.user_id then
    insert into public.notifications (recipient_user_id, actor_user_id, type, answer_id, comment_id)
    values (answer_author_id, new.user_id, 'comment', new.answer_id, new.id);
  end if;
  return new;
end;
$$;

drop trigger if exists on_comment_insert_notify on public.comments;
create trigger on_comment_insert_notify
  after insert on public.comments
  for each row execute procedure public.on_comment_insert_notify();

-- reactions: same guest-answer/self-reaction skip as comments above.
-- toggle_reaction (reactions.sql) only INSERTs for a brand new reaction —
-- switching emoji is an UPDATE and removing one is a DELETE, neither of
-- which fires this trigger, so re-reacting after a switch never spams a
-- second notification for the same still-ongoing reaction.
create or replace function public.on_reaction_insert_notify()
returns trigger language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  answer_author_id uuid;
begin
  select user_id into answer_author_id from public.answers where id = new.answer_id;

  if answer_author_id is not null and answer_author_id <> new.user_id then
    insert into public.notifications (recipient_user_id, actor_user_id, type, answer_id)
    values (answer_author_id, new.user_id, 'reaction', new.answer_id);
  end if;
  return new;
end;
$$;

drop trigger if exists on_reaction_insert_notify on public.reactions;
create trigger on_reaction_insert_notify
  after insert on public.reactions
  for each row execute procedure public.on_reaction_insert_notify();

-- ============================================================
-- 3. get_notifications — the caller's own notifications, newest first,
--    joined with the actor's public username/avatar and a short preview
--    (80 chars) of whichever answer/comment text is relevant. `language
--    sql` (not plpgsql), same reasoning as get_comments_for_answer in
--    comments.sql: this function's own OUT parameters share names with
--    columns being selected (id, type, is_read, created_at), and a pure
--    SQL body has no variable-substitution step to make an unqualified
--    reference ambiguous.
-- ============================================================
create or replace function public.get_notifications(p_limit int default 30)
returns table (
  id               uuid,
  type             text,
  actor_user_id    uuid,
  actor_username   text,
  actor_avatar_url text,
  answer_id        uuid,
  answer_preview   text,
  comment_id       uuid,
  comment_preview  text,
  is_read          boolean,
  created_at       timestamptz
)
language sql stable security definer
set search_path = public, pg_temp
as $$
  select
    n.id,
    n.type,
    n.actor_user_id,
    au.username,
    au.avatar_url,
    n.answer_id,
    case when a.text is null then null
         when char_length(a.text) > 80 then left(a.text, 80) || '…'
         else a.text end as answer_preview,
    n.comment_id,
    case when c.text is null then null
         when char_length(c.text) > 80 then left(c.text, 80) || '…'
         else c.text end as comment_preview,
    n.is_read,
    n.created_at
  from public.notifications n
  join public.users au on au.id = n.actor_user_id
  left join public.answers a on a.id = n.answer_id
  left join public.comments c on c.id = n.comment_id
  where n.recipient_user_id = auth.uid()
  order by n.created_at desc
  limit p_limit;
$$;

revoke all on function public.get_notifications(int) from public;
grant execute on function public.get_notifications(int) to authenticated;

-- ============================================================
-- 4. mark_notifications_read — flips every unread notification of the
--    caller's to read. No args (always "all", per spec — a per-item
--    read/unread toggle isn't part of this v1).
-- ============================================================
create or replace function public.mark_notifications_read()
returns void language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  caller_id uuid := auth.uid();
begin
  if caller_id is null then
    raise exception 'Not authenticated';
  end if;

  update public.notifications
  set is_read = true
  where recipient_user_id = caller_id and is_read = false;
end;
$$;

revoke all on function public.mark_notifications_read() from public;
grant execute on function public.mark_notifications_read() to authenticated;

-- ============================================================
-- 5. get_unread_notification_count — powers the Feed header's bell badge
--    (app/(tabs)/feed.tsx), polled on mount/focus per spec (no realtime
--    for v1).
-- ============================================================
create or replace function public.get_unread_notification_count()
returns integer language sql stable security definer
set search_path = public, pg_temp
as $$
  select count(*)::integer
  from public.notifications
  where recipient_user_id = auth.uid() and is_read = false;
$$;

revoke all on function public.get_unread_notification_count() from public;
grant execute on function public.get_unread_notification_count() to authenticated;
