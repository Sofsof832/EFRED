// components/CoupleCompatibilityShareCard.tsx
// The couple mode end-of-game compatibility score's share-as-image visual —
// same 9:16 rendered-off-screen-then-captured pattern as ShareCard.tsx (see
// lib/share.ts), but a separate component rather than a third ShareCard
// variant: none of ShareCardProps' fields (questionText/answerText/style/
// companion) apply to a compatibility score, so folding this in would make
// that component's prop type mostly-optional-per-variant instead of a
// clean shared shape. Pure presentational — no store reads, no animation
// triggers, same as ShareCard.

import React from "react";
import { View, Text, StyleSheet } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Colors, CoupleColors, Spacing, BorderRadius } from "../constants/design";
import { translations, type Lang } from "../lib/i18n";

export interface CoupleCompatibilityShareCardProps {
  lang: Lang;
  percentage: number;
  title: string;
  resultLabel: string;
  agreedRounds: number;
  totalRounds: number;
}

// Same output resolution/ratio as ShareCard's CARD_WIDTH/CARD_HEIGHT —
// kept as separate local constants rather than importing ShareCard's
// (which would couple this file to that one for no reason beyond a shared
// number) since a 9:16 story shape is just this feature's own requirement
// too, not something that needs to change in lockstep with ShareCard's.
export const CARD_WIDTH = 360;
export const CARD_HEIGHT = 640;

export function CoupleCompatibilityShareCard({
  lang, percentage, title, resultLabel, agreedRounds, totalRounds,
}: CoupleCompatibilityShareCardProps) {
  const t = translations[lang];
  const isRtl = lang === "AR";

  return (
    <View style={[styles.card, { width: CARD_WIDTH, height: CARD_HEIGHT }]}>
      <LinearGradient
        colors={[CoupleColors.to + "40", "transparent", "transparent"]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFillObject}
      />

      <View style={styles.content}>
        <View style={styles.topSection}>
          <Text style={styles.wordmark}>efred</Text>
        </View>

        <View style={styles.middleSection}>
          <Text style={[styles.title, isRtl && styles.centerRtl]} numberOfLines={3}>
            {title}
          </Text>
          <Text style={styles.percentage}>{percentage}%</Text>
          <View style={styles.meterTrack}>
            <View style={[styles.meterFill, { width: `${percentage}%` }]} />
          </View>
          <Text style={[styles.resultLabel, isRtl && styles.centerRtl]} numberOfLines={3}>
            {resultLabel}
          </Text>
          <View style={styles.countPill}>
            <Text style={styles.countPillTxt}>{t.couple.questionsAgreedLabel(agreedRounds, totalRounds)}</Text>
          </View>
        </View>

        <View style={styles.bottomSection}>
          <Text style={[styles.hookTxt, isRtl && styles.centerRtl]}>{t.share.hookLine}</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.bg,
    overflow: "hidden",
  },
  content: {
    flex: 1,
    paddingHorizontal: 28,
    paddingVertical: 40,
    justifyContent: "space-between",
  },
  topSection: { alignItems: "center" },
  wordmark: { fontSize: 30, fontWeight: "900", color: Colors.text, letterSpacing: -1 },

  middleSection: { alignItems: "center", gap: Spacing.md },
  title: {
    fontSize: 24,
    fontWeight: "800",
    color: Colors.text,
    textAlign: "center",
    lineHeight: 32,
  },
  percentage: { fontSize: 72, fontWeight: "900", color: CoupleColors.to, marginTop: Spacing.sm },
  meterTrack: {
    width: "100%", height: 14, borderRadius: BorderRadius.full, backgroundColor: Colors.surfaceHigh,
    overflow: "hidden", borderWidth: 1, borderColor: Colors.border,
  },
  meterFill: { height: "100%", borderRadius: BorderRadius.full, backgroundColor: CoupleColors.to },
  resultLabel: {
    fontSize: 19,
    fontWeight: "700",
    color: Colors.text,
    textAlign: "center",
    lineHeight: 26,
  },
  countPill: {
    backgroundColor: CoupleColors.to + "26",
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    borderColor: CoupleColors.to,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  countPillTxt: { fontSize: 13, fontWeight: "700", color: CoupleColors.to },

  bottomSection: { alignItems: "center" },
  hookTxt: {
    fontSize: 15,
    fontWeight: "700",
    color: Colors.text,
    textAlign: "center",
  },

  centerRtl: { writingDirection: "rtl" },
});
