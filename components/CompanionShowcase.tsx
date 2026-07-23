// components/CompanionShowcase.tsx
// "Collection" view opened from Profile's "Meine Begleiter" button — all 4
// companions in a 2x2 grid, always shown regardless of which one the player
// has actually unlocked yet, so unlocking the others reads as a goal rather
// than a hidden surprise. Every companion renders at the player's current
// (shared, level-derived) stage — there's no per-companion leveling, just
// one stage applied to whichever art is on screen — see lib/companions.ts.

import React, { useEffect, useRef } from "react";
import { Modal, View, Text, TouchableOpacity, StyleSheet, Animated, Easing, Image } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Colors, Spacing, Typography, BorderRadius, type StyleKey } from "../constants/design";
import { translations, type Lang } from "../lib/i18n";
import { flexRow } from "../lib/rtl";
import { COMPANIONS, type CompanionType, type CompanionStage } from "../lib/companions";
import { COMPANION_IMAGES } from "./Companion";

interface CompanionShowcaseProps {
  visible: boolean;
  onClose: () => void;
  lang: Lang;
  stage: CompanionStage;
  dominantType: CompanionType | null;
  counts: Partial<Record<StyleKey, number>>;
}

// Fixed 2x2 order — matches how COMPANIONS itself is declared.
const ORDER: CompanionType[] = ["anka", "dschinn", "saqr", "layla"];

const STYLE_EMOJI: Record<StyleKey, string> = {
  funny: "😂",
  honest: "💙",
  brave: "🔥",
  empathy: "🤝",
};

export function CompanionShowcase({ visible, onClose, lang, stage, dominantType, counts }: CompanionShowcaseProps) {
  const t = translations[lang];
  const isRtl = lang === "AR";
  const langKey = lang.toLowerCase() as "de" | "ar" | "en";

  // Simple opacity+scale entrance, native driver only — re-armed every time
  // the modal opens (not once on mount) since RN keeps this component alive
  // between opens/closes.
  const fadeAnim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!visible) return;
    fadeAnim.setValue(0);
    Animated.timing(fadeAnim, {
      toValue: 1,
      duration: 220,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    }).start();
  }, [visible, fadeAnim]);

  const sheetOpacity = fadeAnim;
  const sheetScale = fadeAnim.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1] });

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.overlay}>
        <Animated.View style={[styles.sheet, { opacity: sheetOpacity, transform: [{ scale: sheetScale }] }]}>
          {/* ── Hero band: EFRED universe artwork sets the scene, gradient
              fades it into the sheet's own dark bg so the grid below reads
              clean ── */}
          <View style={styles.heroWrap}>
            <Image
              source={require("../assets/companions/efred_universe.png")}
              style={StyleSheet.absoluteFillObject}
              resizeMode="cover"
            />
            <View style={styles.heroScrim} />
            <LinearGradient colors={["transparent", Colors.bg]} style={StyleSheet.absoluteFillObject} />
            <View style={[styles.header, flexRow(isRtl)]}>
              <Text style={[styles.title, isRtl && styles.rtl]}>{t.companion.showcaseTitle}</Text>
              <TouchableOpacity onPress={onClose} style={styles.closeBtn} activeOpacity={0.7} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                <Text style={styles.closeTxt}>✕</Text>
              </TouchableOpacity>
            </View>
          </View>

          <View style={styles.body}>
            <View style={styles.grid}>
              {ORDER.map((type) => {
                const def = COMPANIONS[type];
                const count = counts[def.style] ?? 0;
                const unlocked = count > 0;
                const isCurrent = unlocked && type === dominantType;
                const stageName = def.stageNames[langKey][stage - 1];
                return (
                  <View
                    key={type}
                    style={[
                      styles.card,
                      isCurrent && { borderColor: def.colors[1], shadowColor: def.colors[1], shadowOpacity: 0.5 },
                    ]}
                  >
                    <View style={styles.imageWrap}>
                      <Image
                        source={COMPANION_IMAGES[type][stage - 1]}
                        style={[styles.image, !unlocked && styles.imageLocked]}
                        resizeMode="contain"
                      />
                      {!unlocked && (
                        <View style={styles.lockOverlay}>
                          <Text style={styles.lockIcon}>🔒</Text>
                        </View>
                      )}
                    </View>

                    <Text style={[styles.name, { color: def.colors[1] }, isRtl && styles.rtl]} numberOfLines={1}>
                      {def.names[langKey]}
                    </Text>
                    <Text style={[styles.stageName, isRtl && styles.rtl]} numberOfLines={1}>
                      {unlocked ? stageName : t.companion.locked}
                    </Text>

                    <View style={[styles.progressRow, flexRow(isRtl)]}>
                      <Text style={styles.progressEmoji}>{STYLE_EMOJI[def.style]}</Text>
                      <Text style={styles.progressTxt} numberOfLines={1}>
                        {t.common.styles[def.style]} · {t.companion.answersCount(count)}
                      </Text>
                    </View>
                  </View>
                );
              })}
            </View>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

const CARD_IMAGE_SIZE = 120;
// Roughly the top third of the sheet — the grid below (2 rows of
// CARD_IMAGE_SIZE cards plus padding) comes out well over double this.
const HERO_HEIGHT = 150;

const styles = StyleSheet.create({
  rtl: { textAlign: "right", writingDirection: "rtl" },

  overlay: {
    flex: 1,
    backgroundColor: "rgba(5,5,10,0.88)",
    alignItems: "center",
    justifyContent: "center",
    padding: Spacing.lg,
  },
  sheet: {
    width: "100%",
    maxWidth: 420,
    backgroundColor: Colors.bg,
    borderRadius: BorderRadius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    overflow: "hidden",
  },

  // Hero band — EFRED universe artwork behind the title, occupying roughly
  // the top third of the sheet before the gradient hands off to the sheet's
  // own solid dark background for the card grid.
  heroWrap: { height: HERO_HEIGHT, width: "100%" },
  heroScrim: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.35)" },
  header: {
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.lg,
  },
  title: { ...Typography.h2, color: Colors.text },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: BorderRadius.full,
    backgroundColor: "rgba(0,0,0,0.4)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.2)",
    alignItems: "center",
    justifyContent: "center",
  },
  closeTxt: { color: Colors.text, fontSize: 16, fontWeight: "700" },

  body: { padding: Spacing.lg, paddingTop: Spacing.md },

  grid: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.sm },
  card: {
    flexBasis: "47%",
    flexGrow: 1,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    borderWidth: 1.5,
    borderColor: Colors.border,
    padding: Spacing.sm,
    alignItems: "center",
    shadowOffset: { width: 0, height: 0 },
    shadowRadius: 12,
    elevation: 3,
  },
  imageWrap: {
    width: CARD_IMAGE_SIZE,
    height: CARD_IMAGE_SIZE,
    alignItems: "center",
    justifyContent: "center",
  },
  image: { width: CARD_IMAGE_SIZE, height: CARD_IMAGE_SIZE },
  imageLocked: { opacity: 0.25 },
  lockOverlay: {
    position: "absolute",
    top: 0, left: 0, right: 0, bottom: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  lockIcon: { fontSize: 28 },

  name: { ...Typography.h3, fontWeight: "800", marginTop: Spacing.xs },
  stageName: { ...Typography.caption, color: Colors.muted, marginTop: 1 },

  progressRow: { alignItems: "center", gap: 4, marginTop: Spacing.xs },
  progressEmoji: { fontSize: 12 },
  progressTxt: { ...Typography.label, color: Colors.sub },
});
