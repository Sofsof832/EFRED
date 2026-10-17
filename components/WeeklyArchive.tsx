// components/WeeklyArchive.tsx
// "Letzte Woche" — a discovery archive of the past 7 days' daily
// questions, mounted on Home/Heute right below the Community section (see
// app/(tabs)/index.tsx). Fetches once on mount (get_weekly_archive, see
// supabase/sql/weekly_archive.sql). A horizontal day strip (newest first)
// lets a player jump to any day; cards below show only that day's 1-3
// questions, most-answered first — the RPC's own date-desc/slot-asc order
// is just the fallback tie-break once sorted by answer_count.
//
// Catch-up flow: tapping an unanswered question's "Jetzt nachholen" opens
// a single-step modal (style + text together, unlike the daily flow's two
// phases — there's no timer/urgency here, so the extra step buys nothing).
// Submitting reuses answers.submit (room_id stays undefined, so it lands
// in feed/profile exactly like a same-day answer) but awards HALF the
// normal answer XP via a dedicated 'archive_answer' event — see
// weekly_archive.sql's award_xp_event for why full credit would blunt the
// same-day streak incentive. Deliberately does NOT call
// recordAnswerSubmitted()/addXP("answer") — those are the streak/XP path
// for TODAY's question specifically, and a backfilled past answer must
// never let a player who skipped today keep their streak alive for free.

import React, { useEffect, useState } from "react";
import {
  View, Text, TouchableOpacity, TextInput, Modal, ScrollView, StyleSheet,
  ActivityIndicator, KeyboardAvoidingView, Platform,
} from "react-native";
import { useRouter } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import { Colors, Spacing, Typography, BorderRadius, StyleColors, textOn, type StyleKey } from "../constants/design";
import { translations, type Lang } from "../lib/i18n";
import { flexRow } from "../lib/rtl";
import { questions as questionsApi, answers as answersApi, auth, supabase } from "../lib/supabase";
import { recordAnswerPersisted } from "../lib/firstAnswer";
import { publicationKey, isDuplicateDailyAnswerError } from "../lib/dailyAnswerGuard";
import type { Enums } from "../lib/database.types";
import { useAuthStore, useProgressStore } from "../store";
import { showAlert, confirmAlert } from "../lib/alert";
import { maybeShowSignupNudge } from "../lib/signupNudge";
import { SectionHeaderLine } from "./SectionHeaderLine";
import { QuestionAttribution } from "./QuestionAttribution";

interface WeeklyArchiveProps {
  lang: Lang;
}

interface ArchiveRow {
  question_id: string;
  text_de: string;
  text_ar: string;
  text_en: string | null;
  daily_date: string;
  daily_slot: number;
  answer_count: number;
  comment_count: number;
  top_answer_text: string | null;
  top_answer_username: string | null;
  top_answer_style: string | null;
  top_answer_votes: number | null;
  my_answer_id: string | null;
  my_answer_text: string | null;
  submitted_by_user_id: string | null;
  show_author: boolean;
  submitter_username: string | null;
}

const STYLE_META: { key: StyleKey; emoji: string }[] = [
  { key: "funny",   emoji: "😂" },
  { key: "honest",  emoji: "💙" },
  { key: "brave",   emoji: "🔥" },
  { key: "empathy", emoji: "🤝" },
];

const CATCH_UP_XP = 5;

const ANSWERED_GRADIENT: [string, string] = [Colors.accent + "2E", Colors.surfaceHigh];

function pickQuestionText(row: ArchiveRow, lang: Lang): string {
  if (lang === "DE") return row.text_de;
  if (lang === "AR") return row.text_ar;
  return row.text_en ?? row.text_de;
}

// Local (not UTC) YYYY-MM-DD — Date#toISOString would roll the date back a
// day for anyone west of UTC, same trap the RPC's own header comment warns
// about for daily_date. Keeps the day-strip's generated tile dates and the
// server's `daily_date` strings comparable as plain strings.
function toLocalISODate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function WeeklyArchive({ lang }: WeeklyArchiveProps) {
  const t = translations[lang];
  const isRtl = lang === "AR";
  const router = useRouter();
  const currentUser = useAuthStore((s) => s.user);

  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<ArchiveRow[]>([]);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await questionsApi.getWeeklyArchive(7);
        if (!cancelled) {
          setRows(data);
          // The RPC orders by daily_date desc, so the first row (if any)
          // is the most recent day with data — the sensible default tab.
          setSelectedDate(data.length > 0 ? data[0].daily_date : null);
        }
      } catch {
        if (!cancelled) { setRows([]); setSelectedDate(null); }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  // ── Catch-up modal state ──────────────────────────────────────
  const [catchUpTarget, setCatchUpTarget] = useState<ArchiveRow | null>(null);
  const [catchUpStyle, setCatchUpStyle] = useState<StyleKey | null>(null);
  const [catchUpInput, setCatchUpInput] = useState("");
  const [catchUpSubmitting, setCatchUpSubmitting] = useState(false);

  const closeCatchUp = () => {
    if (catchUpSubmitting) return;
    setCatchUpTarget(null);
    setCatchUpStyle(null);
    setCatchUpInput("");
  };

  // Restores a held catch-up draft once the player has an account —
  // reopens the same question's modal pre-filled, rather than
  // auto-submitting, so they can review before tapping send again
  // themselves. Waits for `rows` to have loaded (fetch effect above) so a
  // draft isn't dropped just because it fired before the archive data
  // was back; if the matching question isn't in `rows` even after that
  // (aged out of the 7-day window while they were away), the draft is
  // cleared anyway — there's no modal left to reopen it into.
  useEffect(() => {
    if (!currentUser || rows.length === 0) return;
    const draft = useAuthStore.getState().pendingAnswerDraft;
    if (!draft) return;
    // Same question AND the same archived publication (a question can be
    // published again on a later day); drafts from older app versions carry
    // no day and match by question, as before.
    const match = rows.find((r) => r.question_id === draft.questionId && (!draft.dailyDate || r.daily_date === draft.dailyDate));
    if (match) {
      setCatchUpTarget(match);
      setCatchUpStyle(draft.style as StyleKey);
      setCatchUpInput(draft.text);
    }
    useAuthStore.getState().setPendingAnswerDraft(null);
  }, [currentUser, rows]);

  // Same account requirement as the main daily flow (see
  // app/(tabs)/index.tsx's submitAnswer) — this catch-up path calls the
  // exact same answers.submit(), with room_id undefined, so it's the same
  // room_id IS NULL branch daily_answers_require_account.sql now gates.
  // A guest normally already saw maybeShowSignupNudge's earlier prompt
  // (style chip tap / input focus below); this is the unauthenticated
  // safety net for the rare case they reach send without triggering it.
  const handleCatchUpSubmit = async () => {
    if (!catchUpTarget || !catchUpStyle || !catchUpInput.trim() || catchUpSubmitting) return;
    if (!currentUser) {
      useAuthStore.getState().setPendingAnswerDraft({
        questionId: catchUpTarget.question_id,
        dailyDate: catchUpTarget.daily_date,
        text: catchUpInput,
        style: catchUpStyle,
      });
      confirmAlert({
        title: t.home.answerRequiresAccountTitle,
        message: t.home.answerRequiresAccountMsg,
        confirmLabel: t.home.createAccountCta,
        cancelLabel: t.notifications.prePromptLater,
        onConfirm: () => router.push("/(tabs)/profile"),
      });
      return;
    }
    setCatchUpSubmitting(true);
    try {
      const real = await answersApi.submit({
        question_id: catchUpTarget.question_id,
        text: catchUpInput.trim(),
        style: catchUpStyle,
        language: lang.toLowerCase() as Enums<"language_code">,
        // The archived publication being caught up on — validated
        // server-side (daily_answer_publication.sql: a real publication of
        // this question within the archive window), one answer per day.
        daily_date: catchUpTarget.daily_date,
      });

      // First-answer funnel (lib/firstAnswer.ts) — a catch-up answer can be
      // an account's first non-room answer too. Fire-and-forget, never throws.
      void recordAnswerPersisted(currentUser.id, real.id, "weekly_archive", {
        question_id: catchUpTarget.question_id,
        language: lang,
      });

      // Best-effort reduced-XP award + local device history — never blocks
      // the card from updating even if either fails (same "best-effort
      // sync" reasoning as app/(tabs)/index.tsx's syncXPToBackend).
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (user) {
          await auth.awardXP("archive_answer");
          const fresh = await auth.getUser();
          if (fresh) {
            useProgressStore.getState().setFromDB(
              fresh.xp, fresh.level, fresh.streak_days, fresh.total_answers,
              fresh.streak_last ?? null, fresh.win_streak ?? undefined
            );
          }
        }
      } catch {
        // Server XP sync is best-effort; the answer itself already saved.
      }
      useAuthStore.getState().addAnsweredQuestionId(publicationKey(catchUpTarget.question_id, catchUpTarget.daily_date));
      useAuthStore.getState().addAnswerToHistory({
        question: pickQuestionText(catchUpTarget, lang),
        answer: real.text,
        style: catchUpStyle,
        xp: CATCH_UP_XP,
        date: new Date().toISOString(),
        won: false,
      });

      // Header stats, the "offen" pill, and the day tile's amber border all
      // derive from `rows` on every render, so this one update is enough —
      // no separate stats refetch/decrement to keep in sync.
      setRows((prev) => prev.map((r) => (
        r.question_id === catchUpTarget.question_id && r.daily_date === catchUpTarget.daily_date
          ? { ...r, my_answer_id: real.id, my_answer_text: real.text, answer_count: r.answer_count + 1 }
          : r
      )));
      closeCatchUp();
    } catch (err) {
      // Already answered this publication (e.g. on another device): the DB
      // index rejected it — nothing saved, and no XP (awarded only after a
      // successful save above). Say so instead of a generic failure.
      if (isDuplicateDailyAnswerError(err)) {
        showAlert("", t.home.alreadyAnsweredMsg);
        closeCatchUp();
      } else {
        showAlert("", t.weeklyArchive.submitFailedMsg);
      }
    } finally {
      setCatchUpSubmitting(false);
    }
  };

  // ── Group by date ────────────────────────────────────────────
  const groupsByDate = new Map<string, ArchiveRow[]>();
  for (const row of rows) {
    const list = groupsByDate.get(row.daily_date);
    if (list) list.push(row); else groupsByDate.set(row.daily_date, [row]);
  }

  // Day-strip tiles: the union of the 7 calendar days (device-local) and
  // whatever dates the server actually returned. Generated separately from
  // server rows because the RPC filters on server `current_date` — if the
  // device's local date disagrees near midnight, this union keeps every
  // returned group reachable by some tile instead of orphaning it.
  const localTileDates: string[] = [];
  {
    const now = new Date();
    for (let i = 1; i <= 7; i++) {
      localTileDates.push(toLocalISODate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - i)));
    }
  }
  const dateSet = new Set<string>(localTileDates);
  for (const row of rows) dateSet.add(row.daily_date);
  const dates = Array.from(dateSet).sort((a, b) => (a < b ? 1 : a > b ? -1 : 0));
  // RTL reads right-to-left, so reversing the (already newest-first) array
  // and keeping normal row layout puts newest at the visually leading
  // (right) edge — no row-reverse/scroll-offset juggling needed.
  const orderedDates = isRtl ? [...dates].reverse() : dates;

  const totalAnswers = rows.reduce((sum, r) => sum + r.answer_count, 0);
  const totalQuestions = rows.length;
  const unansweredCount = rows.filter((r) => r.my_answer_id == null).length;

  const activeRows = (selectedDate ? groupsByDate.get(selectedDate) ?? [] : [])
    .slice()
    .sort((a, b) => b.answer_count - a.answer_count);

  return (
    <View style={styles.section}>
      <View style={[styles.headerRow, flexRow(isRtl)]}>
        <View style={styles.headerLeft}>
          {/* marginBottom:0 — headerLeft's own `gap:2` already spaces this
              from statsLine below it; SectionHeaderLine's default margin
              would otherwise double up that spacing. */}
          <SectionHeaderLine emoji="🗓️" label={t.weeklyArchive.sectionTitle} isRtl={isRtl} style={{ marginBottom: 0 }} />
          {!loading && rows.length > 0 && (
            <Text style={[styles.statsLine, isRtl && styles.rtl]}>
              {t.weeklyArchive.statsLine(totalAnswers, totalQuestions)}
            </Text>
          )}
        </View>
        {!loading && unansweredCount > 0 && (
          <View style={styles.openPill}>
            <Text style={styles.openPillTxt}>{t.weeklyArchive.openPill(unansweredCount)}</Text>
          </View>
        )}
      </View>

      {loading ? (
        <ActivityIndicator size="small" color={Colors.accent} style={{ marginVertical: Spacing.md }} />
      ) : rows.length === 0 ? (
        <Text style={[styles.emptyTxt, isRtl && styles.rtl]}>{t.weeklyArchive.emptyMsg}</Text>
      ) : (
        <>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.dayStripContent}
            style={styles.dayStrip}
          >
            {orderedDates.map((date) => {
              const group = groupsByDate.get(date);
              const hasData = !!group;
              const allAnswered = hasData && group!.every((r) => r.my_answer_id != null);
              const isSelected = date === selectedDate;
              const d = new Date(`${date}T00:00:00`);
              return (
                <TouchableOpacity
                  key={date}
                  disabled={!hasData}
                  onPress={() => setSelectedDate(date)}
                  activeOpacity={0.8}
                  style={[
                    styles.dayTile,
                    !isSelected && hasData && !allAnswered && styles.dayTileUnanswered,
                    isSelected && styles.dayTileSelected,
                    !hasData && styles.dayTileEmpty,
                  ]}
                >
                  <Text
                    style={[
                      styles.dayTileWeekday,
                      !isSelected && hasData && !allAnswered && styles.dayTileWeekdayUnanswered,
                      isSelected && styles.dayTileTextSelected,
                    ]}
                  >
                    {t.weeklyArchive.weekdayAbbr[d.getDay()]}
                  </Text>
                  <Text style={[styles.dayTileNumber, isSelected && styles.dayTileTextSelected]}>
                    {d.getDate()}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          <View style={styles.cardsWrap}>
            {activeRows.map((row) => {
              const questionText = pickQuestionText(row, lang);
              const answered = row.my_answer_id != null;

              if (answered) {
                return (
                  <TouchableOpacity
                    key={row.question_id}
                    onPress={() => router.push(`/question/${row.question_id}`)}
                    activeOpacity={0.85}
                  >
                    <LinearGradient
                      colors={ANSWERED_GRADIENT}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 1 }}
                      style={styles.answeredCard}
                    >
                      <View style={[styles.cardHeaderRow, flexRow(isRtl)]}>
                        <Text style={[styles.questionTxt, styles.questionTxtFlex, isRtl && styles.rtl]} numberOfLines={2}>
                          {questionText}
                        </Text>
                        <View style={styles.answeredBadge}>
                          <Text style={styles.answeredBadgeTxt}>{t.weeklyArchive.answeredBadge}</Text>
                        </View>
                      </View>
                      <QuestionAttribution
                        lang={lang}
                        submittedByUserId={row.submitted_by_user_id}
                        showAuthor={row.show_author}
                        submitterUsername={row.submitter_username}
                        style={styles.archiveCredit}
                      />

                      {!!row.top_answer_text && (
                        <View style={styles.quoteBox}>
                          <Text style={[styles.quoteLabel, isRtl && styles.rtl]}>
                            {t.weeklyArchive.topAnswerLabel(row.top_answer_votes ?? 0)}
                          </Text>
                          <Text style={[styles.quoteTxt, isRtl && styles.rtl]} numberOfLines={2}>
                            "{row.top_answer_text}"
                          </Text>
                          <Text style={[styles.quoteMeta, isRtl && styles.rtl]}>
                            @{row.top_answer_username ?? t.party.guestLabel}
                          </Text>
                        </View>
                      )}

                      <View style={[styles.cardFooterRow, flexRow(isRtl)]}>
                        <Text style={styles.footerTxt}>
                          {t.weeklyArchive.footerStats(row.answer_count, row.comment_count)}
                        </Text>
                        <Text style={styles.viewAllTxt}>{t.weeklyArchive.viewAllCta}</Text>
                      </View>
                    </LinearGradient>
                  </TouchableOpacity>
                );
              }

              return (
                <TouchableOpacity
                  key={row.question_id}
                  style={styles.unansweredCard}
                  onPress={() => router.push(`/question/${row.question_id}`)}
                  activeOpacity={0.85}
                >
                  <Text style={[styles.questionTxt, isRtl && styles.rtl]} numberOfLines={2}>
                    {questionText}
                  </Text>
                  <QuestionAttribution
                    lang={lang}
                    submittedByUserId={row.submitted_by_user_id}
                    showAuthor={row.show_author}
                    submitterUsername={row.submitter_username}
                    style={styles.archiveCredit}
                  />
                  <Text style={[styles.waitingTxt, isRtl && styles.rtl]}>
                    {t.weeklyArchive.waitingLabel(row.answer_count)}
                  </Text>
                  <TouchableOpacity
                    style={styles.catchUpBtn}
                    onPress={() => setCatchUpTarget(row)}
                    activeOpacity={0.85}
                  >
                    <Text style={styles.catchUpBtnTxt}>{t.weeklyArchive.catchUpCta}</Text>
                  </TouchableOpacity>
                </TouchableOpacity>
              );
            })}
          </View>
        </>
      )}

      {/* ── Catch-up modal: style + text in one step (no timer here) ── */}
      <Modal visible={!!catchUpTarget} transparent animationType="fade" onRequestClose={closeCatchUp}>
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <View style={styles.modalSheet}>
            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              <View style={[styles.modalHeaderRow, flexRow(isRtl)]}>
                <Text style={[styles.modalTitle, isRtl && styles.rtl]}>{t.weeklyArchive.modalTitle}</Text>
                <TouchableOpacity onPress={closeCatchUp} style={styles.modalCloseBtn} activeOpacity={0.7}>
                  <Text style={styles.modalCloseTxt}>✕</Text>
                </TouchableOpacity>
              </View>

              {!!catchUpTarget && (
                <Text style={[styles.modalQuestion, isRtl && styles.rtl]}>
                  {pickQuestionText(catchUpTarget, lang)}
                </Text>
              )}

              <View style={[styles.styleRow, flexRow(isRtl)]}>
                {STYLE_META.map((s) => (
                  <TouchableOpacity
                    key={s.key}
                    style={[
                      styles.styleChip,
                      catchUpStyle === s.key && { backgroundColor: StyleColors[s.key], borderColor: StyleColors[s.key] },
                    ]}
                    onPress={() => {
                      setCatchUpStyle(s.key);
                      maybeShowSignupNudge(t, "answer", () => router.push("/(tabs)/profile"));
                    }}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.styleChipEmoji}>{s.emoji}</Text>
                    <Text style={[
                      styles.styleChipTxt,
                      catchUpStyle === s.key && { color: textOn(StyleColors[s.key]) },
                    ]}>
                      {t.common.styles[s.key]}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <TextInput
                style={[styles.modalInput, isRtl && styles.rtl]}
                value={catchUpInput}
                onChangeText={setCatchUpInput}
                onFocus={() => maybeShowSignupNudge(t, "answer", () => router.push("/(tabs)/profile"))}
                placeholder={t.home.placeholder}
                placeholderTextColor={Colors.muted}
                maxLength={150}
                multiline
              />
              <Text style={styles.xpHintTxt}>{t.weeklyArchive.xpHint(CATCH_UP_XP)}</Text>

              <TouchableOpacity
                style={[
                  styles.modalSubmitBtn,
                  (!catchUpStyle || !catchUpInput.trim() || catchUpSubmitting) && styles.modalSubmitBtnOff,
                ]}
                onPress={handleCatchUpSubmit}
                disabled={!catchUpStyle || !catchUpInput.trim() || catchUpSubmitting}
                activeOpacity={0.85}
              >
                {catchUpSubmitting
                  ? <ActivityIndicator size="small" color={Colors.text} />
                  : <Text style={styles.modalSubmitTxt}>{t.common.submitAnswer}</Text>}
              </TouchableOpacity>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { marginBottom: Spacing.lg },
  rtl: { textAlign: "right", writingDirection: "rtl" },

  headerRow: { alignItems: "flex-start", justifyContent: "space-between" },
  headerLeft: { flex: 1, gap: 2 },
  statsLine: { ...Typography.caption, color: Colors.sub },

  openPill: {
    backgroundColor: Colors.gold + "22",
    borderRadius: BorderRadius.full,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 4,
  },
  openPillTxt: { ...Typography.label, color: Colors.gold, fontWeight: "800" },

  emptyTxt: { ...Typography.body, color: Colors.muted, textAlign: "center", marginTop: Spacing.sm },

  dayStrip: { marginTop: Spacing.sm },
  dayStripContent: { gap: Spacing.xs, paddingVertical: 2 },
  dayTile: {
    width: 46,
    paddingVertical: Spacing.xs,
    borderRadius: BorderRadius.md,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: "center",
    gap: 2,
  },
  dayTileUnanswered: { borderWidth: 2, borderColor: Colors.gold },
  dayTileSelected: { backgroundColor: Colors.accent, borderColor: Colors.accent },
  dayTileEmpty: { opacity: 0.5 },
  dayTileWeekday: { ...Typography.label, color: Colors.muted, fontWeight: "700" },
  dayTileWeekdayUnanswered: { color: Colors.gold },
  dayTileNumber: { ...Typography.body, color: Colors.text, fontWeight: "700" },
  dayTileTextSelected: { color: Colors.text },

  cardsWrap: { marginTop: Spacing.md, gap: Spacing.md },

  questionTxt: { ...Typography.body, color: Colors.text, fontWeight: "700", lineHeight: 20 },
  questionTxtFlex: { flex: 1 },
  archiveCredit: { marginTop: 4 },

  cardHeaderRow: { alignItems: "flex-start", justifyContent: "space-between", gap: Spacing.sm },

  answeredCard: {
    borderRadius: BorderRadius.lg,
    borderLeftWidth: 2,
    borderLeftColor: Colors.accent,
    padding: Spacing.md,
    gap: Spacing.sm,
  },
  answeredBadge: {
    backgroundColor: Colors.green + "26",
    borderRadius: BorderRadius.full,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 3,
  },
  answeredBadgeTxt: { ...Typography.label, color: Colors.green, fontWeight: "800" },

  quoteBox: {
    backgroundColor: Colors.well,
    borderRadius: BorderRadius.md,
    padding: Spacing.sm,
    gap: 3,
  },
  quoteLabel: { ...Typography.label, color: Colors.gold, fontWeight: "700" },
  quoteTxt: { ...Typography.caption, color: Colors.sub, fontStyle: "italic", lineHeight: 18 },
  quoteMeta: { ...Typography.label, color: Colors.muted },

  cardFooterRow: { alignItems: "center", justifyContent: "space-between" },
  footerTxt: { ...Typography.caption, color: Colors.muted },
  viewAllTxt: { ...Typography.label, color: Colors.accent, fontWeight: "800" },

  unansweredCard: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    borderLeftWidth: 2,
    borderLeftColor: Colors.gold,
    padding: Spacing.md,
    gap: Spacing.sm,
  },
  waitingTxt: { ...Typography.caption, color: Colors.sub },
  catchUpBtn: {
    backgroundColor: Colors.gold,
    borderRadius: BorderRadius.lg,
    paddingVertical: 14,
    alignItems: "center",
  },
  catchUpBtnTxt: { ...Typography.button, color: textOn(Colors.gold), fontSize: 15 },

  // ── Catch-up modal ──
  modalOverlay: { flex: 1, backgroundColor: "rgba(5,5,10,0.88)", justifyContent: "center", padding: Spacing.lg },
  modalSheet: {
    maxHeight: "80%",
    backgroundColor: Colors.bg,
    borderRadius: BorderRadius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.lg,
  },
  modalHeaderRow: { alignItems: "center", justifyContent: "space-between", marginBottom: Spacing.sm },
  modalTitle: { ...Typography.h3, color: Colors.text, fontWeight: "800" },
  modalCloseBtn: { width: 28, height: 28, borderRadius: 14, backgroundColor: Colors.surface, alignItems: "center", justifyContent: "center" },
  modalCloseTxt: { color: Colors.text, fontSize: 14, fontWeight: "700" },
  modalQuestion: { ...Typography.body, color: Colors.sub, marginBottom: Spacing.md, lineHeight: 20 },

  styleRow: { flexWrap: "wrap", gap: Spacing.xs, marginBottom: Spacing.md },
  styleChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 6,
  },
  styleChipEmoji: { fontSize: 14 },
  styleChipTxt: { ...Typography.label, color: Colors.sub, fontWeight: "700" },

  modalInput: {
    ...Typography.body,
    color: Colors.text,
    backgroundColor: Colors.surfaceHigh,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
    minHeight: 70,
    textAlignVertical: "top",
  },
  xpHintTxt: { ...Typography.caption, color: Colors.muted, marginTop: 6, marginBottom: Spacing.md },

  modalSubmitBtn: { backgroundColor: Colors.accent, borderRadius: BorderRadius.lg, paddingVertical: 14, alignItems: "center" },
  modalSubmitBtnOff: { opacity: 0.35 },
  modalSubmitTxt: { ...Typography.button, color: Colors.text, fontSize: 16 },
});
