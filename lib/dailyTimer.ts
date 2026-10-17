// lib/dailyTimer.ts
// Heute answer timer (Block 2B) — pure helpers, no React/Supabase imports,
// so lib/__tests__/dailyTimer.test.ts can test them directly.
//
// Fairness rule: the 90 s timer is a soft deadline. When it runs out,
// NOTHING is published automatically — not an empty answer, not a
// half-written one. The draft stays in the input, the player can keep
// editing it and sends it with an explicit tap (submitAnswer). The old
// auto-submit-on-expiry path (and its separate guest gate) is gone, so
// there is exactly one way an answer gets published.

export const ANSWER_TIME = 90;

// Haptic/sound tick on the last seconds before expiry.
const WARN_FROM = 5;

export interface TimerTick {
  next: number;
  expired: boolean;
  warn: boolean;
}

// One interval step. Kept out of React's setState updater on purpose:
// updaters must be pure (React may run them twice in development), and
// expiry has side effects.
export function tickTimer(timeLeft: number): TimerTick {
  if (timeLeft <= 1) return { next: 0, expired: true, warn: false };
  const next = timeLeft - 1;
  return { next, expired: false, warn: next <= WARN_FROM };
}

export interface TimerExpiryOutcome {
  autoSubmit: false;
  keepDraft: true;
  empty: boolean;
  isGuest: boolean;
}

// What expiry does with the typed text: never submits, always keeps it.
// `empty`/`isGuest` feed daily_answer_timer_expired (lib/dailyFunnel.ts).
export function timerExpiryOutcome(text: string, isGuest: boolean): TimerExpiryOutcome {
  return { autoSubmit: false, keepDraft: true, empty: !text.trim(), isGuest };
}

// "Reinschauen → Antworten" (handleAnswerNow): the typed text survives only
// if it was typed for the very question the player returns to. No draft,
// or a draft recorded for another question, resets to "" — so a genuinely
// new question still starts clean.
export function draftOnReturn(
  draftQuestionId: string | null,
  currentQuestionId: string,
  text: string
): string {
  if (!currentQuestionId || draftQuestionId !== currentQuestionId) return "";
  return text;
}

// The send button's guard: something to send, and no submit already in
// flight for this round (submitLockRef).
export function canSubmitAnswer(text: string, locked: boolean): boolean {
  return !!text.trim() && !locked;
}
