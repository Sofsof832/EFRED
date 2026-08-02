// components/BadgesShowcase.tsx
// "Abzeichen" modal opened from Profile's SAMMLUNG tile row — journey
// badges (components/JourneyCard.tsx / supabase/sql/category_journeys.sql)
// used to render as an inline horizontal scroll directly on the profile
// screen; moved here into its own modal so the profile screen stays short.
// badges/lang are passed in from profile.tsx, which already fetches them
// (get_badges) for other reasons — this component owns no data fetching.

import React, { useRef, useEffect } from "react";
import { Modal, View, Text, TouchableOpacity, ScrollView, StyleSheet, Animated, Easing } from "react-native";
import { Colors, Spacing, Typography, BorderRadius } from "../constants/design";
import { translations, type Lang } from "../lib/i18n";
import { flexRow } from "../lib/rtl";
import type { UserBadge } from "../lib/supabase";

interface BadgesShowcaseProps {
  visible: boolean;
  onClose: () => void;
  lang: Lang;
  badges: UserBadge[];
}

export function BadgesShowcase({ visible, onClose, lang, badges }: BadgesShowcaseProps) {
  const t = translations[lang];
  const isRtl = lang === "AR";

  // Same opacity+scale entrance as CompanionShowcase, re-armed on every open
  // since this component stays mounted (just hidden) between opens.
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
          <View style={[styles.header, flexRow(isRtl)]}>
            <Text style={[styles.title, isRtl && styles.rtl]}>{t.badges.sectionTitle}</Text>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn} activeOpacity={0.7} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Text style={styles.closeTxt}>✕</Text>
            </TouchableOpacity>
          </View>

          {badges.length === 0 ? (
            <View style={styles.emptyWrap}>
              <Text style={[styles.emptyTxt, isRtl && styles.rtl]}>{t.badges.emptyMsg}</Text>
            </View>
          ) : (
            <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
              <View style={[styles.grid, flexRow(isRtl)]}>
                {badges.map((b) => (
                  <View key={b.badge_type} style={styles.card}>
                    <Text style={styles.icon}>{b.icon}</Text>
                    <Text style={[styles.badgeTitle, isRtl && styles.rtl]} numberOfLines={2}>
                      {lang === "DE" ? b.title_de : lang === "AR" ? b.title_ar : b.title_en ?? b.title_de}
                    </Text>
                  </View>
                ))}
              </View>
            </ScrollView>
          )}
        </Animated.View>
      </View>
    </Modal>
  );
}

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
    maxHeight: "80%",
    backgroundColor: Colors.bg,
    borderRadius: BorderRadius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    overflow: "hidden",
  },

  header: {
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.lg,
    paddingBottom: Spacing.md,
  },
  title: { ...Typography.h2, color: Colors.text },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  closeTxt: { color: Colors.text, fontSize: 16, fontWeight: "700" },

  emptyWrap: { paddingHorizontal: Spacing.lg, paddingBottom: Spacing.xl, paddingTop: Spacing.sm },
  emptyTxt: { ...Typography.body, color: Colors.muted, textAlign: "center" },

  body: { paddingHorizontal: Spacing.lg, paddingBottom: Spacing.lg },
  grid: { flexWrap: "wrap", gap: Spacing.sm },
  card: {
    flexBasis: "30%",
    flexGrow: 1,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.xs,
    alignItems: "center",
    gap: 6,
  },
  icon: { fontSize: 30 },
  badgeTitle: { ...Typography.label, color: Colors.sub, textAlign: "center" },
});
