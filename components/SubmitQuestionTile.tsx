// components/SubmitQuestionTile.tsx
// "💡 Frage vorschlagen" — third "MEHR ENTDECKEN" tile on
// app/(tabs)/index.tsx, alongside TimeCapsuleCard/JourneyCard. Full-width
// (not flex:1 in the row like those two) rather than squeezed into a
// three-across split: "Frage vorschlagen" is meaningfully longer than
// "Zeitkapsel"/"Reisen", and at a narrow-phone content width a three-way
// split leaves too little room for that label plus a status line to both
// stay legible. Being full-width also means a horizontal (icon | title +
// status | chevron) layout reads better here than copying the other two
// tiles' centered vertical stack, which would look sparse at this width —
// same gradient/border/flourish/light-title treatment as those two, just
// laid out for the shape it actually has.
//
// Tapping always opens app/submit-question.tsx regardless of state below —
// that screen already handles "not logged in" and "3 pending" gracefully
// on its own. This tile's status line is purely about not inviting someone
// into a wall they'd have known about anyway; it never blocks the tap.

import React, { useCallback, useState } from "react";
import { useFocusEffect } from "@react-navigation/native";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { Colors, Spacing, Typography, BorderRadius } from "../constants/design";
import { useAuthStore } from "../store";
import { translations, type Lang } from "../lib/i18n";
import { flexRow } from "../lib/rtl";
import { submissions } from "../lib/supabase";

const SUBMIT_PINK = "#D4537E";
const SUBMIT_PINK_LIGHT = "#F1B1C6";
const SUBMIT_GRADIENT: [string, string] = [SUBMIT_PINK + "33", Colors.surface];

type GuardState = "default" | "submittedToday" | "limitReached";

export function SubmitQuestionTile({ lang }: { lang: Lang }) {
  const t = translations[lang];
  const isRtl = lang === "AR";
  const router = useRouter();
  const currentUser = useAuthStore((s) => s.user);

  const [guard, setGuard] = useState<GuardState>("default");

  // Same "refetch on focus" idiom as TimeCapsuleCard — landing back here
  // right after submitting (submit-question's "Fertig" button just calls
  // router.back()) should show the acknowledged state immediately, not
  // only after a manual pull-to-refresh.
  useFocusEffect(
    useCallback(() => {
      if (!currentUser) { setGuard("default"); return; }
      let cancelled = false;
      (async () => {
        try {
          const submittedToday = await submissions.hasSubmittedToday();
          if (cancelled) return;
          if (submittedToday) { setGuard("submittedToday"); return; }
          const pending = await submissions.getMyPendingCount();
          if (cancelled) return;
          setGuard(pending >= 3 ? "limitReached" : "default");
        } catch {
          if (!cancelled) setGuard("default");
        }
      })();
      return () => { cancelled = true; };
    }, [currentUser?.id])
  );

  const statusText =
    guard === "submittedToday" ? t.submitQuestion.tileStatusSubmittedToday
    : guard === "limitReached" ? t.submitQuestion.tileStatusLimitReached
    : t.submitQuestion.tileStatusDefault;

  return (
    <TouchableOpacity
      style={styles.tile}
      onPress={() => router.push("/submit-question")}
      activeOpacity={0.85}
    >
      <LinearGradient
        colors={SUBMIT_GRADIENT}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFillObject}
      />
      <Text style={[styles.tileFlourish, { [isRtl ? "left" : "right"]: -6 } as any]}>💡</Text>

      <View style={[styles.row, flexRow(isRtl)]}>
        <Text style={styles.icon}>💡</Text>
        <View style={styles.body}>
          <Text style={[styles.title, isRtl && styles.rtl]} numberOfLines={1}>
            {t.submitQuestion.tileLabel}
          </Text>
          <Text
            style={[styles.status, guard === "submittedToday" && styles.statusDone, isRtl && styles.rtl]}
            numberOfLines={1}
          >
            {statusText}
          </Text>
        </View>
        <Text style={styles.chevron}>{isRtl ? "‹" : "›"}</Text>
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  rtl: { textAlign: "right", writingDirection: "rtl" },

  tile: {
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: SUBMIT_PINK + "59",
    backgroundColor: Colors.surface,
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.md,
    overflow: "hidden",
  },
  tileFlourish: { position: "absolute", bottom: -14, fontSize: 56, opacity: 0.15 },

  row: { alignItems: "center", gap: Spacing.sm },
  icon: { fontSize: 22 },
  body: { flex: 1, gap: 2 },
  title: { ...Typography.caption, color: SUBMIT_PINK_LIGHT, fontWeight: "700" },
  status: { ...Typography.label, color: SUBMIT_PINK + "99" },
  statusDone: { color: SUBMIT_PINK, fontWeight: "700" },
  chevron: { fontSize: 20, color: SUBMIT_PINK + "99", fontWeight: "700" },
});
