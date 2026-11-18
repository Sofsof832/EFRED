// lib/analytics.ts
// EFRED Phase 2 — minimal, dependency-free internal analytics event log.
// The data foundation described in EFRED_PHASE_1_SOCIAL_BLUEPRINT.md
// §10/§11 — deliberately NOT a third-party SDK (no PostHog etc. yet;
// that document's own recommended order is to build this internal
// foundation first, then evaluate a real analytics product once there's
// something to compare it against). See supabase/sql/analytics_events.sql
// for the table this writes to.
//
// Every call is fire-and-forget: a failed analytics write must never
// surface to the user or block whatever action triggered it — same
// non-throwing contract as lib/supabase.ts's engagement.notifyFollow.

import { supabase } from "./supabase";
import { useAuthStore } from "../store";

// The ten events EFRED Phase 2 originally defined, plus
// daily_question_opened (Phase 6 P0 — Heute has no other event on this
// list, since Phase 2's instrumentation was Feed-tab-only) and
// onboarding_completed (Phase 6 P1). follow_created and profile_opened
// are now wired from their P1-identified entry points (lib/follow.ts,
// search/followers/party-scoreboard navigation) — see that phase's
// report for exactly which. reaction_added and comment_created still
// live in components/lib files no phase has touched.
//
// Phase 9 — daily_question_skipped and daily_answer_blocked_signup: the
// funnel-exit reasons the Phase 6 audit found daily_question_opened alone
// couldn't distinguish from silent abandonment (both fired from
// app/(tabs)/index.tsx — handleSkipQuestion/handleNextDaily for the
// former, submitAnswer for the latter). daily_answer_blocked_signup's
// block_reason is always "explicit_submit" since Block 2B: timer expiry no
// longer submits (lib/dailyTimer.ts), so the old "timer_expiry" value is no
// longer emitted (historical rows may still carry it).
export type AnalyticsEventName =
  | "session_started"
  | "feed_opened"
  | "feed_item_viewed"
  | "feed_item_skipped"
  | "answer_opened"
  | "reaction_added"
  | "comment_created"
  | "profile_opened"
  | "follow_created"
  | "share_created"
  | "daily_question_opened"
  | "daily_question_skipped"
  | "daily_answer_blocked_signup"
  | "onboarding_completed"
  // Phase 10 P1 — the Feed-side "you have an unanswered Daily Question"
  // banner (app/(tabs)/feed.tsx). viewed fires once per mount the moment
  // the banner is determined to apply (not per render); clicked fires on
  // the tap itself.
  | "daily_question_cta_viewed"
  | "daily_question_cta_clicked"
  // Strategic realignment Block 1 — first answer → social payoff. All
  // three fire at most once per account per device, only from
  // lib/firstAnswer.ts (exact definitions there). Names say what the
  // client can observe: payoff_viewed = the AUTHOR saw the "it's live"
  // card (not proof others saw the answer — real exposure comes from
  // viewers' feed_item_viewed rows), reaction_seen = the author was SHOWN a
  // reaction (Heute own-answer card measurably in view / visible
  // notification row / opened push); the actual reaction stays evaluable
  // from public.reactions.created_at.
  // Block 2A — Heute answer funnel, all from lib/dailyFunnel.ts (exact
  // definitions + dedupe there): started (first keystroke or starter chip
  // of a round), timer_expired (with `empty`, `is_guest`; nothing is sent
  // on expiry since Block 2B), submitted (row persisted; trigger always
  // "manual" since Block 2B, plus `after_timer_expired`; older rows may
  // carry trigger "timer" from the removed auto-submit). Same base
  // properties as daily_question_opened.
  | "daily_answer_started"
  | "daily_answer_submitted"
  | "daily_answer_timer_expired"
  | "first_answer_completed"
  | "first_answer_payoff_viewed"
  | "first_answer_reaction_seen"
  // Party → Daily handoff — all from lib/partyAnalytics.ts (guards and
  // dedupe scope there). party_completed: user finished a room (reached
  // "ended" after seeing it live), all five modes, property `mode`.
  // party_connection_created: user newly followed ≥1 co-player in that
  // room — only after a real new follow. Both deduped per (user, room) on
  // this device only, not globally. Individual follows are follow_created
  // (lib/follow.ts followUserTracked, one per successful follow mutation).
  | "party_completed"
  | "party_to_daily_cta_viewed"
  | "party_to_daily_cta_clicked"
  | "party_connection_created"
  // Product analysis, Baustein 2 — the signup and push funnels had no
  // events. signup_submitted: the signup form was sent (property
  // has_answer_draft = a guest answer is waiting). signup_blocked_age: the
  // age check turned the signup away (no birth year is sent). signup_completed:
  // the account exists; email_confirmation_required says whether the player
  // now has to open the confirmation mail first. push_permission_result:
  // answer to the OS permission dialog (granted, source).
  | "signup_submitted"
  | "signup_blocked_age"
  | "signup_completed"
  | "push_permission_result"
  // Lobby "invite" share sheet (lib/share.ts shareRoomInvite): mode, room_id,
  // action (see there for what the OS reports per platform).
  | "room_invite_shared"
  // An invite link was opened (app/join/[code].tsx): mode, found, signed_in.
  | "room_link_opened"
  // A creator stage (app/stage/[code].tsx): stage_link_opened (found,
  // signed_in), stage_answer_sent (as_guest).
  | "stage_link_opened"
  | "stage_answer_sent"
  // Language filter chips on a question's answers (app/question/[id].tsx):
  // filter, own, screen.
  | "answer_language_filter"
  // EFRED Plus + ads: paywall (source), purchase (package, ok/cancelled),
  // look saved, ad shown (format), rewarded result.
  | "plus_paywall_opened"
  | "plus_purchase_result"
  | "plus_restore_result"
  | "plus_look_saved"
  | "plus_stats_opened"
  | "ad_interstitial_shown"
  | "ad_rewarded_result";

// RFC-4122-v4-shaped id, good enough for a client-side correlation id —
// this is not a security token, so Math.random is fine and avoids
// adding a crypto dependency (expo-crypto isn't installed in this
// project; see the phase brief's "do not add third-party analytics yet"
// framing, which this reads as "keep this dependency-free too").
function generateSessionId(): string {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

// One id per app process lifetime (module-scope singleton) — regenerates
// on a cold restart, stays the same across navigation/tab switches
// within one run. Deliberately not persisted to AsyncStorage or tied to
// AppState foreground/background transitions: a real session boundary
// needs app/_layout.tsx (out of scope for this phase — see the phase
// report), and adding that tracking now, before any real usage data
// exists to justify the extra complexity, is exactly what "do not
// over-engineer" rules out here.
let sessionId: string | null = null;
function getSessionId(): string {
  if (!sessionId) {
    sessionId = generateSessionId();
    // Fire once, the moment a session id is first minted. By the time
    // this runs, `sessionId` above is already set, so the nested
    // trackEvent -> getSessionId call below returns it immediately
    // rather than recursing.
    void trackEvent("session_started", {});
  }
  return sessionId;
}

// Phase 6 P0 — lets a caller (app/_layout.tsx, at true app-launch time)
// trigger the session bootstrap above explicitly, instead of it only
// ever happening lazily whenever the first unrelated trackEvent call
// happens to occur (previously: only once Feed was visited). This is
// NOT a second session concept — it's the exact same module-scope
// `sessionId` singleton and the exact same session_started firing logic
// in getSessionId above, just given an earlier, reliable trigger point.
// Calling this (or calling trackEvent, or calling it again) any number
// of times after the first is a no-op: getSessionId's own `if
// (!sessionId)` guard is what actually prevents a duplicate
// session_started, not anything caller-side — so this is safe to call
// from a mount effect even under React StrictMode's double-invoke.
export function ensureSessionStarted(): void {
  getSessionId();
}

// Fire-and-forget: never throws, never awaited by callers. Degrades to
// "no analytics" (a console warning, nothing user-visible) if
// analytics_events.sql hasn't been run yet or the insert fails for any
// other reason.
// opts.userId: for the moment right after signup, when the auth session
// already exists but useAuthStore.user isn't loaded yet — the insert policy
// requires user_id = auth.uid() as soon as a session exists.
export async function trackEvent(
  name: AnalyticsEventName,
  properties: Record<string, unknown> = {},
  opts?: { userId?: string | null }
): Promise<void> {
  try {
    const userId = opts?.userId !== undefined ? opts.userId : useAuthStore.getState().user?.id ?? null;
    // analytics_events isn't in the generated Database type yet (no
    // regeneration has run since this phase's SQL) — same `as any`
    // pattern lib/supabase.ts already uses for RPCs/tables added after
    // the last types regeneration (see e.g. admin.getAdminStats).
    const { error } = await (supabase as any).from("analytics_events").insert({
      user_id: userId,
      session_id: getSessionId(),
      event_name: name,
      properties,
    });
    if (error) console.warn("[analytics] insert failed (non-fatal):", name, error);
  } catch (err) {
    console.warn("[analytics] trackEvent threw (non-fatal):", name, err);
  }
}
