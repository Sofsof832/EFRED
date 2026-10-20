// components/SocialPayoffCard.tsx
// Strategic realignment Block 1 — "first answer → social payoff". Shown in
// Heute's results phase right under the player's own answer while their
// companion is still forming (no received reactions yet) or right after
// their first answer (lib/firstAnswer.ts), so posting doesn't feel like
// shouting into an
// empty room: it says who can see the answer, that they can react now,
// which reaction shapes which companion, and offers the two ways to keep
// the loop going (see the live answer page, react to others in the Feed).
//
// Copy only — reads lib/companions.ts for names, changes no companion
// logic. The emoji → style mapping below must match ReactionBar's
// REACTION_EMOJIS / get_style_counts (same table as CompanionShowcase's
// STYLE_EMOJI).
//
// Deliberately never says "your FIRST answer": lib/firstAnswer.ts only
// knows the first answer outside party rooms, not the account's first
// answer anywhere, so the copy must not state it as a fact.
import React from "react";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import { useRouter } from "expo-router";
import { Colors, Spacing, Typography, BorderRadius, type CompanionStyleKey } from "../constants/design";
import { translations, type Lang } from "../lib/i18n";
import { companionForStyle } from "../lib/companions";
import { flexRow } from "../lib/rtl";

const REACTION_LEGEND: { emoji: string; style: CompanionStyleKey }[] = [
  { emoji: "😂", style: "funny" },
  { emoji: "💯", style: "honest" },
  { emoji: "🔥", style: "brave" },
  { emoji: "🤝", style: "empathy" },
  { emoji: "😈", style: "cheeky" },
];

interface SocialPayoffCardProps {
  lang: Lang;
  // Real (persisted) answer id, or null while the optimistic local copy is
  // still being saved — the "see your answer" link only exists once the
  // /answer/<id> page can actually load it.
  answerId: string | null;
}

export function SocialPayoffCard({ lang, answerId }: SocialPayoffCardProps) {
  const router = useRouter();
  const t = translations[lang];
  const isRtl = lang === "AR";
  const lc = lang.toLowerCase() as "de" | "ar" | "en";

  return (
    <View style={styles.card}>
      <Text style={[styles.title, isRtl && styles.rtl]}>{t.socialPayoff.liveTitle}</Text>
      <Text style={[styles.body, isRtl && styles.rtl]}>{t.socialPayoff.body}</Text>

      <View style={[styles.legendRow, flexRow(isRtl)]}>
        {REACTION_LEGEND.map(({ emoji, style }) => (
          <View key={style} style={styles.legendChip}>
            <Text style={styles.legendEmoji}>{emoji}</Text>
            <Text style={styles.legendName} numberOfLines={1}>{companionForStyle(style).names[lc]}</Text>
          </View>
        ))}
      </View>
      <Text style={[styles.legendHint, isRtl && styles.rtl]}>{t.socialPayoff.reactionLegend}</Text>

      <View style={[styles.actions, flexRow(isRtl)]}>
        {answerId && (
          <TouchableOpacity
            style={[styles.btn, styles.btnPrimary]}
            onPress={() => router.push(`/answer/${answerId}`)}
            activeOpacity={0.85}
          >
            <Text style={styles.btnPrimaryTxt} numberOfLines={1}>{t.socialPayoff.seeAnswerCta}</Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity
          style={[styles.btn, styles.btnSecondary]}
          onPress={() => router.push("/(tabs)/feed")}
          activeOpacity={0.85}
        >
          <Text style={styles.btnSecondaryTxt} numberOfLines={1}>🧭 {t.socialPayoff.exploreFeedCta}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.lg,
    marginBottom: Spacing.md,
    gap: Spacing.sm,
  },
  rtl: { textAlign: "right", writingDirection: "rtl" },
  title: { ...Typography.body, fontWeight: "800", color: Colors.text },
  body: { ...Typography.caption, color: Colors.sub },
  legendRow: { flexWrap: "wrap", gap: Spacing.xs, marginTop: Spacing.xs },
  legendChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: Colors.accentDim,
    borderRadius: BorderRadius.full,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  legendEmoji: { fontSize: 14 },
  legendName: { ...Typography.caption, color: Colors.text, fontWeight: "700" },
  legendHint: { ...Typography.caption, color: Colors.muted },
  actions: { gap: Spacing.sm, marginTop: Spacing.xs },
  btn: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: BorderRadius.full,
    paddingVertical: 10,
    paddingHorizontal: Spacing.sm,
  },
  btnPrimary: { backgroundColor: Colors.accent },
  btnPrimaryTxt: { ...Typography.caption, fontWeight: "800", color: "#fff" },
  btnSecondary: { backgroundColor: Colors.surfaceHigh, borderWidth: 1, borderColor: Colors.border },
  btnSecondaryTxt: { ...Typography.caption, fontWeight: "700", color: Colors.text },
});
