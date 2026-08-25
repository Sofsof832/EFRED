// components/SectionHeaderLine.tsx
// Shared section-header treatment: emoji + the label in gold (purple-theme
// visual-language rule: section headers are always gold, bold) + a thin
// gold-to-transparent gradient rule filling the remaining row width.
// Purely presentational — no data fetching, no navigation, nothing to
// keep in sync with a parent.
//
// `color` is an optional override, kept for the rare case a caller has a
// real semantic reason to diverge (e.g. an admin stat category color) —
// omit it and every section header matches everywhere else in the app.
//
// Gradient direction is RTL-aware: the rule always fades AWAY from the
// label (opaque where it meets the label, transparent at the far edge),
// which means its start/end x must flip when flexRow(isRtl) reverses the
// row (the rule ends up on the label's other side, not just visually
// mirrored — LinearGradient's start/end coordinates don't auto-flip with
// row-reverse on their own).
import React from "react";
import { View, Text, StyleSheet, type ViewStyle } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Typography, Spacing, Colors } from "../constants/design";
import { flexRow } from "../lib/rtl";

interface SectionHeaderLineProps {
  emoji: string;
  label: string;
  color?: string;
  isRtl: boolean;
  style?: ViewStyle;
}

export function SectionHeaderLine({ emoji, label, color = Colors.gold, isRtl, style }: SectionHeaderLineProps) {
  return (
    <View style={[styles.row, flexRow(isRtl), style]}>
      <Text style={styles.emoji}>{emoji}</Text>
      <Text style={[styles.label, { color }, isRtl && styles.rtl]} numberOfLines={1}>
        {label}
      </Text>
      <LinearGradient
        colors={[color, color + "00"]}
        start={isRtl ? { x: 1, y: 0 } : { x: 0, y: 0 }}
        end={isRtl ? { x: 0, y: 0 } : { x: 1, y: 0 }}
        style={styles.rule}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { alignItems: "center", gap: Spacing.xs, marginBottom: Spacing.sm },
  emoji: { fontSize: 13 },
  label: { ...Typography.label, textTransform: "uppercase", letterSpacing: 1.2, fontWeight: "800" },
  rtl: { textAlign: "right", writingDirection: "rtl" },
  rule: { flex: 1, height: 2, borderRadius: 1 },
});
