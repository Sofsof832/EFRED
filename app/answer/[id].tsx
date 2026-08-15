// app/answer/[id].tsx
// Single-answer detail view — the destination for a comment/reaction
// notification tap (app/notifications.tsx: "comment/reaction -> the
// answer, ideally with the comment section expanded"). Nothing in the app
// had a standalone per-answer screen before this — Feed/Heute only ever
// render an answer inline as part of a list — so this exists purely to
// give a notification tap somewhere real to land, regardless of whether
// the answer's author is someone the notified player follows (Feed is
// follows-only; this isn't).

import React, { useEffect, useState } from "react";
import { View, Text, ScrollView, TouchableOpacity, ActivityIndicator, StyleSheet } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Colors, Spacing, Typography, BorderRadius, StyleColors, type StyleKey } from "../../constants/design";
import { answers as answersApi } from "../../lib/supabase";
import { useLangStore, useAuthStore } from "../../store";
import { translations } from "../../lib/i18n";
import { flexRow } from "../../lib/rtl";
import { Avatar } from "../../components/Avatar";
import { ReactionBar } from "../../components/ReactionBar";
import { CommentSection } from "../../components/CommentSection";
import { QuestionAttribution } from "../../components/QuestionAttribution";

const STYLE_EMOJI: Record<StyleKey, string> = { funny: "😂", honest: "💙", brave: "🔥", empathy: "🤝" };

interface AnswerDetail {
  id: string;
  text: string;
  style: string | null;
  created_at: string;
  userId: string | null;
  username: string | null;
  avatarUrl: string | null;
  question: string | null;
  questionSubmittedByUserId: string | null;
  questionShowAuthor: boolean;
  questionSubmitterUsername: string | null;
}

export default function AnswerDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { lang } = useLangStore();
  const t = translations[lang];
  const isRtl = lang === "AR";
  const currentUser = useAuthStore((s) => s.user);

  const [loading, setLoading] = useState(true);
  const [entry, setEntry] = useState<AnswerDetail | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!id) { setLoading(false); return; }
    (async () => {
      setLoading(true);
      try {
        const row: any = await answersApi.getById(id);
        if (cancelled) return;
        if (!row) { setEntry(null); return; }
        const q = Array.isArray(row.questions) ? row.questions[0] : row.questions;
        const u = Array.isArray(row.users) ? row.users[0] : row.users;
        setEntry({
          id: row.id,
          text: row.text,
          style: row.style,
          created_at: row.created_at,
          userId: row.user_id ?? null,
          username: u?.username ?? null,
          avatarUrl: u?.avatar_url ?? null,
          question: lang === "AR" ? (q?.text_ar ?? q?.text_de) : (q?.text_en ?? q?.text_de),
          questionSubmittedByUserId: q?.submitted_by_user_id ?? null,
          questionShowAuthor: !!q?.show_author,
          questionSubmitterUsername: (Array.isArray(q?.submitter) ? q?.submitter[0]?.username : q?.submitter?.username) ?? null,
        });
      } catch {
        if (!cancelled) setEntry(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [id, lang]);

  const meta = entry?.style && (entry.style as StyleKey) in StyleColors
    ? { emoji: STYLE_EMOJI[entry.style as StyleKey], color: StyleColors[entry.style as StyleKey] }
    : { emoji: "💭", color: Colors.muted };
  const styleLabel = entry?.style ? (t.common.styles as Record<string, string>)[entry.style] ?? entry.style : "";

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
      ) : !entry ? (
        <View style={styles.center}>
          <Text style={[styles.emptyTxt, isRtl && styles.rtl]}>{t.answerDetail.notFoundMsg}</Text>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.card}>
            <TouchableOpacity
              style={[styles.userRow, flexRow(isRtl)]}
              onPress={() => entry.userId && router.push(`/player/${entry.userId}`)}
              activeOpacity={0.7}
              disabled={!entry.userId}
            >
              <Avatar uri={entry.avatarUrl} label={entry.username ?? "?"} size={30} />
              <Text style={styles.username}>
                {entry.userId === currentUser?.id ? t.common.ownTag : `@${entry.username ?? "?"}`}
              </Text>
            </TouchableOpacity>

            {!!entry.question && (
              <>
                <Text style={[styles.question, isRtl && styles.rtl]}>{entry.question}</Text>
                <QuestionAttribution
                  lang={lang}
                  submittedByUserId={entry.questionSubmittedByUserId}
                  showAuthor={entry.questionShowAuthor}
                  submitterUsername={entry.questionSubmitterUsername}
                />
              </>
            )}
            <Text style={[styles.answer, isRtl && styles.rtl]}>{entry.text}</Text>

            {!!styleLabel && (
              <View style={[styles.styleBadge, { backgroundColor: meta.color + "22" }]}>
                <Text style={styles.styleBadgeEmoji}>{meta.emoji}</Text>
                <Text style={[styles.styleBadgeTxt, { color: meta.color }]}>{styleLabel}</Text>
              </View>
            )}

            <ReactionBar answerId={entry.id} isRtl={isRtl} isOwn={entry.userId === currentUser?.id} />
            <CommentSection answerId={entry.id} isRtl={isRtl} startExpanded />
          </View>
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bg },
  content: { paddingHorizontal: Spacing.md, paddingTop: Spacing.sm },

  topBar: { paddingHorizontal: Spacing.md, paddingBottom: Spacing.md },
  backBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border, justifyContent: "center", alignItems: "center" },
  backIcon: { fontSize: 16, color: Colors.text, fontWeight: "700" },

  center: { flex: 1, justifyContent: "center", alignItems: "center", paddingHorizontal: Spacing.xl },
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

  question: { ...Typography.caption, color: Colors.muted },
  answer: { ...Typography.body, color: Colors.text, fontWeight: "700", lineHeight: 20 },

  styleBadge: { flexDirection: "row", alignItems: "center", gap: 4, alignSelf: "flex-start", borderRadius: BorderRadius.full, paddingHorizontal: 8, paddingVertical: 3 },
  styleBadgeEmoji: { fontSize: 12 },
  styleBadgeTxt: { fontSize: 11, fontWeight: "700" },

  rtl: { textAlign: "right", writingDirection: "rtl" },
});
