-- Couple mode ("Zu zweit") — step 1 of 2.
--
-- Adds 'couple' to the game_mode enum so rooms.mode = 'couple' is valid.
-- Postgres allows ALTER TYPE ... ADD VALUE outside a transaction block,
-- but a new enum value can't be *used* in the same transaction that adds
-- it. Supabase's SQL editor runs a pasted script as one implicit
-- transaction, so this has to be its own file, run and committed on its
-- own, BEFORE couple_mode.sql (which doesn't reference the enum value
-- directly, but room-actions will start inserting rooms with mode='couple'
-- right after you redeploy it, so run this first regardless).
--
-- Run this file alone in the Supabase SQL editor, then run couple_mode.sql.

alter type game_mode add value if not exists 'couple';
