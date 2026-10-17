// components/ProfileQuestionSection.tsx
// "Today's Question" — Profile Daily Question, as its own high-quality
// EFRED surface. Extracted verbatim (state, handlers, RPC calls, guards)
// from app/player/[id].tsx's previous inline block — see that file's git
// history for the pre-extraction version — so app/(tabs)/profile.tsx (own
// profile) and app/player/[id].tsx (public profile) render the exact same
// component instead of maintaining two near-identical copies. NOTHING
// about the underlying feature changed in this extraction: same RPCs
// (supabase/sql/profile_daily_question.sql via lib/supabase.ts's
// profileQuestions.get/publish/submitAnswer), same active/closed/
// no-question branching, same owner-can't-answer / guest-signup-nudge
// guards, same Reactions/Comments/Report wiring, same UTC-day semantics
// (entirely server-side, untouched). Only the layout/visual treatment is
// new — one flat "hero" surface instead of three stacked bordered boxes
// (question / composer / answer-input each used to be their own `pqCard`),
// and an explicit small status pill instead of relying on italic text
// alone.
//
// Own profile (2026-09-26): "+ Neue Frage stellen" on top, "Deine heutige
// Frage" below, and an older closed question only as read-only history
// underneath. Previously a closed question from an earlier UTC day filled
// the only slot and hid the composer — the user could never publish again,
// even though publish_profile_question itself allowed it.
//
// Self-contained and self-fetching (same pattern as WeeklyArchive,
// CompanionShowcase, SubmitQuestionPrompt elsewhere in this codebase) —
// callers pass `key={`pq-${refreshKey}`}` to force a refetch on
// pull-to-refresh, same trick those components' own callers already use,
// rather than exposing an imperative refetch method.

import React, { useEffect, useState } from "react";
import { View, Text, TextInput, TouchableOpacity, ActivityIndicator, StyleSheet } from "react-native";
import { useRouter } from "expo-router";
import { Colors, Spacing, Typography, BorderRadius } from "../constants/design";
import { translations, type Lang } from "../lib/i18n";
import { flexRow } from "../lib/rtl";
import { useAuthStore } from "../store";
import { answers as answersApi, profileQuestions, type ProfileQuestion } from "../lib/supabase";
import { Avatar } from "./Avatar";
import { ReactionBar } from "./ReactionBar";
import { CommentSection } from "./CommentSection";
import { ReportModal } from "./ReportModal";
import { SectionHeaderLine } from "./SectionHeaderLine";
import { showAlert } from "../lib/alert";
import { maybeShowSignupNudge } from "../lib/signupNudge";
import { ugcErrorMessage } from "../lib/ugcErrors";

interface PqAnswer {
  id: string;
  text: string;
  userId: string | null;
  username: string | null;
  avatarUrl: string | null;
  created_at: string;
}

interface ProfileQuestionSectionProps {
  userId: string;
  isOwnProfile: boolean;
  lang: Lang;
}

export function ProfileQuestionSection({ userId, isOwnProfile, lang }: ProfileQuestionSectionProps) {
  const router = useRouter();
  const t = translations[lang];
  const isRtl = lang === "AR";
  const currentUser = useAuthStore((s) => s.user);

  const [pq, setPq] = useState<ProfileQuestion | null>(null);
  const [pqLoading, setPqLoading] = useState(true);
  const [pqAnswers, setPqAnswers] = useState<PqAnswer[]>([]);
  // Composer (own profile, no active question) and answer input (other
  // profile, active question, not yet answered) share one text field —
  // only one of the two can ever be visible at once for a given profile.
  const [pqInput, setPqInput] = useState("");
  const [pqBusy, setPqBusy] = useState(false);
  const [pqReporting, setPqReporting] = useState(false);
  // Own profile, no question today: "Ask today's question" CTA reveals
  // the composer rather than always showing it.
  const [pqComposerOpen, setPqComposerOpen] = useState(false);

  const fetchProfileQuestion = async (isCancelled: () => boolean = () => false) => {
    if (!userId) return;
    try {
      const row = await profileQuestions.get(userId);
      if (isCancelled()) return;
      setPq(row);
      if (!row) { setPqAnswers([]); return; }
      const rows = await answersApi.getForQuestion(row.id);
      if (isCancelled()) return;
      setPqAnswers(
        (rows ?? []).map((r: any) => ({
          id: r.id,
          text: r.text,
          userId: r.user_id ?? null,
          username: r.users?.username ?? null,
          avatarUrl: r.users?.avatar_url ?? null,
          created_at: r.created_at,
        }))
      );
    } catch {
      // Best-effort — the rest of the profile still loads regardless.
      if (!isCancelled()) { setPq(null); setPqAnswers([]); }
    }
  };

  useEffect(() => {
    let cancelled = false;
    if (!userId) { setPqLoading(false); return; }
    (async () => {
      setPqLoading(true);
      await fetchProfileQuestion(() => cancelled);
      if (!cancelled) setPqLoading(false);
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  const pqOwnAnswer = pqAnswers.find((a) => a.userId === currentUser?.id) ?? null;
  // is_active is computed server-side at fetch time; re-checked against the
  // current UTC date so a profile left open across UTC midnight doesn't
  // keep treating yesterday's question as today's (and keep "new question"
  // blocked) until the next refetch.
  const pqIsActive = !!pq && pq.is_active && pq.profile_question_date === new Date().toISOString().slice(0, 10);

  const handlePublishQuestion = async () => {
    if (!pqInput.trim() || pqBusy) return;
    setPqBusy(true);
    try {
      await profileQuestions.publish(pqInput.trim(), lang.toLowerCase() as any);
      setPqInput("");
      setPqComposerOpen(false);
      await fetchProfileQuestion();
    } catch (err: any) {
      // filter / block / suspension -> localized (lib/ugcErrors.ts)
      showAlert("", ugcErrorMessage(err, t.safety) ?? (err?.message || t.profileQuestion.publishFailedMsg));
    } finally {
      setPqBusy(false);
    }
  };

  const handleSubmitPqAnswer = async () => {
    if (!pq || !pqInput.trim() || pqBusy) return;
    if (!currentUser) {
      maybeShowSignupNudge(t, "answer", () => router.push("/(tabs)/profile"));
      return;
    }
    setPqBusy(true);
    try {
      await profileQuestions.submitAnswer(pq.id, pqInput.trim(), lang.toLowerCase() as any);
      setPqInput("");
      await fetchProfileQuestion();
    } catch (err: any) {
      showAlert("", ugcErrorMessage(err, t.safety) ?? (err?.message || t.profileQuestion.answerFailedMsg));
    } finally {
      setPqBusy(false);
    }
  };

  if (pqLoading) return null;

  // Other profile, no question published yet — nothing to show (matches
  // the pre-extraction behavior exactly: no CTA on someone else's profile
  // to publish FOR them).
  if (!pq && !isOwnProfile) return null;

  // The question hero + its answers — shared by both layouts below.
  // readOnly: own profile's older closed question — shown, never commented
  // on further.
  const renderQuestion = (q: ProfileQuestion, readOnly = false) => (
    <>
      <View style={styles.hero}>
        <View style={[styles.statusRow, flexRow(isRtl)]}>
          <View style={[styles.statusPill, pqIsActive ? styles.statusPillActive : styles.statusPillClosed]}>
            <Text style={[styles.statusPillTxt, pqIsActive ? styles.statusPillTxtActive : styles.statusPillTxtClosed, isRtl && styles.centerRtl]}>
              {pqIsActive ? t.profileQuestion.statusActive : t.profileQuestion.statusClosed}
            </Text>
          </View>
          <TouchableOpacity onPress={() => setPqReporting(true)} activeOpacity={0.7} accessibilityLabel={t.report.flagLabel} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Text style={styles.reportIcon}>🚩</Text>
          </TouchableOpacity>
        </View>

        <Text style={[styles.questionTxt, isRtl && styles.rtl]}>{q.text}</Text>

        {/* Not-yet-answered active question, from a real viewer who
            isn't the owner: answer input, right in the hero — the
            primary action for this surface. Owner never sees this
            (can't answer their own question); a guest sees it too
            (onFocus nudge, same as before), never a wall in front of
            the question. */}
        {pqIsActive && !isOwnProfile && !pqOwnAnswer && (
          <View style={styles.answerComposer}>
            <TextInput
              style={[styles.input, isRtl && styles.rtl]}
              placeholder={t.profileQuestion.answerPlaceholder}
              placeholderTextColor={Colors.muted}
              value={pqInput}
              onChangeText={(v) => setPqInput(v.slice(0, 150))}
              onFocus={() => {
                if (!currentUser) maybeShowSignupNudge(t, "answer", () => router.push("/(tabs)/profile"));
              }}
              multiline
              maxLength={150}
            />
            <Text style={styles.charCount}>{pqInput.length}/150</Text>
            <TouchableOpacity
              style={[styles.primaryBtn, !pqInput.trim() && styles.primaryBtnOff]}
              onPress={handleSubmitPqAnswer}
              disabled={!pqInput.trim() || pqBusy}
              activeOpacity={0.85}
            >
              {pqBusy
                ? <ActivityIndicator size="small" color="#fff" />
                : <Text style={styles.primaryBtnTxt}>{t.common.submitAnswer}</Text>}
            </TouchableOpacity>
          </View>
        )}
      </View>

      {/* Answers — each still its own lightweight row (needed: every
          one carries its own Reactions/Comments thread), but no
          longer nested inside the hero card above. */}
      {pqAnswers.length === 0 ? (
        <View style={styles.emptyAnswersCard}>
          <Text style={[styles.emptyAnswersTxt, isRtl && styles.centerRtl]}>{t.profileQuestion.noAnswersYet}</Text>
        </View>
      ) : (
        pqAnswers.map((a) => (
          <View key={a.id} style={[styles.answerCard, a.userId === currentUser?.id && styles.answerCardOwn]}>
            <TouchableOpacity
              style={[styles.answerAuthorRow, flexRow(isRtl)]}
              onPress={() => a.userId && router.push(`/player/${a.userId}`)}
              activeOpacity={0.7}
              disabled={!a.userId}
            >
              <Avatar uri={a.avatarUrl} label={a.username ?? "?"} size={22} />
              <Text style={styles.answerAuthorTxt}>
                {a.userId === currentUser?.id ? t.common.ownTag : `@${a.username ?? "?"}`}
              </Text>
            </TouchableOpacity>
            <Text style={[styles.answerTxt, isRtl && styles.rtl]}>{a.text}</Text>
            <ReactionBar answerId={a.id} isRtl={isRtl} isOwn={a.userId === currentUser?.id} />
            <CommentSection answerId={a.id} isRtl={isRtl} startExpanded={false} readOnly={readOnly} />
          </View>
        ))
      )}
    </>
  );

  const reportModal = (
    <ReportModal
      visible={pqReporting}
      answerId={pq?.id ?? null}
      kind="question"
      onClose={() => setPqReporting(false)}
      onReported={() => setPqReporting(false)}
    />
  );

  // ── Own profile: "+ Neue Frage stellen" on top, today's question as its
  // own section below. An older (closed) question is only read-only
  // history underneath — it never occupies today's slot or blocks a new
  // question; the one-per-UTC-day rule is enforced by
  // publish_profile_question itself.
  if (isOwnProfile) {
    const todayQ = pqIsActive ? pq : null;
    const lastQ = pq && !pqIsActive ? pq : null;
    return (
      <View style={styles.section}>
        <SectionHeaderLine emoji="💬" label={t.profileQuestion.sectionTitle} isRtl={isRtl} />

        <TouchableOpacity
          style={[styles.primaryBtn, !!todayQ && styles.primaryBtnOff]}
          onPress={() => setPqComposerOpen((v) => !v)}
          disabled={!!todayQ}
          activeOpacity={0.85}
        >
          <Text style={styles.primaryBtnTxt}>{t.profileQuestion.newQuestionBtn}</Text>
        </TouchableOpacity>
        {!!todayQ && (
          <Text style={[styles.hintTxt, isRtl && styles.centerRtl]}>{t.profileQuestion.nextQuestionHint}</Text>
        )}

        {!todayQ && pqComposerOpen && (
          <View style={styles.hero}>
            <TextInput
              style={[styles.input, isRtl && styles.rtl]}
              placeholder={t.profileQuestion.composerPlaceholder}
              placeholderTextColor={Colors.muted}
              value={pqInput}
              onChangeText={(v) => setPqInput(v.slice(0, 150))}
              multiline
              maxLength={150}
              autoFocus
            />
            <Text style={styles.charCount}>{pqInput.length}/150</Text>
            <TouchableOpacity
              style={[styles.primaryBtn, !pqInput.trim() && styles.primaryBtnOff]}
              onPress={handlePublishQuestion}
              disabled={!pqInput.trim() || pqBusy}
              activeOpacity={0.85}
            >
              {pqBusy
                ? <ActivityIndicator size="small" color="#fff" />
                : <Text style={styles.primaryBtnTxt}>{t.profileQuestion.publishBtn}</Text>}
            </TouchableOpacity>
          </View>
        )}

        <Text style={[styles.subTitle, isRtl && styles.rtl]}>{t.profileQuestion.todayTitle}</Text>
        {todayQ ? (
          renderQuestion(todayQ)
        ) : (
          <View style={styles.emptyAnswersCard}>
            <Text style={[styles.emptyAnswersTxt, isRtl && styles.centerRtl]}>{t.profileQuestion.todayEmpty}</Text>
          </View>
        )}

        {!!lastQ && (
          <>
            <Text style={[styles.subTitle, isRtl && styles.rtl]}>{t.profileQuestion.lastQuestionTitle}</Text>
            {renderQuestion(lastQ, true)}
          </>
        )}

        {reportModal}
      </View>
    );
  }

  return (
    <View style={styles.section}>
      <SectionHeaderLine emoji="💬" label={t.profileQuestion.sectionTitle} isRtl={isRtl} />

      {/* Someone else's profile: their latest question (today's, or the
          most recent closed one), unchanged from before. */}
      {!!pq && renderQuestion(pq)}

      {reportModal}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: Spacing.sm },

  rtl: { textAlign: "right", writingDirection: "rtl" },
  centerRtl: { writingDirection: "rtl" },

  // The one flat "hero" surface — question status/text/composer all live
  // here, no further nested bordered boxes inside it. Purple-based, same
  // accent tokens as the rest of the app (no new palette): a diagonal
  // tinted wash on the surface color plus a 1.5px accent border, matching
  // the visual weight other "featured" cards on this screen already use
  // (e.g. Heute's aotdCard/companion card) without inventing new chrome.
  hero: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.xl,
    borderWidth: 1.5,
    borderColor: Colors.accent + "40",
    padding: Spacing.lg,
    gap: Spacing.sm,
  },

  statusRow: { alignItems: "center", justifyContent: "space-between" },
  statusPill: { borderRadius: BorderRadius.full, paddingHorizontal: Spacing.sm, paddingVertical: 3, borderWidth: 1 },
  statusPillActive: { backgroundColor: Colors.accentDim, borderColor: Colors.accent },
  statusPillClosed: { backgroundColor: Colors.surfaceHigh, borderColor: Colors.border },
  statusPillTxt: { ...Typography.label, fontWeight: "800", letterSpacing: 0.5 },
  statusPillTxtActive: { color: Colors.accent },
  statusPillTxtClosed: { color: Colors.muted },
  reportIcon: { fontSize: 15, opacity: 0.6 },

  // Deliberately the dominant element of this surface — a full point size
  // larger than a normal card's body text, matching "Frage deutlich
  // wichtiger als Metadaten."
  questionTxt: { fontSize: 18, fontWeight: "800", color: Colors.text, lineHeight: 25 },

  answerComposer: { marginTop: Spacing.xs, gap: Spacing.xs, paddingTop: Spacing.sm, borderTopWidth: 1, borderTopColor: Colors.border },
  input: { ...Typography.body, color: Colors.text, minHeight: 56, textAlignVertical: "top" },
  charCount: { ...Typography.caption, color: Colors.muted, textAlign: "right" },

  // Primary action — same accent-filled pill language as the rest of the
  // app's primary CTAs (e.g. Heute's submitBtn), sized for this smaller
  // surface rather than a full-bleed submit bar, per "deutlich sichtbar,
  // aber nicht aggressiv."
  primaryBtn: { backgroundColor: Colors.accent, borderRadius: BorderRadius.lg, paddingVertical: 12, alignItems: "center" },
  primaryBtnOff: { opacity: 0.5 },
  primaryBtnTxt: { ...Typography.button, color: "#fff", fontWeight: "700" },

  // Own-profile sub-sections ("Deine heutige Frage" / "Deine letzte Frage").
  subTitle: { ...Typography.label, color: Colors.muted, fontWeight: "800", marginTop: Spacing.xs },
  hintTxt: { ...Typography.caption, color: Colors.muted, textAlign: "center" },

  emptyAnswersCard: { backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, borderWidth: 1, borderColor: Colors.border, padding: Spacing.md, alignItems: "center" },
  emptyAnswersTxt: { ...Typography.caption, color: Colors.muted, textAlign: "center" },

  answerCard: { backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, borderWidth: 1, borderColor: Colors.border, padding: Spacing.md, gap: 6 },
  answerCardOwn: { borderColor: Colors.accent, backgroundColor: "rgba(109,40,217,0.08)" },
  answerAuthorRow: { alignItems: "center", gap: 6, alignSelf: "flex-start" },
  answerAuthorTxt: { ...Typography.caption, color: Colors.text, fontWeight: "700" },
  answerTxt: { ...Typography.body, color: Colors.text, fontWeight: "700", lineHeight: 20 },
});
