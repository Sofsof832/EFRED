-- Remove Sudden Death entirely.
--
-- Reverts a tie back to being resolved immediately inside close_round
-- (award a flat, non-combo 50 XP to every tied winner, advance the round)
-- instead of holding the room open at 'tie_pending' for the host to pick
-- "Continue" (resolve_tie_continue) or "Sudden Death" (sudden_death). Both
-- of those room-actions are removed in the same pass — see
-- supabase/functions/room-actions/index.ts.
--
-- rooms.phase is a plain CHECK constraint, most recently set by
-- supabase/sql/room_force_end.sql to:
--   lobby, playing, scoring, tie_pending, sudden_death, guessing,
--   accusing, predicting, judging, ended, closed
-- This drops 'tie_pending' and 'sudden_death' from that list, keeping
-- every other value unchanged.
--
-- The two Sudden Death columns actually on `rooms` (added by
-- supabase/sql/sudden_death.sql) are sudden_death_deadline (the 15s blitz
-- deadline) and sudden_death_eligible_user_ids (the tied players' ids) —
-- both dropped below.
--
-- Run this in the Supabase dashboard's SQL editor, then redeploy
-- supabase/functions/room-actions (already updated to match). Idempotent.

alter table public.rooms drop constraint if exists rooms_phase_check;
alter table public.rooms add constraint rooms_phase_check
  check (phase in (
    'lobby', 'playing', 'scoring',
    'guessing', 'accusing', 'predicting', 'judging', 'ended', 'closed'
  ));

alter table public.rooms drop column if exists sudden_death_deadline;
alter table public.rooms drop column if exists sudden_death_eligible_user_ids;
