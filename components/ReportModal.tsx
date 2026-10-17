// components/ReportModal.tsx
// "🚩 Antwort melden" — the one modal every screen with answer cards
// (Heute results, Party voting/results, Feed) opens for its flag button.
// Self-contained: picks a reason, an optional note, and calls
// reports.submit() (lib/supabase.ts -> report_answer RPC,
// supabase/sql/reports.sql) itself — the only thing a host screen does is
// render <ReportModal answerId={...} visible={...} onClose={...}
// onReported={...}/> and, in onReported, drop that answer out of its own
// local list. report_answer() treats a repeat report as a graceful no-op
// server-side, so this never surfaces a "you already reported this"
// error — onReported always fires on success.
//
// Auto-dismisses ~1.2s after showing the thank-you state so the reporter
// doesn't have to tap anything extra; tapping the overlay or Cancel closes
// it immediately at any earlier stage.
//
// Guests: every host screen still opens this the same way regardless of
// auth state (no per-screen check needed), but the form itself never
// actually renders for one — see the auth guard right below the props,
// which swaps in the sign-up nudge instead.

import React, { useEffect, useState } from "react";
import { View, Text, TouchableOpacity, TextInput, Modal, ActivityIndicator, StyleSheet, KeyboardAvoidingView, Platform } from "react-native";
import { useRouter } from "expo-router";
import { Colors, Spacing, Typography, BorderRadius } from "../constants/design";
import { useLangStore, useAuthStore } from "../store";
import { translations } from "../lib/i18n";
import { flexRow } from "../lib/rtl";
import { reports as reportsApi, comments as commentsApi, type ReportReason } from "../lib/supabase";
import { showAlert } from "../lib/alert";
import { confirmAndBlockUser } from "../lib/blocking";
import { maybeShowSignupNudge } from "../lib/signupNudge";

const REASONS: ReportReason[] = ["spam", "offensive", "harassment", "inappropriate", "other"];
const THANKS_DISPLAY_MS = 1200;

interface ReportModalProps {
  visible: boolean;
  // The id being reported — an answer id for kind "answer"/"comment", or
  // a question id for kind "question" (Profile Daily Question,
  // player/[id].tsx). Prop name kept as answerId for every existing call
  // site (all "answer"/"comment") rather than renamed to something
  // generic — it's just "the id this modal currently targets" either way.
  answerId: string | null;
  onClose: () => void;
  // Fired the moment the report is on file server-side (before the
  // thank-you delay) so the host screen can hide the answer immediately,
  // per spec, without waiting for this modal's own dismiss animation.
  onReported: (answerId: string) => void;
  // "answer" (default, unchanged) reports answerId via report_answer.
  // "comment" reports it via report_comment instead (components/
  // CommentSection.tsx). "question" reports it via report_question
  // (Profile Daily Question, supabase/sql/profile_daily_question.sql) —
  // same modal, same UX, different RPC target. Every pre-existing call
  // site omits this and keeps reporting answers.
  kind?: "answer" | "comment" | "question";
  // App Store readiness (Guideline 1.2): the author of the reported content.
  // When set (and not the viewer), the modal also offers "Block user" —
  // the block entry point on answer cards. Guests/anonymous content: omit.
  authorUserId?: string | null;
  // Fired after a successful block, so the host screen can hide that
  // user's content right away (the next fetch filters it server-side).
  onBlocked?: (userId: string) => void;
  // Shown in the block confirmation ("Block @name?").
  authorUsername?: string | null;
}

export function ReportModal({ visible, answerId, onClose, onReported, kind = "answer", authorUserId, onBlocked, authorUsername }: ReportModalProps) {
  const { lang } = useLangStore();
  const t = translations[lang];
  const isRtl = lang === "AR";
  const currentUser = useAuthStore((s) => s.user);
  const router = useRouter();

  const [reason, setReason] = useState<ReportReason>("spam");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [thanks, setThanks] = useState(false);

  // Guests never see the report form — report_answer/report_comment both
  // require auth.uid() server-side (raise if null, and aren't even granted
  // to the anon role — supabase/sql/reports.sql, comments.sql), so a
  // guest's submit would only ever fail. Guarding the Modal's own
  // `visible` prop below (not just this effect) means it never actually
  // opens for a guest — no fade-in-then-vanish flash — this effect just
  // resets the host screen's `reportingId`-style state and shows the
  // sign-up nudge instead.
  useEffect(() => {
    if (visible && !currentUser) {
      onClose();
      maybeShowSignupNudge(t, "report", () => router.push("/(tabs)/profile"));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, currentUser]);

  // Fresh state every time a new answer is opened for reporting — never
  // carries the previous answer's picked reason/note/thanks state into
  // the next one.
  useEffect(() => {
    if (visible) {
      setReason("spam");
      setNote("");
      setBusy(false);
      setThanks(false);
    }
  }, [visible, answerId]);

  useEffect(() => {
    if (!thanks) return;
    const timeout = setTimeout(onClose, THANKS_DISPLAY_MS);
    return () => clearTimeout(timeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [thanks]);

  const canBlock = !!authorUserId && !!currentUser && authorUserId !== currentUser.id;
  // Same block flow as every other entry point (lib/blocking.ts).
  const handleBlock = () => {
    if (!authorUserId || busy) return;
    onClose();
    confirmAndBlockUser({ userId: authorUserId, username: authorUsername ?? null, t, onBlocked });
  };

  const handleSubmit = async () => {
    if (!answerId || busy) return;
    setBusy(true);
    try {
      if (kind === "comment") await commentsApi.reportComment(answerId, reason, note);
      else if (kind === "question") await reportsApi.submitQuestion(answerId, reason, note);
      else await reportsApi.submit(answerId, reason, note);
      onReported(answerId);
      setThanks(true);
    } catch (err) {
      console.error(`[ReportModal] report_${kind} failed:`, err);
      showAlert("", t.report.failedMsg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={visible && !!currentUser} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
      <TouchableOpacity style={styles.overlayTouch} activeOpacity={1} onPress={thanks ? undefined : onClose}>
        <TouchableOpacity style={styles.card} activeOpacity={1} onPress={() => {}}>
          {thanks ? (
            <Text style={[styles.thanksTxt, isRtl && styles.rtl]}>{t.report.thanksMsg}</Text>
          ) : (
            <>
              <Text style={[styles.title, isRtl && styles.rtl]}>{t.report.modalTitle}</Text>

              <View style={[styles.reasonGrid, isRtl && styles.reasonGridRtl]}>
                {REASONS.map((r) => (
                  <TouchableOpacity
                    key={r}
                    style={[styles.reasonChip, reason === r && styles.reasonChipOn]}
                    onPress={() => setReason(r)}
                    activeOpacity={0.75}
                  >
                    <Text style={[styles.reasonChipTxt, reason === r && styles.reasonChipTxtOn]}>
                      {t.report.reasons[r]}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <TextInput
                style={[styles.noteInput, isRtl && styles.rtl]}
                placeholder={t.report.notePlaceholder}
                placeholderTextColor={Colors.muted}
                value={note}
                onChangeText={(v) => setNote(v.slice(0, 280))}
                multiline
                maxLength={280}
              />

              <View style={[styles.btnRow, flexRow(isRtl)]}>
                <TouchableOpacity style={styles.cancelBtn} onPress={onClose} activeOpacity={0.8} disabled={busy}>
                  <Text style={styles.cancelBtnTxt}>{t.report.cancelBtn}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.submitBtn} onPress={handleSubmit} activeOpacity={0.85} disabled={busy}>
                  {busy
                    ? <ActivityIndicator size="small" color="#fff" />
                    : <Text style={styles.submitBtnTxt}>{t.report.submitBtn}</Text>}
                </TouchableOpacity>
              </View>

              {canBlock && (
                <TouchableOpacity style={styles.blockBtn} onPress={handleBlock} activeOpacity={0.8} disabled={busy}>
                  <Text style={styles.blockBtnTxt}>🚫 {t.safety.blockUserBtn}</Text>
                </TouchableOpacity>
              )}
            </>
          )}
        </TouchableOpacity>
      </TouchableOpacity>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.7)" },
  overlayTouch: { flex: 1, alignItems: "center", justifyContent: "center", padding: Spacing.lg },
  card: {
    width: "100%", maxWidth: 380, backgroundColor: Colors.bg, borderRadius: BorderRadius.xl,
    borderWidth: 1, borderColor: Colors.border, padding: Spacing.lg, gap: Spacing.md,
  },
  rtl: { textAlign: "right", writingDirection: "rtl" },

  title: { ...Typography.h3, color: Colors.text },
  blockBtn: { alignSelf: "center", paddingVertical: Spacing.xs, paddingHorizontal: Spacing.md, minHeight: 44, justifyContent: "center" },
  blockBtnTxt: { ...Typography.caption, color: Colors.red, fontWeight: "700" },

  reasonGrid: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.xs },
  reasonGridRtl: { flexDirection: "row-reverse" },
  reasonChip: {
    borderRadius: BorderRadius.full, borderWidth: 1, borderColor: Colors.border,
    backgroundColor: Colors.surface, paddingHorizontal: 12, paddingVertical: 7,
  },
  reasonChipOn: { borderColor: Colors.red, backgroundColor: Colors.redDim },
  reasonChipTxt: { ...Typography.caption, color: Colors.sub, fontWeight: "600" },
  reasonChipTxtOn: { color: Colors.red, fontWeight: "700" },

  noteInput: {
    minHeight: 64, backgroundColor: Colors.surface, borderRadius: BorderRadius.md,
    borderWidth: 1, borderColor: Colors.border, padding: Spacing.sm, color: Colors.text,
    textAlignVertical: "top",
  },

  btnRow: { gap: Spacing.sm },
  cancelBtn: { flex: 1, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border, borderRadius: BorderRadius.md, paddingVertical: 10, alignItems: "center" },
  cancelBtnTxt: { ...Typography.caption, color: Colors.sub, fontWeight: "700" },
  submitBtn: { flex: 1, backgroundColor: Colors.red, borderRadius: BorderRadius.md, paddingVertical: 10, alignItems: "center" },
  submitBtnTxt: { ...Typography.caption, color: "#fff", fontWeight: "800" },

  thanksTxt: { ...Typography.body, color: Colors.text, textAlign: "center", paddingVertical: Spacing.md },
});
