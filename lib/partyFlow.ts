// lib/partyFlow.ts
// Pure rules behind the "Party entspannt & stabil" pass — relaxed rounds,
// "wartet noch auf …", host takeover, timer anchors. No React/RN imports,
// so every rule is unit-tested in lib/__tests__/partyFlow.test.ts; the mode
// screens and components only wire these in.
//
// Server side: supabase/sql/party_rescue.sql (room_presence, get_round_progress,
// rooms.timer_seconds) and room-actions' set_room_timer / claim_host.

// ── Timer (rooms.timer_seconds) ──────────────────────────────────
// null = "entspannt": no answering countdown at all, the round moves on
// once everyone present is done (or the host taps). A number = "mit
// Zeitdruck", seconds per answer. Same range as the column's CHECK.
export const TIMER_MIN_SECONDS = 15;
export const TIMER_MAX_SECONDS = 180;
export const DEFAULT_TIMER_SECONDS = 45;

export function roomTimerSeconds(room: { timer_seconds?: number | null } | null | undefined): number | null {
  const v = room?.timer_seconds;
  if (typeof v !== "number" || !Number.isInteger(v)) return null;
  return v >= TIMER_MIN_SECONDS && v <= TIMER_MAX_SECONDS ? v : null;
}

// Deadline for a round's countdown. The anchor is rooms.round_advanced_at
// (server time of the round start). It's only trusted when it plausibly
// belongs to the round being shown: a missing anchor, one older than the
// whole countdown (the previous round's stamp — what made questions
// appear "already expired"), or one more than a few seconds in the future
// (device clock behind) all fall back to "starts now". A player who
// re-enters mid-round inside the window keeps the shared countdown.
export function answerDeadline(input: {
  anchorIso: string | null | undefined;
  seconds: number;
  nowMs: number;
  futureToleranceMs?: number;
}): number {
  const { seconds, nowMs } = input;
  const windowMs = seconds * 1000;
  const futureToleranceMs = input.futureToleranceMs ?? 5000;
  const anchorMs = input.anchorIso ? Date.parse(input.anchorIso) : NaN;
  if (Number.isNaN(anchorMs)) return nowMs + windowMs;
  if (anchorMs > nowMs + futureToleranceMs) return nowMs + windowMs;
  if (anchorMs <= nowMs - windowMs) return nowMs + windowMs;
  return Math.min(anchorMs, nowMs) + windowMs;
}

// ── Presence (room_presence via get_room_presence) ───────────────
// Every app checks in every ~20 s while in a room (lib/useRoomHeartbeat.ts).
export const HEARTBEAT_INTERVAL_MS = 20_000;
// Silent longer than this = not at the table right now (two missed
// check-ins plus slack). Mirrors room-actions' HOST_GONE_AFTER_SECONDS.
export const PRESENT_WITHIN_SECONDS = 45;
// The lobby is where a host typically switches apps for a minute to send
// the code around — only offer the takeover there after a longer silence.
export const HOST_GONE_IN_LOBBY_SECONDS = 120;

export type PresenceMap = ReadonlyMap<string, number>; // user_id -> seconds since last check-in

export function toPresenceMap(rows: { user_id: string; seconds_ago: number }[] | null | undefined): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of rows ?? []) {
    if (r && typeof r.user_id === "string" && typeof r.seconds_ago === "number") m.set(r.user_id, r.seconds_ago);
  }
  return m;
}

// Unknown (no row: an app version without the heartbeat, or presence not
// available at all) counts as present — never skip a player we can't see.
export function isPresent(presence: PresenceMap | null | undefined, userId: string): boolean {
  const s = presence?.get(userId);
  return s === undefined || s < PRESENT_WITHIN_SECONDS;
}

export function hostGoneThresholdSeconds(roomPhase: string | null | undefined): number {
  return roomPhase === "lobby" ? HOST_GONE_IN_LOBBY_SECONDS : PRESENT_WITHIN_SECONDS;
}

// "Spielleitung übernehmen" is offered only when the host HAS checked in
// before and has now been silent past the threshold — same rule
// room-actions' claim_host enforces (an unknown host is never "gone").
export function hostLooksGone(input: {
  hostId: string | null | undefined;
  myUserId: string | null | undefined;
  presence: PresenceMap | null | undefined;
  roomPhase: string | null | undefined;
}): boolean {
  const { hostId, myUserId, presence, roomPhase } = input;
  if (!hostId || !myUserId || hostId === myUserId || !presence) return false;
  if (roomPhase === "ended" || roomPhase === "closed") return false;
  const silent = presence.get(hostId);
  if (silent === undefined) return false;
  // The claimer must be checking in themselves (server rule too).
  const mine = presence.get(myUserId);
  if (mine === undefined || mine >= PRESENT_WITHIN_SECONDS) return false;
  return silent >= hostGoneThresholdSeconds(roomPhase);
}

// ── Round progress (get_round_progress) ──────────────────────────
export interface ProgressRow { user_id: string; answered: boolean; acted: boolean }
export type ProgressMap = ReadonlyMap<string, { answered: boolean; acted: boolean }>;

export function toProgressMap(rows: ProgressRow[] | null | undefined): Map<string, { answered: boolean; acted: boolean }> {
  const m = new Map<string, { answered: boolean; acted: boolean }>();
  for (const r of rows ?? []) {
    if (r && typeof r.user_id === "string") m.set(r.user_id, { answered: !!r.answered, acted: !!r.acted });
  }
  return m;
}

export interface WaitingResult {
  // still expected to act: at the table and not done yet
  waiting: string[];
  // not done, but not at the table either — the round doesn't wait for them
  away: string[];
  // done
  finished: string[];
  // everyone at the table is done (and at least one person is) — the
  // host's app may move the round on by itself
  allDone: boolean;
}

// Who the current phase is still waiting for. `kind` picks the flag:
// "answered" (answering phase) or "acted" (guess/vote/predict phase).
// `exclude` drops players the phase doesn't concern (e.g. Errate meine
// Antwort's target never predicts).
export function waitingOn(input: {
  playerIds: (string | null | undefined)[];
  progress: ProgressMap | null | undefined;
  presence: PresenceMap | null | undefined;
  kind: "answered" | "acted";
  exclude?: (string | null | undefined)[];
}): WaitingResult {
  const excluded = new Set((input.exclude ?? []).filter((x): x is string => !!x));
  const ids = Array.from(new Set(input.playerIds.filter((x): x is string => !!x && !excluded.has(x))));
  const waiting: string[] = [];
  const away: string[] = [];
  const finished: string[] = [];
  for (const id of ids) {
    const done = !!input.progress?.get(id)?.[input.kind];
    if (done) finished.push(id);
    else if (isPresent(input.presence, id)) waiting.push(id);
    else away.push(id);
  }
  return { waiting, away, finished, allDone: finished.length > 0 && waiting.length === 0 };
}

// One automatic step per round and phase: the host's app moves on by
// itself at most once for a given key, even if progress keeps arriving.
export function autoAdvanceKey(roomId: string, roundNumber: number, step: string): string {
  return `${roomId}:${roundNumber}:${step}`;
}

// Delay between "everyone is done" and the automatic step — long enough to
// see the last check mark land, short enough to feel snappy.
export const AUTO_ADVANCE_GRACE_MS = 1500;
// Timed rooms: how long after the countdown hits zero the host's app waits
// for answers still in flight before it moves on anyway.
export const TIMEOUT_GRACE_MS = 2500;

// ── Resume ("Zurück ins Spiel") ──────────────────────────────────
export const RESUME_MAX_AGE_MS = 3 * 60 * 60 * 1000;

export interface LastRoomInfo { code: string; mode: string; roomId: string; savedAt: number }

export function canOfferResume(
  last: LastRoomInfo | null | undefined,
  nowMs: number,
  currentRoomId: string | null | undefined,
): boolean {
  if (!last || !last.code || !last.mode) return false;
  if (currentRoomId && currentRoomId === last.roomId) return false;
  return nowMs - last.savedAt >= 0 && nowMs - last.savedAt < RESUME_MAX_AGE_MS;
}

// The screen a room's mode is played on.
export function modeScreenPath(mode: string): string | null {
  switch (mode) {
    case "party": return "/(tabs)/play/party";
    case "couple": return "/(tabs)/play/couple";
    case "whosaidit": return "/(tabs)/play/whosaidit";
    case "impostor": return "/(tabs)/play/impostor";
    case "guessme": return "/(tabs)/play/guessme";
    default: return null;
  }
}

// ── Party tab game picker ("Wie viele seid ihr?") ────────────────
// Player ranges per game as shown on the picker. Server minimums live in
// room-actions' MIN_PLAYERS_BY_MODE; Big Party's 9 is a recommendation
// (it's built for big groups), not a server rule — its card only dims.
export type PartyGameId = "crew" | "whosaidit" | "impostor" | "guessme" | "couple" | "big";
export type PlayerCountBucket = "all" | "2" | "3" | "4" | "many";

export interface PartyGameMeta { id: PartyGameId; min: number; max: number }

export const PARTY_GAMES: PartyGameMeta[] = [
  { id: "crew", min: 2, max: 8 },
  { id: "whosaidit", min: 3, max: 8 },
  { id: "impostor", min: 3, max: 8 },
  { id: "guessme", min: 2, max: 8 },
  { id: "couple", min: 2, max: 2 },
  { id: "big", min: 9, max: 100 },
];

export const PLAYER_COUNT_BUCKETS: PlayerCountBucket[] = ["all", "2", "3", "4", "many"];

function bucketRange(bucket: PlayerCountBucket): [number, number] | null {
  switch (bucket) {
    case "2": return [2, 2];
    case "3": return [3, 3];
    case "4": return [4, 8];
    case "many": return [9, 100];
    default: return null;
  }
}

export function gameFits(game: PartyGameMeta, bucket: PlayerCountBucket): boolean {
  const range = bucketRange(bucket);
  if (!range) return true;
  return game.min <= range[1] && game.max >= range[0];
}

// Fitting games first, original order kept within each group (stable).
export function orderGamesForBucket(games: PartyGameMeta[], bucket: PlayerCountBucket): PartyGameMeta[] {
  return [...games.filter((g) => gameFits(g, bucket)), ...games.filter((g) => !gameFits(g, bucket))];
}
