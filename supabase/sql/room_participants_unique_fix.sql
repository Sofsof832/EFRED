-- Fixes a duplicate-participant bug in join_room (room-actions/index.ts):
-- its room_participants.upsert({room_id, user_id, guest_name}) had no
-- onConflict target, so Postgres defaulted to conflicting on the table's
-- own primary key (id) — which a fresh insert never collides with — so
-- every call behaved as a plain INSERT instead of an upsert. Re-joining a
-- room you're already in (app restart mid-session, the party.tsx <->
-- couple.tsx mode-mismatch redirect flow, retrying after a network
-- hiccup) silently created a second room_participants row for the same
-- (room_id, user_id) instead of updating the existing one.
--
-- This inflates participants.length past the real player count — most
-- consequentially in couple mode, where the room caps at exactly
-- max_players=2 (see room-actions/index.ts's join_room capacity check:
-- `count >= room.max_players`) and couple.tsx's own auto-start effect
-- gates on `participants.length >= 2` landing on exactly the right value.
-- A single duplicate could make a legitimate second partner's join get
-- rejected as "Room is full", or (depending on ordering) never actually
-- reach the auto-start condition cleanly.
--
-- Run this in the Supabase dashboard's SQL editor — see
-- supabase/sql/users_public_read_policy.sql for why (no migration runner
-- wired up).

-- ============================================================
-- Dedupe existing duplicates before adding the constraint (a unique
-- constraint/index can't be created over rows that already violate it).
-- Guests (user_id is null) are left untouched — Postgres never treats two
-- NULLs as equal for uniqueness purposes, so they were never part of this
-- bug in the first place (there's no persistent guest identity to
-- de-duplicate against across separate joins anyway), and the dedupe
-- below only ever matches non-null user_id rows.
--
-- Keeps the most recently joined row per (room_id, user_id) — same
-- "most recent wins" idiom as the equivalent dedupe in
-- supabase/sql/reactions.sql — and drops the rest. A no-op on a fresh
-- install with no duplicates yet.
-- ============================================================
delete from public.room_participants
where user_id is not null
  and id not in (
    select distinct on (room_id, user_id) id
    from public.room_participants
    where user_id is not null
    order by room_id, user_id, joined_at desc, id desc
  );

-- ============================================================
-- (room_id, user_id) is now safe to enforce as unique — this is the
-- onConflict target join_room's upsert now targets, so a re-join updates
-- the existing row (refreshing guest_name, keeping score/is_ready intact)
-- instead of inserting a duplicate. Guests (user_id null) are exempt from
-- this uniqueness by Postgres's own NULL semantics, same reasoning as the
-- dedupe above — each guest join still inserts its own row, unchanged
-- from before.
-- ============================================================
create unique index if not exists room_participants_room_user_uniq
  on public.room_participants (room_id, user_id);
