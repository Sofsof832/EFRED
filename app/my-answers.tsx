// app/my-answers.tsx
// "Alle meine Antworten" — the full, paginated answer history, reached by
// tapping the compact summary card on app/(tabs)/profile.tsx (UX pass,
// 2026-09-23: that screen used to render this whole list inline; it now
// only shows a title/count/1-answer preview and links here).
//
// Row markup, per-row styles, and the style-meta lookup below are moved
// here VERBATIM from profile.tsx's old inline list — same question/answer
// text, style badge, winner trophy, date, ReactionBar (isOwn — renders
// nothing, same as every other "your own answer" spot in this app, see
// components/ReactionBar.tsx), and CommentSection. Nothing about how a
// single row looks or behaves changed, only where it's rendered and how
// many can be loaded.
//
// Pagination reuses answers.getOwnHistory's new `offset` param (lib/
// supabase.ts) — not a new backend structure, the same query PostgREST
// already ran, just paged via `.range()` instead of a flat `.limit()`.
// Tapping a row opens app/answer/[id].tsx, the same single-answer screen
// notification taps already land on (app/notifications.tsx) — reused as
// the "existing answer/context navigation," not a new destination.
import React, { useCallback, useState } from "react";
import { View, Text, FlatList, TouchableOpacity, ActivityIndicator, StyleSheet } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useFocusEffect } from "@react-navigation/native";
import { Colors, Spacing, Typography, BorderRadius } from "../constants/design";
import { answers as answersApi } from "../lib/supabase";
import { useLangStore } from "../store";
import { translations } from "../lib/i18n";
import { flexRow } from "../lib/rtl";
import { ReactionBar } from "../components/ReactionBar";
import { CommentSection } from "../components/CommentSection";

const PAGE_SIZE = 20;

// Same lookup as profile.tsx's old HISTORY_STYLE_META — kept as its own
// local copy rather than a shared import, matching this codebase's
// existing convention of a small per-screen style-emoji/color table (see
// feed.tsx's/app/answer/[id].tsx's own STYLE_EMOJI, neither shared either).
const HISTORY_STYLE_META: Record<string, { emoji: string; color: string }> = {
  funny:   { emoji: "😂", color: Colors.amber },
  honest:  { emoji: "💙", color: "#0F766E" },
  brave:   { emoji: "🔥", color: Colors.red },
  empathy: { emoji: "🤝", color: Colors.accent },
};

interface OwnAnswer {
  id: string;
  text: string;
  style: string | null;
  vote_count: number | null;
  is_winner: boolean | null;
  created_at: string;
  question: string | null;
}

export default function MyAnswersScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { lang } = useLangStore();
  const t = translations[lang];
  const isRtl = lang === "AR";

  const [answers, setAnswers] = useState<OwnAnswer[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);

  const mapRow = (row: any): OwnAnswer => {
    const q = Array.isArray(row.questions) ? row.questions[0] : row.questions;
    return {
      id: row.id,
      text: row.text,
      style: row.style,
      vote_count: row.vote_count,
      is_winner: row.is_winner,
      created_at: row.created_at,
      // Same 3-lang pick as profile.tsx's original history fetch / app/
      // answer/[id].tsx: AR prefers its own text (falling back to DE),
      // DE/EN prefer text_en (falling back to DE).
      question: lang === "AR" ? (q?.text_ar ?? q?.text_de) : (q?.text_en ?? q?.text_de),
    };
  };

  // Reload from scratch on every focus (not just mount) — same "answer
  // history should reflect the most recent state" reasoning
  // profile.tsx's own pull-to-refresh already had for this data, just
  // triggered by navigation instead of a manual pull here.
  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      (async () => {
        setLoading(true);
        try {
          const rows = await answersApi.getOwnHistory(PAGE_SIZE, 0);
          if (cancelled) return;
          const mapped = (rows ?? []).map(mapRow);
          setAnswers(mapped);
          setHasMore(mapped.length === PAGE_SIZE);
        } catch {
          if (!cancelled) { setAnswers([]); setHasMore(false); }
        } finally {
          if (!cancelled) setLoading(false);
        }
      })();
      return () => { cancelled = true; };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [lang])
  );

  const handleLoadMore = async () => {
    if (loading || loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const rows = await answersApi.getOwnHistory(PAGE_SIZE, answers.length);
      const mapped = (rows ?? []).map(mapRow);
      setAnswers((prev) => [...prev, ...mapped]);
      setHasMore(mapped.length === PAGE_SIZE);
    } catch {
      // Leave hasMore as-is; the next onEndReached (or a re-focus) retries.
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={[styles.topBar, flexRow(isRtl)]}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()} activeOpacity={0.7}>
          <Text style={styles.backIcon}>{isRtl ? "→" : "←"}</Text>
        </TouchableOpacity>
        <Text style={[styles.title, isRtl && styles.rtl]} numberOfLines={1}>{t.profile.historyAllTitle}</Text>
        <View style={styles.backBtn} />
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={Colors.accent} />
        </View>
      ) : answers.length === 0 ? (
        <View style={styles.center}>
          <Text style={[styles.emptyTxt, isRtl && styles.rtl]}>{t.profile.historyEmpty}</Text>
        </View>
      ) : (
        <FlatList
          data={answers}
          keyExtractor={(item) => item.id}
          contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 40 }]}
          showsVerticalScrollIndicator={false}
          onEndReachedThreshold={0.4}
          onEndReached={handleLoadMore}
          ListFooterComponent={loadingMore ? (
            <ActivityIndicator size="small" color={Colors.accent} style={{ marginVertical: Spacing.md }} />
          ) : null}
          renderItem={({ item: entry }) => {
            const styleKey = entry.style ?? "";
            const meta = HISTORY_STYLE_META[styleKey] ?? { emoji: "💭", color: Colors.muted };
            const styleLabel = (t.common.styles as Record<string, string>)[styleKey] ?? styleKey;
            const dateLabel = new Date(entry.created_at).toLocaleDateString(
              lang === "AR" ? "ar" : lang === "DE" ? "de" : "en",
              { day: "2-digit", month: "short" }
            );
            return (
              <View style={styles.historyCard}>
                <TouchableOpacity onPress={() => router.push(`/answer/${entry.id}`)} activeOpacity={0.7}>
                  {!!entry.question && (
                    <Text style={[styles.historyQuestion, isRtl && styles.rtl]} numberOfLines={2}>
                      {entry.question}
                    </Text>
                  )}
                  <Text style={[styles.historyAnswer, isRtl && styles.rtl]} numberOfLines={3}>
                    {entry.text}
                  </Text>
                  <View style={[styles.historyMetaRow, flexRow(isRtl)]}>
                    <View style={[styles.historyStyleBadge, { backgroundColor: meta.color + "22" }]}>
                      <Text style={styles.historyStyleEmoji}>{meta.emoji}</Text>
                      <Text style={[styles.historyStyleTxt, { color: meta.color }]}>{styleLabel}</Text>
                    </View>
                    <View style={[styles.historyMetaRight, flexRow(isRtl)]}>
                      {entry.is_winner && <Text style={styles.historyTrophy}>🏆</Text>}
                      <Text style={styles.historyDate}>{dateLabel}</Text>
                    </View>
                  </View>
                </TouchableOpacity>
                {/* isOwn is always true here — every row in this list is the
                    signed-in user's own answer, so ReactionBar always
                    renders null (see components/ReactionBar.tsx). Mounted
                    anyway for the same footer shape as feed.tsx/index.tsx's
                    answer cards. */}
                <ReactionBar answerId={entry.id} isRtl={isRtl} isOwn />
                {/* Every answer on this screen is the signed-in player's
                    own — commenting on your own answer is allowed, same as
                    everywhere else CommentSection is mounted. */}
                <CommentSection answerId={entry.id} isRtl={isRtl} startExpanded={false} readOnly={false} />
              </View>
            );
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bg },

  topBar: { alignItems: "center", justifyContent: "space-between", gap: Spacing.sm, paddingHorizontal: Spacing.md, paddingBottom: Spacing.md },
  backBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border, justifyContent: "center", alignItems: "center" },
  backIcon: { fontSize: 16, color: Colors.text, fontWeight: "700" },
  title: { ...Typography.body, fontSize: 18, fontWeight: "800", color: Colors.text, flexShrink: 1, textAlign: "center" },

  center: { flex: 1, justifyContent: "center", alignItems: "center", paddingHorizontal: Spacing.xl },
  emptyTxt: { ...Typography.body, color: Colors.muted, textAlign: "center" },

  list: { paddingHorizontal: Spacing.md },

  historyCard:       { backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, borderWidth: 1, borderColor: Colors.border, padding: Spacing.md, marginBottom: Spacing.sm, gap: 6 },
  historyQuestion:   { ...Typography.caption, color: Colors.muted },
  historyAnswer:     { ...Typography.body, color: Colors.text, fontWeight: "700", lineHeight: 20 },
  historyMetaRow:    { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 2 },
  historyStyleBadge: { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: BorderRadius.full, paddingHorizontal: 8, paddingVertical: 3 },
  historyStyleEmoji: { fontSize: 12 },
  historyStyleTxt:   { fontSize: 11, fontWeight: "700" },
  historyMetaRight:  { flexDirection: "row", alignItems: "center", gap: 6 },
  historyDate:       { ...Typography.caption, color: Colors.muted },
  historyTrophy:     { fontSize: 14 },

  rtl: { textAlign: "right", writingDirection: "rtl" },
});
