// lib/dailyFunnel.ts
// Heute answer funnel (Block 2A) — the three events between the existing
// daily_question_opened and the answers table:
//
//   daily_answer_started       first keystroke of an answering round (the
//                              same moment the 90 s timer starts). Guests
//                              included — they can type before the gate.
//   daily_answer_timer_expired the timer ran out in that round; `empty`
//                              says whether anything had been typed.
//                              Since Block 2B expiry only keeps the draft
//                              (nothing is sent), for guests and accounts
//                              alike; a guest meets the signup gate on the
//                              explicit send (daily_answer_blocked_signup,
//                              block_reason "explicit_submit").
//   daily_answer_submitted     the answer row was actually PERSISTED
//                              (syncAnswerToBackend's success path).
//                              trigger is always "manual" since Block 2B:
//                              expiry no longer auto-submits (see
//                              lib/dailyTimer.ts), every answer is an
//                              explicit send. after_timer_expired says
//                              whether that send came after the 90 s ran
//                              out (draft kept, sent later). Older rows
//                              may still carry trigger "timer" (the
//                              removed auto-submit). Not fired for a
//                              rejected/failed save, so it never counts an
//                              answer that doesn't exist. WeeklyArchive
//                              catch-ups are not daily answers and don't
//                              fire it.
//
// Dedupe: started/expired at most once per ROUND (a fresh round starts
// whenever Heute resets the timer — next question, "answer now" after a
// peek), guarded by a plain object the screen keeps in a ref. Not React
// state: a ref is read and set in the same tick, so a late expiry callback
// from an earlier round can be told apart from the current one (identity
// check in handleTimeUp). submitted needs no extra guard — the
// screen's submitLockRef already allows exactly one persist per round.
import { trackEvent } from "./analytics";

export interface DailyFunnelContext {
  question_id: string;
  question_type?: string;
  language: string;
  daily_slot_index: number;
}

export interface DailyFunnelRound {
  started: boolean;
  expired: boolean;
}

export function newDailyFunnelRound(): DailyFunnelRound {
  return { started: false, expired: false };
}

// Pure: true the first time `key` is claimed in this round.
export function claimRound(round: DailyFunnelRound, key: keyof DailyFunnelRound): boolean {
  if (round[key]) return false;
  round[key] = true;
  return true;
}

export function trackDailyAnswerStarted(round: DailyFunnelRound, ctx: DailyFunnelContext, isGuest: boolean): void {
  if (!claimRound(round, "started")) return;
  void trackEvent("daily_answer_started", { ...ctx, is_guest: isGuest });
}

export function trackDailyAnswerTimerExpired(
  round: DailyFunnelRound,
  ctx: DailyFunnelContext,
  info: { empty: boolean; isGuest: boolean }
): void {
  if (!claimRound(round, "expired")) return;
  void trackEvent("daily_answer_timer_expired", { ...ctx, empty: info.empty, is_guest: info.isGuest });
}

export function trackDailyAnswerSubmitted(
  ctx: DailyFunnelContext,
  info: { answerId: string; length: number; afterTimerExpired: boolean }
): void {
  void trackEvent("daily_answer_submitted", {
    ...ctx,
    answer_id: info.answerId,
    trigger: "manual",
    after_timer_expired: info.afterTimerExpired,
    answer_length: info.length,
  });
}
