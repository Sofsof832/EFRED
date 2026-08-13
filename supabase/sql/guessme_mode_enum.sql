-- "Errate meine Antwort" ("Guess My Answer") — step 1 of 2. Run this file
-- ALONE first, then supabase/sql/guessme_mode.sql — Postgres can't use a
-- new enum label in the same transaction that adds it (same two-step split
-- as whosaidit_mode_enum.sql/impostor_mode_enum.sql).
alter type game_mode add value if not exists 'guessme';
