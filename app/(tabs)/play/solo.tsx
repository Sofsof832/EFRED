import React, { useState, useEffect, useRef } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  Animated,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import { safeImpact, safeNotification } from "../../../lib/haptics";
import { playSound } from "../../../lib/sound";
import { Colors, Spacing, Typography, BorderRadius } from "../../../constants/design";
import { useLangStore, useAuthStore, useProgressStore, comboMultiplierForStreak } from "../../../store";
import { translations, LANGS, type Lang } from "../../../lib/i18n";
import { flexRow } from "../../../lib/rtl";
import { useAccentColor } from "../../../lib/useAccentColor";
import { ComboBadge } from "../../../components/ComboBadge";

// Wrap once at module level
const AnimatedTouchable = Animated.createAnimatedComponent(TouchableOpacity);

// ── Types ──────────────────────────────────────────────────────
type Phase = "style" | "answering" | "voting" | "results";
type Style = "funny" | "honest" | "brave" | "empathy";

interface Answer {
  id: number;
  text: string;
  style: Style;
  votes: number;
  isOwn?: boolean;
}

// ── Static content ─────────────────────────────────────────────
const STYLE_META: { key: Style; emoji: string; color: string }[] = [
  { key: "funny",   emoji: "😂", color: Colors.amber  },
  { key: "honest",  emoji: "💙", color: "#0F766E" },
  { key: "brave",   emoji: "🔥", color: Colors.red    },
  { key: "empathy", emoji: "🤝", color: Colors.accent },
];

const SEED_ANSWERS: Record<Lang, Omit<Answer, "id">[]> = {
  DE: [
    { text: "Ich würde endlich aufhören, Dinge zu bereuen, die ich nie gelernt habe 😂", style: "funny",   votes: 18 },
    { text: "Ich würde alles noch einmal mit frischen Augen sehen — das klingt befreiend.", style: "honest",  votes: 12 },
    { text: "Ich würde trotzdem weitermachen. Der Körper erinnert sich an alles.",         style: "brave",   votes: 9  },
    { text: "Ich würde meine Familie bitten, mir zu helfen, mich neu zu entdecken.",       style: "empathy", votes: 15 },
    { text: "Ich würde mir alle meine Notizen nochmal durchlesen und so tun als wär's neu.", style: "funny", votes: 7 },
  ],
  AR: [
    { text: "سأتوقف عن الندم على أشياء لم أتعلمها أصلاً 😂",          style: "funny",   votes: 18 },
    { text: "سأرى كل شيء من جديد بعيون نقية — هذا يبدو محرراً.",       style: "honest",  votes: 12 },
    { text: "سأكمل على أي حال. الجسم يتذكر كل شيء.",                   style: "brave",   votes: 9  },
    { text: "سأطلب من عائلتي مساعدتي في اكتشاف نفسي من جديد.",         style: "empathy", votes: 15 },
    { text: "سأقرأ كل ملاحظاتي مرة أخرى وأتظاهر أنها جديدة.",          style: "funny",   votes: 7  },
  ],
  EN: [
    { text: "I'd finally stop regretting things I never learned anyway 😂",              style: "funny",   votes: 18 },
    { text: "I'd see everything with fresh eyes again — that actually sounds freeing.",   style: "honest",  votes: 12 },
    { text: "I'd keep going. The body remembers what the mind forgets.",                 style: "brave",   votes: 9  },
    { text: "I'd ask my family to help me rediscover who I am.",                         style: "empathy", votes: 15 },
    { text: "I'd re-read all my notes and pretend they're brand new.",                   style: "funny",   votes: 7  },
  ],
};

const ANSWER_TIME = 45;

// ── Component ──────────────────────────────────────────────────
export default function SoloScreen() {
  const insets = useSafeAreaInsets();
  const { lang, setLang } = useLangStore();
  const t = translations[lang];
  const { addAnswerToHistory, updateLatestAnswer } = useAuthStore();
  const { winStreak, recordRoundResult, setPendingWin } = useProgressStore();

  const [phase,    setPhase]    = useState<Phase>("style");
  const [style,    setStyle]    = useState<Style | null>(null);
  const [input,    setInput]    = useState("");
  const [timeLeft, setTimeLeft] = useState(ANSWER_TIME);
  const [answers,  setAnswers]  = useState<Answer[]>(
    SEED_ANSWERS[lang].map((a, i) => ({ ...a, id: i }))
  );
  const [voted,    setVoted]    = useState<number | null>(null);
  const [xpShown,  setXpShown]  = useState(false);

  const timerRef    = useRef<ReturnType<typeof setInterval> | null>(null);
  const progressAnim = useRef(new Animated.Value(1)).current;
  const xpAnim       = useRef(new Animated.Value(0)).current;
  const xpSlide      = useRef(new Animated.Value(30)).current;
  const fadeAnim     = useRef(new Animated.Value(1)).current;
  const urgencyAnim  = useRef(new Animated.Value(0)).current; // red overlay on timer bar

  // ── Task 3: urgency animation values ──────────────────────────
  // Native driver (borderWidth itself is not natively animatable, so we
  // fade the opacity of a static-border overlay instead)
  const cardBorderAnim  = useRef(new Animated.Value(0)).current;
  // native driver (transform, opacity)
  const cardScaleAnim   = useRef(new Animated.Value(1)).current;
  const edgeGlowOpacity = useRef(new Animated.Value(0)).current;
  const timerNumScale   = useRef(new Animated.Value(1)).current;
  const charShakeAnim   = useRef(new Animated.Value(0)).current;
  const flashAnim       = useRef(new Animated.Value(0)).current;

  // Loop refs so we can stop them
  const cardBorderLoopRef = useRef<Animated.CompositeAnimation | null>(null);
  const cardScaleLoopRef  = useRef<Animated.CompositeAnimation | null>(null);

  // Stale closure fixes for timer callback
  const inputRef       = useRef("");
  const styleRef       = useRef<Style | null>(null);
  const lastCharLenRef = useRef(0);

  // Per-chip scale refs for style selection pulse (native driver)
  const chipScales = useRef<Record<Style, Animated.Value>>({
    funny:   new Animated.Value(1),
    honest:  new Animated.Value(1),
    brave:   new Animated.Value(1),
    empathy: new Animated.Value(1),
  }).current;

  // ── Emotional color theming (JS driver) ──
  const { accentColor, tintBgColor, tintOpacity } = useAccentColor(style);
  // Plain (non-Animated) equivalent of accentColor's current target, for
  // shadow-carrying wrapper Views below — shadowColor can never bind to
  // accentColor directly: it's a shared AnimatedNode, and cardBorderAnim's
  // opacity animation elsewhere uses useNativeDriver:true, which
  // force-nativizes that shared node; shadow properties aren't on the
  // native driver's whitelist, so any shadowColor: accentColor binding
  // anywhere crashes ("Style property 'shadowColor' is not supported by
  // native animated module"). STYLE_META's colors are the exact same hex
  // values as useAccentColor's COLOR_RANGE.
  const accentColorHex = STYLE_META.find((s) => s.key === style)?.color ?? Colors.accent;

  const isRtl    = lang === "AR";
  const winner   = [...answers].sort((a, b) => b.votes - a.votes)[0];
  const isUrgent = timeLeft <= 10 && timeLeft > 0;
  const ownAnswer = answers.find((a) => a.isOwn);
  const nearMissMargin = ownAnswer && winner && winner.id !== ownAnswer.id
    ? winner.votes - ownAnswer.votes
    : null;

  // ── Sync refs to avoid stale closures in timer callback ───────
  useEffect(() => { inputRef.current = input; }, [input]);
  useEffect(() => { styleRef.current = style; }, [style]);

  // ── Chip pulse: instant scale-up then spring back ──
  const pulseChip = (key: Style) => {
    chipScales[key].setValue(1.08);
    Animated.spring(chipScales[key], {
      toValue: 1,
      useNativeDriver: true,
      bounciness: 10,
      speed: 14,
    }).start();
  };

  // ── Timer urgency bar overlay ──────────────────────────────────
  useEffect(() => {
    Animated.timing(urgencyAnim, {
      toValue: isUrgent ? 1 : 0,
      duration: 400,
      useNativeDriver: true,
    }).start();
  }, [isUrgent]);

  // ── PULSE: card border + scale loop when urgent ────────────────
  useEffect(() => {
    if (isUrgent) {
      cardBorderLoopRef.current = Animated.loop(Animated.sequence([
        Animated.timing(cardBorderAnim, { toValue: 1, duration: 300, useNativeDriver: true }),
        Animated.timing(cardBorderAnim, { toValue: 0, duration: 300, useNativeDriver: true }),
      ]));
      cardBorderLoopRef.current.start();
      cardScaleLoopRef.current = Animated.loop(Animated.sequence([
        Animated.timing(cardScaleAnim, { toValue: 1.015, duration: 300, useNativeDriver: true }),
        Animated.timing(cardScaleAnim, { toValue: 1.0,   duration: 300, useNativeDriver: true }),
      ]));
      cardScaleLoopRef.current.start();
    } else {
      cardBorderLoopRef.current?.stop();
      cardScaleLoopRef.current?.stop();
      cardBorderLoopRef.current = null;
      cardScaleLoopRef.current = null;
      cardBorderAnim.setValue(0);
      cardScaleAnim.setValue(1);
    }
  }, [isUrgent]);

  // ── EDGE GLOW: intensity based on timeLeft ────────────────────
  useEffect(() => {
    const target = timeLeft <= 5 && timeLeft > 0 ? 0.7
                 : timeLeft <= 10 && timeLeft > 0 ? 0.4
                 : 0;
    Animated.timing(edgeGlowOpacity, { toValue: target, duration: 400, useNativeDriver: true }).start();
  }, [timeLeft]);

  // ── HEARTBEAT: timer number pulse per second when urgent ───────
  useEffect(() => {
    if (!isUrgent) return;
    timerNumScale.setValue(1.2);
    Animated.spring(timerNumScale, {
      toValue: 1,
      useNativeDriver: true,
      bounciness: 4,
      speed: 24,
    }).start();
  }, [timeLeft]);

  // ── CHAR COUNTER: color change + shake at limit ────────────────
  useEffect(() => {
    if (input.length === 80 && lastCharLenRef.current < 80) {
      charShakeAnim.setValue(0);
      Animated.sequence([
        Animated.timing(charShakeAnim, { toValue: 3,  duration: 50, useNativeDriver: true }),
        Animated.timing(charShakeAnim, { toValue: -3, duration: 50, useNativeDriver: true }),
        Animated.timing(charShakeAnim, { toValue: 3,  duration: 50, useNativeDriver: true }),
        Animated.timing(charShakeAnim, { toValue: -3, duration: 50, useNativeDriver: true }),
        Animated.timing(charShakeAnim, { toValue: 3,  duration: 50, useNativeDriver: true }),
        Animated.timing(charShakeAnim, { toValue: -3, duration: 50, useNativeDriver: true }),
        Animated.timing(charShakeAnim, { toValue: 0,  duration: 50, useNativeDriver: true }),
      ]).start();
    }
    lastCharLenRef.current = input.length;
  }, [input]);

  const charCountColor =
    input.length >= 75 ? Colors.red :
    input.length >= 60 ? Colors.amber :
    Colors.muted;

  // ── Stop loops + fade edge glow ───────────────────────────────
  const stopLoops = () => {
    cardBorderLoopRef.current?.stop();
    cardScaleLoopRef.current?.stop();
    cardBorderLoopRef.current = null;
    cardScaleLoopRef.current = null;
    cardBorderAnim.setValue(0);
    cardScaleAnim.setValue(1);
  };

  // ── Timer ─────────────────────────────────────────────────────
  const startTimer = () => {
    setTimeLeft(ANSWER_TIME);
    progressAnim.setValue(1);
    urgencyAnim.setValue(0);
    Animated.timing(progressAnim, {
      toValue: 0,
      duration: ANSWER_TIME * 1000,
      useNativeDriver: false,
    }).start();
    timerRef.current = setInterval(() => {
      setTimeLeft((t) => {
        if (t <= 1) { clearInterval(timerRef.current!); handleTimeUp(); return 0; }
        const next = t - 1;
        if (next <= 5 && next > 0) { safeImpact(Haptics.ImpactFeedbackStyle.Light); playSound("tick"); }
        return next;
      });
    }, 1000);
  };

  const stopTimer = () => {
    if (timerRef.current) clearInterval(timerRef.current);
    progressAnim.stopAnimation();
    stopLoops();
    Animated.timing(edgeGlowOpacity, { toValue: 0, duration: 300, useNativeDriver: true }).start();
  };

  // ── TIME UP: flash then transition ────────────────────────────
  const handleTimeUp = () => {
    stopLoops();
    progressAnim.stopAnimation();
    Animated.timing(edgeGlowOpacity, { toValue: 0, duration: 300, useNativeDriver: true }).start();
    Animated.sequence([
      Animated.timing(flashAnim, { toValue: 0.15, duration: 200, useNativeDriver: true }),
      Animated.timing(flashAnim, { toValue: 0,    duration: 200, useNativeDriver: true }),
    ]).start(() => {
      const currentInput = inputRef.current;
      const currentStyle = styleRef.current;
      if (currentInput.trim()) {
        const newAnswer: Answer = {
          id: Date.now(),
          text: currentInput.trim(),
          style: currentStyle ?? "honest",
          votes: 0,
          isOwn: true,
        };
        setAnswers((prev) => [newAnswer, ...prev]);
        setInput("");
        addAnswerToHistory({
          question: t.solo.question,
          answer: newAnswer.text,
          style: newAnswer.style,
          xp: 10,
          date: new Date().toISOString(),
          won: false,
        });
      }
      setPhase("voting");
    });
  };

  useEffect(() => () => stopTimer(), []);

  // ── Reset when global lang changes ────────────────────────────
  useEffect(() => {
    stopTimer();
    setPhase("style");
    setStyle(null);
    setInput("");
    setTimeLeft(ANSWER_TIME);
    setVoted(null);
    setXpShown(false);
    setAnswers(SEED_ANSWERS[lang].map((a, i) => ({ ...a, id: i })));
    progressAnim.setValue(1);
    xpAnim.setValue(0);
    xpSlide.setValue(30);
    urgencyAnim.setValue(0);
    edgeGlowOpacity.setValue(0);
    timerNumScale.setValue(1);
    charShakeAnim.setValue(0);
    flashAnim.setValue(0);
    lastCharLenRef.current = 0;
  }, [lang]);

  // ── Lang switch ───────────────────────────────────────────────
  const switchLang = (l: Lang) => {
    if (l === lang) return;
    stopTimer();
    Animated.sequence([
      Animated.timing(fadeAnim, { toValue: 0, duration: 100, useNativeDriver: true }),
      Animated.timing(fadeAnim, { toValue: 1, duration: 200, useNativeDriver: true }),
    ]).start();
    setLang(l);
  };

  // ── Style select → pulse → start timer ───────────────────────
  const handleStyleSelect = (s: Style) => {
    safeImpact(Haptics.ImpactFeedbackStyle.Light);
    pulseChip(s);
    setStyle(s);
    setPhase("answering");
    startTimer();
  };

  // ── Submit ────────────────────────────────────────────────────
  const submitAnswer = () => {
    if (!input.trim() && !style) return;
    safeImpact(Haptics.ImpactFeedbackStyle.Medium);
    playSound("submit");
    stopTimer();
    const newAnswer: Answer = {
      id: Date.now(),
      text: input.trim() || t.common.noAnswer,
      style: style ?? "honest",
      votes: 0,
      isOwn: true,
    };
    setAnswers((prev) => [newAnswer, ...prev]);
    setInput("");
    setPhase("voting");
    addAnswerToHistory({
      question: t.solo.question,
      answer: newAnswer.text,
      style: newAnswer.style,
      xp: 10,
      date: new Date().toISOString(),
      won: false,
    });
  };

  // ── Vote ──────────────────────────────────────────────────────
  const handleVote = (id: number) => {
    if (voted !== null) return;
    safeImpact(Haptics.ImpactFeedbackStyle.Medium);
    playSound("vote");
    setVoted(id);
    const updated = [...answers]
      .map((a) => (a.id === id ? { ...a, votes: a.votes + 1 } : a))
      .sort((a, b) => b.votes - a.votes);
    setAnswers(updated);
    const won = !!updated[0]?.isOwn;
    const { streak } = recordRoundResult(won);
    const comboMult = comboMultiplierForStreak(streak);
    updateLatestAnswer({ xpDelta: 25 + (won ? Math.round(100 * comboMult) : 0), won });
    setTimeout(() => {
      if (won) {
        safeNotification(Haptics.NotificationFeedbackType.Success);
        playSound("win");
        setPendingWin(true);
      }
      setPhase("results");
      animateXP();
    }, 800);
  };

  const animateXP = () => {
    setXpShown(true);
    Animated.parallel([
      Animated.timing(xpAnim,  { toValue: 1, duration: 500, useNativeDriver: true }),
      Animated.timing(xpSlide, { toValue: 0, duration: 400, useNativeDriver: true }),
    ]).start();
  };

  // ── Reset ─────────────────────────────────────────────────────
  const handleReset = () => {
    stopTimer();
    setPhase("style");
    setStyle(null);
    setInput("");
    setTimeLeft(ANSWER_TIME);
    setVoted(null);
    setXpShown(false);
    setAnswers(SEED_ANSWERS[lang].map((a, i) => ({ ...a, id: i })));
    progressAnim.setValue(1);
    xpAnim.setValue(0);
    xpSlide.setValue(30);
    urgencyAnim.setValue(0);
    edgeGlowOpacity.setValue(0);
    timerNumScale.setValue(1);
    charShakeAnim.setValue(0);
    flashAnim.setValue(0);
    lastCharLenRef.current = 0;
  };

  return (
    <View style={styles.root}>
      {/* ── Full-screen atmosphere tint (behind everything) ── */}
      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFillObject, { backgroundColor: tintBgColor, opacity: tintOpacity }]}
      />

      <ComboBadge streak={winStreak} label={t.common.comboBadge(winStreak)} top={insets.top + 8} isRtl={isRtl} />

      {/* ── Main content ─────────────────────────────────── */}
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <ScrollView
          contentContainerStyle={[styles.content, { paddingTop: insets.top + 12 }]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {/* ── Top bar ─────────────────────────────────────── */}
          <View style={[styles.topBar, flexRow(isRtl)]}>
            <Text style={styles.wordmark}>Solo</Text>
            <View style={styles.langPill}>
              {LANGS.map((l) => (
                <TouchableOpacity key={l} onPress={() => switchLang(l)} activeOpacity={0.7}>
                  <Animated.View style={[
                    styles.langBtn,
                    lang === l ? { backgroundColor: accentColor } : null,
                  ]}>
                    <Text style={[styles.langTxt, lang === l && styles.langTxtOn]}>{l}</Text>
                  </Animated.View>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          <Animated.View style={{ opacity: fadeAnim }}>

            {/* ── Question card ─────────────────────────────── */}
            {/* Outer: native scale (transform only) */}
            <Animated.View style={{ transform: [{ scale: cardScaleAnim }], marginBottom: Spacing.lg }}>
              {/* Shadow lives on a plain View, never on an Animated.View —
                  see the accentColorHex comment above for why. Must NOT have
                  overflow:hidden (that clips the shadow) and needs a matching
                  backgroundColor + borderRadius so iOS still casts a proper
                  rounded shadow instead of a hard-edged square. */}
              <View style={[styles.questionCardShadow, { backgroundColor: Colors.surface, shadowColor: accentColorHex }]}>
                {/* Inner: animated borderColor (color IS natively animatable; borderWidth is not) */}
                <Animated.View style={[
                  styles.questionCard,
                  { marginBottom: 0, borderColor: accentColor },
                ]}>
                  {/* Animated accent bar */}
                  <Animated.View style={[styles.accentBar, { backgroundColor: accentColor }]} />
                  {/* Urgency pulse: fixed-width border overlay, opacity-animated.
                      accentColorHex, NOT accentColor: this view's opacity is
                      native-driven (cardBorderAnim), and any JS-driven
                      Animated.Value (accentColor, via colorIndex) sharing a style
                      object with a native-driven one gets silently force-nativized
                      the moment the native side starts — the next JS-driven
                      Animated.timing on that shared node then crashes with
                      "Attempting to run JS driven animation on animated node that
                      has been moved to native earlier". Same rule as the
                      accentColorHex/shadowColor comment above. */}
                  <Animated.View pointerEvents="none" style={[
                    styles.cardBorderPulse,
                    { borderColor: accentColorHex, opacity: cardBorderAnim },
                  ]} />
                  <Text style={[styles.qLabel, isRtl && styles.rtl]}>{t.solo.roundLabel}</Text>
                  <Text style={[styles.qText, isRtl && styles.rtl]}>{t.solo.question}</Text>
                </Animated.View>
              </View>
            </Animated.View>

            {/* ── Timer bar (answering phase) ───────────────── */}
            {phase === "answering" && (
              <View style={[styles.timerRow, flexRow(isRtl)]}>
                <View style={[styles.timerTrack, isRtl && { transform: [{ scaleX: -1 }] }]}>
                  {/* Base: accent-colored fill */}
                  <Animated.View style={[styles.timerFill, {
                    width: progressAnim.interpolate({ inputRange: [0, 1], outputRange: ["0%", "100%"] }),
                    backgroundColor: accentColor,
                  }]} />
                  {/* Urgency: red overlay fades in when time ≤ 10s. Width
                      (progressAnim, JS-driven — width isn't natively
                      animatable) and opacity (urgencyAnim, native-driven)
                      must never share one style object — same rule as the
                      accentColorHex/cardBorderPulse comments above: a
                      native-driven sibling force-nativizes the whole style
                      object, including progressAnim, which then crashes on
                      its next JS-driven .start(). Split into an outer
                      JS-width wrapper and an inner native-opacity fill. */}
                  <Animated.View style={[
                    styles.timerFill,
                    { width: progressAnim.interpolate({ inputRange: [0, 1], outputRange: ["0%", "100%"] }) },
                  ]}>
                    <Animated.View
                      pointerEvents="none"
                      style={[StyleSheet.absoluteFillObject, { backgroundColor: Colors.red, opacity: urgencyAnim }]}
                    />
                  </Animated.View>
                </View>
                {/* HEARTBEAT: timer number scales per second when urgent */}
                <Animated.Text style={[
                  styles.timerNum,
                  {
                    color: isUrgent ? Colors.red : Colors.text,
                    transform: [{ scale: timerNumScale }],
                  },
                ]}>
                  {timeLeft}s
                </Animated.Text>
              </View>
            )}

            {/* ═══════════════════════════════════════════════
                PHASE: STYLE PICKER
            ═══════════════════════════════════════════════ */}
            {phase === "style" && (
              <View>
                <Text style={[styles.sectionLabel, isRtl && styles.rtl]}>
                  {t.common.chooseStyle}
                </Text>
                <View style={styles.styleGrid}>
                  {STYLE_META.map(({ key, emoji, color }) => (
                    <Animated.View
                      key={key}
                      style={[styles.styleCardWrap, { transform: [{ scale: chipScales[key] }] }]}
                    >
                      <TouchableOpacity
                        style={[styles.styleCard, { borderColor: color + "55" }]}
                        onPress={() => handleStyleSelect(key)}
                        activeOpacity={1}
                      >
                        <View style={[styles.styleIconWrap, { backgroundColor: color + "22" }]}>
                          <Text style={styles.styleIcon}>{emoji}</Text>
                        </View>
                        <Text style={[styles.styleCardLabel, { color: Colors.text }]}>{t.common.styles[key]}</Text>
                        <Text style={[styles.styleCardSub, { color: Colors.muted }]}>{t.solo.timer45}</Text>
                      </TouchableOpacity>
                    </Animated.View>
                  ))}
                </View>
              </View>
            )}

            {/* ═══════════════════════════════════════════════
                PHASE: ANSWERING
            ═══════════════════════════════════════════════ */}
            {phase === "answering" && (
              <View>
                {style && (() => {
                  const m = STYLE_META.find((s) => s.key === style)!;
                  return (
                    <View style={[styles.activeBadge, { borderColor: m.color, backgroundColor: m.color + "18" }]}>
                      <Text style={styles.activeBadgeEmoji}>{m.emoji}</Text>
                      <Text style={[styles.activeBadgeTxt, { color: m.color }]}>{t.common.styles[style]}</Text>
                      <TouchableOpacity onPress={() => {
                        stopTimer();
                        setPhase("style");
                        setStyle(null);
                        setInput("");
                        progressAnim.setValue(1);
                        urgencyAnim.setValue(0);
                      }}>
                        <Text style={styles.changeTxt}>{t.solo.changeStyle}</Text>
                      </TouchableOpacity>
                    </View>
                  );
                })()}

                <View style={styles.inputWrap}>
                  <TextInput
                    style={[styles.input, isRtl && styles.rtl]}
                    placeholder={t.solo.placeholder}
                    placeholderTextColor={Colors.muted}
                    value={input}
                    onChangeText={(text) => setInput(text.slice(0, 80))}
                    multiline
                    maxLength={80}
                    textAlignVertical="top"
                    autoFocus
                  />
                  {/* CHAR COUNTER: color + shake animation */}
                  <Animated.View style={{ transform: [{ translateX: charShakeAnim }] }}>
                    <Text style={[styles.charCount, { color: charCountColor }]}>
                      {input.length}/80
                    </Text>
                  </Animated.View>
                </View>

                {/* Submit — animated background; shadow on a plain wrapper
                    (see accentColorHex comment above) */}
                <View style={[
                  styles.submitBtnShadow,
                  { backgroundColor: accentColorHex },
                  !input.trim() && styles.submitBtnShadowOff,
                ]}>
                  <AnimatedTouchable
                    style={[
                      styles.submitBtn,
                      { backgroundColor: accentColor },
                      !input.trim() && styles.submitBtnOff,
                    ]}
                    onPress={submitAnswer}
                    activeOpacity={0.85}
                    disabled={!input.trim()}
                  >
                    <Text style={styles.submitTxt}>{t.solo.submit}</Text>
                  </AnimatedTouchable>
                </View>
              </View>
            )}

            {/* ═══════════════════════════════════════════════
                PHASE: VOTING
            ═══════════════════════════════════════════════ */}
            {phase === "voting" && (
              <View>
                <Text style={[styles.sectionLabel, isRtl && styles.rtl]}>
                  {t.common.voteForBest}
                </Text>
                {answers.map((a) => {
                  const m = STYLE_META.find((s) => s.key === a.style)!;
                  const isVoted = voted === a.id;
                  return (
                    <TouchableOpacity
                      key={a.id}
                      style={[
                        styles.answerCard,
                        a.isOwn && styles.answerCardOwn,
                        isVoted && styles.answerCardVoted,
                      ]}
                      onPress={() => !a.isOwn && handleVote(a.id)}
                      activeOpacity={a.isOwn || voted !== null ? 1 : 0.75}
                      disabled={!!a.isOwn || voted !== null}
                    >
                      <View style={[styles.answerTop, flexRow(isRtl)]}>
                        <View style={[styles.styleBadge, { backgroundColor: m.color + "22" }]}>
                          <Text style={styles.styleBadgeEmoji}>{m.emoji}</Text>
                          <Text style={[styles.styleBadgeTxt, { color: m.color }]}>{t.common.styles[a.style]}</Text>
                        </View>
                        {a.isOwn
                          ? <Text style={styles.ownTag}>{t.common.ownTag}</Text>
                          : <Text style={[styles.voteHint, voted !== null && styles.voteHintHidden]}>
                              {t.common.voteHint}
                            </Text>
                        }
                      </View>
                      <Text style={[styles.answerTxt, isRtl && styles.rtl]}>{a.text}</Text>
                      {isVoted && <Text style={styles.votedMark}>❤️ {t.common.yourPick}</Text>}
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}

            {/* ═══════════════════════════════════════════════
                PHASE: RESULTS
            ═══════════════════════════════════════════════ */}
            {phase === "results" && (
              <View>
                {xpShown && (
                  // Shadow on a plain wrapper; the Animated.View only carries
                  // opacity/transform (see accentColorHex comment above).
                  <Animated.View style={{ opacity: xpAnim, transform: [{ translateY: xpSlide }] }}>
                    <View style={styles.xpBadge}>
                      <Text style={styles.xpText}>+100 XP</Text>
                    </View>
                  </Animated.View>
                )}

                <Text style={[styles.sectionLabel, isRtl && styles.rtl]}>{t.solo.bestAnswer}</Text>
                {winner && (
                  <View style={styles.winnerCard}>
                    <View style={styles.winnerGlow} />
                    {(() => {
                      const m = STYLE_META.find((s) => s.key === winner.style)!;
                      return (
                        <>
                          <View style={[styles.styleBadge, { backgroundColor: m.color + "22", marginBottom: Spacing.sm }]}>
                            <Text style={styles.styleBadgeEmoji}>{m.emoji}</Text>
                            <Text style={[styles.styleBadgeTxt, { color: m.color }]}>{t.common.styles[winner.style]}</Text>
                          </View>
                          <Text style={[styles.winnerTxt, isRtl && styles.rtl]}>{winner.text}</Text>
                          <Text style={styles.winnerVotes}>❤️ {winner.votes} {t.solo.votes}</Text>
                        </>
                      );
                    })()}
                  </View>
                )}

                {nearMissMargin !== null && nearMissMargin >= 1 && nearMissMargin <= 3 && (
                  <View style={styles.nearMissBadge}>
                    <Text style={[styles.nearMissTxt, isRtl && styles.rtl]}>{t.common.nearMiss(nearMissMargin)}</Text>
                  </View>
                )}

                <Text style={[styles.sectionLabel, { marginTop: Spacing.lg }, isRtl && styles.rtl]}>
                  {t.solo.allResults}
                </Text>
                {[...answers].sort((a, b) => b.votes - a.votes).map((a, i) => {
                  const m = STYLE_META.find((s) => s.key === a.style)!;
                  const total = answers.reduce((sum, x) => sum + x.votes, 0);
                  const pct = total > 0 ? Math.round((a.votes / total) * 100) : 0;
                  return (
                    <View key={a.id} style={[styles.resultRow, flexRow(isRtl), a.isOwn && styles.answerCardOwn]}>
                      <Text style={styles.rank}>#{i + 1}</Text>
                      <View style={styles.resultBody}>
                        <View style={[styles.answerTop, flexRow(isRtl), { marginBottom: 4 }]}>
                          <View style={[styles.styleBadge, { backgroundColor: m.color + "22" }]}>
                            <Text style={styles.styleBadgeEmoji}>{m.emoji}</Text>
                            <Text style={[styles.styleBadgeTxt, { color: m.color }]}>{t.common.styles[a.style]}</Text>
                          </View>
                          {a.isOwn && <Text style={styles.ownTag}>{t.common.ownTag}</Text>}
                        </View>
                        <Text style={[styles.answerTxt, isRtl && styles.rtl]}>{a.text}</Text>
                        <View style={[styles.resultBarRow, flexRow(isRtl)]}>
                          <View style={[styles.resultTrack, isRtl && { transform: [{ scaleX: -1 }] }]}>
                            <View style={[styles.resultFill, { width: `${pct}%`, backgroundColor: m.color }]} />
                          </View>
                          <Text style={[styles.resultPct, { color: m.color }]}>{pct}%</Text>
                        </View>
                      </View>
                    </View>
                  );
                })}

                <View style={styles.playAgainWrap}>
                  {/* Shadow on a plain wrapper — see accentColorHex comment above */}
                  <View style={[styles.playAgainBtnShadow, { backgroundColor: accentColorHex }]}>
                    <AnimatedTouchable
                      style={[styles.playAgainBtn, { backgroundColor: accentColor }]}
                      onPress={handleReset}
                      activeOpacity={0.85}
                    >
                      <Text style={styles.playAgainTxt}>{t.solo.playAgain}</Text>
                    </AnimatedTouchable>
                  </View>
                </View>
              </View>
            )}

          </Animated.View>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* ── EDGE GLOW: 3px screen-edge strips (on top of content) ── */}
      {/* accentColorHex, not accentColor — opacity here is native-driven
          (edgeGlowOpacity), see the cardBorderPulse comment above. */}
      <Animated.View pointerEvents="none" style={[styles.edgeTop,    { backgroundColor: accentColorHex, opacity: edgeGlowOpacity }]} />
      <Animated.View pointerEvents="none" style={[styles.edgeBottom, { backgroundColor: accentColorHex, opacity: edgeGlowOpacity }]} />
      <Animated.View pointerEvents="none" style={[styles.edgeLeft,   { backgroundColor: accentColorHex, opacity: edgeGlowOpacity }]} />
      <Animated.View pointerEvents="none" style={[styles.edgeRight,  { backgroundColor: accentColorHex, opacity: edgeGlowOpacity }]} />

      {/* ── TIME UP: white flash (topmost) ─────────────────── */}
      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFillObject, { backgroundColor: "#fff", opacity: flashAnim }]}
      />
    </View>
  );
}

// ── Styles ─────────────────────────────────────────────────────
const styles = StyleSheet.create({
  root:    { flex: 1, backgroundColor: Colors.bg },
  content: { paddingHorizontal: Spacing.md, paddingBottom: 120 },

  topBar:    { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: Spacing.xl },
  wordmark:  { fontSize: 22, fontWeight: "800", color: Colors.text, letterSpacing: -0.5 },
  langPill:  { flexDirection: "row", backgroundColor: Colors.surface, borderRadius: BorderRadius.full, borderWidth: 1, borderColor: Colors.border, padding: 3, gap: 2 },
  langBtn:   { paddingHorizontal: 11, paddingVertical: 5, borderRadius: BorderRadius.full },
  langTxt:   { ...Typography.label, color: Colors.muted, fontWeight: "700" },
  langTxtOn: { color: "#fff" },

  questionCard: { backgroundColor: Colors.surface, borderRadius: BorderRadius.xl, padding: Spacing.lg, marginBottom: Spacing.lg, borderWidth: 1, borderColor: Colors.border, overflow: "hidden" },
  // Shadow wrapper for questionCard — kept separate (see the Animated.View
  // usage above) and deliberately has NO overflow:hidden, unlike
  // questionCard itself.
  questionCardShadow: { borderRadius: BorderRadius.xl, shadowOffset: { width: 0, height: 0 }, shadowRadius: 20, shadowOpacity: 0.2, elevation: 8 },
  cardBorderPulse: { ...StyleSheet.absoluteFillObject, borderRadius: BorderRadius.xl, borderWidth: 2.5 },
  accentBar:    { position: "absolute", top: 0, left: 0, right: 0, height: 3 },
  qLabel:       { ...Typography.label, color: Colors.accent, textTransform: "uppercase", letterSpacing: 1.5, marginBottom: Spacing.sm, marginTop: 2 },
  qText:        { fontSize: 20, fontWeight: "700", color: Colors.text, lineHeight: 28, letterSpacing: -0.2 },

  timerRow:   { flexDirection: "row", alignItems: "center", gap: Spacing.sm, marginBottom: Spacing.md },
  timerTrack: { flex: 1, height: 10, backgroundColor: Colors.border, borderRadius: BorderRadius.full, overflow: "hidden", position: "relative" },
  timerFill:  { position: "absolute", top: 0, left: 0, bottom: 0, borderRadius: BorderRadius.full },
  timerNum:   { fontSize: 16, fontWeight: "900", minWidth: 36, textAlign: "right" },

  sectionLabel: { ...Typography.label, color: Colors.muted, textTransform: "uppercase", letterSpacing: 1.2, marginBottom: Spacing.sm },
  styleGrid:    { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: Spacing.md },
  styleCardWrap:{ width: "47.5%" },
  styleCard:    { backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, paddingVertical: 12, paddingHorizontal: 12, alignItems: "center", borderWidth: 1, borderColor: Colors.border, gap: 4 },
  styleIconWrap:{ width: 36, height: 36, borderRadius: BorderRadius.full, justifyContent: "center", alignItems: "center" },
  styleIcon:    { fontSize: 20 },
  styleCardLabel: { ...Typography.body, fontWeight: "700" },
  styleCardSub:   { ...Typography.caption },

  activeBadge:      { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: BorderRadius.full, paddingHorizontal: 14, paddingVertical: 6, borderWidth: 1, marginBottom: Spacing.md, alignSelf: "flex-start" },
  activeBadgeEmoji: { fontSize: 16 },
  activeBadgeTxt:   { ...Typography.body, fontWeight: "600" },
  changeTxt:        { ...Typography.caption, color: Colors.muted, marginLeft: 4 },

  inputWrap: { backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, borderWidth: 1, borderColor: Colors.border, padding: Spacing.md, marginBottom: Spacing.sm },
  input:     { ...Typography.body, color: Colors.text, minHeight: 80, textAlignVertical: "top" },
  charCount: { ...Typography.caption, textAlign: "right", marginTop: 6 },

  submitBtn: {
    borderRadius: BorderRadius.lg,
    paddingVertical: 15,
    alignItems: "center",
  },
  submitBtnOff: { opacity: 0.35 },
  // Shadow wrapper for submitBtn — see the Animated.View usage above for why
  // this can't live on the AnimatedTouchable itself.
  submitBtnShadow: { borderRadius: BorderRadius.lg, marginBottom: Spacing.lg, shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.35, shadowRadius: 14, elevation: 6 },
  submitBtnShadowOff: { shadowOpacity: 0 },
  submitTxt:    { ...Typography.button, color: "#fff", fontSize: 16 },

  answerCard:      { backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, padding: Spacing.md, marginBottom: Spacing.sm, borderWidth: 1, borderColor: Colors.border, gap: Spacing.sm },
  answerCardOwn:   { borderColor: Colors.accent, backgroundColor: "rgba(109,40,217,0.08)" },
  answerCardVoted: { borderColor: "#BE185D", backgroundColor: "rgba(190,24,93,0.07)" },
  answerTop:       { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  styleBadge:      { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: BorderRadius.full, paddingHorizontal: 10, paddingVertical: 4 },
  styleBadgeEmoji: { fontSize: 13 },
  styleBadgeTxt:   { ...Typography.caption, fontWeight: "600" },
  ownTag:          { ...Typography.caption, color: Colors.accent, fontWeight: "700" },
  voteHint:        { ...Typography.caption, color: Colors.muted },
  voteHintHidden:  { opacity: 0 },
  answerTxt:       { ...Typography.body, color: Colors.text, lineHeight: 22 },
  votedMark:       { ...Typography.caption, color: "#BE185D", fontWeight: "600" },

  xpBadge: { alignSelf: "center", backgroundColor: Colors.accent, borderRadius: BorderRadius.full, paddingHorizontal: 24, paddingVertical: 10, marginBottom: Spacing.lg, shadowColor: Colors.accent, shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.5, shadowRadius: 16, elevation: 8 },
  xpText:  { fontSize: 22, fontWeight: "900", color: "#fff", letterSpacing: -0.5 },

  winnerCard: { backgroundColor: Colors.surface, borderRadius: BorderRadius.xl, padding: Spacing.lg, borderWidth: 1, borderColor: Colors.amber, marginBottom: Spacing.lg, overflow: "hidden" },
  winnerGlow: { position: "absolute", top: 0, left: 0, right: 0, height: 3, backgroundColor: Colors.amber },
  winnerTxt:  { fontSize: 18, fontWeight: "700", color: Colors.text, lineHeight: 26, marginBottom: Spacing.sm },
  winnerVotes:{ ...Typography.caption, color: Colors.amber, fontWeight: "700" },

  nearMissBadge: { backgroundColor: Colors.amberDim, borderRadius: BorderRadius.lg, borderWidth: 1, borderColor: Colors.amber + "66", paddingVertical: 10, paddingHorizontal: Spacing.md, marginBottom: Spacing.sm },
  nearMissTxt:   { ...Typography.body, color: Colors.amber, fontWeight: "700", textAlign: "center" },

  resultRow:    { flexDirection: "row", alignItems: "flex-start", gap: Spacing.sm, backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, padding: Spacing.md, marginBottom: Spacing.sm, borderWidth: 1, borderColor: Colors.border },
  rank:         { ...Typography.h2, color: Colors.muted, width: 28 },
  resultBody:   { flex: 1 },
  resultBarRow: { flexDirection: "row", alignItems: "center", gap: Spacing.sm, marginTop: 6 },
  resultTrack:  { flex: 1, height: 4, backgroundColor: Colors.border, borderRadius: BorderRadius.full, overflow: "hidden" },
  resultFill:   { height: "100%", borderRadius: BorderRadius.full },
  resultPct:    { ...Typography.caption, fontWeight: "700", minWidth: 32, textAlign: "right" },

  playAgainWrap: { marginTop: Spacing.xl, borderTopWidth: 1, borderTopColor: Colors.border, paddingTop: Spacing.lg },
  playAgainBtn:  {
    borderRadius: BorderRadius.lg,
    paddingVertical: 16,
    alignItems: "center",
  },
  // Shadow wrapper for playAgainBtn — see the Animated.View usage above.
  playAgainBtnShadow: { borderRadius: BorderRadius.lg, shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.45, shadowRadius: 16, elevation: 8 },
  playAgainTxt: { ...Typography.button, color: "#fff", fontSize: 17, letterSpacing: 0.3 },

  // Edge glow strips
  edgeTop:    { position: "absolute", top: 0,    left: 0, right: 0,  height: 3 },
  edgeBottom: { position: "absolute", bottom: 0, left: 0, right: 0,  height: 3 },
  edgeLeft:   { position: "absolute", top: 0, bottom: 0, left: 0,    width: 3  },
  edgeRight:  { position: "absolute", top: 0, bottom: 0, right: 0,   width: 3  },

  rtl: { textAlign: "right", writingDirection: "rtl" },
});
