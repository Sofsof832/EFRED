-- Basic rate limiting for supabase/functions/room-actions/index.ts.
--
-- request_counts tracks, per (user_id, action), how many calls have landed
-- in the current fixed window. check_and_increment_rate_limit() is a single
-- atomic INSERT ... ON CONFLICT DO UPDATE: it resets the counter to 1 if
-- the existing window has expired, otherwise increments it in place, and
-- returns whether this call is still within p_max — all in one statement,
-- so two concurrent calls for the same (user_id, action) can't both read a
-- stale count and both decide they're allowed (the upsert takes a row lock
-- for the duration of the statement).
--
-- p_user_id is an explicit parameter, not auth.uid() — room-actions calls
-- this with the service-role client on behalf of whichever user (or, for
-- join_room, guest) is making the request, so auth.uid() would just be
-- null there. That also means this must NOT be callable directly by
-- authenticated/anon clients: passing an arbitrary p_user_id would let one
-- user tamper with another user's rate-limit window. Restricted to
-- service_role below, same pattern as award_xp_event's authenticated-only
-- grant in security_fix_xp_votes.sql.
--
-- Run this in the Supabase dashboard's SQL editor, then redeploy
-- room-actions: npx supabase functions deploy room-actions

create table if not exists public.request_counts (
  user_id      uuid not null,
  action       text not null,
  window_start timestamptz not null default now(),
  count        integer not null default 0,
  primary key (user_id, action)
);

alter table public.request_counts enable row level security;
-- No policies — this table is only ever touched through
-- check_and_increment_rate_limit (SECURITY DEFINER, service_role-only),
-- never read or written directly by a client.

create or replace function public.check_and_increment_rate_limit(
  p_user_id uuid,
  p_action text,
  p_max integer,
  p_window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_count integer;
begin
  insert into public.request_counts (user_id, action, window_start, count)
  values (p_user_id, p_action, now(), 1)
  on conflict (user_id, action) do update
    set count = case
          when public.request_counts.window_start <= now() - make_interval(secs => p_window_seconds)
            then 1
          else public.request_counts.count + 1
        end,
        window_start = case
          when public.request_counts.window_start <= now() - make_interval(secs => p_window_seconds)
            then now()
          else public.request_counts.window_start
        end
  returning count into v_count;

  return v_count <= p_max;
end;
$$;

revoke all on function public.check_and_increment_rate_limit(uuid, text, integer, integer) from public;
grant execute on function public.check_and_increment_rate_limit(uuid, text, integer, integer) to service_role;
