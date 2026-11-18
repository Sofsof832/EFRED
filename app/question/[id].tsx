// app/question/[id].tsx
// All-answers view for a single question — the tap-through destination
// from components/WeeklyArchive.tsx's "Letzte Woche" cards. Distinct from
// app/answer/[id].tsx, which shows exactly ONE answer (a comment/reaction
// notification's landing spot) — this takes a QUESTION id and lists every
// non-flagged answer to it, each with its own ReactionBar/CommentSection,
// so a player catching up on a missed day can read the whole conversation.

import React, { useEffect, useMemo, useState } from "react";
import { View, Text, ScrollView, TouchableOpacity, ActivityIndicator, StyleSheet } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Colors, Spacing, Typography, BorderRadius, StyleColors, type StyleKey } from "../../constants/design";
import { questions as questionsApi, answers as answersApi } from "../../lib/supabase";
import { useLangStore, useAuthStore } from "../../store";
import { translations } from "../../lib/i18n";
import { flexRow } from "../../lib/rtl";
import { Avatar } from "../../components/Avatar";
import { ReactionBar } from "../../components/ReactionBar";
import { CommentSection } from "../../components/CommentSection";
import { QuestionAttribution } from "../../components/QuestionAttribution";
import {
  applyLanguageFilter, countByLanguage, hasLanguageMix, languageChips, LANG_FLAG, toAnswerLang, type LangFilter,
} from "../../lib/answerLanguage";
import { trackEvent } from "../../lib/analytics";

const STYLE_EMOJI: Record<StyleKey, string> = { funny: "😂", honest: "💙", brave: "🔥", empathy: "🤝" };

interface QuestionAnswer {
  id: string;
  text: string;
  style: string | null;
  vote_count: number | null;
  userId: string | null;
  username: string | null;
  avatarUrl: string | null;
  guestName: string | null;
  language: string | null;
}

export default function QuestionDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { lang } = useLangStore();
  const t = translations[lang];
  const isRtl = lang === "AR";
  const currentUser = useAuthStore((s) => s.user);

  const [loading, setLoading] = useState(true);
  const [questionText, setQuestionText] = useState<string | null>(null);
  const [questionCredit, setQuestionCredit] = useState<{
    submittedByUserId: string; showAuthor: boolean; submitterUsername: string | null;
  } | null>(null);
  const [answerList, setAnswerList] = useState<QuestionAnswer[]>([]);
  const [langFilter, setLangFilter] = useState<LangFilter>("all");
  const own = toAnswerLang(lang);
  const counts = useMemo(() => countByLanguage(answerList), [answerList]);
  const showCompare = hasLanguageMix(counts);
  const chips = useMemo(() => languageChips(counts, own), [counts, own]);
  const visible = useMemo(
    () => applyLanguageFilter(answerList, showCompare ? langFilter : "all", own),
    [answerList, langFilter, own, showCompare],
  );
  const pickFilter = (f: LangFilter) => {
    if (f === langFilter) return;
    setLangFilter(f);
    trackEvent("answer_language_filter", { filter: f, own, screen: "question" });
  };

  useEffect(() => {
    let cancelled = false;
    if (!id) { setLoading(false); return; }
    (async () => {
      setLoading(true);
      try {
        const [q, rows] = await Promise.all([
          questionsApi.getById(id),
          answersApi.getForQuestion(id),
        ]);
        if (cancelled) return;
        setQuestionText(
          q ? (lang === "AR" ? q.text_ar : lang === "EN" ? (q.text_en ?? q.text_de) : q.text_de) : null
        );
        setQuestionCredit(
          q?.submitted_by_user_id
            ? {
                submittedByUserId: q.submitted_by_user_id as string,
                showAuthor: !!q.show_author,
                submitterUsername: (q.submitter?.username as string | undefined) ?? null,
              }
            : null
        );
        setAnswerList((rows ?? []).map((r: any) => ({
          id: r.id,
          text: r.text,
          style: r.style,
          vote_count: r.vote_count,
          userId: r.user_id ?? null,
          username: r.users?.username ?? null,
          avatarUrl: r.users?.avatar_url ?? null,
          guestName: r.guest_name ?? null,
          language: r.language ?? null,
        })));
      } catch {
        if (!cancelled) { setQuestionText(null); setAnswerList([]); }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [id, lang]);

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={[styles.topBar, flexRow(isRtl)]}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()} activeOpacity={0.7}>
          <Text style={styles.backIcon}>{isRtl ? "→" : "←"}</Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={Colors.accent} />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]}
          showsVerticalScrollIndicator={false}
        >
          {!!questionText && (
            <>
              <Text style={[styles.questionHeader, isRtl && styles.rtl]}>{questionText}</Text>
              <QuestionAttribution
                lang={lang}
                submittedByUserId={questionCredit?.submittedByUserId}
                showAuthor={questionCredit?.showAuthor}
                submitterUsername={questionCredit?.submitterUsername}
                style={styles.questionHeaderCredit}
              />
            </>
          )}

          {showCompare && (
            <View style={styles.compareBox}>
              <Text style={[styles.compareTitle, isRtl && styles.rtl]}>🌍 {t.worldAnswers.compareTitle}</Text>
              <View style={[styles.chipRow, flexRow(isRtl)]}>
                {chips.map((c) => {
                  const active = c === langFilter;
                  const label = c === "all"
                    ? `${t.worldAnswers.all} · ${answerList.length}`
                    : `${LANG_FLAG[c]} ${t.worldAnswers.langName[c]} · ${counts[c]}`;
                  return (
                    <TouchableOpacity
                      key={c}
                      onPress={() => pickFilter(c)}
                      activeOpacity={0.7}
                      style={[styles.chip, active && styles.chipActive]}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                    >
                      <Text style={[styles.chipTxt, active && styles.chipTxtActive]}>{label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          )}

          {answerList.length === 0 ? (
            <View style={styles.emptyCard}>
              <Text style={[styles.emptyTxt, isRtl && styles.rtl]}>{t.questionDetail.emptyMsg}</Text>
            </View>
          ) : (
            visible.map((entry) => {
              const meta = entry.style && (entry.style as StyleKey) in StyleColors
                ? { emoji: STYLE_EMOJI[entry.style as StyleKey], color: StyleColors[entry.style as StyleKey] }
                : { emoji: "💭", color: Colors.muted };
              const styleLabel = entry.style ? (t.common.styles as Record<string, string>)[entry.style] ?? entry.style : "";
              const isOwn = entry.userId != null && entry.userId === currentUser?.id;
              return (
                <View key={entry.id} style={styles.card}>
                  <TouchableOpacity
                    style={[styles.userRow, flexRow(isRtl)]}
                    onPress={() => entry.userId && router.push(`/player/${entry.userId}`)}
                    activeOpacity={0.7}
                    disabled={!entry.userId}
                  >
                    <Avatar uri={entry.avatarUrl} label={entry.username ?? entry.guestName ?? "?"} size={26} />
                    <Text style={styles.username}>
                      {isOwn ? t.common.ownTag : `@${entry.username ?? entry.guestName ?? t.party.guestLabel}`}
                    </Text>
                  </TouchableOpacity>

                  <Text style={[styles.answer, isRtl && styles.rtl]}>{entry.text}</Text>

                  <View style={[styles.metaRow, flexRow(isRtl)]}>
                    {!!styleLabel && (
                      <View style={[styles.styleBadge, { backgroundColor: meta.color + "22" }]}>
                        <Text style={styles.styleBadgeEmoji}>{meta.emoji}</Text>
                        <Text style={[styles.styleBadgeTxt, { color: meta.color }]}>{styleLabel}</Text>
                      </View>
                    )}
                    <Text style={styles.votes}>❤️ {entry.vote_count ?? 0}</Text>
                  </View>

                  <ReactionBar answerId={entry.id} isRtl={isRtl} isOwn={isOwn} />
                  <CommentSection answerId={entry.id} isRtl={isRtl} startExpanded={false} />
                </View>
              );
            })
          )}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bg },
  content: { paddingHorizontal: Spacing.md, paddingTop: Spacing.sm, gap: Spacing.sm },

  topBar: { paddingHorizontal: Spacing.md, paddingBottom: Spacing.md },
  backBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border, justifyContent: "center", alignItems: "center" },
  backIcon: { fontSize: 16, color: Colors.text, fontWeight: "700" },

  center: { flex: 1, justifyContent: "center", alignItems: "center", paddingHorizontal: Spacing.xl },

  questionHeader: { ...Typography.h3, color: Colors.text, fontWeight: "800", marginBottom: 4 },
  questionHeaderCredit: { marginBottom: Spacing.sm },

  emptyCard: { backgroundColor: Colors.surface, borderRadius: BorderRadius.xl, borderWidth: 1, borderColor: Colors.border, padding: Spacing.lg, alignItems: "center" },
  emptyTxt: { ...Typography.body, color: Colors.muted, textAlign: "center" },

  card: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.md,
    gap: Spacing.sm,
  },
  userRow: { alignItems: "center", gap: Spacing.sm, alignSelf: "flex-start" },
  username: { ...Typography.body, fontWeight: "700", color: Colors.text },

  answer: { ...Typography.body, color: Colors.text, fontWeight: "700", lineHeight: 20 },

  metaRow: { alignItems: "center", justifyContent: "space-between" },
  styleBadge: { flexDirection: "row", alignItems: "center", gap: 4, alignSelf: "flex-start", borderRadius: BorderRadius.full, paddingHorizontal: 8, paddingVertical: 3 },
  styleBadgeEmoji: { fontSize: 12 },
  styleBadgeTxt: { fontSize: 11, fontWeight: "700" },
  votes: { ...Typography.caption, color: Colors.muted, fontWeight: "700" },

  compareBox: { gap: Spacing.xs, marginBottom: Spacing.xs },
  compareTitle: { ...Typography.caption, color: Colors.muted, fontWeight: "800" },
  chipRow: { flexWrap: "wrap", gap: 6 },
  chip: { borderRadius: BorderRadius.full, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface, paddingHorizontal: 10, paddingVertical: 5 },
  chipActive: { backgroundColor: Colors.accent, borderColor: Colors.accent },
  chipTxt: { fontSize: 12, fontWeight: "700", color: Colors.text },
  chipTxtActive: { color: "#FFFFFF" },

  rtl: { textAlign: "right", writingDirection: "rtl" },
});
