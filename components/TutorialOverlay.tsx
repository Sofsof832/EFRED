// components/TutorialOverlay.tsx
// Feature #3: first-time tutorial — a 5-slide swipeable overlay shown once
// per device, after a real login, before the user does anything else in the
// app. Self-contained and self-gating: reads AsyncStorage + useAuthStore on
// its own, renders null until both conditions are met, writes the
// "seen it" flag on dismiss. Mounted once as a sibling to the root <Stack>
// in app/_layout.tsx — no props.
//
// An earlier version of this component existed only as an orphaned file
// (never wired into the app) with different content, a different
// AsyncStorage key, and its own private inline translations instead of
// lib/i18n.ts. This is a fresh implementation against the current spec —
// see the conversation this was built in for why the old file wasn't reused.
import React, { useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  Modal,
  StyleSheet,
  ScrollView,
  Dimensions,
  type NativeSyntheticEvent,
  type NativeScrollEvent,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Colors, Spacing, Typography, BorderRadius } from "../constants/design";
import { useAuthStore, useLangStore } from "../store";
import { translations } from "../lib/i18n";

const TUTORIAL_KEY = "tutorial_completed";
// P1.8 — slide topics: Daily Question, Feed, Companion, Party, Profile
// question. Index 4's emoji follows that last slide's new topic (was
// "suggest a question", now the profile-question feature).
const SLIDE_EMOJIS = ["☀️", "💬", "🌱", "🎉", "👤"];
const SLIDE_COLORS = [Colors.gold, Colors.teal, Colors.accent, Colors.amber, Colors.coral];

const { width: SCREEN_W } = Dimensions.get("window");
// The card's own visible width (screen minus its outer margin) — the
// horizontal pager's page width matches this exactly so pagingEnabled
// lands on whole slides; each slide's own inner padding is applied by the
// slide View itself, not the ScrollView, to keep that page-width math exact.
const CARD_WIDTH = SCREEN_W - Spacing.lg * 2;

export function TutorialOverlay() {
  const user = useAuthStore((s) => s.user);
  const { lang } = useLangStore();
  const t = translations[lang];
  const isRtl = lang === "AR";
  const insets = useSafeAreaInsets();

  const [checked, setChecked] = useState(false);
  const [seen, setSeen] = useState(true); // assume seen until AsyncStorage says otherwise, to avoid a one-frame flash
  const [logicalIndex, setLogicalIndex] = useState(0);
  const scrollRef = useRef<ScrollView>(null);

  useEffect(() => {
    AsyncStorage.getItem(TUTORIAL_KEY)
      .then((v) => setSeen(!!v))
      .catch(() => setSeen(true)) // best-effort — if AsyncStorage fails, don't block the app with a tutorial that can never be dismissed-and-remembered
      .finally(() => setChecked(true));
  }, []);

  const slideCount = t.tutorial.slideTitles.length;
  // Physical render/scroll order — reversed for RTL so swiping in the
  // natural right-to-left direction still advances slide 1 -> slide N in
  // the same content order an LTR reader gets by swiping left-to-right.
  // Content order itself (what topic is "first") never changes by language.
  const order = isRtl ? [...Array(slideCount).keys()].reverse() : [...Array(slideCount).keys()];

  const scrollToLogical = (logical: number) => {
    const physical = order.indexOf(logical);
    scrollRef.current?.scrollTo({ x: physical * CARD_WIDTH, animated: true });
  };

  // RTL mounts with the ScrollView already at physical x=0, which under the
  // reversed `order` is logical slide N-1, not slide 0 — without this the
  // first frame shows the last topic's title/body while the dots/buttons
  // still say "slide 1." Snap to logical 0's real physical offset once the
  // overlay actually becomes visible (no animation — this corrects the
  // initial position, it isn't a user-facing transition).
  useEffect(() => {
    if (checked && !seen && user && isRtl) {
      scrollRef.current?.scrollTo({ x: order.indexOf(0) * CARD_WIDTH, animated: false });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checked, seen, user, isRtl]);

  const dismiss = () => {
    setSeen(true);
    AsyncStorage.setItem(TUTORIAL_KEY, "true").catch(() => {
      // Best-effort — if this fails the tutorial just reappears next launch.
    });
  };

  const handleNext = () => {
    if (logicalIndex >= slideCount - 1) {
      dismiss();
      return;
    }
    const next = logicalIndex + 1;
    setLogicalIndex(next);
    scrollToLogical(next);
  };

  const handleBack = () => {
    if (logicalIndex === 0) return;
    const prev = logicalIndex - 1;
    setLogicalIndex(prev);
    scrollToLogical(prev);
  };

  const onMomentumScrollEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const physical = Math.round(e.nativeEvent.contentOffset.x / CARD_WIDTH);
    setLogicalIndex(order[physical] ?? 0);
  };

  // Not checked yet, already seen, or no confirmed session — render nothing.
  // "After login" per spec: gated on a real user, not just app-open.
  if (!checked || seen || !user) return null;

  const isLast = logicalIndex === slideCount - 1;

  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent>
      <View style={styles.backdrop}>
        <View style={[styles.card, { marginBottom: insets.bottom + Spacing.lg }]}>
          <ScrollView
            ref={scrollRef}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            onMomentumScrollEnd={onMomentumScrollEnd}
            style={{ width: CARD_WIDTH }}
          >
            {order.map((logical) => (
              <View key={logical} style={[styles.slide, { width: CARD_WIDTH }]}>
                <View
                  style={[
                    styles.emojiBubble,
                    { backgroundColor: SLIDE_COLORS[logical] + "22", borderColor: SLIDE_COLORS[logical] + "55" },
                  ]}
                >
                  <Text style={styles.emojiTxt}>{SLIDE_EMOJIS[logical]}</Text>
                </View>
                <Text style={[styles.title, isRtl && styles.rtl]}>{t.tutorial.slideTitles[logical]}</Text>
                <Text style={[styles.body, isRtl && styles.rtl]}>{t.tutorial.slideBodies[logical]}</Text>
              </View>
            ))}
          </ScrollView>

          <View style={styles.dotsRow}>
            {t.tutorial.slideTitles.map((_, i) => (
              <View
                key={i}
                style={[
                  styles.dot,
                  i === logicalIndex && { backgroundColor: SLIDE_COLORS[logicalIndex], width: 18 },
                ]}
              />
            ))}
          </View>

          <View style={[styles.btnRow, isRtl && styles.rtlRow]}>
            {logicalIndex > 0 ? (
              <TouchableOpacity onPress={handleBack} activeOpacity={0.7} style={styles.backBtn}>
                <Text style={styles.backBtnTxt}>{isRtl ? "→" : "←"}</Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                onPress={dismiss}
                activeOpacity={0.7}
                style={styles.skipBtn}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Text style={styles.skipTxt}>{t.tutorial.skipBtn}</Text>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              onPress={handleNext}
              activeOpacity={0.85}
              style={[styles.nextBtn, { backgroundColor: SLIDE_COLORS[logicalIndex] }]}
            >
              <Text style={styles.nextTxt}>{isLast ? t.tutorial.doneBtn : t.tutorial.nextBtn}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    justifyContent: "flex-end",
    alignItems: "center",
  },
  card: {
    width: CARD_WIDTH,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    paddingTop: Spacing.xl,
    paddingBottom: Spacing.lg,
    alignItems: "center",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.25,
    shadowRadius: 12,
    elevation: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    overflow: "hidden",
  },
  slide: {
    alignItems: "center",
    paddingHorizontal: Spacing.lg,
  },
  emojiBubble: {
    width: 72,
    height: 72,
    borderRadius: 36,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: Spacing.md,
  },
  emojiTxt: { fontSize: 36 },
  title: {
    ...Typography.h2,
    color: Colors.text,
    textAlign: "center",
    marginBottom: Spacing.sm,
  },
  body: {
    ...Typography.body,
    color: Colors.sub,
    textAlign: "center",
    lineHeight: 22,
    minHeight: 88,
  },
  dotsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: Spacing.lg,
    marginBottom: Spacing.md,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: Colors.border,
  },
  btnRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    width: "100%",
    paddingHorizontal: Spacing.lg,
    gap: Spacing.sm,
  },
  rtlRow: { flexDirection: "row-reverse" },
  skipBtn: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.sm,
  },
  skipTxt: { ...Typography.body, color: Colors.muted },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: Colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  backBtnTxt: { color: Colors.text, fontSize: 18, fontWeight: "600" },
  nextBtn: {
    flex: 1,
    paddingVertical: Spacing.md,
    borderRadius: BorderRadius.md,
    alignItems: "center",
    justifyContent: "center",
  },
  nextTxt: { ...Typography.body, color: "#FFFFFF", fontWeight: "700" },
  rtl: { textAlign: "right", writingDirection: "rtl" },
});
