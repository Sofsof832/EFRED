// components/CompanionFX.tsx
// Signature effects — every companion lives in its own element, and that
// element follows it wherever it appears:
//   Anka    → Feuer        (flackernde Flammen + aufsteigende Glut)
//   Dschinn → Blitze       (zuckende Blitze + Goldfunken)
//   Layla   → Schmetterlinge (flatternde Mondfalter + Mondstaub)
//   Saqr    → Eis & Licht  (fallende Eiskristalle + Lichtfunkeln)
//   Fanak   → Fuchsfeuer   (giftgrüne Irrlichter + Schattenrauch) — 😈 pass
//
// Three building blocks:
//   - CompanionAmbientFX: the always-on layer around a companion (rendered
//     twice by components/Companion.tsx — once behind the art, once in front).
//   - SignatureBurst: a one-shot burst of the same element (win/evolve on the
//     companion itself, the evolution overlay, reaction taps).
//   - ReactionBurst: SignatureBurst + a tiny cameo of the companion that the
//     tapped reaction feeds (components/ReactionBar.tsx).
//
// Same animation discipline as the rest of the app (see Companion.tsx's
// header): every moving part is an Animated.View whose style carries only
// opacity/transform, native-driven; the shapes are static SVG drawn once and
// never animated themselves. Ambient particles each own one Animated.Value
// looping a SINGLE linear timing — Animated.loop of one timing runs its
// iterations on the native side, no JS round-trip per cycle — and all the
// irregular motion (flicker, flash patterns, flight paths) comes from
// multi-stop interpolations of that one value. Bursts are driven by one
// value per burst. No native modules, no new dependencies: ships via OTA.

import React, { useEffect, useId, useRef, useState } from "react";
import { View, Animated, Easing, AccessibilityInfo } from "react-native";
import Svg, {
  Defs, LinearGradient, RadialGradient, Stop, Path, Polygon, Circle, Ellipse,
} from "react-native-svg";
import type { CompanionType, CompanionStage } from "../lib/companions";
import { COMPANION_IMAGES } from "./companionImages";

// ── Palette (per element, not per UI theme) ───────────────────────────
const FIRE = { red: "#DC2626", orange: "#F97316", amber: "#FBBF24", core: "#FEF3C7", glow: "#F59E0B" };
const EMBERS = ["#FDE68A", "#FB923C", "#FBBF24"];
const BOLT = { core: "#FFF9D1", edge: "#FFB627", glow: "#FDE047" };
const GOLD_SPARKS = ["#FCD34D", "#FFF7C2"];
const MOTH = { light: "#F5F3FF", mid: "#C4B5FD", dark: "#7C3AED", body: "#2E1065", glow: "#C4B5FD" };
const DUST = ["#C4B5FD", "#E9D5FF"];
const ICE = { light: "#F0FDFA", mid: "#99F6E4", dark: "#14B8A6", glow: "#5EEAD4" };
// Fanak's fox-fire: ghostly lime flames (bright at the base, darker tips),
// plus a plum shadow smoke he vanishes into.
const FOX = { lime: "#A3E635", glow: "#A3E635", smoke: "#4A044E", spade: "#BEF264" };

export const FX_GLOW: Record<CompanionType, string> = {
  anka: FIRE.glow,
  dschinn: "#FCD34D",
  layla: MOTH.glow,
  saqr: ICE.glow,
  fanak: FOX.glow,
};

// ── Helpers ───────────────────────────────────────────────────────────

// SVG gradient ids must be unique per instance (on web every Svg shares one
// DOM, so two instances with the same id would cross-reference).
function useSvgId(prefix: string): string {
  return prefix + useId().replace(/[^a-zA-Z0-9_-]/g, "");
}

// One value looping 0→1 linearly forever (native iterations), after a
// one-time start delay that staggers particles against each other. When
// `active` is false the loop is stopped and the value parked at 0.
function useLoop(duration: number, delay = 0, active = true): Animated.Value {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    v.setValue(0);
    if (!active) return;
    const anim = Animated.sequence([
      Animated.delay(delay),
      Animated.loop(Animated.timing(v, { toValue: 1, duration, easing: Easing.linear, useNativeDriver: true })),
    ]);
    anim.start();
    return () => anim.stop();
  }, [v, duration, delay, active]);
  return v;
}

// The OS "Reduce Motion" setting (iOS) / "Remove animations" (Android) /
// prefers-reduced-motion (web). Companions honor it by dropping their
// always-on loops (idle float + ambient element) — one-shot feedback like a
// reaction burst still plays, since it only follows the player's own tap.
export function useReduceMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => { if (mounted) setReduce(value); })
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", (value: boolean) => setReduce(value));
    return () => {
      mounted = false;
      sub?.remove();
    };
  }, []);
  return reduce;
}

// Samples a sine into an interpolation table so a LINEAR 0→1 loop reads as
// smooth back-and-forth motion (interpolate() is piecewise-linear between
// stops). Whole-number `cycles` keep the loop seamless.
function wave(amp: number, opts: { phase?: number; base?: number; cycles?: number; steps?: number } = {}) {
  const { phase = 0, base = 0, cycles = 1, steps = 12 } = opts;
  const inputRange: number[] = [];
  const outputRange: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    inputRange.push(t);
    outputRange.push(base + amp * Math.sin((t * cycles + phase) * Math.PI * 2));
  }
  return { inputRange, outputRange };
}

function waveDeg(amp: number, opts: { phase?: number; cycles?: number; steps?: number } = {}) {
  const { inputRange, outputRange } = wave(amp, opts);
  return { inputRange, outputRange: outputRange.map((d) => `${d.toFixed(2)}deg`) };
}

// ── Static shapes (drawn once, never animated themselves) ─────────────

export function GlowDisc({ size, color, strength = 0.85 }: { size: number; color: string; strength?: number }) {
  const id = useSvgId("glow");
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100">
      <Defs>
        <RadialGradient id={id} cx="50" cy="50" r="50" gradientUnits="userSpaceOnUse">
          <Stop offset="0" stopColor={color} stopOpacity={strength} />
          <Stop offset="0.42" stopColor={color} stopOpacity={strength * 0.45} />
          <Stop offset="1" stopColor={color} stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Circle cx="50" cy="50" r="50" fill={`url(#${id})`} />
    </Svg>
  );
}

// Three nested tongues, cartoon-flame style: red-orange outside, amber in
// the middle, a pale-yellow core low in the flame. FOXFIRE recolours the
// same shape for Fanak (lime, darker toward the tip — ghostly, not hot).
const FLAME_OUTER = "M20 1 C22 9 28 13 32 21 C37 30 37 42 32 50 C29 56 24 59 20 59 C15 59 10 56 7 50 C3 42 4 33 9 26 C11 30 13 32 16 33 C14 26 15 16 20 1 Z";
const FLAME_MID = "M20 13 C22 19 27 23 29 29 C33 37 32 46 28 51 C26 55 23 57 20 57 C16 57 13 55 11 51 C8 45 9 38 12 33 C14 36 16 37 17 38 C16 32 17 23 20 13 Z";
const FLAME_CORE = "M20 31 C22 36 26 40 26 46 C26 51 23 55 20 55 C17 55 14 51 14 47 C14 42 18 37 20 31 Z";

interface FlamePalette { outerBase: string; outerTip: string; midBase: string; midTip: string; core: string }
const FIRE_PALETTE: FlamePalette = { outerBase: FIRE.orange, outerTip: FIRE.red, midBase: FIRE.amber, midTip: FIRE.orange, core: FIRE.core };
const FOXFIRE_PALETTE: FlamePalette = { outerBase: "#84CC16", outerTip: "#3F6212", midBase: "#BEF264", midTip: "#84CC16", core: "#F7FEE7" };

function FlameShape({ w, h, palette = FIRE_PALETTE }: { w: number; h: number; palette?: FlamePalette }) {
  const outer = useSvgId("flo");
  const mid = useSvgId("flm");
  return (
    <Svg width={w} height={h} viewBox="0 0 40 60">
      <Defs>
        <LinearGradient id={outer} x1="0" y1="1" x2="0" y2="0">
          <Stop offset="0" stopColor={palette.outerBase} />
          <Stop offset="1" stopColor={palette.outerTip} />
        </LinearGradient>
        <LinearGradient id={mid} x1="0" y1="1" x2="0" y2="0">
          <Stop offset="0" stopColor={palette.midBase} />
          <Stop offset="1" stopColor={palette.midTip} />
        </LinearGradient>
      </Defs>
      <Path d={FLAME_OUTER} fill={`url(#${outer})`} opacity={0.95} />
      <Path d={FLAME_MID} fill={`url(#${mid})`} />
      <Path d={FLAME_CORE} fill={palette.core} opacity={0.9} />
    </Svg>
  );
}

// ♠-shaped devil-tail tip, for Fanak's burst.
const SPADE_D = "M12 2 C12 2 3 9 3 14 C3 17 5.5 19 8 19 C9.6 19 10.8 18.2 11.3 17.2 L10 22 L14 22 L12.7 17.2 C13.2 18.2 14.4 19 16 19 C18.5 19 21 17 21 14 C21 9 12 2 12 2 Z";

function SpadeShape({ size, color }: { size: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d={SPADE_D} fill={color} stroke="#3F6212" strokeWidth={1.2} />
    </Svg>
  );
}

const BOLT_POINTS = "17,0 3,28 13,28 8,50 27,18 16,18 23,0";

function BoltShape({ w, h }: { w: number; h: number }) {
  return (
    <Svg width={w} height={h} viewBox="-5 -5 40 60">
      <Polygon points={BOLT_POINTS} fill="none" stroke={BOLT.glow} strokeWidth={7} strokeLinejoin="round" opacity={0.35} />
      <Polygon points={BOLT_POINTS} fill={BOLT.core} stroke={BOLT.edge} strokeWidth={2} strokeLinejoin="round" />
    </Svg>
  );
}

const SPARKLE_D = "M12 0 C12.9 7.2 16.8 11.1 24 12 C16.8 12.9 12.9 16.8 12 24 C11.1 16.8 7.2 12.9 0 12 C7.2 11.1 11.1 7.2 12 0 Z";

function SparkleShape({ size, color }: { size: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d={SPARKLE_D} fill={color} />
    </Svg>
  );
}

function ButterflyShape({ size }: { size: number }) {
  const id = useSvgId("wing");
  return (
    <Svg width={size} height={size * 0.8} viewBox="0 0 40 32">
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor={MOTH.light} />
          <Stop offset="0.55" stopColor={MOTH.mid} />
          <Stop offset="1" stopColor={MOTH.dark} />
        </LinearGradient>
      </Defs>
      <Path d="M19 15 C14 4 4 0 2 6 C0 12 8 17 19 16 Z" fill={`url(#${id})`} />
      <Path d="M19 17 C11 18 5 24 8 29 C11 33 17 26 19 18 Z" fill={`url(#${id})`} />
      <Path d="M21 15 C26 4 36 0 38 6 C40 12 32 17 21 16 Z" fill={`url(#${id})`} />
      <Path d="M21 17 C29 18 35 24 32 29 C29 33 23 26 21 18 Z" fill={`url(#${id})`} />
      <Circle cx="8" cy="8" r="2" fill={MOTH.light} opacity={0.9} />
      <Circle cx="32" cy="8" r="2" fill={MOTH.light} opacity={0.9} />
      <Ellipse cx="20" cy="16.5" rx="1.7" ry="7" fill={MOTH.body} />
      <Path d="M19.4 10 C18 6 16.5 4.5 15 4" stroke={MOTH.body} strokeWidth={0.9} fill="none" strokeLinecap="round" />
      <Path d="M20.6 10 C22 6 23.5 4.5 25 4" stroke={MOTH.body} strokeWidth={0.9} fill="none" strokeLinecap="round" />
    </Svg>
  );
}

function snowflakePath(): string {
  const c = 12;
  const r = 10;
  const br = 3.4;
  let d = "";
  for (let k = 0; k < 6; k++) {
    const a = (k * Math.PI) / 3 - Math.PI / 2;
    d += `M${c} ${c} L${(c + r * Math.cos(a)).toFixed(2)} ${(c + r * Math.sin(a)).toFixed(2)} `;
    const bx = c + r * 0.6 * Math.cos(a);
    const by = c + r * 0.6 * Math.sin(a);
    for (const s of [-1, 1]) {
      const ba = a + s * (Math.PI / 4);
      d += `M${bx.toFixed(2)} ${by.toFixed(2)} L${(bx + br * Math.cos(ba)).toFixed(2)} ${(by + br * Math.sin(ba)).toFixed(2)} `;
    }
  }
  return d.trim();
}
const SNOWFLAKE_D = snowflakePath();

function SnowflakeShape({ size, color }: { size: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d={SNOWFLAKE_D} stroke={color} strokeWidth={1.8} strokeLinecap="round" fill="none" />
      <Circle cx="12" cy="12" r="1.8" fill={color} />
    </Svg>
  );
}

function ShardShape({ w, h }: { w: number; h: number }) {
  const id = useSvgId("shard");
  return (
    <Svg width={w} height={h} viewBox="0 0 12 30">
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor={ICE.light} />
          <Stop offset="0.6" stopColor={ICE.mid} />
          <Stop offset="1" stopColor={ICE.dark} />
        </LinearGradient>
      </Defs>
      <Polygon points="6,0 12,11 6,30 0,11" fill={`url(#${id})`} />
      <Polygon points="6,0 6,30 0,11" fill={ICE.light} opacity={0.35} />
    </Svg>
  );
}

// ── Ambient elements ──────────────────────────────────────────────────

function Aura({ size, color, period, base }: { size: number; color: string; period: number; base: number }) {
  const v = useLoop(period);
  const d = size * 1.3;
  const opacity = v.interpolate(wave(Math.min(0.18, base * 0.35), { base }));
  const scale = v.interpolate(wave(0.05, { base: 1, phase: 0.25 }));
  return (
    <Animated.View
      pointerEvents="none"
      style={{ position: "absolute", left: (size - d) / 2, top: (size - d) / 2 + size * 0.03, width: d, height: d, opacity, transform: [{ scale }] }}
    >
      <GlowDisc size={d} color={color} />
    </Animated.View>
  );
}

// Anka — she stands IN her fire: a bed of flames licking up in front of
// her feet (in front of the art, or the opaque bird would hide it), two
// taller flares behind her outline, and glowing embers rising. Slot orders
// keep every count symmetric.
interface FlameSlot { x: number; h: number; w: number; dur: number }
const BED_SLOTS: FlameSlot[] = [
  { x: 0.50, h: 0.25, w: 0.20, dur: 540 },
  { x: 0.35, h: 0.20, w: 0.17, dur: 610 },
  { x: 0.65, h: 0.20, w: 0.17, dur: 490 },
  { x: 0.22, h: 0.15, w: 0.13, dur: 570 },
  { x: 0.78, h: 0.15, w: 0.13, dur: 650 },
];
const FLARE_SLOTS: FlameSlot[] = [
  { x: 0.10, h: 0.52, w: 0.26, dur: 700 },
  { x: 0.90, h: 0.52, w: 0.26, dur: 760 },
];
const FLAME_ORDER: Record<number, number[]> = { 1: [0], 2: [1, 2], 3: [0, 1, 2], 4: [1, 2, 3, 4], 5: [0, 1, 2, 3, 4] };
const FLAME_STAGE_SCALE: Record<CompanionStage, number> = { 1: 0.8, 2: 0.88, 3: 0.95, 4: 1, 5: 1.1 };

function Flame({ size, slot, order, stage, baseY }: { size: number; slot: FlameSlot; order: number; stage: CompanionStage; baseY: number }) {
  const v = useLoop(slot.dur, order * 85);
  const k = FLAME_STAGE_SCALE[stage];
  const h = size * slot.h * k;
  const w = size * slot.w * k;
  const scaleY = v.interpolate({ inputRange: [0, 0.16, 0.33, 0.5, 0.67, 0.84, 1], outputRange: [1, 1.2, 0.88, 1.12, 0.94, 1.08, 1] });
  const scaleX = v.interpolate({ inputRange: [0, 0.2, 0.4, 0.6, 0.8, 1], outputRange: [1, 0.9, 1.06, 0.93, 1.05, 1] });
  const sway = v.interpolate(wave(size * 0.012, { phase: order * 0.21 }));
  const opacity = v.interpolate({ inputRange: [0, 0.25, 0.5, 0.75, 1], outputRange: [0.82, 1, 0.86, 0.98, 0.82] });
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: "absolute",
        left: size * slot.x - w / 2,
        top: size * baseY - h,
        width: w,
        height: h,
        opacity,
        // Scale around the flame's BASE, not its center: shift down half a
        // height, scale, shift back (same order semantics as CSS).
        transform: [{ translateX: sway }, { translateY: h / 2 }, { scaleX }, { scaleY }, { translateY: -h / 2 }],
      }}
    >
      <FlameShape w={w} h={h} />
    </Animated.View>
  );
}

const EMBER_X = [0.24, 0.70, 0.40, 0.58, 0.32, 0.78, 0.48, 0.64, 0.16, 0.84, 0.54];

// A glowing particle (ember, moon dust): a solid core inside a soft halo,
// rising with a sideways sway and shrinking as it burns out.
function RisingDot({ size, index, colors, startY, rise, period, stagger, dotScale = 1 }: {
  size: number; index: number; colors: string[]; startY: number; rise: number; period: number; stagger: number; dotScale?: number;
}) {
  const v = useLoop(period + (index % 4) * 230, index * stagger);
  const d = size * (0.04 + (index % 3) * 0.012) * dotScale;
  const halo = d * 2.4;
  const color = colors[index % colors.length];
  const translateY = v.interpolate({ inputRange: [0, 1], outputRange: [0, -size * (rise + (index % 3) * 0.08)] });
  const translateX = v.interpolate(wave(size * 0.05, { phase: index * 0.17 }));
  const opacity = v.interpolate({ inputRange: [0, 0.08, 0.6, 1], outputRange: [0, 1, 0.85, 0] });
  const scale = v.interpolate({ inputRange: [0, 1], outputRange: [1, 0.3] });
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: "absolute",
        left: size * EMBER_X[index % EMBER_X.length] - halo / 2,
        top: size * startY - halo / 2,
        width: halo,
        height: halo,
        alignItems: "center",
        justifyContent: "center",
        opacity,
        transform: [{ translateX }, { translateY }, { scale }],
      }}
    >
      <View style={{ position: "absolute", width: halo, height: halo, borderRadius: halo / 2, backgroundColor: color, opacity: 0.28 }} />
      <View style={{ width: d, height: d, borderRadius: d / 2, backgroundColor: color }} />
    </Animated.View>
  );
}

// Dschinn — bolts that zap in at their own rhythm (front), gold sparkles
// twinkling around him (back).
const BOLT_SLOTS = [
  { x: 0.06, y: 0.30, rot: -18, dur: 1700 },
  { x: 0.94, y: 0.36, rot: 22, dur: 2100 },
  { x: 0.86, y: 0.04, rot: 32, dur: 2400 },
  { x: 0.12, y: 0.76, rot: -32, dur: 1900 },
];

function Bolt({ size, index, scaleMul = 1 }: { size: number; index: number; scaleMul?: number }) {
  const slot = BOLT_SLOTS[index % BOLT_SLOTS.length];
  const v = useLoop(slot.dur, 250 + index * 430);
  const h = size * 0.32 * scaleMul;
  const w = h * 0.68;
  const g = h * 1.5;
  // Mostly dark, then a double zap — the stutter is what reads as lightning.
  const opacity = v.interpolate({ inputRange: [0, 0.66, 0.68, 0.71, 0.74, 0.79, 1], outputRange: [0, 0, 1, 0.15, 1, 0, 0] });
  const scale = v.interpolate({ inputRange: [0, 0.66, 0.68, 0.74, 0.79, 1], outputRange: [0.6, 0.6, 1.15, 1, 0.85, 0.6] });
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: "absolute",
        left: size * slot.x - w / 2,
        top: size * slot.y - h / 2,
        width: w,
        height: h,
        opacity,
        transform: [{ rotate: `${slot.rot}deg` }, { scale }],
      }}
    >
      <View style={{ position: "absolute", left: (w - g) / 2, top: (h - g) / 2 }}>
        <GlowDisc size={g} color={BOLT.glow} strength={0.75} />
      </View>
      <BoltShape w={w} h={h} />
    </Animated.View>
  );
}

const SPARK_SLOTS = [
  { x: 0.14, y: 0.20 }, { x: 0.86, y: 0.18 }, { x: 0.20, y: 0.56 }, { x: 0.84, y: 0.60 },
  { x: 0.50, y: 0.03 }, { x: 0.30, y: 0.88 }, { x: 0.72, y: 0.86 },
];

function Sparkle({ size, index, colors, scaleMul = 1, slots = SPARK_SLOTS }: {
  size: number; index: number; colors: string[]; scaleMul?: number; slots?: { x: number; y: number }[];
}) {
  const slot = slots[index % slots.length];
  const v = useLoop(1300 + (index % 3) * 320, index * 230);
  const d = size * 0.13 * scaleMul;
  const scale = v.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.1, 1, 0.1] });
  const opacity = v.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, 1, 0] });
  const rotate = v.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "90deg"] });
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: "absolute",
        left: size * slot.x - d / 2,
        top: size * slot.y - d / 2,
        width: d,
        height: d,
        opacity,
        transform: [{ rotate }, { scale }],
      }}
    >
      <SparkleShape size={d} color={colors[index % colors.length]} />
    </Animated.View>
  );
}

// Layla — moths fluttering around her on oval paths (front). Opacity and
// scale dip on the "far" half of the orbit so they read as circling her,
// not just sliding across.
const BUTTERFLY_SLOTS = [
  { dur: 6800, phase: 0.0, dir: 1, rx: 0.50, ry: 0.28, cy: 0.42, size: 0.23 },
  { dur: 8200, phase: 0.45, dir: -1, rx: 0.42, ry: 0.20, cy: 0.26, size: 0.19 },
  { dur: 7400, phase: 0.72, dir: 1, rx: 0.56, ry: 0.24, cy: 0.62, size: 0.17 },
];

function Butterfly({ size, index, lite = false }: { size: number; index: number; lite?: boolean }) {
  const slot = BUTTERFLY_SLOTS[index % BUTTERFLY_SLOTS.length];
  const path = useLoop(slot.dur);
  const flap = useLoop(260 + index * 40, index * 70);
  const b = size * slot.size * (lite ? 1.3 : 1);
  const rx = slot.rx * (lite ? 0.8 : 1);
  const ry = slot.ry * (lite ? 0.8 : 1);
  const N = 16;
  const inputRange: number[] = [];
  const xs: number[] = [];
  const ys: number[] = [];
  const ops: number[] = [];
  const scs: number[] = [];
  const rots: string[] = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const a = (t * slot.dir + slot.phase) * Math.PI * 2;
    const depth = (Math.sin(a) + 1) / 2; // 0 = far side, 1 = near side
    inputRange.push(t);
    xs.push(size * rx * Math.cos(a));
    ys.push(size * ry * Math.sin(a) + size * 0.035 * Math.sin(a * 3));
    ops.push(0.55 + 0.45 * depth);
    scs.push(0.78 + 0.22 * depth);
    rots.push(`${(-Math.sin(a) * slot.dir * 14).toFixed(1)}deg`);
  }
  const translateX = path.interpolate({ inputRange, outputRange: xs });
  const translateY = path.interpolate({ inputRange, outputRange: ys });
  const opacity = path.interpolate({ inputRange, outputRange: ops });
  const scale = path.interpolate({ inputRange, outputRange: scs });
  const rotate = path.interpolate({ inputRange, outputRange: rots });
  const scaleX = flap.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 0.22, 1] });
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: "absolute",
        left: size * 0.5 - b / 2,
        top: size * slot.cy - b / 2,
        width: b,
        height: b,
        opacity,
        transform: [{ translateX }, { translateY }, { rotate }, { scale }],
      }}
    >
      <Animated.View style={{ width: b, height: b, alignItems: "center", justifyContent: "center", transform: [{ scaleX }] }}>
        <ButterflyShape size={b} />
      </Animated.View>
    </Animated.View>
  );
}

// Saqr — ice crystals drifting down (back), sharp light glints popping on
// and off (front), and from stage 3 a wind streak (his speed).
const SNOW_X = [0.14, 0.84, 0.30, 0.70, 0.50, 0.92];

function Snowflake({ size, index }: { size: number; index: number }) {
  const v = useLoop(3200 + index * 420, index * 560);
  const d = size * (0.13 + (index % 2) * 0.04);
  const translateY = v.interpolate({ inputRange: [0, 1], outputRange: [0, size * 0.75] });
  const translateX = v.interpolate(wave(size * 0.05, { phase: index * 0.3 }));
  const rotate = v.interpolate({ inputRange: [0, 1], outputRange: ["0deg", `${index % 2 ? -180 : 180}deg`] });
  const opacity = v.interpolate({ inputRange: [0, 0.15, 0.8, 1], outputRange: [0, 0.9, 0.7, 0] });
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: "absolute",
        left: size * SNOW_X[index % SNOW_X.length] - d / 2,
        top: size * 0.04 - d / 2,
        width: d,
        height: d,
        opacity,
        transform: [{ translateX }, { translateY }, { rotate }],
      }}
    >
      <SnowflakeShape size={d} color={index % 2 ? ICE.mid : ICE.light} />
    </Animated.View>
  );
}

const GLINT_SLOTS = [
  { x: 0.36, y: 0.28, dur: 1800 },
  { x: 0.74, y: 0.18, dur: 2200 },
  { x: 0.18, y: 0.62, dur: 2000 },
  { x: 0.84, y: 0.60, dur: 2400 },
];

function Glint({ size, index, scaleMul = 1 }: { size: number; index: number; scaleMul?: number }) {
  const slot = GLINT_SLOTS[index % GLINT_SLOTS.length];
  const v = useLoop(slot.dur, index * 520);
  const d = size * 0.22 * scaleMul;
  const scale = v.interpolate({ inputRange: [0, 0.5, 0.62, 0.8, 1], outputRange: [0, 0, 1.2, 0, 0] });
  const opacity = v.interpolate({ inputRange: [0, 0.5, 0.62, 0.8, 1], outputRange: [0, 0, 1, 0, 0] });
  const rotate = v.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "120deg"] });
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: "absolute",
        left: size * slot.x - d / 2,
        top: size * slot.y - d / 2,
        width: d,
        height: d,
        opacity,
        transform: [{ rotate }, { scale }],
      }}
    >
      <View style={{ position: "absolute", left: -d * 0.25, top: -d * 0.25 }}>
        <GlowDisc size={d * 1.5} color={ICE.glow} strength={0.7} />
      </View>
      <SparkleShape size={d} color="#FFFFFF" />
    </Animated.View>
  );
}

function WindStreak({ size, index }: { size: number; index: number }) {
  const v = useLoop(2600 + index * 500, 900 + index * 700);
  const width = size * 0.6;
  const height = Math.max(1.5, size * 0.014);
  const translateX = v.interpolate({ inputRange: [0, 0.35, 1], outputRange: [-size * 0.8, size * 0.8, size * 0.8] });
  const opacity = v.interpolate({ inputRange: [0, 0.05, 0.3, 0.35, 1], outputRange: [0, 0.7, 0.7, 0, 0] });
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: "absolute",
        left: size / 2 - width / 2,
        top: size * (0.34 + index * 0.22),
        width,
        height,
        borderRadius: height,
        backgroundColor: index % 2 ? ICE.mid : "#FFFFFF",
        opacity,
        transform: [{ translateX }],
      }}
    />
  );
}

// Fanak — will-o'-wisps of green fox-fire circling him (front) and plum
// shadow smoke curling up behind him (back). Wisps orbit like Layla's moths
// (same far-side dimming) but stay upright and flicker like flames.
const WISP_SLOTS = [
  { dur: 5200, phase: 0.1, dir: 1, rx: 0.46, ry: 0.16, cy: 0.52, size: 0.2 },
  { dur: 6400, phase: 0.55, dir: -1, rx: 0.40, ry: 0.12, cy: 0.30, size: 0.16 },
  { dur: 5800, phase: 0.8, dir: 1, rx: 0.52, ry: 0.14, cy: 0.72, size: 0.14 },
  { dur: 7000, phase: 0.33, dir: -1, rx: 0.36, ry: 0.10, cy: 0.12, size: 0.13 },
];

function Wisp({ size, index, lite = false }: { size: number; index: number; lite?: boolean }) {
  const slot = WISP_SLOTS[index % WISP_SLOTS.length];
  const path = useLoop(slot.dur);
  const flicker = useLoop(520 + index * 90, index * 110);
  const h = size * slot.size * (lite ? 1.4 : 1);
  const w = h * 0.68;
  const N = 16;
  const inputRange: number[] = [];
  const xs: number[] = [];
  const ys: number[] = [];
  const ops: number[] = [];
  const scs: number[] = [];
  const tilts: string[] = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const a = (t * slot.dir + slot.phase) * Math.PI * 2;
    const depth = (Math.sin(a) + 1) / 2;
    inputRange.push(t);
    xs.push(size * slot.rx * (lite ? 0.75 : 1) * Math.cos(a));
    ys.push(size * slot.ry * Math.sin(a) - size * 0.04 * Math.sin(a * 2));
    ops.push(0.45 + 0.55 * depth);
    scs.push(0.75 + 0.25 * depth);
    // trailing lean: the flame tilts against its direction of travel
    tilts.push(`${(Math.sin(a) * slot.dir * 12).toFixed(1)}deg`);
  }
  const translateX = path.interpolate({ inputRange, outputRange: xs });
  const translateY = path.interpolate({ inputRange, outputRange: ys });
  const opacity = path.interpolate({ inputRange, outputRange: ops });
  const scale = path.interpolate({ inputRange, outputRange: scs });
  const rotate = path.interpolate({ inputRange, outputRange: tilts });
  const scaleY = flicker.interpolate({ inputRange: [0, 0.25, 0.5, 0.75, 1], outputRange: [1, 1.18, 0.9, 1.1, 1] });
  const g = h * 1.4;
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: "absolute",
        left: size * 0.5 - w / 2,
        top: size * slot.cy - h / 2,
        width: w,
        height: h,
        opacity,
        transform: [{ translateX }, { translateY }, { rotate }, { scale }],
      }}
    >
      <View style={{ position: "absolute", left: (w - g) / 2, top: (h - g) / 2 + h * 0.12 }}>
        <GlowDisc size={g} color={FOX.glow} strength={0.55} />
      </View>
      <Animated.View style={{ width: w, height: h, transform: [{ translateY: h / 2 }, { scaleY }, { translateY: -h / 2 }] }}>
        <FlameShape w={w} h={h} palette={FOXFIRE_PALETTE} />
      </Animated.View>
    </Animated.View>
  );
}

const SMOKE_X = [0.3, 0.7, 0.5, 0.2, 0.8];

function SmokePuff({ size, index }: { size: number; index: number }) {
  const v = useLoop(3000 + index * 520, index * 900);
  const d = size * (0.34 + (index % 2) * 0.1);
  const translateY = v.interpolate({ inputRange: [0, 1], outputRange: [0, -size * 0.45] });
  const translateX = v.interpolate(wave(size * 0.06, { phase: index * 0.27 }));
  const scale = v.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1.4] });
  const opacity = v.interpolate({ inputRange: [0, 0.2, 0.7, 1], outputRange: [0, 0.75, 0.45, 0] });
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: "absolute",
        left: size * SMOKE_X[index % SMOKE_X.length] - d / 2,
        top: size * 0.78 - d / 2,
        width: d,
        height: d,
        opacity,
        transform: [{ translateX }, { translateY }, { scale }],
      }}
    >
      <GlowDisc size={d} color={FOX.smoke} strength={0.95} />
    </Animated.View>
  );
}

const MISCHIEF_SPARKS = ["#D9F99D", "#A3E635"];

// ── Ambient layer ─────────────────────────────────────────────────────

const AMBIENT_COUNTS: Record<CompanionType, Record<"a" | "b", [number, number, number, number, number]>> = {
  // a = primary element, b = secondary element; index = stage - 1
  anka:    { a: [3, 3, 4, 5, 5], b: [5, 6, 7, 9, 11] },  // flame bed, embers
  dschinn: { a: [1, 2, 2, 3, 4], b: [3, 4, 5, 6, 7] },   // bolts, sparkles
  layla:   { a: [1, 1, 2, 3, 3], b: [3, 4, 5, 6, 7] },   // butterflies, dust
  saqr:    { a: [2, 3, 3, 4, 4], b: [3, 3, 4, 5, 6] },   // glints, snowflakes
  fanak:   { a: [1, 2, 2, 3, 4], b: [1, 2, 2, 3, 3] },   // wisps, smoke puffs (+ sparks = b)
};
const LITE_COUNTS: Record<CompanionType, { a: number; b: number }> = {
  anka: { a: 1, b: 2 },
  dschinn: { a: 1, b: 2 },
  layla: { a: 1, b: 0 },
  saqr: { a: 1, b: 1 },
  fanak: { a: 1, b: 0 },
};

// Where the art's feet sit (fraction of the square), for seating Anka's
// flames — the wide stage-4 art is letterboxed by resizeMode="contain".
const ANKA_BASE_Y: Record<CompanionStage, number> = { 1: 0.97, 2: 0.97, 3: 0.97, 4: 0.86, 5: 0.96 };

const AURA_PERIOD: Record<CompanionType, number> = { anka: 1500, dschinn: 2000, layla: 2800, saqr: 2600, fanak: 1900 };

export interface CompanionAmbientFXProps {
  type: CompanionType;
  stage: CompanionStage;
  size: number;
  layer: "back" | "front";
  lite?: boolean;
}

function range(n: number): number[] {
  return Array.from({ length: n }, (_, i) => i);
}

export function CompanionAmbientFX({ type, stage, size, layer, lite = false }: CompanionAmbientFXProps) {
  const a = lite ? LITE_COUNTS[type].a : AMBIENT_COUNTS[type].a[stage - 1];
  const b = lite ? LITE_COUNTS[type].b : AMBIENT_COUNTS[type].b[stage - 1];
  const auraBase = lite ? 0.45 : 0.62;

  if (layer === "back") {
    return (
      <View pointerEvents="none" style={{ position: "absolute", left: 0, top: 0, width: size, height: size }}>
        <Aura size={size} color={FX_GLOW[type]} period={AURA_PERIOD[type]} base={auraBase} />
        {type === "anka" && !lite && stage >= 2 && FLARE_SLOTS.map((slot, order) => (
          <Flame key={`x${order}`} size={size} slot={slot} order={order} stage={stage} baseY={ANKA_BASE_Y[stage]} />
        ))}
        {type === "dschinn" && range(b).map((i) => (
          <Sparkle key={`s${i}`} size={size} index={i} colors={GOLD_SPARKS} scaleMul={lite ? 1.4 : 1} />
        ))}
        {type === "layla" && range(b).map((i) => (
          <RisingDot key={`d${i}`} size={size} index={i} colors={DUST} startY={0.8} rise={0.5} period={1900} stagger={260} />
        ))}
        {type === "saqr" && range(b).map((i) => <Snowflake key={`n${i}`} size={size} index={i} />)}
        {type === "fanak" && range(b).map((i) => <SmokePuff key={`p${i}`} size={size} index={i} />)}
        {type === "fanak" && range(lite ? 1 : b + 1).map((i) => (
          <Sparkle key={`k${i}`} size={size} index={i + 2} colors={MISCHIEF_SPARKS} scaleMul={lite ? 1.3 : 0.9} />
        ))}
      </View>
    );
  }

  return (
    <View pointerEvents="none" style={{ position: "absolute", left: 0, top: 0, width: size, height: size }}>
      {type === "anka" && (FLAME_ORDER[Math.min(5, Math.max(1, a))] ?? [0]).map((slotIndex, order) => (
        <Flame key={`f${slotIndex}`} size={size} slot={BED_SLOTS[slotIndex]} order={order} stage={stage} baseY={ANKA_BASE_Y[stage] + 0.05} />
      ))}
      {type === "anka" && range(b).map((i) => (
        <RisingDot key={`e${i}`} size={size} index={i} colors={EMBERS} startY={ANKA_BASE_Y[stage] - 0.08} rise={0.66} period={1400} stagger={150} />
      ))}
      {type === "dschinn" && range(a).map((i) => <Bolt key={`b${i}`} size={size} index={i} scaleMul={lite ? 1.3 : 1} />)}
      {type === "layla" && range(a).map((i) => <Butterfly key={`m${i}`} size={size} index={i} lite={lite} />)}
      {type === "saqr" && range(a).map((i) => <Glint key={`g${i}`} size={size} index={i} scaleMul={lite ? 1.4 : 1} />)}
      {type === "saqr" && !lite && stage >= 3 && <WindStreak size={size} index={0} />}
      {type === "fanak" && range(a).map((i) => <Wisp key={`w${i}`} size={size} index={i} lite={lite} />)}
    </View>
  );
}

// ── Bursts ────────────────────────────────────────────────────────────

interface BurstPiece {
  angle: number;   // degrees, screen coords (-90 = straight up)
  dist: number;    // final distance, fraction of the burst box
  delay: number;   // 0..0.3 of the burst's progress
}

function fan(count: number, from: number, to: number, dist: number, jitter = 0): BurstPiece[] {
  return range(count).map((i) => ({
    angle: count === 1 ? (from + to) / 2 : from + ((to - from) * i) / (count - 1),
    dist: dist * (1 - jitter * ((i * 37) % 10) / 10),
    delay: ((i * 13) % 5) * 0.03,
  }));
}

function ring(count: number, offset: number, dist: number): BurstPiece[] {
  return range(count).map((i) => ({ angle: offset + (360 * i) / count, dist, delay: (i % 2) * 0.04 }));
}

function delayed(stops: number[], delay: number): number[] {
  // Shift every inner stop later by `delay` while keeping 0 and 1 anchored.
  // s + d(1-s) is strictly increasing in s and stays < 1 for s < 1, so the
  // stops stay strictly increasing (no equal neighbours for the native
  // interpolation node to divide by).
  return stops.map((s) => (s === 0 || s === 1 ? s : s + delay * (1 - s)));
}

// orient: which way the drawn shape points at rest ("up" = tip at the top,
// like a flame) so it can be turned to face its flight direction; "none"
// keeps it upright (sparkles, butterflies, dots).
function BurstPieceView({ p, piece, box, w, h, children, opacityStops, opacityValues, scaleStops, scaleValues, spin = 0, gravity = 0, wiggle = 0, orient = "up" }: {
  p: Animated.Value;
  piece: BurstPiece;
  box: number;
  w: number;
  h: number;
  children: React.ReactNode;
  opacityStops: number[];
  opacityValues: number[];
  scaleStops: number[];
  scaleValues: number[];
  spin?: number;
  gravity?: number;
  wiggle?: number;
  orient?: "up" | "down" | "none";
}) {
  const rad = (piece.angle * Math.PI) / 180;
  const r1 = box * piece.dist;
  const r0 = box * 0.05;
  const N = 8;
  const inputRange: number[] = [];
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const local = Math.max(0, (t - piece.delay) / (1 - piece.delay));
    const r = r0 + (r1 - r0) * local;
    const wob = wiggle * box * Math.sin(local * Math.PI * 3);
    inputRange.push(t);
    xs.push(Math.cos(rad) * r - Math.sin(rad) * wob);
    ys.push(Math.sin(rad) * r + Math.cos(rad) * wob + gravity * box * local * local);
  }
  const translateX = p.interpolate({ inputRange, outputRange: xs });
  const translateY = p.interpolate({ inputRange, outputRange: ys });
  const opacity = p.interpolate({ inputRange: delayed(opacityStops, piece.delay), outputRange: opacityValues });
  const scale = p.interpolate({ inputRange: delayed(scaleStops, piece.delay), outputRange: scaleValues });
  const baseRot = orient === "up" ? piece.angle + 90 : orient === "down" ? piece.angle - 90 : 0;
  const rotate = p.interpolate({ inputRange: [0, 1], outputRange: [`${baseRot}deg`, `${baseRot + spin}deg`] });
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: "absolute",
        left: box / 2 - w / 2,
        top: box / 2 - h / 2,
        width: w,
        height: h,
        alignItems: "center",
        justifyContent: "center",
        opacity,
        transform: [{ translateX }, { translateY }, { rotate }, { scale }],
      }}
    >
      {children}
    </Animated.View>
  );
}

export interface SignatureBurstProps {
  type: CompanionType;
  // Side of the (square, centered) burst box — pieces fly out to ~45% of it.
  size: number;
  // Each new non-zero value plays the burst once; 0 = idle (renders nothing visible).
  playKey: number;
  big?: boolean;
}

export function SignatureBurst({ type, size, playKey, big = false }: SignatureBurstProps) {
  const p = useRef(new Animated.Value(0)).current;
  const flap = useRef(new Animated.Value(0)).current;
  const duration = big ? 1300 : 950;

  useEffect(() => {
    if (!playKey) return;
    p.setValue(0);
    const anim = Animated.timing(p, { toValue: 1, duration, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    anim.start();
    let flapLoop: Animated.CompositeAnimation | null = null;
    if (type === "layla") {
      flap.setValue(0);
      flapLoop = Animated.loop(Animated.timing(flap, { toValue: 1, duration: 220, easing: Easing.linear, useNativeDriver: true }));
      flapLoop.start();
    }
    const stopFlap = setTimeout(() => flapLoop?.stop(), duration + 80);
    return () => {
      anim.stop();
      flapLoop?.stop();
      clearTimeout(stopFlap);
    };
  }, [playKey, p, flap, duration, type]);

  const flashD = size * 0.9;
  const flashOpacity = p.interpolate({ inputRange: [0, 0.06, 0.3, 0.7, 1], outputRange: [0, 0.9, 0.35, 0, 0] });
  const flashScale = p.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0.5, 1.2, 1.4] });
  const n = big ? 1.4 : 1;

  let pieces: React.ReactNode = null;
  if (type === "anka") {
    const fh = size * 0.17;
    const fw = fh * 0.66;
    pieces = (
      <>
        {fan(Math.round(9 * n), -170, -10, 0.4, 0.3).map((piece, i) => (
          <BurstPieceView key={`f${i}`} p={p} piece={piece} box={size} w={fw} h={fh}
            opacityStops={[0, 0.08, 0.45, 0.85, 1]} opacityValues={[0, 1, 0.9, 0, 0]}
            scaleStops={[0, 0.25, 0.85, 1]} scaleValues={[0.3, 1.1, 0.7, 0.5]}>
            <FlameShape w={fw} h={fh} />
          </BurstPieceView>
        ))}
        {ring(Math.round(10 * n), -80, 0.47).map((piece, i) => (
          <BurstPieceView key={`e${i}`} p={p} piece={{ ...piece, dist: piece.dist * (0.75 + (i % 3) * 0.12) }} box={size} w={size * 0.04} h={size * 0.04}
            opacityStops={[0, 0.06, 0.7, 1]} opacityValues={[0, 1, 0.8, 0]}
            scaleStops={[0, 0.2, 1]} scaleValues={[0.5, 1.2, 0.3]} gravity={0.08} orient="none">
            <View style={{ width: size * 0.04, height: size * 0.04, borderRadius: size * 0.02, backgroundColor: EMBERS[i % EMBERS.length] }} />
          </BurstPieceView>
        ))}
      </>
    );
  } else if (type === "dschinn") {
    const bh = size * 0.2;
    const bw = bh * 0.68;
    pieces = (
      <>
        {ring(Math.round(6 * n), 15, 0.36).map((piece, i) => (
          <BurstPieceView key={`b${i}`} p={p} piece={piece} box={size} w={bw} h={bh}
            opacityStops={[0, 0.05, 0.12, 0.2, 0.45, 0.75, 1]} opacityValues={[0, 1, 0.2, 1, 0.85, 0, 0]}
            scaleStops={[0, 0.12, 1]} scaleValues={[0.5, 1.1, 0.8]} orient="down">
            <BoltShape w={bw} h={bh} />
          </BurstPieceView>
        ))}
        {ring(Math.round(6 * n), 45, 0.46).map((piece, i) => (
          <BurstPieceView key={`s${i}`} p={p} piece={piece} box={size} w={size * 0.09} h={size * 0.09}
            opacityStops={[0, 0.1, 0.6, 1]} opacityValues={[0, 1, 0.8, 0]}
            scaleStops={[0, 0.3, 1]} scaleValues={[0.3, 1.2, 0.4]} spin={180} orient="none">
            <SparkleShape size={size * 0.09} color={GOLD_SPARKS[i % 2]} />
          </BurstPieceView>
        ))}
      </>
    );
  } else if (type === "layla") {
    const bs = size * 0.14;
    const scaleX = flap.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 0.22, 1] });
    pieces = (
      <>
        {fan(Math.round(6 * n), -155, -25, 0.44, 0.25).map((piece, i) => (
          <BurstPieceView key={`m${i}`} p={p} piece={piece} box={size} w={bs} h={bs}
            opacityStops={[0, 0.1, 0.65, 1]} opacityValues={[0, 1, 1, 0]}
            scaleStops={[0, 0.25, 1]} scaleValues={[0.4, 1, 0.9]} wiggle={0.05} orient="none">
            <Animated.View style={{ transform: [{ scaleX }] }}>
              <ButterflyShape size={bs} />
            </Animated.View>
          </BurstPieceView>
        ))}
        {ring(Math.round(5 * n), 10, 0.3).map((piece, i) => (
          <BurstPieceView key={`s${i}`} p={p} piece={piece} box={size} w={size * 0.07} h={size * 0.07}
            opacityStops={[0, 0.15, 0.5, 1]} opacityValues={[0, 1, 0.7, 0]}
            scaleStops={[0, 0.3, 1]} scaleValues={[0.2, 1.1, 0.4]} spin={90} orient="none">
            <SparkleShape size={size * 0.07} color={i % 2 ? MOTH.light : MOTH.mid} />
          </BurstPieceView>
        ))}
      </>
    );
  } else if (type === "fanak") {
    const fh = size * 0.16;
    const fw = fh * 0.68;
    pieces = (
      <>
        {ring(Math.round(8 * n), 22, 0.3).map((piece, i) => (
          <BurstPieceView key={`p${i}`} p={p} piece={piece} box={size} w={size * 0.26} h={size * 0.26}
            opacityStops={[0, 0.08, 0.55, 1]} opacityValues={[0, 0.85, 0.5, 0]}
            scaleStops={[0, 0.3, 1]} scaleValues={[0.3, 1.1, 1.5]} orient="none">
            <GlowDisc size={size * 0.26} color={FOX.smoke} strength={0.95} />
          </BurstPieceView>
        ))}
        {fan(Math.round(7 * n), -165, -15, 0.44, 0.3).map((piece, i) => (
          <BurstPieceView key={`f${i}`} p={p} piece={piece} box={size} w={fw} h={fh}
            opacityStops={[0, 0.08, 0.5, 0.88, 1]} opacityValues={[0, 1, 0.9, 0, 0]}
            scaleStops={[0, 0.25, 1]} scaleValues={[0.3, 1.1, 0.6]} wiggle={0.035}>
            <FlameShape w={fw} h={fh} palette={FOXFIRE_PALETTE} />
          </BurstPieceView>
        ))}
        {ring(Math.round(4 * n), 45, 0.47).map((piece, i) => (
          <BurstPieceView key={`s${i}`} p={p} piece={{ ...piece, delay: 0.06 }} box={size} w={size * 0.1} h={size * 0.1}
            opacityStops={[0, 0.12, 0.6, 1]} opacityValues={[0, 1, 0.85, 0]}
            scaleStops={[0, 0.3, 1]} scaleValues={[0.3, 1.15, 0.6]} spin={i % 2 ? 300 : -300} orient="none">
            <SpadeShape size={size * 0.1} color={FOX.spade} />
          </BurstPieceView>
        ))}
      </>
    );
  } else {
    const sh = size * 0.13;
    const sw = sh * 0.4;
    pieces = (
      <>
        {ring(Math.round(8 * n), 0, 0.42).map((piece, i) => (
          <BurstPieceView key={`i${i}`} p={p} piece={piece} box={size} w={sw} h={sh}
            opacityStops={[0, 0.06, 0.5, 0.9, 1]} opacityValues={[0, 1, 0.9, 0, 0]}
            scaleStops={[0, 0.2, 1]} scaleValues={[0.4, 1.1, 0.7]} spin={i % 2 ? 200 : -200}>
            <ShardShape w={sw} h={sh} />
          </BurstPieceView>
        ))}
        {ring(4, 45, 0.28).map((piece, i) => (
          <BurstPieceView key={`g${i}`} p={p} piece={{ ...piece, delay: 0.12 + i * 0.05 }} box={size} w={size * 0.12} h={size * 0.12}
            opacityStops={[0, 0.2, 0.35, 0.55, 1]} opacityValues={[0, 0, 1, 0, 0]}
            scaleStops={[0, 0.2, 0.35, 0.55, 1]} scaleValues={[0, 0, 1.3, 0, 0]} spin={120} orient="none">
            <SparkleShape size={size * 0.12} color="#FFFFFF" />
          </BurstPieceView>
        ))}
      </>
    );
  }

  return (
    <View pointerEvents="none" style={{ width: size, height: size }}>
      <Animated.View
        pointerEvents="none"
        style={{
          position: "absolute",
          left: (size - flashD) / 2,
          top: (size - flashD) / 2,
          width: flashD,
          height: flashD,
          opacity: flashOpacity,
          transform: [{ scale: flashScale }],
        }}
      >
        <GlowDisc size={flashD} color={type === "dschinn" ? "#FFF7C2" : FX_GLOW[type]} />
      </Animated.View>
      {pieces}
    </View>
  );
}

// The companion each reaction feeds pops out of the tapped pill for a
// moment — always its stage-2 art (the reactor doesn't know the author's
// actual stage, and stage 2 is each character's most readable small form).
const CAMEO_STAGE_INDEX = 1;

export function ReactionBurst({ type, size, playKey }: { type: CompanionType; size: number; playKey: number }) {
  const p = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!playKey) return;
    p.setValue(0);
    const anim = Animated.timing(p, { toValue: 1, duration: 1000, easing: Easing.out(Easing.quad), useNativeDriver: true });
    anim.start();
    return () => anim.stop();
  }, [playKey, p]);

  const cameo = size * 0.38;
  const translateY = p.interpolate({ inputRange: [0, 0.25, 0.4, 1], outputRange: [0, -size * 0.38, -size * 0.33, -size * 0.44] });
  const scale = p.interpolate({ inputRange: [0, 0.25, 0.4, 1], outputRange: [0.2, 1.15, 1, 0.9] });
  const opacity = p.interpolate({ inputRange: [0, 0.1, 0.7, 1], outputRange: [0, 1, 1, 0] });
  const rotate = p.interpolate({ inputRange: [0, 0.25, 0.5, 0.75, 1], outputRange: ["-12deg", "8deg", "-5deg", "3deg", "0deg"] });

  return (
    <View pointerEvents="none" style={{ width: size, height: size }}>
      <SignatureBurst type={type} size={size} playKey={playKey} />
      <Animated.Image
        source={COMPANION_IMAGES[type][CAMEO_STAGE_INDEX]}
        resizeMode="contain"
        style={{
          position: "absolute",
          left: (size - cameo) / 2,
          top: (size - cameo) / 2,
          width: cameo,
          height: cameo,
          opacity,
          transform: [{ translateY }, { rotate }, { scale }],
        }}
      />
    </View>
  );
}

// ── Egg sparkles (exported for CompanionEgg) ──────────────────────────

const EGG_SPARK_SLOTS = [{ x: 0.2, y: 0.25 }, { x: 0.82, y: 0.35 }, { x: 0.7, y: 0.85 }];

export function EggSparkles({ size, count }: { size: number; count: number }) {
  return (
    <View pointerEvents="none" style={{ position: "absolute", left: 0, top: 0, width: size, height: size }}>
      {range(count).map((i) => (
        <Sparkle key={i} size={size} index={i} colors={["#FFE7A3", "#E9D5FF"]} slots={EGG_SPARK_SLOTS} scaleMul={1.1} />
      ))}
    </View>
  );
}

export { useLoop, wave, waveDeg };
