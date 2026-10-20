// components/DailySummaryShareCard.tsx
// The "share all 3" sibling of ShareCard.tsx: same premium dark-card
// visual language (gradient tint, style-colored quote cards, wordmark),
// but stacks all of today's daily Q&A pairs into a single image instead
// of one answer, capped off with the player's companion + username.
// Rendered off-screen and captured via the same lib/share.ts
// captureAndShare() flow — see the "📤 Alle teilen" button on the
// end-of-day screen in app/(tabs)/index.tsx.
// Pure presentational component — no store reads, no animation triggers.
// All text data arrives via props so the caller controls exactly what's
// on screen the instant it's captured.

import React from "react";
import { View, Text, StyleSheet } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Colors, StyleColors, Spacing, BorderRadius, type StyleKey } from "../constants/design";
import { translations, type Lang } from "../lib/i18n";
import { flexRow } from "../lib/rtl";
import { Companion } from "./Companion";
import type { CompanionDef, CompanionStage } from "../lib/companions";
import { rankForLevel } from "../lib/ranks";

export interface DailyQA {
  questionText: string;
  answerText: string;
  // Null since Phase 2 — Heute answers no longer self-select a style.
  style: StyleKey | null;
}

export interface DailySummaryShareCardProps {
  lang: Lang;
  items: DailyQA[];
  username: string;
  level: number;
  companion: CompanionDef | null;
  companionStage: CompanionStage;
  // Phase 10 P0 — see ShareCard.tsx's same-named prop. This card has no
  // single answer id (it's 3 Q&A pairs), so callers pass a profile deep
  // link instead (lib/share.ts's profileDeepLink) — omitted when there's
  // no signed-in user to link to.
  shareLink?: string;
}

const STYLE_EMOJI: Record<StyleKey, string> = {
  funny: "😂",
  honest: "💙",
  brave: "🔥",
  empathy: "🤝",
};

// See ShareCard.tsx's CARD_WIDTH/CARD_HEIGHT for the capture-resolution
// rationale — same idea, just a taller card to fit 3 stacked Q&A blocks.
export const CARD_WIDTH = 360;
export const CARD_HEIGHT = 780;
// The 5-card day: four or five blocks in a compact layout (question on one
// line, answer on two) and a slightly taller card. Callers size the capture
// with this instead of CARD_HEIGHT.
export function summaryCardHeight(itemCount: number): number {
  return itemCount > 3 ? 900 : CARD_HEIGHT;
}

export function DailySummaryShareCard({
  lang, items, username, level, companion, companionStage, shareLink,
}: DailySummaryShareCardProps) {
  const t = translations[lang];
  const isRtl = lang === "AR";
  const compact = items.length > 3;

  return (
    <View style={[styles.card, { width: CARD_WIDTH, height: summaryCardHeight(items.length) }]}>
      <LinearGradient
        colors={[Colors.accent + "30", "transparent", "transparent"]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFillObject}
      />

      <View style={styles.content}>
        {/* ── Top: wordmark + subhead ── */}
        <View style={styles.topSection}>
          <Text style={styles.wordmark}>efred</Text>
          <Text style={[styles.subhead, isRtl && styles.centerRtl]}>{t.share.shareAllSubhead}</Text>
        </View>

        {/* ── Middle: one styled quote block per daily question ── */}
        <View style={[styles.qaList, compact && styles.qaListCompact]}>
          {items.map((item, i) => {
            const accentColor = item.style ? StyleColors[item.style] : Colors.accent;
            return (
              <View
                key={i}
                style={[styles.quoteCard, compact && styles.quoteCardCompact, { borderColor: accentColor, backgroundColor: accentColor + "1A" }]}
              >
                {item.style && (
                  <View style={[styles.styleBadge, { backgroundColor: accentColor + "26" }]}>
                    <Text style={styles.styleBadgeEmoji}>{STYLE_EMOJI[item.style]}</Text>
                    <Text style={[styles.styleBadgeTxt, { color: accentColor }]}>{t.common.styles[item.style]}</Text>
                  </View>
                )}
                <Text style={[styles.question, isRtl && styles.centerRtl]} numberOfLines={compact ? 1 : 2}>
                  {item.questionText}
                </Text>
                <Text style={[styles.answerTxt, compact && styles.answerTxtCompact, isRtl && styles.centerRtl]} numberOfLines={compact ? 2 : 3}>
                  “{item.answerText}”
                </Text>
              </View>
            );
          })}
        </View>

        {/* ── Bottom: companion + username/level/rank + the viral hook line ── */}
        <View style={styles.bottomSection}>
          {companion && <Companion type={companion.id} stage={companionStage} size={64} />}
          <View style={[styles.badgeRow, flexRow(isRtl)]}>
            <View style={styles.levelPill}>
              <Text style={styles.levelPillTxt}>{t.share.levelBadge(level)}</Text>
            </View>
            <View style={styles.rankPill}>
              <Text style={styles.rankPillTxt}>{t.ranks.titles[rankForLevel(level)]}</Text>
            </View>
          </View>
          <Text style={styles.username}>@{username}</Text>
          <Text style={[styles.hookTxt, isRtl && styles.centerRtl]}>{t.share.hookLine}</Text>
          {shareLink && (
            <View style={styles.linkWrap}>
              <Text style={styles.linkHint}>{t.share.linkHint}</Text>
              <Text style={styles.linkTxt} numberOfLines={1}>{shareLink}</Text>
            </View>
          )}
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
    paddingHorizontal: 24,
    paddingVertical: 32,
    justifyContent: "space-between",
  },

  topSection: { alignItems: "center", gap: Spacing.xs },
  wordmark: { fontSize: 26, fontWeight: "900", color: Colors.text, letterSpacing: -1 },
  subhead: { fontSize: 13, fontWeight: "700", color: Colors.sub },

  qaList: { gap: Spacing.sm },
  qaListCompact: { gap: 6 },
  quoteCard: {
    width: "100%",
    borderRadius: BorderRadius.lg,
    borderWidth: 1.5,
    padding: Spacing.md,
    gap: Spacing.xs,
    alignItems: "center",
  },
  quoteCardCompact: { paddingVertical: 10, paddingHorizontal: Spacing.md, gap: 2 },
  styleBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: BorderRadius.full,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  styleBadgeEmoji: { fontSize: 12 },
  styleBadgeTxt: { fontSize: 11, fontWeight: "700" },
  question: {
    fontSize: 14,
    fontWeight: "700",
    color: Colors.text,
    textAlign: "center",
    lineHeight: 18,
  },
  answerTxt: {
    fontSize: 15,
    fontWeight: "600",
    fontStyle: "italic",
    color: Colors.text,
    textAlign: "center",
    lineHeight: 20,
  },
  answerTxtCompact: { fontSize: 14, lineHeight: 19 },

  bottomSection: { alignItems: "center", gap: Spacing.sm },
  badgeRow: { alignItems: "center", gap: 8 },
  levelPill: {
    backgroundColor: Colors.accentDim,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    borderColor: Colors.accent,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  levelPillTxt: { fontSize: 12, fontWeight: "800", color: Colors.accent },
  rankPill: {
    backgroundColor: Colors.amberDim,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    borderColor: Colors.amber,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  rankPillTxt: { fontSize: 12, fontWeight: "800", color: Colors.amber },
  username: { fontSize: 15, fontWeight: "700", color: Colors.sub },
  hookTxt: {
    fontSize: 15,
    fontWeight: "700",
    color: Colors.text,
    textAlign: "center",
  },
  linkWrap: { alignItems: "center", gap: 2, marginTop: 2 },
  linkHint: { fontSize: 11, fontWeight: "600", color: Colors.muted },
  linkTxt: { fontSize: 12, fontWeight: "700", color: Colors.sub },

  // See ShareCard.tsx's same-named style for the writingDirection-only
  // RTL centering rationale.
  centerRtl: { writingDirection: "rtl" },
});
