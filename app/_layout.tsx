import "react-native-url-polyfill/auto";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { Stack, useRouter, useRootNavigationState } from "expo-router";
import { SafeAreaProvider } from "react-native-safe-area-context";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Colors } from "../constants/design";
import { ONBOARDED_KEY } from "./onboarding";

export default function RootLayout() {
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
