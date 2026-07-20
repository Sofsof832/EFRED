// components/ComboBadge.tsx
// Fiery combo-streak indicator shown in the top corner of Today/Solo/Party
// while winStreak >= 2. Self-positioned (position: absolute) so it drops
// into any screen without touching that screen's own top-bar layout.

import React, { useEffect, useRef } from "react";
import { Animated, Text, StyleSheet } from "react-native";
import { Colors, BorderRadius, Typography } from "../constants/design";

interface ComboBadgeProps {
  streak: number;
  label: string;
  top: number;
  isRtl: boolean;
}

export function ComboBadge({ streak, label, top, isRtl }: ComboBadgeProps) {
  const flicker = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(flicker, { toValue: 0.8, duration: 550, useNativeDriver: true }),
        Animated.timing(flicker, { toValue: 1,   duration: 550, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [flicker]);

  if (streak < 2) return null;

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.badge,
        { top, opacity: flicker },
        isRtl ? { left: 12 } : { right: 12 },
      ]}
    >
      <Text style={styles.txt}>{label}</Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  badge: {
    position: "absolute",
    zIndex: 50,
    backgroundColor: "rgba(220,38,38,0.16)",
    borderWidth: 1,
    borderColor: Colors.red + "88",
    borderRadius: BorderRadius.full,
    paddingHorizontal: 12,
    paddingVertical: 6,
    shadowColor: Colors.red,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 4,
  },
  txt: {
    ...Typography.caption,
    fontWeight: "800",
    color: "#FCA5A5",
  },
});
