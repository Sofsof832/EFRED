import React, { useCallback, useEffect, useRef, useState } from "react";
import { View, Text, ScrollView, TouchableOpacity, ActivityIndicator, StyleSheet, Animated, RefreshControl } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useFocusEffect } from "@react-navigation/native";
import { Colors, Spacing, Typography, BorderRadius, StyleColors, type StyleKey } from "../../constants/design";
import { social, notifications as notificationsApi } from "../../lib/supabase";
import { useLangStore, useAuthStore } from "../../store";
import { translations } from "../../lib/i18n";
import { flexRow } from "../../lib/rtl";
import { Avatar } from "../../components/Avatar";
import { ReactionBar } from "../../components/ReactionBar";
import { ReportModal } from "../../components/ReportModal";
import { CommentSection } from "../../components/CommentSection";

const STYLE_EMOJI: Record<StyleKey, string> = { funny: "😂", honest: "💙", brave: "🔥", empathy: "🤝" };

interface FeedEntry {
  id: string;
  text: string;
  style: string | null;
  created_at: string;
  userId: string | null;
  username: string | null;
  avatarUrl: string | null;
  question: string | null;
}

export default function FeedScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { lang } = useLangStore();
  const t = translations[lang];
  const isRtl = lang === "AR";
  const user = useAuthStore((s) => s.user);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [entries, setEntries] = useState<FeedEntry[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const [toastVisible, setToastVisible] = useState(false);
  const toastAnim = useRef(new Animated.Value(0)).current;

  // Reported answers vanish from the feed immediately, client-side — no
  // refetch needed, and no wait for the admin queue to act (auto-hide only
  // kicks in at report_count >= 3 — see supabase/sql/reports.sql).
  const [reportingId, setReportingId] = useState<string | null>(null);
  const [hiddenIds, setHiddenIds] = useState<Set<string>>(new Set());
  // Blocking a comment's author (CommentSection's onBlocked) drops every
  // entry by that user from this list immediately, not just their
  // comments — social.getFeed already excludes them server-side on the
  // NEXT fetch (see get_feed's redefinition in comments.sql), this is only
  // for what's already rendered in the current session.
  const [blockedUserIds, setBlockedUserIds] = useState<Set<string>>(new Set());

  const fetchFeed = useCallback(async (isCancelled: () => boolean = () => false) => {
    if (!user) { setEntries([]); return; }
    const rows = await social.getFeed(user.id);
    if (isCancelled()) return;
    setEntries(
      (rows ?? []).map((row: any) => {
        const q = Array.isArray(row.questions) ? row.questions[0] : row.questions;
        const u = Array.isArray(row.users) ? row.users[0] : row.users;
        return {
          id: row.id,
          text: row.text,
          style: row.style,
          created_at: row.created_at,
          userId: row.user_id ?? null,
          username: u?.username ?? null,
          avatarUrl: u?.avatar_url ?? null,
          question: q?.text_de ?? q?.text_ar ?? null,
        };
      })
    );
  }, [user?.id]);

  const fetchUnread = useCallback(async (isCancelled: () => boolean = () => false) => {
    if (!user) { setUnreadCount(0); return; }
    const n = await notificationsApi.getUnreadCount();
    if (!isCancelled()) setUnreadCount(n);
  }, [user?.id]);

  useEffect(() => {
    let cancelled = false;
    if (!user) { setEntries([]); setLoading(false); return; }
    (async () => {
      setLoading(true);
      try {
        await fetchFeed(() => cancelled);
      } catch {
        if (!cancelled) setEntries([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [user?.id]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([fetchFeed(), fetchUnread()]);
    } catch {
      // keep whatever was already on screen
    } finally {
      setRefreshing(false);
    }
  }, [fetchFeed, fetchUnread]);

  // Bell badge count — polled on mount AND every time this tab regains
  // focus (useFocusEffect covers both: it fires on initial mount, same as
  // this tab being focused for the first time, and again on every
  // subsequent tab switch back to Feed), so a badge cleared by visiting
  // /notifications is picked back up to 0 the moment the player returns
  // here. No realtime subscription for this v1, per spec — a plain poll
  // is enough for a count that only changes on someone else's action.
  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      fetchUnread(() => cancelled).catch(() => { if (!cancelled) setUnreadCount(0); });
      return () => { cancelled = true; };
    }, [fetchUnread])
  );

  const showToast = () => {
    setToastVisible(true);
    toastAnim.setValue(0);
    Animated.sequence([
      Animated.timing(toastAnim, { toValue: 1, duration: 200, useNativeDriver: true }),
      Animated.delay(1600),
      Animated.timing(toastAnim, { toValue: 0, duration: 200, useNativeDriver: true }),
    ]).start(() => setToastVisible(false));
  };

  if (loading) {
    return (
      <View style={[styles.center, { paddingTop: insets.top }]}>
        <ActivityIndicator size="large" color={Colors.accent} />
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 40 }]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor={Colors.accent}
            colors={[Colors.accent]}
            progressBackgroundColor={Colors.surface}
          />
        }
      >
        <View style={[styles.header, flexRow(isRtl)]}>
          <Text style={[styles.title, isRtl && styles.rtl]}>{t.tabs.feed}</Text>
          <View style={[styles.headerBtns, flexRow(isRtl)]}>
            <TouchableOpacity
              style={styles.searchBtn}
              onPress={() => router.push("/notifications")}
              activeOpacity={0.7}
              accessibilityLabel={t.notificationCenter.title}
            >
              <Text style={styles.searchIcon}>🔔</Text>
              {unreadCount > 0 && (
                <View style={styles.badge}>
                  <Text style={styles.badgeTxt}>{unreadCount > 9 ? "9+" : unreadCount}</Text>
                </View>
              )}
            </TouchableOpacity>
            <TouchableOpacity style={styles.searchBtn} onPress={() => router.push("/search")} activeOpacity={0.7}>
              <Text style={styles.searchIcon}>🔍</Text>
            </TouchableOpacity>
          </View>
        </View>

        {entries.filter((e) => !hiddenIds.has(e.id) && (!e.userId || !blockedUserIds.has(e.userId))).length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyIcon}>👥</Text>
            <Text style={[styles.emptyTxt, isRtl && styles.rtl]}>{t.feed.empty}</Text>
          </View>
        ) : (
          entries.filter((e) => !hiddenIds.has(e.id) && (!e.userId || !blockedUserIds.has(e.userId))).map((entry) => {
            const meta = entry.style && (entry.style as StyleKey) in StyleColors
              ? { emoji: STYLE_EMOJI[entry.style as StyleKey], color: StyleColors[entry.style as StyleKey] }
              : { emoji: "💭", color: Colors.muted };
            const styleLabel = entry.style
              ? (t.common.styles as Record<string, string>)[entry.style] ?? entry.style
              : "";
            const dateLabel = new Date(entry.created_at).toLocaleDateString(
              lang === "AR" ? "ar" : lang === "DE" ? "de" : "en",
              { day: "2-digit", month: "short" }
            );
            return (
              <View key={entry.id} style={styles.card}>
                <TouchableOpacity
                  style={[styles.userRow, flexRow(isRtl)]}
                  onPress={() => entry.userId && router.push(`/player/${entry.userId}`)}
                  activeOpacity={0.7}
                  disabled={!entry.userId}
                >
                  <Avatar uri={entry.avatarUrl} label={entry.username ?? "?"} size={30} />
                  <Text style={styles.username}>@{entry.username ?? "?"}</Text>
                </TouchableOpacity>

                {entry.question && (
                  <Text style={[styles.question, isRtl && styles.rtl]} numberOfLines={2}>
                    {entry.question}
                  </Text>
                )}
                <Text style={[styles.answer, isRtl && styles.rtl]}>{entry.text}</Text>

                <View style={[styles.metaRow, flexRow(isRtl)]}>
                  <View style={[styles.styleBadge, { backgroundColor: meta.color + "22" }]}>
                    <Text style={styles.styleBadgeEmoji}>{meta.emoji}</Text>
                    {!!styleLabel && <Text style={[styles.styleBadgeTxt, { color: meta.color }]}>{styleLabel}</Text>}
                  </View>
                  <View style={[styles.metaRight, flexRow(isRtl)]}>
                    <Text style={styles.date}>{dateLabel}</Text>
                    <TouchableOpacity style={styles.giftBtn} onPress={showToast} activeOpacity={0.7}>
                      <Text style={styles.giftIcon}>🎁</Text>
                    </TouchableOpacity>
                    {entry.userId !== user?.id && (
                      <TouchableOpacity
                        style={styles.giftBtn}
                        onPress={() => setReportingId(entry.id)}
                        activeOpacity={0.7}
                        accessibilityLabel={t.report.flagLabel}
                      >
                        <Text style={styles.giftIcon}>🚩</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>

                <ReactionBar answerId={entry.id} isRtl={isRtl} />
                <CommentSection
                  answerId={entry.id}
                  isRtl={isRtl}
                  onBlocked={(uid) => setBlockedUserIds((prev) => new Set(prev).add(uid))}
                />
              </View>
            );
          })
        )}
      </ScrollView>

      {toastVisible && (
        // toastAnim is native-driven (opacity/transform) — the shadow lives
        // on a plain View child instead of styles.toast's shadow properties
        // sitting directly on this Animated.View (crashes on iOS: "Style
        // property 'shadowColor' is not supported by native animated
        // module"). Positioning stays on the Animated.View since
        // position/bottom/alignSelf aren't shadow properties.
        <Animated.View
          pointerEvents="none"
          style={[
            styles.toastPosition,
            {
              bottom: insets.bottom + 24,
              opacity: toastAnim,
              transform: [{ translateY: toastAnim.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }],
            },
          ]}
        >
          <View style={styles.toast}>
            <Text style={styles.toastTxt}>{t.feed.giftToast}</Text>
          </View>
        </Animated.View>
      )}

      <ReportModal
        visible={!!reportingId}
        answerId={reportingId}
        onClose={() => setReportingId(null)}
        onReported={(answerId) => setHiddenIds((prev) => new Set(prev).add(answerId))}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root:    { flex: 1, backgroundColor: Colors.bg },
  center:  { flex: 1, backgroundColor: Colors.bg, justifyContent: "center", alignItems: "center" },
  content: { paddingHorizontal: Spacing.md, paddingBottom: 40 },

  header: { alignItems: "center", justifyContent: "space-between", marginBottom: Spacing.lg },
  title:  { fontSize: 22, fontWeight: "800", color: Colors.text, letterSpacing: -0.5 },
  headerBtns: { alignItems: "center", gap: Spacing.sm },
  searchBtn:  { width: 36, height: 36, borderRadius: 18, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border, justifyContent: "center", alignItems: "center" },
  searchIcon: { fontSize: 16 },
  badge: {
    position: "absolute",
    top: -3,
    right: -3,
    minWidth: 17,
    height: 17,
    borderRadius: 9,
    paddingHorizontal: 3,
    backgroundColor: Colors.red,
    borderWidth: 1.5,
    borderColor: Colors.bg,
    justifyContent: "center",
    alignItems: "center",
  },
  badgeTxt: { fontSize: 10, fontWeight: "800", color: "#fff" },

  emptyCard: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.xl,
    alignItems: "center",
    gap: Spacing.sm,
    marginTop: Spacing.xl,
  },
  emptyIcon: { fontSize: 36 },
  emptyTxt:  { ...Typography.body, color: Colors.muted, textAlign: "center" },

  card: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.md,
    marginBottom: Spacing.sm,
    gap: Spacing.sm,
  },
  userRow:  { alignItems: "center", gap: Spacing.sm, alignSelf: "flex-start" },
  username: { ...Typography.body, fontWeight: "700", color: Colors.text },

  question: { ...Typography.caption, color: Colors.muted },
  answer:   { ...Typography.body, color: Colors.text, fontWeight: "700", lineHeight: 20 },

  metaRow:   { alignItems: "center", justifyContent: "space-between", marginTop: 2 },
  metaRight: { alignItems: "center", gap: Spacing.sm },

  styleBadge:      { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: BorderRadius.full, paddingHorizontal: 8, paddingVertical: 3 },
  styleBadgeEmoji: { fontSize: 12 },
  styleBadgeTxt:   { fontSize: 11, fontWeight: "700" },

  date: { ...Typography.caption, color: Colors.muted },

  giftBtn:  { width: 28, height: 28, borderRadius: 14, backgroundColor: Colors.surfaceHigh, justifyContent: "center", alignItems: "center", borderWidth: 1, borderColor: Colors.border },
  giftIcon: { fontSize: 14 },

  toastPosition: { position: "absolute", alignSelf: "center" },
  toast: {
    backgroundColor: Colors.surfaceHigh,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: BorderRadius.full,
    paddingHorizontal: Spacing.lg,
    paddingVertical: 10,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.3,
    shadowRadius: 12,
    elevation: 8,
  },
  toastTxt: { ...Typography.body, color: Colors.text, fontWeight: "600" },

  rtl: { textAlign: "right", writingDirection: "rtl" },
});
