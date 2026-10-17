// components/CompanionXPRing.tsx
// Small companion portrait (dominant style, current stage) ringed by a
// static SVG arc showing progress toward the player's next level. Lives
// next to the user avatar on Profile — a second, independent identity
// marker (companion progress) alongside the account identity (photo/name).
// No egg-vs-companion swap animation here; CompanionShowcase already owns
// the celebratory reveal, this is just a compact glance-able readout.

import React from "react";
import { View, Text, Image, StyleSheet } from "react-native";
import Svg, { Circle } from "react-native-svg";
import { Colors } from "../constants/design";
import { COMPANION_IMAGES, CompanionEgg } from "./Companion";
import type { CompanionDef, CompanionStage } from "../lib/companions";

interface CompanionXPRingProps {
  companion: CompanionDef | null;
  stage: CompanionStage;
  level: number;
  // Short "Level" prefix for the badge under the ring (e.g. "Lv") — the
  // ring and badge measure PLAYER LEVEL, not companion growth, and a bare
  // number under a companion portrait read like a companion stat.
  levelPrefix: string;
  progress: number; // 0-1, fraction of the way to the next level
  size?: number;
}

const STROKE_WIDTH = 4;

export function CompanionXPRing({ companion, stage, level, levelPrefix, progress, size = 76 }: CompanionXPRingProps) {
  const radius = (size - STROKE_WIDTH) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(1, progress));
  const dashOffset = circumference * (1 - clamped);
  const accent = companion ? companion.colors[1] : Colors.muted;
  const portraitSize = size - STROKE_WIDTH * 2 - 8;

  return (
    <View style={{ width: size, height: size }}>
      {/* Rotated as a plain RN transform (not the Circle's own rotation/
          origin props) — the ordinary View-style path behaves consistently
          on both native and web, where this app also runs (see lib/alert.ts
          web quirks). Effect: the progress arc's start point moves from
          3 o'clock to 12 o'clock, still sweeping clockwise as it fills. */}
      <View style={[StyleSheet.absoluteFillObject, { transform: [{ rotate: "-90deg" }] }]}>
        <Svg width={size} height={size}>
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            stroke={Colors.surfaceHigh}
            strokeWidth={STROKE_WIDTH}
            fill="none"
          />
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            stroke={accent}
            strokeWidth={STROKE_WIDTH}
            fill="none"
            strokeLinecap="round"
            strokeDasharray={`${circumference}, ${circumference}`}
            strokeDashoffset={dashOffset}
          />
        </Svg>
      </View>
      <View style={[styles.portraitWrap, { width: size, height: size }]} pointerEvents="none">
        {companion ? (
          <Image
            source={COMPANION_IMAGES[companion.id][stage - 1]}
            style={{ width: portraitSize, height: portraitSize }}
            resizeMode="contain"
          />
        ) : (
          <CompanionEgg size={portraitSize} />
        )}
      </View>
      <View style={styles.levelBadgeWrap} pointerEvents="none">
        <View style={[styles.levelBadge, { borderColor: accent }]}>
          <Text style={styles.levelBadgeTxt}>{levelPrefix} {level}</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  portraitWrap: {
    position: "absolute",
    top: 0,
    left: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  levelBadgeWrap: {
    position: "absolute",
    bottom: -6,
    left: 0,
    right: 0,
    alignItems: "center",
  },
  levelBadge: {
    minWidth: 22,
    height: 20,
    paddingHorizontal: 5,
    borderRadius: 10,
    backgroundColor: Colors.bg,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  levelBadgeTxt: {
    fontSize: 11,
    fontWeight: "800",
    color: Colors.text,
  },
});
