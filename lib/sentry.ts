// lib/sentry.ts
// Production crash/error monitoring (Launch Readiness P0 #1). Initialized
// once from app/_layout.tsx at module scope, before anything renders.
//
// Release/dist are deliberately NOT set here: the native SDK derives them
// from the real bundle id + app version + build number (EAS increments the
// build number remotely, see eas.json's appVersionSource), and the Sentry
// Expo plugin/metro config upload source maps against exactly those values
// + debug ids. Overriding them by hand would break that matching.
//
// What an OTA update changes is the JS bundle, not the native release — so
// the expo-updates identity (updateId/channel/runtimeVersion) goes on as
// tags instead. Without them, a regression shipped via `eas update` would
// look identical to the store binary it runs on.
//
// No-op without EXPO_PUBLIC_SENTRY_DSN and in __DEV__ (dev client / Expo
// Go), so local development never reports.
import * as Sentry from "@sentry/react-native";
import * as Updates from "expo-updates";

const DSN = process.env.EXPO_PUBLIC_SENTRY_DSN;

// Registered with expo-router's navigation container in app/_layout.tsx —
// gives every event the route it happened on, plus navigation breadcrumbs.
export const navigationIntegration = Sentry.reactNavigationIntegration();

function updatesTags(): Record<string, string> {
  // expo-updates' constants are null/undefined on web and in dev — tag
  // only what's actually known, and nothing at all where updates are off
  // (otherwise isEmbeddedLaunch=false would mislabel those as "ota").
  try {
    if (!Updates.isEnabled) return {};
    const tags: Record<string, string> = {
      update_launch: Updates.isEmbeddedLaunch ? "embedded" : "ota",
    };
    if (Updates.channel) tags.update_channel = Updates.channel;
    if (Updates.runtimeVersion) tags.runtime_version = Updates.runtimeVersion;
    if (Updates.updateId) tags.update_id = Updates.updateId;
    return tags;
  } catch {
    return {};
  }
}

export function initSentry(): void {
  Sentry.init({
    dsn: DSN,
    enabled: !!DSN && !__DEV__,
    // preview / production builds each pull their own update channel
    // (eas.json), which is also the most honest environment name.
    environment: Updates.channel || (__DEV__ ? "development" : "production"),
    sendDefaultPii: false,
    // Low on purpose — errors are always sent; only performance traces are
    // sampled, and a launch spike shouldn't burn the quota on them.
    tracesSampleRate: 0.05,
    integrations: [navigationIntegration],
    // Console output rides along as breadcrumbs by default. Plain
    // console.log/info/debug lines in this app include room codes, user ids
    // and full room-actions responses (see the Party/rooms.* logs) — keep
    // only warn/error, which are the ones that explain a failure.
    beforeBreadcrumb(breadcrumb) {
      if (breadcrumb.category === "console" && breadcrumb.level !== "warning" && breadcrumb.level !== "error") {
        return null;
      }
      return breadcrumb;
    },
  });
  Sentry.setTags(updatesTags());
}

// Signed-in user id only — no email/username (sendDefaultPii stays off).
export function setSentryUser(userId: string | null): void {
  Sentry.setUser(userId ? { id: userId } : null);
}

// For an important failure that the app already catches (and so never
// reaches the global handler) — e.g. a Party room-actions call.
export function reportError(error: unknown, context: Record<string, unknown> = {}): void {
  Sentry.captureException(error, { extra: context });
}

export { Sentry };
