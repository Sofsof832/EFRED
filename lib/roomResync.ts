// lib/roomResync.ts
// Party reconnect / background recovery (Launch Readiness P0 #3) — the
// mode-agnostic half. lib/supabase.ts's roomsApi.subscribeToRoom (the one
// channel every room screen uses: party incl. Crew/Big Party, couple,
// whosaidit, impostor, guessme) creates one tracker per room channel and
// hands it the actual resync (re-read the server state, replay it through
// the screen's existing realtime callbacks).
//
// Server state is the truth: missed postgres_changes events are never
// reconstructed one by one — after any gap the whole current room is
// re-read instead. Gaps come from three places, each a resync trigger:
//   - "subscribed": the channel's first SUBSCRIBED — closes the window
//     between enterRoom's snapshot and the subscription actually being
//     live, which used to drop events silently.
//   - "reconnect": SUBSCRIBED again after CHANNEL_ERROR/TIMED_OUT (the
//     client rejoins on its own after a socket drop / network switch).
//   - "foreground": the app came back to the foreground — iOS/Android
//     drop or freeze the socket in the background, and the heartbeat only
//     notices ~30s later, so this doesn't wait for the rejoin.
//   - "closed": the channel CLOSED without the screen leaving. A closed
//     channel never rejoins on its own, so on top of this resync the
//     tracker has lib/supabase.ts build a replacement channel (limited
//     retries with backoff, see REBUILD_DELAYS_MS); its SUBSCRIBED then
//     resyncs once more as "reconnect".
//
// Monitoring: every status change is a Sentry breadcrumb only — a socket
// drop on each app switch is normal and must not burn the error quota.
// Events are captured only for what signals a real problem: a channel that
// stays down while the app is in the foreground and the socket is up, a
// channel that couldn't be rebuilt after all retries, or bindings the
// server rejects. No room id, code or user id is ever attached.
import { AppState, type AppStateStatus } from "react-native";
import { Sentry } from "./sentry";

export type RoomResyncReason = "subscribed" | "reconnect" | "foreground" | "closed";

// How long a channel may stay un-SUBSCRIBED in the foreground before that
// counts as "not recovering" rather than a normal rejoin.
const STUCK_AFTER_MS = 45_000;

// ── App foreground detection — one listener for the whole app ──────
// Module scope runs before the root ErrorBoundary exists, so nothing here
// may throw: AppState.currentState can be null/"unknown" at startup.
let appState: AppStateStatus | null = null;
let lastForegroundAt = Date.now();
let activeResync: ((reason: RoomResyncReason) => void) | null = null;
try {
  appState = AppState.currentState ?? null;
  AppState.addEventListener("change", (next) => {
    const prev = appState;
    appState = next;
    if (prev !== "active" && next === "active") {
      lastForegroundAt = Date.now();
      activeResync?.("foreground");
    }
  });
} catch {
  // No AppState (shouldn't happen in RN) — reconnect-based resync still works.
}

const isForeground = () => appState !== "background" && appState !== "inactive";

// Error messages can carry the channel topic ("realtime:room:<uuid>").
const scrub = (message: unknown) =>
  String(message ?? "").replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "<id>");

export function breadcrumb(message: string, data: Record<string, unknown> = {}, level: "info" | "warning" = "info"): void {
  Sentry.addBreadcrumb({ category: "party.realtime", message, data, level });
}

export function captureRealtimeProblem(message: string, extra: Record<string, unknown> = {}): void {
  Sentry.captureMessage(message, { level: "warning", tags: { area: "party_realtime" }, extra });
}

// Staggered waits before each attempt to rebuild a channel that CLOSED
// unexpectedly. Six attempts, ~68s in total; SUBSCRIBED resets the count.
// After the last one: one Sentry event, then no more attempts until the
// app comes back to the foreground (which starts one fresh round).
const REBUILD_DELAYS_MS = [1_000, 2_000, 5_000, 10_000, 20_000, 30_000];

export interface RoomChannelTracker {
  onStatus: (status: string, err?: Error) => void;
  // Called by the channel's own unsubscribe (leaving the room) — the
  // CLOSED that follows is expected; resyncs and rebuilds stop for good.
  markLeaving: () => void;
  isLeaving: () => boolean;
}

export interface RoomChannelTrackerOptions {
  resync: (reason: RoomResyncReason) => void;
  // The realtime socket itself is up. A channel that stays down while the
  // socket is down is just a player without signal (subway, weak
  // coverage) — not worth an event. Down while the socket is UP is the
  // server-side problem this is meant to catch.
  isSocketConnected: () => boolean;
  // Replace the closed channel with a fresh subscription (lib/supabase.ts).
  // Only ever called by the tracker, one at a time, never after a leave.
  // Resolves false when it could not build (the old channel wasn't off the
  // socket yet) — that counts as a failed attempt and backs off again.
  rebuild: () => Promise<boolean>;
}

export function trackRoomChannel({ resync, isSocketConnected, rebuild }: RoomChannelTrackerOptions): RoomChannelTracker {
  let everSubscribed = false;
  let disrupted = false;
  let leaving = false;
  let reportedStuck = false;
  let reportedBindings = false;
  let stuckTimer: ReturnType<typeof setTimeout> | null = null;

  // ── Rebuild after an unexpected CLOSED ────────────────────────
  let rebuildAttempts = 0;
  let rebuildTimer: ReturnType<typeof setTimeout> | null = null;
  let gaveUp = false;
  // A closed channel is waiting to be replaced (a rebuild is scheduled or
  // its new channel hasn't reached SUBSCRIBED yet).
  let closedPending = false;

  const cancelRebuild = () => {
    if (rebuildTimer) clearTimeout(rebuildTimer);
    rebuildTimer = null;
  };
  const scheduleRebuild = () => {
    if (leaving || rebuildTimer) return;
    if (rebuildAttempts >= REBUILD_DELAYS_MS.length) {
      if (!gaveUp) {
        gaveUp = true;
        captureRealtimeProblem("Party realtime channel could not be rebuilt", { attempts: rebuildAttempts });
      }
      return;
    }
    const delay = REBUILD_DELAYS_MS[rebuildAttempts];
    rebuildAttempts += 1;
    breadcrumb("rebuild scheduled", { attempt: rebuildAttempts, delay_ms: delay }, "warning");
    rebuildTimer = setTimeout(() => {
      if (leaving) {
        rebuildTimer = null;
        return;
      }
      // rebuildTimer stays set while the rebuild runs, so nothing can
      // schedule a second one in parallel.
      rebuild()
        .catch(() => false)
        .then((built) => {
          rebuildTimer = null;
          if (!built && !leaving) scheduleRebuild();
        });
    }, delay);
  };

  const clearStuck = () => {
    if (stuckTimer) clearTimeout(stuckTimer);
    stuckTimer = null;
  };
  const armStuck = (status: string) => {
    if (stuckTimer || reportedStuck) return;
    stuckTimer = setTimeout(() => {
      stuckTimer = null;
      // Timers are frozen in the background; only count time actually
      // spent in the foreground since the last return to the app.
      if (leaving || !disrupted || !isForeground()) return;
      if (Date.now() - lastForegroundAt < STUCK_AFTER_MS || !isSocketConnected()) {
        armStuck(status);
        return;
      }
      reportedStuck = true;
      captureRealtimeProblem("Party realtime channel not recovering", { status });
    }, STUCK_AFTER_MS);
  };

  // Newest room channel owns foreground resyncs (only one room at a time).
  // Coming back to the foreground also restarts rebuilding if an earlier
  // round of attempts gave up while the channel was still closed.
  const onForeground = (reason: RoomResyncReason) => {
    resync(reason);
    if (closedPending && gaveUp && !rebuildTimer && !leaving) {
      rebuildAttempts = 0;
      gaveUp = false;
      scheduleRebuild();
    }
  };
  activeResync = onForeground;

  return {
    onStatus: (status, err) => {
      breadcrumb(`channel ${status}`, err ? { error: scrub(err.message) } : {}, status === "SUBSCRIBED" ? "info" : "warning");
      // realtime-js unsubscribes the channel ITSELF when the server rejects
      // its postgres_changes bindings — that lands in markLeaving like a
      // real leave (and rebuilding would only be rejected again), but
      // realtime is dead for the room, so report it.
      if (err && /mismatch between server and client bindings/i.test(err.message) && !reportedBindings) {
        reportedBindings = true;
        captureRealtimeProblem("Party realtime bindings rejected by server", { status });
      }
      if (leaving) return;
      if (status === "SUBSCRIBED") {
        const reason: RoomResyncReason | null = !everSubscribed ? "subscribed" : disrupted ? "reconnect" : null;
        everSubscribed = true;
        disrupted = false;
        closedPending = false;
        rebuildAttempts = 0;
        gaveUp = false;
        clearStuck();
        if (reason) resync(reason);
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        disrupted = true;
        armStuck(status);
      } else if (status === "CLOSED") {
        // Not from a leave: this channel is gone for good (a closed channel
        // is removed from the socket and never rejoins). Stay in the room,
        // sync the server state once now, and replace the channel with
        // backoff — its SUBSCRIBED then syncs again ("reconnect").
        disrupted = true;
        closedPending = true;
        clearStuck();
        resync("closed");
        scheduleRebuild();
      }
    },
    markLeaving: () => {
      leaving = true;
      clearStuck();
      cancelRebuild();
      if (activeResync === onForeground) activeResync = null;
    },
    isLeaving: () => leaving,
  };
}
