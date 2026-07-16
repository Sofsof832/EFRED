-- close_round re-entry race: replaces the round_number-guarded "atomic
-- claim" from guest_answers_fix.sql-era close_round (see room-actions/
-- index.ts comments) with an explicit intermediate phase.
--
-- That earlier fix guarded only the final round-advance UPDATE, so a
-- losing concurrent call still ran the full vote-count/winner-computation
-- query before discovering it lost. This version adds a dedicated
-- 'scoring' phase and claims it as literally the first DB write
-- close_round makes (after verifying the caller is the host) — a losing
-- call now bails out immediately, before touching answers/users/
-- room_participants at all, instead of racing to (harmlessly) recompute
-- the same result.
--
-- rooms.phase's check constraint only allowed 'lobby' | 'playing' |
-- 'ended' — add 'scoring' as the in-between state a room sits in for the
-- brief window between a close_round call being claimed and it finishing
-- (marking winners, awarding XP, advancing to the next question or
-- ending the game).

alter table public.rooms drop constraint if exists rooms_phase_check;
alter table public.rooms add constraint rooms_phase_check
  check (phase in ('lobby', 'playing', 'scoring', 'ended'));
