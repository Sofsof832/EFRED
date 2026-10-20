// components/Companion.tsx
// Real character art (PNG, transparent background) per companion type; all
// motion lives on wrapping Animated.Views that only ever touch
// opacity/transform (native driver) — see git history for why: animating
// shadow/border/color props with the native driver has crashed this app
// before, so that class of prop is off-limits here entirely.
//
// "Lebendige Begleiter" pass (2026-10): the companion is never a still
// image anymore —
//   - idle: each character breathes and floats with its own personality
//     (Dschinn hovers loosely, Saqr stands still and sizes you up, …);
//   - signature element around it, always on (components/CompanionFX.tsx):
//     Anka Feuer, Dschinn Blitze, Layla Schmetterlinge, Saqr Eis & Licht;
//   - `mood` lets a screen hype it up ("hype" while the player types,
//     "urgent" in the last seconds) without any extra wiring;
//   - win/evolve reactions fire that element as a burst.
// Small renders (< 50 px, e.g. list rows and the tab bar) automatically use
// a lighter effect set; `fx` overrides that. With the OS "Reduce Motion"
// setting on, the always-on loops are dropped entirely (still image, bursts
// on win/evolve only).

import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { View, Animated, Easing, Image } from "react-native";
import Svg, { Defs, LinearGradient, Stop, Polygon, Path } from "react-native-svg";
import { COMPANIONS, type CompanionType, type CompanionStage } from "../lib/companions";
import { Colors } from "../constants/design";
import { COMPANION_IMAGES } from "./companionImages";
import { CompanionAmbientFX, SignatureBurst, GlowDisc, EggSparkles, FX_GLOW, useLoop, useReduceMotion, wave, waveDeg } from "./CompanionFX";

// Re-exported so existing imports (`COMPANION_IMAGES` / `StageImages` from
// "./Companion") keep working after the art moved to its own module.
export { COMPANION_IMAGES } from "./companionImages";
export type { StageImages } from "./companionImages";

export type CompanionMood = "idle" | "hype" | "urgent";
export type CompanionFxLevel = "auto" | "full" | "lite" | "off";

interface CompanionProps {
  type: CompanionType;
  stage: CompanionStage;
  size?: number;
  // Screen-driven energy level — see the header comment.
  mood?: CompanionMood;
  fx?: CompanionFxLevel;
}

export interface CompanionHandle {
  triggerReaction: (type: "win" | "lose" | "evolve") => void;
}

const STAGE_SCALE: Record<CompanionStage, number> = { 1: 1, 2: 1.08, 3: 1.16, 4: 1.28, 5: 1.42 };

// Where each creature's head sits, as a fraction of the image height —
// used to seat the stage-4 flame crown just above it.
const HEAD_TOP: Record<CompanionType, number> = {
  anka: 0.08,
  dschinn: 0.14,
  saqr: 0.07,
  layla: 0.02,
  fanak: 0.1,
};

// Fanak's own horns already are his stage-4+ crown — no extra flame crown.
const SHOWS_CROWN: Record<CompanionType, boolean> = { anka: true, dschinn: true, saqr: true, layla: true, fanak: false };

const LITE_BELOW = 50;

// Idle personality: period of one breath/float cycle, float height and
// breath depth (fractions of the size), sway angle (degrees).
const IDLE: Record<CompanionType, { period: number; bob: number; breath: number; sway: number }> = {
  anka:    { period: 2200, bob: 0.025, breath: 0.025, sway: 1.5 },
  dschinn: { period: 2800, bob: 0.045, breath: 0.02,  sway: 3.5 },
  saqr:    { period: 3200, bob: 0.015, breath: 0.02,  sway: 0 },
  layla:   { period: 3000, bob: 0.035, breath: 0.03,  sway: 2.5 },
  // sly side-to-side rocking — up to something
  fanak:   { period: 2000, bob: 0.025, breath: 0.022, sway: 4.5 },
};

const WIN_SCALE_PEAK: Record<CompanionType, number> = { anka: 1.3, dschinn: 1.35, saqr: 1.15, layla: 1.25, fanak: 1.3 };

const MOOD_VALUE: Record<CompanionMood, number> = { idle: 0, hype: 1, urgent: 2 };

export const Companion = forwardRef<CompanionHandle, CompanionProps>(function Companion(
  { type, stage, size = 140, mood = "idle", fx = "auto" },
  ref
) {
  const def = COMPANIONS[type];
  const effectiveSize = size * STAGE_SCALE[stage];
  const reduceMotion = useReduceMotion();
  const fxLevel: Exclude<CompanionFxLevel, "auto"> = reduceMotion
    ? "off"
    : fx === "auto" ? (size < LITE_BELOW ? "lite" : "full") : fx;

  // Tracks stage transitions across renders (plain refs, updated during
  // render — not effects, so the value is available synchronously the
  // moment triggerReaction('evolve') fires from the parent's own effect,
  // with no dependency-array staleness to worry about). priorStageRef only
  // moves when stage actually changes, so it stays correct across renders
  // where stage doesn't move.
  const shownStageRef = useRef(stage);
  const priorStageRef = useRef(stage);
  if (shownStageRef.current !== stage) {
    priorStageRef.current = shownStageRef.current;
    shownStageRef.current = stage;
  }
  // The stage image currently fading out on top of the current one — only
  // set while an evolve crossfade is in flight.
  const [fadingFromStage, setFadingFromStage] = useState<CompanionStage | null>(null);
  const evolveCrossfade = useRef(new Animated.Value(0)).current;

  // Signature burst (CompanionFX) — bumped by win/evolve. Mounted lazily on
  // the first bump, so the many companions that never celebrate (list rows,
  // tab bar) never pay for it.
  const [burstKey, setBurstKey] = useState(0);
  const [burstBig, setBurstBig] = useState(false);

  // Reaction values — all rest at their neutral value (0 / 1) until
  // triggerReaction() fires, so they cost nothing while idle.
  const reactionY     = useRef(new Animated.Value(0)).current;
  const reactionX     = useRef(new Animated.Value(0)).current;
  const reactionScale = useRef(new Animated.Value(1)).current;
  const reactionTilt  = useRef(new Animated.Value(0)).current;
  const winFlashAnim   = useRef(new Animated.Value(0)).current;
  const evolveAuraAnim = useRef(new Animated.Value(0)).current;

  // ── Idle + mood ──
  const idle = IDLE[type];
  const idleLoop = useLoop(idle.period, 0, !reduceMotion);
  // Saqr's own idle beat: a periodic head tilt, as if sizing you up.
  const saqrTilt = useLoop(4600, 1200, type === "saqr" && !reduceMotion);
  const moodAnim = useRef(new Animated.Value(MOOD_VALUE[mood])).current;
  useEffect(() => {
    Animated.timing(moodAnim, {
      toValue: MOOD_VALUE[mood],
      duration: 350,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    }).start();
  }, [mood, moodAnim]);
  const excitedLoop = useLoop(560, 0, mood !== "idle" && !reduceMotion);
  const trembleLoop = useLoop(380, 0, mood === "urgent" && !reduceMotion);

  useImperativeHandle(ref, () => ({
    triggerReaction: (kind) => {
      if (kind === "win") {
        reactionY.setValue(0);
        Animated.sequence([
          Animated.spring(reactionY, { toValue: -30, useNativeDriver: true, speed: 20, bounciness: 10 }),
          Animated.spring(reactionY, { toValue: 0,   useNativeDriver: true, speed: 14, bounciness: 8 }),
        ]).start();
        winFlashAnim.setValue(0);
        Animated.sequence([
          Animated.timing(winFlashAnim, { toValue: 1, duration: 200, useNativeDriver: true }),
          Animated.timing(winFlashAnim, { toValue: 0, duration: 700, useNativeDriver: true }),
        ]).start();

        const scalePeak = WIN_SCALE_PEAK[type];
        if (scalePeak > 1) {
          reactionScale.setValue(1);
          Animated.sequence([
            Animated.spring(reactionScale, { toValue: scalePeak, useNativeDriver: true, speed: 18, bounciness: 10 }),
            Animated.spring(reactionScale, { toValue: 1,         useNativeDriver: true, speed: 14, bounciness: 6 }),
          ]).start();
        }
        if (type === "saqr") {
          // Wind-gust tilt on top of the bump — the falcon leans into it.
          reactionTilt.setValue(0);
          Animated.sequence([
            Animated.timing(reactionTilt, { toValue: 1,  duration: 120, easing: Easing.out(Easing.quad),   useNativeDriver: true }),
            Animated.timing(reactionTilt, { toValue: -1, duration: 160, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
            Animated.timing(reactionTilt, { toValue: 0,  duration: 160, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
          ]).start();
        }
        setBurstBig(false);
        setBurstKey((k) => k + 1);
      } else if (kind === "lose") {
        reactionX.setValue(0);
        Animated.sequence([
          Animated.timing(reactionX, { toValue: 8,  duration: 60, useNativeDriver: true }),
          Animated.timing(reactionX, { toValue: -8, duration: 60, useNativeDriver: true }),
          Animated.timing(reactionX, { toValue: 8,  duration: 60, useNativeDriver: true }),
          Animated.timing(reactionX, { toValue: -8, duration: 60, useNativeDriver: true }),
          Animated.timing(reactionX, { toValue: 8,  duration: 60, useNativeDriver: true }),
          Animated.timing(reactionX, { toValue: -8, duration: 60, useNativeDriver: true }),
          Animated.timing(reactionX, { toValue: 0,  duration: 60, useNativeDriver: true }),
        ]).start();
      } else {
        reactionScale.setValue(1);
        evolveAuraAnim.setValue(0);
        Animated.sequence([
          Animated.spring(reactionScale, { toValue: 1.4, useNativeDriver: true, speed: 8,  bounciness: 12 }),
          Animated.spring(reactionScale, { toValue: 1,   useNativeDriver: true, speed: 10, bounciness: 6 }),
        ]).start();
        Animated.timing(evolveAuraAnim, { toValue: 1, duration: 1500, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
        setBurstBig(true);
        setBurstKey((k) => k + 1);

        // If this evolve call coincides with an actual stage bump, this is
        // the moment of transformation — briefly hold the old stage's art
        // on top, then crossfade it away to reveal the new stage image
        // already sitting underneath.
        const oldStage = priorStageRef.current;
        const newStage = shownStageRef.current;
        if (oldStage !== newStage) {
          setFadingFromStage(oldStage);
          evolveCrossfade.setValue(1);
          Animated.timing(evolveCrossfade, {
            toValue: 0,
            duration: 300,
            easing: Easing.inOut(Easing.quad),
            useNativeDriver: true,
          }).start(({ finished }) => {
            if (finished) setFadingFromStage(null);
          });
        }
      }
    },
  }), [type, reactionY, reactionX, reactionScale, reactionTilt, winFlashAnim, evolveAuraAnim, evolveCrossfade]);

  // Crown loop (stage 4+) — a stage marker, kept from the original design.
  const crownLoop = useLoop(1100, 0, stage >= 4 && SHOWS_CROWN[type] && !reduceMotion);

  // ── Derived transforms ──
  const bobY = idleLoop.interpolate(wave(-effectiveSize * idle.bob));
  const excitedY = excitedLoop.interpolate(wave(-effectiveSize * 0.03));
  const moodGate = moodAnim.interpolate({ inputRange: [0, 1, 2], outputRange: [0, 1, 1.3] });
  const floatY = Animated.add(bobY, Animated.multiply(excitedY, moodGate));
  const breath = idleLoop.interpolate(wave(idle.breath, { base: 1, phase: 0.25 }));
  const sway = type === "saqr"
    ? saqrTilt.interpolate({
        inputRange: [0, 0.62, 0.68, 0.82, 0.88, 1],
        outputRange: ["0deg", "0deg", "6deg", "6deg", "0deg", "0deg"],
      })
    : idleLoop.interpolate(waveDeg(idle.sway, { phase: 0.1 }));
  const tremble = trembleLoop.interpolate(waveDeg(3, { cycles: 2 }));
  const fxScale = moodAnim.interpolate({ inputRange: [0, 1, 2], outputRange: [1, 1.12, 1.22] });

  const tiltRotate = reactionTilt.interpolate({ inputRange: [-1, 0, 1], outputRange: ["-14deg", "0deg", "14deg"] });
  const crownOpacity = crownLoop.interpolate(wave(0.2, { base: 0.8 }));
  const crownScale = crownLoop.interpolate(wave(0.13, { base: 1.02 }));
  const evolveAuraScale   = evolveAuraAnim.interpolate({ inputRange: [0, 1], outputRange: [1, 1.9] });
  const evolveAuraOpacity = evolveAuraAnim.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0, 0.8, 0] });
  const winFlashScale = winFlashAnim.interpolate({ inputRange: [0, 1], outputRange: [0.8, 1.15] });

  const auraSize = effectiveSize * 1.7;
  const burstSize = effectiveSize * (burstBig ? 2.6 : 2.1);

  return (
    <View style={{ width: effectiveSize, height: effectiveSize, alignItems: "center", justifyContent: "center" }}>
      {/* Win reaction: soft flash in the companion's own color */}
      <Animated.View
        pointerEvents="none"
        style={{
          position: "absolute",
          width: auraSize,
          height: auraSize,
          top: (effectiveSize - auraSize) / 2,
          left: (effectiveSize - auraSize) / 2,
          opacity: winFlashAnim,
          transform: [{ scale: winFlashScale }],
        }}
      >
        <GlowDisc size={auraSize} color={FX_GLOW[type]} strength={0.95} />
      </Animated.View>

      {/* Evolve reaction: aura expands outward while fading */}
      <Animated.View
        pointerEvents="none"
        style={{
          position: "absolute",
          width: auraSize,
          height: auraSize,
          top: (effectiveSize - auraSize) / 2,
          left: (effectiveSize - auraSize) / 2,
          opacity: evolveAuraOpacity,
          transform: [{ scale: evolveAuraScale }],
        }}
      >
        <GlowDisc size={auraSize} color={def.colors[1]} strength={0.95} />
      </Animated.View>

      <Animated.View
        style={{
          width: effectiveSize,
          height: effectiveSize,
          transform: [
            { translateY: reactionY },
            { translateX: reactionX },
            { scale: reactionScale },
            { rotate: tiltRotate },
          ],
        }}
      >
        {/* Signature element, behind the art (aura, flames, dust, …) */}
        {fxLevel !== "off" && (
          <Animated.View pointerEvents="none" style={{ position: "absolute", width: effectiveSize, height: effectiveSize, transform: [{ scale: fxScale }] }}>
            <CompanionAmbientFX type={type} stage={stage} size={effectiveSize} layer="back" lite={fxLevel === "lite"} />
          </Animated.View>
        )}

        {/* The character itself: float + breath, personality sway, and a
            tremble only while mood === "urgent". Nested views so every
            rotation stays its own transform. */}
        <Animated.View style={{ width: effectiveSize, height: effectiveSize, transform: [{ translateY: floatY }, { scale: breath }] }}>
          <Animated.View style={{ width: effectiveSize, height: effectiveSize, transform: [{ rotate: sway }] }}>
            <Animated.View style={{ width: effectiveSize, height: effectiveSize, transform: [{ rotate: tremble }] }}>
              <Image
                source={COMPANION_IMAGES[type][stage - 1]}
                style={{ width: effectiveSize, height: effectiveSize }}
                resizeMode="contain"
              />

              {/* Evolve reaction: old stage's art held on top, crossfading out to
                  reveal the new stage image already rendered underneath. */}
              {fadingFromStage != null && (
                <View pointerEvents="none" style={{ position: "absolute", top: 0, left: 0, width: effectiveSize, height: effectiveSize }}>
                  <Animated.Image
                    source={COMPANION_IMAGES[type][fadingFromStage - 1]}
                    style={{ width: effectiveSize, height: effectiveSize, opacity: evolveCrossfade }}
                    resizeMode="contain"
                  />
                </View>
              )}

              {stage >= 4 && SHOWS_CROWN[type] && (
                <Animated.View
                  pointerEvents="none"
                  style={{
                    position: "absolute",
                    left: effectiveSize * 0.5 - effectiveSize * 0.09,
                    top: effectiveSize * HEAD_TOP[type] - effectiveSize * 0.14,
                    width: effectiveSize * 0.18,
                    height: effectiveSize * 0.18,
                    opacity: crownOpacity,
                    transform: [{ scale: crownScale }],
                  }}
                >
                  <Svg width="100%" height="100%" viewBox="0 0 100 100">
                    <Polygon points="50,0 30,60 50,45 70,60" fill={def.colors[1]} opacity={0.95} />
                    <Polygon points="50,20 38,65 50,52 62,65" fill={def.colors[0]} />
                  </Svg>
                </Animated.View>
              )}
            </Animated.View>
          </Animated.View>
        </Animated.View>

        {/* Signature element, in front of the art (embers, bolts, moths, glints) */}
        {fxLevel !== "off" && (
          <Animated.View pointerEvents="none" style={{ position: "absolute", width: effectiveSize, height: effectiveSize, transform: [{ scale: fxScale }] }}>
            <CompanionAmbientFX type={type} stage={stage} size={effectiveSize} layer="front" lite={fxLevel === "lite"} />
          </Animated.View>
        )}
      </Animated.View>

      {/* Win/evolve: the signature element as a burst (lazy-mounted) */}
      {burstKey > 0 && (
        <View
          pointerEvents="none"
          style={{ position: "absolute", left: (effectiveSize - burstSize) / 2, top: (effectiveSize - burstSize) / 2, width: burstSize, height: burstSize }}
        >
          <SignatureBurst type={type} size={burstSize} playKey={burstKey} big={burstBig} />
        </View>
      )}
    </View>
  );
});

// The not-yet-hatched state. Alive too: a soft glow, a little wobble-and-hop
// every few seconds (something in there wants out) and a few sparkles.
export function CompanionEgg({ size = 140 }: { size?: number }) {
  const reduceMotion = useReduceMotion();
  const auraLoop = useLoop(3200, 0, !reduceMotion);
  const wobbleLoop = useLoop(2900, 400, !reduceMotion);

  const auraOpacity = auraLoop.interpolate(wave(0.12, { base: 0.32 }));
  const auraScale = auraLoop.interpolate(wave(0.05, { base: 1, phase: 0.25 }));
  const wobble = wobbleLoop.interpolate({
    inputRange: [0, 0.62, 0.67, 0.72, 0.77, 0.82, 0.87, 1],
    outputRange: ["0deg", "0deg", "-9deg", "8deg", "-6deg", "4deg", "0deg", "0deg"],
  });
  const hop = wobbleLoop.interpolate({
    inputRange: [0, 0.62, 0.7, 0.8, 1],
    outputRange: [0, 0, -size * 0.045, 0, 0],
  });
  const eggSize = size * 0.6;
  const auraSize = size * 1.3;

  return (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      <Animated.View
        pointerEvents="none"
        style={{
          position: "absolute",
          width: auraSize,
          height: auraSize,
          top: (size - auraSize) / 2,
          left: (size - auraSize) / 2,
          opacity: auraOpacity,
          transform: [{ scale: auraScale }],
        }}
      >
        <GlowDisc size={auraSize} color={Colors.accent} />
      </Animated.View>
      {!reduceMotion && <EggSparkles size={size} count={size < LITE_BELOW ? 1 : 3} />}
      {/* Wobble pivots on the egg's base (shift down, rotate, shift back). */}
      <Animated.View
        style={{
          width: eggSize,
          height: eggSize,
          transform: [{ translateY: hop }, { translateY: eggSize / 2 }, { rotate: wobble }, { translateY: -eggSize / 2 }],
        }}
      >
        <Svg width={eggSize} height={eggSize} viewBox="0 0 100 100">
          <Defs>
            <LinearGradient id="egg-grad" x1="0%" y1="0%" x2="0%" y2="100%">
              <Stop offset="0%" stopColor={Colors.purpleLight} />
              <Stop offset="100%" stopColor={Colors.accent} />
            </LinearGradient>
          </Defs>
          <Path d="M50,10 C75,10 85,55 85,70 C85,90 68,96 50,96 C32,96 15,90 15,70 C15,55 25,10 50,10 Z" fill="url(#egg-grad)" opacity={0.9} />
          <Path d="M36,28 C40,20 46,17 50,17" stroke="#FFFFFF" strokeWidth={4} strokeLinecap="round" fill="none" opacity={0.45} />
        </Svg>
      </Animated.View>
    </View>
  );
}
