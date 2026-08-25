import { useRef, useEffect, useMemo } from "react";
import { Animated } from "react-native";

// Ordered to match inputRange [0, 1, 2, 3]
const STYLE_INDEX: Record<string, number> = {
  funny: 0, honest: 1, brave: 2, empathy: 3,
};

// Kept as literals matching constants/design.ts's StyleColors, not an
// import — see that file's StyleColors comment for why.
const COLOR_RANGE = ["#FFB627", "#3DD9C0", "#E14868", "#A855F7"] as const;

// 4% opacity tint per style for the atmosphere overlay
const TINT_RANGE = [
  "rgba(255,182,39,0.04)",
  "rgba(61,217,192,0.04)",
  "rgba(225,72,104,0.04)",
  "rgba(168,85,247,0.04)",
] as const;

/**
 * Returns animated accent color values that smoothly transition when the
 * player selects a style. All returned values use useNativeDriver: false
 * (color interpolation) so they must not be combined with nativeDriver anims.
 *
 * - accentColor   → use as backgroundColor / borderColor, but NEVER as a
 *   sibling style prop on the same Animated.View as a native-driven
 *   (useNativeDriver:true) value — e.g. { borderColor: accentColor, opacity:
 *   someNativeDrivenAnim }. React Native's Animated.Style.__makeNative()
 *   walks EVERY key of a style object once any one of them starts a native
 *   animation, force-nativizing every other AnimatedNode sharing that same
 *   style object — including accentColor's underlying shared `colorIndex`
 *   node. The crash doesn't surface immediately: it only throws the next
 *   time colorIndex is driven with useNativeDriver:false again (i.e. the
 *   next style selection, anywhere accentColor is consumed — not just the
 *   view next to the native-driven animation), with "Attempting to run JS
 *   driven animation on animated node that has been moved to native
 *   earlier". Same reasoning rules out shadowColor: accentColor entirely
 *   (shadowColor isn't on the native driver's whitelist, so nativizing it
 *   crashes immediately as "Style property 'shadowColor' is not supported
 *   by native animated module"). Whenever a view needs the accent color
 *   alongside any native-driven prop (opacity, transform, etc.), use the
 *   plain (non-Animated) accentColorHex lookup instead — see
 *   app/(tabs)/index.tsx or app/(tabs)/play/solo.tsx. It just snaps instead
 *   of smoothly interpolating.
 * - tintBgColor   → use as backgroundColor on the full-screen tint overlay
 * - tintOpacity   → use as opacity on the tint overlay (0 when no style selected)
 */
export function useAccentColor(style: string | null) {
  // Default index 3 = empathy = purple (matches Colors.accent)
  const colorIndex = useRef(new Animated.Value(3)).current;
  const tintOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const target = style !== null ? (STYLE_INDEX[style] ?? 3) : 3;
    Animated.timing(colorIndex, {
      toValue: target,
      duration: 400,
      useNativeDriver: false,
    }).start();
    Animated.timing(tintOpacity, {
      toValue: style !== null ? 1 : 0,
      duration: 300,
      useNativeDriver: false,
    }).start();
  }, [style]);

  // Computed once — Animated.Interpolation nodes are stable
  const accentColor = useMemo(
    () => colorIndex.interpolate({ inputRange: [0, 1, 2, 3], outputRange: [...COLOR_RANGE] }),
    []
  );
  const tintBgColor = useMemo(
    () => colorIndex.interpolate({ inputRange: [0, 1, 2, 3], outputRange: [...TINT_RANGE] }),
    []
  );

  return { accentColor, tintBgColor, tintOpacity };
}
