-- Party tab restructure: 4 top-level mode cards (2er/2-8er/Big Party/
-- Paar-Modus) instead of the single arena-card list. 2er and Big Party
-- are new room sizes (max_players=2 and max_players=100 respectively,
-- alongside the existing 8-player default) — see
-- app/(tabs)/play/party.tsx's PARTY_ROOM_MODES and
-- supabase/functions/room-actions/index.ts's create_room, which now
-- validates max_players against exactly {2, 8, 100} for mode='party'.
--
-- voting_seconds is new: an optional per-room cap on how long the voting
-- phase can stay open, derived per room size at create_room time (null
-- for 2er/2-8er — their voting phase stays exactly as untimed as it's
-- always been; 45s for Big Party — see create_room's comments for why).
-- Nullable with no default, so every room created before this migration
-- (and 2er/2-8er rooms created after it) reads as "untimed", matching
-- current behavior exactly. Not yet enforced by any client — this column
-- only stores the value for now.
--
-- Run this in the Supabase dashboard's SQL editor, then redeploy
-- supabase/functions/room-actions (it now reads/writes voting_seconds and
-- validates max_players for party rooms).

alter table public.rooms
  add column if not exists voting_seconds integer;
