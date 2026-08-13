// components/JourneyCard.tsx
// "🗺️ Kategorie-Reisen" — the Heute screen section (below the Zeitkapsel
// card) listing thematic series of 8 curated, personal questions a player
// works through at their own pace, answering as many per day as they
// like. See supabase/sql/category_journeys.sql for the schema/RPCs.
//
// Structure mirrors components/TimeCapsuleCard.tsx: focus-refetch (so
// progress made in one visit shows up immediately if the player leaves
// and comes back), hidden entirely for guests (every RPC here is
// auth.uid()-gated), native-driver-only animations.

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  TextInput,
  Modal,
  ActivityIndicator,
  StyleSheet,
  Animated,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import { LinearGradient } from "expo-linear-gradient";
import { Colors, Spacing, Typography, BorderRadius } from "../constants/design";
import { useAuthStore } from "../store";
import { translations, type Lang } from "../lib/i18n";
import { flexRow } from "../lib/rtl";
import { journeys as journeysApi, type Journey, type JourneyQuestion, type JourneyAnswer } from "../lib/supabase";
import { showAlert } from "../lib/alert";

const MAX_LEN = 500;

// Tile restyle (2026-08 "bring color back" pass) — same treatment as
// TimeCapsuleCard.tsx's tile, teal instead of amber. Static gradient/
// flourish, no Animated.Value involved.
const JOURNEY_TEAL = "#5DCAA5";
const JOURNEY_TEAL_LIGHT = "#B8F0DD";
const JOURNEY_GRADIENT: [string, string] = [JOURNEY_TEAL + "33", Colors.surface];

function pickLang(de: string, ar: string, en: string | null, lang: Lang): string {
  if (lang === "DE") return de;
  if (lang === "AR") return ar;
  return en ?? de;
}

function journeyTitle(j: Journey, lang: Lang): string {
  return pickLang(j.title_de, j.title_ar, j.title_en, lang);
}

function journeyDescription(j: Journey, lang: Lang): string {
  return pickLang(j.description_de, j.description_ar, j.description_en, lang);
}

function questionText(q: JourneyQuestion, lang: Lang): string {
  return pickLang(q.question_de, q.question_ar, q.question_en, lang);
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.substring(0, 2), 16);
  const g = parseInt(clean.substring(2, 4), 16);
  const b = parseInt(clean.substring(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

// ── Root: fetches the active journey list, hosts the answer modal ──
export function JourneyCard({ lang }: { lang: Lang }) {
  const t = translations[lang];
  const isRtl = lang === "AR";
  const currentUser = useAuthStore((s) => s.user);

  const [list, setList] = useState<Journey[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Journey | null>(null);
  // Compact "MEHR ENTDECKEN" tile (see app/(tabs)/index.tsx) opens this
  // list-picker modal first — the underlying per-journey answer flow
  // (JourneyRow → JourneyModal below) is unchanged, just moved one tap
  // deeper instead of sitting inline on Heute.
  const [listVisible, setListVisible] = useState(false);

  const fetchList = async () => {
    try {
      const rows = await journeysApi.getActive();
      setList(rows);
    } catch (err) {
      console.error("[JourneyCard] getActive failed:", err);
      setList((prev) => prev ?? []);
    } finally {
      setLoading(false);
    }
  };

  // Same poll-on-focus pattern as TimeCapsuleCard. The list is also
  // refetched the moment the modal closes (see onClose above) — this
  // additionally covers coming back to the Heute tab after answering
  // elsewhere in a longer session.
  useFocusEffect(
    useCallback(() => {
      if (!currentUser) { setLoading(false); return; }
      setLoading(true);
      let cancelled = false;
      journeysApi.getActive()
        .then((rows) => { if (!cancelled) setList(rows); })
        .catch((err) => {
          console.error("[JourneyCard] getActive failed:", err);
          if (!cancelled) setList((prev) => prev ?? []);
        })
        .finally(() => { if (!cancelled) setLoading(false); });
      return () => { cancelled = true; };
    }, [currentUser?.id])
  );

  if (!currentUser) return null;
  if (loading || list === null || list.length === 0) return null;

  // "Aktiv" = a journey the player has actually started (and not yet
  // finished) — not just any journey admin currently offers (every
  // journey in `list` counts as "active" server-side, see
  // get_active_journeys in category_journeys.sql). Zero of those means
  // nothing started yet, so the tile invites discovery instead.
  const activeCount = list.filter((j) => j.current_question_index > 0 && !j.is_completed).length;

  return (
    <View style={styles.tileWrap}>
      <TouchableOpacity style={styles.tile} onPress={() => setListVisible(true)} activeOpacity={0.85}>
        <LinearGradient
          colors={JOURNEY_GRADIENT}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFillObject}
        />
        <Text style={[styles.tileFlourish, { [isRtl ? "left" : "right"]: -6 } as any]}>🗺️</Text>
        <Text style={styles.tileIcon}>🗺️</Text>
        <Text style={[styles.tileLabel, isRtl && styles.rtl]} numberOfLines={1}>{t.journeys.tileLabel}</Text>
        <Text style={[styles.tileStatus, isRtl && styles.rtl]} numberOfLines={1}>
          {activeCount > 0 ? t.journeys.tileActiveStatus(activeCount) : t.journeys.tileDiscoverStatus}
        </Text>
      </TouchableOpacity>

      <Modal visible={listVisible} transparent animationType="fade" onRequestClose={() => setListVisible(false)}>
        <View style={styles.overlay}>
          <View style={styles.listModalCard}>
            <TouchableOpacity
              style={[styles.closeBtn, isRtl ? styles.closeBtnLeft : styles.closeBtnRight]}
              onPress={() => setListVisible(false)}
              activeOpacity={0.7}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Text style={styles.closeBtnTxt}>✕</Text>
            </TouchableOpacity>
            <Text style={[styles.title, isRtl && styles.rtl]}>{t.journeys.sectionTitle}</Text>
            <ScrollView style={styles.listScroll}>
              <View style={styles.list}>
                {list.map((j) => (
                  <JourneyRow key={j.id} lang={lang} journey={j} onPress={() => setSelected(j)} />
                ))}
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      <JourneyModal
        journey={selected}
        lang={lang}
        onClose={() => { setSelected(null); fetchList(); }}
      />
    </View>
  );
}

// ── One journey row: icon, title, description, progress bar ──
function JourneyRow({ lang, journey, onPress }: { lang: Lang; journey: Journey; onPress: () => void }) {
  const t = translations[lang];
  const isRtl = lang === "AR";
  const ratio = journey.total_questions > 0
    ? Math.min(1, journey.current_question_index / journey.total_questions)
    : 0;

  return (
    <TouchableOpacity
      style={[styles.row, { borderColor: hexToRgba(journey.color, 0.35), backgroundColor: hexToRgba(journey.color, 0.08) }]}
      onPress={onPress}
      activeOpacity={0.85}
    >
      <View style={[styles.rowHeader, flexRow(isRtl)]}>
        <View style={[styles.iconWrap, { backgroundColor: hexToRgba(journey.color, 0.2), borderColor: journey.color }]}>
          <Text style={styles.iconTxt}>{journey.icon}</Text>
        </View>
        <View style={styles.rowTextWrap}>
          <Text style={[styles.rowTitle, isRtl && styles.rtl]} numberOfLines={1}>
            {journeyTitle(journey, lang)}
          </Text>
          <Text style={[styles.rowDesc, isRtl && styles.rtl]} numberOfLines={2}>
            {journeyDescription(journey, lang)}
          </Text>
        </View>
      </View>

      <View style={styles.progressTrack}>
        <View
          style={[
            styles.progressFill,
            { width: `${ratio * 100}%`, backgroundColor: journey.color },
          ]}
        />
      </View>
      <Text style={[styles.progressLabel, isRtl && styles.rtl]}>
        {journey.is_completed
          ? t.journeys.completedLabel
          : t.journeys.progressLabel(journey.current_question_index, journey.total_questions)}
      </Text>
    </TouchableOpacity>
  );
}

// ── Answer modal: current question -> submit -> next question or
// completion celebration. Reopening an already-completed journey shows
// a static review instead (no XP/badge re-animation — those already
// happened the one time this call's is_completed flipped true). ──
function JourneyModal({
  journey, lang, onClose,
}: {
  journey: Journey | null; lang: Lang; onClose: () => void;
}) {
  const t = translations[lang];
  const isRtl = lang === "AR";

  const [questions, setQuestions] = useState<JourneyQuestion[] | null>(null);
  const [pastAnswers, setPastAnswers] = useState<JourneyAnswer[] | null>(null);
  const [questionsLoading, setQuestionsLoading] = useState(true);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [completedThisSession, setCompletedThisSession] = useState(false);
  const [answerText, setAnswerText] = useState("");
  const [busy, setBusy] = useState(false);

  const celebrateScale = useRef(new Animated.Value(0.6)).current;
  const celebrateOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!journey) return;
    setCurrentIndex(journey.current_question_index);
    setCompletedThisSession(false);
    setAnswerText("");
    setBusy(false);
    setQuestionsLoading(true);
    setPastAnswers(null);
    (async () => {
      try {
        const qs = await journeysApi.getQuestions(journey.id);
        setQuestions(qs);
      } catch (err) {
        console.error("[JourneyCard] getQuestions failed:", err);
        setQuestions([]);
      } finally {
        setQuestionsLoading(false);
      }
    })();
    if (journey.is_completed) {
      journeysApi.getAnswers(journey.id)
        .then(setPastAnswers)
        .catch((err) => { console.error("[JourneyCard] getAnswers failed:", err); setPastAnswers([]); });
    }
  }, [journey?.id]);

  if (!journey) return null;

  const handleSubmit = async () => {
    if (!answerText.trim() || busy) return;
    setBusy(true);
    try {
      const result = await journeysApi.submitAnswer(journey.id, currentIndex, answerText.trim());
      setAnswerText("");
      // The parent's list refetches when the modal actually closes (see
      // JourneyCard's onClose above), not per-answer — nothing here is
      // visible behind the modal while it's open anyway, and this avoids
      // the parent ever swapping `journey` out for a new object mid-flow.
      if (result.is_completed) {
        setCompletedThisSession(true);
        celebrateScale.setValue(0.6);
        celebrateOpacity.setValue(0);
        Animated.parallel([
          Animated.spring(celebrateScale, { toValue: 1, useNativeDriver: true, bounciness: 10, speed: 10 }),
          Animated.timing(celebrateOpacity, { toValue: 1, duration: 300, useNativeDriver: true }),
        ]).start();
      } else {
        setCurrentIndex(result.new_index);
      }
    } catch (err) {
      console.error("[JourneyCard] submitAnswer failed:", err);
      showAlert("", t.journeys.submitFailedMsg);
    } finally {
      setBusy(false);
    }
  };

  // Reopened after already being completed in an earlier session — show
  // the static review, not the celebration (that already played once).
  const isReviewingPastCompletion = journey.is_completed && !completedThisSession;

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.modalKav}>
          <View style={[styles.modalCard, { borderColor: hexToRgba(journey.color, 0.4) }]}>
            <TouchableOpacity
              style={[styles.closeBtn, isRtl ? styles.closeBtnLeft : styles.closeBtnRight]}
              onPress={onClose}
              activeOpacity={0.7}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Text style={styles.closeBtnTxt}>✕</Text>
            </TouchableOpacity>

            {questionsLoading ? (
              <ActivityIndicator size="small" color={journey.color} />
            ) : completedThisSession ? (
              <Animated.View style={[styles.celebrateWrap, { opacity: celebrateOpacity, transform: [{ scale: celebrateScale }] }]}>
                <Text style={styles.celebrateIcon}>{journey.icon}</Text>
                <Text style={[styles.completionTitle, isRtl && styles.rtl]}>{t.journeys.completionTitle}</Text>
                <Text style={[styles.completionXp, { color: journey.color }]}>{t.journeys.completionXpMsg(50)}</Text>
                <Text style={[styles.completionBadge, isRtl && styles.rtl]}>{t.journeys.completionBadgeMsg}</Text>
                <TouchableOpacity style={[styles.submitBtn, { backgroundColor: journey.color }]} onPress={onClose} activeOpacity={0.85}>
                  <Text style={styles.submitBtnTxt}>{t.journeys.completionDoneBtn}</Text>
                </TouchableOpacity>
              </Animated.View>
            ) : isReviewingPastCompletion ? (
              <>
                <Text style={[styles.modalTitle, isRtl && styles.rtl]}>{journeyTitle(journey, lang)}</Text>
                <Text style={[styles.completedLabel, { color: journey.color }, isRtl && styles.rtl]}>{t.journeys.completedLabel}</Text>
                <ScrollView style={styles.reviewScroll}>
                  {(questions ?? []).map((q) => {
                    const answer = pastAnswers?.find((a) => a.question_index === q.order_index - 1);
                    return (
                      <View key={q.id} style={styles.reviewItem}>
                        <Text style={[styles.reviewQuestion, isRtl && styles.rtl]}>{questionText(q, lang)}</Text>
                        <Text style={[styles.reviewAnswer, isRtl && styles.rtl]}>{answer?.answer_text ?? "—"}</Text>
                      </View>
                    );
                  })}
                </ScrollView>
              </>
            ) : (() => {
              const currentQuestion = (questions ?? []).find((q) => q.order_index === currentIndex + 1);
              if (!currentQuestion) {
                return <Text style={[styles.modalTitle, isRtl && styles.rtl]}>{t.journeys.loadFailedMsg}</Text>;
              }
              return (
                <>
                  <Text style={[styles.questionCounter, { color: journey.color }, isRtl && styles.rtl]}>
                    {/* questions.length, not journey.total_questions — the
                        modal has the real fetched count in hand, and
                        submit_journey_answer's own completion gate counts
                        actual rows too (see category_journeys.sql), so
                        this can never read e.g. "Frage 9 von 8". */}
                    {t.journeys.questionCounter(currentIndex + 1, (questions ?? []).length)}
                  </Text>
                  <Text style={[styles.modalTitle, isRtl && styles.rtl]}>{questionText(currentQuestion, lang)}</Text>
                  <TextInput
                    style={[styles.modalInput, isRtl && styles.rtl]}
                    placeholder={t.journeys.placeholder}
                    placeholderTextColor={Colors.muted}
                    value={answerText}
                    onChangeText={(v) => setAnswerText(v.slice(0, MAX_LEN))}
                    multiline
                    maxLength={MAX_LEN}
                  />
                  <Text style={styles.charCounter}>{t.journeys.charCounter(answerText.length, MAX_LEN)}</Text>
                  <TouchableOpacity
                    style={[styles.submitBtn, { backgroundColor: journey.color }, !answerText.trim() && styles.submitBtnDisabled]}
                    onPress={handleSubmit}
                    activeOpacity={0.85}
                    disabled={busy || !answerText.trim()}
                  >
                    {busy
                      ? <ActivityIndicator size="small" color="#fff" />
                      : <Text style={styles.submitBtnTxt}>{t.journeys.submitBtn}</Text>}
                  </TouchableOpacity>
                </>
              );
            })()}
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  title: { ...Typography.h2, color: Colors.text, marginBottom: Spacing.sm },
  rtl: { textAlign: "right", writingDirection: "rtl" },

  // ── Compact "MEHR ENTDECKEN" tile — see app/(tabs)/index.tsx, which
  // renders this side-by-side with TimeCapsuleCard's own tile. flex:1 so
  // both share the row evenly. ──
  tileWrap: { flex: 1 },
  tile: {
    flex: 1,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: JOURNEY_TEAL + "59",
    backgroundColor: Colors.surface,
    paddingVertical: Spacing.md,
    alignItems: "center",
    gap: 4,
    overflow: "hidden",
  },
  tileFlourish: { position: "absolute", bottom: -14, fontSize: 56, opacity: 0.15 },
  tileIcon: { fontSize: 22 },
  tileLabel: { ...Typography.caption, color: JOURNEY_TEAL_LIGHT, fontWeight: "700" },
  tileStatus: { ...Typography.label, color: JOURNEY_TEAL + "99" },

  // ── List-picker modal, opened from the tile ──
  listModalCard: {
    width: "100%",
    maxWidth: 400,
    backgroundColor: Colors.bg,
    borderRadius: BorderRadius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.lg,
    gap: Spacing.sm,
    maxHeight: "80%",
  },
  listScroll: { flexGrow: 0 },

  list: { gap: Spacing.sm },
  row: {
    borderRadius: BorderRadius.xl,
    borderWidth: 1,
    padding: Spacing.md,
    gap: Spacing.xs,
  },
  rowHeader: { alignItems: "center", gap: Spacing.sm },
  iconWrap: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  iconTxt: { fontSize: 20 },
  rowTextWrap: { flex: 1 },
  rowTitle: { ...Typography.h3, color: Colors.text },
  rowDesc: { ...Typography.caption, color: Colors.sub, marginTop: 1 },

  progressTrack: { height: 5, borderRadius: 3, backgroundColor: Colors.surfaceHigh, overflow: "hidden", marginTop: 2 },
  progressFill: { height: "100%", borderRadius: 3 },
  progressLabel: { ...Typography.label, color: Colors.muted },

  // ── Modal ──
  overlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.75)", alignItems: "center", justifyContent: "center", padding: Spacing.lg },
  modalKav: { width: "100%", maxWidth: 400 },
  modalCard: {
    width: "100%",
    backgroundColor: Colors.bg,
    borderRadius: BorderRadius.xl,
    borderWidth: 1,
    padding: Spacing.lg,
    gap: Spacing.sm,
    maxHeight: "85%",
  },
  closeBtn: { position: "absolute", top: Spacing.sm, zIndex: 1, padding: Spacing.xs },
  closeBtnRight: { right: Spacing.sm },
  closeBtnLeft: { left: Spacing.sm },
  closeBtnTxt: { color: Colors.muted, fontSize: 16, fontWeight: "700" },

  questionCounter: { ...Typography.label, fontWeight: "700" },
  modalTitle: { ...Typography.h3, color: Colors.text, marginTop: 2, marginBottom: Spacing.xs },
  modalInput: {
    minHeight: 90,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.sm,
    color: Colors.text,
    textAlignVertical: "top",
  },
  charCounter: { ...Typography.caption, color: Colors.muted, textAlign: "right" },

  submitBtn: { borderRadius: BorderRadius.md, paddingVertical: 12, alignItems: "center", marginTop: Spacing.xs },
  submitBtnDisabled: { opacity: 0.4 },
  submitBtnTxt: { ...Typography.button, color: "#fff" },

  // ── Completion celebration ──
  celebrateWrap: { alignItems: "center", gap: Spacing.xs, paddingVertical: Spacing.sm },
  celebrateIcon: { fontSize: 44 },
  completionTitle: { ...Typography.h2, color: Colors.text, textAlign: "center" },
  completionXp: { ...Typography.h3, fontWeight: "800" },
  completionBadge: { ...Typography.body, color: Colors.sub, textAlign: "center", marginBottom: Spacing.xs },

  // ── Review (already completed) ──
  completedLabel: { ...Typography.caption, fontWeight: "700", marginBottom: Spacing.xs },
  reviewScroll: { maxHeight: 340 },
  reviewItem: { marginBottom: Spacing.sm },
  reviewQuestion: { ...Typography.caption, color: Colors.muted, fontWeight: "700", marginBottom: 2 },
  reviewAnswer: { ...Typography.body, color: Colors.text },
});
