-- round_advanced_at: fixes "only the host advances past the scoreboard in
-- 2er/2-8er party rooms — the other player stays stuck on the round that
-- just ended."
--
-- The scoreboard-to-next-round transition previously relied ONLY on an
-- ephemeral Realtime broadcast ("advance_round", see the old
-- app/(tabs)/play/party.tsx broadcastAdvanceRound/onAdvanceRound) with no
-- DB row behind it. `ack: true` on that broadcast only confirmed the
-- Realtime *server* received the message — never that every subscribed
-- client's socket was actually listening at that exact instant (a brief
-- reconnect, backgrounding, etc.). A dropped broadcast left the non-host
-- stuck on the just-ended round's scoreboard permanently: the "Continue"
-- button only ever renders for the host (party.tsx's scoreboard actions —
-- everyone else just sees "Warte auf den Host"), so there was no
-- self-healing path once the signal was lost.
--
-- Fix: the host's "Continue" tap now also writes this timestamp
-- server-side (room-actions/index.ts's new "advance_round" case), so
-- every client picks it up via the exact same `rooms` UPDATE Realtime
-- subscription that round-end (round_number/phase) already relies on —
-- and that mechanism is proven reliable in this project's own data, even
-- for guest-hosted duel rooms with no real host_id.
--
-- Run this in the Supabase dashboard's SQL editor, then redeploy
-- supabase/functions/room-actions. Idempotent.

alter table public.rooms
  add column if not exists round_advanced_at timestamptz;
