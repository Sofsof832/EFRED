// lib/partyPerf.ts
// Opt-in timing of Party round transitions, for comparing early rounds
// with round 4+ on a real device. OFF unless the bundle was built with
// EXPO_PUBLIC_PARTY_PERF=1 (works in release/preview builds too, where
// __DEV__ is false). Nothing is sent anywhere: one console line per
// transition, round number, milliseconds and counters only — no room, user,
// question or answer ids, no names, no text. Not an analytics event.
//
// Two flows, each measured on the device where it is observable:
//   close_round  host ends voting   -> scoreboard visible
//   next_round   host taps "next"   -> new question visible
// Stages (each a timestamp; a segment is "-" when one of its stages wasn't
// seen on this device — e.g. a non-host has no "action"/"request_done"):
//   action          host tapped / auto-close fired
//   request_done    room-actions request resolved (host only)
//   update_received realtime rooms UPDATE for this transition arrived
//                   (for the host that's the echo of its own write)
//   state_applied   client state for the transition set
//   visible         first frame after that render committed
// Device clocks differ, so segments are only ever computed within one
// device — never the host's timestamp against another player's.
export type PerfFlow = "close_round" | "next_round";
export type PerfStage = "action" | "request_done" | "update_received" | "state_applied" | "visible";

export const PARTY_PERF_ENABLED = process.env.EXPO_PUBLIC_PARTY_PERF === "1";

export interface PerfSnapshot {
  flow: PerfFlow;
  round: number | null;
  host_to_request_ms: number | null;
  request_to_update_ms: number | null;
  update_to_state_ms: number | null;
  state_to_visible_ms: number | null;
  total_ms: number | null;
}

const ORDER: PerfStage[] = ["action", "request_done", "update_received", "state_applied", "visible"];
// Absolute timestamps, so the order stages arrive in doesn't matter; a
// segment whose end came before its start (the host sees its new round
// before its own request returns) is reported as null, never negative.
const span = (a?: number, b?: number) => (a !== undefined && b !== undefined && b >= a ? Math.round(b - a) : null);

// After "visible", late stages (the host's request_done / realtime echo)
// may still arrive — the line is written once all are in, or after this.
export const PERF_GRACE_MS = 4000;

type FlowState = { round: number | null; t: Partial<Record<PerfStage, number>>; timer: unknown };

export function createPartyPerf(opts: {
  enabled: boolean;
  now: () => number;
  log: (line: string, snapshot: PerfSnapshot, counters: Record<string, number>) => void;
  counters?: () => Record<string, number>;
  setTimeout?: (fn: () => void, ms: number) => unknown;
  clearTimeout?: (h: unknown) => void;
}) {
  const setT = opts.setTimeout ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clearT = opts.clearTimeout ?? ((h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>));
  const flows: Record<PerfFlow, FlowState> = {
    close_round: { round: null, t: {}, timer: null },
    next_round: { round: null, t: {}, timer: null },
  };

  const flush = (flow: PerfFlow): void => {
    const f = flows[flow];
    if (f.timer !== null) clearT(f.timer);
    f.timer = null;
    const t = f.t;
    const round = f.round;
    f.t = {};
    f.round = null;
    // A transition that never became visible on this device isn't one this
    // device can time — dropped, not logged half-empty.
    if (t.visible === undefined) return;
    const first = Math.min(...ORDER.map((s) => t[s]).filter((v): v is number => v !== undefined));
    const snap: PerfSnapshot = {
      flow,
      round,
      host_to_request_ms: span(t.action, t.request_done),
      request_to_update_ms: span(t.request_done, t.update_received),
      update_to_state_ms: span(t.update_received ?? t.action, t.state_applied),
      state_to_visible_ms: span(t.state_applied, t.visible),
      total_ms: span(first, t.visible),
    };
    const counters = opts.counters?.() ?? {};
    const fmt = (v: number | null) => (v === null ? "-" : `${v}ms`);
    const line =
      `[party.perf] ${flow} round=${snap.round ?? "?"} host→req=${fmt(snap.host_to_request_ms)} ` +
      `req→update=${fmt(snap.request_to_update_ms)} update→state=${fmt(snap.update_to_state_ms)} ` +
      `state→visible=${fmt(snap.state_to_visible_ms)} total=${fmt(snap.total_ms)}` +
      Object.entries(counters).map(([k, v]) => ` ${k}=${v}`).join("");
    opts.log(line, snap, counters);
  };

  // round: the room's round_number when the transition began (its first
  // stage on this device) — later stages keep it.
  const mark = (flow: PerfFlow, stage: PerfStage, round: number | null | undefined): void => {
    if (!opts.enabled) return;
    const f = flows[flow];
    // The same stage again = the next transition: close out the last one.
    if (f.t[stage] !== undefined) flush(flow);
    if (Object.keys(f.t).length === 0) f.round = round ?? null;
    f.t[stage] = opts.now();
    if (ORDER.every((s) => f.t[s] !== undefined)) { flush(flow); return; }
    if (stage === "visible" && f.timer === null) {
      f.timer = setT(() => { f.timer = null; flush(flow); }, PERF_GRACE_MS);
    }
  };

  return { mark };
}

// App-wide instance; party.tsx wires the counters (setPartyPerfCounters).
let countersSource: (() => Record<string, number>) | null = null;
export function setPartyPerfCounters(fn: (() => Record<string, number>) | null): void {
  countersSource = fn;
}
export const partyPerf = createPartyPerf({
  enabled: PARTY_PERF_ENABLED,
  now: () => (typeof performance !== "undefined" && typeof performance.now === "function" ? performance.now() : Date.now()),
  log: (line) => console.log(line),
  counters: () => countersSource?.() ?? {},
});
