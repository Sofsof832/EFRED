# REVIEW 2 — app/(tabs)/index.tsx + app/(tabs)/play/solo.tsx

---

## app/(tabs)/index.tsx

```tsx
import React, { useState, useRef } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  TextInput,
  StyleSheet,
  Animated,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Colors, Spacing, Typography, BorderRadius } from "../../constants/design";

// ── Design tokens ──────────────────────────────────────────────
const D = {
  bg:      "#0A0A0F",
  surface: "#13131F",
  surfaceHigh: "#1A1A2E",
  border:  "#1E1E2E",
  text:    "#FFFFFF",
  muted:   "rgba(255,255,255,0.4)",
  sub:     "rgba(255,255,255,0.65)",
  accent:  "#6D28D9",
  accentDim: "rgba(109,40,217,0.18)",
};

// ── Types ──────────────────────────────────────────────────────
type Lang   = "DE" | "AR" | "EN";
type Phase  = "question" | "answers";
type Style  = "funny" | "honest" | "brave" | "empathy";

interface Answer {
  id: number;
  text: string;
  style: Style;
  votes: number;
  isOwn?: boolean;
}

// ── Static content ─────────────────────────────────────────────
const Q: Record<Lang, string> = {
  DE: "Was wäre wenn du dein Lebensziel heute erreichst?",
  AR: "ماذا لو حققت هدف حياتك اليوم؟",
  EN: "What if you achieved your life goal today?",
};

const LABEL: Record<Lang, string> = {
  DE: "Frage des Tages",
  AR: "سؤال اليوم",
  EN: "Question of the Day",
};

const PLACEHOLDER: Record<Lang, string> = {
  DE: "Deine Antwort… (max. 80 Zeichen)",
  AR: "إجابتك… (٨٠ حرفاً كحد أقصى)",
  EN: "Your answer… (max 80 characters)",
};

const CTA: Record<Lang, string> = {
  DE: "Antwort senden",
  AR: "إرسال الإجابة",
  EN: "Submit answer",
};

const WORLD_LABEL: Record<Lang, string> = {
  DE: "Weltstimmung heute",
  AR: "مزاج العالم اليوم",
  EN: "World mood today",
};

const EMOTION_LABELS: Record<Style, Record<Lang, string>> = {
  funny:   { DE: "Witzig",   AR: "مضحك",  EN: "Funny"   },
  honest:  { DE: "Ehrlich",  AR: "صادق",  EN: "Honest"  },
  brave:   { DE: "Mutig",    AR: "شجاع",  EN: "Brave"   },
  empathy: { DE: "Empathie", AR: "تعاطف", EN: "Empathy" },
};

const SEED_ANSWERS: Record<Lang, Omit<Answer, "id">[]> = {
  DE: [
    { text: "Ich würde sofort aufhören zu arbeiten und den Rest feiern 😂",  style: "funny",   votes: 14 },
    { text: "Ich würde merken, dass das Ziel gar nicht das war, was ich wollte.", style: "honest", votes: 9 },
    { text: "Ich würde mir direkt ein neues, größeres Ziel setzen.",         style: "brave",   votes: 7  },
    { text: "Ich würde es mit allen teilen, die mir geholfen haben.",        style: "empathy", votes: 11 },
  ],
  AR: [
    { text: "سأتوقف عن العمل فوراً وأحتفل طوال اليوم 😂",   style: "funny",   votes: 14 },
    { text: "سأكتشف أن الهدف لم يكن ما أريده حقاً.",         style: "honest",  votes: 9  },
    { text: "سأضع فوراً هدفاً جديداً وأكبر.",                style: "brave",   votes: 7  },
    { text: "سأشارك هذه اللحظة مع كل من ساعدني.",            style: "empathy", votes: 11 },
  ],
  EN: [
    { text: "I'd immediately quit and spend the rest of the day celebrating 😂", style: "funny",   votes: 14 },
    { text: "I'd realize the goal wasn't actually what I wanted.",           style: "honest",  votes: 9  },
    { text: "I'd set an even bigger goal the same day.",                     style: "brave",   votes: 7  },
    { text: "I'd share the moment with everyone who helped me get there.",   style: "empathy", votes: 11 },
  ],
};

type WorldStats = { funny: number; honest: number; brave: number; empathy: number };

function randomWorldStats(): WorldStats {
  const a = Math.floor(Math.random() * 30) + 15;
  const b = Math.floor(Math.random() * (85 - a - 10)) + 5;
  const c = Math.floor(Math.random() * (100 - a - b - 5)) + 5;
  const d = 100 - a - b - c;
  const [funny, honest, brave, empathy] = [a, b, c, d].sort(() => Math.random() - 0.5);
  return { funny, honest, brave, empathy };
}

const STYLE_META: { key: Style; emoji: string; color: string }[] = [
  { key: "funny",   emoji: "😂", color: "#D97706" },
  { key: "honest",  emoji: "💙", color: "#0F766E" },
  { key: "brave",   emoji: "🔥", color: "#DC2626" },
  { key: "empathy", emoji: "🤝", color: "#6D28D9" },
];

const LANGS: Lang[] = ["DE", "AR", "EN"];

// ── Component ──────────────────────────────────────────────────
export default function HomeScreen() {
  const insets = useSafeAreaInsets();

  const [lang,        setLang]        = useState<Lang>("DE");
  const [phase,       setPhase]       = useState<Phase>("question");
  const [input,       setInput]       = useState("");
  const [style,       setStyle]       = useState<Style | null>(null);
  const [voted,       setVoted]       = useState<number | null>(null);
  const [worldStats,  setWorldStats]  = useState<WorldStats | null>(null);
  const [myAnswerId,  setMyAnswerId]  = useState<number | null>(null);
  const [answers,     setAnswers]     = useState<Answer[]>(
    SEED_ANSWERS["DE"].map((a, i) => ({ ...a, id: i }))
  );

  const fadeAnim = useRef(new Animated.Value(1)).current;

  const switchLang = (l: Lang) => {
    if (l === lang) return;
    Animated.sequence([
      Animated.timing(fadeAnim, { toValue: 0, duration: 120, useNativeDriver: true }),
      Animated.timing(fadeAnim, { toValue: 1, duration: 200, useNativeDriver: true }),
    ]).start();
    setLang(l);
    setPhase("question");
    setInput("");
    setStyle(null);
    setVoted(null);
    setWorldStats(null);
    setMyAnswerId(null);
    setAnswers(SEED_ANSWERS[l].map((a, i) => ({ ...a, id: i })));
  };

  const handleSubmit = () => {
    if (!input.trim()) return;
    const id = Date.now();
    const newAnswer: Answer = { id, text: input.trim(), style: style ?? "honest", votes: 0, isOwn: true };
    // remove any previous own answer before adding new one
    setAnswers((prev) => sortByVotes([newAnswer, ...prev.filter((a) => !a.isOwn)]));
    setMyAnswerId(id);
    setWorldStats(randomWorldStats());
    setInput("");
    setPhase("answers");
  };

  const handleEdit = () => {
    const own = answers.find((a) => a.isOwn);
    setInput(own?.text ?? "");
    setStyle(own?.style ?? null);
    setAnswers((prev) => prev.filter((a) => !a.isOwn));
    setMyAnswerId(null);
    setVoted(null);
    setWorldStats(null);
    setPhase("question");
  };

  const handleDelete = () => {
    setAnswers((prev) => prev.filter((a) => !a.isOwn));
    setMyAnswerId(null);
    setInput("");
    setStyle(null);
    setVoted(null);
    setWorldStats(null);
    setPhase("question");
  };

  const handleVote = (id: number) => {
    if (voted !== null) return;
    setVoted(id);
    setAnswers((prev) =>
      sortByVotes(prev.map((a) => (a.id === id ? { ...a, votes: a.votes + 1 } : a)))
    );
  };

  const sortByVotes = (list: Answer[]) =>
    [...list].sort((a, b) => b.votes - a.votes);

  const isRtl = lang === "AR";

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
    >
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 12 }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* ── Top bar ─────────────────────────────────────── */}
        <View style={styles.topBar}>
          <Text style={styles.wordmark}>efred</Text>
          <View style={styles.langPill}>
            {LANGS.map((l) => (
              <TouchableOpacity
                key={l}
                onPress={() => switchLang(l)}
                style={[styles.langBtn, lang === l && styles.langBtnOn]}
                activeOpacity={0.7}
              >
                <Text style={[styles.langTxt, lang === l && styles.langTxtOn]}>{l}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        <Animated.View style={{ opacity: fadeAnim }}>

          {/* ── Question ──────────────────────────────────── */}
          <View style={styles.questionCard}>
            <View style={styles.accentBar} />
            <Text style={[styles.qLabel, isRtl && styles.rtl]}>{LABEL[lang]}</Text>
            <Text style={[styles.qText, isRtl && styles.rtl]}>{Q[lang]}</Text>
          </View>

          {/* ── Phase: Question ───────────────────────────── */}
          {phase === "question" && (
            <View>
              {/* Style selector */}
              <View style={[styles.styleRow, isRtl && styles.rtlRow]}>
                {STYLE_META.map(({ key, emoji }) => (
                  <TouchableOpacity
                    key={key}
                    onPress={() => setStyle(key)}
                    style={[styles.styleChip, style === key && { borderColor: D.accent, backgroundColor: D.accentDim }]}
                    activeOpacity={0.7}
                  >
                    <Text style={styles.styleEmoji}>{emoji}</Text>
                    <Text style={[styles.styleLabel, style === key && { color: "#fff" }]}>
                      {EMOTION_LABELS[key][lang]}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              {/* Input */}
              <View style={styles.inputWrap}>
                <TextInput
                  style={[styles.input, isRtl && styles.rtl]}
                  placeholder={PLACEHOLDER[lang]}
                  placeholderTextColor={D.muted}
                  value={input}
                  onChangeText={(t) => setInput(t.slice(0, 80))}
                  multiline
                  maxLength={80}
                  textAlignVertical="top"
                />
                <Text style={styles.charCount}>{input.length}/80</Text>
              </View>

              <TouchableOpacity
                style={[styles.submitBtn, !input.trim() && styles.submitBtnOff]}
                onPress={handleSubmit}
                activeOpacity={0.85}
                disabled={!input.trim()}
              >
                <Text style={styles.submitTxt}>{CTA[lang]}</Text>
              </TouchableOpacity>
            </View>
          )}

          {/* ── Phase: Answers ────────────────────────────── */}
          {phase === "answers" && (
            <View>
              <Text style={[styles.sectionLabel, isRtl && styles.rtl]}>
                {lang === "DE" ? "Alle Antworten" : lang === "AR" ? "كل الإجابات" : "All answers"}
              </Text>

              {answers.map((a) => {
                const meta = STYLE_META.find((s) => s.key === a.style)!;
                const isVoted = voted === a.id;
                return (
                  <View
                    key={a.id}
                    style={[
                      styles.answerCard,
                      a.isOwn && styles.answerCardOwn,
                      isVoted && styles.answerCardVoted,
                    ]}
                  >
                    <View style={[styles.answerTop, isRtl && styles.rtlRow]}>
                      <View style={[styles.styleBadge, { backgroundColor: meta.color + "22" }]}>
                        <Text style={styles.styleBadgeEmoji}>{meta.emoji}</Text>
                        <Text style={[styles.styleBadgeTxt, { color: meta.color }]}>
                          {EMOTION_LABELS[a.style][lang]}
                        </Text>
                      </View>
                      {a.isOwn && (
                        <View style={styles.ownActions}>
                          <TouchableOpacity onPress={handleEdit} style={styles.editBtn} activeOpacity={0.7}>
                            <Text style={styles.editTxt}>
                              {lang === "DE" ? "Antwort ändern" : lang === "AR" ? "تعديل" : "Edit"}
                            </Text>
                          </TouchableOpacity>
                          <TouchableOpacity onPress={handleDelete} style={styles.deleteBtn} activeOpacity={0.7}>
                            <Text style={styles.deleteTxt}>✕</Text>
                          </TouchableOpacity>
                        </View>
                      )}
                    </View>

                    <Text style={[styles.answerTxt, isRtl && styles.rtl]}>{a.text}</Text>

                    <View style={[styles.answerFooter, isRtl && styles.rtlRow]}>
                      <TouchableOpacity
                        onPress={() => handleVote(a.id)}
                        style={[styles.voteBtn, isVoted && styles.voteBtnOn]}
                        activeOpacity={voted !== null ? 1 : 0.7}
                        disabled={voted !== null && !isVoted}
                      >
                        <Text style={styles.voteIcon}>{isVoted ? "❤️" : "🤍"}</Text>
                        <Text style={[styles.voteCnt, isVoted && { color: "#fff" }]}>{a.votes}</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              })}

              {/* ── World Emotion ────────────────────────── */}
              {worldStats && <WorldEmotionBar lang={lang} stats={worldStats} />}
            </View>
          )}

          {/* ── Profile banner — always visible ─────────── */}
          <ProfileBanner lang={lang} />

        </Animated.View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

// ── World Emotion Bar ──────────────────────────────────────────
function WorldEmotionBar({ lang, stats }: { lang: Lang; stats: WorldStats }) {
  return (
    <View style={styles.emotionCard}>
      <Text style={[styles.emotionTitle, lang === "AR" && styles.rtl]}>
        {WORLD_LABEL[lang]}
      </Text>
      {STYLE_META.map(({ key, emoji, color }) => (
        <View key={key} style={styles.emotionRow}>
          <Text style={styles.emotionEmoji}>{emoji}</Text>
          <View style={styles.emotionMid}>
            <View style={styles.emotionLabelRow}>
              <Text style={styles.emotionLabel}>{EMOTION_LABELS[key][lang]}</Text>
              <Text style={[styles.emotionPct, { color }]}>{stats[key]}%</Text>
            </View>
            <View style={styles.track}>
              <View style={[styles.fill, { width: `${stats[key]}%` as any, backgroundColor: color }]} />
            </View>
          </View>
        </View>
      ))}
    </View>
  );
}

// ── Profile Banner ─────────────────────────────────────────────
const PROFILE_MSG: Record<Lang, string> = {
  DE: "Erstelle ein Profil — speichere deine Antworten, sammle XP und schalte mehr frei!",
  AR: "أنشئ ملفك الشخصي — احفظ إجاباتك واجمع نقاط الخبرة واكتشف المزيد!",
  EN: "Create a profile — save your answers, collect XP and unlock more!",
};
const PROFILE_CTA: Record<Lang, string> = {
  DE: "Profil erstellen",
  AR: "إنشاء ملف شخصي",
  EN: "Create profile",
};

function ProfileBanner({ lang }: { lang: Lang }) {
  const router = useRouter();
  const isRtl  = lang === "AR";
  return (
    <View style={bannerStyles.outer}>
      {/* Gradient border via layered Views */}
      <View style={bannerStyles.card}>
        <View style={bannerStyles.topAccent} />
        <Text style={bannerStyles.icon}>✦</Text>
        <Text style={[bannerStyles.msg, isRtl && bannerStyles.rtl]}>{PROFILE_MSG[lang]}</Text>
        <TouchableOpacity
          style={bannerStyles.btn}
          onPress={() => router.push("/(tabs)/play/solo")}
          activeOpacity={0.85}
        >
          <Text style={bannerStyles.btnTxt}>{PROFILE_CTA[lang]}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const bannerStyles = StyleSheet.create({
  outer: {
    marginTop: Spacing.sm,
    marginBottom: Spacing.md,
    borderRadius: BorderRadius.xl,
    padding: 1.5,
    backgroundColor: "#6D28D9",
    // faux gradient border: inner card sits on top of purple bg
  },
  card: {
    backgroundColor: "#0E0E1C",
    borderRadius: BorderRadius.xl - 1,
    padding: Spacing.lg,
    alignItems: "center",
    gap: Spacing.sm,
    overflow: "hidden",
  },
  topAccent: {
    position: "absolute",
    top: 0, left: 0, right: 0,
    height: 60,
    backgroundColor: "rgba(109,40,217,0.12)",
  },
  icon: {
    fontSize: 22,
    color: "#A78BFA",
  },
  msg: {
    ...Typography.body,
    color: "rgba(255,255,255,0.75)",
    textAlign: "center",
    lineHeight: 22,
  },
  btn: {
    marginTop: Spacing.xs,
    backgroundColor: "#6D28D9",
    borderRadius: BorderRadius.lg,
    paddingVertical: 13,
    paddingHorizontal: Spacing.xl,
    shadowColor: "#6D28D9",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.4,
    shadowRadius: 14,
    elevation: 6,
  },
  btnTxt: { ...Typography.button, color: "#fff" },
  rtl:    { textAlign: "right", writingDirection: "rtl" },
});

// ── Styles ─────────────────────────────────────────────────────
const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: D.bg },
  content: { paddingHorizontal: Spacing.md, paddingBottom: 120 },

  // Top bar
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: Spacing.xl,
  },
  wordmark: { fontSize: 22, fontWeight: "800", color: D.text, letterSpacing: -0.5 },
  langPill: {
    flexDirection: "row",
    backgroundColor: D.surface,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    borderColor: D.border,
    padding: 3,
    gap: 2,
  },
  langBtn: { paddingHorizontal: 11, paddingVertical: 5, borderRadius: BorderRadius.full },
  langBtnOn: { backgroundColor: D.accent },
  langTxt: { ...Typography.label, color: D.muted, fontWeight: "700" },
  langTxtOn: { color: "#fff" },

  // Question
  questionCard: {
    backgroundColor: D.surface,
    borderRadius: BorderRadius.xl,
    padding: Spacing.lg,
    marginBottom: Spacing.lg,
    borderWidth: 1,
    borderColor: D.border,
    overflow: "hidden",
  },
  accentBar: {
    position: "absolute",
    top: 0, left: 0, right: 0,
    height: 3,
    backgroundColor: D.accent,
    borderTopLeftRadius: BorderRadius.xl,
    borderTopRightRadius: BorderRadius.xl,
  },
  qLabel: {
    ...Typography.label,
    color: D.accent,
    textTransform: "uppercase",
    letterSpacing: 1.5,
    marginBottom: Spacing.sm,
    marginTop: 2,
  },
  qText: {
    fontSize: 22,
    fontWeight: "700",
    color: D.text,
    lineHeight: 30,
    letterSpacing: -0.2,
  },

  // Style chips
  styleRow: { flexDirection: "row", gap: 8, marginBottom: Spacing.md },
  styleChip: {
    flex: 1,
    backgroundColor: D.surface,
    borderRadius: BorderRadius.md,
    paddingVertical: 10,
    alignItems: "center",
    borderWidth: 1,
    borderColor: D.border,
    gap: 4,
  },
  styleEmoji: { fontSize: 18 },
  styleLabel: { ...Typography.caption, color: D.muted },

  // Input
  inputWrap: {
    backgroundColor: D.surface,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: D.border,
    padding: Spacing.md,
    marginBottom: Spacing.sm,
  },
  input: {
    ...Typography.body,
    color: D.text,
    minHeight: 72,
    textAlignVertical: "top",
  },
  charCount: { ...Typography.caption, color: D.muted, textAlign: "right", marginTop: 6 },

  // Submit
  submitBtn: {
    backgroundColor: D.accent,
    borderRadius: BorderRadius.lg,
    paddingVertical: 15,
    alignItems: "center",
    marginBottom: Spacing.lg,
    shadowColor: D.accent,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35,
    shadowRadius: 14,
    elevation: 6,
  },
  submitBtnOff: { opacity: 0.35, shadowOpacity: 0 },
  submitTxt: { ...Typography.button, color: "#fff", fontSize: 16 },

  // Answers
  sectionLabel: {
    ...Typography.label,
    color: D.muted,
    textTransform: "uppercase",
    letterSpacing: 1.2,
    marginBottom: Spacing.sm,
  },
  answerCard: {
    backgroundColor: D.surface,
    borderRadius: BorderRadius.lg,
    padding: Spacing.md,
    marginBottom: Spacing.sm,
    borderWidth: 1,
    borderColor: D.border,
    gap: Spacing.sm,
  },
  answerCardOwn: {
    borderColor: D.accent,
    backgroundColor: "rgba(109,40,217,0.08)",
  },
  answerCardVoted: {
    borderColor: "#BE185D",
    backgroundColor: "rgba(190,24,93,0.07)",
  },
  answerTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  styleBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: BorderRadius.full,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  styleBadgeEmoji: { fontSize: 13 },
  styleBadgeTxt: { ...Typography.caption, fontWeight: "600" },
  ownTag: { ...Typography.caption, color: D.accent, fontWeight: "700" },
  ownActions: { flexDirection: "row", alignItems: "center", gap: 6 },
  editBtn: {
    backgroundColor: "rgba(109,40,217,0.15)",
    borderRadius: BorderRadius.full,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: D.accent,
  },
  editTxt: { ...Typography.caption, color: D.accent, fontWeight: "600" },
  deleteBtn: {
    backgroundColor: "rgba(220,38,38,0.12)",
    borderRadius: BorderRadius.full,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: "#DC2626",
  },
  deleteTxt: { ...Typography.caption, color: "#DC2626", fontWeight: "700" },
  answerTxt: { ...Typography.body, color: D.text, lineHeight: 22 },
  answerFooter: { flexDirection: "row", alignItems: "center" },
  voteBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: D.surfaceHigh,
    borderRadius: BorderRadius.full,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: D.border,
  },
  voteBtnOn: { backgroundColor: "#BE185D", borderColor: "#BE185D" },
  voteIcon: { fontSize: 14 },
  voteCnt: { ...Typography.caption, color: D.muted, fontWeight: "600" },

  // World emotion
  emotionCard: {
    backgroundColor: D.surface,
    borderRadius: BorderRadius.xl,
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: D.border,
    marginBottom: Spacing.md,
  },
  emotionTitle: {
    ...Typography.label,
    color: D.muted,
    textTransform: "uppercase",
    letterSpacing: 1.2,
    marginBottom: Spacing.md,
  },
  emotionRow: { flexDirection: "row", alignItems: "center", gap: Spacing.sm, marginBottom: 12 },
  emotionEmoji: { fontSize: 18, width: 26 },
  emotionMid: { flex: 1 },
  emotionLabelRow: { flexDirection: "row", justifyContent: "space-between", marginBottom: 5 },
  emotionLabel: { ...Typography.caption, color: D.sub },
  emotionPct: { ...Typography.caption, fontWeight: "700" },
  track: { height: 5, backgroundColor: D.border, borderRadius: BorderRadius.full, overflow: "hidden" },
  fill: { height: "100%", borderRadius: BorderRadius.full },

  // Helpers
  rtl: { textAlign: "right", writingDirection: "rtl" },
  rtlRow: { flexDirection: "row-reverse" },
});
```

---

## app/(tabs)/play/solo.tsx

```tsx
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
import { Colors, Spacing, Typography, BorderRadius } from "../../../constants/design";

// ── Design tokens ──────────────────────────────────────────────
const D = {
  bg:         "#0A0A0F",
  surface:    "#13131F",
  surfaceHigh:"#1A1A2E",
  border:     "#1E1E2E",
  text:       "#FFFFFF",
  muted:      "rgba(255,255,255,0.4)",
  sub:        "rgba(255,255,255,0.65)",
  accent:     "#6D28D9",
  accentDim:  "rgba(109,40,217,0.18)",
  red:        "#DC2626",
  amber:      "#D97706",
};

// ── Types ──────────────────────────────────────────────────────
type Lang   = "DE" | "AR" | "EN";
type Phase  = "style" | "answering" | "voting" | "results";
type Style  = "funny" | "honest" | "brave" | "empathy";

interface Answer {
  id: number;
  text: string;
  style: Style;
  votes: number;
  isOwn?: boolean;
}

// ── Static content ─────────────────────────────────────────────
const Q: Record<Lang, string> = {
  DE: "Was wäre wenn du morgen alles vergisst was du gelernt hast?",
  AR: "ماذا لو نسيت كل ما تعلمته غداً؟",
  EN: "What if you forgot everything you learned tomorrow?",
};

const LABEL: Record<Lang, string> = {
  DE: "Solo-Runde",
  AR: "جولة منفردة",
  EN: "Solo Round",
};

const STYLE_META: { key: Style; emoji: string; label: Record<Lang, string>; color: string }[] = [
  { key: "funny",   emoji: "😂", color: D.amber,  label: { DE: "Witzig",   AR: "مضحك",  EN: "Funny"   } },
  { key: "honest",  emoji: "💙", color: "#0F766E", label: { DE: "Ehrlich",  AR: "صادق",  EN: "Honest"  } },
  { key: "brave",   emoji: "🔥", color: D.red,    label: { DE: "Mutig",    AR: "شجاع",  EN: "Brave"   } },
  { key: "empathy", emoji: "🤝", color: D.accent, label: { DE: "Empathie", AR: "تعاطف", EN: "Empathy" } },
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

const LANGS: Lang[] = ["DE", "AR", "EN"];
const ANSWER_TIME = 45;

// ── Component ──────────────────────────────────────────────────
export default function SoloScreen() {
  const insets = useSafeAreaInsets();

  const [lang,    setLang]    = useState<Lang>("DE");
  const [phase,   setPhase]   = useState<Phase>("style");
  const [style,   setStyle]   = useState<Style | null>(null);
  const [input,   setInput]   = useState("");
  const [timeLeft, setTimeLeft] = useState(ANSWER_TIME);
  const [answers, setAnswers] = useState<Answer[]>(
    SEED_ANSWERS["DE"].map((a, i) => ({ ...a, id: i }))
  );
  const [voted,   setVoted]   = useState<number | null>(null);
  const [xpShown, setXpShown] = useState(false);

  const timerRef    = useRef<ReturnType<typeof setInterval> | null>(null);
  const progressAnim = useRef(new Animated.Value(1)).current;
  const xpAnim       = useRef(new Animated.Value(0)).current;
  const xpSlide      = useRef(new Animated.Value(30)).current;
  const fadeAnim     = useRef(new Animated.Value(1)).current;

  // ── Timer ─────────────────────────────────────────────────────
  const startTimer = () => {
    setTimeLeft(ANSWER_TIME);
    progressAnim.setValue(1);
    Animated.timing(progressAnim, {
      toValue: 0,
      duration: ANSWER_TIME * 1000,
      useNativeDriver: false,
    }).start();
    timerRef.current = setInterval(() => {
      setTimeLeft((t) => {
        if (t <= 1) {
          clearInterval(timerRef.current!);
          handleTimeUp();
          return 0;
        }
        return t - 1;
      });
    }, 1000);
  };

  const stopTimer = () => {
    if (timerRef.current) clearInterval(timerRef.current);
    progressAnim.stopAnimation();
  };

  const handleTimeUp = () => {
    if (input.trim()) {
      submitAnswer();
    } else {
      setPhase("voting");
    }
  };

  useEffect(() => () => stopTimer(), []);

  // ── Lang switch ───────────────────────────────────────────────
  const switchLang = (l: Lang) => {
    if (l === lang) return;
    stopTimer();
    Animated.sequence([
      Animated.timing(fadeAnim, { toValue: 0, duration: 100, useNativeDriver: true }),
      Animated.timing(fadeAnim, { toValue: 1, duration: 200, useNativeDriver: true }),
    ]).start();
    setLang(l);
    setPhase("style");
    setStyle(null);
    setInput("");
    setTimeLeft(ANSWER_TIME);
    setVoted(null);
    setXpShown(false);
    setAnswers(SEED_ANSWERS[l].map((a, i) => ({ ...a, id: i })));
    progressAnim.setValue(1);
  };

  // ── Style select → start timer ────────────────────────────────
  const handleStyleSelect = (s: Style) => {
    setStyle(s);
    setPhase("answering");
    startTimer();
  };

  // ── Submit ────────────────────────────────────────────────────
  const submitAnswer = () => {
    if (!input.trim() && !style) return;
    stopTimer();
    const newAnswer: Answer = {
      id: Date.now(),
      text: input.trim() || (lang === "DE" ? "(keine Antwort)" : lang === "AR" ? "(لا إجابة)" : "(no answer)"),
      style: style ?? "honest",
      votes: 0,
      isOwn: true,
    };
    setAnswers((prev) => [newAnswer, ...prev]);
    setInput("");
    setPhase("voting");
  };

  // ── Vote ──────────────────────────────────────────────────────
  const handleVote = (id: number) => {
    if (voted !== null) return;
    setVoted(id);
    setAnswers((prev) =>
      [...prev]
        .map((a) => (a.id === id ? { ...a, votes: a.votes + 1 } : a))
        .sort((a, b) => b.votes - a.votes)
    );
    setTimeout(() => {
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
  };

  const isRtl = lang === "AR";
  const winner = [...answers].sort((a, b) => b.votes - a.votes)[0];
  const timerColor = timeLeft <= 10 ? D.red : D.accent;

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
    >
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 12 }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* ── Top bar ─────────────────────────────────────── */}
        <View style={styles.topBar}>
          <Text style={styles.wordmark}>Solo</Text>
          <View style={styles.langPill}>
            {LANGS.map((l) => (
              <TouchableOpacity
                key={l}
                onPress={() => switchLang(l)}
                style={[styles.langBtn, lang === l && styles.langBtnOn]}
                activeOpacity={0.7}
              >
                <Text style={[styles.langTxt, lang === l && styles.langTxtOn]}>{l}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        <Animated.View style={{ opacity: fadeAnim }}>

          {/* ── Question card ─────────────────────────────── */}
          <View style={styles.questionCard}>
            <View style={styles.accentBar} />
            <Text style={[styles.qLabel, isRtl && styles.rtl]}>{LABEL[lang]}</Text>
            <Text style={[styles.qText, isRtl && styles.rtl]}>{Q[lang]}</Text>
          </View>

          {/* ── Timer bar (answering phase) ───────────────── */}
          {phase === "answering" && (
            <View style={styles.timerRow}>
              <View style={styles.timerTrack}>
                <Animated.View
                  style={[
                    styles.timerFill,
                    {
                      width: progressAnim.interpolate({ inputRange: [0, 1], outputRange: ["0%", "100%"] }),
                      backgroundColor: timerColor,
                    },
                  ]}
                />
              </View>
              <Text style={[styles.timerNum, { color: timerColor }]}>{timeLeft}s</Text>
            </View>
          )}

          {/* ═══════════════════════════════════════════════
              PHASE: STYLE PICKER
          ═══════════════════════════════════════════════ */}
          {phase === "style" && (
            <View>
              <Text style={[styles.sectionLabel, isRtl && styles.rtl]}>
                {lang === "DE" ? "Wähle deinen Stil" : lang === "AR" ? "اختر أسلوبك" : "Choose your style"}
              </Text>
              <View style={styles.styleGrid}>
                {STYLE_META.map(({ key, emoji, label, color }) => (
                  <TouchableOpacity
                    key={key}
                    style={[styles.styleCard, { borderColor: color + "55" }]}
                    onPress={() => handleStyleSelect(key)}
                    activeOpacity={0.75}
                  >
                    <View style={[styles.styleIconWrap, { backgroundColor: color + "22" }]}>
                      <Text style={styles.styleIcon}>{emoji}</Text>
                    </View>
                    <Text style={[styles.styleCardLabel, { color: D.text }]}>{label[lang]}</Text>
                    <Text style={[styles.styleCardSub, { color: D.muted }]}>
                      {lang === "DE" ? "45s Timer" : lang === "AR" ? "٤٥ ث" : "45s timer"}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          )}

          {/* ═══════════════════════════════════════════════
              PHASE: ANSWERING
          ═══════════════════════════════════════════════ */}
          {phase === "answering" && (
            <View>
              {/* Active style badge */}
              {style && (() => {
                const m = STYLE_META.find((s) => s.key === style)!;
                return (
                  <View style={[styles.activeBadge, { borderColor: m.color, backgroundColor: m.color + "18" }]}>
                    <Text style={styles.activeBadgeEmoji}>{m.emoji}</Text>
                    <Text style={[styles.activeBadgeTxt, { color: m.color }]}>{m.label[lang]}</Text>
                    <TouchableOpacity onPress={() => { stopTimer(); setPhase("style"); setStyle(null); setInput(""); progressAnim.setValue(1); }}>
                      <Text style={styles.changeTxt}>
                        {lang === "DE" ? "ändern" : lang === "AR" ? "تغيير" : "change"}
                      </Text>
                    </TouchableOpacity>
                  </View>
                );
              })()}

              <View style={styles.inputWrap}>
                <TextInput
                  style={[styles.input, isRtl && styles.rtl]}
                  placeholder={
                    lang === "DE" ? "Deine Antwort… (max. 80 Zeichen)"
                    : lang === "AR" ? "إجابتك… (٨٠ حرفاً كحد أقصى)"
                    : "Your answer… (max 80 characters)"
                  }
                  placeholderTextColor={D.muted}
                  value={input}
                  onChangeText={(t) => setInput(t.slice(0, 80))}
                  multiline
                  maxLength={80}
                  textAlignVertical="top"
                  autoFocus
                />
                <Text style={styles.charCount}>{input.length}/80</Text>
              </View>

              <TouchableOpacity
                style={[styles.submitBtn, !input.trim() && styles.submitBtnOff]}
                onPress={submitAnswer}
                activeOpacity={0.85}
                disabled={!input.trim()}
              >
                <Text style={styles.submitTxt}>
                  {lang === "DE" ? "Antwort senden" : lang === "AR" ? "إرسال" : "Submit"}
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {/* ═══════════════════════════════════════════════
              PHASE: VOTING
          ═══════════════════════════════════════════════ */}
          {phase === "voting" && (
            <View>
              <Text style={[styles.sectionLabel, isRtl && styles.rtl]}>
                {lang === "DE" ? "Stimme für die beste Antwort" : lang === "AR" ? "صوّت للإجابة الأفضل" : "Vote for the best answer"}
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
                    <View style={[styles.answerTop, isRtl && styles.rtlRow]}>
                      <View style={[styles.styleBadge, { backgroundColor: m.color + "22" }]}>
                        <Text style={styles.styleBadgeEmoji}>{m.emoji}</Text>
                        <Text style={[styles.styleBadgeTxt, { color: m.color }]}>{m.label[lang]}</Text>
                      </View>
                      {a.isOwn
                        ? <Text style={styles.ownTag}>{lang === "DE" ? "Du" : lang === "AR" ? "أنت" : "You"}</Text>
                        : <Text style={[styles.voteHint, voted !== null && styles.voteHintHidden]}>
                            {lang === "DE" ? "❤ wählen" : lang === "AR" ? "❤ اختر" : "❤ pick"}
                          </Text>
                      }
                    </View>
                    <Text style={[styles.answerTxt, isRtl && styles.rtl]}>{a.text}</Text>
                    {isVoted && <Text style={styles.votedMark}>❤️ {lang === "DE" ? "Deine Wahl" : lang === "AR" ? "اخترت هذه" : "Your pick"}</Text>}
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
              {/* XP badge */}
              {xpShown && (
                <Animated.View
                  style={[
                    styles.xpBadge,
                    { opacity: xpAnim, transform: [{ translateY: xpSlide }] },
                  ]}
                >
                  <Text style={styles.xpText}>+100 XP</Text>
                </Animated.View>
              )}

              {/* Winner */}
              <Text style={[styles.sectionLabel, isRtl && styles.rtl]}>
                {lang === "DE" ? "🏆 Beste Antwort" : lang === "AR" ? "🏆 أفضل إجابة" : "🏆 Best answer"}
              </Text>
              {winner && (
                <View style={styles.winnerCard}>
                  <View style={styles.winnerGlow} />
                  {(() => {
                    const m = STYLE_META.find((s) => s.key === winner.style)!;
                    return (
                      <>
                        <View style={[styles.styleBadge, { backgroundColor: m.color + "22", marginBottom: Spacing.sm }]}>
                          <Text style={styles.styleBadgeEmoji}>{m.emoji}</Text>
                          <Text style={[styles.styleBadgeTxt, { color: m.color }]}>{m.label[lang]}</Text>
                        </View>
                        <Text style={[styles.winnerTxt, isRtl && styles.rtl]}>{winner.text}</Text>
                        <Text style={styles.winnerVotes}>❤️ {winner.votes} {lang === "DE" ? "Votes" : lang === "AR" ? "أصوات" : "votes"}</Text>
                      </>
                    );
                  })()}
                </View>
              )}

              {/* All results */}
              <Text style={[styles.sectionLabel, { marginTop: Spacing.lg }, isRtl && styles.rtl]}>
                {lang === "DE" ? "Alle Ergebnisse" : lang === "AR" ? "جميع النتائج" : "All results"}
              </Text>
              {[...answers].sort((a, b) => b.votes - a.votes).map((a, i) => {
                const m = STYLE_META.find((s) => s.key === a.style)!;
                const total = answers.reduce((sum, x) => sum + x.votes, 0);
                const pct = total > 0 ? Math.round((a.votes / total) * 100) : 0;
                return (
                  <View key={a.id} style={[styles.resultRow, a.isOwn && styles.answerCardOwn]}>
                    <Text style={styles.rank}>#{i + 1}</Text>
                    <View style={styles.resultBody}>
                      <View style={[styles.answerTop, isRtl && styles.rtlRow, { marginBottom: 4 }]}>
                        <View style={[styles.styleBadge, { backgroundColor: m.color + "22" }]}>
                          <Text style={styles.styleBadgeEmoji}>{m.emoji}</Text>
                          <Text style={[styles.styleBadgeTxt, { color: m.color }]}>{m.label[lang]}</Text>
                        </View>
                        {a.isOwn && <Text style={styles.ownTag}>{lang === "DE" ? "Du" : lang === "AR" ? "أنت" : "You"}</Text>}
                      </View>
                      <Text style={[styles.answerTxt, isRtl && styles.rtl]}>{a.text}</Text>
                      <View style={styles.resultBarRow}>
                        <View style={styles.resultTrack}>
                          <View style={[styles.resultFill, { width: `${pct}%`, backgroundColor: m.color }]} />
                        </View>
                        <Text style={[styles.resultPct, { color: m.color }]}>{pct}%</Text>
                      </View>
                    </View>
                  </View>
                );
              })}

              {/* Play again */}
              <View style={styles.playAgainWrap}>
                <TouchableOpacity style={styles.playAgainBtn} onPress={handleReset} activeOpacity={0.85}>
                  <Text style={styles.playAgainTxt}>
                    {lang === "DE" ? "↺  Neue Runde" : lang === "AR" ? "↺  جولة جديدة" : "↺  New round"}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

        </Animated.View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

// ── Styles ─────────────────────────────────────────────────────
const styles = StyleSheet.create({
  root:    { flex: 1, backgroundColor: D.bg },
  content: { paddingHorizontal: Spacing.md, paddingBottom: 120 },

  topBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: Spacing.xl },
  wordmark: { fontSize: 22, fontWeight: "800", color: D.text, letterSpacing: -0.5 },
  langPill: { flexDirection: "row", backgroundColor: D.surface, borderRadius: BorderRadius.full, borderWidth: 1, borderColor: D.border, padding: 3, gap: 2 },
  langBtn:  { paddingHorizontal: 11, paddingVertical: 5, borderRadius: BorderRadius.full },
  langBtnOn:{ backgroundColor: D.accent },
  langTxt:  { ...Typography.label, color: D.muted, fontWeight: "700" },
  langTxtOn:{ color: "#fff" },

  // Question
  questionCard: { backgroundColor: D.surface, borderRadius: BorderRadius.xl, padding: Spacing.lg, marginBottom: Spacing.lg, borderWidth: 1, borderColor: D.border, overflow: "hidden" },
  accentBar:    { position: "absolute", top: 0, left: 0, right: 0, height: 3, backgroundColor: D.accent },
  qLabel:       { ...Typography.label, color: D.accent, textTransform: "uppercase", letterSpacing: 1.5, marginBottom: Spacing.sm, marginTop: 2 },
  qText:        { fontSize: 20, fontWeight: "700", color: D.text, lineHeight: 28, letterSpacing: -0.2 },

  // Timer
  timerRow:   { flexDirection: "row", alignItems: "center", gap: Spacing.sm, marginBottom: Spacing.md },
  timerTrack: { flex: 1, height: 10, backgroundColor: D.border, borderRadius: BorderRadius.full, overflow: "hidden" },
  timerFill:  { height: "100%", borderRadius: BorderRadius.full },
  timerNum:   { fontSize: 16, fontWeight: "900", minWidth: 36, textAlign: "right" },

  // Style picker
  sectionLabel: { ...Typography.label, color: D.muted, textTransform: "uppercase", letterSpacing: 1.2, marginBottom: Spacing.sm },
  styleGrid:  { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: Spacing.md },
  styleCard:  { width: "47.5%", backgroundColor: D.surface, borderRadius: BorderRadius.lg, paddingVertical: 12, paddingHorizontal: 12, alignItems: "center", borderWidth: 1, borderColor: D.border, gap: 4 },
  styleIconWrap: { width: 36, height: 36, borderRadius: BorderRadius.full, justifyContent: "center", alignItems: "center" },
  styleIcon:  { fontSize: 20 },
  styleCardLabel: { ...Typography.body, fontWeight: "700" },
  styleCardSub: { ...Typography.caption },
  hint:       { ...Typography.caption, color: D.muted, textAlign: "center", marginTop: 4, marginBottom: Spacing.md },

  // Active badge
  activeBadge: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: BorderRadius.full, paddingHorizontal: 14, paddingVertical: 6, borderWidth: 1, marginBottom: Spacing.md, alignSelf: "flex-start" },
  activeBadgeEmoji: { fontSize: 16 },
  activeBadgeTxt:   { ...Typography.body, fontWeight: "600" },
  changeTxt:  { ...Typography.caption, color: D.muted, marginLeft: 4 },

  // Input
  inputWrap:  { backgroundColor: D.surface, borderRadius: BorderRadius.lg, borderWidth: 1, borderColor: D.border, padding: Spacing.md, marginBottom: Spacing.sm },
  input:      { ...Typography.body, color: D.text, minHeight: 80, textAlignVertical: "top" },
  charCount:  { ...Typography.caption, color: D.muted, textAlign: "right", marginTop: 6 },
  submitBtn:  { backgroundColor: D.accent, borderRadius: BorderRadius.lg, paddingVertical: 15, alignItems: "center", marginBottom: Spacing.lg, shadowColor: D.accent, shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.35, shadowRadius: 14, elevation: 6 },
  submitBtnOff: { opacity: 0.35, shadowOpacity: 0 },
  submitTxt:  { ...Typography.button, color: "#fff", fontSize: 16 },

  // Answer cards
  answerCard:      { backgroundColor: D.surface, borderRadius: BorderRadius.lg, padding: Spacing.md, marginBottom: Spacing.sm, borderWidth: 1, borderColor: D.border, gap: Spacing.sm },
  answerCardOwn:   { borderColor: D.accent, backgroundColor: "rgba(109,40,217,0.08)" },
  answerCardVoted: { borderColor: "#BE185D", backgroundColor: "rgba(190,24,93,0.07)" },
  answerTop:   { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  styleBadge:  { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: BorderRadius.full, paddingHorizontal: 10, paddingVertical: 4 },
  styleBadgeEmoji: { fontSize: 13 },
  styleBadgeTxt:   { ...Typography.caption, fontWeight: "600" },
  ownTag:      { ...Typography.caption, color: D.accent, fontWeight: "700" },
  voteHint:    { ...Typography.caption, color: D.muted },
  voteHintHidden: { opacity: 0 },
  answerTxt:   { ...Typography.body, color: D.text, lineHeight: 22 },
  votedMark:   { ...Typography.caption, color: "#BE185D", fontWeight: "600" },

  // XP
  xpBadge: { alignSelf: "center", backgroundColor: D.accent, borderRadius: BorderRadius.full, paddingHorizontal: 24, paddingVertical: 10, marginBottom: Spacing.lg, shadowColor: D.accent, shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.5, shadowRadius: 16, elevation: 8 },
  xpText:  { fontSize: 22, fontWeight: "900", color: "#fff", letterSpacing: -0.5 },

  // Winner
  winnerCard: { backgroundColor: D.surface, borderRadius: BorderRadius.xl, padding: Spacing.lg, borderWidth: 1, borderColor: D.amber, marginBottom: Spacing.lg, overflow: "hidden" },
  winnerGlow: { position: "absolute", top: 0, left: 0, right: 0, height: 3, backgroundColor: D.amber },
  winnerTxt:  { fontSize: 18, fontWeight: "700", color: D.text, lineHeight: 26, marginBottom: Spacing.sm },
  winnerVotes:{ ...Typography.caption, color: D.amber, fontWeight: "700" },

  // Results list
  resultRow:   { flexDirection: "row", alignItems: "flex-start", gap: Spacing.sm, backgroundColor: D.surface, borderRadius: BorderRadius.lg, padding: Spacing.md, marginBottom: Spacing.sm, borderWidth: 1, borderColor: D.border },
  rank:        { ...Typography.h2, color: D.muted, width: 28 },
  resultBody:  { flex: 1 },
  resultBarRow:{ flexDirection: "row", alignItems: "center", gap: Spacing.sm, marginTop: 6 },
  resultTrack: { flex: 1, height: 4, backgroundColor: D.border, borderRadius: BorderRadius.full, overflow: "hidden" },
  resultFill:  { height: "100%", borderRadius: BorderRadius.full },
  resultPct:   { ...Typography.caption, fontWeight: "700", minWidth: 32, textAlign: "right" },

  // Play again
  playAgainWrap: { marginTop: Spacing.xl, borderTopWidth: 1, borderTopColor: D.border, paddingTop: Spacing.lg },
  playAgainBtn: { backgroundColor: D.accent, borderRadius: BorderRadius.lg, paddingVertical: 16, alignItems: "center", shadowColor: D.accent, shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.45, shadowRadius: 16, elevation: 8 },
  playAgainTxt: { ...Typography.button, color: "#fff", fontSize: 17, letterSpacing: 0.3 },

  // Helpers
  rtl:    { textAlign: "right", writingDirection: "rtl" },
  rtlRow: { flexDirection: "row-reverse" },
});
```
