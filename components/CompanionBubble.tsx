// components/CompanionBubble.tsx
// A short speech bubble from the player's companion ("Lebendige Begleiter"
// pass). Heute anchors it next to the companion that peeks over the
// question card: a greeting when a question opens, a nudge in the last
// seconds (lines in i18n's t.companion.voice).
//
// Purely presentational: the parent decides WHEN (by bumping `messageKey`)
// and WHAT; this pops it in, holds it, and fades it out on its own. Never
// interactive (pointerEvents="none") so it can sit over the card without
// ever eating a tap. Opacity/transform only, native driver.
//
// Layout note: an absolutely positioned box anchored at right:"100%" gets
// (almost) no available width from Yoga, so text inside it collapses to
// one word per line. The outer box therefore has an explicit width and the
// bubble inside hugs its content against the anchor side.

import React, { useEffect, useRef, useState } from "react";
import { View, Text, Animated, Easing, StyleSheet } from "react-native";
import { TextOnGold } from "../constants/design";

interface CompanionBubbleProps {
  text: string | null;
  // Bump to show `text` (0 = nothing yet). A new key while one is showing
  // replaces it.
  messageKey: number;
  // Which side of its anchor the bubble opens to — the tail points back
  // toward the anchor.
  side: "left" | "right";
  accent: string;
  isRtl: boolean;
  holdMs?: number;
  top?: number;
}

export function CompanionBubble({ text, messageKey, side, accent, isRtl, holdMs = 3000, top = 2 }: CompanionBubbleProps) {
  const anim = useRef(new Animated.Value(0)).current;
  const [shown, setShown] = useState<string | null>(null);

  useEffect(() => {
    if (!messageKey || !text) return;
    setShown(text);
    anim.setValue(0);
    const seq = Animated.sequence([
      Animated.spring(anim, { toValue: 1, useNativeDriver: true, speed: 14, bounciness: 11 }),
      Animated.delay(holdMs),
      Animated.timing(anim, { toValue: 0, duration: 220, easing: Easing.in(Easing.quad), useNativeDriver: true }),
    ]);
    seq.start(({ finished }) => { if (finished) setShown(null); });
    return () => seq.stop();
    // Keyed on messageKey only: a language switch mid-bubble must not replay it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messageKey]);

  if (!shown) return null;

  const scale = anim.interpolate({ inputRange: [0, 1], outputRange: [0.45, 1] });
  const opacity = anim.interpolate({ inputRange: [0, 0.35, 1], outputRange: [0, 1, 1], extrapolate: "clamp" });
  const translateX = anim.interpolate({ inputRange: [0, 1], outputRange: [side === "left" ? 18 : -18, 0] });

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.wrap,
        side === "left" ? styles.openLeft : styles.openRight,
        { top, opacity, transform: [{ translateX }, { scale }] },
      ]}
    >
      <View style={[styles.bubble, { borderColor: accent }]}>
        <Text style={[styles.txt, isRtl && styles.rtl]}>{shown}</Text>
        <View style={[styles.tail, side === "left" ? styles.tailOnRight : styles.tailOnLeft, { borderColor: accent }]} />
      </View>
    </Animated.View>
  );
}

// Widest the bubble may get — fits beside the 70 px card companion on a
// 320 pt screen; shorter lines shrink the bubble to their own width.
const BUBBLE_BOX = 188;

const styles = StyleSheet.create({
  wrap: { position: "absolute", width: BUBBLE_BOX },
  openLeft: { right: "100%", marginRight: 4, alignItems: "flex-end" },
  openRight: { left: "100%", marginLeft: 4, alignItems: "flex-start" },
  bubble: {
    backgroundColor: "#FFFFFF",
    borderWidth: 2,
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 6,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 5,
  },
  txt: { fontSize: 12.5, lineHeight: 17, fontWeight: "800", color: TextOnGold },
  rtl: { writingDirection: "rtl", textAlign: "right" },
  // A small rotated square peeking out of the bubble's edge, bordered on
  // the two outward sides so it reads as the bubble's pointer.
  tail: {
    position: "absolute",
    top: 10,
    width: 10,
    height: 10,
    backgroundColor: "#FFFFFF",
    transform: [{ rotate: "45deg" }],
  },
  tailOnRight: { right: -7, borderTopWidth: 2, borderRightWidth: 2 },
  tailOnLeft: { left: -7, borderBottomWidth: 2, borderLeftWidth: 2 },
});
