import React, { useState, useRef } from "react";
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
import { useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import { safeImpact } from "../../../lib/haptics";
import { playSound } from "../../../lib/sound";
import { Colors, Spacing, Typography, BorderRadius } from "../../../constants/design";
import { useLangStore } from "../../../store";
import { translations, LANGS, type Lang } from "../../../lib/i18n";
import { flexRow } from "../../../lib/rtl";

// ── Types ──────────────────────────────────────────────────────
interface FanAnswer {
  id: number;
  text: string;
  votes: number;
  isOwn?: boolean;
  isPicked?: boolean;
  avatar: string;
  anonLabel: Record<Lang, string>;
  // Real Supabase user id, when this fan is backed by a real account (not
  // yet wired up — SEED/local submissions below have none). Gates the
  // tap-to-profile link so it never points at a fake/nonexistent user.
  userId?: string | null;
}

// ── Rotating questions ─────────────────────────────────────────
const QUESTIONS: Record<Lang, string>[] = [
  {
    DE: "Was wäre wenn ich nie Influencer geworden wäre?",
    AR: "ماذا لو لم أصبح مؤثراً؟",
    EN: "What if I never became an influencer?",
  },
  {
    DE: "Was wäre wenn ich morgen alles aufgebe?",
    AR: "ماذا لو تركت كل شيء غداً؟",
    EN: "What if I quit everything tomorrow?",
  },
  {
    DE: "Was wäre wenn mein erstes Video nie viral gegangen wäre?",
    AR: "ماذا لو لم ينتشر فيديوي الأول؟",
    EN: "What if my first video never went viral?",
  },
  {
    DE: "Was wäre wenn ich anonym wäre und niemand mein Gesicht kennen würde?",
    AR: "ماذا لو كنت مجهول الهوية ولا أحد يعرف وجهي؟",
    EN: "What if I were anonymous and nobody knew my face?",
  },
];

// ── Static content ─────────────────────────────────────────────
const INFLUENCER = {
  name:      "sara_talks",
  display:   "Sara Talks",
  avatar:    "🎤",
  followers: "1.2M",
  verified:  true,
};

// ── Seed answers for first question ───────────────────────────
const SEED: FanAnswer[] = [
  {
    id: 1,
    text: "Du würdest wahrscheinlich Ärztin sein — du hast immer gesagt, das war dein erster Traum!",
    votes: 142,
    isPicked: true,
    avatar: "💜",
    anonLabel: { DE: "Fan 1", AR: "معجب ١", EN: "Fan 1" },
  },
  {
    id: 2,
    text: "Du hättest vielleicht einen normalen 9-to-5-Job gehabt, aber ich glaube nicht, dass du glücklich gewesen wärst 😂",
    votes: 89,
    avatar: "🌟",
    anonLabel: { DE: "Fan 2", AR: "معجب ٢", EN: "Fan 2" },
  },
  {
    id: 3,
    text: "Die Welt wäre um eine authentische Stimme ärmer. Danke, dass du hier bist. ❤️",
    votes: 204,
    avatar: "🔥",
    anonLabel: { DE: "Fan 3", AR: "معجب ٣", EN: "Fan 3" },
  },
  {
    id: 4,
    text: "Ich glaube, du wärst trotzdem irgendwie kreativ — vielleicht als Schriftstellerin?",
    votes: 61,
    avatar: "✨",
    anonLabel: { DE: "Fan 4", AR: "معجب ٤", EN: "Fan 4" },
  },
  {
    id: 5,
    text: "Ich hätte dich nie entdeckt und mein Leben wäre ein bisschen grauer. Ehrlich gesagt.",
    votes: 118,
    avatar: "💙",
    anonLabel: { DE: "Fan 5", AR: "معجب ٥", EN: "Fan 5" },
  },
  {
    id: 6,
    text: "Du wärst vielleicht glücklicher gewesen — aber das ist nur meine ehrliche Einschätzung 🔥",
    votes: 37,
    avatar: "🎭",
    anonLabel: { DE: "Fan 6", AR: "معجب ٦", EN: "Fan 6" },
  },
];

const AVATARS = ["💜", "🌟", "🔥", "✨", "💙", "🎭", "🌈", "⚡", "🦋", "🎯"];

// ── Component ──────────────────────────────────────────────────
export default function FanStageScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { lang, setLang } = useLangStore();
  const t = translations[lang];

  const [isHost,    setIsHost]    = useState(false);
  const [qIndex,    setQIndex]    = useState(0);
  const [input,     setInput]     = useState("");
  const [answers,   setAnswers]   = useState<FanAnswer[]>(SEED);
  const [voted,     setVoted]     = useState<number | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [baseCount, setBaseCount] = useState(312);

  const fadeAnim = useRef(new Animated.Value(1)).current;

  const switchLang = (l: Lang) => {
    if (l === lang) return;
    Animated.sequence([
      Animated.timing(fadeAnim, { toValue: 0, duration: 100, useNativeDriver: true }),
      Animated.timing(fadeAnim, { toValue: 1, duration: 200, useNativeDriver: true }),
    ]).start();
    setLang(l);
  };

  const handleSubmit = () => {
    if (!input.trim()) return;
    safeImpact(Haptics.ImpactFeedbackStyle.Medium);
    playSound("submit");
    const idx = answers.length;
    const newAnswer: FanAnswer = {
      id: Date.now(),
      text: input.trim(),
      votes: 0,
      isOwn: true,
      avatar: AVATARS[idx % AVATARS.length],
      anonLabel: {
        DE: t.fanstage.fanLabel(idx + 1),
        AR: translations.AR.fanstage.fanLabel(idx + 1),
        EN: translations.EN.fanstage.fanLabel(idx + 1),
      },
    };
    setAnswers((prev) => [newAnswer, ...prev]);
    setInput("");
    setSubmitted(true);
  };

  const handleVote = (id: number) => {
    if (voted !== null) return;
    safeImpact(Haptics.ImpactFeedbackStyle.Medium);
    playSound("vote");
    setVoted(id);
    setAnswers((prev) =>
      [...prev]
        .map((a) => (a.id === id ? { ...a, votes: a.votes + 1 } : a))
        .sort((a, b) => {
          if (a.isPicked) return -1;
          if (b.isPicked) return 1;
          return b.votes - a.votes;
        })
    );
  };

  const handleNextQuestion = () => {
    const next = (qIndex + 1) % QUESTIONS.length;
    Animated.sequence([
      Animated.timing(fadeAnim, { toValue: 0, duration: 150, useNativeDriver: true }),
      Animated.timing(fadeAnim, { toValue: 1, duration: 300, useNativeDriver: true }),
    ]).start();
    setQIndex(next);
    setAnswers([]);
    setVoted(null);
    setSubmitted(false);
    setInput("");
    setBaseCount(0);
  };

  const totalAnswers = answers.length + baseCount;
  const isRtl = lang === "AR";
  const currentQ = QUESTIONS[qIndex];
  const nextQ = QUESTIONS[(qIndex + 1) % QUESTIONS.length];

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 8 }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* ── Top bar: lang + counter ──────────────────────── */}
        <View style={[styles.topBar, flexRow(isRtl)]}>
          <View style={styles.counterBadge}>
            <Text style={styles.counterNum}>{totalAnswers}</Text>
            <Text style={styles.counterLbl}>{t.fanstage.answersToday}</Text>
          </View>
          <View style={styles.langPill}>
            {LANGS.map((l) => (
              <TouchableOpacity key={l} onPress={() => switchLang(l)}
                style={[styles.langBtn, lang === l && styles.langBtnOn]} activeOpacity={0.7}>
                <Text style={[styles.langTxt, lang === l && styles.langTxtOn]}>{l}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* ── Host mode toggle ─────────────────────────────── */}
        <TouchableOpacity
          style={[styles.hostToggle, flexRow(isRtl), isHost && styles.hostToggleOn]}
          onPress={() => setIsHost((v) => !v)}
          activeOpacity={0.8}
        >
          <Text style={styles.hostToggleIcon}>{isHost ? "🎤" : "👤"}</Text>
          <Text style={[styles.hostToggleTxt, isHost && styles.hostToggleTxtOn]}>
            {t.fanstage.hostLabel}
          </Text>
          <View style={[styles.hostTogglePip, isHost && styles.hostTogglePipOn]} />
        </TouchableOpacity>

        <Animated.View style={{ opacity: fadeAnim }}>

          {/* ── Influencer header ────────────────────────────── */}
          <View style={[styles.influencerCard, isHost && styles.influencerCardHost]}>
            {isHost && <View style={styles.hostBorder} />}
            <View style={[styles.influencerTop, flexRow(isRtl)]}>
              <View style={styles.avatarWrap}>
                <View style={styles.avatarRing}>
                  <View style={styles.avatar}>
                    <Text style={styles.avatarEmoji}>{INFLUENCER.avatar}</Text>
                  </View>
                </View>
                <View style={styles.liveBadge}>
                  <View style={styles.liveDot} />
                  <Text style={styles.liveTxt}>LIVE</Text>
                </View>
              </View>

              <View style={styles.influencerMeta}>
                <View style={[styles.nameRow, flexRow(isRtl)]}>
                  <Text style={styles.influencerName}>{INFLUENCER.display}</Text>
                  {INFLUENCER.verified && <Text style={styles.verifiedBadge}>✓</Text>}
                  {isHost && (
                    <View style={styles.hostChip}>
                      <Text style={styles.hostChipTxt}>HOST</Text>
                    </View>
                  )}
                </View>
                <Text style={styles.influencerHandle}>@{INFLUENCER.name}</Text>
                <Text style={styles.influencerFollowers}>
                  {INFLUENCER.followers} {t.common.followers}
                </Text>
              </View>
            </View>

            {/* Question + index indicator */}
            <View style={styles.questionWrap}>
              <View style={[styles.questionHeader, flexRow(isRtl)]}>
                <Text style={[styles.subLabel, isRtl && styles.rtl]}>{t.fanstage.subLabel}</Text>
                <Text style={styles.qIndexTxt}>{qIndex + 1}/{QUESTIONS.length}</Text>
              </View>
              <Text style={[styles.questionTxt, isRtl && styles.rtl]}>{currentQ[lang]}</Text>
            </View>
          </View>

          {/* ── Submit box ───────────────────────────────────── */}
          {!submitted ? (
            <View style={styles.submitCard}>
              <TextInput
                style={[styles.input, isRtl && styles.rtl]}
                placeholder={t.fanstage.placeholder}
                placeholderTextColor={Colors.muted}
                value={input}
                onChangeText={(text) => setInput(text.slice(0, 100))}
                multiline
                maxLength={100}
                textAlignVertical="top"
              />
              <View style={[styles.submitRow, flexRow(isRtl)]}>
                <Text style={styles.charCount}>{input.length}/100</Text>
                <TouchableOpacity
                  style={[styles.submitBtn, !input.trim() && styles.submitBtnOff]}
                  onPress={handleSubmit}
                  disabled={!input.trim()}
                  activeOpacity={0.85}
                >
                  <Text style={styles.submitTxt}>{t.fanstage.submit}</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : (
            <View style={styles.submittedBanner}>
              <Text style={styles.submittedEmoji}>✓</Text>
              <Text style={[styles.submittedTxt, isRtl && styles.rtl]}>{t.fanstage.submitted}</Text>
            </View>
          )}

          {/* ── Feed ─────────────────────────────────────────── */}
          {answers.length > 0 ? (
            <>
              <Text style={[styles.sectionLabel, isRtl && styles.rtl]}>{t.fanstage.fanAnswers}</Text>

              {answers.map((a) => {
                const isVoted = voted === a.id;
                const displayName = a.isOwn
                  ? t.common.ownTag
                  : a.anonLabel[lang];

                return (
                  <View
                    key={a.id}
                    style={[
                      styles.answerCard,
                      a.isPicked && styles.answerCardPicked,
                      a.isOwn   && styles.answerCardOwn,
                      isVoted   && styles.answerCardVoted,
                    ]}
                  >
                    {a.isPicked && <View style={styles.pickedBar} />}

                    <View style={[styles.answerHeader, flexRow(isRtl)]}>
                      {/* Only real, backend-linked fans are tappable — local/seed
                          submissions have no userId yet, so this is currently inert. */}
                      {a.userId && !a.isOwn ? (
                        <TouchableOpacity
                          style={[styles.answerAuthorRow, flexRow(isRtl)]}
                          onPress={() => router.push(`/player/${a.userId}`)}
                          activeOpacity={0.7}
                        >
                          <Text style={styles.answerAvatar}>{a.avatar}</Text>
                          <Text style={[styles.answerAuthor, styles.answerAuthorLink]}>{displayName}</Text>
                        </TouchableOpacity>
                      ) : (
                        <View style={[styles.answerAuthorRow, flexRow(isRtl)]}>
                          <Text style={styles.answerAvatar}>{a.avatar}</Text>
                          <Text style={[styles.answerAuthor, a.isOwn && styles.answerAuthorYou]}>
                            {displayName}
                          </Text>
                        </View>
                      )}
                      {a.isPicked && (
                        <View style={styles.pickedBadge}>
                          <Text style={styles.pickedStar}>★</Text>
                          <Text style={styles.pickedTxt}>{t.fanstage.pickedLabel}</Text>
                        </View>
                      )}
                    </View>

                    <Text style={[styles.answerTxt, isRtl && styles.rtl]}>{a.text}</Text>

                    <View style={[styles.answerFooter, flexRow(isRtl)]}>
                      <TouchableOpacity
                        style={[
                          styles.voteBtn,
                          isVoted && styles.voteBtnOn,
                          a.isPicked && styles.voteBtnPicked,
                        ]}
                        onPress={() => handleVote(a.id)}
                        activeOpacity={voted !== null ? 1 : 0.7}
                        disabled={voted !== null}
                      >
                        <Text style={styles.voteIcon}>{isVoted ? "❤️" : "🤍"}</Text>
                        <Text style={[styles.voteCnt, isVoted && styles.voteCntOn, a.isPicked && styles.voteCntPicked]}>
                          {a.votes}
                        </Text>
                      </TouchableOpacity>
                      {a.isOwn && (
                        <Text style={styles.ownTag}>{t.fanstage.yourAnswer}</Text>
                      )}
                    </View>
                  </View>
                );
              })}
            </>
          ) : (
            <View style={styles.emptyFeed}>
              <Text style={styles.emptyIcon}>💬</Text>
              <Text style={[styles.emptyTxt, isRtl && styles.rtl]}>{t.fanstage.emptyFeed}</Text>
            </View>
          )}

          {/* ── Host: Nächste Frage ──────────────────────────── */}
          {isHost && (
            <View style={styles.nextQWrap}>
              <View style={styles.nextQDivider} />
              <Text style={[styles.nextQHint, isRtl && styles.rtl]}>{t.fanstage.hostOnly}</Text>
              <TouchableOpacity
                style={[styles.nextQBtn, flexRow(isRtl)]}
                onPress={handleNextQuestion}
                activeOpacity={0.85}
              >
                <Text style={styles.nextQIcon}>⏭</Text>
                <Text style={styles.nextQTxt}>{t.fanstage.nextQuestion}</Text>
                <View style={styles.nextQCounterBadge}>
                  <Text style={styles.nextQCounterTxt}>
                    {t.fanstage.questionCounter(((qIndex + 1) % QUESTIONS.length) + 1)}
                  </Text>
                </View>
              </TouchableOpacity>
              <Text style={[styles.nextQPreview, isRtl && styles.rtl]}>
                {nextQ[lang]}
              </Text>
            </View>
          )}

        </Animated.View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

// ── Styles ─────────────────────────────────────────────────────
const styles = StyleSheet.create({
  root:    { flex: 1, backgroundColor: Colors.bg },
  content: { paddingHorizontal: Spacing.md, paddingBottom: 120 },

  topBar:       { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: Spacing.sm },
  counterBadge: { flexDirection: "row", alignItems: "baseline", gap: 5, backgroundColor: Colors.surface, borderRadius: BorderRadius.full, paddingHorizontal: 12, paddingVertical: 6, borderWidth: 1, borderColor: Colors.border },
  counterNum:   { fontSize: 16, fontWeight: "800", color: Colors.accent },
  counterLbl:   { ...Typography.caption, color: Colors.muted },
  langPill:     { flexDirection: "row", backgroundColor: Colors.surface, borderRadius: BorderRadius.full, borderWidth: 1, borderColor: Colors.border, padding: 3, gap: 2 },
  langBtn:      { paddingHorizontal: 10, paddingVertical: 4, borderRadius: BorderRadius.full },
  langBtnOn:    { backgroundColor: Colors.accent },
  langTxt:      { ...Typography.label, color: Colors.muted, fontWeight: "700" },
  langTxtOn:    { color: "#fff" },

  hostToggle:      { flexDirection: "row", alignItems: "center", gap: 8, alignSelf: "flex-start", backgroundColor: Colors.surface, borderRadius: BorderRadius.full, paddingHorizontal: 12, paddingVertical: 6, borderWidth: 1, borderColor: Colors.border, marginBottom: Spacing.md },
  hostToggleOn:    { borderColor: Colors.amber, backgroundColor: Colors.amberDim },
  hostToggleIcon:  { fontSize: 14 },
  hostToggleTxt:   { ...Typography.caption, color: Colors.muted, fontWeight: "600" },
  hostToggleTxtOn: { color: Colors.amber },
  hostTogglePip:   { width: 8, height: 8, borderRadius: 4, backgroundColor: Colors.border, marginLeft: 2 },
  hostTogglePipOn: { backgroundColor: Colors.amber },

  influencerCard:      { backgroundColor: Colors.surface, borderRadius: BorderRadius.xl, padding: Spacing.lg, marginBottom: Spacing.sm, borderWidth: 1, borderColor: Colors.border, gap: Spacing.md, overflow: "hidden" },
  influencerCardHost:  { borderColor: Colors.amber },
  hostBorder:          { position: "absolute", top: 0, left: 0, right: 0, height: 2, backgroundColor: Colors.amber },
  influencerTop:       { flexDirection: "row", alignItems: "center", gap: Spacing.md },
  avatarWrap:          { position: "relative" },
  avatarRing:          { width: 68, height: 68, borderRadius: 34, padding: 3, backgroundColor: Colors.accent, justifyContent: "center", alignItems: "center" },
  avatar:              { width: 62, height: 62, borderRadius: 31, backgroundColor: "#0E0E1C", justifyContent: "center", alignItems: "center" },
  avatarEmoji:         { fontSize: 32 },
  liveBadge:           { position: "absolute", bottom: -4, right: -4, flexDirection: "row", alignItems: "center", gap: 3, backgroundColor: Colors.red, borderRadius: BorderRadius.full, paddingHorizontal: 6, paddingVertical: 2, borderWidth: 1.5, borderColor: Colors.bg },
  liveDot:             { width: 5, height: 5, borderRadius: 3, backgroundColor: "#fff" },
  liveTxt:             { fontSize: 9, fontWeight: "900", color: "#fff", letterSpacing: 0.5 },
  influencerMeta:      { flex: 1, gap: 2 },
  nameRow:             { flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" },
  influencerName:      { fontSize: 18, fontWeight: "800", color: Colors.text },
  verifiedBadge:       { fontSize: 14, color: Colors.accent, backgroundColor: Colors.accentDim, width: 20, height: 20, borderRadius: 10, textAlign: "center", lineHeight: 20, overflow: "hidden" },
  hostChip:            { backgroundColor: Colors.amberDim, borderRadius: BorderRadius.full, paddingHorizontal: 7, paddingVertical: 2, borderWidth: 1, borderColor: Colors.amber },
  hostChipTxt:         { fontSize: 9, fontWeight: "900", color: Colors.amber, letterSpacing: 0.8 },
  influencerHandle:    { ...Typography.caption, color: Colors.muted },
  influencerFollowers: { ...Typography.caption, color: Colors.sub, fontWeight: "600" },
  questionWrap:        { borderTopWidth: 1, borderTopColor: Colors.border, paddingTop: Spacing.md, gap: 6 },
  questionHeader:      { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  subLabel:            { ...Typography.label, color: Colors.accent, textTransform: "uppercase", letterSpacing: 1.2 },
  qIndexTxt:           { ...Typography.caption, color: Colors.muted, fontWeight: "700" },
  questionTxt:         { fontSize: 18, fontWeight: "700", color: Colors.text, lineHeight: 26 },

  submitCard:   { backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, padding: Spacing.md, borderWidth: 1, borderColor: Colors.border, marginBottom: Spacing.lg, gap: Spacing.sm },
  input:        { ...Typography.body, color: Colors.text, minHeight: 64, textAlignVertical: "top" },
  submitRow:    { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  charCount:    { ...Typography.caption, color: Colors.muted },
  submitBtn:    { backgroundColor: Colors.accent, borderRadius: BorderRadius.lg, paddingVertical: 10, paddingHorizontal: Spacing.lg, shadowColor: Colors.accent, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.35, shadowRadius: 10, elevation: 5 },
  submitBtnOff: { opacity: 0.3, shadowOpacity: 0 },
  submitTxt:    { ...Typography.button, color: "#fff" },

  submittedBanner: { flexDirection: "row", alignItems: "center", gap: Spacing.sm, backgroundColor: "rgba(16,185,129,0.12)", borderRadius: BorderRadius.lg, padding: Spacing.md, borderWidth: 1, borderColor: Colors.green, marginBottom: Spacing.lg },
  submittedEmoji:  { fontSize: 18, color: Colors.green },
  submittedTxt:    { ...Typography.body, color: Colors.green, fontWeight: "600" },

  sectionLabel: { ...Typography.label, color: Colors.muted, textTransform: "uppercase", letterSpacing: 1.2, marginBottom: Spacing.sm },
  emptyFeed:    { alignItems: "center", paddingVertical: 40, gap: Spacing.sm },
  emptyIcon:    { fontSize: 32 },
  emptyTxt:     { ...Typography.body, color: Colors.muted, textAlign: "center" },

  answerCard:       { backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, padding: Spacing.md, marginBottom: Spacing.sm, borderWidth: 1, borderColor: Colors.border, gap: Spacing.sm, overflow: "hidden" },
  answerCardPicked: { borderColor: Colors.amber, backgroundColor: Colors.amberDim },
  answerCardOwn:    { borderColor: Colors.accent, backgroundColor: Colors.accentDim },
  answerCardVoted:  { borderColor: "#BE185D", backgroundColor: "rgba(190,24,93,0.07)" },
  pickedBar:        { position: "absolute", top: 0, left: 0, right: 0, height: 2, backgroundColor: Colors.amber },
  answerHeader:     { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  answerAuthorRow:  { flexDirection: "row", alignItems: "center", gap: 6 },
  answerAvatar:     { fontSize: 18 },
  answerAuthor:     { ...Typography.caption, color: Colors.muted, fontWeight: "600" },
  answerAuthorLink: { color: Colors.accent, textDecorationLine: "underline" },
  answerAuthorYou:  { color: Colors.accent },
  pickedBadge:      { flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: "rgba(217,119,6,0.2)", borderRadius: BorderRadius.full, paddingHorizontal: 8, paddingVertical: 3 },
  pickedStar:       { fontSize: 11, color: Colors.amber },
  pickedTxt:        { fontSize: 10, fontWeight: "700", color: Colors.amber },
  answerTxt:        { ...Typography.body, color: Colors.text, lineHeight: 22 },
  answerFooter:     { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  voteBtn:          { flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: Colors.surfaceHigh, borderRadius: BorderRadius.full, paddingHorizontal: 12, paddingVertical: 6, borderWidth: 1, borderColor: Colors.border },
  voteBtnOn:        { backgroundColor: "#BE185D", borderColor: "#BE185D" },
  voteBtnPicked:    { borderColor: Colors.amber + "88" },
  voteIcon:         { fontSize: 14 },
  voteCnt:          { ...Typography.caption, color: Colors.muted, fontWeight: "600" },
  voteCntOn:        { color: "#fff" },
  voteCntPicked:    { color: Colors.amber },
  ownTag:           { ...Typography.caption, color: Colors.accent, fontWeight: "600" },

  nextQWrap:         { marginTop: Spacing.xl, gap: Spacing.sm },
  nextQDivider:      { height: 1, backgroundColor: Colors.border, marginBottom: Spacing.sm },
  nextQHint:         { ...Typography.caption, color: Colors.muted, textAlign: "center", marginBottom: 2 },
  nextQBtn:          { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, backgroundColor: Colors.amberDim, borderRadius: BorderRadius.lg, paddingVertical: 16, borderWidth: 1.5, borderColor: Colors.amber, shadowColor: Colors.amber, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.25, shadowRadius: 12, elevation: 4 },
  nextQIcon:         { fontSize: 20 },
  nextQTxt:          { fontSize: 17, fontWeight: "800", color: Colors.amber },
  nextQCounterBadge: { backgroundColor: "rgba(245,158,11,0.15)", borderRadius: BorderRadius.full, paddingHorizontal: 8, paddingVertical: 2 },
  nextQCounterTxt:   { fontSize: 11, fontWeight: "700", color: Colors.amber },
  nextQPreview:      { ...Typography.caption, color: Colors.muted, textAlign: "center", fontStyle: "italic", paddingHorizontal: Spacing.sm, lineHeight: 18 },

  rtl: { textAlign: "right", writingDirection: "rtl" },
});
