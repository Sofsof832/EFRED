import { describe, it, expect, jest, beforeEach } from "@jest/globals";
import { readFileSync } from "fs";
import { join } from "path";

import { trackEvent } from "../analytics";
import {
  newDailyFunnelRound, claimRound, trackDailyAnswerStarted, trackDailyAnswerTimerExpired, trackDailyAnswerSubmitted,
} from "../dailyFunnel";

jest.mock("../analytics", () => ({ trackEvent: jest.fn() }));

const track = trackEvent as unknown as jest.Mock<(name: string, props?: Record<string, unknown>) => Promise<void>>;
const events = () => track.mock.calls.map((c) => c[0]);
const ctx = { question_id: "q1", question_type: "dilemma", language: "DE", daily_slot_index: 0 };
const idx = readFileSync(join(__dirname, "../../app/(tabs)/index.tsx"), "utf8");

beforeEach(() => track.mockReset());

describe("per-round dedupe", () => {
  it("claimRound is true once per key per round", () => {
    const r = newDailyFunnelRound();
    expect(claimRound(r, "started")).toBe(true);
    expect(claimRound(r, "started")).toBe(false);
    expect(claimRound(r, "expired")).toBe(true);
    expect(claimRound(newDailyFunnelRound(), "started")).toBe(true); // fresh round
  });

  it("started fires once per round however many keystrokes", () => {
    const r = newDailyFunnelRound();
    for (let i = 0; i < 5; i++) trackDailyAnswerStarted(r, ctx, false);
    expect(events()).toEqual(["daily_answer_started"]);
    expect(track.mock.calls[0][1]).toEqual({ ...ctx, is_guest: false });
  });

  it("timer_expired fires once per round (setState updater may run twice) and flags empty", () => {
    const r = newDailyFunnelRound();
    trackDailyAnswerTimerExpired(r, ctx, { empty: true, isGuest: false });
    trackDailyAnswerTimerExpired(r, ctx, { empty: true, isGuest: false });
    expect(events()).toEqual(["daily_answer_timer_expired"]);
    expect(track.mock.calls[0][1]).toMatchObject({ empty: true, is_guest: false, question_id: "q1" });
  });

  it("a new round (e.g. 'answer now' after a peek) can start again", () => {
    trackDailyAnswerStarted(newDailyFunnelRound(), ctx, false);
    trackDailyAnswerStarted(newDailyFunnelRound(), ctx, false);
    expect(events()).toEqual(["daily_answer_started", "daily_answer_started"]);
  });

  it("submitted carries answer id, length and after_timer_expired; trigger is always manual (Block 2B)", () => {
    trackDailyAnswerSubmitted(ctx, { answerId: "a1", length: 42, afterTimerExpired: true });
    expect(track.mock.calls[0]).toEqual(["daily_answer_submitted", {
      ...ctx, answer_id: "a1", trigger: "manual", after_timer_expired: true, answer_length: 42,
    }]);
  });
});

describe("Heute wiring (source)", () => {
  it("submitted only after the row is persisted, with the right trigger per path", () => {
    const sync = idx.slice(idx.indexOf("const syncAnswerToBackend = async"), idx.indexOf("// ── Level-up"));
    const persisted = sync.indexOf("submittedAnswerId.current = real.id;");
    expect(persisted).toBeGreaterThan(0);
    expect(sync.indexOf("trackDailyAnswerSubmitted(")).toBeGreaterThan(persisted);
    expect((idx.match(/trackDailyAnswerSubmitted\(/g) ?? []).length).toBe(1);
    // Block 2B: one publish path only — the explicit send.
    expect((idx.match(/syncAnswerToBackend\(newAnswer, /g) ?? []).length).toBe(1);
    expect(idx).toContain("syncAnswerToBackend(newAnswer, timerExpiredRef.current, historyDate);");
    expect(idx).not.toContain('syncAnswerToBackend(newAnswer, "timer");');
  });

  it("expiry is tracked once, for the round it belongs to, with the typed text", () => {
    const tu = idx.slice(idx.indexOf("const handleTimeUp = (round: DailyFunnelRound) => {"), idx.indexOf("useEffect(() => () => stopTimer(), []);"));
    expect(tu.length).toBeGreaterThan(0);
    const guard = tu.indexOf("if (funnelRoundRef.current !== round || submitLockRef.current) return;");
    expect(guard).toBeGreaterThan(0);
    expect(tu.indexOf("trackDailyAnswerTimerExpired(round,")).toBeGreaterThan(guard);
    expect(tu).toContain("timerExpiryOutcome(inputRef.current,");
    expect(tu).toMatch(/empty: outcome\.empty/);
  });

  it("every timer reset starts a fresh funnel round and clears the expiry state", () => {
    const resets = idx.match(/setTimerStarted\(false\);\n\s*funnelRoundRef\.current = newDailyFunnelRound\(\);\n\s*resetTimerExpiry\([^)]*\);/g) ?? [];
    expect(resets.length).toBeGreaterThan(0);
    expect(resets.length).toBe((idx.match(/setTimerStarted\(false\);/g) ?? []).length);
  });

  it("existing KPI events are untouched", () => {
    for (const e of ["daily_question_opened", "daily_question_skipped", "daily_answer_blocked_signup"]) {
      expect(idx).toContain(`trackEvent("${e}"`);
    }
  });
});
