import React, { useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Animated,
  Dimensions,
  NativeSyntheticEvent,
  NativeScrollEvent,
  type ScrollView,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Colors, Spacing, Typography, BorderRadius } from "../constants/design";
import { useLangStore } from "../store";
import { translations, type Lang } from "../lib/i18n";
import { flexRow } from "../lib/rtl";
import { trackEvent } from "../lib/analytics";

export const ONBOARDED_KEY = "efred_onboarded";

const { width: SCREEN_WIDTH } = Dimensions.get("window");
const NUM_INTRO_CARDS = 3;
const LANGUAGE_PAGE = NUM_INTRO_CARDS; // 4th page

// How much wider than the screen the hero background renders — the extra
// width is what the pan below has to reveal. Deliberately modest (50%)
// so the vertical framing (resizeMode="cover" still fills height first)
// doesn't crop too aggressively.
const HERO_PAN_ZOOM = 1.5;
const HERO_PAN_RANGE = SCREEN_WIDTH * (HERO_PAN_ZOOM - 1);

// P1.8 — card 2/3 icons follow their reframed topics (card2: see other
// people's answers/reactions; card3: the Companion, now matching
// TutorialOverlay's own 🌱 for that same topic so the two flows read as
// one product). Card 1 unchanged — its "answer a question" framing didn't
// need to change.
const INTRO_CARDS = [
  { icon: "🤔", titleKey: "card1Title", subtitleKey: "card1Subtitle" },
  { icon: "👀", titleKey: "card2Title", subtitleKey: "card2Subtitle" },
  { icon: "🌱", titleKey: "card3Title", subtitleKey: "card3Subtitle" },
] as const;

const LANGUAGE_OPTIONS: { code: Lang; label: string; tagline: string; flag: string }[] = [
  { code: "DE", label: "Deutsch",  tagline: "Auf Deutsch spielen", flag: "🇩🇪" },
  { code: "AR", label: "العربية",  tagline: "العب بالعربية",       flag: "🇸🇦" },
  { code: "EN", label: "English",  tagline: "Play in English",     flag: "🇬🇧" },
];

export default function OnboardingScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { lang, setLang } = useLangStore();
  const t = translations[lang];

  const isRtl = lang === "AR";
  const [currentPage, setCurrentPage] = useState(0);
  const scrollRef = useRef<ScrollView>(null);
  const cardAnim  = useRef(new Animated.Value(0)).current;
  const dotProgress = useRef(new Animated.Value(0)).current;
  // Phase 6 P1 — guards only the analytics call below against a rapid
  // double-tap on the language buttons firing selectLanguage twice
  // before router.replace navigates away; AsyncStorage.setItem +
  // router.replace are already idempotent on their own (unchanged,
  // pre-existing behavior) and don't need this guard themselves.
  const onboardingCompletedFiredRef = useRef(false);

  // Hero background: fades in once on mount, with a spring-driven zoom-settle
  // (starts slightly zoomed in, springs down to rest) for an "epic" reveal —
  // this is the very first thing a new user sees. Opacity uses a plain
  // timing (a spring on opacity risks overshooting past 1), the scale is
  // where the spring bounce actually reads.
  const heroOpacity = useRef(new Animated.Value(0)).current;
  const heroScale   = useRef(new Animated.Value(1.08)).current;
  useEffect(() => {
    Animated.timing(heroOpacity, { toValue: 1, duration: 700, useNativeDriver: true }).start();
    Animated.spring(heroScale, { toValue: 1, useNativeDriver: true, speed: 3, bounciness: 6 }).start();
  }, []);

  // Hero pan — tied to the SAME horizontal scroll that drives page
  // navigation below, rather than a second independent pan gesture, which
  // would fight the paging ScrollView for every horizontal swipe on the
  // same screen. The background is rendered HERO_PAN_ZOOM wider than the
  // viewport and centered at rest; swiping through the intro cards slides
  // it from its left edge, through center (roughly the original static
  // crop, at the midpoint of the flow), to its right edge by the language
  // page — "swipe to see more of the wide artwork" without a competing
  // responder. Animated.event + interpolate, both native-driver only.
  const scrollX = useRef(new Animated.Value(0)).current;
  const onHeroScroll = Animated.event(
    [{ nativeEvent: { contentOffset: { x: scrollX } } }],
    { useNativeDriver: true }
  );
  const heroTranslateX = scrollX.interpolate({
    inputRange: [0, LANGUAGE_PAGE * SCREEN_WIDTH],
    outputRange: [HERO_PAN_RANGE / 2, -HERO_PAN_RANGE / 2],
    extrapolate: "clamp",
  });

  // Entrance fade/slide-up whenever the active page changes
  useEffect(() => {
    cardAnim.setValue(0);
    Animated.timing(cardAnim, { toValue: 1, duration: 450, useNativeDriver: true }).start();
  }, [currentPage]);

  // Dot indicator glides smoothly between pages
  useEffect(() => {
    Animated.spring(dotProgress, {
      toValue: currentPage,
      useNativeDriver: false,
      bounciness: 6,
      speed: 14,
    }).start();
  }, [currentPage]);

  const scrollToPage = (page: number) => {
    setCurrentPage(page);
    scrollRef.current?.scrollTo({ x: page * SCREEN_WIDTH, animated: true });
  };

  const handleMomentumEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const page = Math.round(e.nativeEvent.contentOffset.x / SCREEN_WIDTH);
    if (page !== currentPage) setCurrentPage(page);
  };

  const handleCardTap = () => {
    if (currentPage < LANGUAGE_PAGE) scrollToPage(currentPage + 1);
  };

  const selectLanguage = async (code: Lang) => {
    setLang(code);
    // The one server-visible signal that onboarding ever happened, for
    // ANY device — including a guest who may never sign up, which is
    // exactly why this is an analytics event rather than a users.* column:
    // there is no users row to attach a timestamp to yet at this point
    // (onboarding completes before/independent of any account existing —
    // see app/_layout.tsx's guest-first redirect). user_id on the row
    // will simply be null for a guest, non-null if already signed in,
    // same as every other analytics event.
    if (!onboardingCompletedFiredRef.current) {
      onboardingCompletedFiredRef.current = true;
      void trackEvent("onboarding_completed", { language: code });
    }
    await AsyncStorage.setItem(ONBOARDED_KEY, "true");
    router.replace("/(tabs)");
  };

  const contentStyle = {
    opacity: cardAnim,
    transform: [{ translateY: cardAnim.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) }],
  };

  return (
    <View style={styles.root}>
      {/* ── Hero background: EFRED universe artwork behind the whole flow ── */}
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFillObject, styles.heroClip, { opacity: heroOpacity }]}>
        <Animated.Image
          source={require("../assets/companions/efred_universe.png")}
          style={[
            styles.heroImage,
            { transform: [{ scale: heroScale }, { translateX: heroTranslateX }] },
          ]}
          resizeMode="cover"
        />
        <View style={styles.heroOverlay} />
      </Animated.View>

      {currentPage < LANGUAGE_PAGE && (
        <TouchableOpacity
          style={[styles.skipBtn, { top: insets.top + 12, [isRtl ? "left" : "right"]: Spacing.md }]}
          onPress={() => scrollToPage(LANGUAGE_PAGE)}
          activeOpacity={0.7}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Text style={styles.skipTxt}>{t.onboarding.skip}</Text>
        </TouchableOpacity>
      )}

      <Animated.ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        decelerationRate="fast"
        onMomentumScrollEnd={handleMomentumEnd}
        onScroll={onHeroScroll}
        scrollEventThrottle={16}
      >
        {/* ── Intro cards ────────────────────────────────── */}
        {INTRO_CARDS.map((card, i) => (
          <TouchableOpacity
            key={i}
            style={styles.page}
            activeOpacity={0.9}
            onPress={handleCardTap}
          >
            <Animated.View style={[styles.introContent, contentStyle]}>
              <View style={styles.iconWrap}>
                <Text style={styles.icon}>{card.icon}</Text>
              </View>
              <Text style={styles.title}>{t.onboarding[card.titleKey]}</Text>
              <Text style={styles.subtitle}>{t.onboarding[card.subtitleKey]}</Text>
            </Animated.View>
          </TouchableOpacity>
        ))}

        {/* ── Language picker ────────────────────────────── */}
        <View style={styles.page}>
          <Animated.View style={[styles.langContent, contentStyle, { paddingTop: insets.top + 40 }]}>
            <Text style={styles.langHeading}>{t.onboarding.chooseLanguage}</Text>
            {/* P1.8 — frames this page as the onboarding's finale, not a
                settings screen: picking a language still navigates
                immediately (no added confirmation step), this line just
                says so. */}
            <Text style={styles.langSubheading}>{t.onboarding.chooseLanguageSubtitle}</Text>
            <View style={styles.langCards}>
              {LANGUAGE_OPTIONS.map((opt) => (
                <TouchableOpacity
                  key={opt.code}
                  style={[styles.langCard, flexRow(isRtl)]}
                  onPress={() => selectLanguage(opt.code)}
                  activeOpacity={0.85}
                >
                  <Text style={styles.langFlag}>{opt.flag}</Text>
                  <View style={styles.langMeta}>
                    <Text style={[styles.langLabel, isRtl && styles.rtl]}>{opt.label}</Text>
                    <Text style={[styles.langTagline, isRtl && styles.rtl]}>{opt.tagline}</Text>
                  </View>
                  <Text style={styles.langChevron}>{isRtl ? "‹" : "›"}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </Animated.View>
        </View>
      </Animated.ScrollView>

      {/* ── Pagination dots ──────────────────────────────── */}
      {currentPage < LANGUAGE_PAGE && (
        <View style={[styles.dots, { bottom: insets.bottom + 32 }]}>
          {INTRO_CARDS.map((_, i) => (
            <Animated.View
              key={i}
              style={[
                styles.dot,
                {
                  width: dotProgress.interpolate({
                    inputRange: [i - 1, i, i + 1],
                    outputRange: [8, 22, 8],
                    extrapolate: "clamp",
                  }),
                  opacity: dotProgress.interpolate({
                    inputRange: [i - 1, i, i + 1],
                    outputRange: [0.3, 1, 0.3],
                    extrapolate: "clamp",
                  }),
                },
              ]}
            />
          ))}
        </View>
      )}
    </View>
  );
}

// ── Styles ─────────────────────────────────────────────────────
const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bg },

  heroClip: { overflow: "hidden" },
  heroImage: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: -HERO_PAN_RANGE / 2,
    width: SCREEN_WIDTH * HERO_PAN_ZOOM,
  },
  heroOverlay: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.5)" },

  page: { width: SCREEN_WIDTH, flex: 1, justifyContent: "center", alignItems: "center" },

  skipBtn: {
    position: "absolute",
    zIndex: 10,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  skipTxt: { ...Typography.caption, color: Colors.sub, fontWeight: "600" },

  introContent: { alignItems: "center", paddingHorizontal: Spacing.xl, gap: Spacing.md },
  iconWrap: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: Colors.accentDim,
    borderWidth: 1,
    borderColor: Colors.accent,
    justifyContent: "center",
    alignItems: "center",
    marginBottom: Spacing.sm,
    shadowColor: Colors.accent,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.4,
    shadowRadius: 24,
    elevation: 8,
  },
  icon:  { fontSize: 44 },
  title: { ...Typography.h1, color: Colors.text, textAlign: "center" },
  subtitle: { ...Typography.body, color: Colors.sub, textAlign: "center", lineHeight: 22, maxWidth: 300 },

  dots: { position: "absolute", left: 0, right: 0, flexDirection: "row", justifyContent: "center", gap: 6 },
  dot: { height: 8, borderRadius: 4, backgroundColor: Colors.accent },

  langContent: { flex: 1, width: "100%", paddingHorizontal: Spacing.lg, gap: Spacing.xl },
  langHeading: { ...Typography.h1, color: Colors.text, textAlign: "center", marginBottom: Spacing.md },
  // Negative margin pulls this back up against langHeading's own
  // marginBottom — the two read as one heading+subheading unit, not two
  // independently-spaced blocks.
  langSubheading: { ...Typography.body, color: Colors.sub, textAlign: "center", marginTop: -Spacing.md },
  langCards: { gap: Spacing.md },
  // Accent-tinted border (not the app's generic neutral Colors.border) —
  // this is the onboarding's one decisive, final tap, so it should read
  // as more than a plain settings-list row.
  langCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.md,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.xl,
    borderWidth: 1.5,
    borderColor: Colors.accent + "40",
    paddingVertical: Spacing.lg,
    paddingHorizontal: Spacing.lg,
  },
  langFlag:  { fontSize: 34 },
  langMeta:  { flex: 1, gap: 2 },
  langLabel: { fontSize: 19, fontWeight: "700", color: Colors.text },
  langTagline: { ...Typography.caption, color: Colors.muted },
  langChevron: { fontSize: 26, color: Colors.muted, fontWeight: "300" },

  rtl: { textAlign: "right", writingDirection: "rtl" },
});
