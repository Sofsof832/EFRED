// lib/roomGuards.ts
// Pure decision logic behind the Party/room-mode release-blocker fixes
// (device test 2026-10-04). Kept free of React/RN imports so every rule is
// unit-tested in lib/__tests__/roomGuards.test.ts; the screens only wire
// these into their effects/refs.

// ── Own-room guard ───────────────────────────────────────────────
// Every game-mode tab stays mounted and they all share useRoomStore.room.
// A screen only ever acts on the room IT entered (ownRoomId, set in its
// enterRoom, cleared on leave) — never on a room another mode's screen put
// into the shared store. Without this, a hidden Party screen started timers
// and wrote "(no answer)" rows into whosaidit/guessme rooms.
export function isOwnRoom(storeRoomId: string | null | undefined, ownRoomId: string | null): boolean {
  return !!storeRoomId && !!ownRoomId && storeRoomId === ownRoomId;
}

// ── Lobby -> playing (first round) ───────────────────────────────
// start_game only flips phase lobby -> playing; round_number stays 1, so a
// "phase === playing && roundChanged" transition never fires for round 1.
export function shouldEnterFirstRound(roomPhase: string | null | undefined, localPhase: string, own: boolean): boolean {
  return own && roomPhase === "playing" && localPhase === "lobby";
}

// ── Host skipped the question (party) ────────────────────────────
// skip_question swaps question_id without touching round_number. Only that
// — while this client is actually answering a running round — restarts the
// answering timer. A new room entered at the same round number (round 1)
// with a different question is NOT a skip: that misread put players into a
// 45s "answering" timer in the lobby and auto-sent "(no answer)" exactly
// 45s after joining (device test 2026-10-04).
export interface QuestionSnapshot { questionId: string | null; roundNumber: number }

export function isQuestionSkip(
  prev: QuestionSnapshot | null,
  next: QuestionSnapshot,
  localPhase: string,
  roomPhase: string | null | undefined,
): boolean {
  if (!prev) return false;
  if (next.questionId === prev.questionId || next.roundNumber !== prev.roundNumber) return false;
  return localPhase === "answering" && roomPhase === "playing";
}

// ── Round advance (party: room.round_advanced_at) ────────────────
// The host's "Continue" writes round_advanced_at. A non-host may receive it
// before its own applyRoundEnd has reached the scoreboard (the answers
// fetch is still in flight) — the advance must then be kept pending and
// applied once the scoreboard is reached, never dropped, never applied
// twice. Values are compared as instants, not strings, so the same
// timestamp in a different serialization (realtime payload vs REST
// snapshot) never counts as a new advance.
export interface RoundAdvanceState {
  // undefined = nothing observed yet (first value is a baseline, not an advance)
  lastSeenMs: number | null | undefined;
  // round_number the pending advance belongs to; null = nothing pending
  pendingRound: number | null;
}

export const initialRoundAdvanceState = (): RoundAdvanceState => ({ lastSeenMs: undefined, pendingRound: null });

const toMs = (value: string | null | undefined): number | null => {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : ms;
};

// Returns the next state and whether applyNewRound should run now.
export function stepRoundAdvance(
  state: RoundAdvanceState,
  input: { roundAdvancedAt: string | null | undefined; roundNumber: number; phase: string; isHost: boolean },
): { state: RoundAdvanceState; apply: boolean } {
  const valueMs = toMs(input.roundAdvancedAt);
  let { lastSeenMs, pendingRound } = state;

  if (lastSeenMs === undefined) {
    return { state: { lastSeenMs: valueMs, pendingRound: null }, apply: false };
  }
  if (valueMs !== lastSeenMs) {
    lastSeenMs = valueMs;
    // The host applies its own advance directly (handleNewRound).
    pendingRound = input.isHost || valueMs === null ? null : input.roundNumber;
  }
  // A pending advance only belongs to the round it was observed in — if
  // the room has since moved on, it's stale and dropped.
  if (pendingRound !== null && pendingRound !== input.roundNumber) pendingRound = null;

  if (pendingRound !== null && input.phase === "scoreboard" && !input.isHost) {
    return { state: { lastSeenMs, pendingRound: null }, apply: true };
  }
  return { state: { lastSeenMs, pendingRound }, apply: false };
}

// ── Round epoch (stale applyRoundEnd) ────────────────────────────
// applyRoundEnd awaits a fetch; if a new round started meanwhile, its late
// result must be discarded instead of flipping the screen back to the old
// scoreboard. The epoch is bumped by every new round / room change.
export function isCurrentEpoch(epochAtStart: number, epochNow: number): boolean {
  return epochAtStart === epochNow;
}

// ── One submit per question ──────────────────────────────────────
// A timeout may only send the "(no answer)" fallback when this client has
// truly not answered that question — never after its own submit, never
// twice, never when the server already has its answer.
export interface SubmitGuardInput {
  questionId: string | null | undefined;
  submittedQuestionId: string | null; // last question this client submitted for
  timedOut: boolean;
  alreadyAnsweredOnServer: boolean; // own answer for questionId present in the fetched answers
}

export function canSubmitAnswer(input: SubmitGuardInput): boolean {
  if (!input.questionId) return false;
  if (input.submittedQuestionId === input.questionId) return false;
  if (input.alreadyAnsweredOnServer) return false;
  return true;
}

// ── Countdown timer ──────────────────────────────────────────────
// The handle is assigned before the first tick can run, and expiry fires
// exactly once — even when the deadline has already passed at start (that
// used to fire handleTimeUp synchronously AND again on the first interval).
export interface CountdownDeps {
  now: () => number;
  setInterval: (fn: () => void, ms: number) => unknown;
  clearInterval: (handle: unknown) => void;
}

export function startCountdown(
  deadline: number,
  onTick: (remainingSeconds: number) => void,
  onExpire: () => void,
  deps: CountdownDeps,
): () => void {
  let done = false;
  let handle: unknown = null;
  const stop = () => {
    done = true;
    if (handle !== null) deps.clearInterval(handle);
    handle = null;
  };
  const tick = () => {
    if (done) return;
    const remaining = Math.max(0, Math.ceil((deadline - deps.now()) / 1000));
    onTick(remaining);
    if (remaining <= 0) {
      stop();
      onExpire();
    }
  };
  handle = deps.setInterval(tick, 1000);
  tick();
  return stop;
}

// ── Resync snapshot freshness ────────────────────────────────────
// A REST snapshot fetched during a resync must never roll the room back:
// discard it when a realtime room update arrived after the fetch started,
// or when it's behind the store's round.
export function shouldApplyRoomSnapshot(input: {
  realtimeSeqAtStart: number;
  realtimeSeqNow: number;
  snapshotRound: number | null | undefined;
  storeRound: number | null | undefined;
}): boolean {
  if (input.realtimeSeqNow !== input.realtimeSeqAtStart) return false;
  if (typeof input.snapshotRound === "number" && typeof input.storeRound === "number" && input.snapshotRound < input.storeRound) {
    return false;
  }
  return true;
}
