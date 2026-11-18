// components/CompanionLookView.tsx
// Wraps a <Companion> with the Plus aura (lib/plus.ts AURAS): a coloured
// glow behind it. Purely additive — without an aura it renders only its
// children, so non-Plus players look exactly as before. The outfit itself
// is the companion's own `outfit` prop (worn on the 3D model, an emblem on
// the 2D art).
import React from "react";
import { View, StyleSheet } from "react-native";
import { GlowDisc } from "./CompanionFX";
import { auraById, type CompanionLook } from "../lib/plus";

interface Props {
  look: Pick<CompanionLook, "aura"> | null | undefined;
  size: number; // same size as the companion inside
  children: React.ReactNode;
}

export function CompanionLookView({ look, size, children }: Props) {
  const aura = auraById(look?.aura);
  if (!aura) return <>{children}</>;
  const auraSize = size * 1.9;
  return (
    <View style={styles.wrap}>
      <View pointerEvents="none" style={[styles.aura, { width: auraSize, height: auraSize, marginLeft: -auraSize / 2, marginTop: -auraSize / 2 }]}>
        <GlowDisc size={auraSize} color={aura.color} strength={0.9} />
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: "center", justifyContent: "center" },
  aura: { position: "absolute", top: "50%", left: "50%" },
});
