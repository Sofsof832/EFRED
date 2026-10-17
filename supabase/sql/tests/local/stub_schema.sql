-- Minimal stand-in for the live EFRED schema (only what the readiness
-- migrations + tests touch), mirroring the live FK delete rules, CHECKs,
-- auth.uid(), is_admin() and check_comment_text() as read from production.
create role anon; create role authenticated; create role service_role;
create schema auth;
create table auth.users (id uuid primary key, email text);
create or replace function auth.uid() returns uuid language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''),
                  (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid
$$;

create table public.users (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null, display_name text not null, avatar_url text);

create table public.questions (
  id uuid primary key default gen_random_uuid(),
  text_de text not null, text_ar text not null, text_en text,
  tier text, category text, ai_generated boolean, is_active boolean default true, is_daily boolean,
  profile_owner_id uuid references public.users(id),            -- live: ON DELETE NO ACTION
  profile_question_date date,
  submitted_by_user_id uuid references public.users(id) on delete set null,
  constraint questions_profile_pair_check check (
    (profile_owner_id is null and profile_question_date is null) or
    (profile_owner_id is not null and profile_question_date is not null)));

create table public.rooms (id uuid primary key default gen_random_uuid(), code text not null,
  host_id uuid references public.users(id) on delete set null);

create table public.answers (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.questions(id),   -- live: NO ACTION
  user_id uuid references public.users(id) on delete set null,
  room_id uuid references public.rooms(id) on delete set null,
  text text not null, language text, is_profile_question boolean default false,
  moderated boolean default false, is_flagged boolean default false, report_count int default 0,
  created_at timestamptz default now());

create table public.comments (id uuid primary key default gen_random_uuid(),
  answer_id uuid not null references public.answers(id) on delete cascade,
  user_id uuid references public.users(id) on delete cascade, text text not null,
  is_flagged boolean default false);
create table public.reactions (id uuid primary key default gen_random_uuid(),
  answer_id uuid not null references public.answers(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade, emoji text not null);
create table public.comment_reactions (id uuid primary key default gen_random_uuid(),
  comment_id uuid not null references public.comments(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade, emoji text not null);
create table public.follows (
  follower_id uuid not null references public.users(id) on delete cascade,
  following_id uuid not null references public.users(id) on delete cascade,
  primary key (follower_id, following_id));
create table public.notifications (id uuid primary key default gen_random_uuid(),
  recipient_user_id uuid not null references public.users(id) on delete cascade,
  actor_user_id uuid not null references public.users(id) on delete cascade,
  type text not null, answer_id uuid, comment_id uuid,
  is_read boolean not null default false, created_at timestamptz not null default now(),
  constraint notifications_type_check check (type = any (array['follow','comment','reaction','profile_question_answer','comment_reaction','evolution','answer_removed','comment_removed','profile_question_published'])),
  constraint notifications_payload_check check (((type = 'follow') and (answer_id is null) and (comment_id is null)) or ((type = 'reaction') and (answer_id is not null) and (comment_id is null)) or ((type = 'comment') and (answer_id is not null) and (comment_id is not null)) or ((type = 'profile_question_answer') and (answer_id is not null) and (comment_id is null)) or ((type = 'comment_reaction') and (comment_id is not null)) or ((type = 'evolution') and (answer_id is null) and (comment_id is null)) or ((type = 'answer_removed') and (answer_id is not null) and (comment_id is null)) or ((type = 'comment_removed') and (comment_id is not null)) or ((type = 'profile_question_published') and (answer_id is null) and (comment_id is null))));
create table public.blocked_users (
  blocker_user_id uuid not null references public.users(id) on delete cascade,
  blocked_user_id uuid not null references public.users(id) on delete cascade,
  primary key (blocker_user_id, blocked_user_id));
create table public.reports (id uuid primary key default gen_random_uuid(),
  answer_id uuid references public.answers(id) on delete set null,
  reporter_id uuid references public.users(id) on delete set null,
  question_id uuid references public.questions(id) on delete cascade,
  reason text not null, status text default 'pending',
  constraint reports_status_check check (status = any (array['pending','reviewed','dismissed'])),
  constraint reports_target_check check (((answer_id is not null) and (question_id is null)) or ((answer_id is null) and (question_id is not null))));
create table public.push_tokens (user_id uuid not null references public.users(id) on delete cascade,
  expo_push_token text not null, platform text not null);
create table public.push_registration_log (user_id uuid references public.users(id) on delete cascade);
create table public.xp_events (user_id uuid not null references public.users(id) on delete cascade, amount int not null);
create table public.user_achievements (user_id uuid references public.users(id) on delete cascade);
create table public.user_badges (user_id uuid references public.users(id) on delete cascade);
create table public.time_capsule_entries (user_id uuid references public.users(id) on delete cascade);
create table public.journey_progress (user_id uuid references public.users(id) on delete cascade);
create table public.journey_answers (user_id uuid references public.users(id) on delete cascade);
create table public.admin_flags (user_id uuid primary key references public.users(id) on delete cascade, is_admin boolean default false);

create table public.banned_words (id uuid primary key default gen_random_uuid(), word text);
insert into public.banned_words (word) values ('arschloch'),('asshole'),('bitch'),('cunt'),('fotze'),('fuck'),
  ('hurensohn'),('scheisse'),('shit'),('wichser'),('ابن الكلب'),('شرموطة'),('كسمك');
create or replace function public.check_comment_text(p_text text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.banned_words w where strpos(lower(p_text), lower(w.word)) > 0)
$$;
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select is_admin from public.admin_flags where user_id = auth.uid()), false)
$$;

-- Verbatim copy of the live public.admin_review_report (pg_get_functiondef, 2026-10-04).
CREATE OR REPLACE FUNCTION public.admin_review_report(report_id uuid, action text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  claimed_answer_id uuid;
  v_owner_id uuid;
  v_notified boolean := false;
begin
  if not public.is_admin() then
    raise exception 'Forbidden: admin only';
  end if;
  if action not in ('dismiss', 'remove') then
    raise exception 'Invalid action: %', action;
  end if;

  update public.reports
  set status = case when action = 'remove' then 'reviewed' else 'dismissed' end
  where id = report_id and status = 'pending'
  returning answer_id into claimed_answer_id;

  if claimed_answer_id is null then
    raise exception 'Report not found or already resolved';
  end if;

  if action = 'remove' then
    update public.answers set is_flagged = true where id = claimed_answer_id;

    begin
      select a.user_id into v_owner_id from public.answers a where a.id = claimed_answer_id;

      if v_owner_id is not null
         and v_owner_id is distinct from auth.uid()
         and not exists (
           select 1 from public.notifications n
           where n.type = 'answer_removed' and n.answer_id = claimed_answer_id
         )
      then
        insert into public.notifications (recipient_user_id, actor_user_id, type, answer_id)
        values (v_owner_id, v_owner_id, 'answer_removed', claimed_answer_id);
        v_notified := true;
      end if;
    exception when others then
      raise warning 'admin_review_report: answer_removed notification for % failed: % (%)',
        claimed_answer_id, sqlerrm, sqlstate;
      v_notified := false;
    end;
  else
    update public.answers set is_flagged = false, report_count = 0 where id = claimed_answer_id;
  end if;

  return v_notified;
end;
$function$;
-- Verbatim live notification triggers (pg_get_functiondef / pg_get_triggerdef, 2026-10-04)

CREATE OR REPLACE FUNCTION public.on_comment_insert_notify()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
$function$
;
CREATE TRIGGER on_comment_insert_notify AFTER INSERT ON public.comments FOR EACH ROW EXECUTE FUNCTION on_comment_insert_notify();

CREATE OR REPLACE FUNCTION public.on_comment_reaction_insert_notify()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_comment_owner uuid;
  v_answer_id     uuid;
begin
  select c.user_id, c.answer_id into v_comment_owner, v_answer_id
  from public.comments c
  where c.id = new.comment_id;

  if v_comment_owner is not null and v_comment_owner <> new.user_id then
    insert into public.notifications (recipient_user_id, actor_user_id, type, answer_id, comment_id)
    values (v_comment_owner, new.user_id, 'comment_reaction', v_answer_id, new.comment_id);
  end if;
  return new;
end;
$function$
;
CREATE TRIGGER on_comment_reaction_insert_notify AFTER INSERT ON public.comment_reactions FOR EACH ROW EXECUTE FUNCTION on_comment_reaction_insert_notify();

CREATE OR REPLACE FUNCTION public.on_follow_insert_notify()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  insert into public.notifications (recipient_user_id, actor_user_id, type)
  values (new.following_id, new.follower_id, 'follow');
  return new;
end;
$function$
;
CREATE TRIGGER on_follow_insert_notify AFTER INSERT ON public.follows FOR EACH ROW EXECUTE FUNCTION on_follow_insert_notify();

CREATE OR REPLACE FUNCTION public.on_profile_question_answer_insert_notify()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  owner_id uuid;
begin
  if not new.is_profile_question then
    return new;
  end if;

  select profile_owner_id into owner_id from public.questions where id = new.question_id;

  if owner_id is not null and owner_id <> new.user_id then
    insert into public.notifications (recipient_user_id, actor_user_id, type, answer_id)
    values (owner_id, new.user_id, 'profile_question_answer', new.id);
  end if;

  return new;
end;
$function$
;
CREATE TRIGGER on_profile_question_answer_insert_notify AFTER INSERT ON public.answers FOR EACH ROW EXECUTE FUNCTION on_profile_question_answer_insert_notify();

CREATE OR REPLACE FUNCTION public.on_reaction_insert_notify()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
$function$
;
CREATE TRIGGER on_reaction_insert_notify AFTER INSERT ON public.reactions FOR EACH ROW EXECUTE FUNCTION on_reaction_insert_notify();

-- Live (pre-fix) notification list / badge RPCs, verbatim (2026-10-04) —
-- notification_block_visibility.sql replaces both.
create or replace function public.get_notifications(p_limit integer default 30)
returns table(id uuid, type text, actor_user_id uuid, actor_username text, actor_avatar_url text,
              answer_id uuid, answer_preview text, comment_id uuid, comment_preview text,
              is_read boolean, created_at timestamp with time zone)
language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
  select n.id, n.type, n.actor_user_id, au.username, au.avatar_url, n.answer_id,
    case when a.text is null then null when char_length(a.text) > 80 then left(a.text, 80) || '…' else a.text end,
    n.comment_id,
    case when c.text is null then null when char_length(c.text) > 80 then left(c.text, 80) || '…' else c.text end,
    n.is_read, n.created_at
  from public.notifications n
  join public.users au on au.id = n.actor_user_id
  left join public.answers a on a.id = n.answer_id
  left join public.comments c on c.id = n.comment_id
  where n.recipient_user_id = auth.uid()
  order by n.created_at desc
  limit p_limit;
$function$;
create or replace function public.get_unread_notification_count() returns integer
language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
  select count(*)::integer from public.notifications where recipient_user_id = auth.uid() and is_read = false;
$function$;

-- Tables user_suspension_extend.sql attaches triggers to (live columns, minimal).
create table public.room_participants (id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  user_id uuid references public.users(id) on delete set null, guest_name text);
create table public.votes (id uuid primary key default gen_random_uuid(),
  answer_id uuid not null references public.answers(id) on delete cascade,
  voter_id uuid references public.users(id) on delete set null, room_id uuid);
create table public.couple_agreements (id uuid primary key default gen_random_uuid(),
  room_id uuid, round_number int, user_id uuid references public.users(id) on delete cascade, agreed boolean);
create table public.question_submissions (id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade, text_de text, category text not null);
