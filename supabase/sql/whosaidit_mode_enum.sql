-- "Wer hat das gesagt?" — step 1 of 2.
--
-- Adds 'whosaidit' to the game_mode enum so rooms.mode = 'whosaidit' is
-- valid. Postgres allows ALTER TYPE ... ADD VALUE outside a transaction
-- block, but a new enum value can't be *evaluated* (compared/cast) in the
-- same transaction that adds it — Supabase's SQL editor runs a pasted
-- script as one implicit transaction, so this has to be its own file, run
-- and committed on its own, BEFORE whosaidit_mode.sql. Exact same reason
-- and precedent as supabase/sql/couple_mode_enum.sql.
--
-- Run this file ALONE in the Supabase SQL editor, then run
-- whosaidit_mode.sql.

alter type game_mode add value if not exists 'whosaidit';
