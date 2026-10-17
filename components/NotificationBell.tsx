// components/NotificationBell.tsx
// The ONE notification entry point every main tab's header uses (Heute,
// Feed, Party, Community, Profil — UX revision, 2026-09-23). Reuses
// lib/useUnreadNotifications.ts (the exact same hook, same server-backed
// get_unread_notification_count query, already shared across screens for
// the earlier "red dot on the Feed entry" pass) so there is exactly one
// unread-state source of truth, not five separate ones — see that hook's
// own header for why it never calls markAllRead itself (only opening
// app/notifications.tsx does, unchanged).
//
// Count-less by design (spec: "kein großer Counter") — a small dot or
// nothing, same as every other unread indicator already in this app
// (app/notifications.tsx's own unreadDot, the old per-screen
// feedTopBtnDot this component replaces).
import React from "react";
import { TouchableOpacity, View, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { Colors } from "../constants/design";
import { useUnreadNotifications } from "../lib/useUnreadNotifications";
import { translations, type Lang } from "../lib/i18n";

interface NotificationBellProps {
  lang: Lang;
  // Compact variant for smaller headers (Party's entry-phase topBar,
  // which already runs a tighter 32px icon-button size than Heute's) —
  // same component, no separate implementation.
  compact?: boolean;
}

export function NotificationBell({ lang, compact }: NotificationBellProps) {
  const router = useRouter();
  const isRtl = lang === "AR";
  const t = translations[lang];
  const hasUnread = useUnreadNotifications();
  const size = compact ? 32 : 34;
  const iconSize = compact ? 16 : 18;

  return (
    <TouchableOpacity
      style={[styles.btn, { width: size, height: size, borderRadius: size / 2 }]}
      onPress={() => router.push("/notifications")}
      activeOpacity={0.7}
      accessibilityLabel={t.notificationCenter.title}
      // Visual size (32/34px) stays below the ~44pt recommended minimum
      // touch target to match the surrounding header chrome (langPill,
      // the feed.tsx search iconBtn it sits next to) — hitSlop makes up
      // the difference without changing how big the button looks, same
      // pattern this codebase already uses elsewhere (e.g. ReactionBar's
      // pill hitSlop, feed.tsx's own iconBtn before this component
      // replaced its inline bell).
      hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
    >
      <Ionicons name="notifications-outline" size={iconSize} color={Colors.text} />
      {hasUnread && <View style={[styles.dot, isRtl ? { left: -1 } : { right: -1 }]} />}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  btn: {
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  dot: {
    position: "absolute", top: -1, width: 9, height: 9, borderRadius: 4.5,
    backgroundColor: Colors.red, borderWidth: 1.5, borderColor: Colors.surface,
  },
});
