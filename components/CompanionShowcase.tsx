// components/CompanionShowcase.tsx
// "Collection" view opened from Profile's "Meine Begleiter" button — all 4
// companions in a 2x2 grid, always shown regardless of which one the player
// has actually unlocked yet, so unlocking the others reads as a goal rather
// than a hidden surprise.
//
// Each companion evolves independently from its OWN style's answer count
// (Anka/brave, Dschinn/funny, Saqr/honest, Layla/empathy — see
// stageForStyleCount in lib/companions.ts), not from the player's overall
// level. Counts are fetched here from the DB (get_style_counts) rather than
// taken from local answerHistory — local history resets on logout/re-login,
// which used to mean every companion showed as permanently locked right
// after signing back in even with a full answer history server-side.

import React, { useEffect, useRef, useState } from "react";
import { Modal, View, Text, TouchableOpacity, StyleSheet, Animated, Easing, Image, ScrollView, useWindowDimensions, type ImageSourcePropType } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Colors, Spacing, Typography, BorderRadius, type CompanionStyleKey } from "../constants/design";
import { translations, type Lang } from "../lib/i18n";
import { flexRow } from "../lib/rtl";
import { useAuthStore } from "../store";
import { answers as answersApi } from "../lib/supabase";
import {
  COMPANIONS,
  dominantStyleFromCounts,
  stageForStyleCount,
  nextStyleCountThreshold,
  type CompanionType,
} from "../lib/companions";
import { Companion, COMPANION_IMAGES } from "./Companion";

interface CompanionShowcaseProps {
  visible: boolean;
  onClose: () => void;
  lang: Lang;
}

// Fixed order — matches how COMPANIONS itself is declared. Five since the
// 😈 pass: two rows of two, Fanak centered alone on the third.
const ORDER: CompanionType[] = ["anka", "dschinn", "saqr", "layla", "fanak"];

// Newest companion gets a small "Neu" badge in the grid until it's unlocked.
const NEW_COMPANION: CompanionType = "fanak";

// The reaction emoji that feeds each style's companion — must match
// ReactionBar's REACTION_EMOJIS and get_style_counts' emoji -> style
// mapping (reaction_companion_migration.sql). honest was 💙 here before,
// which isn't a reaction anyone can give, so the card never told players
// that 💯 is what grows Saqr.
const STYLE_EMOJI: Record<CompanionStyleKey, string> = {
  funny: "😂",
  honest: "💯",
  brave: "🔥",
  empathy: "🤝",
  cheeky: "😈",
};

// ── Detail-view background art ──────────────────────────────────────────
// Anka/Dschinn/Saqr now have their own dedicated showcase background
// (assets/companions/*_showcase_bg.png) — rendered as-is, cover-fit into
// the crop window. Layla doesn't have one yet, so she still falls back to
// a positioned crop of the shared efred_universe.png: a single oversized
// Image inside an overflow:hidden window, offset via percentages so her
// focal point (top-right/center-right, the purple moth) lands centered —
// see laylaCropOffset. Once a layla_showcase_bg.png exists, add it to
// SHOWCASE_BG below and this fallback path stops being reachable.
const SHOWCASE_BG: Partial<Record<CompanionType, ImageSourcePropType>> = {
  anka: require("../assets/companions/anka_showcase_bg.png"),
  dschinn: require("../assets/companions/dschinn_showcase_bg.png"),
  saqr: require("../assets/companions/saqr_showcase_bg.png"),
  fanak: require("../assets/companions/fanak_showcase_bg.png"),
};

const HERO_CROP_ZOOM = 2.4;
const HERO_CROP_SIZE = `${HERO_CROP_ZOOM * 100}%` as `${number}%`;
const LAYLA_FOCAL = { x: 0.68, y: 0.22 };

// Solves for the left/top offset (as % of the crop window) that puts
// Layla's focal point, within the oversized image, at the window's center.
function laylaCropOffset(): { left: `${number}%`; top: `${number}%` } {
  const left = 50 - LAYLA_FOCAL.x * HERO_CROP_ZOOM * 100;
  const top = 50 - LAYLA_FOCAL.y * HERO_CROP_ZOOM * 100;
  return { left: `${left}%`, top: `${top}%` } as { left: `${number}%`; top: `${number}%` };
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.substring(0, 2), 16);
  const g = parseInt(clean.substring(2, 4), 16);
  const b = parseInt(clean.substring(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function CompanionShowcase({ visible, onClose, lang }: CompanionShowcaseProps) {
  const t = translations[lang];
  const isRtl = lang === "AR";
  const langKey = lang.toLowerCase() as "de" | "ar" | "en";
  const userId = useAuthStore((s) => s.user?.id);
  // The sheet is capped at 85% of the screen; the grid below the hero band
  // scrolls inside what is left, or the third row (Fanak) is cut off.
  const { height: winH } = useWindowDimensions();
  const gridMaxHeight = Math.max(240, winH * 0.85 - HERO_HEIGHT);

  const [counts, setCounts] = useState<Partial<Record<CompanionStyleKey, number>>>({});
  const [loading, setLoading] = useState(true);
  // Which companion's detail view is open, or null for the 2x2 grid. Reset
  // whenever the modal closes so reopening it always lands back on the
  // grid rather than wherever the player last drilled into.
  const [selected, setSelected] = useState<CompanionType | null>(null);
  useEffect(() => {
    if (!visible) setSelected(null);
  }, [visible]);

  // Re-fetched every time the modal opens rather than once on mount — the
  // player may have answered more questions since the last time this was
  // open, and the modal stays mounted (just hidden) between opens.
  useEffect(() => {
    if (!visible || !userId) return;
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        const rows = await answersApi.getStyleCounts(userId);
        if (cancelled) return;
        const next: Partial<Record<CompanionStyleKey, number>> = {};
        (rows ?? []).forEach((r: { style: string | null; count: number | string }) => {
          if (r.style) next[r.style as CompanionStyleKey] = Number(r.count) || 0;
        });
        setCounts(next);
      } catch (err) {
        console.error("[CompanionShowcase] getStyleCounts failed:", err);
        if (!cancelled) setCounts({});
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [visible, userId]);

  const dominantStyle = dominantStyleFromCounts(counts);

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

  // Shared by the grid cards and the detail view so the two never compute
  // stage/progress/lock state differently.
  function getCompanionState(type: CompanionType) {
    const def = COMPANIONS[type];
    const count = counts[def.style] ?? 0;
    const unlocked = count > 0;
    const stage = stageForStyleCount(count);
    const nextThreshold = nextStyleCountThreshold(count);
    const stageName = def.stageNames[langKey][stage - 1];
    const story = def.stories[langKey][stage - 1];
    return { def, count, unlocked, stage, nextThreshold, stageName, story };
  }

  const selectedState = selected ? getCompanionState(selected) : null;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.overlay}>
        <Animated.View style={[styles.sheet, { opacity: sheetOpacity, transform: [{ scale: sheetScale }] }]}>
          {selectedState && selected ? (
            // ── Detail view: crop + gradient span the WHOLE panel (not just
            // a fixed-height header band) so the strong color wash actually
            // sits behind the story text too, not just the title — see
            // detailBg below. The crop window is only the top 30% of that
            // panel; everything below is pure gradient once it maxes out.
            <View style={styles.detailBg}>
              <View style={styles.detailCropWindow}>
                {SHOWCASE_BG[selected] ? (
                  <Image source={SHOWCASE_BG[selected]} resizeMode="cover" style={StyleSheet.absoluteFillObject} />
                ) : (
                  <Image
                    source={require("../assets/companions/efred_universe.png")}
                    resizeMode="cover"
                    style={[styles.heroCropImage, laylaCropOffset()]}
                  />
                )}
              </View>
              <LinearGradient
                colors={[
                  "transparent",
                  hexToRgba(selectedState.def.colors[0], 0.85),
                  hexToRgba(selectedState.def.colors[0], 0.85),
                ]}
                locations={[0, 0.67, 1]}
                style={StyleSheet.absoluteFillObject}
              />

              <View style={[styles.header, flexRow(isRtl)]}>
                <TouchableOpacity
                  onPress={() => setSelected(null)}
                  style={styles.closeBtn}
                  activeOpacity={0.7}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Text style={styles.closeTxt}>{isRtl ? "→" : "←"}</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={onClose} style={styles.closeBtn} activeOpacity={0.7} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                  <Text style={styles.closeTxt}>✕</Text>
                </TouchableOpacity>
              </View>

              <ScrollView style={styles.detailScroll} contentContainerStyle={styles.detailContent}>
                <View style={styles.detailImageWrap}>
                  <Companion type={selected} stage={selectedState.stage} size={DETAIL_IMAGE_SIZE} render3d={selectedState.unlocked} interactive />
                  {!selectedState.unlocked && (
                    <View style={styles.lockOverlay}>
                      <Text style={styles.lockIcon}>🔒</Text>
                    </View>
                  )}
                </View>

                <Text style={[styles.detailName, { color: selectedState.def.colors[1] }, isRtl && styles.rtl]}>
                  {selectedState.def.names[langKey]}
                </Text>
                <Text style={[styles.detailStageName, isRtl && styles.rtl]}>
                  {selectedState.unlocked ? selectedState.stageName : t.companion.locked}
                </Text>

                <Text style={[styles.detailFedBy, { color: selectedState.def.colors[1] }, isRtl && styles.rtl]}>
                  {t.companion.fedBy(STYLE_EMOJI[selectedState.def.style], selectedState.def.names[langKey])}
                </Text>

                <Text style={[styles.detailStory, isRtl && styles.rtl]}>{selectedState.story}</Text>

                {selectedState.unlocked && (
                  selectedState.nextThreshold != null ? (
                    <View style={[styles.progressWrap, styles.detailProgressWrap]}>
                      <View style={styles.progressTrack}>
                        <View
                          style={[
                            styles.progressFill,
                            {
                              width: `${Math.min(100, (selectedState.count / selectedState.nextThreshold) * 100)}%`,
                              backgroundColor: selectedState.def.colors[1],
                            },
                            isRtl && { transform: [{ scaleX: -1 }] },
                          ]}
                        />
                      </View>
                      <Text style={styles.progressTxt}>
                        {t.companion.progressLabel(selectedState.count, selectedState.nextThreshold, selectedState.stage + 1)}
                      </Text>
                    </View>
                  ) : (
                    <Text style={[styles.progressTxt, styles.maxStageTxt]}>{t.companion.maxStageLabel}</Text>
                  )
                )}
              </ScrollView>
            </View>
          ) : (
            <>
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

              <ScrollView style={{ maxHeight: gridMaxHeight }} contentContainerStyle={styles.body} showsVerticalScrollIndicator>
                {/* Companion UX pass — the one thing this screen didn't
                    already make clear: HOW a companion develops. "which is
                    active," "which are unlocked," and "which are locked"
                    were already legible from the border highlight/lock
                    overlay/opacity below; this single line covers the
                    mechanic itself, reusing the same short sentence as
                    Profile's new companion card (growthHint) rather than
                    inventing separate copy. */}
                {/* Strategic realignment Block 1 — no reactions received
                    yet: say "still forming" instead of leaving the player
                    with four "Locked" cards and no explanation. */}
                {!dominantStyle && (
                  <View style={styles.stillFormingPill}>
                    <Text style={styles.stillFormingTxt}>🥚 {t.companion.stillFormingTitle}</Text>
                  </View>
                )}
                <Text style={[styles.growthHint, isRtl && styles.centerRtl]}>{t.companion.growthHint}</Text>
                {/* Reward Step 0 — the reaction -> companion key, spelled out
                    once: which of the four reactions grows which companion.
                    Emoji + name only, so it needs no extra copy per language. */}
                <Text style={[styles.reactionKey, isRtl && styles.centerRtl]}>
                  {ORDER.map((type) => `${STYLE_EMOJI[COMPANIONS[type].style]} ${COMPANIONS[type].names[langKey]}`).join("  ·  ")}
                </Text>
                <View style={styles.grid}>
                  {ORDER.map((type) => {
                    const { def, count, unlocked, stage, nextThreshold, stageName } = getCompanionState(type);
                    const isCurrent = unlocked && def.style === dominantStyle;
                    return (
                      <TouchableOpacity
                        key={type}
                        onPress={() => setSelected(type)}
                        activeOpacity={0.85}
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

                        {/* Explicit "which one is active" label — the
                            colored border/shadow above already implies it,
                            but a text badge makes it "sofort verständlich"
                            (immediately clear) without requiring the
                            player to notice a subtle border color. */}
                        {!unlocked && type === NEW_COMPANION && (
                          <View style={[styles.newBadge, { backgroundColor: def.colors[1] }]}>
                            <Text style={styles.newBadgeTxt} numberOfLines={1}>{t.companion.newBadge}</Text>
                          </View>
                        )}
                        {isCurrent && (
                          <View style={[styles.currentBadge, { backgroundColor: def.colors[1] + "26", borderColor: def.colors[1] }]}>
                            <Text style={[styles.currentBadgeTxt, { color: def.colors[1] }, isRtl && styles.centerRtl]} numberOfLines={1}>
                              {t.companion.currentBadge}
                            </Text>
                          </View>
                        )}

                        <Text style={[styles.name, { color: def.colors[1] }, isRtl && styles.rtl]} numberOfLines={1}>
                          {def.names[langKey]}
                        </Text>
                        <Text style={[styles.stageName, isRtl && styles.rtl]} numberOfLines={1}>
                          {unlocked ? stageName : t.companion.locked}
                        </Text>

                        <View style={[styles.styleRow, flexRow(isRtl)]}>
                          <Text style={styles.styleEmoji}>{STYLE_EMOJI[def.style]}</Text>
                          <Text style={styles.styleTxt} numberOfLines={1}>{t.common.styles[def.style]}</Text>
                        </View>

                        {unlocked && (
                          nextThreshold != null ? (
                            <View style={styles.progressWrap}>
                              <View style={styles.progressTrack}>
                                <View
                                  style={[
                                    styles.progressFill,
                                    { width: `${Math.min(100, (count / nextThreshold) * 100)}%`, backgroundColor: def.colors[1] },
                                    isRtl && { transform: [{ scaleX: -1 }] },
                                  ]}
                                />
                              </View>
                              <Text style={styles.progressTxt} numberOfLines={1}>
                                {t.companion.progressLabel(count, nextThreshold, stage + 1)}
                              </Text>
                            </View>
                          ) : (
                            <Text style={[styles.progressTxt, styles.maxStageTxt]} numberOfLines={1}>
                              {t.companion.maxStageLabel}
                            </Text>
                          )
                        )}
                      </TouchableOpacity>
                    );
                  })}
                </View>
                {loading && <Text style={styles.loadingHint}>{t.companion.loadingProgress}</Text>}
              </ScrollView>
            </>
          )}
        </Animated.View>
      </View>
    </Modal>
  );
}

const CARD_IMAGE_SIZE = 120;
// Roughly the top third of the sheet — the grid below (2 rows of
// CARD_IMAGE_SIZE cards plus padding) comes out well over double this.
const HERO_HEIGHT = 150;
const DETAIL_IMAGE_SIZE = 160;

const styles = StyleSheet.create({
  rtl: { textAlign: "right", writingDirection: "rtl" },
  // For text centered regardless of language (growthHint below) — RTL
  // still needs writingDirection for correct Arabic shaping, but must NOT
  // also flip textAlign to "right" the way `rtl` does, or a centered line
  // shifts to the reading-direction edge instead of staying centered.
  centerRtl: { writingDirection: "rtl" },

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
    // P1.10 — nothing previously capped this: on a small screen (or with
    // OS font-scaling up), the detail view's header + portrait + name +
    // stage + full story text + progress bar could exceed the viewport
    // with no way to reach the cut-off content (no ScrollView existed
    // anywhere in this file). Capped here + both branches below now wrap
    // their content in a ScrollView so overflow scrolls instead of
    // clipping silently.
    maxHeight: "85%",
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

  growthHint: { ...Typography.caption, color: Colors.muted, textAlign: "center", marginBottom: Spacing.xs, lineHeight: 17 },
  stillFormingPill: { alignSelf: "center", backgroundColor: Colors.accentDim, borderRadius: BorderRadius.full, paddingHorizontal: 12, paddingVertical: 4, marginBottom: Spacing.xs },
  stillFormingTxt: { ...Typography.caption, fontWeight: "800", color: Colors.text },
  reactionKey: { ...Typography.caption, color: Colors.sub, fontWeight: "700", textAlign: "center", marginBottom: Spacing.md },

  // Centered so the fifth card sits in the middle of its own row instead of
  // stretching across it.
  grid: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.sm, justifyContent: "center" },
  card: {
    flexBasis: "47%",
    flexGrow: 0,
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

  currentBadge: {
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 2,
    marginTop: Spacing.xs,
  },
  currentBadgeTxt: { ...Typography.label, fontWeight: "800" },
  newBadge: {
    position: "absolute",
    top: Spacing.sm,
    right: Spacing.sm,
    borderRadius: BorderRadius.full,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 2,
  },
  newBadgeTxt: { ...Typography.label, fontWeight: "900", color: "#1A2E05", letterSpacing: 0.5 },

  name: { ...Typography.h3, fontWeight: "800", marginTop: Spacing.xs },
  stageName: { ...Typography.caption, color: Colors.muted, marginTop: 1 },

  styleRow: { alignItems: "center", gap: 4, marginTop: Spacing.xs },
  styleEmoji: { fontSize: 12 },
  styleTxt: { ...Typography.label, color: Colors.sub },

  progressWrap: { width: "100%", marginTop: 6, gap: 3 },
  progressTrack: { height: 5, borderRadius: 3, backgroundColor: Colors.surfaceHigh, overflow: "hidden", width: "100%" },
  progressFill: { height: "100%", borderRadius: 3 },
  progressTxt: { ...Typography.label, color: Colors.muted, textAlign: "center" },
  maxStageTxt: { marginTop: 6, fontWeight: "700", color: Colors.amber },

  loadingHint: { ...Typography.caption, color: Colors.muted, textAlign: "center", marginTop: Spacing.sm },

  // ── Detail view ── one continuous panel: crop image confined to its top
  // 30% (via detailCropWindow), a full-height gradient wash on top of that
  // so text further down still sits on a near-solid tinted background, then
  // the header (back/close) and content painted on top of both.
  detailBg: { backgroundColor: Colors.bg },
  detailCropWindow: {
    position: "absolute",
    top: 0, left: 0, right: 0,
    height: "30%",
    overflow: "hidden",
  },
  heroCropImage: {
    position: "absolute",
    width: HERO_CROP_SIZE,
    height: HERO_CROP_SIZE,
  },
  // P1.10 — fixed cap on the ScrollView itself (not relying on flex-shrink
  // propagation through sheet/detailBg, which isn't guaranteed to bound a
  // ScrollView's height on its own): normal content (image + name + stage
  // + story + progress bar) fits well under this, so nothing visibly
  // changes in the common case; it only kicks in — and scrolls instead of
  // silently clipping — once story length or OS font-scaling pushes past it.
  detailScroll: { maxHeight: 460 },
  detailContent: {
    alignItems: "center",
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.lg,
  },
  detailImageWrap: {
    width: DETAIL_IMAGE_SIZE,
    height: DETAIL_IMAGE_SIZE,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: Spacing.sm,
  },
  detailName: { ...Typography.h2, fontWeight: "800" },
  detailStageName: { ...Typography.body, color: Colors.muted, marginTop: 2 },
  detailFedBy: { ...Typography.caption, fontWeight: "700", textAlign: "center", marginTop: Spacing.sm },
  detailStory: {
    ...Typography.body,
    color: Colors.sub,
    textAlign: "center",
    marginTop: Spacing.md,
    marginBottom: Spacing.sm,
    lineHeight: 21,
  },
  detailProgressWrap: { width: "70%" },
});
