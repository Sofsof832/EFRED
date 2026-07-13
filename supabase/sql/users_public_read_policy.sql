-- Public player profiles (app/player/[id].tsx) read a user's username,
-- display_name, avatar_url, level, xp and streak_days by id, for ANY user —
-- not just the signed-in one. This repo has no migration runner wired up,
-- so run this manually in the Supabase dashboard's SQL editor.
--
-- This matches the "users_select_public" policy already documented as
-- expected in DB_STATUS.md — re-run safely if you're not sure it's live.
--
-- No column-level restriction is needed: the `users` table holds no
-- sensitive fields (auth email/password live in Supabase's separate
-- `auth.users` table). The client only ever SELECTs the public columns it
-- needs (see `auth.getPublicProfile` in lib/supabase.ts).

drop policy if exists "users_select_public" on public.users;

create policy "users_select_public" on public.users
  for select
  using (true);
