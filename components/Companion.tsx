// components/Companion.tsx
// Real character art (PNG, transparent background) per companion type; all
// motion lives on wrapping Animated.Views that only ever touch
// opacity/transform (native driver) — see git history for why: animating
// shadow/border/color props with the native driver has crashed this app
// before, so that class of prop is off-limits here entirely.

import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { View, Animated, Easing, StyleSheet, Image, type ImageSourcePropType } from "react-native";
import Svg, { Defs, LinearGradient, Stop, Polygon, Path } from "react-native-svg";
import { COMPANIONS, type CompanionType, type CompanionStage } from "../lib/companions";
import { Colors } from "../constants/design";

interface CompanionProps {
  type: CompanionType;
  stage: CompanionStage;
  size?: number;
}

export interface CompanionHandle {
  triggerReaction: (type: "win" | "lose" | "evolve") => void;
}

const BURST_ANGLES = [0, 45, 90, 135, 180, 225, 270, 315];

const STAGE_SCALE: Record<CompanionStage, number> = { 1: 1, 2: 1.08, 3: 1.16, 4: 1.28, 5: 1.42 };

// Where each creature's head sits, as a fraction of the image height —
// used to seat the stage-4 flame crown just above it.
const HEAD_TOP: Record<CompanionType, number> = {
  anka: 0.08,
  dschinn: 0.14,
  saqr: 0.07,
  layla: 0.02,
};

// One image per evolution stage (index 0 = stage 1 ... index 4 = stage 5),
// each a bigger/more powerful rendition of the same character.
export type StageImages = [ImageSourcePropType, ImageSourcePropType, ImageSourcePropType, ImageSourcePropType, ImageSourcePropType];

export const COMPANION_IMAGES: Record<CompanionType, StageImages> = {
  anka: [
    require("../assets/companions/anka_1.png"),
    require("../assets/companions/anka_2.png"),
    require("../assets/companions/anka_3.png"),
    require("../assets/companions/anka_4.png"),
    require("../assets/companions/anka_5.png"),
  ],
  dschinn: [
    require("../assets/companions/dschinn_1.png"),
    require("../assets/companions/dschinn_2.png"),
    require("../assets/companions/dschinn_3.png"),
    require("../assets/companions/dschinn_4.png"),
    require("../assets/companions/dschinn_5.png"),
  ],
  saqr: [
    require("../assets/companions/saqr_1.png"),
    require("../assets/companions/saqr_2.png"),
    require("../assets/companions/saqr_3.png"),
    require("../assets/companions/saqr_4.png"),
    require("../assets/companions/saqr_5.png"),
  ],
  layla: [
    require("../assets/companions/layla_1.png"),
    require("../assets/companions/layla_2.png"),
    require("../assets/companions/layla_3.png"),
    require("../assets/companions/layla_4.png"),
    require("../assets/companions/layla_5.png"),
  ],
};

// ---- Themed particle layer ---------------------------------------------
// A shared pool of POOL_SIZE Animated.Values per instance; each companion
// type gives its slice of the pool different meaning (rising embers/dust,
// twinkling sparkles, sweeping wind streaks) via its own loop timing and
// interpolation. Every particle loops continuously and forever (no idle
// pauses beyond saqr's own periodic sweep gap) so the effect always reads
// as "alive" rather than as occasional bursts.
//
// On win, indices beyond the ambient `particleCount` (still inside the
// pool) are ALSO rendered but never given a running loop — their `anim`
// sits inertly at 0, so every interpolation that reads it lands on its
// zero-endpoint and they're invisible at rest. winBoost alone drives them,
// so they burst into view alongside the ambient particles for the ~1.2s
// win window and disappear again after — a "doubled" burst with no
// per-frame cost the rest of the time.

const POOL_SIZE = 12;

const PARTICLE_COUNT_BY_STAGE: Record<CompanionType, Record<CompanionStage, number>> = {
  anka:    { 1: 5, 2: 7, 3: 9, 4: 12, 5: 12 },
  dschinn: { 1: 5, 2: 7, 3: 9, 4: 12, 5: 12 },
  saqr:    { 1: 2, 2: 3, 3: 4, 4: 5,  5: 5  },
  layla:   { 1: 5, 2: 7, 3: 9, 4: 12, 5: 12 },
};

// Sizing multiplier for the (event-only) win/evolve aura flash footprint —
// Layla's is slightly larger to match her wing shape.
const GLOW_SIZE_MULT: Record<CompanionType, number> = { anka: 1, dschinn: 1, saqr: 1, layla: 1.15 };

const WIN_SCALE_PEAK: Record<CompanionType, number> = { anka: 1.3, dschinn: 1.35, saqr: 1.15, layla: 1.25 };

// Fixed-per-index positions, one array per type sized to POOL_SIZE so any
// index — ambient or win-burst-only — has a defined spot.
const EMBER_X = [0.20, 0.72, 0.35, 0.60, 0.28, 0.50, 0.44, 0.66, 0.18, 0.78, 0.38, 0.56];
const SPARKLE_POS: { x: number; y: number }[] = [
  { x: 0.12, y: 0.22 }, { x: 0.86, y: 0.20 }, { x: 0.18, y: 0.55 }, { x: 0.82, y: 0.58 },
  { x: 0.50, y: 0.06 }, { x: 0.30, y: 0.75 }, { x: 0.70, y: 0.75 }, { x: 0.10, y: 0.42 },
  { x: 0.90, y: 0.40 }, { x: 0.40, y: 0.15 }, { x: 0.60, y: 0.15 }, { x: 0.50, y: 0.85 },
];
const STREAK_Y = [0.30, 0.42, 0.54, 0.66, 0.78, 0.36, 0.48, 0.60, 0.72, 0.33, 0.45, 0.57];
const DUST_X = [0.18, 0.75, 0.30, 0.62, 0.22, 0.50, 0.40, 0.68, 0.15, 0.80, 0.34, 0.58];

function buildParticleLoop(type: CompanionType, index: number, anim: Animated.Value): Animated.CompositeAnimation {
  if (type === "dschinn") {
    // Twinkle in place: brightness oscillates, offset per particle so they
    // don't all blink in unison.
    const duration = 550 + index * 70;
    return Animated.sequence([
      Animated.delay(index * 110),
      Animated.loop(
        Animated.sequence([
          Animated.timing(anim, { toValue: 1, duration, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
          Animated.timing(anim, { toValue: 0, duration, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        ])
      ),
    ]);
  }
  if (type === "saqr") {
    // Periodic sweep with a pause between passes.
    const duration = 800 + index * 100;
    return Animated.sequence([
      Animated.delay(index * 300),
      Animated.loop(
        Animated.sequence([
          Animated.timing(anim, { toValue: 1, duration, easing: Easing.out(Easing.quad), useNativeDriver: true }),
          Animated.delay(1300 + index * 140),
        ])
      ),
    ]);
  }
  // anka + layla: rise from below and fade. Animated.loop resets the value
  // to 0 before each iteration, so a single one-way timing is enough — the
  // one-time initial delay staggers particles against each other.
  const duration = (type === "anka" ? 1100 : 1600) + index * 90;
  return Animated.sequence([
    Animated.delay(index * (type === "anka" ? 140 : 160)),
    Animated.loop(
      Animated.timing(anim, { toValue: 1, duration, easing: Easing.out(Easing.quad), useNativeDriver: true })
    ),
  ]);
}

function ParticleDot({
  type, index, effectiveSize, colors, anim, winBoost,
}: {
  type: CompanionType;
  index: number;
  effectiveSize: number;
  colors: [string, string];
  anim: Animated.Value;
  winBoost: Animated.Value;
}) {
  if (type === "anka") {
    const size = effectiveSize * 0.065;
    const riseDist = effectiveSize * 0.7;
    const baseY = anim.interpolate({ inputRange: [0, 1], outputRange: [0, -riseDist] });
    const kickY = winBoost.interpolate({ inputRange: [0, 1], outputRange: [0, -riseDist * 0.75] });
    const baseOpacity = anim.interpolate({ inputRange: [0, 0.15, 0.75, 1], outputRange: [0, 0.92, 0.65, 0] });
    const flareOpacity = winBoost.interpolate({ inputRange: [0, 1], outputRange: [0, 0.7] });
    return (
      <Animated.View
        pointerEvents="none"
        style={{
          position: "absolute",
          width: size,
          height: size,
          borderRadius: size / 2,
          left: EMBER_X[index] * effectiveSize - size / 2,
          top: effectiveSize * 0.88 - size / 2,
          backgroundColor: index % 2 === 0 ? colors[1] : colors[0],
          opacity: Animated.add(baseOpacity, flareOpacity),
          transform: [{ translateY: Animated.add(baseY, kickY) }],
        }}
      />
    );
  }

  if (type === "dschinn") {
    const size = effectiveSize * 0.055;
    const pos = SPARKLE_POS[index];
    const baseOpacity = anim.interpolate({ inputRange: [0, 1], outputRange: [0.25, 0.95] });
    const flashOpacity = winBoost.interpolate({ inputRange: [0, 1], outputRange: [0, 0.85] });
    const flashScale = winBoost.interpolate({ inputRange: [0, 1], outputRange: [1, 2.1] });
    return (
      <Animated.View
        pointerEvents="none"
        style={{
          position: "absolute",
          width: size,
          height: size,
          borderRadius: size / 2,
          left: pos.x * effectiveSize - size / 2,
          top: pos.y * effectiveSize - size / 2,
          backgroundColor: index % 2 === 0 ? colors[1] : colors[0],
          opacity: Animated.add(baseOpacity, flashOpacity),
          transform: [{ scale: flashScale }],
        }}
      />
    );
  }

  if (type === "saqr") {
    const width = effectiveSize * 0.75;
    const height = Math.max(2, effectiveSize * 0.018);
    const sweep = effectiveSize * 0.85;
    const baseX = anim.interpolate({ inputRange: [0, 1], outputRange: [-sweep, sweep] });
    const gustX = winBoost.interpolate({ inputRange: [0, 1], outputRange: [0, effectiveSize * 1.4] });
    const opacity = anim.interpolate({ inputRange: [0, 0.15, 0.5, 0.85, 1], outputRange: [0, 0.85, 0.85, 0.85, 0] });
    const gustOpacity = winBoost.interpolate({ inputRange: [0, 1], outputRange: [0, 0.6] });
    return (
      <Animated.View
        pointerEvents="none"
        style={{
          position: "absolute",
          width,
          height,
          left: effectiveSize / 2 - width / 2,
          top: STREAK_Y[index] * effectiveSize,
          backgroundColor: index % 2 === 0 ? Colors.text : Colors.teal,
          opacity: Animated.add(opacity, gustOpacity),
          transform: [{ translateX: Animated.add(baseX, gustX) }],
        }}
      />
    );
  }

  // layla: drifting lavender dust
  const size = effectiveSize * 0.05;
  const riseDist = effectiveSize * 0.55;
  const baseY = anim.interpolate({ inputRange: [0, 1], outputRange: [0, -riseDist] });
  const kickY = winBoost.interpolate({ inputRange: [0, 1], outputRange: [0, -riseDist * 0.85] });
  const baseOpacity = anim.interpolate({ inputRange: [0, 0.2, 0.8, 1], outputRange: [0, 0.88, 0.55, 0] });
  const flareOpacity = winBoost.interpolate({ inputRange: [0, 1], outputRange: [0, 0.65] });
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: "absolute",
        width: size,
        height: size,
        borderRadius: size / 2,
        left: DUST_X[index] * effectiveSize - size / 2,
        top: effectiveSize * 0.80 - size / 2,
        backgroundColor: index % 2 === 0 ? colors[1] : colors[0],
        opacity: Animated.add(baseOpacity, flareOpacity),
        transform: [{ translateY: Animated.add(baseY, kickY) }],
      }}
    />
  );
}

export const Companion = forwardRef<CompanionHandle, CompanionProps>(function Companion(
  { type, stage, size = 140 },
  ref
) {
  const def = COMPANIONS[type];
  const effectiveSize = size * STAGE_SCALE[stage];
  const particleCount = PARTICLE_COUNT_BY_STAGE[type][stage];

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

  const orbitAnim = useRef(new Animated.Value(0)).current;
  const crownAnim = useRef(new Animated.Value(0)).current;
  // Fixed pool of POOL_SIZE — every type/stage combo only starts/loops the
  // first `particleCount` of these, so the pool is reused rather than
  // resized. The rest sit inert and are only ever rendered (never looped)
  // as win-burst-only particles — see the JSX below.
  const particleAnim = useRef(Array.from({ length: POOL_SIZE }, () => new Animated.Value(0))).current;

  // Reaction values — all rest at their neutral value (0 / 1) until
  // triggerReaction() fires, so they cost nothing while idle.
  const reactionY     = useRef(new Animated.Value(0)).current;
  const reactionX     = useRef(new Animated.Value(0)).current;
  const reactionScale = useRef(new Animated.Value(1)).current;
  const reactionTilt  = useRef(new Animated.Value(0)).current;
  const winAuraAnim    = useRef(new Animated.Value(0)).current;
  const winBoostAnim   = useRef(new Animated.Value(0)).current;
  const evolveAuraAnim = useRef(new Animated.Value(0)).current;
  const burstAnim       = useRef(new Animated.Value(0)).current;

  useImperativeHandle(ref, () => ({
    triggerReaction: (kind) => {
      if (kind === "win") {
        reactionY.setValue(0);
        Animated.sequence([
          Animated.spring(reactionY, { toValue: -30, useNativeDriver: true, speed: 20, bounciness: 10 }),
          Animated.spring(reactionY, { toValue: 0,   useNativeDriver: true, speed: 14, bounciness: 8 }),
        ]).start();
        winAuraAnim.setValue(0);
        Animated.sequence([
          Animated.timing(winAuraAnim, { toValue: 0.75, duration: 200, useNativeDriver: true }),
          Animated.timing(winAuraAnim, { toValue: 0,    duration: 600, useNativeDriver: true }),
        ]).start();

        // Drives each companion's themed particle layer into a brighter,
        // farther-flung "burst" for ~1.2s without restarting its idle loop —
        // see the Animated.add combinations in ParticleDot, and the
        // win-burst-only extra particles rendered below.
        winBoostAnim.setValue(0);
        Animated.sequence([
          Animated.timing(winBoostAnim, { toValue: 1, duration: 250, easing: Easing.out(Easing.quad), useNativeDriver: true }),
          Animated.timing(winBoostAnim, { toValue: 0, duration: 950, easing: Easing.out(Easing.quad), useNativeDriver: true }),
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
          // Wind-gust tilt instead of a scale bump — the falcon leans into it.
          reactionTilt.setValue(0);
          Animated.sequence([
            Animated.timing(reactionTilt, { toValue: 1,  duration: 120, easing: Easing.out(Easing.quad),   useNativeDriver: true }),
            Animated.timing(reactionTilt, { toValue: -1, duration: 160, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
            Animated.timing(reactionTilt, { toValue: 0,  duration: 160, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
          ]).start();
        }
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
        burstAnim.setValue(0);
        Animated.sequence([
          Animated.spring(reactionScale, { toValue: 1.4, useNativeDriver: true, speed: 8,  bounciness: 12 }),
          Animated.spring(reactionScale, { toValue: 1,   useNativeDriver: true, speed: 10, bounciness: 6 }),
        ]).start();
        Animated.timing(evolveAuraAnim, { toValue: 1, duration: 1500, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
        Animated.timing(burstAnim, { toValue: 1, duration: 1200, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();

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
  }), [type, reactionY, reactionX, reactionScale, reactionTilt, winAuraAnim, winBoostAnim, evolveAuraAnim, burstAnim, evolveCrossfade]);

  useEffect(() => {
    const particleLoops: Animated.CompositeAnimation[] = [];
    for (let i = 0; i < particleCount; i++) {
      const loop = buildParticleLoop(type, i, particleAnim[i]);
      loop.start();
      particleLoops.push(loop);
    }

    let orbitLoop: Animated.CompositeAnimation | null = null;
    let crownLoop: Animated.CompositeAnimation | null = null;
    if (stage >= 3) {
      orbitLoop = Animated.loop(
        Animated.timing(orbitAnim, { toValue: 1, duration: 4200, easing: Easing.linear, useNativeDriver: true })
      );
      orbitLoop.start();
    }
    if (stage >= 4) {
      crownLoop = Animated.loop(
        Animated.sequence([
          Animated.timing(crownAnim, { toValue: 1, duration: 550, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
          Animated.timing(crownAnim, { toValue: 0, duration: 550, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        ])
      );
      crownLoop.start();
    }

    return () => {
      particleLoops.forEach((loop) => loop.stop());
      orbitLoop?.stop();
      crownLoop?.stop();
    };
  }, [type, stage, particleCount, particleAnim, orbitAnim, crownAnim]);

  const tiltRotate = reactionTilt.interpolate({ inputRange: [-1, 0, 1], outputRange: ["-14deg", "0deg", "14deg"] });
  const crownOpacity = crownAnim.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] });
  const crownScale = crownAnim.interpolate({ inputRange: [0, 1], outputRange: [0.88, 1.15] });
  const orbitRotate = orbitAnim.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] });
  const evolveAuraScale   = evolveAuraAnim.interpolate({ inputRange: [0, 1], outputRange: [1, 1.9] });
  const evolveAuraOpacity = evolveAuraAnim.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0, 0.5, 0] });

  const auraSize = effectiveSize * 1.6 * GLOW_SIZE_MULT[type];
  const orbitDots = [0, 120, 240];
  const orbitRadius = effectiveSize * 0.56;
  const burstDotSize = effectiveSize * 0.05;
  const burstRadius = effectiveSize * 0.7;
  // How many win-burst-only extra particles to render, drawn from the
  // pool's unused slots — capped so ambient + burst never exceeds POOL_SIZE.
  const burstExtraCount = Math.min(particleCount, POOL_SIZE - particleCount);

  return (
    <View style={{ width: effectiveSize, height: effectiveSize, alignItems: "center", justifyContent: "center" }}>
      {/* Win reaction: gold flash over the aura footprint */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.aura,
          {
            width: auraSize,
            height: auraSize,
            borderRadius: auraSize / 2,
            top: (effectiveSize - auraSize) / 2,
            left: (effectiveSize - auraSize) / 2,
            backgroundColor: Colors.gold,
            opacity: winAuraAnim,
          },
        ]}
      />

      {/* Evolve reaction: aura expands outward while fading */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.aura,
          {
            width: auraSize,
            height: auraSize,
            borderRadius: auraSize / 2,
            top: (effectiveSize - auraSize) / 2,
            left: (effectiveSize - auraSize) / 2,
            backgroundColor: def.colors[1],
            opacity: evolveAuraOpacity,
            transform: [{ scale: evolveAuraScale }],
          },
        ]}
      />

      {/* Evolve reaction: particle burst flying outward in all directions */}
      {BURST_ANGLES.map((angle) => {
        const rad = (angle * Math.PI) / 180;
        const dx = burstAnim.interpolate({ inputRange: [0, 1], outputRange: [0, Math.cos(rad) * burstRadius] });
        const dy = burstAnim.interpolate({ inputRange: [0, 1], outputRange: [0, Math.sin(rad) * burstRadius] });
        const dotOpacity = burstAnim.interpolate({ inputRange: [0, 0.05, 0.7, 1], outputRange: [0, 1, 1, 0] });
        return (
          <Animated.View
            key={angle}
            pointerEvents="none"
            style={{
              position: "absolute",
              width: burstDotSize,
              height: burstDotSize,
              borderRadius: burstDotSize / 2,
              backgroundColor: def.colors[1],
              left: effectiveSize / 2 - burstDotSize / 2,
              top: effectiveSize / 2 - burstDotSize / 2,
              opacity: dotOpacity,
              transform: [{ translateX: dx }, { translateY: dy }],
            }}
          />
        );
      })}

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
        {/* Themed particle layer — behind the character art, always active */}
        {Array.from({ length: particleCount }, (_, i) => (
          <ParticleDot
            key={i}
            type={type}
            index={i}
            effectiveSize={effectiveSize}
            colors={def.colors}
            anim={particleAnim[i]}
            winBoost={winBoostAnim}
          />
        ))}

        {/* Win-burst-only extras: unused pool slots, invisible until
            winBoost fires (their `anim` never runs), doubling the visible
            particle count for the win window. */}
        {Array.from({ length: burstExtraCount }, (_, k) => {
          const idx = particleCount + k;
          return (
            <ParticleDot
              key={`burst-${idx}`}
              type={type}
              index={idx}
              effectiveSize={effectiveSize}
              colors={def.colors}
              anim={particleAnim[idx]}
              winBoost={winBoostAnim}
            />
          );
        })}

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

        {stage >= 3 && (
          <Animated.View
            pointerEvents="none"
            style={{
              position: "absolute",
              width: effectiveSize,
              height: effectiveSize,
              transform: [{ rotate: orbitRotate }],
            }}
          >
            {orbitDots.map((angle) => (
              <View
                key={angle}
                style={{
                  position: "absolute",
                  width: effectiveSize * 0.05,
                  height: effectiveSize * 0.05,
                  borderRadius: effectiveSize * 0.025,
                  backgroundColor: def.colors[1],
                  left: effectiveSize / 2 - (effectiveSize * 0.05) / 2,
                  top: effectiveSize / 2 - (effectiveSize * 0.05) / 2,
                  transform: [{ rotate: `${angle}deg` }, { translateY: -orbitRadius }],
                }}
              />
            ))}
          </Animated.View>
        )}

        {stage >= 4 && (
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
    </View>
  );
});

export function CompanionEgg({ size = 140 }: { size?: number }) {
  const auraAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(auraAnim, { toValue: 1, duration: 1600, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(auraAnim, { toValue: 0, duration: 1600, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [auraAnim]);

  const auraOpacity = auraAnim.interpolate({ inputRange: [0, 1], outputRange: [0.1, 0.28] });
  const auraSize = size * 1.2;

  return (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      <Animated.View
        pointerEvents="none"
        style={[
          styles.aura,
          {
            width: auraSize,
            height: auraSize,
            borderRadius: auraSize / 2,
            top: (size - auraSize) / 2,
            left: (size - auraSize) / 2,
            backgroundColor: Colors.accent,
            opacity: auraOpacity,
          },
        ]}
      />
      <Svg width={size * 0.6} height={size * 0.6} viewBox="0 0 100 100">
        <Defs>
          <LinearGradient id="egg-grad" x1="0%" y1="0%" x2="0%" y2="100%">
            <Stop offset="0%" stopColor={Colors.purpleLight} />
            <Stop offset="100%" stopColor={Colors.accent} />
          </LinearGradient>
        </Defs>
        <Path d="M50,10 C75,10 85,55 85,70 C85,90 68,96 50,96 C32,96 15,90 15,70 C15,55 25,10 50,10 Z" fill="url(#egg-grad)" opacity={0.9} />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  aura: { position: "absolute" },
});
