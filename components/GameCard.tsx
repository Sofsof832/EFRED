// components/GameCard.tsx
// One game on the Party tab's picker, drawn as a playing card from the
// same deck as Heute's question card (components/PlayingCard.tsx paper and
// ink): a corner index (game emoji + player range) at the reading start,
// its mirror at the opposite corner, the mode's own color as a thin band,
// title + a one-line pitch. "Dimmed" (still tappable) when it doesn't fit
// the player count picked above it. Cards deal in with a short stagger
// (opacity/transform only, native driver; instant with reduce motion).
import React, { useEffect, useRef } from "react";
import { View, Text, TouchableOpacity, StyleSheet, Animated, type StyleProp, type ViewStyle } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { CARD_PAPER } from "./PlayingCard";
import { useReduceMotion } from "./CompanionFX";
import { Colors, Spacing, BorderRadius, TextOnGold } from "../constants/design";
import { flexRow } from "../lib/rtl";

interface Props {
  emoji: string;
  title: string;
  pitch: string;
  players: string;
  accent: string;
  isRtl: boolean;
  // "passt ✓" when it fits the picked count, "ab 3" when it doesn't
  tag?: { label: string; tone: "fits" | "notYet" } | null;
  dimmed?: boolean;
  dealIndex?: number;
  onPress?: () => void;
  disabled?: boolean;
  busy?: boolean;
  children?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}

export function GameCard({
  emoji, title, pitch, players, accent, isRtl, tag, dimmed, dealIndex = 0, onPress, disabled, busy, children, style,
}: Props) {
  const reduceMotion = useReduceMotion();
  const deal = useRef(new Animated.Value(reduceMotion ? 1 : 0)).current;

  useEffect(() => {
    if (reduceMotion) { deal.setValue(1); return; }
    deal.setValue(0);
    const anim = Animated.timing(deal, { toValue: 1, duration: 320, delay: 60 * dealIndex, useNativeDriver: true });
    anim.start();
    // Fail-safe: a card must never stay invisible if the animation is
    // interrupted (tab switch mid-deal, JS thread hiccup).
    const t = setTimeout(() => deal.setValue(1), 60 * dealIndex + 700);
    return () => { anim.stop(); clearTimeout(t); };
  }, [deal, dealIndex, reduceMotion]);

  const dealStyle = {
    opacity: deal,
    transform: [
      { translateY: deal.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) },
      { rotate: deal.interpolate({ inputRange: [0, 1], outputRange: [isRtl ? "2deg" : "-2deg", "0deg"] }) },
    ] as const,
  };

  const face = (
    <View style={[styles.shadow, dimmed && styles.dimmed]}>
      <View style={styles.clip}>
        <LinearGradient colors={CARD_PAPER.face} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
        <View style={[styles.band, { backgroundColor: accent }]} />
        <Text style={[styles.watermark, isRtl ? { left: -6 } : { right: -6 }]} numberOfLines={1}>{emoji}</Text>

        <View style={[styles.indexRow, flexRow(isRtl)]}>
          <View style={styles.index}>
            <Text style={styles.indexEmoji}>{emoji}</Text>
            <Text style={[styles.indexPlayers, { color: CARD_PAPER.ink }]} numberOfLines={1}>{players}</Text>
          </View>
          {tag && (
            <View style={[styles.tag, tag.tone === "fits" ? styles.tagFits : styles.tagNotYet]}>
              <Text style={[styles.tagTxt, tag.tone === "fits" ? styles.tagTxtFits : styles.tagTxtNotYet]}>{tag.label}</Text>
            </View>
          )}
        </View>

        <View style={styles.body}>
          <Text style={[styles.title, isRtl && styles.rtl]} numberOfLines={2}>{title}</Text>
          <Text style={[styles.pitch, isRtl && styles.rtl]} numberOfLines={3}>{pitch}</Text>
        </View>

        {children}

        <Text style={[styles.cornerMirror, isRtl ? { left: 8 } : { right: 8 }]}>{emoji}</Text>
        {busy && <View style={styles.busyVeil} />}
      </View>
    </View>
  );

  return (
    <Animated.View style={[styles.wrap, style, dealStyle]}>
      {onPress ? (
        <TouchableOpacity onPress={onPress} disabled={disabled} activeOpacity={0.88} accessibilityRole="button" accessibilityLabel={title}>
          {face}
        </TouchableOpacity>
      ) : face}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { width: "48.5%", marginBottom: Spacing.sm },
  rtl: { textAlign: "right", writingDirection: "rtl" },
  shadow: {
    borderRadius: 14,
    backgroundColor: "#F7EEDD",
    shadowColor: "#000",
    shadowOpacity: 0.28,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 5,
  },
  dimmed: { opacity: 0.55 },
  clip: {
    borderRadius: 14,
    overflow: "hidden",
    minHeight: 176,
    borderWidth: 1,
    borderColor: CARD_PAPER.hairline,
    paddingBottom: 26,
  },
  band: { height: 6, width: "100%" },
  watermark: { position: "absolute", top: 34, fontSize: 84, opacity: 0.07 },
  indexRow: { alignItems: "flex-start", justifyContent: "space-between", paddingHorizontal: 10, paddingTop: 8 },
  index: { alignItems: "center", minWidth: 30 },
  indexEmoji: { fontSize: 20, lineHeight: 24 },
  indexPlayers: { fontSize: 10, fontWeight: "800", letterSpacing: 0.3, marginTop: 1 },
  tag: { borderRadius: BorderRadius.full, paddingHorizontal: 8, paddingVertical: 3, marginTop: 2 },
  tagFits: { backgroundColor: Colors.gold },
  tagNotYet: { backgroundColor: CARD_PAPER.well, borderWidth: 1, borderColor: CARD_PAPER.wellBorder },
  tagTxt: { fontSize: 10, fontWeight: "800" },
  tagTxtFits: { color: TextOnGold },
  tagTxtNotYet: { color: CARD_PAPER.muted },
  body: { paddingHorizontal: 12, paddingTop: 6, gap: 4 },
  title: { fontSize: 16, lineHeight: 20, fontWeight: "800", color: CARD_PAPER.ink },
  pitch: { fontSize: 12, lineHeight: 16, color: CARD_PAPER.sub },
  cornerMirror: { position: "absolute", bottom: 6, fontSize: 13, opacity: 0.5, transform: [{ rotate: "180deg" }] },
  busyVeil: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(255,253,247,0.6)" },
});
