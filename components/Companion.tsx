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
//
// 3D pass (2026-11): screens can opt in with `render3d` — the companion is
// then a real 3D character (lib/companion3d, drawn by components/
// Companion3D.tsx) that breathes, blinks, looks around and has its own
// signature move on tap/win: Anka speit Feuer, Dschinn lacht, Saqr setzt
// die Brille auf, Layla ist charmant, Fanak guckt böse. The painted PNG
// below stays the default and the fallback (old binaries without expo-gl,
// GL errors, Reduce Motion, share cards that view-shot must capture).

import React, { forwardRef, useContext, useEffect, useImperativeHandle, useReducer, useRef, useState } from "react";
import { View, Text, Animated, Easing, Image, StyleSheet, Platform } from "react-native";
import { NavigationContext } from "@react-navigation/native";
import Svg, { Defs, LinearGradient, Stop, Polygon, Path } from "react-native-svg";
import { COMPANIONS, type CompanionType, type CompanionStage } from "../lib/companions";
import { Colors } from "../constants/design";
import { COMPANION_IMAGES } from "./companionImages";
import { emblemById } from "../lib/plus";
import { CompanionAmbientFX, SignatureBurst, GlowDisc, EggSparkles, FX_GLOW, useLoop, useReduceMotion, wave, waveDeg } from "./CompanionFX";
import { Companion3D, companion3DSupported, COMPANION_3D_MARGIN, COMPANION_3D_STILLS, type Companion3DHandle } from "./Companion3D";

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
  /** Opt-in real 3D character (see header). Ignored below MIN_3D_SIZE. */
  render3d?: boolean;
  /** 3D only: tap → signature move, horizontal drag → turn it around. */
  interactive?: boolean;
  /** 3D only: seconds between automatic signature moves (0 = off). */
  autoSignature?: number;
  /** Plus outfit (lib/plus.ts EMBLEMS id): worn on the 3D model, shown as a
   *  small emblem on the painted 2D art. */
  outfit?: string | null;
  /** Plus skin (lib/plus.ts SKINS id): transforms the whole 3D model. The
   *  painted 2D art has no skins and stays as drawn. */
  skin?: string | null;
}

const MIN_3D_SIZE = 60;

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

const Companion2D = forwardRef<CompanionHandle, CompanionProps>(function Companion2D(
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

// ── Live 3D budget ──────────────────────────────────────────────
// Every 3D companion owns a GL context. Tabs stay mounted, so without a
// budget the Heute card, the profile card, a player page and the
// collection could all hold one at once — too much for many Android
// phones (crashes / the OS closing the app). Rules: only a companion on
// the focused screen holds a context, and at most GL_SLOTS at a time; the
// most recently claimed ones win (an overlay or modal over a screen takes
// the slot, the companion below shows its still until it is free again).
const GL_SLOTS = Platform.OS === "android" ? 1 : 3;
let glSeq = 0;
let glClaims: number[] = [];
const glListeners = new Set<() => void>();
const glNotify = () => glListeners.forEach((l) => l());

function useGlSlot(want: boolean): boolean {
  const idRef = useRef(0);
  if (idRef.current === 0) idRef.current = ++glSeq;
  const [, rerender] = useReducer((x: number) => x + 1, 0);
  useEffect(() => {
    if (!want) return;
    const id = idRef.current;
    glListeners.add(rerender);
    glClaims = [...glClaims.filter((c) => c !== id), id];
    glNotify();
    return () => {
      glListeners.delete(rerender);
      glClaims = glClaims.filter((c) => c !== id);
      glNotify();
    };
  }, [want]);
  return want && glClaims.slice(-GL_SLOTS).includes(idRef.current);
}

// Focus of the screen this companion sits on (true outside a navigator).
function useScreenFocused(): boolean {
  const nav = useContext(NavigationContext);
  const [focused, setFocused] = useState(() => (nav ? nav.isFocused() : true));
  useEffect(() => {
    if (!nav) return;
    setFocused(nav.isFocused());
    const a = nav.addListener("focus", () => setFocused(true));
    const b = nav.addListener("blur", () => setFocused(false));
    return () => { a(); b(); };
  }, [nav]);
  return focused;
}

export const Companion = forwardRef<CompanionHandle, CompanionProps>(function Companion(props, ref) {
  const { type, stage, size = 140, mood = "idle", render3d = false, interactive = false, autoSignature = 0, outfit = null, skin = null } = props;
  const emblem = emblemById(outfit);
  const reduceMotion = useReduceMotion();
  const [failed3d, setFailed3d] = useState(false);
  const [ready3d, setReady3d] = useState(false);
  const use3d = render3d && !failed3d && !reduceMotion && size >= MIN_3D_SIZE && companion3DSupported();
  const focused = useScreenFocused();
  const glOn = useGlSlot(use3d && focused);
  // the GL view goes away while the slot is lent out — show the still again
  useEffect(() => {
    if (!glOn) setReady3d(false);
  }, [glOn]);
  const ref2d = useRef<CompanionHandle>(null);
  const ref3d = useRef<Companion3DHandle>(null);

  useImperativeHandle(ref, () => ({
    triggerReaction: (kind) => {
      // the 3D view queues reactions until its GL context is up
      if (use3d) ref3d.current?.react(kind);
      else ref2d.current?.triggerReaction(kind);
    },
  }), [use3d]);

  if (!use3d) {
    if (!emblem) return <Companion2D ref={ref2d} {...props} />;
    const es = Math.max(14, Math.round(size * 0.3));
    return (
      <View>
        <Companion2D ref={ref2d} {...props} />
        <View
          pointerEvents="none"
          style={{
            position: "absolute", top: -3, right: -3, width: es * 1.35, height: es * 1.35, borderRadius: es,
            alignItems: "center", justifyContent: "center",
            backgroundColor: "rgba(20,10,40,0.78)", borderWidth: 1, borderColor: "rgba(253,230,138,0.7)",
          }}
        >
          <Text style={{ fontSize: es * 0.8, lineHeight: es * 1.1 }} allowFontScaling={false}>{emblem.icon}</Text>
        </View>
      </View>
    );
  }
  const box = size * STAGE_SCALE[stage];
  const glBox = Math.round(box * COMPANION_3D_MARGIN);
  const still = COMPANION_3D_STILLS[type]?.[stage];
  return (
    <View style={{ width: box, height: box }}>
      {/* until the first 3D frame is drawn: a still of the same model in the
          same framing (so nothing jumps), else the painted art */}
      {(!ready3d || !glOn) && (still ? (
        <View pointerEvents="none" style={{ position: "absolute", width: glBox, height: glBox, left: (box - glBox) / 2, top: (box - glBox) / 2 }}>
          <Image source={still} style={{ width: glBox, height: glBox }} resizeMode="contain" fadeDuration={0} />
        </View>
      ) : (
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          <Companion2D type={type} stage={stage} size={size} mood={mood} fx="off" />
        </View>
      ))}
      {glOn && (
        <Companion3D
          ref={ref3d}
          type={type}
          stage={stage}
          size={box}
          mood={mood}
          interactive={interactive}
          autoSignature={autoSignature}
          outfit={outfit}
          skin={skin}
          onReady={() => setReady3d(true)}
          onError={() => setFailed3d(true)}
        />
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
