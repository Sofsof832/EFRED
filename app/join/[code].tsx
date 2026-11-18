// app/join/[code].tsx
// Landing for an invite link: https://efred.app/join/<CODE> (lib/links.ts
// joinUrl). Works in the app (universal/app links) and in the browser
// (the web build) — "Mitspielen im Browser", Baustein 7 of the product
// analysis.
//
// A room code alone doesn't say which mode it belongs to, so this looks it
// up (get_room_mode_by_code, supabase/sql/room_join_routing.sql — no auth
// needed) and hands over to that mode's screen:
//   - signed in  -> autoJoin=<CODE>: joins straight away
//   - guest      -> prefillCode=<CODE>: code is filled in, the guest adds a
//                   nickname and taps join (no account, no install).
// Exempt from the first-start onboarding redirect (app/_layout.tsx,
// lib/links.ts isDeepLinkedPath).
import React, { useEffect, useState } from "react";
import { View, Text, ActivityIndicator, TouchableOpacity, StyleSheet } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Colors, Spacing, Typography, BorderRadius } from "../../constants/design";
import { rooms as roomsApi } from "../../lib/supabase";
import { useAuthStore, useLangStore } from "../../store";
import { translations } from "../../lib/i18n";
import { trackEvent } from "../../lib/analytics";

const MODE_SCREENS: Record<string, string> = {
  party: "/(tabs)/play/party",
  couple: "/(tabs)/play/couple",
  whosaidit: "/(tabs)/play/whosaidit",
  impostor: "/(tabs)/play/impostor",
  guessme: "/(tabs)/play/guessme",
};

export default function JoinByLinkScreen() {
  const { code: rawCode } = useLocalSearchParams<{ code?: string }>();
  const router = useRouter();
  const { lang } = useLangStore();
  const t = translations[lang];
  const signedIn = useAuthStore((s) => !!s.user);
  const [notFound, setNotFound] = useState(false);

  const code = typeof rawCode === "string" ? rawCode.trim().toUpperCase().slice(0, 6) : "";

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (code.length < 6) { setNotFound(true); return; }
      let mode: string | null = null;
      try {
        mode = await roomsApi.getModeByCode(code);
      } catch (err) {
        console.error("[Join] getModeByCode failed:", err instanceof Error ? err.message : err);
      }
      if (cancelled) return;
      const pathname = mode ? MODE_SCREENS[mode] : undefined;
      void trackEvent("room_link_opened", { mode: mode ?? "unknown", found: !!pathname, signed_in: signedIn });
      if (!pathname) { setNotFound(true); return; }
      router.replace({
        pathname: pathname as never,
        params: signedIn ? { autoJoin: code } : { prefillCode: code },
      });
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  return (
    <View style={styles.root}>
      {notFound ? (
        <>
          <Text style={styles.msg}>{t.webLinks.joinNotFound}</Text>
          <TouchableOpacity style={styles.btn} onPress={() => router.replace("/(tabs)")} activeOpacity={0.85}>
            <Text style={styles.btnTxt}>{t.webLinks.goHome}</Text>
          </TouchableOpacity>
        </>
      ) : (
        <>
          <ActivityIndicator size="large" color={Colors.accent} />
          <Text style={styles.msg}>{t.webLinks.joinLoading}</Text>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bg, alignItems: "center", justifyContent: "center", gap: Spacing.md, padding: Spacing.xl },
  msg: { ...Typography.body, color: Colors.text, textAlign: "center" },
  btn: { backgroundColor: Colors.accent, borderRadius: BorderRadius.full, paddingHorizontal: Spacing.lg, paddingVertical: 12 },
  btnTxt: { ...Typography.body, fontWeight: "800", color: "#fff" },
});
