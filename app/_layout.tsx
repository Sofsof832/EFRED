import "react-native-url-polyfill/auto";
import { Component, useEffect, useRef, useState, type ReactNode } from "react";
import { ScrollView, Text, View } from "react-native";
import { Stack, useRouter, useNavigationContainerRef, usePathname } from "expo-router";
import { SafeAreaProvider } from "react-native-safe-area-context";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Notifications from "expo-notifications";
import * as Linking from "expo-linking";
import { Audio } from "expo-av";
import { Colors } from "../constants/design";
import { ONBOARDED_KEY } from "./onboarding";
import { supabase, auth, calibrateServerClock } from "../lib/supabase";
import { useAuthStore, useProgressStore, type User } from "../store";
import { recoveryLink } from "../lib/recoveryLink";
import { TutorialOverlay } from "../components/TutorialOverlay";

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
          const prevLevel = useProgressStore.getState().level;
          useProgressStore.getState().setFromDB(
            data.xp,
            data.level,
            data.streak_days,
            data.total_answers,
            data.streak_last ?? null,
            data.win_streak ?? undefined
          );
          // Player leveled up since this device last synced (typically:
          // between app sessions) — profile.tsx's Companion reacts to this.
          if (data.level > prevLevel) useProgressStore.getState().setPendingEvolution(true);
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
  useEffect(() => {
    if (!ready || !navReady || didRedirect.current) return;
    didRedirect.current = true;
    if (needsOnboarding && pathname !== "/reset-password") {
      router.replace("/onboarding");
    }
  }, [ready, navReady]);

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
        </>
      )}
    </SafeAreaProvider>
  );
}

export default function RootLayoutWithErrorBoundary() {
  return (
    <ErrorBoundary>
      <RootLayout />
    </ErrorBoundary>
  );
}
