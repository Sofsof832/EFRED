-- Host-only "⏭️ Frage überspringen" — swaps the current round's question
-- for a different random one from the same category/pool without
-- advancing round_number (see room-actions/index.ts's new "skip_question"
-- action). question_skipped_round tracks which round_number the skip was
-- already used on, capping it at 1/round: the action refuses a second
-- skip while question_skipped_round still equals the room's current
-- round_number, and a plain integer compare naturally "resets" the moment
-- the room moves to the next round (round_number changes) without this
-- needing to be cleared anywhere itself.
--
-- Run this in the Supabase dashboard's SQL editor, then redeploy
-- supabase/functions/room-actions. Idempotent.

alter table public.rooms
  add column if not exists question_skipped_round integer;
