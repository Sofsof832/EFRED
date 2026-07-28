// lib/haptics.ts
// expo-haptics has no web implementation and throws when called there —
// route every haptics call through here instead of calling Haptics directly.
//
// impactAsync/notificationAsync return promises that were previously never
// awaited or caught anywhere — any native-side rejection (unsupported
// device, simulator without haptic hardware, etc.) surfaced as a silent
// unhandled-promise-rejection with zero visibility, indistinguishable from
// "haptics just don't work". Logged here now so a real device failure shows
// up in EAS build/device logs instead of disappearing.

import { Platform } from "react-native";
import * as Haptics from "expo-haptics";

export function safeImpact(style: Haptics.ImpactFeedbackStyle) {
  if (Platform.OS === "web") return;
  Haptics.impactAsync(style).catch((err) => {
    console.error("[haptics] impactAsync failed:", err);
  });
}

export function safeNotification(type: Haptics.NotificationFeedbackType) {
  if (Platform.OS === "web") return;
  Haptics.notificationAsync(type).catch((err) => {
    console.error("[haptics] notificationAsync failed:", err);
  });
}
