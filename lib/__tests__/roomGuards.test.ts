import { describe, it, expect, jest } from "@jest/globals";
import {
  isOwnRoom,
  shouldEnterFirstRound,
  initialRoundAdvanceState,
  stepRoundAdvance,
  isCurrentEpoch,
  canSubmitAnswer,
  startCountdown,
  shouldApplyRoomSnapshot,
  isQuestionSkip,
  type RoundAdvanceState,
} from "../roomGuards";

// A tiny fake clock for startCountdown — no real timers involved.
function fakeClock(startMs = 0) {
  let now = startMs;
  const intervals = new Map<number, { fn: () => void; ms: number; next: number }>();
  let nextId = 1;
  return {
    deps: {
      now: () => now,
      setInterval: (fn: () => void, ms: number) => {
        const id = nextId++;
        intervals.set(id, { fn, ms, next: now + ms });
        return id;
      },
      clearInterval: (id: unknown) => { intervals.delete(id as number); },
    },
    advance(ms: number) {
      const end = now + ms;
      for (;;) {
        const due = [...intervals.entries()].filter(([, t]) => t.next <= end).sort((a, b) => a[1].next - b[1].next)[0];
        if (!due) break;
        const [id, t] = due;
        now = t.next;
        t.next += t.ms;
        if (intervals.has(id)) t.fn();
      }
      now = end;
    },
    active: () => intervals.size,
  };
}

describe("1. answer + later timeout (no second answer)", () => {
  it("blocks the timeout fallback after this client's own submit for that question", () => {
    expect(canSubmitAnswer({ questionId: "q3", submittedQuestionId: null, timedOut: false, alreadyAnsweredOnServer: false })).toBe(true);
    // the user submitted q3; the round-3 timer then expires
    expect(canSubmitAnswer({ questionId: "q3", submittedQuestionId: "q3", timedOut: true, alreadyAnsweredOnServer: false })).toBe(false);
  });

  it("blocks the timeout when the server already has this user's answer", () => {
    expect(canSubmitAnswer({ questionId: "q4", submittedQuestionId: "q3", timedOut: true, alreadyAnsweredOnServer: true })).toBe(false);
  });

  it("still sends the no-answer fallback when nothing was answered", () => {
    expect(canSubmitAnswer({ questionId: "q4", submittedQuestionId: "q3", timedOut: true, alreadyAnsweredOnServer: false })).toBe(true);
  });

  it("countdown expires exactly once, even with a deadline already in the past", () => {
    const clock = fakeClock(10_000);
    const onExpire = jest.fn();
    startCountdown(5_000, () => {}, onExpire, clock.deps);
    clock.advance(5_000);
    expect(onExpire).toHaveBeenCalledTimes(1);
    expect(clock.active()).toBe(0);
  });

  it("countdown expires once at the deadline and never after stop()", () => {
    const clock = fakeClock(0);
    const onExpire = jest.fn();
    const stop = startCountdown(3_000, () => {}, onExpire, clock.deps);
    clock.advance(2_000);
    expect(onExpire).not.toHaveBeenCalled();
    clock.advance(5_000);
    expect(onExpire).toHaveBeenCalledTimes(1);

    const onExpire2 = jest.fn();
    const stop2 = startCountdown(3_000 + 7_000, () => {}, onExpire2, clock.deps);
    stop2(); // user submitted -> timer stopped
    clock.advance(10_000);
    expect(onExpire2).not.toHaveBeenCalled();
    stop();
  });
});

describe("2. new round + late old applyRoundEnd", () => {
  it("discards a round-end result whose epoch is no longer current", () => {
    let epoch = 7;
    const startedAt = epoch; // applyRoundEnd for round 3 starts, awaits fetch
    epoch += 1; // applyNewRound: round 4 started meanwhile
    expect(isCurrentEpoch(startedAt, epoch)).toBe(false);
    expect(isCurrentEpoch(epoch, epoch)).toBe(true);
  });
});

describe("A. round_advanced_at arriving before the scoreboard", () => {
  const step = (s: RoundAdvanceState, roundAdvancedAt: string | null, roundNumber: number, phase: string, isHost = false) =>
    stepRoundAdvance(s, { roundAdvancedAt, roundNumber, phase, isHost });

  it("keeps the advance pending and applies it once the scoreboard is reached", () => {
    let r = step(initialRoundAdvanceState(), "2026-10-04T06:46:00.000Z", 3, "answering");
    expect(r.apply).toBe(false);
    // close_round moved the room to round 4; host taps Continue while this
    // client's applyRoundEnd is still fetching (phase still "voting")
    r = step(r.state, "2026-10-04T06:47:50.000Z", 4, "voting");
    expect(r.apply).toBe(false);
    expect(r.state.pendingRound).toBe(4);
    // applyRoundEnd finishes -> scoreboard -> pending advance applies
    r = step(r.state, "2026-10-04T06:47:50.000Z", 4, "scoreboard");
    expect(r.apply).toBe(true);
    // never twice
    r = step(r.state, "2026-10-04T06:47:50.000Z", 4, "answering");
    expect(r.apply).toBe(false);
    r = step(r.state, "2026-10-04T06:47:50.000Z", 4, "scoreboard");
    expect(r.apply).toBe(false);
  });

  it("applies immediately when already on the scoreboard", () => {
    let r = step(initialRoundAdvanceState(), "2026-10-04T06:46:00.000Z", 4, "scoreboard");
    r = step(r.state, "2026-10-04T06:47:50.000Z", 4, "scoreboard");
    expect(r.apply).toBe(true);
  });

  it("treats the same instant in another serialization as no change", () => {
    let r = step(initialRoundAdvanceState(), "2026-10-04T06:47:50.123456+00:00", 4, "scoreboard");
    r = step(r.state, "2026-10-04T06:47:50.123Z", 4, "scoreboard");
    expect(r.apply).toBe(false);
  });

  it("never applies for the host, and drops a pending advance once the room moved on", () => {
    let r = step(initialRoundAdvanceState(), "2026-10-04T06:46:00.000Z", 3, "voting", true);
    r = step(r.state, "2026-10-04T06:47:50.000Z", 4, "scoreboard", true);
    expect(r.apply).toBe(false);

    let s = step(initialRoundAdvanceState(), "2026-10-04T06:46:00.000Z", 3, "voting").state;
    s = step(s, "2026-10-04T06:47:50.000Z", 4, "voting").state; // pending for round 4
    const late = step(s, "2026-10-04T06:47:50.000Z", 5, "scoreboard"); // never reached round 4's scoreboard
    expect(late.apply).toBe(false);
  });
});

describe("3. realtime snapshot older than the local room", () => {
  it("discards a snapshot when a realtime update arrived during the fetch", () => {
    expect(shouldApplyRoomSnapshot({ realtimeSeqAtStart: 5, realtimeSeqNow: 6, snapshotRound: 4, storeRound: 4 })).toBe(false);
  });
  it("never rolls back round 4 -> round 3", () => {
    expect(shouldApplyRoomSnapshot({ realtimeSeqAtStart: 5, realtimeSeqNow: 5, snapshotRound: 3, storeRound: 4 })).toBe(false);
  });
  it("applies a snapshot that is current or newer", () => {
    expect(shouldApplyRoomSnapshot({ realtimeSeqAtStart: 5, realtimeSeqNow: 5, snapshotRound: 4, storeRound: 4 })).toBe(true);
    expect(shouldApplyRoomSnapshot({ realtimeSeqAtStart: 5, realtimeSeqNow: 5, snapshotRound: 5, storeRound: 4 })).toBe(true);
  });
});

describe("4/5. hidden Party screen + a whosaidit / guessme room in the shared store", () => {
  it("a screen that entered party room P ignores whosaidit room W", () => {
    expect(isOwnRoom("W-room", "P-room")).toBe(false);
  });
  it("a screen that entered party room P ignores guessme room G", () => {
    expect(isOwnRoom("G-room", "P-room")).toBe(false);
  });
  it("a screen that never entered a room (or left) ignores every room", () => {
    expect(isOwnRoom("W-room", null)).toBe(false);
    expect(isOwnRoom(null, null)).toBe(false);
  });
  it("acts on its own room", () => {
    expect(isOwnRoom("P-room", "P-room")).toBe(true);
  });
});

describe("new room at the same round number is not a question skip", () => {
  it("entering a second room (round 1, other question) never restarts answering", () => {
    // prev = room A round 1 (stale), next = room B round 1, client in its lobby
    expect(isQuestionSkip({ questionId: "qA", roundNumber: 1 }, { questionId: "qB", roundNumber: 1 }, "lobby", "lobby")).toBe(false);
    // no previous snapshot (enterRoom resets it) -> never a skip
    expect(isQuestionSkip(null, { questionId: "qB", roundNumber: 1 }, "lobby", "lobby")).toBe(false);
  });
  it("a real skip while answering a running round restarts answering", () => {
    expect(isQuestionSkip({ questionId: "q1", roundNumber: 3 }, { questionId: "q2", roundNumber: 3 }, "answering", "playing")).toBe(true);
  });
  it("a round change is never a skip", () => {
    expect(isQuestionSkip({ questionId: "q1", roundNumber: 3 }, { questionId: "q2", roundNumber: 4 }, "answering", "playing")).toBe(false);
  });
});

describe("6. lobby -> playing for whosaidit / guessme / impostor", () => {
  it.each(["whosaidit", "guessme", "impostor"])("%s: start_game flips phase only (round stays 1) -> first round", () => {
    expect(shouldEnterFirstRound("playing", "lobby", true)).toBe(true);
  });
  it("not for a foreign room, not before the start, not twice", () => {
    expect(shouldEnterFirstRound("playing", "lobby", false)).toBe(false);
    expect(shouldEnterFirstRound("lobby", "lobby", true)).toBe(false);
    expect(shouldEnterFirstRound("playing", "answering", true)).toBe(false);
  });
});
