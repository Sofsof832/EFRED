// lib/reminderPlan.ts
// Pure "when should a local reminder fire" rules for lib/notifications.ts,
// kept free of expo-notifications so they can be tested.
//
// Daily reminder (19:00): one-shot reminders for the next few days instead
// of one repeating trigger. The repeating trigger could only be switched
// off as a whole, so a player who answered every card today got NO
// reminder tomorrow unless they opened the app again in between — exactly
// the players worth reminding. Now only today's slot is left out; every
// app open re-plans the window.
//
// Streak guard (21:30, Baustein 5 of the product analysis): a late-evening
// warning on the day a running streak would otherwise break. The streak
// counts from the local calendar day of the last answer
// (useProgressStore.streakLastDate); it breaks once a whole day passes
// without one (store/index.ts checkStreakOnOpen). The server counts days in
// the database's time zone (UTC, database/schema.sql update_user_streak),
// so the real cut-off can be a few hours after local midnight — the texts
// say "tonight". For players east of UTC (DACH, the Gulf) 21:30 local is
// always before that cut-off; west of UTC it would not be.

export const DAILY_REMINDER_HOUR = 19;
export const DAILY_REMINDER_MINUTE = 0;
export const DAILY_REMINDER_WINDOW_DAYS = 7;
export const STREAK_GUARD_HOUR = 21;
export const STREAK_GUARD_MINUTE = 30;

export function localDayKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function daysBetween(a: string, b: string): number {
  const [ay, am, ad] = a.split("-").map(Number);
  const [by, bm, bd] = b.split("-").map(Number);
  return Math.round((new Date(by, bm - 1, bd).getTime() - new Date(ay, am - 1, ad).getTime()) / 86400000);
}

function at(base: Date, dayOffset: number, hour: number, minute: number): Date {
  return new Date(base.getFullYear(), base.getMonth(), base.getDate() + dayOffset, hour, minute, 0, 0);
}

// The 19:00 slots to schedule: today's (if it's still ahead and not every
// card is answered yet), then one per following day.
export function planDailyReminders(
  now: Date,
  allAnsweredToday: boolean,
  windowDays: number = DAILY_REMINDER_WINDOW_DAYS
): Date[] {
  const out: Date[] = [];
  for (let i = 0; i < windowDays; i++) {
    const fire = at(now, i, DAILY_REMINDER_HOUR, DAILY_REMINDER_MINUTE);
    if (i === 0 && (allAnsweredToday || fire <= now)) continue;
    out.push(fire);
  }
  return out;
}

export interface StreakGuardPlan {
  fireAt: Date;
  days: number;
}

// When to warn that the streak ends at midnight:
// - answered today      -> tomorrow 21:30 (cancelled again once they answer)
// - last answer yesterday -> today 21:30, if that is still ahead
// - anything else       -> no streak left to save
export function planStreakGuard(
  streakDays: number,
  streakLastDate: string | null,
  now: Date
): StreakGuardPlan | null {
  if (!streakLastDate || streakDays <= 0) return null;
  const gap = daysBetween(streakLastDate, localDayKey(now));
  if (gap === 0) return { fireAt: at(now, 1, STREAK_GUARD_HOUR, STREAK_GUARD_MINUTE), days: streakDays };
  if (gap === 1) {
    const fire = at(now, 0, STREAK_GUARD_HOUR, STREAK_GUARD_MINUTE);
    return fire > now ? { fireAt: fire, days: streakDays } : null;
  }
  return null;
}
