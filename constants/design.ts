// constants/design.ts
// Single source of truth for all design decisions

export type StyleKey = "funny" | "honest" | "brave" | "empathy";

export const StyleColors: Record<StyleKey, string> = {
  funny:   "#D97706",
  honest:  "#0F766E",
  brave:   "#DC2626",
  empathy: "#6D28D9",
} as const;

export const Colors = {
  bg:          "#0A0A0F",
  surface:     "#13131F",
  surfaceHigh: "#1A1A2E",
  border:      "#1E1E2E",
  text:        "#FFFFFF",
  muted:       "rgba(255,255,255,0.4)",
  sub:         "rgba(255,255,255,0.65)",
  accent:      "#6D28D9",
  accentDim:   "rgba(109,40,217,0.18)",
  accentGlow:  "rgba(109,40,217,0.35)",
  red:         "#DC2626",
  redDim:      "rgba(239,68,68,0.12)",
  amber:       "#D97706",
  amberDim:    "rgba(217,119,6,0.12)",
  green:       "#059669",
  teal:        "#0F766E",
  pink:        "#BE185D",
  purple:      "#6D28D9",
  purpleMid:   "#8B5CF6",
  purpleLight: "#EDE9FE",
  // Weekly Archive's section header accent only (2026-08 "bring color
  // back" pass) — every other blue-ish need in the app already has its
  // own token (teal, accent, etc.), so this stays scoped rather than
  // becoming a second general-purpose accent.
  blue:        "#3B82F6",
  blueDim:     "rgba(59,130,246,0.14)",
} as const;

// Couple mode's warmer accent — a purple-pink gradient distinct from the
// rest of the app's single-purple accent, used only in app/(tabs)/play/couple.tsx.
export const CoupleColors = {
  from: "#6D28D9",
  to:   "#D4537E",
} as const;

export const Spacing = {
  xs:  4,
  sm:  8,
  md:  16,
  lg:  24,
  xl:  32,
  xxl: 48,
} as const;

export const Typography = {
  h1: {
    fontSize: 28,
    fontWeight: "700" as const,
    lineHeight: 34,
    letterSpacing: -0.5,
  },
  h2: {
    fontSize: 18,
    fontWeight: "600" as const,
    lineHeight: 24,
  },
  h3: {
    fontSize: 15,
    fontWeight: "600" as const,
    lineHeight: 20,
  },
  body: {
    fontSize: 14,
    fontWeight: "400" as const,
    lineHeight: 20,
  },
  caption: {
    fontSize: 12,
    fontWeight: "400" as const,
    lineHeight: 16,
  },
  label: {
    fontSize: 11,
    fontWeight: "500" as const,
    lineHeight: 14,
  },
  button: {
    fontSize: 15,
    fontWeight: "600" as const,
    lineHeight: 20,
  },
} as const;

export const BorderRadius = {
  sm:  8,
  md:  12,
  lg:  16,
  xl:  24,
  full: 9999,
} as const;

export const Shadow = {
  sm: {
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  md: {
    shadowColor: "#6D28D9",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 4,
  },
} as const;
