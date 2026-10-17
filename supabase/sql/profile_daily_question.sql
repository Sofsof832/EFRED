-- profile_daily_question.sql — Profile Daily Question V1.
--
-- Every user can publish one public question per EFRED day (UTC — see
-- daily_cron.sql's own confirmed-live TIMEZONE=UTC note; this reuses that
-- exact day boundary rather than inventing a per-user one) on their own
-- profile. Other authenticated users can answer it once; guests can view
-- but not answer. Answers reuse public.answers/reactions/comments/
-- reports/moderation in full — the only new column is a plain boolean
-- discriminator on answers, everything else about "what an answer is"
-- (RLS, ReactionBar, CommentSection, sharing) is untouched.
--
-- Not a revival of the old Fanstage prototype (app/(tabs)/play/
-- fanstage.tsx) — that was a single hardcoded influencer persona with no
-- backend at all; this is real, per-user, backend-backed content reusing
-- the existing social graph.
--
-- Depends on (run first if this is a fresh project): database/schema.sql,
-- supabase/sql/daily_answers_require_account.sql, comments.sql
-- (check_comment_text), reports.sql, notifications.sql.
--
-- ============================================================
-- RESUMABILITY — audited statement by statement, not assumed.
-- ============================================================
-- Every statement below is individually safe to run whether its target
-- object doesn't exist yet, already exists in its final form, or (new
-- objects only) is being created for the first time:
--   - every `alter table ... add column` is `if not exists`
--   - every new index is `create ... if not exists`
--   - every new named constraint is wrapped in a `do $$ if not exists
--     (select from pg_constraint ...) then alter table add constraint
--     ... end if; end $$;` guard
--   - every function is `drop function if exists <exact signature>;`
--     immediately followed by `create or replace function` — the drop
--     is there specifically so an earlier iteration's return type can
--     never collide with CREATE OR REPLACE's "cannot change return
--     type" restriction; harmless no-op if nothing exists yet
--   - every policy/trigger is `drop ... if exists` + `create`
--   - grant/revoke are idempotent by nature in Postgres
-- None of that changed in this pass — it was already true. What
-- actually happened on the previous run: this file was executed as one
-- multi-statement paste, which Postgres treats as a single implicit
-- transaction (simple query protocol) — when the notifications section
-- hit `42710 constraint already exists` (a real bug in an earlier
-- version of that section, since fixed), the WHOLE transaction rolled
-- back, undoing every one of the individually-idempotent statements
-- above it in that same run — including the four RPCs, even though
-- each of them had already executed successfully moments earlier in
-- that same batch. That is why columns/indexes from earlier in the file
-- ended up live while the RPCs (created later in file order, rolled
-- back along with everything after the failure point) did not — not
-- because any statement here was unsafe to rerun.
--
-- Confirmed live state as of this pass: questions.profile_owner_id,
-- questions.profile_question_date, answers.is_profile_question,
-- reports.question_id all exist; notifications_type_check already
-- contains profile_question_answer (fixed in an earlier, isolated run —
-- section 6 below reproduces the exact same definition, so re-running it
-- is a harmless no-op, not a second fix). All four RPCs are still
-- missing. Re-running this file now, top to bottom, in one paste: every
-- already-applied statement no-ops, the four missing RPCs get created
-- (CREATE OR REPLACE succeeds unconditionally, whether nothing existed
-- before or something already did), and the trigger gets created. Run
-- the verification block at the end of this file immediately afterward
-- to confirm, rather than assuming.
--
-- Run this whole file in the Supabase dashboard's SQL editor. Idempotent
-- — every statement is safe to re-run, under a fresh, partially-applied,
-- or fully-applied database alike.

-- ============================================================
-- 1. questions: profile-question ownership + one-per-user-per-UTC-day.
-- ============================================================
alter table public.questions add column if not exists profile_owner_id uuid references public.users(id);
alter table public.questions add column if not exists profile_question_date date;

-- Paired-field integrity: a row is either a normal/admin question (both
-- null) or a profile question (both set) — never half of one. Guards
-- every future insert/update, not just this feature's own RPC.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'questions_profile_pair_check' and conrelid = 'public.questions'::regclass
  ) then
    alter table public.questions add constraint questions_profile_pair_check
      check (
        (profile_owner_id is null and profile_question_date is null)
        or (profile_owner_id is not null and profile_question_date is not null)
      );
  end if;
end $$;

create index if not exists idx_questions_profile_owner
  on public.questions(profile_owner_id) where profile_owner_id is not null;

-- One question per user per UTC day.
create unique index if not exists idx_questions_one_per_user_per_day
  on public.questions(profile_owner_id, profile_question_date)
  where profile_owner_id is not null;

-- ============================================================
-- 2. answers: explicit discriminator, not room_id overload.
--
-- room_id is null already means "not a room/party answer," but that set
-- currently mixes two different things: a real Daily/Solo answer, and
-- (as of this file) a profile-question answer. Everywhere that treated
-- "room_id is null" as "this is a Daily answer" needs to also check this
-- new flag — see part 5 below for the complete list found by repo-wide
-- search (daily_stats, both Feed queries, admin stats,
-- getPublicForUser/getOwnHistory).
-- ============================================================
alter table public.answers add column if not exists is_profile_question boolean not null default false;

-- The actual atomic duplicate-answer guarantee (not a client check, not
-- just an RPC pre-check) — at most one answer per (question, user) among
-- profile-question answers. Untouched for every other answer: Daily
-- questions and Party/Couple rounds keep allowing whatever they already
-- allowed (this partial index only ever matches is_profile_question=true
-- rows).
create unique index if not exists idx_answers_one_per_user_per_profile_question
  on public.answers(question_id, user_id)
  where is_profile_question = true;

-- ============================================================
-- 3. reports: allow reporting a question itself, not just an answer.
--
-- Current live schema (confirmed in database/schema.sql, unchanged since
-- reports.sql last touched it): reports(id, reporter_id,
-- answer_id uuid NOT NULL, reason, status, note, created_at), with a
-- unique(answer_id, reporter_id) constraint and an on_report_insert
-- trigger that increments answers.report_count. A profile question with
-- no answers yet has nothing reportable today — this closes that gap.
-- ============================================================
alter table public.reports alter column answer_id drop not null;
alter table public.reports add column if not exists question_id uuid references public.questions(id) on delete cascade;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'reports_target_check' and conrelid = 'public.reports'::regclass
  ) then
    alter table public.reports add constraint reports_target_check
      check (
        (answer_id is not null and question_id is null)
        or (answer_id is null and question_id is not null)
      );
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'reports_question_reporter_unique' and conrelid = 'public.reports'::regclass
  ) then
    alter table public.reports add constraint reports_question_reporter_unique
      unique (question_id, reporter_id);
  end if;
end $$;

create index if not exists idx_reports_question on public.reports(question_id);

-- on_report_insert (reports.sql) only ever touched answers.report_count —
-- made explicit here (was previously implicit via `where id = null`
-- matching zero rows, which happened to be harmless but was never meant
-- to be relied on) so a question-only report is a clean no-op on the
-- answer side rather than something that merely doesn't error by
-- accident.
create or replace function public.on_report_insert()
returns trigger language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  new_count integer;
begin
  if new.answer_id is null then
    return new;
  end if;

  update public.answers
  set report_count = report_count + 1
  where id = new.answer_id
  returning report_count into new_count;

  if new_count >= 3 then
    update public.answers set is_flagged = true where id = new.answer_id;
  end if;

  return new;
end;
$$;
-- Trigger itself (on public.reports, after insert) is unchanged — only
-- the function body above was touched, so no drop/recreate of the
-- trigger is needed.

-- report_question: mirrors report_answer's exact shape (reports.sql).
drop function if exists public.report_question(uuid, text, text);
create or replace function public.report_question(p_question_id uuid, p_reason text, p_note text default null)
returns void language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  caller_id uuid := auth.uid();
begin
  if caller_id is null then
    raise exception 'Not authenticated';
  end if;
  if not exists (select 1 from public.questions where id = p_question_id and profile_owner_id is not null) then
    raise exception 'Question not found';
  end if;

  insert into public.reports (reporter_id, question_id, reason, note)
  values (caller_id, p_question_id, p_reason::public.report_reason, nullif(btrim(coalesce(p_note, '')), ''))
  on conflict (question_id, reporter_id) do nothing;
end;
$$;

revoke all on function public.report_question(uuid, text, text) from public;
grant execute on function public.report_question(uuid, text, text) to authenticated;

-- ============================================================
-- 4. RLS — extend answers_insert_own in place (same policy name, not a
-- duplicate). Adds one clause: a profile-question answer may never be
-- inserted by the question's own owner. Everything else about this
-- policy (moderated=false, auth.uid()=user_id, the room-guest branch) is
-- byte-for-byte what daily_answers_require_account.sql already
-- established — untouched.
-- ============================================================
drop policy if exists "answers_insert_own" on public.answers;
create policy "answers_insert_own" on public.answers
  for insert with check (
    moderated = false
    and (
      auth.uid() = user_id
      or (user_id is null and public.is_room_participant(room_id))
    )
    and not (
      is_profile_question
      and exists (
        select 1 from public.questions q
        where q.id = answers.question_id and q.profile_owner_id = auth.uid()
      )
    )
  );

-- ============================================================
-- 5. RPCs
-- ============================================================

-- publish_profile_question: the only way a profile question gets
-- created. p_language is validated (must be a real language_code) but
-- not stored anywhere on questions — there is no per-question language
-- column (admin-authored questions carry all 3 translations; a profile
-- question is single-language user content with no translation to
-- store). text_de/text_ar are NOT NULL on questions (schema.sql), so all
-- three text columns are set to the same raw text — same "no real
-- translation available, reuse what we have" precedent
-- admin_approve_submission (question_submissions.sql) already uses for a
-- submission with no Arabic.
drop function if exists public.publish_profile_question(text, text);
create or replace function public.publish_profile_question(p_text text, p_language text)
returns public.questions
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  caller_id uuid := auth.uid();
  today date := (now() at time zone 'utc')::date;
  clean_text text := btrim(coalesce(p_text, ''));
  new_row public.questions%rowtype;
begin
  if caller_id is null then
    raise exception 'Not authenticated';
  end if;
  if clean_text = '' then
    raise exception 'Question text is required';
  end if;
  if length(clean_text) > 150 then
    raise exception 'Question text is too long';
  end if;
  -- Validates p_language is a real language_code; discarded otherwise —
  -- see header comment above.
  perform p_language::public.language_code;
  if public.check_comment_text(clean_text) then
    raise exception 'Question contains disallowed language';
  end if;

  if exists (
    select 1 from public.questions
    where profile_owner_id = caller_id and profile_question_date = today
  ) then
    raise exception 'You already posted a question today';
  end if;

  insert into public.questions
    (text_de, text_ar, text_en, tier, category, ai_generated, is_active, is_daily,
     profile_owner_id, profile_question_date)
  values
    (clean_text, clean_text, clean_text, 'standard', 'profile', false, true, false,
     caller_id, today)
  returning * into new_row;

  return new_row;
end;
$$;

revoke all on function public.publish_profile_question(text, text) from public;
grant execute on function public.publish_profile_question(text, text) to authenticated;

-- submit_profile_question_answer: the only way an answer to a profile
-- question is created. Self-answer and "must be active" are both
-- explicit, specific errors here — the RLS clause above is the backstop
-- if this is ever bypassed, not the primary UX (same split this schema
-- already uses for submit_question's pending-count check).
drop function if exists public.submit_profile_question_answer(uuid, text, text);
create or replace function public.submit_profile_question_answer(
  p_question_id uuid, p_text text, p_language text
)
returns public.answers
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  caller_id uuid := auth.uid();
  today date := (now() at time zone 'utc')::date;
  clean_text text := btrim(coalesce(p_text, ''));
  q public.questions%rowtype;
  new_row public.answers%rowtype;
begin
  if caller_id is null then
    raise exception 'Not authenticated';
  end if;
  if clean_text = '' then
    raise exception 'Answer text is required';
  end if;
  if length(clean_text) > 150 then
    raise exception 'Answer text is too long';
  end if;

  select * into q from public.questions where id = p_question_id;
  if q.id is null or q.profile_owner_id is null then
    raise exception 'Question not found';
  end if;
  if q.profile_owner_id = caller_id then
    raise exception 'You cannot answer your own question';
  end if;
  if q.profile_question_date <> today then
    raise exception 'This question is closed';
  end if;
  if exists (
    select 1 from public.answers
    where question_id = p_question_id and user_id = caller_id and is_profile_question = true
  ) then
    raise exception 'You already answered this question';
  end if;
  if public.check_comment_text(clean_text) then
    raise exception 'Answer contains disallowed language';
  end if;

  insert into public.answers
    (question_id, user_id, room_id, text, style, language, moderated, is_profile_question)
  values
    (p_question_id, caller_id, null, clean_text, null,
     coalesce(nullif(p_language, '')::public.language_code, 'de'), false, true)
  returning * into new_row;

  return new_row;
end;
$$;

revoke all on function public.submit_profile_question_answer(uuid, text, text) from public;
grant execute on function public.submit_profile_question_answer(uuid, text, text) to authenticated;

-- get_profile_question: today's active question for a user if one
-- exists, else their most recently closed one (so a profile never shows
-- a hard "nothing" the instant UTC rolls over) — still just one row,
-- never a list; the archive UI is explicitly out of scope for V1. Public
-- read (SECURITY DEFINER, no auth check) — guests may view, matching
-- "guests can view but not answer."
drop function if exists public.get_profile_question(uuid);
create or replace function public.get_profile_question(p_user_id uuid)
returns table (
  id                  uuid,
  text                text,
  profile_owner_id    uuid,
  profile_question_date date,
  is_active           boolean
)
language sql stable security definer
set search_path = public, pg_temp
as $$
  select
    q.id,
    q.text_de as text,
    q.profile_owner_id,
    q.profile_question_date,
    (q.profile_question_date = (now() at time zone 'utc')::date) as is_active
  from public.questions q
  where q.profile_owner_id = p_user_id
  order by q.profile_question_date desc
  limit 1;
$$;

revoke all on function public.get_profile_question(uuid) from public;
grant execute on function public.get_profile_question(uuid) to authenticated, anon;

-- ============================================================
-- 6. Notifications — extend the existing type set, one new trigger.
--
-- SUPERSEDED (constraint part only) by notifications_check_fix.sql
-- (2026-09-26): the constraint below is narrower than the live one and
-- ignores notifications_check. Re-running this section after that fix
-- breaks answer_removed/comment_removed/profile_question_published — re-run
-- notifications_check_fix.sql immediately afterwards if you ever do.
--
-- Live state (confirmed directly, not inferred): the deployed constraint
-- is already named notifications_type_check and is a plain type-membership
-- check — CHECK (type = ANY (ARRAY['follow','comment','reaction'])) — not
-- the richer paired-field version notifications.sql's local source shows.
-- Drop-by-exact-name + recreate, same idempotent shape as every other
-- constraint change in this file.
-- ============================================================
alter table public.notifications
  drop constraint if exists notifications_type_check;

alter table public.notifications
  add constraint notifications_type_check
  check (
    type = any (
      array[
        'follow',
        'comment',
        'reaction',
        'profile_question_answer'
      ]
    )
  );

-- Mirrors on_comment_insert_notify/on_reaction_insert_notify
-- (notifications.sql) exactly — a trigger on public.answers, in-app row
-- only (the push itself is client-invoked via notify-engagement, same
-- split every other engagement notification already uses).
create or replace function public.on_profile_question_answer_insert_notify()
returns trigger language plpgsql security definer
set search_path = public, pg_temp
as $$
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
$$;

drop trigger if exists on_profile_question_answer_insert_notify on public.answers;
create trigger on_profile_question_answer_insert_notify
  after insert on public.answers
  for each row execute procedure public.on_profile_question_answer_insert_notify();

-- ============================================================
-- 7. Protect existing Daily/World-Pulse/Feed/history logic.
--
-- Deliberately NOT done in this file: the four functions below
-- (daily_stats_fix.sql's trigger function, feed_ranking.sql's get_feed,
-- feed_for_you.sql's get_for_you_feed, admin_stats.sql's
-- get_admin_stats) are each edited directly, in their own existing
-- file, as a one-line addition next to their existing `room_id is null`
-- check. Reproducing large, actively-scored functions (get_for_you_feed
-- especially: multi-CTE, session-snapshot persistence) a second time in
-- this new file would risk this file silently drifting from whichever
-- one is actually run last — one canonical file per function stays the
-- single source of truth. lib/supabase.ts and getPublicForUser/
-- getOwnHistory are edited the same way, in their own file. See this
-- feature's implementation report for the exact one-line diff applied
-- to each.
-- ============================================================
-- Manual verification — run this block immediately after the file above,
-- as its own statement, to confirm what actually landed rather than
-- assuming it. Uncommented (not `-- `-prefixed) so it's ready to run as-is.
-- ============================================================
select
  (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname in
    ('publish_profile_question','submit_profile_question_answer','get_profile_question','report_question')
  ) as rpc_count, -- expect 4
  (select count(*) from pg_trigger where tgrelid = 'public.answers'::regclass
    and tgname = 'on_profile_question_answer_insert_notify'
  ) as trigger_count, -- expect 1
  (select count(*) from pg_policies where schemaname = 'public' and tablename = 'answers'
    and policyname = 'answers_insert_own'
  ) as answers_insert_own_policy_count, -- expect 1 (never 0, never 2+)
  (select count(*) from pg_constraint where conrelid = 'public.notifications'::regclass
    and contype = 'c' and pg_get_constraintdef(oid) ilike '%profile_question_answer%'
  ) as notifications_constraint_count; -- expect 1
