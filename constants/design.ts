// constants/design.ts
// Single source of truth for all design decisions

export type StyleKey = "funny" | "honest" | "brave" | "empathy";

// Retuned for the purple theme (2026-08) — previously each style had its
// own off-palette hue (amber/teal/red/violet from the old dark theme).
// Now every style maps onto a real palette member: funny=gold (primary
// accent), honest=teal (secondary accent), empathy=bright purple
// (Colors.accent), brave=a palette-consistent warm red. Kept as literals,
// not `Colors.x` references, because lib/useAccentColor.ts's Animated
// interpolation needs its own literal COLOR_RANGE (see that file's
// comment) — this is the source of truth those literals were tuned to
// match, not something they import from.
export const StyleColors: Record<StyleKey, string> = {
  funny:   "#FFB627",
  honest:  "#3DD9C0",
  brave:   "#E14868",
  empathy: "#A855F7",
} as const;

// Reaction-driven companion styles: the four answer styles above plus
// "cheeky", which only ever comes from 😈 reactions (Fanak). No style
// picker offers it, so StyleKey — pickers, answer badges, party modes —
// stays the original four; only the companion/reaction surfaces use this.
export type CompanionStyleKey = StyleKey | "cheeky";

// StyleColors plus the reaction-only fifth style, for surfaces that chart a
// player's reaction mix (public profile identity bar, Heute world mood).
export const CompanionStyleColors: Record<CompanionStyleKey, string> = {
  ...StyleColors,
  cheeky: "#A3E635",
};

// ── Purple theme (2026-08) ──────────────────────────────────────────
// Replaces both the old near-black dark theme and the LightColors pilot
// (removed below — superseded). Every screen/component reads from this
// object; no hardcoded hex anywhere else. Screens never use a flat
// backgroundColor for the app background — they paint bgGradientStart/
// Mid/End as a top-to-bottom LinearGradient (see app/(tabs)/index.tsx's
// SCREEN_BG_GRADIENT for the pattern) and reserve `bg` for contexts that
// need one flat color (Stack/Tabs screenOptions.contentStyle, a bare
// pre-hydration View, etc.) — always the gradient's darkest stop, so a
// flash-of-solid-before-gradient never reads as a color mismatch.
//
// Shape rule: every base color below is a bare 6-digit hex; every `*Dim`/
// `*Glow`/`*Light`-as-tint is `rgba(...)`. The codebase does hex+alpha
// string concat at call sites (`Colors.amber + "35"`) — turning a base
// color itself into an rgba string would silently break every concat
// site, so don't.
export const Colors = {
  // Screen-background gradient, top -> bottom (deep purple, never
  // neutral gray/black).
  bgGradientStart: "#3B1F6B",
  bgGradientMid:   "#2A1450",
  bgGradientEnd:   "#1F0F3D",
  bg:              "#1F0F3D",

  surface:     "#4A2878", // card surface
  surfaceHigh: "#5A3D8A", // raised / active / pressed surface
  well:        "#2A1450", // inset / recessed well (progress-bar tracks, input fields)

  // Hairline border: translucent bright purple, not gray — reads as a
  // purple surface edge at any elevation. borderBright is the opaque
  // 2px "feature card floats above the background" border from the
  // visual-language spec; use it full-strength, not `border`.
  border:       "rgba(168,85,247,0.25)",
  borderBright: "#A855F7",

  // Text on purple surfaces (the hard rule everywhere): white primary,
  // lavender-tinted secondary, muted purple — never gray/neutral even
  // when receding. See textOn() below for text on accent-colored fills.
  text:  "#FFFFFF",
  sub:   "#E9DDFF",
  muted: "#B9A5D9",

  // General accent: bright purple. Used as backgroundColor+white text,
  // borderColor, tab active tint, tinted overlays — the same broad role
  // Colors.accent held pre-rewrite, just repointed to the new bright
  // purple instead of the old deep violet. NOT the gold primary-action
  // color below — gold is reserved for primary CTAs / selected states
  // per the visual-language spec, not a blanket replacement of every
  // accent usage.
  accent:        "#A855F7",
  accentPressed: "#7C2FD9",
  accentDim:     "rgba(168,85,247,0.18)",
  accentGlow:    "rgba(168,85,247,0.35)",

  // Primary accent — gold. Selected/active fills, primary CTA buttons.
  // ALWAYS paired with dark text (textOn(Colors.gold) === TextOnGold),
  // never white.
  gold:        "#FFB627",
  goldPressed: "#C77F0A",
  goldDim:     "rgba(255,182,39,0.18)",

  // Secondary accent — teal. ALWAYS paired with dark teal text
  // (textOn(Colors.teal) === TextOnTeal), never white.
  teal:        "#3DD9C0",
  tealPressed: "#1A9B87",
  tealDim:     "rgba(61,217,192,0.18)",

  // System/semantic colors — distinct hues from gold/teal/accent so
  // error/warning/success/info states stay legible, retuned to sit in
  // the same saturated, non-gray family as the rest of the palette.
  red:      "#E14868",
  redDim:   "rgba(225,72,104,0.14)",
  // amber folds into the gold family (same hue) rather than staying a
  // second off-palette warm color now that gold is the primary accent.
  amber:    "#FFB627",
  amberDim: "rgba(255,182,39,0.14)",
  green:    "#34D399",
  greenDim: "rgba(52,211,153,0.14)",
  pink:     "#EC4899",
  pinkDim:  "rgba(236,72,153,0.14)",
  // Warm coral, distinct from both red (crimson, cooler/deeper) and pink
  // (magenta) — used where a warm accent needs to sit alongside those two
  // without collapsing into either (e.g. confetti mixes).
  coral:    "#FF6B5B",
  coralDim: "rgba(255,107,91,0.14)",
  // Admin-only "info" accent (active-user stats, push-log section) — kept
  // distinct from teal so two adjacent admin stat tiles don't collide,
  // leaned toward indigo so it still reads as part of the purple family
  // rather than a plain neutral blue.
  blue:     "#6D8FFF",
  blueDim:  "rgba(109,143,255,0.14)",

  // General purple swatches, distinct from the bright `accent`: mid-tone
  // purple (question-card gradient's middle stop, tab active tint,
  // admin section accents) and a pale lavender tint for glows/highlights
  // on dark purple surfaces (e.g. Companion's egg glow ring).
  purple:      "#8B3FD9",
  purpleMid:   "#A855F7",
  purpleLight: "#C4B5FD",

  // Question-of-the-day card gradient (3-stop diagonal).
  questionCardGradient: ["#6D2FC4", "#8B3FD9", "#5A28A8"] as [string, string, string],
} as const;

// Text-on-accent-fill lookup — the hard rule made greppable/enforceable
// instead of a convention people forget: gold and teal fills always get
// dark text, everything else (accent purple, surfaces) gets white. Only
// covers the fixed palette above, not arbitrarily-computed colors (e.g. an
// Animated interpolated color) — those still need a manual dark-text
// call at the usage site.
export const TextOnGold = "#2A1450";
export const TextOnTeal = "#0F3D36";

export function textOn(surfaceColor: string): string {
  switch (surfaceColor) {
    case Colors.gold:
    case Colors.goldPressed:
    case Colors.amber:
      return TextOnGold;
    case Colors.teal:
    case Colors.tealPressed:
      return TextOnTeal;
    default:
      return Colors.text;
  }
}

// Couple mode's warmer accent — a bright-purple-to-pink gradient distinct
// from the rest of the app's general accent, used only in
// app/(tabs)/play/couple.tsx.
// One look for every Party game screen (Party, Paar, Wer hat das gesagt?,
// Hochstapler, Errate meine Antwort): the same accent, the same gradient on
// the primary button, the same highlight. The mode cards on the Party
// entry screen keep their own colours (PartyModeColors) so the modes are
// still told apart in the menu — inside a game everything looks alike.
export const PartyGameTheme = {
  accent: "#A855F7",
  accentDark: "#7C2FD9",
  // second colour for A/B contrasts inside a round (Hochstapler variants)
  contrast: "#3DD9C0",
} as const;

export const CoupleColors = {
  from: "#A855F7",
  to:   "#EC4899",
} as const;

// A card-game "hard bottom shadow" hue: a saturated full-card fill, a
// darker shade of the same hue for the flat offset strip beneath it (not
// a soft shadowRadius blur — see app/(tabs)/play/party.tsx's
// entryModeCardShadow for the offset-View technique), and the text color
// that reads on that fill (dark on light fills, white on dark/saturated
// ones — same rule as textOn(), just precomputed per swatch instead of
// looked up, since these are one-off hues outside the base Colors palette).
export interface CardHue {
  fill: string;
  shadow: string;
  text: string;
}

// Party entry-screen mode cards (app/(tabs)/play/party.tsx step 1) — six
// distinct identities so the cards read apart at a glance instead of all
// being purple. Two reuse the app's real gold/teal accent tokens (with
// their existing *Pressed shade as the shadow); the other four are new
// saturated jewel tones chosen to sit clearly apart from gold/teal/accent-
// purple both in hue and in lightness.
export const PartyModeColors: Record<
  "group" | "big" | "coupleNew" | "coupleDeep" | "whosaidit" | "impostor" | "guessme",
  CardHue
> = {
  group:      { fill: "#4361EE", shadow: "#2B3F9E", text: "#FFFFFF" },       // Crew — royal blue
  big:        { fill: Colors.gold, shadow: Colors.goldPressed, text: TextOnGold }, // Big Party — gold
  // "Erstes Kapitel"/"Tiefe Verbindung" — the two Couple sub-mode cards
  // that replaced the single "Paar" card (see party.tsx's coupleModeCards).
  // Soft blue/lavender for new couples vs. deep red/crimson for long-term
  // ones, deliberately distinct from each other and from every other card
  // hue on this screen — couple.tsx's own in-game gradient still uses its
  // own separate CoupleColors, unaffected by this.
  coupleNew:  { fill: "#8C9EFF", shadow: "#5A6BC7", text: "#FFFFFF" },       // Erstes Kapitel — lavender-blue
  coupleDeep: { fill: "#C4293D", shadow: "#8E1B2A", text: "#FFFFFF" },       // Tiefe Verbindung — crimson
  whosaidit:  { fill: Colors.teal, shadow: Colors.tealPressed, text: TextOnTeal }, // teal
  impostor:   { fill: "#E14868", shadow: "#A82F4A", text: "#FFFFFF" },       // crimson
  guessme:    { fill: "#7C5CFC", shadow: "#5138B8", text: "#FFFFFF" },       // violet
} as const;

// Party category/arena cards (step 2, lib/arenas.ts's ARENAS ids) — ten
// more distinct hues, deliberately chosen to avoid the six PartyModeColors
// hues above (the player just saw those on the previous screen) as well
// as each other. Same CardHue shape; `text` is TextOnGold (the app's dark-
// on-light color, not gold-specific despite the name) wherever the fill is
// light enough to need dark text — funny's lemon-yellow and fantasy's
// light orchid, same threshold logic as gold/teal above.
export const CategoryColors: Record<string, CardHue> = {
  mixed:           { fill: "#8A7CA8", shadow: "#5F5478", text: "#FFFFFF" }, // Gemischt — dusty mauve
  science:         { fill: "#2EA8D8", shadow: "#1D7391", text: "#FFFFFF" }, // sky cyan
  sport:           { fill: "#2E9E4F", shadow: "#1F7038", text: "#FFFFFF" }, // grass green
  history_culture: { fill: "#8C6A2F", shadow: "#5E4620", text: "#FFFFFF" }, // bronze
  food_travel:     { fill: "#E0703D", shadow: "#A34F27", text: "#FFFFFF" }, // terracotta
  love:            { fill: "#C4429E", shadow: "#8A2C6D", text: "#FFFFFF" }, // fuchsia
  debate:          { fill: "#D9432E", shadow: "#9C2E1E", text: "#FFFFFF" }, // fire red-orange
  funny:           { fill: "#E8C93D", shadow: "#A88E22", text: TextOnGold }, // lemon yellow
  philosophy:      { fill: "#4A3F8C", shadow: "#2F2960", text: "#FFFFFF" }, // deep indigo
  fantasy:         { fill: "#B579E0", shadow: "#7E4FA3", text: TextOnGold }, // orchid
  ramadan:         { fill: "#1E3A8A", shadow: "#132658", text: "#FFFFFF" }, // night blue (Ramadan)
  region_gulf:     { fill: "#C9862B", shadow: "#8C5B1A", text: "#FFFFFF" }, // desert amber
  region_levant:   { fill: "#5E8C2A", shadow: "#3F611B", text: "#FFFFFF" }, // olive
  region_dach:     { fill: "#2B3445", shadow: "#1A2030", text: "#FFFFFF" }, // slate
  plusdeck:        { fill: "#E0A526", shadow: "#9A6A0E", text: "#3B2500" }, // gold — every Plus deck (lib/plusDecks.ts)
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
    shadowColor: "#A855F7",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 4,
  },
} as const;
