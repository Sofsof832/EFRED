// Party performance guards: nothing piles up over many rounds.
//  - coalesce (lib/coalesce.ts): bursts of realtime events -> bounded
//    refetches, never parallel, awaiting callers see fresh data
//  - startCountdown (lib/roomGuards.ts): one interval per round, none left
//  - trackRoomChannel (lib/roomResync.ts): room join/leave cycles leave no
//    timers and never add AppState listeners
//  - partyPerf (lib/partyPerf.ts): segments, no ids in the output, off = no-op
import { describe, it, expect, jest, beforeEach, afterEach } from "@jest/globals";

jest.mock("../sentry", () => ({ Sentry: { addBreadcrumb: jest.fn(), captureMessage: jest.fn() } }));

const appStateListeners: ((s: string) => void)[] = [];
jest.mock("react-native", () => ({
  AppState: {
    currentState: "active",
    addEventListener: (_: string, fn: (s: string) => void) => {
      appStateListeners.push(fn);
      return { remove: () => undefined };
    },
  },
}));

// Imported after the mocks above on purpose: the react-native mock reads
// appStateListeners, which must exist before lib/roomResync.ts loads.
/* eslint-disable import/first */
import { coalesce } from "../coalesce";
import { startCountdown } from "../roomGuards";
import { trackRoomChannel } from "../roomResync";
import { createPartyPerf, PERF_GRACE_MS, type PerfSnapshot } from "../partyPerf";
/* eslint-enable import/first */

const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };

function deferredFetcher() {
  let active = 0;
  let maxActive = 0;
  let started = 0;
  const pending: (() => void)[] = [];
  const run = () => {
    started += 1;
    active += 1;
    maxActive = Math.max(maxActive, active);
    return new Promise<void>((resolve) => pending.push(() => { active -= 1; resolve(); }));
  };
  return {
    run,
    resolveNext: async () => { pending.shift()?.(); await flush(); },
    get started() { return started; },
    get maxActive() { return maxActive; },
    get pending() { return pending.length; },
  };
}

describe("coalesce — refetch bursts stay bounded over many rounds", () => {
  it("a burst of N events while one fetch is in flight sends at most 2 fetches", async () => {
    const f = deferredFetcher();
    const refetch = coalesce(f.run);
    for (let i = 0; i < 12; i++) void refetch();
    await flush();
    expect(f.started).toBe(1);
    await f.resolveNext();
    expect(f.started).toBe(2); // exactly one trailing run
    await f.resolveNext();
    expect(f.started).toBe(2);
    expect(f.maxActive).toBe(1); // never two in parallel -> no out-of-order overwrite
    expect(refetch.stats()).toEqual({ calls: 12, runs: 2 });
  });

  it("6 rounds x (8 votes + 4 close_round writes): runs per round stay constant, never parallel", async () => {
    const f = deferredFetcher();
    const refetch = coalesce(f.run);
    const runsPerRound: number[] = [];
    for (let round = 1; round <= 6; round++) {
      refetch.resetStats();
      // votes land while earlier fetches are still in flight
      for (let v = 0; v < 8; v++) { void refetch(); if (v % 3 === 2) await f.resolveNext(); }
      for (let w = 0; w < 4; w++) void refetch();
      while (f.pending) await f.resolveNext();
      runsPerRound.push(refetch.stats().runs);
      expect(refetch.stats().calls).toBe(12);
    }
    expect(new Set(runsPerRound).size).toBe(1);
    expect(runsPerRound[0]).toBeLessThanOrEqual(6); // was 12 (one per event) before
    expect(f.maxActive).toBe(1);
  });

  it("an awaiting caller resumes only after a run that started after its call (sees its own write)", async () => {
    let serverAnswers = 0;
    let seen = -1;
    const gates: (() => void)[] = [];
    const refetch = coalesce(async () => {
      const snapshot = serverAnswers; // read at run start
      await new Promise<void>((r) => gates.push(r));
      seen = snapshot;
    });
    void refetch(); // in flight, reads 0
    await flush();
    serverAnswers = 1; // own answer inserted
    const awaited = refetch(); // submitAnswer's await refetchAnswers()
    gates.shift()!(); await flush(); // first run finishes with stale 0
    let done = false;
    void awaited.then(() => { done = true; });
    await flush();
    expect(done).toBe(false); // not released by the stale run
    gates.shift()!(); await flush();
    expect(done).toBe(true);
    expect(seen).toBe(1);
  });

  it("a failing run doesn't wedge the runner", async () => {
    let n = 0;
    const refetch = coalesce(async () => { n += 1; if (n === 1) throw new Error("offline"); });
    await refetch();
    await refetch();
    expect(n).toBe(2);
  });
});

describe("startCountdown — no interval accumulation across rounds", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  const realDeps = () => ({
    now: () => Date.now(),
    setInterval: (fn: () => void, ms: number) => setInterval(fn, ms),
    clearInterval: (h: unknown) => clearInterval(h as ReturnType<typeof setInterval>),
  });

  it("10 rounds started/stopped like startTimer does: exactly 1 live timer while running, 0 after", () => {
    let stop: (() => void) | null = null;
    let expiries = 0;
    for (let round = 1; round <= 10; round++) {
      stop?.(); // startTimer stops the previous countdown first
      stop = startCountdown(Date.now() + 45_000, () => undefined, () => { expiries += 1; }, realDeps());
      expect(jest.getTimerCount()).toBe(1);
      jest.advanceTimersByTime(20_000); // answered before time-out
    }
    stop?.();
    expect(jest.getTimerCount()).toBe(0);
    expect(expiries).toBe(0);
  });

  it("rounds that run out clear their own interval and expire exactly once each", () => {
    let expiries = 0;
    for (let round = 1; round <= 6; round++) {
      startCountdown(Date.now() + 45_000, () => undefined, () => { expiries += 1; }, realDeps());
      jest.advanceTimersByTime(46_000);
      expect(jest.getTimerCount()).toBe(0);
    }
    expect(expiries).toBe(6);
  });
});

describe("trackRoomChannel — room join/leave cycles leave nothing behind", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it("8 rooms with drops/closes, each left: no timers, AppState listener count unchanged, no resync after leave", async () => {
    const listenersBefore = appStateListeners.length;
    for (let i = 0; i < 8; i++) {
      const resync = jest.fn();
      const tracker = trackRoomChannel({ resync, isSocketConnected: () => true, rebuild: async () => true });
      tracker.onStatus("SUBSCRIBED");
      tracker.onStatus("TIMED_OUT"); // arms the stuck timer
      tracker.onStatus("CLOSED"); // schedules a rebuild
      expect(jest.getTimerCount()).toBeGreaterThan(0);
      tracker.markLeaving();
      expect(jest.getTimerCount()).toBe(0);
      const callsAtLeave = resync.mock.calls.length;
      appStateListeners.forEach((fn) => { fn("background"); fn("active"); });
      jest.advanceTimersByTime(120_000);
      await flush();
      expect(resync.mock.calls.length).toBe(callsAtLeave);
    }
    expect(appStateListeners.length).toBe(listenersBefore);
  });
});

describe("partyPerf — round-transition timing", () => {
  const setup = (enabled = true) => {
    let now = 0;
    const lines: string[] = [];
    const snaps: PerfSnapshot[] = [];
    const timers: { fn: () => void; at: number }[] = [];
    const perf = createPartyPerf({
      enabled,
      now: () => now,
      log: (line, snap) => { lines.push(line); snaps.push(snap); },
      counters: () => ({ answers_runs: 2, channels: 1 }),
      setTimeout: (fn, ms) => { const t = { fn, at: now + ms }; timers.push(t); return t; },
      clearTimeout: (h) => { const i = timers.indexOf(h as never); if (i >= 0) timers.splice(i, 1); },
    });
    const advance = (ms: number) => {
      now += ms;
      timers.filter((t) => t.at <= now).forEach((t) => { timers.splice(timers.indexOf(t), 1); t.fn(); });
    };
    return { perf, lines, snaps, advance, timers };
  };

  it("host close_round: all four segments", () => {
    const { perf, snaps, advance } = setup();
    perf.mark("close_round", "action", 4);
    advance(300); perf.mark("close_round", "request_done", 4);
    advance(120); perf.mark("close_round", "update_received", 4);
    advance(250); perf.mark("close_round", "state_applied", 5);
    advance(16); perf.mark("close_round", "visible", 5);
    expect(snaps).toEqual([{
      flow: "close_round", round: 4, host_to_request_ms: 300, request_to_update_ms: 120,
      update_to_state_ms: 250, state_to_visible_ms: 16, total_ms: 686,
    }]);
  });

  it("host next_round: question visible before its own request returns — late stages still counted, no negatives", () => {
    const { perf, snaps, advance } = setup();
    perf.mark("next_round", "action", 5);
    perf.mark("next_round", "state_applied", 5);
    advance(16); perf.mark("next_round", "visible", 5);
    advance(400); perf.mark("next_round", "request_done", 5);
    advance(90); perf.mark("next_round", "update_received", 5);
    expect(snaps).toHaveLength(1);
    expect(snaps[0]).toMatchObject({ host_to_request_ms: 416, request_to_update_ms: 90, update_to_state_ms: null, state_to_visible_ms: 16, total_ms: 16 });
  });

  it("non-host: only update -> state -> visible, written after the grace period", () => {
    const { perf, snaps, advance } = setup();
    perf.mark("next_round", "update_received", 3);
    advance(40); perf.mark("next_round", "state_applied", 3);
    advance(20); perf.mark("next_round", "visible", 3);
    expect(snaps).toHaveLength(0);
    advance(PERF_GRACE_MS);
    expect(snaps).toEqual([{ flow: "next_round", round: 3, host_to_request_ms: null, request_to_update_ms: null, update_to_state_ms: 40, state_to_visible_ms: 20, total_ms: 60 }]);
  });

  it("a transition that never became visible is dropped when the next one starts", () => {
    const { perf, snaps } = setup();
    perf.mark("close_round", "action", 1);
    perf.mark("close_round", "action", 2);
    perf.mark("close_round", "visible", 2);
    perf.mark("close_round", "action", 3);
    expect(snaps.map((s) => s.round)).toEqual([2]);
  });

  it("output carries only round, milliseconds and counters", () => {
    const { perf, lines } = setup();
    perf.mark("close_round", "update_received", 7);
    perf.mark("close_round", "state_applied", 7);
    perf.mark("close_round", "visible", 7);
    perf.mark("close_round", "update_received", 8);
    expect(lines[0]).toMatch(/^\[party\.perf\] close_round round=7 host→req=- req→update=- update→state=0ms state→visible=0ms total=0ms answers_runs=2 channels=1$/);
  });

  it("disabled: no logs, no timers", () => {
    const { perf, lines, timers } = setup(false);
    perf.mark("next_round", "action", 1);
    perf.mark("next_round", "visible", 1);
    expect(lines).toHaveLength(0);
    expect(timers).toHaveLength(0);
  });
});
