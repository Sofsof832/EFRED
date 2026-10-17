// lib/coalesce.ts
// Single-flight + one trailing run for idempotent "re-read the server"
// refetchers (party.tsx's refetchAnswers/refetchParticipants).
//
// Why: every realtime answers/room_participants event used to start its own
// full refetch, unbounded and in parallel — a burst of votes or close_round's
// writes meant a pile of identical requests per client. On Android,
// React Native's OkHttp client keeps OkHttp's default dispatcher limit of 5
// concurrent requests per host (node_modules/react-native/ReactAndroid/…/
// OkHttpClientProvider.java sets no dispatcher), and REST, auth and the
// room-actions function all share the one Supabase host — so the host's own
// close_round/advance_round request queued behind those refetches. Parallel
// refetches could also resolve out of order and overwrite newer state with
// an older snapshot.
//
// Semantics:
//   - idle: a call starts a run immediately.
//   - a run in flight: the call schedules exactly ONE more run after it
//     (shared by every caller during that flight) — never a third parallel
//     one. The trailing run reads fresh state, so nothing is lost.
//   - every returned promise resolves only after a run that STARTED after
//     the call — an awaiting caller (e.g. submitAnswer before voting) always
//     sees data at least as new as its own write.
//   - errors from `run` are swallowed (the refetchers are best-effort).
export interface CoalescedRunner {
  (): Promise<void>;
  // Counters for lib/partyPerf.ts / tests: calls made, runs actually started.
  stats: () => { calls: number; runs: number };
  resetStats: () => void;
}

export function coalesce(run: () => Promise<void>): CoalescedRunner {
  let current: Promise<void> | null = null;
  let queued: Promise<void> | null = null;
  let calls = 0;
  let runs = 0;

  const launch = (): Promise<void> => {
    runs += 1;
    const p: Promise<void> = Promise.resolve()
      .then(run)
      .catch(() => undefined)
      .then(() => {
        if (current === p) current = null;
      });
    current = p;
    return p;
  };

  const trigger = (() => {
    calls += 1;
    if (!current) return launch();
    if (!queued) {
      queued = current.then(() => {
        queued = null;
        return launch();
      });
    }
    return queued;
  }) as CoalescedRunner;

  trigger.stats = () => ({ calls, runs });
  trigger.resetStats = () => { calls = 0; runs = 0; };
  return trigger;
}
