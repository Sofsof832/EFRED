// components/Shimmer.tsx
// A soft light streak that sweeps across its parent every few seconds —
// used on primary buttons so the "do this" action feels charged. Fills the
// parent absolutely; the parent needs overflow:"hidden" (and its own
// borderRadius) to clip the streak. Native-driven translateX only, its own
// style object — safe inside a parent whose OWN style is JS-animated (e.g.
// Heute's submit button, whose backgroundColor follows useAccentColor).

import React, { useState } from "react";
import { View, Animated, StyleSheet, type LayoutChangeEvent } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useLoop, useReduceMotion } from "./CompanionFX";

const BAND = 70;

export function Shimmer({ period = 2600, delay = 400 }: { period?: number; delay?: number }) {
  const [width, setWidth] = useState(0);
  const reduceMotion = useReduceMotion();
  const loop = useLoop(period, delay, width > 0 && !reduceMotion);
  const translateX = loop.interpolate({
    inputRange: [0, 0.38, 1],
    outputRange: [-BAND * 1.5, width + BAND * 0.5, width + BAND * 0.5],
  });
  return (
    <View
      pointerEvents="none"
      style={StyleSheet.absoluteFillObject}
      onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
    >
      {width > 0 && !reduceMotion && (
        <Animated.View style={[styles.band, { transform: [{ translateX }, { rotate: "18deg" }] }]}>
          <LinearGradient
            colors={["rgba(255,255,255,0)", "rgba(255,255,255,0.38)", "rgba(255,255,255,0)"]}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={StyleSheet.absoluteFillObject}
          />
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  band: { position: "absolute", top: -20, bottom: -20, left: 0, width: BAND },
});
