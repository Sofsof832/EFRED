-- get_room_mode_by_code: lets party.tsx's generic join field find out
-- WHICH mode a code actually belongs to after join_room rejects it with
-- "Room mode mismatch" (see supabase/functions/room-actions/index.ts's
-- expected_mode check) — that error string alone doesn't say whether the
-- room is couple/whosaidit/impostor/guessme, which is what previously made
-- handleJoin (app/(tabs)/play/party.tsx) blindly redirect every mismatch
-- to Couple, the only other mode that existed when that redirect was
-- first written.
--
-- No auth required, deliberately: a room's 6-char code is already shared
-- publicly the moment someone invites another player to it (same
-- reasoning join_room itself already applies to a guest's join-by-code —
-- see its own header comment), and this returns nothing beyond the mode
-- string itself. `public.rooms` already has an unauthenticated-readable
-- RLS policy (`rooms_read_active`, database/schema.sql) covering this
-- exact query, so security definer isn't strictly required for access —
-- it's used anyway so this function's own behavior (returning null for
-- any code that isn't both active and real) doesn't depend on RLS
-- staying exactly as-is.
--
-- Run this in the Supabase dashboard's SQL editor. Idempotent.

drop function if exists public.get_room_mode_by_code(text);

create or replace function public.get_room_mode_by_code(p_code text)
returns text
language sql stable security definer
set search_path = public, pg_temp
as $$
  select mode::text
  from public.rooms
  where code = upper(trim(p_code))
    and is_active = true
  limit 1;
$$;

revoke all on function public.get_room_mode_by_code(text) from public;
grant execute on function public.get_room_mode_by_code(text) to anon, authenticated;
