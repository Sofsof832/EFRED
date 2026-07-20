-- Arena (topic area) selection for Party rooms — see lib/arenas.ts for the
-- client-side ARENAS list. The host picks one when creating a room; every
-- round's get_random_question call for that room then filters on it
-- instead of the default category='debate' OR tier='standard' pool (see
-- create_room/advanceRoomRound in supabase/functions/room-actions/index.ts).
-- NULL means "Gemischt" (no filter) — the same as every existing room.
--
-- get_random_question itself needs no change: its p_category branch
-- already matches ANY category value generically (added in
-- couple_mode.sql for couple_* categories, reused as-is here for arena
-- categories like 'science'/'sport'/etc).
--
-- Deployment order matters: run this migration FIRST, then redeploy
-- room-actions (`npx supabase functions deploy room-actions`). The new
-- function reads/writes rooms.category — deploying it before this column
-- exists would break every create_room insert. Running this migration
-- alone (old function still live) is harmless: the old function just never
-- writes the new column, same as any other room before this feature.
alter table public.rooms
  add column if not exists category text;
