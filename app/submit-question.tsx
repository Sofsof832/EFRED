// app/submit-question.tsx
// Community question submission form — reached from two places on
// app/(tabs)/index.tsx (Heute): the "💡 Frage vorschlagen" tile in "Mehr
// entdecken" (components/SubmitQuestionTile.tsx) and the end-of-day
// invitation shown once all three daily questions are answered
// (components/SubmitQuestionPrompt.tsx). Previously a settings.tsx entry;
// moved here 2026-08 since nobody found it there. Submissions land in
// question_submissions (supabase/sql/question_submissions.sql) as
// 'pending' and only ever become a real, live public.questions row once
// an admin approves it from the "💡 Vorschläge" section of
// app/(tabs)/admin/index.tsx.

import React, { useEffect, useState } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Switch,
  ActivityIndicator,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Colors, Spacing, Typography, BorderRadius } from "../constants/design";
import { useLangStore, useAuthStore } from "../store";
import { translations, LANGS, type Lang } from "../lib/i18n";
import { flexRow } from "../lib/rtl";
import { submissions } from "../lib/supabase";
import { ARENAS } from "../lib/arenas";
import { showAlert } from "../lib/alert";
import { alertIfUgcError } from "../lib/ugcAlert";

const REASON_MAX = 200;

// "mixed" is a client-only sentinel (see lib/arenas.ts) — never a real
// questions.category value, so it can't be a submission's category either.
// "community" is likewise excluded here: it's assigned only by
// admin_approve_submission at approval time (see
// supabase/sql/question_submissions.sql), never a submitter's own choice.
const PICKABLE_ARENAS = ARENAS.filter((a) => a.id !== "mixed" && a.id !== "community");

type Phase = "checking" | "form" | "success" | "limitReached";

export default function SubmitQuestionScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { lang } = useLangStore();
  const t = translations[lang];
  const isRtl = lang === "AR";
  const langKey = lang.toLowerCase() as "de" | "ar" | "en";
  const currentUser = useAuthStore((s) => s.user);

  const [phase, setPhase] = useState<Phase>("checking");
  // Which language the player is actually writing their question in — that
  // one field is required, the other two stay optional translations.
  // Defaults to the app's current UI language since that's what they're
  // already typing in everywhere else.
  const [mainLang, setMainLang] = useState<Lang>(lang);
  const [textDe, setTextDe] = useState("");
  const [textAr, setTextAr] = useState("");
  const [textEn, setTextEn] = useState("");
  const [category, setCategory] = useState(PICKABLE_ARENAS[0]?.id ?? "");
  const [reason, setReason] = useState("");
  const [showAuthor, setShowAuthor] = useState(true);
  const [busy, setBusy] = useState(false);

  // Pending-count gate — checked once on mount (and again right before
  // submit, since submit_question re-checks server-side regardless; this
  // is purely so the form doesn't even open if it's pointless).
  useEffect(() => {
    if (!currentUser) { setPhase("form"); return; }
    let cancelled = false;
    (async () => {
      try {
        const count = await submissions.getMyPendingCount();
        if (cancelled) return;
        setPhase(count >= 3 ? "limitReached" : "form");
      } catch {
        if (!cancelled) setPhase("form");
      }
    })();
    return () => { cancelled = true; };
  }, [currentUser?.id]);

  // Only the chosen main language's field is required — reason is fully
  // optional now (see submit_question in
  // supabase/sql/submission_flexible_language.sql, which only enforces
  // "at least one of the three texts" server-side, not reason at all).
  const mainText = mainLang === "DE" ? textDe : mainLang === "AR" ? textAr : textEn;
  const canSubmit = mainText.trim().length > 0 && !!category && !busy;

  const fieldLabel = (base: string, fieldLang: Lang) =>
    fieldLang === mainLang ? `${base} *` : `${base} (${t.submitQuestion.optionalTag})`;

  const handleSubmit = async () => {
    if (!canSubmit || !currentUser) return;
    setBusy(true);
    try {
      const newId = await submissions.submit({
        text_de: textDe.trim(),
        text_ar: textAr.trim(),
        text_en: textEn.trim(),
        category,
        reason: reason.trim(),
        show_author: showAuthor,
      });
      submissions.notifyAdmins(newId);
      setPhase("success");
    } catch (err: any) {
      if (alertIfUgcError(err, t)) return;
      console.error("[SubmitQuestion] submit failed:", err);
      const msg = String(err?.message ?? "");
      if (msg.includes("3 pending")) setPhase("limitReached");
      else showAlert("", t.submitQuestion.submitFailedMsg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 40 }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <TouchableOpacity
          style={[styles.backBtn, { alignSelf: isRtl ? "flex-end" : "flex-start" }]}
          onPress={() => router.back()}
          activeOpacity={0.7}
        >
          <Text style={styles.backIcon}>{isRtl ? "→" : "←"}</Text>
        </TouchableOpacity>

        <Text style={[styles.title, isRtl && styles.rtl]}>💡 {t.submitQuestion.title}</Text>

        {phase === "checking" && (
          <ActivityIndicator size="small" color={Colors.accent} style={styles.spinner} />
        )}

        {phase === "limitReached" && (
          <View style={styles.stateCard}>
            <Text style={[styles.stateTxt, isRtl && styles.centerRtl]}>{t.submitQuestion.limitReachedMsg}</Text>
          </View>
        )}

        {!currentUser && phase === "form" && (
          <View style={styles.stateCard}>
            <Text style={[styles.stateTxt, isRtl && styles.centerRtl]}>{t.submitQuestion.notLoggedInMsg}</Text>
          </View>
        )}

        {phase === "success" && (
          <View style={styles.successCard}>
            <Text style={styles.successEmoji}>🙏</Text>
            <Text style={[styles.successTitle, isRtl && styles.centerRtl]}>{t.submitQuestion.successTitle}</Text>
            <Text style={[styles.successHint, isRtl && styles.centerRtl]}>{t.submitQuestion.successHint}</Text>
            <TouchableOpacity style={styles.doneBtn} onPress={() => router.back()} activeOpacity={0.85}>
              <Text style={styles.doneBtnTxt}>{t.submitQuestion.doneBtn}</Text>
            </TouchableOpacity>
          </View>
        )}

        {phase === "form" && !!currentUser && (
          <View style={styles.form}>
            <Text style={[styles.label, isRtl && styles.rtl]}>{t.submitQuestion.mainLangLabel}</Text>
            <View style={[styles.mainLangRow, flexRow(isRtl)]}>
              {LANGS.map((l) => (
                <TouchableOpacity
                  key={l}
                  onPress={() => setMainLang(l)}
                  activeOpacity={0.8}
                  style={[styles.mainLangChip, mainLang === l && styles.mainLangChipOn]}
                >
                  <Text style={[styles.mainLangChipTxt, mainLang === l && styles.mainLangChipTxtOn]}>{l}</Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={[styles.label, isRtl && styles.rtl]}>{fieldLabel(t.submitQuestion.textDeLabel, "DE")}</Text>
            <TextInput
              style={[styles.input, styles.inputMultiline, isRtl && styles.rtl]}
              placeholder={t.submitQuestion.textDePlaceholder}
              placeholderTextColor={Colors.muted}
              value={textDe}
              onChangeText={setTextDe}
              multiline
              maxLength={300}
            />

            <Text style={[styles.label, isRtl && styles.rtl]}>{fieldLabel(t.submitQuestion.textArLabel, "AR")}</Text>
            <TextInput
              style={[styles.input, styles.inputMultiline, styles.rtl]}
              placeholder={t.submitQuestion.textArPlaceholder}
              placeholderTextColor={Colors.muted}
              value={textAr}
              onChangeText={setTextAr}
              multiline
              maxLength={300}
            />

            <Text style={[styles.label, isRtl && styles.rtl]}>{fieldLabel(t.submitQuestion.textEnLabel, "EN")}</Text>
            <TextInput
              style={[styles.input, styles.inputMultiline]}
              placeholder={t.submitQuestion.textEnPlaceholder}
              placeholderTextColor={Colors.muted}
              value={textEn}
              onChangeText={setTextEn}
              multiline
              maxLength={300}
            />

            <Text style={[styles.label, isRtl && styles.rtl]}>{t.submitQuestion.categoryLabel}</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={[styles.categoryRow, flexRow(isRtl)]}
            >
              {PICKABLE_ARENAS.map((a) => {
                const active = category === a.id;
                return (
                  <TouchableOpacity
                    key={a.id}
                    onPress={() => setCategory(a.id)}
                    activeOpacity={0.8}
                    style={[
                      styles.categoryChip,
                      { borderColor: a.colors[0] },
                      active && { backgroundColor: a.colors[0] },
                    ]}
                  >
                    <Text style={styles.categoryChipIcon}>{a.icon}</Text>
                    <Text style={[styles.categoryChipTxt, active && styles.categoryChipTxtOn]} numberOfLines={1}>
                      {a.names[langKey]}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            <Text style={[styles.label, isRtl && styles.rtl]}>{t.submitQuestion.reasonLabel}</Text>
            <TextInput
              style={[styles.input, styles.inputMultiline, isRtl && styles.rtl]}
              placeholder={t.submitQuestion.reasonPlaceholder}
              placeholderTextColor={Colors.muted}
              value={reason}
              onChangeText={(txt) => setReason(txt.slice(0, REASON_MAX))}
              multiline
              maxLength={REASON_MAX}
            />
            <Text style={[styles.charCount, isRtl && styles.rtl]}>{reason.length}/{REASON_MAX}</Text>

            <View style={[styles.toggleRow, flexRow(isRtl)]}>
              <Text style={[styles.toggleLabel, isRtl && styles.rtl]}>{t.submitQuestion.showAuthorLabel}</Text>
              <Switch
                value={showAuthor}
                onValueChange={setShowAuthor}
                trackColor={{ false: Colors.border, true: Colors.accent }}
                thumbColor="#fff"
              />
            </View>
            <Text style={[styles.toggleHint, isRtl && styles.rtl]}>{t.submitQuestion.showAuthorHint}</Text>

            <TouchableOpacity
              style={[styles.submitBtn, !canSubmit && styles.submitBtnOff]}
              onPress={handleSubmit}
              disabled={!canSubmit}
              activeOpacity={0.85}
            >
              {busy
                ? <ActivityIndicator size="small" color="#fff" />
                : <Text style={styles.submitBtnTxt}>{t.submitQuestion.submitBtn}</Text>
              }
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bg },
  content: { paddingHorizontal: Spacing.md, paddingBottom: 40 },

  backBtn: {
    width: 36, height: 36, borderRadius: BorderRadius.full,
    backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border,
    alignItems: "center", justifyContent: "center", marginBottom: Spacing.md,
  },
  backIcon: { fontSize: 18, color: Colors.text },

  title: { fontSize: 24, fontWeight: "800", color: Colors.text, marginBottom: Spacing.lg },
  spinner: { marginTop: Spacing.xl },

  stateCard: {
    backgroundColor: Colors.surface, borderRadius: BorderRadius.xl,
    borderWidth: 1, borderColor: Colors.border, padding: Spacing.lg,
  },
  stateTxt: { ...Typography.body, color: Colors.sub, textAlign: "center", lineHeight: 22 },

  successCard: {
    alignItems: "center", gap: Spacing.sm,
    backgroundColor: Colors.surface, borderRadius: BorderRadius.xl,
    borderWidth: 1, borderColor: Colors.accent + "55", padding: Spacing.xl,
  },
  successEmoji: { fontSize: 40 },
  successTitle: { ...Typography.h2, color: Colors.text, textAlign: "center" },
  successHint: { ...Typography.body, color: Colors.muted, textAlign: "center", lineHeight: 20 },
  doneBtn: {
    marginTop: Spacing.md, backgroundColor: Colors.accent, borderRadius: BorderRadius.lg,
    paddingVertical: 12, paddingHorizontal: Spacing.xl,
  },
  doneBtnTxt: { ...Typography.button, color: "#fff" },

  form: { gap: 4 },
  label: { ...Typography.label, color: Colors.muted, textTransform: "uppercase", letterSpacing: 1, marginTop: Spacing.md, marginBottom: 6 },

  mainLangRow: { gap: Spacing.sm },
  mainLangChip: {
    flex: 1, alignItems: "center", paddingVertical: 10, borderRadius: BorderRadius.lg,
    borderWidth: 1.5, borderColor: Colors.border, backgroundColor: Colors.surface,
  },
  mainLangChipOn: { borderColor: Colors.accent, backgroundColor: Colors.accent + "22" },
  mainLangChipTxt: { ...Typography.body, color: Colors.muted, fontWeight: "700" },
  mainLangChipTxtOn: { color: Colors.accent },
  input: {
    backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, borderWidth: 1, borderColor: Colors.border,
    paddingHorizontal: Spacing.md, paddingVertical: 12, ...Typography.body, color: Colors.text,
  },
  inputMultiline: { minHeight: 60, textAlignVertical: "top" },
  charCount: { ...Typography.caption, color: Colors.muted, textAlign: "right", marginTop: 2 },

  categoryRow: { gap: Spacing.sm, paddingVertical: 4 },
  categoryChip: {
    flexDirection: "row", alignItems: "center", gap: 6,
    borderWidth: 1.5, borderRadius: BorderRadius.full,
    paddingHorizontal: 14, paddingVertical: 8,
  },
  categoryChipIcon: { fontSize: 15 },
  categoryChipTxt: { ...Typography.caption, color: Colors.text, fontWeight: "700" },
  categoryChipTxtOn: { color: "#fff" },

  toggleRow: { alignItems: "center", justifyContent: "space-between", marginTop: Spacing.lg, gap: Spacing.md },
  toggleLabel: { ...Typography.body, color: Colors.text, fontWeight: "600", flex: 1 },
  toggleHint: { ...Typography.caption, color: Colors.muted, marginTop: 4 },

  submitBtn: {
    marginTop: Spacing.xl, backgroundColor: Colors.accent, borderRadius: BorderRadius.lg,
    paddingVertical: 14, alignItems: "center",
  },
  submitBtnOff: { opacity: 0.4 },
  submitBtnTxt: { ...Typography.button, color: "#fff", fontWeight: "800" },

  rtl: { textAlign: "right", writingDirection: "rtl" },
  centerRtl: { writingDirection: "rtl" },
});
