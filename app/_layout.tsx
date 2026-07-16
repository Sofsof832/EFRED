import "react-native-url-polyfill/auto";
import { Component, useEffect, useRef, useState, type ReactNode } from "react";
import { ScrollView, Text, View } from "react-native";
import { Stack, useRouter, useRootNavigationState } from "expo-router";
import { SafeAreaProvider } from "react-native-safe-area-context";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Colors } from "../constants/design";
import { ONBOARDED_KEY } from "./onboarding";
import { supabase, auth } from "../lib/supabase";
import { useAuthStore, useProgressStore, type User } from "../store";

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
          useProgressStore.getState().setFromDB(
            data.xp,
            data.level,
            data.streak_days,
            data.total_answers,
            data.streak_last ?? null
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
