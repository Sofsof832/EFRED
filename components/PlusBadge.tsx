// components/PlusBadge.tsx
// The gold mark next to a Plus member's name (profile, public profile).
// Founders (subscribed in the founder window, supabase/sql/efred_plus.sql)
// get their own wording.
import React from "react";
import { Text, StyleSheet } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { translations } from "../lib/i18n";
import { useLangStore } from "../store";

export function PlusBadge({ founder = false, small = false }: { founder?: boolean; small?: boolean }) {
  const { lang } = useLangStore();
  const t = translations[lang].plus;
  return (
    <LinearGradient
      colors={founder ? ["#F59E0B", "#FDE68A"] : ["#FBBF24", "#FDE68A"]}
      start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
      style={[styles.pill, small && styles.pillSmall]}
    >
      <Text style={[styles.txt, small && styles.txtSmall]}>👑 {founder ? t.founderBadge : t.badge}</Text>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  pill: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3, alignSelf: "center" },
  pillSmall: { paddingHorizontal: 7, paddingVertical: 2 },
  txt: { color: "#3B2500", fontWeight: "900", fontSize: 12, letterSpacing: 0.6 },
  txtSmall: { fontSize: 10 },
});
