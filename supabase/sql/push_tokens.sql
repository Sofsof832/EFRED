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
