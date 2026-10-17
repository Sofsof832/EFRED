// lib/firstAnswer.ts
// "First answer → social payoff" milestone tracking (strategic realignment
// Block 1). Owns the three first_answer_* analytics events so each fires at
// most once per account per device, from one place.
//
// DEFINITION — "first answer" = the account's earliest answer outside a
// party room (answers.room_id null, not a profile question): a Heute answer
// or a WeeklyArchive catch-up, whichever came first. Party/room answers are
// deliberately not part of this funnel, so this is NOT "the account's first
// answer anywhere" — the UI never claims "your first answer", only analytics
// use this.
//
// DETECTION — right after an answer row is persisted, the server's earliest
// such answer id (answers.getOwnEarliestAnswerId) is compared with the new
// id. Equal ⇒ first. This is server truth, so it holds after a reinstall or
// on a new device (earlier answers make the ids differ), and it stays
// correct when two answers are saved before the check runs (only the true
// earliest matches). Earlier versions used "count === 1", which missed that
// race, and local answerHistory, which is empty after a reinstall.
// Known gap: if the check fails (offline) for the first answer, the next
// answer's check sees an earlier id and the account never enters the
// funnel — it is never misclassified, only missed.
//
// EVENTS — names say what the CLIENT can actually observe:
//  - first_answer_completed: first answer persisted (property entry_point).
//  - first_answer_payoff_viewed: the author was shown the "your answer is
//    live, others can react" payoff for it. NOT proof anyone else saw it.
//    Real exposure is measurable server-side from existing data, no SQL
//    change needed: analytics_events rows with event_name =
//    'feed_item_viewed' (written by the VIEWER's client) whose
//    properties->>'answer_id' is the first answer's id and whose user_id
//    differs from the author's.
//  - first_answer_reaction_seen: PERCEPTION — the first moment the author
//    was actually shown a reaction on it. Fires only from places that put
//    a reaction in front of the author (property `source`):
//      heute_own_answer_card — Heute focused, results showing, the own
//                           answer persisted with ≥1 reaction, and its
//                           "Deine Antwort" card (which shows "❤️ N
//                           Reaktionen") ≥50% inside the ScrollView's
//                           visible area for ≥500 ms (measureInWindow,
//                           lib/visibility.ts) — not merely rendered.
//                           Replaced heute_winner_card in Block 2B
//                           (historical rows may still carry that).
//      notifications_list — a "reacted to your answer" row ≥50% visible
//                           for ≥500 ms (not merely loaded)
//      push_opened        — the author tapped a reaction push
//    Deliberately NOT from a background fetch that only learns a count the
//    author can't see (own ReactionBar renders nothing). Can lag the
//    reaction or never fire if the author doesn't come back.
//    RECEIPT (the actual reaction) is not a client event and stays
//    evaluable server-side from public.reactions: for the event's
//    properties->>'answer_id', min(reactions.created_at) where
//    reactions.user_id <> the author. Time-to-perception = this event's
//    created_at minus that value.
//
// State is per user id in AsyncStorage; once an account is classified as
// "not a first-timer" that is stored too, so the server check runs at most
// once per account per device. Never throws — same fire-and-forget contract
// as lib/analytics.ts.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { answers as answersApi } from "./supabase";
import { trackEvent } from "./analytics";

const KEY_PREFIX = "efred_first_answer:";

export type FirstAnswerEntryPoint = "heute" | "weekly_archive";

export interface FirstAnswerState {
  // Id of the account's first answer; null when it was classified as not a
  // first-timer on this device.
  answerId: string | null;
  reactionReported: boolean;
  // Optional so states stored before this field existed read as false.
  payoffReported?: boolean;
}

// Pure decision helpers — exported for lib/__tests__/firstAnswer.test.ts.

export function isFirstAnswer(earliestAnswerId: string | null, persistedAnswerId: string): boolean {
  return earliestAnswerId !== null && earliestAnswerId === persistedAnswerId;
}

export function shouldReportFirstReaction(
  state: FirstAnswerState | null,
  answerId: string,
  reactionCount: number
): boolean {
  return !!state && !!state.answerId && !state.reactionReported
    && state.answerId === answerId && reactionCount > 0;
}

export function shouldReportPayoffViewed(state: FirstAnswerState | null, answerId: string): boolean {
  return !!state && !!state.answerId && !state.payoffReported && state.answerId === answerId;
}

export async function getFirstAnswerState(userId: string): Promise<FirstAnswerState | null> {
  try {
    const raw = await AsyncStorage.getItem(KEY_PREFIX + userId);
    return raw ? (JSON.parse(raw) as FirstAnswerState) : null;
  } catch {
    return null;
  }
}

async function saveState(userId: string, state: FirstAnswerState): Promise<void> {
  try {
    await AsyncStorage.setItem(KEY_PREFIX + userId, JSON.stringify(state));
  } catch {
    // Best-effort — worst case the check runs again next time.
  }
}

// Serializes classification per user (two answers persisted close together
// — e.g. Heute and an archive catch-up — must not both run the check).
const inFlight = new Set<string>();

// Call once the answer row is confirmed persisted. Returns true when this
// was the account's first answer, and only then fires first_answer_completed.
export async function recordAnswerPersisted(
  userId: string,
  answerId: string,
  entryPoint: FirstAnswerEntryPoint,
  props: Record<string, unknown> = {}
): Promise<boolean> {
  if (inFlight.has(userId)) return false;
  inFlight.add(userId);
  try {
    if (await getFirstAnswerState(userId)) return false;
    const earliest = await answersApi.getOwnEarliestAnswerId();
    if (earliest === null) return false; // not readable yet — retry next time
    const first = isFirstAnswer(earliest, answerId);
    await saveState(userId, { answerId: first ? answerId : null, reactionReported: false });
    if (!first) return false;
    void trackEvent("first_answer_completed", { answer_id: answerId, entry_point: entryPoint, ...props });
    return true;
  } catch {
    return false;
  } finally {
    inFlight.delete(userId);
  }
}

// first_answer_payoff_viewed — see the header: the author SAW the payoff
// card for the first answer. other_answers_count = other real answers to
// the same question in the LOADED results window (getDailyResults: newest
// 50 + own), not only the up-to-10 rendered rows (context only).
export async function maybeReportPayoffViewed(
  userId: string,
  answerId: string,
  otherAnswersCount: number
): Promise<void> {
  const state = await getFirstAnswerState(userId);
  if (!state || !shouldReportPayoffViewed(state, answerId)) return;
  await saveState(userId, { ...state, payoffReported: true });
  void trackEvent("first_answer_payoff_viewed", { answer_id: answerId, other_answers_count: otherAnswersCount });
}

// first_answer_reaction_seen — see the header (perception, not receipt).
// Callers must only call this where the reaction is visibly on screen.
export async function maybeReportFirstReaction(
  userId: string,
  answerId: string,
  reactionCount: number,
  source: string
): Promise<void> {
  const state = await getFirstAnswerState(userId);
  if (!state || !shouldReportFirstReaction(state, answerId, reactionCount)) return;
  await saveState(userId, { ...state, reactionReported: true });
  void trackEvent("first_answer_reaction_seen", { answer_id: answerId, source });
}
