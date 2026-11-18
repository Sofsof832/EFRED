// Local reminder rules (lib/reminderPlan.ts) — daily 19:00 window and the
// 21:30 streak guard (Baustein 5 of the product analysis).
import { describe, it, expect } from "@jest/globals";
import { planDailyReminders, planStreakGuard, localDayKey } from "../reminderPlan";

const morning = new Date(2026, 10, 12, 9, 0);   // Thu 12 Nov 2026, 09:00
const evening = new Date(2026, 10, 12, 22, 0);  // same day, 22:00

describe("planDailyReminders", () => {
  it("includes today's 19:00 while cards are open and it's still ahead", () => {
    const plan = planDailyReminders(morning, false, 3);
    expect(plan.map(localDayKey)).toEqual(["2026-11-12", "2026-11-13", "2026-11-14"]);
    expect(plan[0].getHours()).toBe(19);
  });

  it("skips only today once every card is answered — tomorrow still comes", () => {
    const plan = planDailyReminders(morning, true, 3);
    expect(plan.map(localDayKey)).toEqual(["2026-11-13", "2026-11-14"]);
  });

  it("skips today after 19:00", () => {
    expect(planDailyReminders(evening, false, 2).map(localDayKey)).toEqual(["2026-11-13"]);
  });

  it("crosses month ends", () => {
    const plan = planDailyReminders(new Date(2026, 10, 30, 8, 0), false, 2);
    expect(plan.map(localDayKey)).toEqual(["2026-11-30", "2026-12-01"]);
  });
});

describe("planStreakGuard", () => {
  it("answered today: warns tomorrow evening", () => {
    const plan = planStreakGuard(5, "2026-11-12", morning);
    expect(plan && localDayKey(plan.fireAt)).toBe("2026-11-13");
    expect(plan?.fireAt.getHours()).toBe(21);
    expect(plan?.days).toBe(5);
  });

  it("last answer yesterday: warns tonight", () => {
    const plan = planStreakGuard(4, "2026-11-11", morning);
    expect(plan && localDayKey(plan.fireAt)).toBe("2026-11-12");
  });

  it("last answer yesterday but it's already past 21:30: nothing", () => {
    expect(planStreakGuard(4, "2026-11-11", evening)).toBeNull();
  });

  it("no streak, or already broken: nothing", () => {
    expect(planStreakGuard(0, "2026-11-12", morning)).toBeNull();
    expect(planStreakGuard(3, null, morning)).toBeNull();
    expect(planStreakGuard(3, "2026-11-09", morning)).toBeNull();
  });
});
