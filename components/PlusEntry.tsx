// components/PlusEntry.tsx
// Profile row into EFRED Plus (app/plus.tsx). Members always see their
// gold member row; everyone else sees the offer only while Plus is
// switched on (lib/plus.ts PLUS_ENABLED) — so before launch the profile
// is unchanged.
import React from "react";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import { useRouter } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import { Colors, Spacing, BorderRadius, Typography } from "../constants/design";
import { translations } from "../lib/i18n";
import { useLangStore } from "../store";
import { PLUS_ENABLED } from "../lib/plus";
import { usePlus } from "../lib/usePlus";
import { flexRow } from "../lib/rtl";

export function PlusEntry({ isRtl }: { isRtl: boolean }) {
  const router = useRouter();
  const { lang } = useLangStore();
  const t = translations[lang].plus;
  const { plus, founder } = usePlus();
  if (!plus && !PLUS_ENABLED) return null;
  const open = () => router.push({ pathname: "/plus", params: { source: "profile" } });

  if (plus) {
    return (
      <TouchableOpacity onPress={open} activeOpacity={0.85} style={styles.outer}>
        <LinearGradient colors={["#F59E0B", "#FDE68A"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.member}>
          <View style={[styles.inner, flexRow(isRtl)]}>
            <View style={styles.texts}>
              <Text style={[styles.memberTitle, isRtl && styles.rtl]}>👑 {founder ? t.memberFounder : t.memberTitle}</Text>
              <Text style={[styles.memberSub, isRtl && styles.rtl]}>{t.entryMemberSub}</Text>
            </View>
            <Text style={styles.memberChevron}>{isRtl ? "‹" : "›"}</Text>
          </View>
        </LinearGradient>
      </TouchableOpacity>
    );
  }
  return (
    <TouchableOpacity onPress={open} activeOpacity={0.85} style={[styles.outer, styles.offer]}>
      <View style={[styles.inner, flexRow(isRtl)]}>
        <View style={styles.texts}>
          <Text style={[styles.offerTitle, isRtl && styles.rtl]}>{t.entryTitle}</Text>
          <Text style={[styles.offerSub, isRtl && styles.rtl]}>{t.entrySub}</Text>
        </View>
        <Text style={styles.offerChevron}>{isRtl ? "‹" : "›"}</Text>
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  outer: { marginHorizontal: Spacing.md, marginTop: Spacing.md, borderRadius: BorderRadius.xl, overflow: "hidden" },
  member: { padding: Spacing.md },
  offer: { backgroundColor: Colors.goldDim, borderColor: Colors.gold, borderWidth: 1, padding: Spacing.md },
  inner: { alignItems: "center", justifyContent: "space-between" },
  texts: { flex: 1, gap: 2 },
  memberTitle: { ...Typography.body, color: "#3B2500", fontWeight: "900" },
  memberSub: { ...Typography.caption, color: "#6B4A00", fontWeight: "700" },
  memberChevron: { color: "#3B2500", fontSize: 22, fontWeight: "800" },
  offerTitle: { ...Typography.body, color: Colors.text, fontWeight: "900" },
  offerSub: { ...Typography.caption, color: Colors.sub },
  offerChevron: { color: Colors.gold, fontSize: 22, fontWeight: "800" },
  rtl: { textAlign: "right", writingDirection: "rtl" },
});
