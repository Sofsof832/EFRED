-- "Der Hochstapler" ("The Impostor") — step 1 of 2.
--
-- Adds 'impostor' to the game_mode enum so rooms.mode = 'impostor' is
-- valid. Postgres allows ALTER TYPE ... ADD VALUE outside a transaction
-- block, but a new enum value can't be *evaluated* (compared/cast) in the
-- same transaction that adds it — Supabase's SQL editor runs a pasted
-- script as one implicit transaction, so this has to be its own file, run
-- and committed on its own, BEFORE impostor_mode.sql. Exact same reason
-- and precedent as supabase/sql/couple_mode_enum.sql and
-- supabase/sql/whosaidit_mode_enum.sql.
--
-- Run this file ALONE in the Supabase SQL editor, then run
-- impostor_mode.sql, then impostor_pairs.sql.

alter type game_mode add value if not exists 'impostor';
