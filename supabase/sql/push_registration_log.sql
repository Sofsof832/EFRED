-- push_registration_log: diagnostic trail for lib/notifications.ts's
-- requestPermissionAndEnable() — see push_tokens.sql for the actual token
-- storage this feeds into. Added because push_tokens stayed completely
-- empty in production TestFlight builds while every config-level cause
-- (missing projectId, missing APNs entitlement) checked out fine, and the
-- one place that could actually explain it — Notifications.
-- getExpoPushTokenAsync() throwing, or the DB write failing — sat inside a
-- try/catch that only did console.error, invisible on a build with no
-- crash reporting (no Sentry/Bugsnag anywhere in package.json). This table
-- makes every branch of that function's outcome visible in the DB instead,
-- surfaced via the admin "📊 Übersicht" panel (see
-- get_recent_push_registration_log below) so failures on real testers'
-- devices can be read without asking them to relay console output.
--
-- outcome values map 1:1 onto requestPermissionAndEnable's branches:
--   granted_token_saved  — permission granted, token fetched, DB write ok
--   permission_denied    — OS permission dialog resolved to 'denied'
--   permission_dismissed — OS dialog resolved to 'undetermined' (backgrounded
--                           the app / dismissed without an explicit choice —
--                           distinct from an actual "no")
--   token_call_threw     — Notifications.getExpoPushTokenAsync() itself
--                           threw (bad projectId, APNs registration timing,
--                           network, etc.) — previously the specific throw
--                           that vanished into the swallowed catch
--   db_write_failed      — token was obtained but pushTokens.register()
--                           (the upsert into push_tokens) threw
--   unsupported_platform — web, or a simulator/emulator (expo-device's
--                           Device.isDevice === false) — a deliberate
--                           no-op, not a failure
--
-- Write-only from the player's perspective (own-row insert only); an admin
-- reads across everyone via the SECURITY DEFINER RPC below plus a direct
-- admin-scoped select policy, same two-layer pattern as the rest of
-- supabase/sql/admin_stats.sql.

create table if not exists public.push_registration_log (
  id          uuid primary key default uuid_generate_v4(),
  user_id     uuid not null references public.users(id) on delete cascade,
  platform    text not null,
  outcome     text not null check (outcome in (
                'granted_token_saved',
                'permission_denied',
                'permission_dismissed',
                'token_call_threw',
                'db_write_failed',
                'unsupported_platform'
              )),
  error_text  text,
  created_at  timestamptz not null default now()
);

create index if not exists idx_push_registration_log_created on public.push_registration_log(created_at desc);

alter table public.push_registration_log enable row level security;

-- A user can log their own registration attempts — the only write path,
-- called from lib/supabase.ts's pushRegistrationLog.record().
drop policy if exists "push_registration_log_insert_own" on public.push_registration_log;
create policy "push_registration_log_insert_own" on public.push_registration_log
  for insert with check (auth.uid() = user_id);

-- Admins can read everyone's rows directly (defense in depth alongside the
-- RPC's own is_admin() check below — same belt-and-suspenders style as
-- admin_flags_read_own_or_admin in admin_setup.sql).
drop policy if exists "push_registration_log_select_admin" on public.push_registration_log;
create policy "push_registration_log_select_admin" on public.push_registration_log
  for select using (public.is_admin());

-- ============================================================
-- get_recent_push_registration_log: the "📡 Push-Registrierung" diagnostic
-- list on the admin Übersicht tab (app/(tabs)/admin/index.tsx) — joins in
-- username so the admin doesn't have to cross-reference a bare user_id.
-- Same shape/gating as get_recent_signups in admin_stats.sql.
-- ============================================================
drop function if exists public.get_recent_push_registration_log(integer);
create or replace function public.get_recent_push_registration_log(p_limit integer default 50)
returns table (
  id          uuid,
  user_id     uuid,
  username    text,
  platform    text,
  outcome     text,
  error_text  text,
  created_at  timestamptz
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
    l.id, l.user_id, u.username, l.platform, l.outcome, l.error_text, l.created_at
  from public.push_registration_log l
  join public.users u on u.id = l.user_id
  order by l.created_at desc
  limit p_limit;
end;
$$;

revoke all on function public.get_recent_push_registration_log(integer) from public;
grant execute on function public.get_recent_push_registration_log(integer) to authenticated;
