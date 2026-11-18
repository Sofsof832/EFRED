// components/GetAppBanner.tsx
// Web build only: a slim bar that offers the store apps to someone who
// opened an efred.app link in the browser (lib/links.ts). Playing works
// without it — the bar is for after the game: daily cards, companions and
// push live in the app. Closing it hides it for this browser session.
import React, { useState } from "react";
import { View, Text, TouchableOpacity, Linking, Platform, StyleSheet } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Colors, Spacing, Typography, BorderRadius } from "../constants/design";
import { useLangStore } from "../store";
import { translations } from "../lib/i18n";
import { flexRow } from "../lib/rtl";
import { APP_STORE_URL, PLAY_STORE_URL } from "../lib/links";

const DISMISS_KEY = "efred_get_app_dismissed";

function wasDismissed(): boolean {
  try {
    return typeof sessionStorage !== "undefined" && sessionStorage.getItem(DISMISS_KEY) === "1";
  } catch {
    return false;
  }
}

// Which store button to show: a phone's own store only, both on desktop.
function storesForThisDevice(): ("ios" | "android")[] {
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  if (/iPhone|iPad|iPod/i.test(ua)) return APP_STORE_URL ? ["ios"] : [];
  if (/Android/i.test(ua)) return ["android"];
  return APP_STORE_URL ? ["ios", "android"] : ["android"];
}

export function GetAppBanner() {
  const insets = useSafeAreaInsets();
  const { lang } = useLangStore();
  const t = translations[lang];
  const isRtl = lang === "AR";
  const [hidden, setHidden] = useState(wasDismissed);

  if (Platform.OS !== "web" || hidden) return null;
  const stores = storesForThisDevice();
  if (stores.length === 0) return null;

  const close = () => {
    setHidden(true);
    try { sessionStorage.setItem(DISMISS_KEY, "1"); } catch { /* private mode */ }
  };

  return (
    <View style={[styles.bar, flexRow(isRtl), { paddingBottom: Spacing.sm + insets.bottom }]}>
      <View style={styles.textCol}>
        <Text style={[styles.title, isRtl && styles.rtl]}>{t.webLinks.getAppTitle}</Text>
        <Text style={[styles.body, isRtl && styles.rtl]} numberOfLines={2}>{t.webLinks.getAppBody}</Text>
      </View>
      {stores.map((s) => (
        <TouchableOpacity
          key={s}
          style={styles.storeBtn}
          onPress={() => Linking.openURL(s === "ios" ? (APP_STORE_URL as string) : PLAY_STORE_URL)}
          accessibilityRole="link"
          activeOpacity={0.85}
        >
          <Text style={styles.storeTxt}>{s === "ios" ? t.webLinks.appStore : t.webLinks.playStore}</Text>
        </TouchableOpacity>
      ))}
      <TouchableOpacity onPress={close} accessibilityRole="button" accessibilityLabel={t.webLinks.dismiss} hitSlop={8}>
        <Text style={styles.close}>✕</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: "absolute", left: 0, right: 0, bottom: 0, zIndex: 50,
    alignItems: "center", gap: Spacing.sm,
    paddingHorizontal: Spacing.md, paddingTop: Spacing.sm,
    backgroundColor: Colors.surface, borderTopWidth: 1, borderTopColor: Colors.border,
  },
  textCol: { flex: 1, gap: 2 },
  title: { ...Typography.body, fontWeight: "800", color: Colors.text },
  body: { ...Typography.caption, color: Colors.muted },
  storeBtn: { backgroundColor: Colors.accent, borderRadius: BorderRadius.full, paddingHorizontal: Spacing.md, paddingVertical: 8 },
  storeTxt: { ...Typography.caption, fontWeight: "800", color: "#fff" },
  close: { ...Typography.body, color: Colors.muted, paddingHorizontal: 4 },
  rtl: { textAlign: "right", writingDirection: "rtl" },
});
