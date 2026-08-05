// lib/notifications.ts
// Push + local daily-reminder notifications for retention. Two separate
// mechanisms, both only ever engaged after the player has explicitly
// opted in via the friendly pre-prompt (app/(tabs)/index.tsx's
// NotificationPrompt modal) or the Settings toggle (profile.tsx):
//
//   - Local: a standing 19:00 daily reminder. Not a single "set once and
//     forget" schedule — syncDailyReminder() re-decides on every app open
//     (see the Heute screen's daily-questions mount effect) whether it
//     should currently be active, based on whether today's 3 daily
//     questions are already answered. Works with zero server involvement.
//   - Push: registers this device's Expo push token to
//     supabase/sql/push_tokens.sql via lib/supabase.ts's
//     pushTokens.register(), for a future server-side job to send actual
//     pushes — nothing in this client sends one.

import * as Notifications from "expo-notifications";
import * as Device from "expo-device";
import Constants from "expo-constants";
import { Platform } from "react-native";
import { translations, type Lang } from "./i18n";
import { pushTokens } from "./supabase";
import { useNotificationStore } from "../store";

const REMINDER_HOUR = 19;
const REMINDER_MINUTE = 0;

// Cancels only the reminder THIS app previously scheduled (by the stored
// identifier) — never Notifications.cancelAllScheduledNotificationsAsync,
// which would also wipe the unrelated Cliffhanger "remind me at midnight"
// notification (app/(tabs)/index.tsx's CliffhangerCard).
async function cancelScheduledReminder(): Promise<void> {
  const id = useNotificationStore.getState().scheduledReminderId;
  if (!id) return;
  try {
    await Notifications.cancelScheduledNotificationAsync(id);
  } catch {
    // Already fired or already cancelled — nothing left to clean up.
  }
  useNotificationStore.getState().setScheduledReminderId(null);
}

async function scheduleReminder(lang: Lang): Promise<void> {
  await cancelScheduledReminder();
  // expo-notifications has no scheduling implementation on web at all —
  // NotificationScheduler's web fallback is a stub with no
  // scheduleNotificationAsync method, so calling it throws
  // UnavailabilityError every time (confirmed 2026-07-21 debugging
  // "reminder never arrives" while testing in a browser). This isn't a bug
  // to fix here — browsers have no equivalent of an OS-level "wake up and
  // fire at a fixed wall-clock time" scheduler the way scheduleReminder
  // relies on; real web push would need a service worker + VAPID keys
  // (app.json's notification.vapidPublicKey/serviceWorkerPath, neither
  // configured here) and is a different feature entirely. Same
  // Platform.OS==="web" early-return pattern as lib/haptics.ts's
  // safeImpact/safeNotification — deliberate no-op, not a caught error.
  if (Platform.OS === "web") {
    console.log("[notifications] scheduleReminder: skipped on web (expo-notifications scheduling is native-only) — will work in a native EAS/dev-client build");
    return;
  }
  const t = translations[lang];
  const trigger: Notifications.CalendarTriggerInput = {
    type: Notifications.SchedulableTriggerInputTypes.CALENDAR,
    hour: REMINDER_HOUR,
    minute: REMINDER_MINUTE,
    repeats: true,
  };
  const id = await Notifications.scheduleNotificationAsync({
    content: { title: "efred", body: t.notifications.dailyReminderBody },
    trigger,
  });
  useNotificationStore.getState().setScheduledReminderId(id);

  // Debug instrumentation (2026-07-21): confirms the schedule call actually
  // returned an identifier and shows exactly when the OS thinks it'll next
  // fire — getNextTriggerDateAsync resolving to null here (rather than a
  // sane ~19:00 timestamp) would mean the trigger itself is malformed, not
  // a permissions/environment issue.
  try {
    const nextTriggerMs = await Notifications.getNextTriggerDateAsync(trigger);
    console.log(
      `[notifications] scheduled reminder id=${id} trigger=`,
      trigger,
      `nextFire=${nextTriggerMs ? new Date(nextTriggerMs).toString() : "null (trigger did not resolve to a date)"}`
    );
  } catch (err) {
    console.log(`[notifications] scheduled reminder id=${id}, but getNextTriggerDateAsync failed:`, err);
  }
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
  if (!enabled || allAnsweredToday) {
    await cancelScheduledReminder();
    return;
  }
  await scheduleReminder(lang);
}

// Settings toggle (profile.tsx) entry point — assumes permission is
// already granted (the toggle only ever turns on after
// requestPermissionAndEnable succeeds once).
export async function setDailyReminderEnabled(enabled: boolean, lang: Lang): Promise<void> {
  console.log(`[notifications] setDailyReminderEnabled(${enabled}) — persisting to useNotificationStore`);
  useNotificationStore.getState().setDailyReminderEnabled(enabled);
  if (enabled) await scheduleReminder(lang);
  else await cancelScheduledReminder();
}

// The real OS permission dialog + push-token registration. Called from
// two places: the one-time post-first-answer pre-prompt's "Ja" button,
// and the Settings toggle being switched on directly (a returning player
// who tapped "Später" the first time). Returns whether permission ended
// up granted, so callers can show a "disabled in system settings" message
// on false instead of leaving the toggle silently stuck off.
export async function requestPermissionAndEnable(lang: Lang): Promise<boolean> {
  const existing = await Notifications.getPermissionsAsync();
  console.log(`[notifications] getPermissionsAsync -> status=${existing.status} canAskAgain=${existing.canAskAgain}`);
  let granted = existing.status === "granted";
  if (!granted) {
    const requested = await Notifications.requestPermissionsAsync();
    console.log(`[notifications] requestPermissionsAsync -> status=${requested.status} canAskAgain=${requested.canAskAgain}`);
    granted = requested.status === "granted";
  }
  if (!granted) {
    console.log("[notifications] permission NOT granted — reminder will not be scheduled");
    return false;
  }

  await setDailyReminderEnabled(true, lang);

  // Best-effort and physical-device-only — simulators/emulators can't
  // produce a real Expo push token, and a failure here should never
  // block the local reminder (already enabled above) from working.
  // Skipped outright on web: expo-device's Device.isDevice is always true
  // there (it can't distinguish "real device" from "browser tab"), so the
  // `if (Device.isDevice)` guard alone wouldn't stop this from running —
  // and it would always throw anyway, since real web push needs
  // notification.vapidPublicKey/serviceWorkerPath in app.json (not
  // configured here) plus a service worker, a separate feature from what
  // this app currently has.
  if (Platform.OS === "web") {
    console.log("[notifications] push token registration: skipped on web (would need notification.vapidPublicKey + serviceWorkerPath in app.json for real web push)");
  } else {
    try {
      if (Device.isDevice) {
        const projectId = (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId;
        const { data: token } = await Notifications.getExpoPushTokenAsync(
          projectId ? { projectId } : undefined
        );
        if (token) await pushTokens.register(token, Platform.OS);
      }
    } catch (err) {
      console.error("[notifications] push token registration failed:", err);
    }
  }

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
