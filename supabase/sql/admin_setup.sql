-- Admin system: flag storage, access check, and the two destructive RPCs
-- the admin screen (app/(tabs)/admin/index.tsx) calls.
--
-- Why admin_flags is a separate table instead of an is_admin column on
-- public.users (which is what was asked for, literally):
--
-- Postgres RLS is row-level, not column-level — a SELECT policy can only
-- say "you may see this row" or "you may not," never "you may see most of
-- this row but not column X." public.users already has
-- `users_read_public for select using (true)` (database/schema.sql) so
-- every row's every column is visible to any signed-in (and anon) caller
-- today. Adding is_admin as a users column would make it world-readable
-- through that same policy — an RLS policy scoped to is_admin alone can't
-- override it, because both policies apply to the same row and Postgres
-- OKs the read if ANY applicable policy passes.
--
-- Column-level GRANT/REVOKE looks like the fix but isn't: Supabase grants
-- table-level SELECT on public.users to authenticated/anon (that's what
-- makes the RLS-gated reads work at all), and a table-level grant already
-- covers every column — a later `revoke select (is_admin) on users ...`
-- does not subtract from it. Actually closing the column off would mean
-- revoking table-level SELECT entirely and re-granting an explicit
-- column list to authenticated/anon instead — which breaks every
-- `.select("*")` / `.insert().select()` / `.update().select()` on users
-- (lib/supabase.ts's auth.getUser() self-heal path, avatar upload, etc.,
-- all return columns implicitly) and leaves an ever-growing allowlist to
-- maintain as the schema changes.
--
-- A separate table sidesteps all of that: its own RLS policy is a real,
-- literal "admins read anyone's, non-admins read only their own" — and
-- since nothing else selects from it, zero existing users-table read
-- paths are touched.
--
-- Deploy: run this file, then fill in the 3 admin emails at the bottom
-- and run that block too. No redeploy of room-actions needed — nothing
-- here is called from it.

create table if not exists public.admin_flags (
  user_id    uuid primary key references public.users(id) on delete cascade,
  is_admin   boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.admin_flags enable row level security;

-- ============================================================
-- is_admin(): the single source of truth every check below (and the
-- client, via RPC) reads from. SECURITY DEFINER so it can read
-- admin_flags regardless of the caller's own row — and, since it always
-- scopes to auth.uid() internally, it can never be asked about anyone
-- else. A missing row (the common case — only admins ever get one) reads
-- as false via the coalesce, not an error.
--
-- Defined before the RLS policy below, which references it — Postgres
-- resolves functions at call time, not statement-definition time, but the
-- CREATE POLICY statement itself still needs the function to already
-- exist when it runs.
-- ============================================================
create or replace function public.is_admin()
returns boolean language sql stable security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    (select is_admin from public.admin_flags where user_id = auth.uid()),
    false
  );
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;

drop policy if exists "admin_flags_read_own_or_admin" on public.admin_flags;
create policy "admin_flags_read_own_or_admin" on public.admin_flags
  for select using (user_id = auth.uid() or public.is_admin());

-- ============================================================
-- delete_question: soft delete only (questions.is_active = false).
-- answers.question_id references questions(id) with no cascade — a real
-- DELETE would fail with a foreign-key violation for any question that's
-- already been answered, which is most of them. Flipping is_active is
-- also what questions_read_active / getRandom / getByTier already filter
-- on, so this is the same "retire a question" mechanism the rest of the
-- app already relies on, just admin-triggered and reversible.
-- ============================================================
create or replace function public.delete_question(question_id uuid)
returns void language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then
    raise exception 'Forbidden: admin only';
  end if;
  update public.questions set is_active = false where id = question_id;
end;
$$;

revoke all on function public.delete_question(uuid) from public;
grant execute on function public.delete_question(uuid) to authenticated;

-- ============================================================
-- admin_delete_user_answers: hard-deletes every answer row belonging to
-- target_user_id. votes.answer_id has on delete cascade (database/
-- schema.sql), so each deleted answer's votes go with it — no orphans.
-- Used both for "Antworten löschen (DB)" on a searched user and for
-- "Meine Antworten löschen" (target_user_id = the admin's own id, called
-- directly from the client — no separate RPC needed for the self case).
-- ============================================================
create or replace function public.admin_delete_user_answers(target_user_id uuid)
returns void language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then
    raise exception 'Forbidden: admin only';
  end if;
  delete from public.answers where user_id = target_user_id;
end;
$$;

revoke all on function public.admin_delete_user_answers(uuid) from public;
grant execute on function public.admin_delete_user_answers(uuid) to authenticated;

-- ============================================================
-- admin_reset_daily_answers: hard-deletes the CALLING admin's own answer
-- rows for a specific set of question ids — today's 3 confirmed daily
-- questions, per "🔄 Neue Runde starten" in app/(tabs)/admin/index.tsx.
-- Narrower than admin_delete_user_answers above (which wipes every answer
-- a target user has ever given): this only clears the 3 daily-question
-- rows so an admin can re-answer today's round for testing without losing
-- unrelated answer history and without waiting for the next calendar day.
-- Always scoped to auth.uid() — no target_user_id param, since this is
-- only ever the calling admin resetting their own test run, never used
-- against another user's answers.
-- ============================================================
create or replace function public.admin_reset_daily_answers(question_ids uuid[])
returns void language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then
    raise exception 'Forbidden: admin only';
  end if;
  delete from public.answers where user_id = auth.uid() and question_id = any(question_ids);
end;
$$;

revoke all on function public.admin_reset_daily_answers(uuid[]) from public;
grant execute on function public.admin_reset_daily_answers(uuid[]) to authenticated;

-- ============================================================
-- SET ADMIN — fill in the 3 real emails and run this block yourself.
--
-- The literal line as requested:
--   -- SET ADMIN: UPDATE users SET is_admin=true WHERE email IN ('email1', 'email2', 'email3');
-- won't run as-is: public.users has no `email` column (email lives on
-- Supabase's own auth.users). Use this instead — same 3 addresses, joined
-- through auth.users to find the matching public.users.id:
-- ============================================================
-- insert into public.admin_flags (user_id, is_admin)
-- select id, true from auth.users where email in ('email1', 'email2', 'email3')
-- on conflict (user_id) do update set is_admin = true;
