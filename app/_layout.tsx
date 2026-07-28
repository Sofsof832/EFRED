import "react-native-url-polyfill/auto";
import { Component, useEffect, useRef, useState, type ReactNode } from "react";
import { ScrollView, Text, View } from "react-native";
import { Stack, useRouter, useRootNavigationState } from "expo-router";
import { SafeAreaProvider } from "react-native-safe-area-context";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Notifications from "expo-notifications";
import { Audio } from "expo-av";
import { Colors } from "../constants/design";
import { ONBOARDED_KEY } from "./onboarding";
import { supabase, auth } from "../lib/supabase";
import { useAuthStore, useProgressStore, type User } from "../store";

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
  const navState = useRootNavigationState();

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
  useEffect(() => {
    if (!ready || !navState?.key || didRedirect.current) return;
    didRedirect.current = true;
    if (needsOnboarding) {
      router.replace("/onboarding");
    }
  }, [ready, navState?.key]);

  return (
    <SafeAreaProvider>
      {!ready ? (
        <View style={{ flex: 1, backgroundColor: Colors.bg }} />
      ) : (
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: Colors.bg } }} />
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
