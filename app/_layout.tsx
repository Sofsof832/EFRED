import "react-native-url-polyfill/auto";
import { Component, useEffect, useRef, useState, type ReactNode } from "react";
import { Platform, ScrollView, Text, View } from "react-native";
import { Stack, useRouter, useNavigationContainerRef, usePathname } from "expo-router";
import { SafeAreaProvider } from "react-native-safe-area-context";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Notifications from "expo-notifications";
import * as Linking from "expo-linking";
import { Audio } from "expo-av";
import { Colors } from "../constants/design";
import { ONBOARDED_KEY } from "./onboarding";
import { isDeepLinkedPath } from "../lib/links";
import { usePlusBootstrap } from "../lib/usePlus";
import { GetAppBanner } from "../components/GetAppBanner";
import { supabase, auth, calibrateServerClock } from "../lib/supabase";
import { useAuthStore, useProgressStore, type User } from "../store";
import { recoveryLink } from "../lib/recoveryLink";
import { TutorialOverlay } from "../components/TutorialOverlay";
import { ensureSessionStarted } from "../lib/analytics";
import { maybeReportFirstReaction } from "../lib/firstAnswer";
import { Sentry, initSentry, navigationIntegration, setSentryUser } from "../lib/sentry";

// Launch Readiness P0 #1 — before anything else can throw. No-op without
// EXPO_PUBLIC_SENTRY_DSN or in __DEV__ (see lib/sentry.ts).
initSentry();

// Bug #7 fix — calibrate device clock vs. server clock once at startup
// so all game timers compute elapsed time against the same reference.
calibrateServerClock();

// Module-level, not inline on <Stack> below — kept as general hygiene
// (avoids a fresh screenOptions object per RootLayout render). NOTE: this
// was tried as a fix for the web "Maximum update depth exceeded" crash
// (inside @react-navigation/core's PreventRemoveProvider) and did NOT fix
// it. Root-caused 2026-08-23: the crash reproduces with a bare <Tabs />
// (app/(tabs)/_layout.tsx reduced to zero app code, no screenOptions, no
// screens) nested inside this root <Stack /> — so it's an upstream
// incompatibility between @react-navigation/bottom-tabs and native-stack
// on react-native-web at the versions this app pins (core 7.21.13, native
// 7.3.17, native-stack 7.18.9, bottom-tabs 7.18.17 — confirmed still
// crashes at these latest-patch versions too), not anything in this
// codebase. /onboarding never crashed because it has no nested navigator;
// every route under (tabs) does because <Tabs> is nested inside this
// <Stack>. Has zero dependencies (Colors.bg is a static import), so a
// plain module constant is correct — no useMemo needed.
const SCREEN_OPTIONS = { headerShown: false, contentStyle: { backgroundColor: Colors.bg } } as const;

// Was missing entirely (found 2026-07-21 debugging "notifications aren't
// being received"): without a handler, iOS in particular gives no banner/
// sound/badge for a notification that fires while the app is in the
// foreground — it just silently delivers to Notification Center, which
// reads as "nothing happened" to anyone testing with the app open. Module
// scope (not inside the component) so it's registered before anything
// else mounts, exactly once per app process, per Expo's own docs.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

// Android 8+ shows a notification only through a channel, and Android 13+
// does not even show the permission dialog before one exists — without it
// the opt-in could end as "denied" with no dialog, so no push token was
// ever saved. notify-engagement sends to channelId "default". Module scope:
// created before any permission request can run.
if (Platform.OS === "android") {
  Notifications.setNotificationChannelAsync("default", {
    name: "efred",
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 200, 120, 200],
    lightColor: "#6D28D9",
  }).catch((err) => console.warn("[notifications] channel setup failed:", err));
}

// Was missing entirely (found 2026-07-27 debugging "sound doesn't play on
// iOS at all"): without an explicit AVAudioSession category set up front,
// iOS leaves expo-av on whatever implicit session state the OS started
// with, and playback silently no-ops on some devices instead of throwing —
// nothing in lib/sound.ts's own try/catch ever sees an error, so this was
// invisible from in-app logging alone. playsInSilentModeIOS stays false
// (matches the previous no-op-on-ring/silent-switch behavior; only the
// missing explicit category setup was the bug, not that default). Called
// once at app startup, before any screen can call playSound().
Audio.setAudioModeAsync({
  allowsRecordingIOS: false,
  staysActiveInBackground: false,
  playsInSilentModeIOS: false,
  shouldDuckAndroid: true,
  playThroughEarpieceAndroid: false,
}).catch((err) => {
  console.error("[audio] setAudioModeAsync failed:", err);
});

// Kept dependency-free (no Colors/theme import) so it still renders even if
// something else in the startup chain is what's broken.
class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: { componentStack: string }) {
    console.error("Startup error:", error, info.componentStack);
    // This boundary swallows the error before Sentry's global handler would
    // see it — report it explicitly. The fallback UI below is unchanged.
    Sentry.captureException(error, { contexts: { react: { componentStack: info.componentStack } } });
  }

  render() {
    if (this.state.error) {
      return (
        <ScrollView
          contentContainerStyle={{ flexGrow: 1, padding: 24, paddingTop: 80, backgroundColor: "#1a0000" }}
        >
          <Text style={{ color: "#ff6b6b", fontSize: 18, fontWeight: "700", marginBottom: 12 }}>
            App failed to start
          </Text>
          <Text style={{ color: "#fff", fontFamily: "monospace", fontSize: 13 }}>
            {this.state.error.message}
            {"\n\n"}
            {this.state.error.stack}
          </Text>
        </ScrollView>
      );
    }
    return this.props.children;
  }
}

function RootLayout() {
  const [ready, setReady] = useState(false);
  const [needsOnboarding, setNeedsOnboarding] = useState(false);
  const didRedirect = useRef(false);

  const router = useRouter();
  const pathname = usePathname();
  // EFRED Plus status + own companion look (lib/usePlus.ts).
  usePlusBootstrap();

  // Phase 6 P0 — true app-open/session-start signal, independent of
  // whether the user ever visits Feed. Before this, lib/analytics.ts's
  // session_started only fired lazily the first time ANY trackEvent()
  // call happened to occur — which, until now, meant only after
  // reaching the Feed tab. This calls the exact same session bootstrap
  // (ensureSessionStarted -> getSessionId), just from the one place
  // that's guaranteed to mount on every app launch regardless of which
  // tab the user lands on. No new session concept, no second session id
  // — getSessionId's own `if (!sessionId)` guard (module-scope, not
  // component state) is what prevents a duplicate session_started, so
  // this is safe to call on every RootLayout mount without any extra
  // guard here, including under React StrictMode's double-invoke in dev.
  useEffect(() => {
    ensureSessionStarted();
  }, []);

  // Root-cause note (2026-08-23): this used to be `useRootNavigationState()`.
  // That hook is broken specifically when called in the ROOT layout —
  // confirmed via node_modules/expo-router/build/hooks.js (it resolves the
  // navigator through context, which doesn't exist yet above/outside the
  // <Stack> below) and via https://github.com/expo/expo/issues/36121, whose
  // maintainer comment confirms this exact "used in the root layout" case
  // was only fixed in expo-router 5.1.0 (SDK 53's line — a major bump this
  // app isn't on). On this app it caused an unbounded render loop confirmed
  // via a render counter: RootLayout climbed into the thousands within
  // seconds while everything else (e.g. the tabs layout) rendered once and
  // sat still — silent on native (no render cap), a thrown "Maximum update
  // depth exceeded" on web (React DOM's ~25-render cap). useNavigationContainerRef
  // sidesteps this entirely: it's just `store.navigationRef`, a stable ref
  // with no subscription and no context resolution, safe to call anywhere.
  const navigationRef = useNavigationContainerRef();
  const [navReady, setNavReady] = useState(false);
  useEffect(() => {
    if (navigationRef.isReady()) {
      setNavReady(true);
      return;
    }
    const unsubscribe = navigationRef.addListener("state", () => setNavReady(true));
    return unsubscribe;
  }, []);

  // Sentry: which route every event happened on (navigation breadcrumbs,
  // plus a plain "route" tag that's there even when no performance trace
  // was sampled) and the signed-in user id.
  useEffect(() => {
    navigationIntegration.registerNavigationContainer(navigationRef);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    Sentry.setTag("route", pathname);
  }, [pathname]);
  useEffect(() => {
    setSentryUser(useAuthStore.getState().user?.id ?? null);
    return useAuthStore.subscribe((s, prev) => {
      if (s.user?.id !== prev.user?.id) setSentryUser(s.user?.id ?? null);
    });
  }, []);

  // Bug #1 fix — warm-start recovery URL cache.
  // When the app is already running and the user taps the password-reset email
  // link, the OS delivers the URL and Expo Router navigates to /reset-password
  // — but by the time that screen mounts and its useEffect runs, the Linking
  // 'url' event has already fired. Linking.getInitialURL() in that screen
  // returns the original cold-start URL (not the new recovery link), so
  // parseRecoveryLink() never sees the tokens and the 2.5s timeout fires the
  // "invalid" state. This layout is ALWAYS mounted, so its listener never
  // misses the event. The URL is stored in recoveryLink (lib/recoveryLink.ts)
  // and consumed by reset-password.tsx the moment it mounts.
  useEffect(() => {
    const sub = Linking.addEventListener("url", ({ url }) => {
      // A recovery link always contains "type=recovery" in its hash or query.
      // Cache it so reset-password.tsx can read it even if the 'url' event
      // fired before that screen finished mounting.
      if (url.includes("type=recovery") || url.includes("reset-password")) {
        recoveryLink.set(url);
      }
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    AsyncStorage.getItem(ONBOARDED_KEY).then((v) => {
      setNeedsOnboarding(v !== "true");
      setReady(true);
    });
  }, []);

  // Keeps useAuthStore's `user` in sync with the real Supabase session,
  // independent of which tab (e.g. Today vs Profile) happens to mount
  // first — screens like ProfileBanner in app/(tabs)/index.tsx read from
  // this store and must never see a stale/never-set null while logged in.
  useEffect(() => {
    // useProgressStore persists to AsyncStorage and rehydrates asynchronously
    // — reading .level before that finishes would see the pre-hydration
    // default (1) instead of this device's real last-known level, and
    // falsely flag every returning user above level 1 as having evolved.
    const waitForProgressHydration = () =>
      useProgressStore.persist.hasHydrated()
        ? Promise.resolve()
        : new Promise<void>((resolve) => {
            const unsub = useProgressStore.persist.onFinishHydration(() => {
              unsub();
              resolve();
            });
          });

    // Supabase is the single source of truth for xp/level/streak_days —
    // every path that resolves a session (cold start via getSession() below,
    // or a later SIGNED_IN/TOKEN_REFRESHED/etc. via onAuthStateChange) reseeds
    // useProgressStore from the DB row here, so this device's copy can never
    // drift from what useAuthStore/profile.tsx/index.tsx all read afterward.
    const syncUser = async () => {
      try {
        const data = await auth.getUser();
        useAuthStore.getState().setUser(data as User | null);
        if (data) {
          await waitForProgressHydration();
          // setFromDB itself flags pendingEvolution when this finds a higher
          // level than the device last knew (level gained between sessions)
          // — Heute plays the catch-up "Level N!" for it.
          useProgressStore.getState().setFromDB(
            data.xp,
            data.level,
            data.streak_days,
            data.total_answers,
            data.streak_last ?? null,
            data.win_streak ?? undefined
          );
        }
      } catch {
        useAuthStore.getState().setUser(null);
      }
    };

    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session?.user) syncUser();
      else useAuthStore.getState().setUser(null);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user) syncUser();
      else useAuthStore.getState().setUser(null);
    });

    return () => subscription.unsubscribe();
  }, []);

  // One-shot redirect on cold start only. URL resolution (esp. on web)
  // always wins over Stack's initialRouteName, so gating has to happen
  // imperatively once the navigator is mounted. Guarded to fire at most
  // once so it doesn't bounce the user back after onboarding completes
  // and navigates onward to the tabs.
  //
  // Skipped when the app was opened straight into /reset-password (a
  // password-reset email link) — a device that never finished onboarding
  // can still receive one (fresh install, or a reset requested before
  // onboarding was ever completed), and this redirect would otherwise
  // stomp over the deep-linked route before reset-password.tsx even gets
  // to read its recovery tokens from the URL.
  //
  // Phase 10 P0 — same exemption for /answer/<id> and /player/<id>: the
  // return path a shared card's deep link opens (lib/share.ts's
  // answerDeepLink/profileDeepLink). A recipient who doesn't have EFRED
  // yet installs it, taps the link (or the OS re-delivers it after
  // install), and this is their very first cold start — never onboarded.
  // Without this exemption they'd be bounced straight to /onboarding
  // before ever seeing the content the link pointed at, which is exactly
  // the failure mode already fixed for /reset-password above.
  useEffect(() => {
    if (!ready || !navReady || didRedirect.current) return;
    didRedirect.current = true;
    const isDeepLinkedContentRoute = isDeepLinkedPath(pathname);
    if (needsOnboarding && pathname !== "/reset-password" && !isDeepLinkedContentRoute) {
      router.replace("/onboarding");
    }
  }, [ready, navReady]);

  // ── Phase 11 — notification-tap routing ──────────────────────────
  // Single centralized handler for both ways a tap can reach this app:
  // already running (addNotificationResponseReceivedListener) and cold
  // start (getLastNotificationResponseAsync, the response that actually
  // launched the process). Declared after the onboarding-redirect effect
  // above so its navigation call — when it does fire — runs after that
  // one in the same commit, not racing it.
  //
  // Payload shapes are exactly what the existing producers actually
  // send, not invented:
  //  - supabase/functions/notify-engagement/index.ts (follow/comment/
  //    reaction/profile_question_answer/comment_reaction pushes) sets
  //    data as either { type: "engagement_follow", follower_id } or
  //    { type: "engagement_comment" | "engagement_reaction"
  //        | "engagement_profile_question_answer"
  //        | "engagement_comment_reaction", answer_id } — the last one
  //    also carries comment_id, unused here (same /answer/<id> landing
  //    spot as comment/reaction; there's no in-thread scroll-to-comment
  //    today for the in-app tap either, see app/notifications.tsx).
  //    No push is ever sent for the new 'evolution' notification type
  //    (engagement_notifications_v2.sql) — it's a server-detected event
  //    with no reactor client positioned to call notify-engagement for
  //    it; see that feature's report for why.
  //    Also { type: "engagement_profile_question_published", owner_id }
  //    (-> owner's profile) and { type: "engagement_answer_removed" |
  //    "engagement_comment_removed" } with no target (removed content —
  //    falls through to the default below).
  //    engagement_profile_question_answer opens the recipient's own
  //    profile, where their Profile Question lives.
  //  - lib/notifications.ts's standing 19:00 reminder and
  //    app/(tabs)/index.tsx's CliffhangerCard midnight reminder are both
  //    local notifications scheduled with NO `data` field at all — there
  //    is no "daily_reminder" type to match in reality. Both already
  //    mean "go look at today's question," which is exactly what the
  //    fallback branch below opens, so the one default correctly covers
  //    "daily reminder" and "anything unrecognized" at once without
  //    fabricating a field neither producer sends.
  //  - Route targets (/player/<id>, /answer/<id>) mirror the exact same
  //    mapping app/notifications.tsx's own in-app tap handler already
  //    uses for the same two cases (there: notifications.sql's
  //    actor_user_id/answer_id columns; here: the push payload's own
  //    field names) — not a new convention.
  const routeForNotificationData = (data: Record<string, unknown> | undefined) => {
    // New KI-Vorschläge waiting for approval (supabase/functions/
    // world-drafts) — only ever sent to admins; the Admin tab reviews them.
    if (data?.type === "world_drafts") {
      router.push(useAuthStore.getState().user?.isAdmin === true ? "/(tabs)/admin" : "/(tabs)");
      return;
    }
    if (data?.type === "engagement_follow" && typeof data.follower_id === "string") {
      router.push(`/player/${data.follower_id}`);
      return;
    }
    // A followed user's new Profile Question — their profile shows it.
    if (data?.type === "engagement_profile_question_published" && typeof data.owner_id === "string") {
      router.push(`/player/${data.owner_id}`);
      return;
    }
    // Someone answered MY Profile Question — it lives on my own profile.
    if (data?.type === "engagement_profile_question_answer") {
      router.push("/(tabs)/profile");
      return;
    }
    if (
      (data?.type === "engagement_comment" ||
        data?.type === "engagement_reaction" ||
        // A followed player's answer to one of today's cards.
        data?.type === "engagement_friend_answered" ||
        // Comment reaction (engagement_notifications_v2.sql) — same
        // /answer/<id> destination as comment/reaction above.
        data?.type === "engagement_comment_reaction") &&
      typeof data.answer_id === "string"
    ) {
      // first_answer_reaction_seen (lib/firstAnswer.ts) — an opened
      // reaction push on the first answer. No-op for any other answer.
      const uid = useAuthStore.getState().user?.id;
      if (uid && data.type === "engagement_reaction") void maybeReportFirstReaction(uid, data.answer_id, 1, "push_opened");
      router.push(`/answer/${data.answer_id}`);
      return;
    }
    router.push("/(tabs)");
  };

  // Cold start: checked once (guarded by the ref, not the effect's own
  // dependency array — this must wait for ready/navReady, which can
  // change more than once before both are true, but
  // getLastNotificationResponseAsync keeps returning the same response
  // for the rest of the process lifetime, so acting on it more than once
  // would double-navigate for a single tap).
  const didHandleColdStartNotificationRef = useRef(false);
  useEffect(() => {
    if (!ready || !navReady || didHandleColdStartNotificationRef.current) return;
    didHandleColdStartNotificationRef.current = true;
    Notifications.getLastNotificationResponseAsync()
      .then((response) => {
        if (response) {
          routeForNotificationData(response.notification.request.content.data as Record<string, unknown>);
        }
      })
      .catch((err) => console.error("[notifications] getLastNotificationResponseAsync failed:", err));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, navReady]);

  // Already-running tap. Separate effect with an empty dependency array
  // (same shape as the recoveryLink Linking.addEventListener effect
  // above) — registered exactly once per RootLayout mount and torn down
  // on unmount, rather than re-subscribing on every render, which is
  // what actually prevents duplicate listeners (and so duplicate
  // navigation for one tap) rather than any additional guard inside the
  // callback itself.
  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      routeForNotificationData(response.notification.request.content.data as Record<string, unknown>);
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <SafeAreaProvider>
      {!ready ? (
        <View style={{ flex: 1, backgroundColor: Colors.bg }} />
      ) : (
        <>
          <Stack screenOptions={SCREEN_OPTIONS} />
          {/* Feature #3: self-gating (checks AsyncStorage + the logged-in
              user itself) — renders null until there's a real session that
              hasn't seen it yet. Sibling to Stack, not a route, so it
              overlays whatever screen is already showing rather than
              redirecting anywhere. */}
          <TutorialOverlay />
          {/* Web build: store offer on pages opened from a shared link
              (answer, profile, stage) — those have no tab bar it could
              cover. Renders nothing in the native app. */}
          {Platform.OS === "web" && isDeepLinkedPath(pathname) && !pathname.startsWith("/join/") && pathname !== "/stage/host" && <GetAppBanner />}
        </>
      )}
    </SafeAreaProvider>
  );
}

function RootLayoutWithErrorBoundary() {
  return (
    <ErrorBoundary>
      <RootLayout />
    </ErrorBoundary>
  );
}

// Sentry.wrap: touch breadcrumbs + the root profiler around the whole app.
export default Sentry.wrap(RootLayoutWithErrorBoundary);
