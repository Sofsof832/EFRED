-- user_suspension.sql
--
-- App Store readiness (2026-10-04) — Guideline 1.2 expects a developer to
-- be able to act against abusive USERS, not only hide their content.
-- Until now an admin could only hide a reported answer.
--
-- Minimal suspension, no moderation platform:
--   - public.user_suspensions — one row per suspended user. A separate
--     table on purpose, NOT a users column: public.users has a table-level
--     INSERT grant for authenticated, so a new users column would be
--     writable by the user at insert time. This table has RLS on and no
--     write policy at all — only the SECURITY DEFINER admin RPCs below
--     write it.
--   - A suspended user can't create answers, comments, reactions, comment
--     reactions, follows or Profile Questions (BEFORE INSERT triggers;
--     raises 'Account suspended', mapped by the app in lib/ugcErrors.ts).
--     Reading, account deletion and data export are NOT affected.
--   - admin_suspend_report_author(report_id, reason): suspends the author
--     of a reported answer straight from the admin review queue — the
--     admin UI never needs to see a user id.
--   - admin_unsuspend_user(user_id): lifts it.
--   Both check public.is_admin() (admin_flags).
--
-- Run in the Supabase SQL editor. Idempotent.

begin;

create table if not exists public.user_suspensions (
  user_id      uuid primary key references public.users(id) on delete cascade,
  reason       text,
  suspended_by uuid references public.users(id) on delete set null,
  created_at   timestamptz not null default now()
);

alter table public.user_suspensions enable row level security;

-- Admins may read the list; nobody writes it directly.
drop policy if exists "user_suspensions_admin_read" on public.user_suspensions;
create policy "user_suspensions_admin_read" on public.user_suspensions
  for select using (public.is_admin());

create or replace function public.is_user_suspended(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p_user_id is not null and exists (
    select 1 from public.user_suspensions s where s.user_id = p_user_id
  );
$$;

revoke all on function public.is_user_suspended(uuid) from public, anon, authenticated;
grant execute on function public.is_user_suspended(uuid) to service_role;

-- ── Enforcement ───────────────────────────────────────────────
-- One trigger function, told which column holds the acting user.
create or replace function public.enforce_not_suspended()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid;
begin
  v_actor := case tg_argv[0]
    when 'user_id' then (to_jsonb(new) ->> 'user_id')::uuid
    when 'follower_id' then (to_jsonb(new) ->> 'follower_id')::uuid
    when 'profile_owner_id' then (to_jsonb(new) ->> 'profile_owner_id')::uuid
  end;
  if public.is_user_suspended(v_actor) then
    raise exception 'Account suspended';
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_not_suspended() from public, anon, authenticated;

drop trigger if exists enforce_not_suspended on public.answers;
create trigger enforce_not_suspended before insert on public.answers
  for each row execute procedure public.enforce_not_suspended('user_id');

drop trigger if exists enforce_not_suspended on public.comments;
create trigger enforce_not_suspended before insert on public.comments
  for each row execute procedure public.enforce_not_suspended('user_id');

drop trigger if exists enforce_not_suspended on public.reactions;
create trigger enforce_not_suspended before insert on public.reactions
  for each row execute procedure public.enforce_not_suspended('user_id');

drop trigger if exists enforce_not_suspended on public.comment_reactions;
create trigger enforce_not_suspended before insert on public.comment_reactions
  for each row execute procedure public.enforce_not_suspended('user_id');

drop trigger if exists enforce_not_suspended on public.follows;
create trigger enforce_not_suspended before insert on public.follows
  for each row execute procedure public.enforce_not_suspended('follower_id');

-- Profile Questions are questions rows with a profile_owner_id
-- (publish_profile_question); admin/seed questions have none -> unaffected.
drop trigger if exists enforce_not_suspended on public.questions;
create trigger enforce_not_suspended before insert on public.questions
  for each row execute procedure public.enforce_not_suspended('profile_owner_id');

-- ── Admin RPCs ────────────────────────────────────────────────
create or replace function public.admin_suspend_report_author(p_report_id uuid, p_reason text default null)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_author uuid;
begin
  if not public.is_admin() then
    raise exception 'Not authorized';
  end if;
  select a.user_id into v_author
    from public.reports r
    join public.answers a on a.id = r.answer_id
   where r.id = p_report_id;
  -- Guest answer / author already deleted: nobody to suspend.
  if v_author is null then
    return false;
  end if;
  insert into public.user_suspensions (user_id, reason, suspended_by)
  values (v_author, nullif(btrim(coalesce(p_reason, '')), ''), auth.uid())
  on conflict (user_id) do nothing;
  return true;
end;
$$;

create or replace function public.admin_unsuspend_user(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then
    raise exception 'Not authorized';
  end if;
  delete from public.user_suspensions where user_id = p_user_id;
end;
$$;

revoke all on function public.admin_suspend_report_author(uuid, text) from public, anon;
grant execute on function public.admin_suspend_report_author(uuid, text) to authenticated;
revoke all on function public.admin_unsuspend_user(uuid) from public, anon;
grant execute on function public.admin_unsuspend_user(uuid) to authenticated;

commit;
