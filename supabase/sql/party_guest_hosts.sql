-- Guest room creation for 2er (duel, max_players=2) Party rooms only —
-- 2-8er and Big Party still require a real logged-in account to create,
-- unchanged. See app/(tabs)/play/party.tsx's handleSelectRoomMode/
-- handleCreate and supabase/functions/room-actions/index.ts's create_room
-- (only accepts a missing/anon JWT when payload.mode='party' AND
-- payload.max_players===2).
--
-- host_id becomes nullable — a guest-created duel room has no user to
-- point it at. host_guest_name carries the guest host's nickname instead
-- (same free-text convention room_participants.guest_name already uses
-- for guest joiners).
alter table public.rooms
  alter column host_id drop not null;

alter table public.rooms
  add column if not exists host_guest_name text;

-- Guest-host authorization token — lets a guest host's own client prove
-- "I created this room" to room-actions' host-only endpoints
-- (start_game/close_round/resolve_tie_continue), since there's no real
-- user_id to check `host_id = auth.uid()` against. Client-generated at
-- create_room time (see party.tsx's generateGuestHostToken), sent back on
-- every subsequent host action.
--
-- Deliberately a SEPARATE table, not a column on rooms:
--   - public.rooms has a public-read policy ("rooms_read_public", see
--     supabase/sql/party_rooms.sql: `using (true)`) and its UPDATEs are
--     broadcast over Realtime to every client subscribed to that room
--     (see lib/supabase.ts's subscribeToRoom onRoomUpdate). A token
--     stored as a rooms column would be handed to every participant (and
--     anyone else querying the table) the instant the room updates —
--     letting any player impersonate the host.
--   - This table is never added to the supabase_realtime publication and
--     never queried by any client code — only supabase/functions/
--     room-actions (running under the service role, which bypasses RLS
--     entirely) ever reads or writes it. RLS is enabled with NO policies
--     added, so anon/authenticated get zero access by default — the
--     table is unreadable from the client even by direct PostgREST query.
create table if not exists public.room_host_tokens (
  room_id uuid primary key references public.rooms(id) on delete cascade,
  token text not null,
  created_at timestamptz not null default now()
);
alter table public.room_host_tokens enable row level security;

-- Run this in the Supabase dashboard's SQL editor, then redeploy
-- supabase/functions/room-actions (it now allows guest duel-room
-- creation/host actions and reads/writes host_guest_name and
-- room_host_tokens).
