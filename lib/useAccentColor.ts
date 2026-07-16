import { useRef, useEffect, useMemo } from "react";
import { Animated } from "react-native";

// Ordered to match inputRange [0, 1, 2, 3]
const STYLE_INDEX: Record<string, number> = {
  funny: 0, honest: 1, brave: 2, empathy: 3,
};

const COLOR_RANGE = ["#D97706", "#0F766E", "#DC2626", "#6D28D9"] as const;

// 4% opacity tint per style for the atmosphere overlay
const TINT_RANGE = [
  "rgba(217,119,6,0.04)",
  "rgba(15,118,110,0.04)",
  "rgba(220,38,38,0.04)",
  "rgba(109,40,217,0.04)",
] as const;

/**
 * Returns animated accent color values that smoothly transition when the
 * player selects a style. All returned values use useNativeDriver: false
 * (color interpolation) so they must not be combined with nativeDriver anims.
 *
 * - accentColor   → use as backgroundColor / borderColor. NEVER shadowColor:
 *   accentColor is a single shared node, and this hook is called from
 *   multiple screens whose native-driven (useNativeDriver:true) animations
 *   (e.g. a card-scale pulse) live in the same component tree. Starting any
 *   one of those force-nativizes this shared node, and shadowColor isn't on
 *   the native driver's whitelist — every consumer crashes, not just the
 *   one next to the native-driven animation ("Style property 'shadowColor'
 *   is not supported by native animated module"). For a shadow that should
 *   track the selected style, use a plain (non-Animated) color looked up
 *   from the style key instead, applied to a plain View — see
 *   accentColorHex in app/(tabs)/index.tsx or app/(tabs)/play/solo.tsx.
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
