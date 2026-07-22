import React, { useState, useRef, useEffect } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  Animated,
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
type Style = "funny" | "honest" | "brave" | "empathy";

interface DuelAnswer {
  id: string;
  text: string;
  style: Style;
  votes: number;
}

interface DuelRound {
  question: string;
  answers: Omit<DuelAnswer, "id">[];
}

// ── Static content ─────────────────────────────────────────────
const STYLE_META: Record<Style, { emoji: string; color: string }> = {
  funny:   { emoji: "😂", color: Colors.amber },
  honest:  { emoji: "💙", color: "#0F766E" },
  brave:   { emoji: "🔥", color: Colors.red },
  empathy: { emoji: "🤝", color: Colors.accent },
};

const INFLUENCER = {
  name:      "sara_talks",
  display:   "Sara Talks",
  avatar:    "🎤",
  followers: "1.2M",
  verified:  true,
};

// Vote counts are identical across languages for the same round — only
// text/style framing differs — so switching language mid-duel never makes
// the numbers look inconsistent.
const DUELS: Record<Lang, DuelRound[]> = {
  DE: [
    {
      question: "Was wäre wenn ich für einen Tag unsichtbar wäre?",
      answers: [
        { text: "Ich würde jeden Kühlschrank im Land leerräumen 😂", style: "funny", votes: 142 },
        { text: "Ich würde in Interviews mit Politikern reingehen und ihnen die Wahrheit sagen.", style: "brave", votes: 98 },
      ],
    },
    {
      question: "Was wäre wenn ich meine Karriere heute beenden müsste?",
      answers: [
        { text: "Ich würde ehrlich gesagt erstmal ausschlafen, bevor ich irgendwas plane.", style: "honest", votes: 87 },
        { text: "Ich würde mich sofort bei allen bedanken, die diesen Weg mit mir gegangen sind.", style: "empathy", votes: 121 },
      ],
    },
    {
      question: "Was wäre wenn ich noch einmal bei null anfangen müsste?",
      answers: [
        { text: "Ich würde alles genauso riskant angehen wie beim ersten Mal.", style: "brave", votes: 76 },
        { text: "Ich würde diesmal wenigstens die Kommentare nicht lesen 😂", style: "funny", votes: 133 },
      ],
    },
  ],
  AR: [
    {
      question: "ماذا لو كنت خفياً ليوم واحد؟",
      answers: [
        { text: "سأفرغ كل ثلاجة في البلاد 😂", style: "funny", votes: 142 },
        { text: "سأدخل مقابلات السياسيين وأقول لهم الحقيقة في وجوههم.", style: "brave", votes: 98 },
      ],
    },
    {
      question: "ماذا لو اضطررت لإنهاء مسيرتي اليوم؟",
      answers: [
        { text: "بصراحة سأنام أولاً قبل التخطيط لأي شيء.", style: "honest", votes: 87 },
        { text: "سأشكر فوراً كل من رافقني في هذا الطريق.", style: "empathy", votes: 121 },
      ],
    },
    {
      question: "ماذا لو اضطررت للبدء من الصفر مرة أخرى؟",
      answers: [
        { text: "سأخاطر بنفس الطريقة تماماً كما في المرة الأولى.", style: "brave", votes: 76 },
        { text: "لن أقرأ التعليقات هذه المرة على الأقل 😂", style: "funny", votes: 133 },
      ],
    },
  ],
  EN: [
    {
      question: "What if I were invisible for a day?",
      answers: [
        { text: "I'd empty out every fridge in the country 😂", style: "funny", votes: 142 },
        { text: "I'd walk into politicians' interviews and tell them the truth to their face.", style: "brave", votes: 98 },
      ],
    },
    {
      question: "What if I had to end my career today?",
      answers: [
        { text: "Honestly, I'd sleep in first before planning anything.", style: "honest", votes: 87 },
        { text: "I'd immediately thank everyone who walked this road with me.", style: "empathy", votes: 121 },
      ],
    },
    {
      question: "What if I had to start over from zero again?",
      answers: [
        { text: "I'd take exactly the same risks as the first time around.", style: "brave", votes: 76 },
        { text: "I'd at least skip reading the comments this time 😂", style: "funny", votes: 133 },
      ],
    },
  ],
};

// ── Component ──────────────────────────────────────────────────
export default function StarDuellScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { lang, setLang } = useLangStore();
  const t = translations[lang];
  const isRtl = lang === "AR";

  const [qIndex, setQIndex] = useState(0);
  const [isHost, setIsHost] = useState(false);
  const [voted, setVoted] = useState<string | null>(null);
  const [answers, setAnswers] = useState<DuelAnswer[]>(() =>
    DUELS[lang][0].answers.map((a, i) => ({ ...a, id: `d${i}` }))
  );

  const jitterRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const barAnims = useRef<Record<string, Animated.Value>>({}).current;

  const round = DUELS[lang][qIndex];
  const totalVotes = answers.reduce((sum, a) => sum + a.votes, 0);
  const winner = voted !== null ? [...answers].sort((a, b) => b.votes - a.votes)[0] : null;

  // ── Bar animations: one Animated.Value per answer, eased to its % ──
  answers.forEach((a) => {
    if (!barAnims[a.id]) barAnims[a.id] = new Animated.Value(0);
  });
  useEffect(() => {
    answers.forEach((a) => {
      const pct = totalVotes > 0 ? (a.votes / totalVotes) * 100 : 0;
      Animated.timing(barAnims[a.id], { toValue: pct, duration: 500, useNativeDriver: false }).start();
    });
  }, [answers, totalVotes]);

  // ── Live jitter: simulate other fans voting in real time ──────
  useEffect(() => {
    if (voted === null) return;
    jitterRef.current = setInterval(() => {
      setAnswers((prev) => {
        const i = Math.floor(Math.random() * prev.length);
        const bump = 1 + Math.floor(Math.random() * 4);
        return prev.map((a, idx) => (idx === i ? { ...a, votes: a.votes + bump } : a));
      });
    }, 2200);
    return () => { if (jitterRef.current) clearInterval(jitterRef.current); };
  }, [voted]);

  const resetRound = (index: number) => {
    if (jitterRef.current) clearInterval(jitterRef.current);
    setAnswers(DUELS[lang][index].answers.map((a, i) => ({ ...a, id: `d${i}` })));
    setVoted(null);
  };

  // ── Reset on language switch (same convention as the other game screens) ──
  useEffect(() => {
    resetRound(qIndex);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang]);

  const handleVote = (id: string) => {
    if (voted !== null) return;
    safeImpact(Haptics.ImpactFeedbackStyle.Medium);
    playSound("vote");
    setVoted(id);
    setAnswers((prev) => prev.map((a) => (a.id === id ? { ...a, votes: a.votes + 1 } : a)));
  };

  const handleNextQuestion = () => {
    const next = (qIndex + 1) % DUELS[lang].length;
    setQIndex(next);
    resetRound(next);
  };

  return (
    <View style={styles.root}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 8 }]}
        showsVerticalScrollIndicator={false}
      >
        {/* ── Top bar: back + lang switcher ─────────────────── */}
        <View style={[styles.topBar, flexRow(isRtl)]}>
          <TouchableOpacity style={styles.backBtn} onPress={() => router.back()} activeOpacity={0.7}>
            <Text style={styles.backTxt}>✕</Text>
          </TouchableOpacity>
          <View style={styles.langPill}>
            {LANGS.map((l) => (
              <TouchableOpacity
                key={l}
                onPress={() => setLang(l)}
                style={[styles.langBtn, lang === l && styles.langBtnOn]}
                activeOpacity={0.7}
              >
                <Text style={[styles.langTxt, lang === l && styles.langTxtOn]}>{l}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* ── Host toggle ───────────────────────────────────── */}
        <TouchableOpacity
          style={[styles.hostToggle, flexRow(isRtl), isHost && styles.hostToggleOn]}
          onPress={() => setIsHost((v) => !v)}
          activeOpacity={0.8}
        >
          <Text style={styles.hostToggleIcon}>{isHost ? "🎤" : "👤"}</Text>
          <Text style={[styles.hostToggleTxt, isHost && styles.hostToggleTxtOn]}>{t.fanstage.hostLabel}</Text>
        </TouchableOpacity>

        {/* ── Influencer header ─────────────────────────────── */}
        <View style={styles.influencerCard}>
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
              </View>
              <Text style={styles.influencerHandle}>@{INFLUENCER.name}</Text>
              <Text style={styles.influencerFollowers}>{INFLUENCER.followers} {t.common.followers}</Text>
            </View>
          </View>

          <View style={styles.questionWrap}>
            <View style={[styles.questionHeader, flexRow(isRtl)]}>
              <Text style={[styles.subLabel, isRtl && styles.rtl]}>{t.starduell.duelLabel}</Text>
              <Text style={styles.qIndexTxt}>{t.fanstage.questionCounter(qIndex + 1)}</Text>
            </View>
            <Text style={[styles.questionTxt, isRtl && styles.rtl]}>{round.question}</Text>
          </View>
        </View>

        {/* ── Duel answer cards ─────────────────────────────── */}
        {answers.map((a) => {
          const meta = STYLE_META[a.style];
          const pct = totalVotes > 0 ? Math.round((a.votes / totalVotes) * 100) : 0;
          const isWinner = winner?.id === a.id;
          const isMine = voted === a.id;

          return (
            <TouchableOpacity
              key={a.id}
              style={[
                duelStyles.card,
                isWinner && duelStyles.cardWinner,
                isMine && !isWinner && duelStyles.cardMine,
              ]}
              onPress={() => handleVote(a.id)}
              activeOpacity={voted !== null ? 1 : 0.85}
              disabled={voted !== null}
            >
              {isWinner && <View style={duelStyles.winnerGlow} />}

              <View style={[duelStyles.cardHeader, flexRow(isRtl)]}>
                <View style={[duelStyles.styleBadge, { backgroundColor: meta.color + "22" }]}>
                  <Text style={duelStyles.styleBadgeEmoji}>{meta.emoji}</Text>
                  <Text style={[duelStyles.styleBadgeTxt, { color: meta.color }]}>{t.common.styles[a.style]}</Text>
                </View>
                {isWinner && (
                  <View style={duelStyles.leadingBadge}>
                    <Text style={duelStyles.leadingTxt}>🏆 {t.starduell.leading}</Text>
                  </View>
                )}
              </View>

              <Text style={[duelStyles.answerTxt, isRtl && styles.rtl]}>{a.text}</Text>

              {voted === null ? (
                <View style={[duelStyles.voteRow, flexRow(isRtl)]}>
                  <View style={duelStyles.heartBtn}>
                    <Text style={duelStyles.heartIcon}>🤍</Text>
                  </View>
                  <Text style={duelStyles.voteHint}>{t.common.voteHint}</Text>
                </View>
              ) : (
                <View style={duelStyles.resultWrap}>
                  <View style={[duelStyles.track, isRtl && { transform: [{ scaleX: -1 }] }]}>
                    <Animated.View
                      style={[
                        duelStyles.fill,
                        {
                          backgroundColor: meta.color,
                          width: barAnims[a.id].interpolate({ inputRange: [0, 100], outputRange: ["0%", "100%"] }),
                        },
                      ]}
                    />
                  </View>
                  <View style={[duelStyles.resultMeta, flexRow(isRtl)]}>
                    <Text style={[duelStyles.pctTxt, { color: meta.color }]}>{pct}%</Text>
                    <Text style={duelStyles.votesTxt}>{a.votes} {t.solo.votes}</Text>
                    {isMine && <Text style={duelStyles.yourPickTxt}>❤️ {t.common.yourPick}</Text>}
                  </View>
                </View>
              )}
            </TouchableOpacity>
          );
        })}

        {/* ── Host: next question ───────────────────────────── */}
        {isHost && (
          <View style={styles.nextQWrap}>
            <View style={styles.nextQDivider} />
            <Text style={[styles.nextQHint, isRtl && styles.rtl]}>{t.fanstage.hostOnly}</Text>
            <TouchableOpacity style={[styles.nextQBtn, flexRow(isRtl)]} onPress={handleNextQuestion} activeOpacity={0.85}>
              <Text style={styles.nextQIcon}>⏭</Text>
              <Text style={styles.nextQTxt}>{t.fanstage.nextQuestion}</Text>
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

// ── Duel card styles ─────────────────────────────────────────────
const duelStyles = StyleSheet.create({
  card: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.lg,
    marginBottom: Spacing.md,
    gap: Spacing.sm,
    overflow: "hidden",
  },
  cardWinner: { borderColor: Colors.amber, backgroundColor: Colors.amberDim },
  cardMine:   { borderColor: Colors.accent },
  winnerGlow: { position: "absolute", top: 0, left: 0, right: 0, height: 3, backgroundColor: Colors.amber },

  cardHeader: { alignItems: "center", justifyContent: "space-between" },
  styleBadge: { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: BorderRadius.full, paddingHorizontal: 10, paddingVertical: 4 },
  styleBadgeEmoji: { fontSize: 13 },
  styleBadgeTxt:   { ...Typography.caption, fontWeight: "600" },
  leadingBadge: { flexDirection: "row", alignItems: "center", backgroundColor: "rgba(217,119,6,0.2)", borderRadius: BorderRadius.full, paddingHorizontal: 9, paddingVertical: 3 },
  leadingTxt:   { fontSize: 11, fontWeight: "800", color: Colors.amber },

  answerTxt: { fontSize: 17, fontWeight: "600", color: Colors.text, lineHeight: 25 },

  voteRow: { alignItems: "center", gap: Spacing.sm, marginTop: 4 },
  heartBtn: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: Colors.surfaceHigh,
    borderWidth: 1,
    borderColor: Colors.border,
    justifyContent: "center",
    alignItems: "center",
  },
  heartIcon:  { fontSize: 24 },
  voteHint:   { ...Typography.caption, color: Colors.muted, fontWeight: "600" },

  resultWrap:  { marginTop: 4, gap: 6 },
  track:       { height: 10, backgroundColor: Colors.border, borderRadius: BorderRadius.full, overflow: "hidden" },
  fill:        { height: "100%", borderRadius: BorderRadius.full },
  resultMeta:  { alignItems: "center", gap: Spacing.sm },
  pctTxt:      { fontSize: 16, fontWeight: "900" },
  votesTxt:    { ...Typography.caption, color: Colors.muted, fontWeight: "600" },
  yourPickTxt: { ...Typography.caption, color: "#BE185D", fontWeight: "700", marginLeft: "auto" },
});

// ── Styles ─────────────────────────────────────────────────────
const styles = StyleSheet.create({
  root:    { flex: 1, backgroundColor: Colors.bg },
  content: { paddingHorizontal: Spacing.md, paddingBottom: 80 },

  topBar:  { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: Spacing.md },
  backBtn: {
    width: 34, height: 34, borderRadius: 17,
    backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border,
    justifyContent: "center", alignItems: "center",
  },
  backTxt: { fontSize: 15, color: Colors.sub, fontWeight: "700" },

  langPill:  { flexDirection: "row", backgroundColor: Colors.surface, borderRadius: BorderRadius.full, borderWidth: 1, borderColor: Colors.border, padding: 3, gap: 2 },
  langBtn:   { paddingHorizontal: 10, paddingVertical: 4, borderRadius: BorderRadius.full },
  langBtnOn: { backgroundColor: Colors.accent },
  langTxt:   { ...Typography.label, color: Colors.muted, fontWeight: "700" },
  langTxtOn: { color: "#fff" },

  hostToggle:      { flexDirection: "row", alignItems: "center", gap: 8, alignSelf: "flex-start", backgroundColor: Colors.surface, borderRadius: BorderRadius.full, paddingHorizontal: 12, paddingVertical: 6, borderWidth: 1, borderColor: Colors.border, marginBottom: Spacing.md },
  hostToggleOn:    { borderColor: Colors.amber, backgroundColor: Colors.amberDim },
  hostToggleIcon:  { fontSize: 14 },
  hostToggleTxt:   { ...Typography.caption, color: Colors.muted, fontWeight: "600" },
  hostToggleTxtOn: { color: Colors.amber },

  influencerCard: { backgroundColor: Colors.surface, borderRadius: BorderRadius.xl, padding: Spacing.lg, marginBottom: Spacing.md, borderWidth: 1, borderColor: Colors.border, gap: Spacing.md },
  influencerTop:  { flexDirection: "row", alignItems: "center", gap: Spacing.md },
  avatarWrap:     { position: "relative" },
  avatarRing:     { width: 68, height: 68, borderRadius: 34, padding: 3, backgroundColor: Colors.accent, justifyContent: "center", alignItems: "center" },
  avatar:         { width: 62, height: 62, borderRadius: 31, backgroundColor: "#0E0E1C", justifyContent: "center", alignItems: "center" },
  avatarEmoji:    { fontSize: 32 },
  liveBadge:      { position: "absolute", bottom: -4, right: -4, flexDirection: "row", alignItems: "center", gap: 3, backgroundColor: Colors.red, borderRadius: BorderRadius.full, paddingHorizontal: 6, paddingVertical: 2, borderWidth: 1.5, borderColor: Colors.bg },
  liveDot:        { width: 5, height: 5, borderRadius: 3, backgroundColor: "#fff" },
  liveTxt:        { fontSize: 9, fontWeight: "900", color: "#fff", letterSpacing: 0.5 },
  influencerMeta: { flex: 1, gap: 2 },
  nameRow:        { flexDirection: "row", alignItems: "center", gap: 6 },
  influencerName: { fontSize: 18, fontWeight: "800", color: Colors.text },
  verifiedBadge:  { fontSize: 14, color: Colors.accent, backgroundColor: Colors.accentDim, width: 20, height: 20, borderRadius: 10, textAlign: "center", lineHeight: 20, overflow: "hidden" },
  influencerHandle:    { ...Typography.caption, color: Colors.muted },
  influencerFollowers: { ...Typography.caption, color: Colors.sub, fontWeight: "600" },

  questionWrap:   { borderTopWidth: 1, borderTopColor: Colors.border, paddingTop: Spacing.md, gap: 6 },
  questionHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  subLabel:       { ...Typography.label, color: Colors.accent, textTransform: "uppercase", letterSpacing: 1.2 },
  qIndexTxt:      { ...Typography.caption, color: Colors.muted, fontWeight: "700" },
  questionTxt:    { fontSize: 18, fontWeight: "700", color: Colors.text, lineHeight: 26 },

  nextQWrap:    { marginTop: Spacing.md, gap: Spacing.sm },
  nextQDivider: { height: 1, backgroundColor: Colors.border, marginBottom: Spacing.sm },
  nextQHint:    { ...Typography.caption, color: Colors.muted, textAlign: "center", marginBottom: 2 },
  nextQBtn: {
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10,
    backgroundColor: Colors.amberDim, borderRadius: BorderRadius.lg, paddingVertical: 16,
    borderWidth: 1.5, borderColor: Colors.amber,
    shadowColor: Colors.amber, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.25, shadowRadius: 12, elevation: 4,
  },
  nextQIcon: { fontSize: 20 },
  nextQTxt:  { fontSize: 17, fontWeight: "800", color: Colors.amber },

  rtl: { textAlign: "right", writingDirection: "rtl" },
});
