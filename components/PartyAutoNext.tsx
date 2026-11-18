// components/PartyAutoNext.tsx
// Reveal screen of the round-based Party modes (Wer hat das gesagt?,
// Hochstapler, Errate meine Antwort): the next round starts by itself after
// a short countdown, so nobody waits for the host to notice the "Weiter"
// button. Every player sees the same countdown; the host's app sends the
// round action when it reaches zero (the screens' useAutoStep), and the
// host can still start the next round early with the button.
import React, { useEffect, useRef, useState } from "react";
import { View, Text, TouchableOpacity, ActivityIndicator, Animated, Easing, StyleSheet } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Colors, Spacing, Typography, BorderRadius, PartyGameTheme } from "../constants/design";

export const PARTY_AUTO_NEXT_SECONDS = 20;

interface Props {
  // a new key restarts the countdown (room id + round)
  runKey: string;
  seconds?: number;
  isLastRound: boolean;
  isHost: boolean;
  busy: boolean;
  onNow: () => void;
  labels: { autoNextIn: (s: number) => string; autoEndIn: (s: number) => string; autoNextNow: string };
  isRtl: boolean;
}

export function PartyAutoNext({ runKey, seconds = PARTY_AUTO_NEXT_SECONDS, isLastRound, isHost, busy, onNow, labels, isRtl }: Props) {
  const [left, setLeft] = useState(seconds);
  const bar = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const endsAt = Date.now() + seconds * 1000;
    setLeft(seconds);
    bar.setValue(1);
    Animated.timing(bar, { toValue: 0, duration: seconds * 1000, easing: Easing.linear, useNativeDriver: false }).start();
    const iv = setInterval(() => {
      const s = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
      setLeft(s);
      if (s === 0) clearInterval(iv);
    }, 250);
    return () => {
      clearInterval(iv);
      bar.stopAnimation();
    };
  }, [runKey, seconds, bar]);

  const text = isLastRound ? labels.autoEndIn(left) : labels.autoNextIn(left);
  const width = bar.interpolate({ inputRange: [0, 1], outputRange: ["0%", "100%"] });

  return (
    <View style={styles.wrap}>
      <Text style={[styles.label, isRtl && styles.rtl]}>{text}</Text>
      <View style={styles.track}>
        <Animated.View style={[styles.fill, { width }]} />
      </View>
      {isHost && (
        <TouchableOpacity onPress={onNow} disabled={busy} activeOpacity={0.85} accessibilityRole="button">
          <LinearGradient
            colors={[PartyGameTheme.accent, PartyGameTheme.accentDark]}
            start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
            style={styles.btn}
          >
            {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.btnTxt}>{labels.autoNextNow}</Text>}
          </LinearGradient>
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignSelf: "stretch", alignItems: "center", gap: Spacing.sm, marginTop: Spacing.md },
  label: { ...Typography.body, fontWeight: "700", color: Colors.text, textAlign: "center" },
  track: { alignSelf: "stretch", height: 6, borderRadius: 3, backgroundColor: Colors.surfaceHigh, overflow: "hidden" },
  fill: { height: 6, borderRadius: 3, backgroundColor: PartyGameTheme.accent },
  btn: { borderRadius: BorderRadius.lg, paddingVertical: Spacing.md, paddingHorizontal: Spacing.xl, alignItems: "center", minWidth: 220 },
  btnTxt: { ...Typography.body, fontWeight: "800", color: "#fff" },
  rtl: { textAlign: "right", writingDirection: "rtl" },
});
