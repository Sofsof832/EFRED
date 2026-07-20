-- Sudden Death for Party ties.
--
-- Previously close_round always advanced round_number/question_id and
-- awarded XP in the same call that decided the round, even on a tie (50 XP
-- flat each, split from the would-be 100). That's incompatible with Sudden
-- Death's "same question stays" requirement — by the time a client could
-- react to is_tie=true, the room had already moved on to a different
-- question. This migration adds two intermediate phases so a tie can be
-- *held* instead of immediately resolved:
--
--   'tie_pending'   — close_round detected a tie: no XP awarded, no
--                      is_winner set, round_number/question_id UNCHANGED.
--                      The host now has two options, both new room-actions
--                      (see supabase/functions/room-actions/index.ts):
--                        - resolve_tie_continue: does what close_round used
--                          to do on a tie (award 50 XP each, mark
--                          is_winner, advance round/end game).
--                        - sudden_death (stage='start'): keeps the same
--                          question, starts a 15s blitz — first eligible
--                          (tied) player to submit an answer and call
--                          sudden_death (stage='submit') wins outright.
--   'sudden_death'  — the 15s blitz window. sudden_death_deadline is a
--                      real timestamp column (not a bare realtime
--                      broadcast) so a late-joining or briefly-disconnected
--                      client computes the same countdown from a
--                      `postgres_changes` UPDATE on `rooms`, instead of
--                      depending on catching an ephemeral broadcast.
--                      resolve_tie_continue also accepts this phase (not
--                      just 'tie_pending') as a host-triggered escape
--                      hatch, so a blitz nobody answers in time doesn't
--                      strand the room forever — there's no server-side
--                      timer to auto-resolve it otherwise.
--
-- A tie is never a combo win — win_streak is reset to 0 for every round
-- participant at tie-DETECTION time (inside close_round, immediately),
-- not deferred with the rest of the tie's resolution. That's safe because
-- resetting to 0 is monotonic: if sudden death later produces a winner,
-- that player's streak simply starts fresh at 1 (the tie already broke
-- whatever streak they had coming in) — see room-actions/index.ts.
--
-- Deployment: run this in the Supabase SQL editor, then redeploy
-- supabase/functions/room-actions (already updated to match). Neither has
-- been run/deployed by this change — see the task's final report.

alter table public.rooms drop constraint if exists rooms_phase_check;
alter table public.rooms add constraint rooms_phase_check
  check (phase in ('lobby', 'playing', 'scoring', 'tie_pending', 'sudden_death', 'ended'));

alter table public.rooms add column if not exists sudden_death_deadline timestamptz;
alter table public.rooms add column if not exists sudden_death_eligible_user_ids uuid[];
