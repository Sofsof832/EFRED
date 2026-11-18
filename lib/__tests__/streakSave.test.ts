import { describe, it, expect } from "@jest/globals";
import { nextStreakOnAnswer, streakBrokenOnOpen } from "../streakSave";

describe("Streak-Schutz", () => {
  it("answering: same day, next day, one missed day, longer gap", () => {
    expect(nextStreakOnAnswer(5, 0, true)).toEqual({ days: 5, saved: false });
    expect(nextStreakOnAnswer(5, 1, true)).toEqual({ days: 6, saved: false });
    expect(nextStreakOnAnswer(5, 2, true)).toEqual({ days: 6, saved: true });
    expect(nextStreakOnAnswer(5, 2, false)).toEqual({ days: 1, saved: false });
    expect(nextStreakOnAnswer(5, 3, true)).toEqual({ days: 1, saved: false });
    expect(nextStreakOnAnswer(0, 2, true)).toEqual({ days: 1, saved: false });
    expect(nextStreakOnAnswer(0, null, true)).toEqual({ days: 1, saved: false });
  });
  it("app open: one missed day is forgiven only while a save is left", () => {
    expect(streakBrokenOnOpen(5, 1, false)).toBe(false);
    expect(streakBrokenOnOpen(5, 2, true)).toBe(false);
    expect(streakBrokenOnOpen(5, 2, false)).toBe(true);
    expect(streakBrokenOnOpen(5, 3, true)).toBe(true);
    expect(streakBrokenOnOpen(0, 5, false)).toBe(false);
  });
});
