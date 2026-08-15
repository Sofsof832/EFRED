// components/SubmitQuestionPrompt.tsx
// End-of-day invitation to suggest a question — rendered on
// app/(tabs)/index.tsx right after CliffhangerCard, only once all three
// daily questions are answered (!hasMoreDaily). This is the high-intent
// moment (someone who just finished today's questions is thinking about
// questions), so it reads as an invitation, not a settings entry — see
// components/SubmitQuestionTile.tsx for the other entry point.
//
// Same guard-against-repetition states as the tile, reused independently
// here rather than sharing a hook: two tiny booleans, not worth an
// abstraction for two call sites. A submission today swaps this card to a
// thank-you state instead of inviting again; a real "3 pending" cap (the
// only actual rate limit — see submit_question in
// supabase/sql/submission_flexible_language.sql) swaps it to an honest
// "already in review" state instead of a button that would just lead to
// app/submit-question.tsx's own limitReached screen.

import React, { useCallback, useState } from "react";
import { useFocusEffect } from "@react-navigation/native";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { Colors, Spacing, Typography, BorderRadius } from "../constants/design";
import { useAuthStore } from "../store";
import { translations, type Lang } from "../lib/i18n";
import { submissions } from "../lib/supabase";

const SUBMIT_PINK = "#D4537E";
const SUBMIT_GRADIENT: [string, string] = [SUBMIT_PINK + "26", Colors.surface];

type GuardState = "default" | "submittedToday" | "limitReached";

export function SubmitQuestionPrompt({ lang }: { lang: Lang }) {
  const t = translations[lang];
  const isRtl = lang === "AR";
  const router = useRouter();
  const currentUser = useAuthStore((s) => s.user);

  const [guard, setGuard] = useState<GuardState>("default");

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

  if (guard === "submittedToday") {
    return (
      <View style={styles.card}>
        <LinearGradient colors={SUBMIT_GRADIENT} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFillObject} />
        <Text style={styles.icon}>🙏</Text>
        <Text style={[styles.title, isRtl && styles.centerRtl]}>{t.submitQuestion.promptSubmittedTitle}</Text>
        <Text style={[styles.body, isRtl && styles.centerRtl]}>{t.submitQuestion.promptSubmittedBody}</Text>
      </View>
    );
  }

  if (guard === "limitReached") {
    return (
      <View style={styles.card}>
        <LinearGradient colors={SUBMIT_GRADIENT} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFillObject} />
        <Text style={styles.icon}>💡</Text>
        <Text style={[styles.title, isRtl && styles.centerRtl]}>{t.submitQuestion.promptLimitTitle}</Text>
        <Text style={[styles.body, isRtl && styles.centerRtl]}>{t.submitQuestion.limitReachedMsg}</Text>
      </View>
    );
  }

  return (
    <View style={styles.card}>
      <LinearGradient colors={SUBMIT_GRADIENT} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFillObject} />
      <Text style={styles.icon}>💡</Text>
      <Text style={[styles.title, isRtl && styles.centerRtl]}>{t.submitQuestion.promptTitle}</Text>
      <Text style={[styles.body, isRtl && styles.centerRtl]}>{t.submitQuestion.promptBody}</Text>
      <TouchableOpacity style={styles.btn} onPress={() => router.push("/submit-question")} activeOpacity={0.85}>
        <Text style={styles.btnTxt}>{t.submitQuestion.promptBtn}</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  centerRtl: { writingDirection: "rtl" },

  card: {
    marginTop: Spacing.md,
    borderRadius: BorderRadius.xl,
    borderWidth: 1,
    borderColor: SUBMIT_PINK + "59",
    backgroundColor: Colors.surface,
    overflow: "hidden",
    alignItems: "center",
    paddingVertical: Spacing.lg,
    paddingHorizontal: Spacing.lg,
    gap: 4,
  },
  icon: { fontSize: 28, marginBottom: 2 },
  title: { ...Typography.h3, color: Colors.text, textAlign: "center" },
  body: { ...Typography.caption, color: Colors.sub, textAlign: "center", lineHeight: 18, marginBottom: Spacing.xs },
  btn: {
    marginTop: Spacing.xs,
    backgroundColor: SUBMIT_PINK,
    borderRadius: BorderRadius.lg,
    paddingVertical: 12,
    paddingHorizontal: Spacing.xl,
  },
  btnTxt: { ...Typography.button, color: "#fff", fontWeight: "800" },
});
