// lib/haptics.ts
// expo-haptics has no web implementation and throws when called there —
// route every haptics call through here instead of calling Haptics directly.

import { Platform } from "react-native";
import * as Haptics from "expo-haptics";

export function safeImpact(style: Haptics.ImpactFeedbackStyle) {
  if (Platform.OS === "web") return;
  Haptics.impactAsync(style);
}

export function safeNotification(type: Haptics.NotificationFeedbackType) {
  if (Platform.OS === "web") return;
  Haptics.notificationAsync(type);
}
