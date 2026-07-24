-- question_submissions.sql: community question submissions — a player
-- proposes a question (app/submit-question.tsx), an admin reviews it in
-- the "💡 Vorschläge" section of app/(tabs)/admin/index.tsx and either
-- approves it (promoting it straight into public.questions, live
-- immediately) or rejects it with a short note.
--
-- Run this file, then read the bottom comment for the one manual step
-- (none needed here — see the final comment block for deploy order
-- across this feature's other pieces).
--
-- Depends on supabase/sql/admin_setup.sql (public.is_admin()) — run that
-- first if this is a fresh project.

-- ============================================================
-- 1. questions table: two new columns for crediting the submitter.
-- ============================================================
alter table public.questions add column if not exists submitted_by_user_id uuid references public.users(id);
alter table public.questions add column if not exists show_author boolean not null default false;

create index if not exists idx_questions_submitted_by on public.questions(submitted_by_user_id) where submitted_by_user_id is not null;

-- ============================================================
-- 2. question_submissions table
-- ============================================================
-- text_ar/text_en are nullable (submission form only requires German —
-- see app/submit-question.tsx) — UNLIKE public.questions.text_ar, which
-- stays NOT NULL (every other read path in the app assumes it exists,
-- e.g. party.tsx/index.tsx render it directly with no `?? text_de`
-- fallback the way text_en already gets). admin_approve_submission below
-- resolves that gap at promotion time: a submission with no Arabic
-- reuses its German text for questions.text_ar rather than ever writing
-- an actual NULL there. text_en has no such fallback needed since
-- questions.text_en has been nullable (and read with `?? text_de`
-- everywhere) since debate_questions_seed.sql.
create table if not exists public.question_submissions (
  id           uuid primary key default uuid_generate_v4(),
  user_id      uuid not null references public.users(id) on delete cascade,
  text_de      text not null,
  text_ar      text,
  text_en      text,
  category     text not null,
  reason       text not null,
  show_author  boolean not null default true,
  status       text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  admin_note   text,
  created_at   timestamptz not null default now()
);

create index if not exists idx_question_submissions_status on public.question_submissions(status);
create index if not exists idx_question_submissions_user on public.question_submissions(user_id);

alter table public.question_submissions enable row level security;

-- A user may only ever submit as themselves — same discipline as
-- reactions_insert_own / push_tokens_insert_own.
drop policy if exists "question_submissions_insert_own" on public.question_submissions;
create policy "question_submissions_insert_own" on public.question_submissions
  for insert with check (auth.uid() = user_id);

-- Own rows (so a player can eventually check their own submission's
-- status), or every row if admin.
drop policy if exists "question_submissions_select_own_or_admin" on public.question_submissions;
create policy "question_submissions_select_own_or_admin" on public.question_submissions
  for select using (auth.uid() = user_id or public.is_admin());

-- No update/delete policy for authenticated/anon at all — status only
-- ever transitions via admin_approve_submission/admin_reject_submission
-- below, both SECURITY DEFINER (bypass RLS) and both re-checking
-- is_admin() themselves, same pattern as every other admin_* RPC in this
-- schema (see admin_setup.sql).

-- ============================================================
-- submit_question: the only way a row lands in question_submissions.
-- SECURITY DEFINER so the pending-count check below can't be bypassed by
-- a client that just skips its own pre-check (app/submit-question.tsx
-- does check first, via lib/supabase.ts's submissions.getMyPendingCount,
-- but that's a UX nicety, not the enforcement boundary) — user_id is
-- always auth.uid(), never a caller-supplied parameter, same discipline
-- as award_xp_event (leaderboard.sql).
-- ============================================================
create or replace function public.submit_question(
  p_text_de     text,
  p_text_ar     text,
  p_text_en     text,
  p_category    text,
  p_reason      text,
  p_show_author boolean
)
returns uuid language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  caller_id uuid := auth.uid();
  pending_count integer;
  new_id uuid;
begin
  if caller_id is null then
    raise exception 'Not authenticated';
  end if;
  if p_text_de is null or btrim(p_text_de) = '' then
    raise exception 'German question text is required';
  end if;
  if p_category is null or btrim(p_category) = '' then
    raise exception 'Category is required';
  end if;
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'Reason is required';
  end if;

  select count(*) into pending_count
  from public.question_submissions
  where user_id = caller_id and status = 'pending';

  if pending_count >= 3 then
    raise exception 'You already have 3 pending submissions — wait for one to be reviewed first';
  end if;

  insert into public.question_submissions
    (user_id, text_de, text_ar, text_en, category, reason, show_author)
  values
    (caller_id, btrim(p_text_de), nullif(btrim(coalesce(p_text_ar, '')), ''), nullif(btrim(coalesce(p_text_en, '')), ''), p_category, btrim(p_reason), p_show_author)
  returning id into new_id;

  return new_id;
end;
$$;

revoke all on function public.submit_question(text, text, text, text, text, boolean) from public;
grant execute on function public.submit_question(text, text, text, text, text, boolean) to authenticated;

-- ============================================================
-- get_pending_submissions: the admin panel's "💡 Vorschläge" list.
-- Joins in exactly what the card needs to render without a client-side
-- N+1 (username/avatar/level/dominant_style) — dominant_style is the
-- same mode()-over-answers computation get_friends_leaderboard
-- (leaderboard.sql) already uses to pick another user's companion badge,
-- duplicated here for the same reason it's duplicated there: no local
-- answerHistory exists for anyone but the signed-in player.
-- ============================================================
-- dominant_style_count: added alongside dominant_style (same reasoning as
-- get_friends_leaderboard in leaderboard.sql) so the admin panel's
-- submitter companion badge shows that companion's own progression stage
-- (stageForStyleCount in lib/companions.ts) instead of a level-derived one.
--
-- Postgres cannot change a function's return type via CREATE OR REPLACE —
-- the drop below makes re-running this file safe whether or not an older
-- signature (pre-dominant_style_count) is already deployed.
drop function if exists public.get_pending_submissions();
create or replace function public.get_pending_submissions()
returns table (
  id                   uuid,
  user_id              uuid,
  text_de              text,
  text_ar              text,
  text_en              text,
  category             text,
  reason               text,
  show_author          boolean,
  created_at           timestamptz,
  username             text,
  avatar_url           text,
  level                integer,
  dominant_style       public.answer_style,
  dominant_style_count integer
)
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then
    raise exception 'Forbidden: admin only';
  end if;

  return query
  select
    s.id, s.user_id, s.text_de, s.text_ar, s.text_en, s.category, s.reason, s.show_author, s.created_at,
    u.username, u.avatar_url, u.level,
    (
      select mode() within group (order by a.style)
      from public.answers a
      where a.user_id = u.id and a.is_flagged = false
    ) as dominant_style,
    (
      select count(*)::integer
      from public.answers a
      where a.user_id = u.id and a.is_flagged = false
        and a.style = (
          select mode() within group (order by a2.style)
          from public.answers a2
          where a2.user_id = u.id and a2.is_flagged = false
        )
    ) as dominant_style_count
  from public.question_submissions s
  join public.users u on u.id = s.user_id
  where s.status = 'pending'
  order by s.created_at asc;
end;
$$;

revoke all on function public.get_pending_submissions() from public;
grant execute on function public.get_pending_submissions() to authenticated;

-- ============================================================
-- admin_approve_submission: promotes a pending submission straight into
-- public.questions (ai_generated = false — this is exactly the field
-- that distinguishes human-written questions from the bulk-imported
-- AI-generated catalog) and marks it approved. Returns the new question
-- row so the admin panel can prepend it into the already-loaded "Alle
-- Fragen" list with no extra round trip (see lib/supabase.ts's
-- submissions.approve).
--
-- p_show_author lets the admin override the submitter's own preference
-- at approval time (the confirm modal in app/(tabs)/admin/index.tsx
-- pre-fills it from the submission's own show_author, but the admin has
-- final say) — this is what actually lands in questions.show_author,
-- not question_submissions.show_author.
--
-- category is always hardcoded to 'community' here (2026-07-24), ignoring
-- whatever category the submitter originally picked on the submission
-- form (sub.category, still stored on question_submissions itself for
-- reference on the pending-review card). Every approved community
-- question lands in its own "💡 Community" arena (lib/arenas.ts) instead
-- of scattering into whichever topic category the submitter guessed —
-- otherwise an approved submission had no dedicated place to be found
-- again in Party mode or the admin question list.
-- ============================================================
create or replace function public.admin_approve_submission(submission_id uuid, p_show_author boolean)
returns table (
  id         uuid,
  text_de    text,
  text_ar    text,
  text_en    text,
  category   text,
  tier       public.question_tier,
  is_active  boolean
)
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  sub public.question_submissions%rowtype;
  new_id uuid;
begin
  if not public.is_admin() then
    raise exception 'Forbidden: admin only';
  end if;

  select * into sub from public.question_submissions s where s.id = submission_id and s.status = 'pending';
  if sub is null then
    raise exception 'Submission not found or already resolved';
  end if;

  insert into public.questions
    (text_de, text_ar, text_en, category, ai_generated, is_active, submitted_by_user_id, show_author)
  values
    (sub.text_de, coalesce(sub.text_ar, sub.text_de), sub.text_en, 'community', false, true, sub.user_id, p_show_author)
  returning questions.id into new_id;

  update public.question_submissions set status = 'approved' where question_submissions.id = submission_id;

  return query
  select q.id, q.text_de, q.text_ar, q.text_en, q.category, q.tier, q.is_active
  from public.questions q where q.id = new_id;
end;
$$;

revoke all on function public.admin_approve_submission(uuid, boolean) from public;
grant execute on function public.admin_approve_submission(uuid, boolean) to authenticated;

-- ============================================================
-- admin_reject_submission
-- ============================================================
create or replace function public.admin_reject_submission(submission_id uuid, note text)
returns void language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then
    raise exception 'Forbidden: admin only';
  end if;

  update public.question_submissions
  set status = 'rejected', admin_note = note
  where id = submission_id and status = 'pending';
end;
$$;

revoke all on function public.admin_reject_submission(uuid, text) from public;
grant execute on function public.admin_reject_submission(uuid, text) to authenticated;
