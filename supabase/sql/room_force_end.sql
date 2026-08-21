-- room_force_end.sql
--
-- Bug: when a host ends a room (party.tsx's header "✕", handleLeave),
-- nothing happens server-side at all — leaveRoom() (store/index.ts) only
-- unsubscribes the caller's own Realtime channel and clears their own
-- local state. rooms.phase never changes, so no Realtime event fires, and
-- the other participant's client — still correctly subscribed — never
-- hears anything. They're left in the room indefinitely with no
-- indication the host is gone, and since every round-advancing action
-- (close_round, resolve_tie_continue, sudden_death's fallback, skip_
-- question) is host-only, the room was already silently unusable for them
-- from that point on even before this fix.
--
-- rooms.phase='ended' already exists and is already handled correctly by
-- the client (party.tsx's `justEnded` effect) — but only for a genuinely
-- COMPLETED round, where applyRoundEnd fetches real answers/votes and
-- shows a winner/tie reveal. Reusing 'ended' for a host force-ending the
-- room mid-round (possibly zero answers, zero votes) would either crash
-- or show a nonsensical empty "reveal". This needs its own terminal phase
-- so the client can react to it distinctly, with a plain message instead
-- of a reveal — see the new 'closed' case in party.tsx's phase-effect and
-- the "end_room" case added to room-actions/index.ts in the same pass.
--
-- rooms.phase is a plain CHECK constraint (not an enum), extended in
-- place by every new mode so far (close_round_reentry_fix.sql,
-- sudden_death.sql, whosaidit_mode.sql, impostor_mode.sql,
-- guessme_mode.sql) — same pattern here, adding 'closed' to the
-- cumulative list guessme_mode.sql's version already carries (confirmed
-- current: lobby/playing/scoring/tie_pending/sudden_death/guessing/
-- accusing/predicting/judging/ended).
--
-- Run this in the Supabase dashboard's SQL editor. Idempotent.

alter table public.rooms drop constraint if exists rooms_phase_check;
alter table public.rooms add constraint rooms_phase_check
  check (phase in (
    'lobby', 'playing', 'scoring', 'tie_pending', 'sudden_death',
    'guessing', 'accusing', 'predicting', 'judging', 'ended', 'closed'
  ));
