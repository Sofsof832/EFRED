-- notification_block_visibility.sql
--
-- App Store readiness (2026-10-04), follow-up to block_enforcement.sql.
--
-- block_enforcement.sql already stops NEW notifications between two users
-- once either has blocked the other (BEFORE INSERT guard on notifications;
-- the interactions that would trigger them are rejected too). What it
-- deliberately did NOT do is touch notifications created BEFORE the block —
-- they stay in the table (no retroactive deletion; Apple doesn't require
-- one, and deleting history would be irreversible).
--
-- This file makes the product consistent with how blocking already works
-- for content (get_feed / get_for_you_feed / get_comments_for_answer hide a
-- blocked user's content): the notification list and the unread badge no
-- longer show notifications between the viewer and someone blocked in
-- either direction. Pure read-side filtering — no row is deleted or
-- updated, and unblocking makes the old notifications visible again.
--
-- Both bodies are the LIVE definitions (pg_get_functiondef, 2026-10-04)
-- verbatim, plus one extra condition each — so redefining them here drops
-- nothing an earlier SQL file added. Same signatures and return types, so
-- existing grants are kept by CREATE OR REPLACE.
--
-- Self-notifications (answer_removed / comment_removed / evolution use
-- actor = recipient) are never hidden: is_blocked_between(x, x) is false.
--
-- Requires block_enforcement.sql (is_blocked_between). Idempotent.

begin;

create or replace function public.get_notifications(p_limit integer default 30)
returns table(id uuid, type text, actor_user_id uuid, actor_username text, actor_avatar_url text,
              answer_id uuid, answer_preview text, comment_id uuid, comment_preview text,
              is_read boolean, created_at timestamp with time zone)
language sql
stable security definer
set search_path to 'public', 'pg_temp'
as $function$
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
    -- blocked in either direction -> hidden (history kept, see header)
    and not public.is_blocked_between(n.recipient_user_id, n.actor_user_id)
  order by n.created_at desc
  limit p_limit;
$function$;

create or replace function public.get_unread_notification_count()
returns integer
language sql
stable security definer
set search_path to 'public', 'pg_temp'
as $function$
  select count(*)::integer
  from public.notifications
  where recipient_user_id = auth.uid() and is_read = false
    -- same visibility rule as get_notifications: the badge never counts
    -- something the list wouldn't show
    and not public.is_blocked_between(recipient_user_id, actor_user_id);
$function$;

commit;
