// components/TutorialOverlay.tsx
//
// First-launch tutorial overlay — shown once per install, gated by
// AsyncStorage key TUTORIAL_KEY. Reads the current lang from useLangStore
// so it appears in whatever language the user already has set.
//
// Usage (mount it anywhere that lives while the user is on the Play tab):
//
//   import { TutorialOverlay } from "../../../components/TutorialOverlay";
//   // inside the component:
//   <TutorialOverlay />
//
// No props needed. The component is entirely self-hiding: it reads
// AsyncStorage on mount, shows when the flag is absent, writes it on
// dismiss, and renders null from that point on.

import React, { useState, useEffect, useRef } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  Modal,
  StyleSheet,
  Animated,
  Dimensions,
  ScrollView,
  Platform,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Colors, Spacing, Typography, BorderRadius } from "../constants/design";
import { useLangStore } from "../store";
import type { Lang } from "../lib/i18n";

// ── Config ─────────────────────────────────────────────────────
// Bump the version suffix (V2, V3 …) to re-show the tutorial after a
// major redesign without resetting every user's other AsyncStorage data.
const TUTORIAL_KEY = "@efred:tutorialV1Seen";

const { width: SCREEN_W } = Dimensions.get("window");

// ── Slide content ──────────────────────────────────────────────
interface Slide {
  emoji: string;
  title: Record<Lang, string>;
  body: Record<Lang, string>;
  accent: string; // highlight color for the emoji bubble
}

const SLIDES: Slide[] = [
  {
    emoji: "👋",
    accent: Colors.teal ?? "#4ECDC4",
    title: {
      DE: "Willkommen bei EFRED",
      EN: "Welcome to EFRED",
      AR: "مرحبًا بك في EFRED",
    },
    body: {
      DE: "Ein kurzer Überblick, wie das Spiel funktioniert — du kannst diesen Tipp jederzeit wieder aufrufen.",
      EN: "A quick overview of how the game works — you can revisit this tip any time.",
      AR: "نظرة عامة سريعة على كيفية عمل اللعبة — يمكنك مراجعة هذه النصيحة في أي وقت.",
    },
  },
  {
    emoji: "🎮",
    accent: Colors.accent ?? "#A78BFA",
    title: {
      DE: "Spielmodi",
      EN: "Game Modes",
      AR: "أوضاع اللعب",
    },
    body: {
      DE: "Crew 👥 — beantworte Fragen & sammle Punkte.\nZu zweit 💫🔥 — Fragen für Paare.\nHochstapler 🎭 — wer ist der Impostor?\nWer hat das gesagt? 🕵️ — errate wer was geschrieben hat.\nRate meine Antwort 🔮 — sag voraus, wie andere antworten.",
      EN: "Crew 👥 — answer questions & earn points.\nCouples 💫🔥 — questions for two.\nImpostor 🎭 — who's the fake?\nWho Said It? 🕵️ — guess who wrote what.\nGuess My Answer 🔮 — predict how others will respond.",
      AR: "طاقم 👥 — أجب على الأسئلة واكسب نقاطًا.\nثنائي 💫🔥 — أسئلة للأزواج.\nمتسلل 🎭 — من هو المزيف؟\nمن قاله؟ 🕵️ — خمّن من كتب ماذا.\nخمّن إجابتي 🔮 — تنبأ بإجابات الآخرين.",
    },
  },
  {
    emoji: "⌨️",
    accent: Colors.gold ?? "#F59E0B",
    title: {
      DE: "Tastatur",
      EN: "Keyboard",
      AR: "لوحة المفاتيح",
    },
    body: {
      DE: "Die Tastatur erscheint erst, wenn du auf das Textfeld tippst — so hast du beim Lesen der Frage immer den vollen Überblick.",
      EN: "The keyboard only appears when you tap the text field — so you always see the full question while reading.",
      AR: "تظهر لوحة المفاتيح فقط عند الضغط على حقل النص — حتى ترى السؤال كاملًا عند القراءة.",
    },
  },
  {
    emoji: "📝",
    accent: Colors.teal ?? "#4ECDC4",
    title: {
      DE: "Spielverlauf",
      EN: "How a Round Works",
      AR: "مجريات الجولة",
    },
    body: {
      DE: "1. Frage lesen\n2. Antwort eingeben (45 Sek.)\n3. Anderen voten lassen\n4. Ergebnis & Punkte sehen\n5. Optional: Antwort teilen 📤",
      EN: "1. Read the question\n2. Type your answer (45 sec)\n3. Others vote\n4. See results & points\n5. Optional: share your answer 📤",
      AR: "١. اقرأ السؤال\n٢. اكتب إجابتك (٤٥ ثانية)\n٣. يصوت الآخرون\n٤. شاهد النتائج والنقاط\n٥. اختياري: شارك إجابتك 📤",
    },
  },
  {
    emoji: "💡",
    accent: Colors.amber ?? Colors.gold ?? "#F59E0B",
    title: {
      DE: "Frage vorschlagen",
      EN: "Suggest a Question",
      AR: "اقتراح سؤال",
    },
    body: {
      DE: "Nach jeder Antwort kannst du deine eigene Frage einreichen. Gute Fragen werden von der Community gespielt — dein Name erscheint dabei als Autor.",
      EN: "After each answer you can submit your own question. Popular questions get played by the community — your name appears as the author.",
      AR: "بعد كل إجابة يمكنك إرسال سؤالك الخاص. تُلعب الأسئلة الجيدة من قِبل المجتمع — ويظهر اسمك مؤلفًا لها.",
    },
  },
  {
    emoji: "🗳️",
    accent: Colors.accent ?? "#A78BFA",
    title: {
      DE: "Voten",
      EN: "Voting",
      AR: "التصويت",
    },
    body: {
      DE: "Stimme für die beste Antwort ab — wähle eine Reaktion:\n😂 Lustig  💙 Ehrlich  🔥 Mutig  🤝 Empathisch\n\nDeine eigene Antwort siehst du erst nach dem Abstimmen.",
      EN: "Vote for the best answer — pick a reaction:\n😂 Funny  💙 Honest  🔥 Brave  🤝 Empathetic\n\nYour own answer is hidden until after you vote.",
      AR: "صوّت على أفضل إجابة — اختر ردّ فعل:\n😂 مضحك  💙 صادق  🔥 جريء  🤝 متعاطف\n\nإجابتك الخاصة مخفية حتى بعد التصويت.",
    },
  },
  {
    emoji: "🏆",
    accent: Colors.gold ?? "#F59E0B",
    title: {
      DE: "Punkte & Combo",
      EN: "Points & Combo",
      AR: "النقاط والكومبو",
    },
    body: {
      DE: "Punkte gibt es für erhaltene Votes. Antworte mehrere Runden in Folge richtig — das baut eine Combo auf und multipliziert deine Punkte. Schau dir dein Level-Up im Profil an.",
      EN: "Points come from votes you receive. Answer multiple rounds in a row to build a combo and multiply your score. Check your level progress in your profile.",
      AR: "تكسب النقاط من الأصوات التي تحصل عليها. أجب على جولات متتالية لبناء كومبو ومضاعفة نقاطك. راجع تقدم مستواك في ملفك الشخصي.",
    },
  },
  {
    emoji: "🎭",
    accent: Colors.coral ?? Colors.red ?? "#EF4444",
    title: {
      DE: "Dein Avatar",
      EN: "Your Avatar",
      AR: "صورتك الرمزية",
    },
    body: {
      DE: "Passe deinen Avatar im Profil an — er erscheint neben deiner Antwort, wenn du gewinnst, und auf der Rangliste. Jetzt geht's los! 🚀",
      EN: "Customise your avatar in your profile — it appears next to your answer when you win and on the leaderboard. Let's play! 🚀",
      AR: "خصّص صورتك الرمزية في ملفك الشخصي — تظهر بجانب إجابتك عند الفوز وفي لوحة المتصدرين. هيا نلعب! 🚀",
    },
  },
];

const BUTTON_LABELS: Record<Lang, { next: string; skip: string; done: string }> = {
  DE: { next: "Weiter →", skip: "Überspringen", done: "Los geht's! 🚀" },
  EN: { next: "Next →",   skip: "Skip",         done: "Let's go! 🚀" },
  AR: { next: "→ التالي", skip: "تخطي",          done: "هيا نلعب! 🚀" },
};

// ── Component ──────────────────────────────────────────────────
export function TutorialOverlay() {
  const { lang } = useLangStore();
  const insets = useSafeAreaInsets();
  const isRtl = lang === "AR";

  const [visible, setVisible] = useState(false);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [checked, setChecked] = useState(false);

  // Fade-in animation for the whole modal
  const fadeAnim = useRef(new Animated.Value(0)).current;
  // Slide-in animation for each card
  const slideAnim = useRef(new Animated.Value(0)).current;

  // ── Check AsyncStorage on mount ─────────────────────────────
  useEffect(() => {
    AsyncStorage.getItem(TUTORIAL_KEY)
      .then((val) => {
        if (!val) {
          setVisible(true);
          Animated.timing(fadeAnim, {
            toValue: 1,
            duration: 300,
            useNativeDriver: true,
          }).start();
        }
      })
      .catch(() => {
        // If AsyncStorage fails, don't block the app — just skip the tutorial.
      })
      .finally(() => setChecked(true));
  }, []);

  // ── Slide transition ────────────────────────────────────────
  const animateSlide = (direction: "left" | "right", cb: () => void) => {
    const toValue = direction === "left" ? -30 : 30;
    Animated.sequence([
      Animated.timing(slideAnim, {
        toValue,
        duration: 120,
        useNativeDriver: true,
      }),
      // Reset before calling cb so the new slide enters from the right offset
    ]).start(() => {
      slideAnim.setValue(-toValue);
      cb();
      Animated.timing(slideAnim, {
        toValue: 0,
        duration: 150,
        useNativeDriver: true,
      }).start();
    });
  };

  const dismiss = async () => {
    Animated.timing(fadeAnim, {
      toValue: 0,
      duration: 200,
      useNativeDriver: true,
    }).start(() => setVisible(false));
    try {
      await AsyncStorage.setItem(TUTORIAL_KEY, "1");
    } catch {
      // Best-effort — if it fails the tutorial just re-appears next launch.
    }
  };

  const handleNext = () => {
    if (currentIndex >= SLIDES.length - 1) {
      dismiss();
      return;
    }
    animateSlide("left", () => setCurrentIndex((i) => i + 1));
  };

  const handleBack = () => {
    if (currentIndex === 0) return;
    animateSlide("right", () => setCurrentIndex((i) => i - 1));
  };

  if (!checked || !visible) return null;

  const slide = SLIDES[currentIndex];
  const labels = BUTTON_LABELS[lang] ?? BUTTON_LABELS.DE;
  const isLast = currentIndex === SLIDES.length - 1;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={dismiss}
    >
      <Animated.View style={[styles.backdrop, { opacity: fadeAnim }]}>
        {/* Tap backdrop to dismiss */}
        <TouchableOpacity
          style={StyleSheet.absoluteFillObject}
          activeOpacity={1}
          onPress={dismiss}
        />

        {/* Card */}
        <Animated.View
          style={[
            styles.card,
            {
              marginBottom: insets.bottom + Spacing.lg,
              transform: [{ translateX: slideAnim }],
              opacity: fadeAnim,
            },
          ]}
        >
          {/* Emoji bubble */}
          <View style={[styles.emojiBubble, { backgroundColor: slide.accent + "22", borderColor: slide.accent + "55" }]}>
            <Text style={styles.emojiTxt}>{slide.emoji}</Text>
          </View>

          {/* Title */}
          <Text style={[styles.title, isRtl && styles.rtl]}>
            {slide.title[lang] ?? slide.title.DE}
          </Text>

          {/* Body — ScrollView so long translations never overflow */}
          <ScrollView
            style={styles.bodyScroll}
            contentContainerStyle={styles.bodyScrollContent}
            showsVerticalScrollIndicator={false}
            bounces={false}
          >
            <Text style={[styles.body, isRtl && styles.rtl]}>
              {slide.body[lang] ?? slide.body.DE}
            </Text>
          </ScrollView>

          {/* Pagination dots */}
          <View style={styles.dotsRow}>
            {SLIDES.map((_, i) => (
              <View
                key={i}
                style={[
                  styles.dot,
                  i === currentIndex && { backgroundColor: slide.accent, width: 18 },
                ]}
              />
            ))}
          </View>

          {/* Buttons */}
          <View style={[styles.btnRow, isRtl && styles.rtlRow]}>
            {/* Back / Skip */}
            {currentIndex > 0 ? (
              <TouchableOpacity onPress={handleBack} activeOpacity={0.7} style={styles.backBtn}>
                <Text style={styles.backBtnTxt}>{isRtl ? "→" : "←"}</Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity onPress={dismiss} activeOpacity={0.7} style={styles.skipBtn}>
                <Text style={styles.skipTxt}>{labels.skip}</Text>
              </TouchableOpacity>
            )}

            {/* Next / Done */}
            <TouchableOpacity
              onPress={handleNext}
              activeOpacity={0.85}
              style={[styles.nextBtn, { backgroundColor: slide.accent }]}
            >
              <Text style={styles.nextTxt}>{isLast ? labels.done : labels.next}</Text>
            </TouchableOpacity>
          </View>
        </Animated.View>
      </Animated.View>
    </Modal>
  );
}

// ── Styles ─────────────────────────────────────────────────────
const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    justifyContent: "flex-end",
    alignItems: "center",
  },
  card: {
    width: SCREEN_W - Spacing.lg * 2,
    backgroundColor: Colors.surface ?? "#1C1C2E",
    borderRadius: BorderRadius.lg ?? 20,
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.xl,
    paddingBottom: Spacing.lg,
    alignItems: "center",
    // Shadow (iOS)
    shadowColor: "#000",
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.25,
    shadowRadius: 12,
    // Elevation (Android)
    elevation: 16,
    borderWidth: 1,
    borderColor: Colors.border ?? "#2A2A3E",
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
  emojiTxt: {
    fontSize: 36,
  },
  title: {
    ...Typography.h2,
    color: Colors.text ?? "#FFFFFF",
    textAlign: "center",
    marginBottom: Spacing.sm,
  },
  bodyScroll: {
    maxHeight: 160,
    width: "100%",
  },
  bodyScrollContent: {
    paddingBottom: Spacing.sm,
  },
  body: {
    ...Typography.body,
    color: Colors.sub ?? "#A0A0B8",
    textAlign: "center",
    lineHeight: 22,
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
    backgroundColor: Colors.border ?? "#2A2A3E",
  },
  btnRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    width: "100%",
    gap: Spacing.sm,
  },
  rtlRow: {
    flexDirection: "row-reverse",
  },
  skipBtn: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.sm,
  },
  skipTxt: {
    ...Typography.body,
    color: Colors.muted ?? "#6B6B8A",
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: Colors.border ?? "#2A2A3E",
    alignItems: "center",
    justifyContent: "center",
  },
  backBtnTxt: {
    color: Colors.text ?? "#FFFFFF",
    fontSize: 18,
    fontWeight: "600",
  },
  nextBtn: {
    flex: 1,
    paddingVertical: Spacing.md,
    borderRadius: BorderRadius.md ?? 12,
    alignItems: "center",
    justifyContent: "center",
  },
  nextTxt: {
    ...Typography.body,
    color: "#FFFFFF",
    fontWeight: "700",
  },
  rtl: {
    textAlign: "right",
    writingDirection: "rtl",
  },
});
