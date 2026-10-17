-- user_suspension_extend.sql
--
-- App Store readiness (2026-10-04), follow-up to user_suspension.sql.
-- A suspended account must not take ANY social action. user_suspension.sql
-- covered answers, comments, reactions, comment reactions, follows and
-- Profile Questions; this adds: creating a room (rooms.host_id), joining a
-- room (room_participants.user_id), Party votes (votes.voter_id), Couple
-- agreements and question submissions — plus the admin RPCs the admin UI
-- needs (suspend any user directly, list suspensions). Same table, same
-- trigger function (extended), same 'Account suspended' error contract.
-- Requires user_suspension.sql. Idempotent.

begin;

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
    when 'host_id' then (to_jsonb(new) ->> 'host_id')::uuid
    when 'voter_id' then (to_jsonb(new) ->> 'voter_id')::uuid
  end;
  if public.is_user_suspended(v_actor) then
    raise exception 'Account suspended';
  end if;
  return new;
end;
$$;
revoke all on function public.enforce_not_suspended() from public, anon, authenticated;

drop trigger if exists enforce_not_suspended on public.rooms;
create trigger enforce_not_suspended before insert on public.rooms
  for each row execute procedure public.enforce_not_suspended('host_id');

drop trigger if exists enforce_not_suspended on public.room_participants;
create trigger enforce_not_suspended before insert on public.room_participants
  for each row execute procedure public.enforce_not_suspended('user_id');

drop trigger if exists enforce_not_suspended on public.votes;
create trigger enforce_not_suspended before insert on public.votes
  for each row execute procedure public.enforce_not_suspended('voter_id');

drop trigger if exists enforce_not_suspended on public.couple_agreements;
create trigger enforce_not_suspended before insert on public.couple_agreements
  for each row execute procedure public.enforce_not_suspended('user_id');

drop trigger if exists enforce_not_suspended on public.question_submissions;
create trigger enforce_not_suspended before insert on public.question_submissions
  for each row execute procedure public.enforce_not_suspended('user_id');

-- ── Admin RPCs for the admin UI (is_admin() checked inside) ──────
create or replace function public.admin_suspend_user(p_user_id uuid, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then
    raise exception 'Not authorized';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'Cannot suspend yourself';
  end if;
  insert into public.user_suspensions (user_id, reason, suspended_by)
  values (p_user_id, nullif(btrim(coalesce(p_reason, '')), ''), auth.uid())
  on conflict (user_id) do nothing;
end;
$$;

create or replace function public.admin_list_suspensions()
returns table(user_id uuid, username text, reason text, created_at timestamptz)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then
    raise exception 'Not authorized';
  end if;
  return query
    select s.user_id, u.username, s.reason, s.created_at
      from public.user_suspensions s
      join public.users u on u.id = s.user_id
     order by s.created_at desc;
end;
$$;

revoke all on function public.admin_suspend_user(uuid, text) from public, anon;
grant execute on function public.admin_suspend_user(uuid, text) to authenticated;
revoke all on function public.admin_list_suspensions() from public, anon;
grant execute on function public.admin_list_suspensions() to authenticated;

commit;
