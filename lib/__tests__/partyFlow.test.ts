// Party "entspannt & stabil" rules (lib/partyFlow.ts): timer anchor sanity,
// presence, "wartet noch auf …", host takeover, resume, game picker.
import { describe, it, expect } from "@jest/globals";
import {
  roomTimerSeconds, answerDeadline, toPresenceMap, isPresent, hostLooksGone, hostGoneThresholdSeconds,
  toProgressMap, waitingOn, autoAdvanceKey, canOfferResume, modeScreenPath, RESUME_MAX_AGE_MS,
  PARTY_GAMES, gameFits, orderGamesForBucket, PRESENT_WITHIN_SECONDS, HOST_GONE_IN_LOBBY_SECONDS,
} from "../partyFlow";

const NOW = Date.parse("2026-10-18T12:00:00Z");
const iso = (ms: number) => new Date(ms).toISOString();

describe("roomTimerSeconds — relaxed unless the room says otherwise", () => {
  it("null/absent/invalid → relaxed (null)", () => {
    expect(roomTimerSeconds(null)).toBeNull();
    expect(roomTimerSeconds({})).toBeNull();
    expect(roomTimerSeconds({ timer_seconds: null })).toBeNull();
    expect(roomTimerSeconds({ timer_seconds: 5 })).toBeNull();
    expect(roomTimerSeconds({ timer_seconds: 999 })).toBeNull();
    expect(roomTimerSeconds({ timer_seconds: 45.5 })).toBeNull();
  });
  it("a valid value is used as-is", () => {
    expect(roomTimerSeconds({ timer_seconds: 45 })).toBe(45);
    expect(roomTimerSeconds({ timer_seconds: 15 })).toBe(15);
    expect(roomTimerSeconds({ timer_seconds: 180 })).toBe(180);
  });
});

describe("answerDeadline — never an already-expired new question", () => {
  it("fresh anchor (this round) keeps the shared countdown", () => {
    expect(answerDeadline({ anchorIso: iso(NOW - 10_000), seconds: 45, nowMs: NOW })).toBe(NOW - 10_000 + 45_000);
  });
  it("the previous round's stamp (older than the whole countdown) starts fresh", () => {
    expect(answerDeadline({ anchorIso: iso(NOW - 3 * 60_000), seconds: 45, nowMs: NOW })).toBe(NOW + 45_000);
    expect(answerDeadline({ anchorIso: iso(NOW - 45_000), seconds: 45, nowMs: NOW })).toBe(NOW + 45_000);
  });
  it("missing or broken anchor starts now", () => {
    expect(answerDeadline({ anchorIso: null, seconds: 30, nowMs: NOW })).toBe(NOW + 30_000);
    expect(answerDeadline({ anchorIso: "nope", seconds: 30, nowMs: NOW })).toBe(NOW + 30_000);
  });
  it("slightly-future anchor (device clock behind) is clamped to now; far future starts now", () => {
    expect(answerDeadline({ anchorIso: iso(NOW + 2000), seconds: 45, nowMs: NOW })).toBe(NOW + 45_000);
    expect(answerDeadline({ anchorIso: iso(NOW + 60_000), seconds: 45, nowMs: NOW })).toBe(NOW + 45_000);
  });
});

describe("presence", () => {
  const presence = toPresenceMap([
    { user_id: "host", seconds_ago: 50 },
    { user_id: "me", seconds_ago: 3 },
    { user_id: "far", seconds_ago: 600 },
  ]);
  it("unknown counts as present; quiet past the threshold doesn't", () => {
    expect(isPresent(presence, "me")).toBe(true);
    expect(isPresent(presence, "nobody-knows")).toBe(true);
    expect(isPresent(null, "x")).toBe(true);
    expect(isPresent(presence, "far")).toBe(false);
    expect(isPresent(toPresenceMap([{ user_id: "edge", seconds_ago: PRESENT_WITHIN_SECONDS }]), "edge")).toBe(false);
  });
  it("ignores malformed rows", () => {
    // @ts-expect-error — deliberately malformed
    expect(toPresenceMap([{ user_id: 1, seconds_ago: "x" }, null]).size).toBe(0);
  });
});

describe("hostLooksGone — takeover offered only when it's real", () => {
  const base = { hostId: "host", myUserId: "me", roomPhase: "playing" };
  it("host quiet ≥45 s mid-game, me here → offer", () => {
    const p = toPresenceMap([{ user_id: "host", seconds_ago: 50 }, { user_id: "me", seconds_ago: 2 }]);
    expect(hostLooksGone({ ...base, presence: p })).toBe(true);
  });
  it("lobby needs the longer silence", () => {
    const p = toPresenceMap([{ user_id: "host", seconds_ago: 60 }, { user_id: "me", seconds_ago: 2 }]);
    expect(hostLooksGone({ ...base, roomPhase: "lobby", presence: p })).toBe(false);
    const p2 = toPresenceMap([{ user_id: "host", seconds_ago: HOST_GONE_IN_LOBBY_SECONDS }, { user_id: "me", seconds_ago: 2 }]);
    expect(hostLooksGone({ ...base, roomPhase: "lobby", presence: p2 })).toBe(true);
    expect(hostGoneThresholdSeconds("lobby")).toBe(HOST_GONE_IN_LOBBY_SECONDS);
    expect(hostGoneThresholdSeconds("guessing")).toBe(PRESENT_WITHIN_SECONDS);
  });
  it("never for an unknown host, for myself, for an ended room, or when I'm not checking in", () => {
    const noHostRow = toPresenceMap([{ user_id: "me", seconds_ago: 2 }]);
    expect(hostLooksGone({ ...base, presence: noHostRow })).toBe(false);
    const p = toPresenceMap([{ user_id: "host", seconds_ago: 500 }, { user_id: "me", seconds_ago: 2 }]);
    expect(hostLooksGone({ ...base, myUserId: "host", presence: p })).toBe(false);
    expect(hostLooksGone({ ...base, roomPhase: "ended", presence: p })).toBe(false);
    expect(hostLooksGone({ ...base, roomPhase: "closed", presence: p })).toBe(false);
    expect(hostLooksGone({ ...base, presence: null })).toBe(false);
    const meQuiet = toPresenceMap([{ user_id: "host", seconds_ago: 500 }, { user_id: "me", seconds_ago: 100 }]);
    expect(hostLooksGone({ ...base, presence: meQuiet })).toBe(false);
  });
});

describe("waitingOn — who the phase still waits for", () => {
  const progress = toProgressMap([
    { user_id: "a", answered: true, acted: false },
    { user_id: "b", answered: false, acted: false },
    { user_id: "c", answered: false, acted: true },
  ]);
  it("splits into waiting / away / finished", () => {
    const presence = toPresenceMap([{ user_id: "c", seconds_ago: 300 }]);
    const r = waitingOn({ playerIds: ["a", "b", "c", null, "a"], progress, presence, kind: "answered" });
    expect(r.finished).toEqual(["a"]);
    expect(r.waiting).toEqual(["b"]);
    expect(r.away).toEqual(["c"]);
    expect(r.allDone).toBe(false);
  });
  it("allDone once everyone at the table is done — absent players don't block", () => {
    const presence = toPresenceMap([{ user_id: "b", seconds_ago: 300 }]);
    const r = waitingOn({ playerIds: ["a", "b"], progress, presence, kind: "answered" });
    expect(r.waiting).toEqual([]);
    expect(r.allDone).toBe(true);
  });
  it("nobody done yet is never allDone (an empty table doesn't auto-advance)", () => {
    const r = waitingOn({ playerIds: ["b"], progress, presence: toPresenceMap([{ user_id: "b", seconds_ago: 999 }]), kind: "answered" });
    expect(r.allDone).toBe(false);
  });
  it("exclude drops players the phase doesn't concern (guessme target)", () => {
    const r = waitingOn({ playerIds: ["a", "b", "c"], progress, presence: null, kind: "acted", exclude: ["a", "b"] });
    expect(r.finished).toEqual(["c"]);
    expect(r.allDone).toBe(true);
  });
  it("no progress data → nothing finished", () => {
    const r = waitingOn({ playerIds: ["a"], progress: null, presence: null, kind: "acted" });
    expect(r.waiting).toEqual(["a"]);
    expect(r.allDone).toBe(false);
  });
});

describe("autoAdvanceKey / resume / routes", () => {
  it("one key per room, round and step", () => {
    expect(autoAdvanceKey("r1", 2, "answering-done")).toBe("r1:2:answering-done");
    expect(autoAdvanceKey("r1", 3, "answering-done")).not.toBe(autoAdvanceKey("r1", 2, "answering-done"));
  });
  it("resume only for a recent room the player isn't in already", () => {
    const last = { code: "ABC123", mode: "whosaidit", roomId: "r1", savedAt: NOW - 60_000 };
    expect(canOfferResume(last, NOW, null)).toBe(true);
    expect(canOfferResume(last, NOW, "r1")).toBe(false);
    expect(canOfferResume({ ...last, savedAt: NOW - RESUME_MAX_AGE_MS - 1 }, NOW, null)).toBe(false);
    expect(canOfferResume(null, NOW, null)).toBe(false);
    expect(canOfferResume({ ...last, code: "" }, NOW, null)).toBe(false);
  });
  it("every mode has its screen", () => {
    for (const m of ["party", "couple", "whosaidit", "impostor", "guessme"]) expect(modeScreenPath(m)).toMatch(/^\/\(tabs\)\/play\//);
    expect(modeScreenPath("duel")).toBeNull();
  });
});

describe("game picker — Wie viele seid ihr?", () => {
  const ids = (b: Parameters<typeof orderGamesForBucket>[1]) => orderGamesForBucket(PARTY_GAMES, b).map((g) => g.id);
  const fit = (b: Parameters<typeof gameFits>[1]) => PARTY_GAMES.filter((g) => gameFits(g, b)).map((g) => g.id);
  it("all → original order, everything fits", () => {
    expect(ids("all")).toEqual(PARTY_GAMES.map((g) => g.id));
    expect(fit("all")).toHaveLength(PARTY_GAMES.length);
  });
  it("2 players → Crew, Errate meine Antwort, Paar", () => {
    expect(fit("2")).toEqual(["crew", "guessme", "couple"]);
  });
  it("3 players → Hochstapler and Wer hat das gesagt? now fit (min 3)", () => {
    expect(fit("3")).toEqual(["crew", "whosaidit", "impostor", "guessme"]);
  });
  it("4+ and many", () => {
    expect(fit("4")).toEqual(["crew", "whosaidit", "impostor", "guessme"]);
    expect(fit("many")).toEqual(["big"]);
  });
  it("fitting first, nothing dropped", () => {
    expect(ids("many")[0]).toBe("big");
    expect(ids("many")).toHaveLength(PARTY_GAMES.length);
  });
});
