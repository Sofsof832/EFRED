-- Admin "📊 Übersicht" screen (app/(tabs)/admin/index.tsx): two read-only
-- RPCs so the admin can monitor registrations/activity without opening the
-- SQL editor. Both admin-gated via public.is_admin() — same pattern as
-- every other RPC in supabase/sql/admin_setup.sql (SECURITY DEFINER,
-- explicit `if not public.is_admin() then raise exception` guard, revoke
-- from public / grant to authenticated only). Idempotent: safe to re-run.
--
-- "active room" here means rooms.phase <> 'ended' AND created within the
-- last 2 hours — the same window as rooms.expires_at's default (database/
-- schema.sql), so this tracks rooms that are still actually live, not
-- ones a client simply never flipped to 'ended'. The exact set of
-- non-'ended' phase values differs per party mode (see supabase/sql/
-- guessme_mode.sql's extended check constraint) but `<> 'ended'` covers
-- all of them without listing each one.

-- ============================================================
-- get_admin_stats(): one row of headline counters for the stat-card grid.
-- ============================================================
drop function if exists public.get_admin_stats();
create or replace function public.get_admin_stats()
returns table (
  total_users          integer,
  new_users_24h        integer,
  new_users_7d         integer,
  active_rooms         integer,
  players_in_rooms     integer,
  answers_today_daily  integer,
  answers_today_party  integer,
  active_users_24h     integer
)
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  v_total_users         integer;
  v_new_users_24h       integer;
  v_new_users_7d        integer;
  v_active_rooms        integer;
  v_players_in_rooms    integer;
  v_answers_today_daily integer;
  v_answers_today_party integer;
  v_active_users_24h    integer;
begin
  if not public.is_admin() then
    raise exception 'Forbidden: admin only';
  end if;

  select count(*) into v_total_users
  from public.users u;

  select count(*) into v_new_users_24h
  from public.users u
  where u.created_at >= now() - interval '24 hours';

  select count(*) into v_new_users_7d
  from public.users u
  where u.created_at >= now() - interval '7 days';

  select count(*) into v_active_rooms
  from public.rooms r
  where r.phase <> 'ended'
    and r.created_at >= now() - interval '2 hours';

  -- Distinct people, not distinct (room_id, user_id) rows: a real user in
  -- two active rooms at once (a second device, a second tab) would
  -- otherwise be double-counted. Guests (user_id null) have no identity to
  -- dedupe by, so each guest row falls back to its own participant id —
  -- which is exactly "one guest, one count".
  select count(distinct coalesce(rp.user_id::text, rp.id::text)) into v_players_in_rooms
  from public.room_participants rp
  join public.rooms r on r.id = rp.room_id
  where r.phase <> 'ended'
    and r.created_at >= now() - interval '2 hours';

  select count(*) into v_answers_today_daily
  from public.answers a
  where a.created_at >= current_date
    and a.room_id is null
    -- Profile Daily Question (profile_daily_question.sql): this counter
    -- means "Daily/Solo answers today" specifically — a profile-question
    -- answer also has room_id null but isn't one.
    and a.is_profile_question = false;

  select count(*) into v_answers_today_party
  from public.answers a
  where a.created_at >= current_date
    and a.room_id is not null;

  select count(distinct a.user_id) into v_active_users_24h
  from public.answers a
  where a.created_at >= now() - interval '24 hours'
    and a.user_id is not null;

  return query
  select
    v_total_users, v_new_users_24h, v_new_users_7d,
    v_active_rooms, v_players_in_rooms,
    v_answers_today_daily, v_answers_today_party,
    v_active_users_24h;
end;
$$;

revoke all on function public.get_admin_stats() from public;
grant execute on function public.get_admin_stats() to authenticated;

-- ============================================================
-- get_recent_signups: the "Neue Registrierungen" list below the stat
-- grid. has_answered distinguishes a signup who's actually tried the app
-- from one who just created an account — a different (and more
-- actionable) signal for an admin watching testers come in.
-- ============================================================
drop function if exists public.get_recent_signups(integer);
create or replace function public.get_recent_signups(p_limit integer default 20)
returns table (
  id           uuid,
  username     text,
  avatar_url   text,
  level        integer,
  xp           integer,
  created_at   timestamptz,
  has_answered boolean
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
    u.id, u.username, u.avatar_url, u.level, u.xp, u.created_at,
    exists(select 1 from public.answers a where a.user_id = u.id) as has_answered
  from public.users u
  order by u.created_at desc
  limit p_limit;
end;
$$;

revoke all on function public.get_recent_signups(integer) from public;
grant execute on function public.get_recent_signups(integer) to authenticated;
