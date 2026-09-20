// components/ShareCard.tsx
// The share-as-image feature's actual visual: a 9:16 (1080x1920 once
// captured) Instagram-story-shaped card, rendered off-screen and grabbed
// via react-native-view-shot (see lib/share.ts) then handed to the native
// share sheet via expo-sharing. Three variants:
//   - "answer": Heute (Home) screen, right after the player submits.
//   - "winner": Party results, for a round the player actually won —
//     adds the gold "🏆 Gewonnen!" ribbon and (optionally) the vote count.
//   - "result": Party results, for a round the player DIDN'T win (Bug #6:
//     previously only winners could share at all) — same quote card as
//     "answer" plus their vote count, and a second, smaller quote block
//     below it showing the winning answer/votes for comparison
//     (winnerText/winnerVotes), omitted if the two answers are identical.
// Pure presentational component — no store reads, no animation triggers.
// All text data arrives via props so callers control exactly what's on
// screen the instant it's captured.

import React from "react";
import { View, Text, StyleSheet } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Colors, StyleColors, Spacing, BorderRadius, type StyleKey } from "../constants/design";
import { translations, type Lang } from "../lib/i18n";
import { flexRow } from "../lib/rtl";
import { Companion } from "./Companion";
import type { CompanionDef, CompanionStage } from "../lib/companions";
import { rankForLevel } from "../lib/ranks";

export interface ShareCardProps {
  variant: "answer" | "winner" | "result";
  lang: Lang;
  questionText: string;
  answerText: string;
  // Null for Heute (Home) answers since Phase 2 — no more self-picked
  // style there. Party's "winner"/"result" variants still always have one.
  style: StyleKey | null;
  username: string;
  level: number;
  companion: CompanionDef | null;
  companionStage: CompanionStage;
  // Shown for "winner" and "result" (the player's own vote count either way).
  votes?: number;
  // "result" only — the winning answer's text/votes, for comparison.
  winnerText?: string;
  winnerVotes?: number;
  // Phase 10 P0 — the deep link back into EFRED, printed on the card
  // itself (see lib/share.ts's answerDeepLink/profileDeepLink). Optional:
  // omitted entirely when the caller has no real identifier yet (e.g. the
  // answer hasn't synced to the backend) rather than showing a broken/
  // placeholder link.
  shareLink?: string;
}

const STYLE_EMOJI: Record<StyleKey, string> = {
  funny: "😂",
  honest: "💙",
  brave: "🔥",
  empathy: "🤝",
};

// Output resolution once captured (see the ViewShot `options` at each call
// site) — this component itself renders at CARD_W/CARD_H dp so the 9:16
// ratio is exact regardless of device pixel density.
export const CARD_WIDTH = 360;
export const CARD_HEIGHT = 640;

// Plain component, not a forwardRef — the capture ref belongs on the
// <ViewShot> wrapper each call site renders around this (see lib/share.ts
// and its two call sites), not on ShareCard itself.
export function ShareCard({
  variant, lang, questionText, answerText, style, username, level, companion, companionStage, votes,
  winnerText, winnerVotes, shareLink,
}: ShareCardProps) {
  const t = translations[lang];
  const isRtl = lang === "AR";
  const accentColor = style ? StyleColors[style] : Colors.accent;

  return (
    <View style={[styles.card, { width: CARD_WIDTH, height: CARD_HEIGHT }]}>
      {/* Dark premium background + a subtle tint in the answer's own
          style color, tying the card's palette to the emotional style
          the same way the in-app answer cards do. */}
      <LinearGradient
        colors={[accentColor + "40", "transparent", "transparent"]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFillObject}
      />

      {companion && (
        <View
          pointerEvents="none"
          style={[styles.companionCorner, { [isRtl ? "left" : "right"]: 14 } as any]}
        >
          <Companion type={companion.id} stage={companionStage} size={96} />
        </View>
      )}

      <View style={styles.content}>
        {/* ── Top: wordmark + (winner variant) trophy ribbon ── */}
        <View style={styles.topSection}>
          <Text style={styles.wordmark}>efred</Text>
          {variant === "winner" && (
            <View style={styles.winnerBadge}>
              <Text style={styles.winnerBadgeTxt}>🏆 {t.share.wonBadge}</Text>
            </View>
          )}
        </View>

        {/* ── Middle: question + styled answer quote ── */}
        <View style={styles.middleSection}>
          <Text style={[styles.question, isRtl && styles.centerRtl]} numberOfLines={5}>
            {questionText}
          </Text>

          <View style={[styles.quoteCard, { borderColor: accentColor, backgroundColor: accentColor + "1A" }]}>
            {style && (
              <View style={[styles.styleBadge, { backgroundColor: accentColor + "26" }]}>
                <Text style={styles.styleBadgeEmoji}>{STYLE_EMOJI[style]}</Text>
                <Text style={[styles.styleBadgeTxt, { color: accentColor }]}>{t.common.styles[style]}</Text>
              </View>
            )}
            <Text style={[styles.answerTxt, isRtl && styles.centerRtl]} numberOfLines={8}>
              “{answerText}”
            </Text>
            {(variant === "winner" || variant === "result") && typeof votes === "number" && (
              <Text style={styles.votesTxt}>❤️ {votes}</Text>
            )}
          </View>

          {variant === "result" && winnerText && winnerText !== answerText && (
            <View style={[styles.quoteCard, styles.winnerQuoteCard]}>
              <Text style={styles.winnerQuoteLabel}>🏆 {t.share.winningAnswerLabel}</Text>
              <Text style={[styles.answerTxt, styles.winnerQuoteTxt, isRtl && styles.centerRtl]} numberOfLines={5}>
                “{winnerText}”
              </Text>
              {typeof winnerVotes === "number" && (
                <Text style={styles.votesTxt}>❤️ {winnerVotes}</Text>
              )}
            </View>
          )}
        </View>

        {/* ── Bottom: username/level/rank + the viral hook line ── */}
        <View style={styles.bottomSection}>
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
  // No zIndex: rendered before `content` in the tree, so it naturally
  // stacks *behind* the wordmark/text (document order), never covering it.
  companionCorner: {
    position: "absolute",
    top: 10,
  },
  content: {
    flex: 1,
    paddingHorizontal: 28,
    paddingVertical: 40,
    justifyContent: "space-between",
  },

  // minHeight reserves room below the wordmark for the corner companion
  // avatar (see companionCorner) so it never overlaps middleSection's
  // question/quote card, even at its larger evolution-stage scale.
  topSection: { alignItems: "center", gap: Spacing.sm, minHeight: 108 },
  wordmark: { fontSize: 30, fontWeight: "900", color: Colors.text, letterSpacing: -1 },
  winnerBadge: {
    backgroundColor: Colors.amberDim,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    borderColor: Colors.amber,
    paddingHorizontal: 16,
    paddingVertical: 6,
  },
  winnerBadgeTxt: { fontSize: 15, fontWeight: "800", color: Colors.amber },

  middleSection: { alignItems: "center", gap: Spacing.lg },
  question: {
    fontSize: 28,
    fontWeight: "800",
    color: Colors.text,
    textAlign: "center",
    lineHeight: 36,
    letterSpacing: -0.3,
  },
  quoteCard: {
    width: "100%",
    borderRadius: BorderRadius.xl,
    borderWidth: 1.5,
    padding: Spacing.lg,
    gap: Spacing.md,
    alignItems: "center",
  },
  styleBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: BorderRadius.full,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  styleBadgeEmoji: { fontSize: 14 },
  styleBadgeTxt: { fontSize: 13, fontWeight: "700" },
  answerTxt: {
    fontSize: 19,
    fontWeight: "600",
    fontStyle: "italic",
    color: Colors.text,
    textAlign: "center",
    lineHeight: 27,
  },
  votesTxt: { fontSize: 15, fontWeight: "700", color: Colors.amber },

  // The "result" variant's secondary quote card — the winning answer,
  // shown smaller/dimmer than the player's own so their answer stays the
  // visual focus of the card.
  winnerQuoteCard: {
    borderColor: Colors.amber,
    backgroundColor: Colors.amber + "1A",
    padding: Spacing.md,
    gap: Spacing.sm,
  },
  winnerQuoteLabel: { fontSize: 13, fontWeight: "800", color: Colors.amber, textTransform: "uppercase", letterSpacing: 0.5 },
  winnerQuoteTxt: { fontSize: 16 },

  bottomSection: { alignItems: "center", gap: Spacing.md },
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

  // Centered text that must still get correct Arabic shaping — see the
  // same-named style's rationale in app/(tabs)/index.tsx: writingDirection
  // only, never textAlign:"right" (that would pull centered content to
  // one edge instead of keeping it centered).
  centerRtl: { writingDirection: "rtl" },
});
