// lib/notifications.ts
// Push + local daily-reminder notifications for retention. Two separate
// mechanisms, both only ever engaged after the player has explicitly
// opted in via the friendly pre-prompt (app/(tabs)/index.tsx's
// NotificationPrompt modal) or the Settings toggle (profile.tsx):
//
//   - Local: a 19:00 daily reminder for the next days (one-shot slots,
//     today's left out once every card is answered) plus a 21:30 "streak
//     ends at midnight" warning — both re-planned on every app open (the
//     Heute screen's daily-questions mount effect) and after an answer.
//     Rules in lib/reminderPlan.ts. Works with zero server involvement.
//   - Push: registers this device's Expo push token to
//     supabase/sql/push_tokens.sql via lib/supabase.ts's
//     pushTokens.register(), for a future server-side job to send actual
//     pushes — nothing in this client sends one.

import * as Notifications from "expo-notifications";
import * as Device from "expo-device";
import Constants from "expo-constants";
import { Platform } from "react-native";
import { translations, type Lang } from "./i18n";
import { pushTokens, pushRegistrationLog } from "./supabase";
import { useNotificationStore, useProgressStore } from "../store";
import { trackEvent } from "./analytics";
import { planDailyReminders, planStreakGuard, localDayKey } from "./reminderPlan";

// Coerces any thrown value into a loggable string for
// push_registration_log.error_text — errors from native modules aren't
// always real Error instances (some expo-notifications native rejections
// are plain strings/objects), so `.message` alone can't be trusted.
function errText(err: unknown): string {
  if (err instanceof Error) return err.message;
  try {
    return JSON.stringify(err);
  } catch {
    return String(err);
  }
}

// The standing reminder used to be ONE repeating 19:00 trigger. It's now a
// window of one-shot reminders (lib/reminderPlan.ts planDailyReminders),
// each with a fixed identifier, so today's slot can be left out without
// losing tomorrow's. The old repeating trigger's id (scheduledReminderId)
// is still cancelled once, for installs updating from the old version.
const DAILY_ID_PREFIX = "efred-daily-";
const STREAK_GUARD_ID = "efred-streak-guard";

// Cancels only reminders THIS app scheduled for the daily window (by their
// identifiers) — never Notifications.cancelAllScheduledNotificationsAsync,
// which would also wipe the unrelated Cliffhanger "remind me at midnight"
// notification (app/(tabs)/index.tsx's CliffhangerCard).
async function cancelScheduledReminder(): Promise<void> {
  const id = useNotificationStore.getState().scheduledReminderId;
  if (id) {
    try {
      await Notifications.cancelScheduledNotificationAsync(id);
    } catch {
      // Already fired or already cancelled — nothing left to clean up.
    }
    useNotificationStore.getState().setScheduledReminderId(null);
  }
  if (Platform.OS === "web") return;
  try {
    const all = await Notifications.getAllScheduledNotificationsAsync();
    await Promise.all(
      all
        .filter((n) => n.identifier.startsWith(DAILY_ID_PREFIX))
        .map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier).catch(() => {}))
    );
  } catch {
    // Listing isn't available — the fixed identifiers below still replace
    // their own slots when rescheduled.
  }
}

async function scheduleReminder(lang: Lang, allAnsweredToday: boolean = false): Promise<void> {
  await cancelScheduledReminder();
  // expo-notifications has no scheduling implementation on web at all —
  // NotificationScheduler's web fallback is a stub with no
  // scheduleNotificationAsync method, so calling it throws
  // UnavailabilityError every time. Browsers have no OS-level "fire at a
  // fixed wall-clock time" scheduler; real web push would need a service
  // worker + VAPID keys. Deliberate no-op, not a caught error.
  if (Platform.OS === "web") {
    console.log("[notifications] scheduleReminder: skipped on web (expo-notifications scheduling is native-only) — will work in a native EAS/dev-client build");
    return;
  }
  const t = translations[lang];
  const slots = planDailyReminders(new Date(), allAnsweredToday);
  for (const date of slots) {
    await Notifications.scheduleNotificationAsync({
      identifier: DAILY_ID_PREFIX + localDayKey(date),
      content: { title: "efred", body: t.notifications.dailyReminderBody },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date },
    });
  }
  console.log(`[notifications] daily reminders scheduled: ${slots.map(localDayKey).join(", ") || "none"}`);
}

async function cancelStreakGuard(): Promise<void> {
  if (Platform.OS === "web") return;
  try {
    await Notifications.cancelScheduledNotificationAsync(STREAK_GUARD_ID);
  } catch {
    // Nothing scheduled — fine.
  }
}

// Baustein 5 — "your streak ends at midnight" at 21:30 on the day it would
// break (rules: lib/reminderPlan.ts planStreakGuard). Same opt-in as the
// daily reminder. Re-planned on every app open and right after an answer,
// so answering today moves the warning to tomorrow evening.
export async function syncStreakGuard(lang: Lang): Promise<void> {
  await cancelStreakGuard();
  if (Platform.OS === "web") return;
  if (!useNotificationStore.getState().dailyReminderEnabled) return;
  const { streakDays, streakLastDate } = useProgressStore.getState();
  const plan = planStreakGuard(streakDays, streakLastDate, new Date());
  if (!plan) return;
  try {
    await Notifications.scheduleNotificationAsync({
      identifier: STREAK_GUARD_ID,
      content: { title: "efred", body: translations[lang].notifications.streakGuardBody(plan.days) },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: plan.fireAt },
    });
  } catch (err) {
    console.log("[notifications] streak guard not scheduled:", err);
  }
}

// Phase 12 — CliffhangerCard's "remind me at midnight" notification
// (app/(tabs)/index.tsx), moved here to reuse the exact same stored-
// identifier dedup pattern as scheduleReminder/cancelScheduledReminder
// above, instead of the component scheduling it directly with no
// persistence. That was the actual bug: CliffhangerCard's `reminderOn`
// was local component state, reset on every remount (new day, app
// restart) — a returning player who'd already enabled it saw the button
// back at "off," and tapping it again scheduled a second, functionally
// identical `repeats: true` daily notification alongside the first,
// since nothing ever checked whether one was already active. Kept as its
// own stored identifier (scheduledCliffhangerReminderId, store/index.ts)
// rather than sharing scheduledReminderId — cancelling/rescheduling the
// standing 19:00 reminder must never touch this one.
//
// No `data` payload on the scheduled content, same as scheduleReminder
// above — Phase 11's notification-tap router (app/_layout.tsx) already
// treats any notification with no recognized `data.type` as "open
// Heute," which is exactly where this should land, so there is nothing
// to add here for that to keep working.
export async function scheduleCliffhangerReminder(body: string): Promise<boolean> {
  if (useNotificationStore.getState().scheduledCliffhangerReminderId) return true;
  // Same web limitation as scheduleReminder above — no scheduling
  // implementation exists there at all.
  if (Platform.OS === "web") return false;
  try {
    const existing = await Notifications.getPermissionsAsync();
    let granted = existing.status === "granted";
    if (!granted) {
      const requested = await Notifications.requestPermissionsAsync();
      granted = requested.status === "granted";
    }
    if (!granted) return false;
    const id = await Notifications.scheduleNotificationAsync({
      content: { title: "efred", body },
      trigger: { hour: 0, minute: 5, repeats: true } as Notifications.NotificationTriggerInput,
    });
    useNotificationStore.getState().setScheduledCliffhangerReminderId(id);
    return true;
  } catch {
    // Scheduling isn't supported on every platform — fail quietly, same
    // as the try/catch this replaces in CliffhangerCard itself.
    return false;
  }
}

// CliffhangerCard's own mount-time read — lets its button reflect a
// reminder already scheduled from an earlier day/session instead of
// always defaulting to "off" (the actual symptom of the bug this phase
// fixes). Synchronous: scheduledCliffhangerReminderId is already
// persisted, rehydrated Zustand state by the time CliffhangerCard mounts
// (same store already relied on elsewhere for hasPromptedNotifications).
export function isCliffhangerReminderScheduled(): boolean {
  return useNotificationStore.getState().scheduledCliffhangerReminderId !== null;
}

// Called on every app open (the Heute screen's daily-questions mount
// effect, right after it knows whether today's 3 are already answered) —
// re-decides whether the standing reminder should be active right now.
// Skipping "today" this way (cancel now, re-schedule next app open once
// it's a fresh day with fresh unanswered questions) is simpler and safer
// than trying to make a single OS-level trigger conditional, which
// expo-notifications has no primitive for.
export async function syncDailyReminder(lang: Lang, allAnsweredToday: boolean): Promise<void> {
  const enabled = useNotificationStore.getState().dailyReminderEnabled;
  console.log(`[notifications] syncDailyReminder: enabled=${enabled} allAnsweredToday=${allAnsweredToday}`);
  if (!enabled) {
    await cancelScheduledReminder();
    await cancelStreakGuard();
    return;
  }
  await scheduleReminder(lang, allAnsweredToday);
  await syncStreakGuard(lang);
}

// Settings toggle (profile.tsx) entry point — assumes permission is
// already granted (the toggle only ever turns on after
// requestPermissionAndEnable succeeds once).
export async function setDailyReminderEnabled(enabled: boolean, lang: Lang): Promise<void> {
  console.log(`[notifications] setDailyReminderEnabled(${enabled}) — persisting to useNotificationStore`);
  useNotificationStore.getState().setDailyReminderEnabled(enabled);
  if (enabled) {
    await scheduleReminder(lang);
    await syncStreakGuard(lang);
  } else {
    await cancelScheduledReminder();
    await cancelStreakGuard();
  }
}

// The real OS permission dialog + push-token registration. Called from
// two places: the one-time post-first-answer pre-prompt's "Ja" button,
// and the Settings toggle being switched on directly (a returning player
// who tapped "Später" the first time). Returns whether permission ended
// up granted, so callers can show a "disabled in system settings" message
// on false instead of leaving the toggle silently stuck off.
// Shared by requestPermissionAndEnable (right after a fresh permission
// grant) and maybeRetryPushTokenRegistration below (a silent retry for an
// account that was already granted but still has no push_tokens row) — the
// actual getExpoPushTokenAsync + DB-write attempt, with its outcome always
// logged. Split into two try/catches (rather than one around both calls)
// so a failure records which specific step broke — getExpoPushTokenAsync
// itself throwing (bad APNs registration, timing, network) is a very
// different problem from a successful token hitting a DB write failure,
// and collapsing them into one catch was exactly how this failure mode
// stayed invisible in production before.
async function attemptPushTokenRegistration(): Promise<void> {
  // Skipped outright on web: expo-device's Device.isDevice is always true
  // there (it can't distinguish "real device" from "browser tab"), so the
  // `if (Device.isDevice)` guard alone wouldn't stop this from running —
  // and it would always throw anyway, since real web push needs
  // notification.vapidPublicKey/serviceWorkerPath in app.json (not
  // configured here) plus a service worker, a separate feature from what
  // this app currently has.
  if (Platform.OS === "web") {
    console.log("[notifications] push token registration: skipped on web (would need notification.vapidPublicKey + serviceWorkerPath in app.json for real web push)");
    await pushRegistrationLog.record("unsupported_platform", Platform.OS, "web platform — no push token support");
    return;
  }
  if (!Device.isDevice) {
    console.log("[notifications] push token registration: skipped (simulator/emulator, not a physical device)");
    await pushRegistrationLog.record("unsupported_platform", Platform.OS, "not a physical device (simulator/emulator)");
    return;
  }
  const projectId = (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId;
  let token: string | undefined;
  try {
    const result = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined);
    token = result.data;
  } catch (err) {
    console.error("[notifications] getExpoPushTokenAsync failed:", err);
    await pushRegistrationLog.record("token_call_threw", Platform.OS, errText(err));
    return;
  }
  if (!token) return;
  try {
    const saved = await pushTokens.register(token, Platform.OS);
    // register() returns false (no throw) when there's no session to
    // write against — logging "saved" here would be exactly the kind of
    // green-but-wrong row this table exists to catch (see register()'s
    // own comment in lib/supabase.ts).
    await pushRegistrationLog.record(
      saved ? "granted_token_saved" : "db_write_failed",
      Platform.OS,
      saved ? null : "no session at write time"
    );
  } catch (err) {
    console.error("[notifications] push token DB write failed:", err);
    await pushRegistrationLog.record("db_write_failed", Platform.OS, errText(err));
  }
}

// source: where the opt-in came from ("first_answer_prompt", "settings") —
// analytics only (push_permission_result, Baustein 2).
export async function requestPermissionAndEnable(lang: Lang, source: string = "unknown"): Promise<boolean> {
  const existing = await Notifications.getPermissionsAsync();
  console.log(`[notifications] getPermissionsAsync -> status=${existing.status} canAskAgain=${existing.canAskAgain}`);
  let granted = existing.status === "granted";
  // Full before/after context for the log row below — on iOS, asking again
  // after an existing 'denied' just replays 'denied' immediately with no
  // dialog shown, so status alone can't tell "declined just now" from
  // "already declined weeks ago in Settings" apart; canAskAgain can.
  let requestedStatus: Notifications.PermissionStatus | null = null;
  let canAskAgain = existing.canAskAgain;
  if (!granted) {
    const requested = await Notifications.requestPermissionsAsync();
    console.log(`[notifications] requestPermissionsAsync -> status=${requested.status} canAskAgain=${requested.canAskAgain}`);
    granted = requested.status === "granted";
    requestedStatus = requested.status;
    canAskAgain = requested.canAskAgain;
  }
  if (!granted) {
    console.log("[notifications] permission NOT granted — reminder will not be scheduled");
    // 'undetermined' after actually being asked (rare — mainly an OS
    // dialog interrupted by backgrounding) means no explicit choice was
    // made, distinct from 'denied', an explicit "don't allow". Either way,
    // the full existing/requested/canAskAgain triple goes into error_text
    // so "declined just now" vs. "already declined earlier" stays
    // distinguishable from the admin panel instead of collapsing into two
    // outcome labels with no detail behind them.
    const detail = `existing=${existing.status} requested=${requestedStatus ?? "not_asked"} canAskAgain=${canAskAgain}`;
    await pushRegistrationLog.record(
      requestedStatus === "undetermined" ? "permission_dismissed" : "permission_denied",
      Platform.OS,
      detail
    );
    void trackEvent("push_permission_result", { granted: false, source, asked: requestedStatus !== null, platform: Platform.OS });
    return false;
  }
  void trackEvent("push_permission_result", { granted: true, source, asked: requestedStatus !== null, platform: Platform.OS });

  await setDailyReminderEnabled(true, lang);
  await attemptPushTokenRegistration();

  return true;
}

// Silent retry for an account that already granted OS permission at some
// point but still has zero rows in push_tokens — the getExpoPushTokenAsync-
// threw / DB-write-failed population the investigation flagged as
// currently invisible and currently un-retried (requestPermissionAndEnable
// only ever runs from the two explicit opt-in taps, so a transient failure
// there was permanent for that install). No modal, no interruption: since
// permission is already granted there's no dialog left to show, so this
// just re-attempts the token fetch + write on a later app open in case the
// earlier failure was transient (network blip, APNs not yet ready right
// after the permission grant). Every attempt logs its own outcome via
// attemptPushTokenRegistration, so a *repeated* failure stays visible in
// the admin panel too, not just the first one. Deliberately unthrottled —
// it's a no-op the moment a token exists, so there's nothing to nag about.
export async function maybeRetryPushTokenRegistration(): Promise<void> {
  if (Platform.OS === "web") return;
  try {
    const { status } = await Notifications.getPermissionsAsync();
    if (status !== "granted") return;
    if (await pushTokens.hasRegisteredToken()) return;
    await attemptPushTokenRegistration();
  } catch (err) {
    console.warn("[notifications] maybeRetryPushTokenRegistration failed:", err);
  }
}

// Stable-enough key for "has this build already shown the re-enable
// nudge" — nativeBuildVersion (the real CFBundleVersion/versionCode,
// auto-incremented per EAS build) rather than app.json's coarse
// "version": "1.0.0", which stays flat across many builds and would only
// ever let the nudge fire once for this app's entire App Store lifetime.
function currentAppBuildKey(): string {
  const key = String(Constants.nativeBuildVersion ?? Constants.expoConfig?.version ?? "unknown");
  // nativeBuildVersion should read the real per-build number (e.g. "9",
  // "10" — this project's appVersionSource is "remote" per eas.json, so
  // it's not in app.json at all, only in the native Info.plist at
  // runtime). Logged once per call so a fallback to the flat "1.0.0"
  // app.json version (which would silently defeat the once-per-build
  // throttle below) is visible rather than assumed.
  console.log(`[notifications] currentAppBuildKey -> ${key}`);
  return key;
}

// Ground-truth check for whether to re-show the notification pre-prompt to
// a RETURNING player — see app/(tabs)/index.tsx's maybeShowReEnablePrompt.
// The original one-shot trigger keys on local AsyncStorage answer history
// (wasFirstEverAnswer), which never resets on an app *update* — only on
// logout — so every tester who was already using the app before push
// notifications shipped (or who simply already had ≥1 local answer by
// then) can never see it again. This checks real state instead: has the
// OS never actually been asked (`undetermined` — if already denied, our
// own modal can't get a different answer by asking again), and does this
// account genuinely have zero rows in push_tokens (not a local flag).
// `totalAnswers` is passed in from the DB-synced user profile
// (useAuthStore's user.total_answers, hydrated server-side in
// app/_layout.tsx) rather than local answerHistory, specifically so this
// check can't be fooled by the same local-storage gap it exists to work
// around. Gated to at most once per app build (not per app open) via
// useNotificationStore's reEnablePromptShownForVersion, and to players
// with real engagement (totalAnswers > 0) so it still never interrupts a
// brand-new player before their first answer — that moment is already
// covered by the original trigger.
export async function shouldShowReEnablePrompt(totalAnswers: number): Promise<boolean> {
  if (totalAnswers <= 0) return false;
  if (Platform.OS === "web") return false; // no OS permission model to check
  const buildKey = currentAppBuildKey();
  if (useNotificationStore.getState().reEnablePromptShownForVersion === buildKey) return false;
  try {
    const { status } = await Notifications.getPermissionsAsync();
    if (status !== "undetermined") return false;
    const alreadyRegistered = await pushTokens.hasRegisteredToken();
    if (alreadyRegistered) return false;
  } catch (err) {
    console.warn("[notifications] shouldShowReEnablePrompt check failed:", err);
    return false;
  }
  useNotificationStore.getState().setReEnablePromptShownForVersion(buildKey);
  return true;
}

// Fire-and-forget local notification for a single Zeitkapsel (Time
// Capsule) entry, scheduled the moment the entry is sealed — see
// components/TimeCapsuleCard.tsx's write flow and
// supabase/sql/time_capsule.sql's sealed_until (created_at + 6 months).
// Unlike the standing daily reminder above, this is a one-off trigger
// with no stored identifier: nothing in this app currently lets a player
// cancel or re-seal a capsule early, so there's nothing to cancel it
// against later. expo-notifications' bare `{ date }` trigger form (no
// `type: SchedulableTriggerInputTypes.DATE` discriminator — that enum
// isn't present in this project's installed expo-notifications 0.28.19)
// is what scheduleReminder's own repeating trigger above already relies
// on being accepted loosely-typed, so this follows the same cast.
export async function scheduleTimeCapsuleNotification(sealedUntil: Date, lang: Lang): Promise<void> {
  // Same reasoning as scheduleReminder's web guard above — expo-notifications
  // has no scheduling implementation on web at all.
  if (Platform.OS === "web") {
    console.log("[notifications] scheduleTimeCapsuleNotification: skipped on web (expo-notifications scheduling is native-only)");
    return;
  }
  const t = translations[lang];
  try {
    const trigger = { date: sealedUntil } as Notifications.NotificationTriggerInput;
    const id = await Notifications.scheduleNotificationAsync({
      content: { title: "efred", body: t.notifications.timeCapsuleReadyBody },
      trigger,
    });
    console.log(`[notifications] scheduled time capsule reveal id=${id} for ${sealedUntil.toString()}`);
  } catch (err) {
    // Best-effort — the capsule itself is already sealed server-side
    // regardless of whether the local reminder could be scheduled.
    console.error("[notifications] scheduleTimeCapsuleNotification failed:", err);
  }
}
