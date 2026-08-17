-- push_tokens: one row per (user, device push token) pair, registered
-- from lib/supabase.ts's pushTokens.register() once the player grants
-- notification permission (see lib/notifications.ts's
-- requestPermissionAndEnable, called after the friendly pre-prompt in
-- app/(tabs)/index.tsx). No server-side send logic lives in this app —
-- a separate job would query this table to actually push via Expo's
-- push API; this file only creates the storage + access rules for it.

create table if not exists public.push_tokens (
  id               uuid primary key default uuid_generate_v4(),
  user_id          uuid not null references public.users(id) on delete cascade,
  expo_push_token  text not null,
  platform         text not null,
  created_at       timestamptz not null default now(),
  unique (user_id, expo_push_token)
);

create index if not exists idx_push_tokens_user on public.push_tokens(user_id);

alter table public.push_tokens enable row level security;

-- A user can only register a token against their own account.
drop policy if exists "push_tokens_insert_own" on public.push_tokens;
create policy "push_tokens_insert_own" on public.push_tokens
  for insert with check (auth.uid() = user_id);

-- A user can only remove their own tokens (e.g. disabling notifications).
drop policy if exists "push_tokens_delete_own" on public.push_tokens;
create policy "push_tokens_delete_own" on public.push_tokens
  for delete using (auth.uid() = user_id);

-- A user can also re-register (upsert) their own existing token.
-- pushTokens.register() upserts on the (user_id, expo_push_token) unique
-- constraint via ON CONFLICT DO UPDATE, and Postgres checks the UPDATE
-- policy — not INSERT — for that conflict path. Without this, every
-- *re*-registration of an already-known token (the common case: tokens
-- rarely change, so this fires on most app opens after the first) 42501'd
-- and got silently swallowed by requestPermissionAndEnable's catch. Found
-- during the empty-push_tokens investigation; not itself the cause of a
-- fully empty table (a token's first-ever insert is unaffected), but would
-- bite the moment any token existed at all.
drop policy if exists "push_tokens_update_own" on public.push_tokens;
create policy "push_tokens_update_own" on public.push_tokens
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- A user can read back whether they already have a registered token.
-- Needed by lib/notifications.ts's shouldShowReEnablePrompt (via
-- pushTokens.hasRegisteredToken()) to check real DB state — "does this
-- account already have a token" — as ground truth, independent of the
-- local AsyncStorage counter that caused returning testers to never see
-- the opt-in prompt again. Previously omitted deliberately ("no select
-- policy, per spec") back when nothing needed to read this table back;
-- that constraint no longer holds now that something legitimately does.
drop policy if exists "push_tokens_select_own" on public.push_tokens;
create policy "push_tokens_select_own" on public.push_tokens
  for select using (auth.uid() = user_id);
