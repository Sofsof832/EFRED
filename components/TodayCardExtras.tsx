// components/TodayCardExtras.tsx
// The small pieces the 5-card day (lib/dailyFive.ts, supabase/sql/
// daily_five.sql) adds to Heute's playing card and table:
//   on the ivory card: CurrentBadge ("🔴 Aktuell"), NewsContext ("Worum
//   geht's?" + source link), ChoiceChips (pick your side), PlayedChoice;
//   on the dark table: ChoiceSplitView ("So sieht's die Welt"), ChoiceTag.
// Purely presentational — app/(tabs)/index.tsx owns all state.
import React, { useState } from "react";
import { View, Text, TouchableOpacity, StyleSheet, Linking } from "react-native";
import { Colors, Spacing, Typography, BorderRadius } from "../constants/design";
import { CARD_PAPER } from "./PlayingCard";
import { flexRow } from "../lib/rtl";
import type { Lang, Translations } from "../lib/i18n";
import { optionChipText, type AnswerOption, type ChoiceSplit } from "../lib/dailyFive";

type T = Translations["today5"];
const rtlText = { textAlign: "right" as const, writingDirection: "rtl" as const };

// ── On the card ────────────────────────────────────────────────
export function CurrentBadge({ t, isRtl }: { t: T; isRtl: boolean }) {
  return (
    <View style={[styles.currentBadge, { alignSelf: "center" }, isRtl && { flexDirection: "row-reverse" }]}>
      <View style={styles.currentDot} />
      <Text style={styles.currentTxt}>{t.currentBadge}</Text>
    </View>
  );
}

export function NewsContext({ t, isRtl, context, source, ink }: {
  t: T;
  isRtl: boolean;
  context: string;
  source: { name: string; url: string } | null;
  ink: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.contextWrap}>
      <TouchableOpacity
        onPress={() => setOpen((v) => !v)}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        hitSlop={{ top: 6, bottom: 6, left: 10, right: 10 }}
        style={{ alignSelf: "center" }}
      >
        <Text style={[styles.contextToggle, { color: ink }]}>{open ? t.contextHide : t.contextToggle}</Text>
      </TouchableOpacity>
      {open && (
        <View style={styles.contextBox}>
          <Text style={[styles.contextTxt, isRtl && rtlText]}>{context}</Text>
          {source && (
            <Text
              style={[styles.contextSource, { color: ink }, isRtl && rtlText]}
              onPress={() => { Linking.openURL(source.url).catch(() => {}); }}
              accessibilityRole="link"
            >
              {t.sourceLabel(source.name)}
            </Text>
          )}
        </View>
      )}
    </View>
  );
}

export function ChoiceChips({ t, lang, isRtl, options, selected, onSelect, ink }: {
  t: T;
  lang: Lang;
  isRtl: boolean;
  options: AnswerOption[];
  selected: number | null;
  onSelect: (index: number) => void;
  ink: string;
}) {
  return (
    <View style={styles.choiceWrap}>
      <Text style={[styles.choiceHint, isRtl && { writingDirection: "rtl" }]}>
        {selected === null ? t.pickSideHint : t.pickSideDone}
      </Text>
      <View style={[styles.choiceRow, flexRow(isRtl)]} accessibilityRole="radiogroup">
        {options.map((opt, i) => {
          const on = selected === i;
          const label = optionChipText(opt, lang);
          return (
            <TouchableOpacity
              key={i}
              onPress={() => onSelect(i)}
              activeOpacity={0.8}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              accessibilityLabel={t.choiceChipA11y(label)}
              style={[styles.choiceChip, on ? { backgroundColor: ink, borderColor: ink } : { borderColor: CARD_PAPER.wellBorder }]}
            >
              <Text style={[styles.choiceChipTxt, { color: on ? "#FFFFFF" : CARD_PAPER.ink }]} numberOfLines={1}>{label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

// The player's own pick, printed on the played card above their answer.
// No global RTL layout in this app: the chip sits on the reading start.
export function PlayedChoice({ lang, option, ink, isRtl }: { lang: Lang; option: AnswerOption; ink: string; isRtl: boolean }) {
  return (
    <View style={[styles.playedChoice, { borderColor: ink + "55", backgroundColor: ink + "12", alignSelf: isRtl ? "flex-end" : "flex-start" }]}>
      <Text style={[styles.playedChoiceTxt, { color: ink }]} numberOfLines={1}>{optionChipText(option, lang)}</Text>
    </View>
  );
}

// ── On the table ───────────────────────────────────────────────
export function ChoiceTag({ lang, option, isRtl }: { lang: Lang; option: AnswerOption; isRtl: boolean }) {
  return (
    <View style={[styles.choiceTag, { alignSelf: isRtl ? "flex-end" : "flex-start" }]}>
      <Text style={styles.choiceTagTxt} numberOfLines={1}>{optionChipText(option, lang)}</Text>
    </View>
  );
}

export function ChoiceSplitView({ t, lang, isRtl, options, split, ownChoice }: {
  t: T;
  lang: Lang;
  isRtl: boolean;
  options: AnswerOption[];
  split: ChoiceSplit;
  ownChoice: number | null;
}) {
  return (
    <View style={styles.splitCard} accessibilityRole="summary">
      <View style={[styles.splitHead, flexRow(isRtl)]}>
        <Text style={[styles.splitTitle, isRtl && rtlText]}>🌍 {t.splitTitle}</Text>
        <Text style={styles.splitVotes}>{t.splitVotes(split.total)}</Text>
      </View>
      {options.map((opt, i) => {
        const mine = ownChoice === i;
        const pct = split.percents[i] ?? 0;
        return (
          <View key={i} style={styles.splitRow} accessible accessibilityLabel={`${optionChipText(opt, lang)}: ${pct}%${mine ? `, ${t.splitYou}` : ""}`}>
            <View style={[styles.splitLabelRow, flexRow(isRtl)]}>
              <Text style={[styles.splitLabel, mine && styles.splitLabelMine, isRtl && rtlText]} numberOfLines={1}>
                {optionChipText(opt, lang)}{mine ? `  · ${t.splitYou}` : ""}
              </Text>
              <Text style={[styles.splitPct, mine && styles.splitLabelMine]}>{pct}%</Text>
            </View>
            {/* Static width — no animation, nothing native-driven here. */}
            <View style={[styles.splitTrack, isRtl && { transform: [{ scaleX: -1 }] }]}>
              <View style={[styles.splitFill, { width: `${pct}%`, backgroundColor: mine ? Colors.gold : Colors.accent }]} />
            </View>
          </View>
        );
      })}
      {split.total <= 1 && <Text style={[styles.splitEmpty, isRtl && rtlText]}>{t.splitEmpty}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  currentBadge: {
    flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 10,
    borderRadius: BorderRadius.full, paddingHorizontal: 10, paddingVertical: 3,
    backgroundColor: "rgba(185,28,28,0.08)", borderWidth: 1, borderColor: "rgba(185,28,28,0.35)",
  },
  currentDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: "#B91C1C" },
  currentTxt: { fontSize: 11, fontWeight: "900", letterSpacing: 1, color: "#B91C1C", textTransform: "uppercase" },

  contextWrap: { marginTop: 10, alignItems: "stretch" },
  contextToggle: { fontSize: 13, fontWeight: "800", textAlign: "center" },
  contextBox: {
    marginTop: 8, borderRadius: 12, padding: 12, gap: 6,
    backgroundColor: CARD_PAPER.well, borderWidth: 1, borderColor: CARD_PAPER.hairline,
  },
  contextTxt: { fontSize: 14, lineHeight: 20, fontWeight: "500", color: CARD_PAPER.ink },
  contextSource: { fontSize: 12, fontWeight: "800" },

  choiceWrap: { marginTop: 16, gap: 8 },
  choiceHint: { fontSize: 12, fontWeight: "800", color: CARD_PAPER.sub, textAlign: "center", letterSpacing: 0.3 },
  choiceRow: { flexWrap: "wrap", justifyContent: "center", gap: 8 },
  choiceChip: {
    borderWidth: 1.5, borderRadius: BorderRadius.full, paddingVertical: 9, paddingHorizontal: 14,
    minHeight: 40, justifyContent: "center", maxWidth: "100%",
  },
  choiceChipTxt: { fontSize: 15, fontWeight: "800" },

  playedChoice: {
    borderWidth: 1, borderRadius: BorderRadius.full,
    paddingVertical: 3, paddingHorizontal: 10, marginBottom: 6, maxWidth: "100%",
  },
  playedChoiceTxt: { fontSize: 13, fontWeight: "800" },

  choiceTag: {
    borderRadius: BorderRadius.full, paddingVertical: 2, paddingHorizontal: 9,
    backgroundColor: Colors.accentDim, borderWidth: 1, borderColor: Colors.border, marginBottom: 6, maxWidth: "100%",
  },
  choiceTagTxt: { ...Typography.caption, color: Colors.sub, fontWeight: "800" },

  splitCard: {
    marginTop: Spacing.sm, marginBottom: Spacing.md, padding: Spacing.md, gap: 10,
    borderRadius: BorderRadius.lg, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border,
  },
  splitHead: { alignItems: "center", justifyContent: "space-between", gap: Spacing.sm },
  splitTitle: { fontSize: 15, fontWeight: "900", color: Colors.text, flexShrink: 1 },
  splitVotes: { ...Typography.caption, color: Colors.muted, fontWeight: "700" },
  splitRow: { gap: 5 },
  splitLabelRow: { alignItems: "center", justifyContent: "space-between", gap: Spacing.sm },
  splitLabel: { fontSize: 14, fontWeight: "700", color: Colors.sub, flexShrink: 1 },
  splitLabelMine: { color: Colors.gold, fontWeight: "900" },
  splitPct: { fontSize: 14, fontWeight: "900", color: Colors.text, minWidth: 40, textAlign: "right" },
  splitTrack: { height: 8, borderRadius: 4, backgroundColor: Colors.well, overflow: "hidden" },
  splitFill: { height: "100%", borderRadius: 4 },
  splitEmpty: { ...Typography.caption, color: Colors.muted, fontWeight: "600" },
});
