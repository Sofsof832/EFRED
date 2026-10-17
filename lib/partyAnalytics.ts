// lib/partyAnalytics.ts
// Party-side analytics for strategic realignment Block 1, in one place so
// every guard is shared by all five room modes and by
// components/PartyDailyHandoff.tsx.
//
//  - party_completed — "user U finished room R": fired from each mode's
//    screen the moment its OWN room reaches phase "ended", independent of
//    the results animation or the handoff card (leaving early still
//    counts). Only if this client saw the room LIVE (any phase before
//    "ended") in this process: join_room accepts already-ended rooms, and
//    joining one after the game is not finishing it.
//  - party_connection_created — "user U newly followed at least one
//    co-player in room R": fired right after the FIRST successful follow
//    (a real new follows row — see lib/follow.ts followUserTracked) from a
//    party context (scoreboard, handoff card). Never fired without a new
//    follow. Individual follows are follow_created only.
//  - party_to_daily_cta_viewed: once per room per process (card rendered).
//  - party_to_daily_cta_clicked: on every tap.
//
// DEDUPE SCOPE (completed + connection_created): once per (user, room) on
// THIS DEVICE — in memory (duplicate realtime deliveries, StrictMode,
// re-renders) and in AsyncStorage (app restarts / reconnects). It is NOT
// globally unique: the same account on a second device, or after the app's
// storage is cleared, can fire again. A real per-(user, room) guarantee
// would need a server-side unique constraint on analytics_events (SQL —
// deliberately not done); until then, analysis should count
// distinct (user_id, properties->>'room_id') — for guests (user_id null),
// distinct (session_id, room_id).
import AsyncStorage from "@react-native-async-storage/async-storage";
import { trackEvent } from "./analytics";
import { markOncePerRoom } from "./partyHandoff";
import type { PartyMode } from "./partyHandoff";
import { useAuthStore } from "../store";

const COMPLETED_KEY = "efred_party_completed_rooms";
const CONNECTION_KEY = "efred_party_connection_rooms";
// Enough to cover any realistic reconnect window; oldest entries drop off.
const MAX_STORED = 50;

const completedClaims = new Set<string>();
const connectionClaims = new Set<string>();
const liveRooms = new Set<string>();
const viewedRooms = new Set<string>();

// Pure: appends key (deduped) and caps the list to the newest `max`.
export function appendCapped(ids: string[], key: string, max = MAX_STORED): string[] {
  const next = ids.filter((id) => id !== key);
  next.push(key);
  return next.slice(-max);
}

// Pure: the dedupe key — per user AND room, so a different account on the
// same device is its own completion/connection. Guests share "guest".
export function userRoomKey(userId: string | null | undefined, roomId: string): string {
  return `${userId ?? "guest"}:${roomId}`;
}

async function loadStored(storageKey: string): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(storageKey);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

// True exactly once per key on this device: the synchronous in-memory claim
// comes first, so two calls in the same tick can't both pass the
// AsyncStorage check; the stored list covers app restarts.
async function claimOnDevice(storageKey: string, memory: Set<string>, key: string): Promise<boolean> {
  if (memory.has(key)) return false;
  memory.add(key);
  const stored = await loadStored(storageKey);
  if (stored.includes(key)) return false;
  try {
    await AsyncStorage.setItem(storageKey, JSON.stringify(appendCapped(stored, key)));
  } catch {
    // Best-effort — the in-memory claim still holds for this process.
  }
  return true;
}

function currentUserId(): string | null {
  return useAuthStore.getState().user?.id ?? null;
}

export async function trackPartyCompleted(mode: PartyMode, roomId: string | null | undefined): Promise<void> {
  if (!roomId) return;
  const userId = currentUserId();
  if (!(await claimOnDevice(COMPLETED_KEY, completedClaims, userRoomKey(userId, roomId)))) return;
  void trackEvent("party_completed", { mode, room_id: roomId });
}

// Called by each mode's screen on every phase change of its OWN room.
// Records that the room was seen live, and fires party_completed when an
// already-seen-live room reaches "ended".
export function notePartyRoomPhase(mode: PartyMode, roomId: string | null | undefined, phase: string | null | undefined): void {
  if (!roomId || !phase) return;
  if (phase !== "ended") {
    if (phase !== "closed") liveRooms.add(roomId);
    return;
  }
  if (liveRooms.has(roomId)) void trackPartyCompleted(mode, roomId);
}

// Call ONLY after a follow was actually created (followUserTracked
// resolved) in a party context.
export async function trackPartyConnectionCreated(
  mode: PartyMode,
  roomId: string | null | undefined,
  followedUserId: string,
  source: string
): Promise<void> {
  const userId = currentUserId();
  if (!roomId || !userId) return; // guests can't follow
  if (!(await claimOnDevice(CONNECTION_KEY, connectionClaims, userRoomKey(userId, roomId)))) return;
  void trackEvent("party_connection_created", { mode, room_id: roomId, followed_user_id: followedUserId, source });
}

export function trackPartyCtaViewed(mode: PartyMode, roomId: string | null): void {
  if (markOncePerRoom(viewedRooms, roomId)) void trackEvent("party_to_daily_cta_viewed", { mode, room_id: roomId });
}

export function trackPartyCtaClicked(mode: PartyMode, roomId: string | null): void {
  void trackEvent("party_to_daily_cta_clicked", { mode, room_id: roomId });
}

// Test-only reset of the in-memory guards (simulates a new app process).
export function __resetPartyAnalyticsForTests(): void {
  completedClaims.clear();
  connectionClaims.clear();
  liveRooms.clear();
  viewedRooms.clear();
}
