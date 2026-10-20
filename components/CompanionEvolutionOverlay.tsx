// components/CompanionEvolutionOverlay.tsx
// The "große Adrenaline-Evolution-Celebration" from this task's spec —
// a real companion SWAP (previous_style -> new_style both set and
// different), driven by a companion_evolutions row (supabase/sql/
// engagement_notifications_v2.sql).
//
// Fall A (same companion, higher stage) is deliberately NOT handled
// here — app/(tabs)/profile.tsx already has a mounted, animated
// Companion instance (companionCardRef, on the profile's own companion
// card) with an existing effect that fires triggerReaction("evolve") the
// moment companionStage increases: scale pulse + expanding aura +
// particle burst + Companion.tsx's own internal old-stage-art ->
// new-stage-art crossfade. That's the "kleine Evolution-Celebration"
// this spec asks for — reusing it (profile.tsx now also drives it from
// companionEvolution.getPending(), not just its own local
// stage-change-while-mounted observation) means zero new animation code
// for Fall A and no second Companion instance competing with the one
// already on screen.
//
// This component is the one genuinely new piece of animation: Companion
// .tsx's crossfade is stage-only WITHIN one companion type — it can't
// animate between two different creatures. Built from the SAME static
// per-companion-per-stage art already in Companion.tsx
// (COMPANION_IMAGES) — no new image assets, no pre-rendered combo images
// (spec: "alte + neue Companion-Art dynamisch verwenden", "keine
// statischen Bilder für jede mögliche Kombination erzeugen").
//
// Opacity/transform only, native driver throughout — see
// feedback_animation_rules (no external animation libs; native+JS driver
// must never share a style object). Auto-dismisses (tap also dismisses
// early) — never a blocking modal, per spec ("kein langer blockierender
// Modal-Flow").
import React, { useEffect, useRef, useState } from "react";
import { View, Text, StyleSheet, Animated, TouchableOpacity } from "react-native";
import * as Haptics from "expo-haptics";
import { Colors, Spacing, Typography, type CompanionStyleKey } from "../constants/design";
import { companionForStyleSafe, type CompanionStage } from "../lib/companions";
import { COMPANION_IMAGES } from "./Companion";
import { SignatureBurst } from "./CompanionFX";
import { safeNotification } from "../lib/haptics";
import { translations, type Lang } from "../lib/i18n";

interface CompanionEvolutionOverlayProps {
  visible: boolean;
  previousStyle: CompanionStyleKey;
  newStyle: CompanionStyleKey;
  previousStage: number;
  newStage: number;
  lang: Lang;
  onDone: () => void;
}

const AUTO_DISMISS_MS = 3400;
const HOLD_BEFORE_FLASH_MS = 500;

export function CompanionEvolutionOverlay({
  visible, previousStyle, newStyle, previousStage, newStage, lang, onDone,
}: CompanionEvolutionOverlayProps) {
  const t = translations[lang];
  const isRtl = lang === "AR";
  const langKey = lang.toLowerCase() as "de" | "ar" | "en";

  const fadeAnim     = useRef(new Animated.Value(0)).current;
  const oldOpacity   = useRef(new Animated.Value(1)).current;
  const newOpacity   = useRef(new Animated.Value(0)).current;
  const newScale     = useRef(new Animated.Value(0.7)).current;
  const flashOpacity = useRef(new Animated.Value(0)).current;

  const dismissTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // "Lebendige Begleiter" — the new companion arrives in its own element
  // (fire / lightning / butterflies / ice), fired at the flash.
  const [burstKey, setBurstKey] = useState(0);

  const handleDismiss = () => {
    if (dismissTimerRef.current) clearTimeout(dismissTimerRef.current);
    Animated.timing(fadeAnim, { toValue: 0, duration: 200, useNativeDriver: true }).start(() => onDone());
  };

  useEffect(() => {
    if (!visible) return;
    // A style this build can't map (a newer companion than it knows) is
    // acknowledged right away instead of rendering nothing and leaving the
    // event pending — Profile re-fetches it on every focus otherwise.
    if (!companionForStyleSafe(previousStyle) || !companionForStyleSafe(newStyle)) {
      onDone();
      return;
    }

    fadeAnim.setValue(0);
    oldOpacity.setValue(1);
    newOpacity.setValue(0);
    newScale.setValue(0.7);
    flashOpacity.setValue(0);

    Animated.timing(fadeAnim, { toValue: 1, duration: 250, useNativeDriver: true }).start();
    Animated.sequence([
      Animated.delay(HOLD_BEFORE_FLASH_MS),
      Animated.timing(flashOpacity, { toValue: 1, duration: 180, useNativeDriver: true }),
      Animated.parallel([
        Animated.timing(oldOpacity, { toValue: 0, duration: 220, useNativeDriver: true }),
        Animated.timing(flashOpacity, { toValue: 0, duration: 420, useNativeDriver: true }),
        Animated.timing(newOpacity, { toValue: 1, duration: 400, useNativeDriver: true }),
        Animated.spring(newScale, { toValue: 1, useNativeDriver: true, speed: 10, bounciness: 10 }),
      ]),
    ]).start();

    const burstTimer = setTimeout(() => {
      setBurstKey((k) => k + 1);
      safeNotification(Haptics.NotificationFeedbackType.Success);
    }, HOLD_BEFORE_FLASH_MS + 120);

    dismissTimerRef.current = setTimeout(handleDismiss, AUTO_DISMISS_MS);
    return () => {
      clearTimeout(burstTimer);
      if (dismissTimerRef.current) clearTimeout(dismissTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, previousStyle, newStyle, previousStage, newStage]);

  const oldDef = companionForStyleSafe(previousStyle);
  const newDef = companionForStyleSafe(newStyle);
  // A style this build can't map (a newer companion than this client knows)
  // must not crash Profile — the overlay simply doesn't show.
  if (!visible || !oldDef || !newDef) return null;
  const oldStageClamped = Math.min(Math.max(previousStage, 1), 5) as CompanionStage;
  const newStageClamped = Math.min(Math.max(newStage, 1), 5) as CompanionStage;
  const newName = newDef.stageNames[langKey][newStageClamped - 1];

  return (
    <Animated.View style={[styles.overlay, { opacity: fadeAnim }]} pointerEvents="box-none">
      <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={handleDismiss} />
      <View style={styles.card} pointerEvents="none">
        <View style={styles.transformStage}>
          <View style={styles.burstWrap} pointerEvents="none">
            <SignatureBurst type={newDef.id} size={BURST_SIZE} playKey={burstKey} big />
          </View>
          <Animated.Image
            source={COMPANION_IMAGES[oldDef.id][oldStageClamped - 1]}
            style={[styles.transformImg, { opacity: oldOpacity }]}
            resizeMode="contain"
          />
          <Animated.Image
            source={COMPANION_IMAGES[newDef.id][newStageClamped - 1]}
            style={[styles.transformImg, { opacity: newOpacity, transform: [{ scale: newScale }] }]}
            resizeMode="contain"
          />
          <Animated.View style={[styles.flash, { opacity: flashOpacity }]} />
        </View>
        <Text style={[styles.headline, isRtl && styles.rtl]}>{t.companion.evolvedNewCompanion(newName)}</Text>
      </View>
    </Animated.View>
  );
}

const BURST_SIZE = 340;

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.55)",
    zIndex: 1000,
  },
  card: {
    alignItems: "center",
    gap: Spacing.md,
    paddingHorizontal: Spacing.xl,
    paddingVertical: Spacing.xl,
  },
  transformStage: { width: 140, height: 140, alignItems: "center", justifyContent: "center" },
  transformImg: { position: "absolute", width: 140, height: 140 },
  burstWrap: { position: "absolute", width: BURST_SIZE, height: BURST_SIZE, left: (140 - BURST_SIZE) / 2, top: (140 - BURST_SIZE) / 2 },
  flash: {
    position: "absolute", width: 180, height: 180, borderRadius: 90,
    backgroundColor: Colors.gold,
  },
  headline: {
    ...Typography.body, fontWeight: "800", color: "#fff", textAlign: "center", fontSize: 16,
  },
  rtl: { writingDirection: "rtl" },
});
