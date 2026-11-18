// app/notifications.tsx
// In-app notification center — reached via the bell in the Feed header
// (app/(tabs)/feed.tsx). Lists follow/comment/reaction events (see
// supabase/sql/notifications.sql for how rows are created — entirely by
// DB triggers, never a client insert). Marks everything read the moment
// this screen mounts (spec: "mark all as read when the notification list
// is opened"), but keeps rendering the is_read snapshot from the initial
// fetch for this viewing session, so a notification that WAS unread when
// the screen opened still shows highlighted for however long the player
// is looking at it — it doesn't visually flip to "read" out from under
// them mid-scroll.

import React, { useEffect, useRef, useState } from "react";
import { View, Text, TouchableOpacity, FlatList, ActivityIndicator, StyleSheet, type ViewToken } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Colors, Spacing, Typography, BorderRadius } from "../constants/design";
import { notifications as notificationsApi, social, type NotificationRow, type FriendTodayAnswer } from "../lib/supabase";
import { useLangStore, useAuthStore } from "../store";
import { translations, type Translations } from "../lib/i18n";
import { flexRow } from "../lib/rtl";
import { Avatar } from "../components/Avatar";
import { maybeReportFirstReaction } from "../lib/firstAnswer";

// < 1 min -> "just now"; < 1h -> minutes; < 24h -> hours; else days. No
// week/month tiers — this list is capped at the 30 most recent
// notifications (get_notifications' p_limit default), so anything old
// enough to need those is already off the bottom of the list anyway.
function formatRelativeTime(dateStr: string, tc: Translations["notificationCenter"]): string {
  const minutes = Math.floor((Date.now() - new Date(dateStr).getTime()) / 60000);
  if (minutes < 1) return tc.justNowLabel;
  if (minutes < 60) return tc.minutesAgoLabel(minutes);
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return tc.hoursAgoLabel(hours);
  return tc.daysAgoLabel(Math.floor(hours / 24));
}

const TYPE_ICON: Record<NotificationRow["type"], string> = {
  follow: "👤",
  comment: "💬",
  reaction: "🔥",
  comment_reaction: "🔥",
  profile_question_answer: "❓",
  evolution: "✨",
  answer_removed: "🛡️",
  comment_removed: "🛡️",
  profile_question_published: "❓",
};

export default function NotificationsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { lang } = useLangStore();
  const t = translations[lang];
  const isRtl = lang === "AR";

  const [loading, setLoading] = useState(true);
  const [list, setList] = useState<NotificationRow[]>([]);
  // "Für dich": what the people I follow answered on today's cards.
  const [tab, setTab] = useState<"all" | "forYou">("all");
  const [friends, setFriends] = useState<{ following: number; rows: FriendTodayAnswer[] } | null>(null);
  const [friendsLoading, setFriendsLoading] = useState(false);
  const langKey = lang === "AR" ? "ar" : lang === "EN" ? "en" : "de";

  useEffect(() => {
    if (tab !== "forYou" || friends) return;
    let cancelled = false;
    setFriendsLoading(true);
    social.getFriendsTodayAnswers()
      .then((r) => { if (!cancelled) setFriends(r); })
      .catch(() => { if (!cancelled) setFriends({ following: -1, rows: [] }); })
      .finally(() => { if (!cancelled) setFriendsLoading(false); });
    return () => { cancelled = true; };
  }, [tab, friends]);

  // first_answer_reaction_seen (lib/firstAnswer.ts) — only for a "reacted
  // to your answer" row that was actually on screen (≥50% visible for
  // ≥500 ms), not for every row the list merely loaded: rows below the
  // fold haven't been perceived. The helper ignores every answer except
  // the stored first one and dedupes. Both refs: FlatList requires a
  // stable onViewableItemsChanged/viewabilityConfig pair.
  const reactionSeenViewability = useRef({ itemVisiblePercentThreshold: 50, minimumViewTime: 500 }).current;
  const onReactionRowsViewable = useRef(({ viewableItems }: { viewableItems: ViewToken[] }) => {
    const uid = useAuthStore.getState().user?.id;
    if (!uid) return;
    viewableItems.forEach((v) => {
      const row = v.item as NotificationRow | undefined;
      if (v.isViewable && row?.type === "reaction" && row.answer_id) {
        void maybeReportFirstReaction(uid, row.answer_id, 1, "notifications_list");
      }
    });
  }).current;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const rows = await notificationsApi.getAll();
        if (!cancelled) setList(rows);
      } catch {
        if (!cancelled) setList([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    // Best-effort, not awaited — a failed mark-read shouldn't block or
    // delay the list itself; worst case the bell badge is still showing
    // a stale count next time the Feed screen polls it.
    notificationsApi.markAllRead().catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const handlePress = (item: NotificationRow) => {
    if (item.type === "answer_removed" || item.type === "comment_removed") {
      // The content is gone — nothing to open.
      return;
    }
    if (item.type === "follow" || item.type === "profile_question_published") {
      // profile_question_published: the actor's profile shows their
      // current Profile Question (ProfileQuestionSection).
      router.push(`/player/${item.actor_user_id}`);
    } else if (item.type === "profile_question_answer") {
      // Recipient is the question's owner — their own profile is where
      // today's question and its answers live.
      router.push("/(tabs)/profile");
    } else if (item.type === "evolution") {
      // No answer/comment involved — "Profil" is the concrete target
      // this notification type actually has (spec: "Notification muss
      // auf das konkrete Ziel führen: Antwort, Kommentar, Profil etc.").
      router.push("/(tabs)/profile");
    } else if (item.answer_id) {
      // Covers comment/reaction/comment_reaction (all carry answer_id)
      // and profile_question_answer (answer_id is the answer that WAS
      // the profile-question reply — same destination, no special case
      // needed).
      router.push(`/answer/${item.answer_id}`);
    }
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={[styles.topBar, flexRow(isRtl)]}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()} activeOpacity={0.7}>
          <Text style={styles.backIcon}>{isRtl ? "→" : "←"}</Text>
        </TouchableOpacity>
        <Text style={[styles.title, isRtl && styles.rtl]}>{t.notificationCenter.title}</Text>
        <View style={styles.backBtn} />
      </View>

      <View style={[styles.tabs, flexRow(isRtl)]}>
        {(["all", "forYou"] as const).map((k) => (
          <TouchableOpacity
            key={k}
            style={[styles.tab, tab === k && styles.tabOn]}
            onPress={() => setTab(k)}
            activeOpacity={0.8}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === k }}
          >
            <Text style={[styles.tabTxt, tab === k && styles.tabTxtOn]}>
              {k === "all" ? t.notificationCenter.allTab : `✨ ${t.notificationCenter.forYouTab}`}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {tab === "forYou" ? (
        friendsLoading || !friends ? (
          <View style={styles.center}>
            <ActivityIndicator size="large" color={Colors.accent} />
          </View>
        ) : friends.following === -1 ? (
          <View style={styles.center}>
            <Text style={[styles.emptyTxt, isRtl && styles.rtl]}>{t.notificationCenter.loadFailedMsg}</Text>
          </View>
        ) : friends.rows.length === 0 ? (
          <View style={styles.center}>
            <Text style={styles.emptyIcon}>🃏</Text>
            <Text style={[styles.emptyTxt, isRtl && styles.rtl]}>
              {friends.following === 0 ? t.notificationCenter.forYouNoFollows : t.notificationCenter.forYouEmpty}
            </Text>
            {friends.following === 0 && (
              <TouchableOpacity style={styles.findBtn} onPress={() => router.push("/search")} activeOpacity={0.85}>
                <Text style={styles.findBtnTxt}>{t.notificationCenter.forYouFindFriends}</Text>
              </TouchableOpacity>
            )}
          </View>
        ) : (
          <FlatList
            data={friends.rows}
            keyExtractor={(item) => item.id}
            contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 40 }]}
            showsVerticalScrollIndicator={false}
            renderItem={({ item }) => {
              const name = item.username ? `@${item.username}` : "?";
              const q = item.questionText[langKey] || item.questionText.de;
              return (
                <TouchableOpacity
                  style={[styles.row, styles.friendRow, flexRow(isRtl)]}
                  onPress={() => router.push(`/answer/${item.id}`)}
                  activeOpacity={0.7}
                >
                  <Avatar uri={item.avatarUrl} label={item.username ?? "?"} size={40} />
                  <View style={styles.rowBody}>
                    <Text style={[styles.actionTxt, isRtl && styles.rtl]} numberOfLines={1}>{name}</Text>
                    {!!q && <Text style={[styles.friendQuestion, isRtl && styles.rtl]} numberOfLines={1}>{q}</Text>}
                    <Text style={[styles.friendAnswer, isRtl && styles.rtl]} numberOfLines={3}>„{item.text}“</Text>
                    <Text style={[styles.time, isRtl && styles.rtl]}>{formatRelativeTime(item.createdAt, t.notificationCenter)}</Text>
                  </View>
                </TouchableOpacity>
              );
            }}
          />
        )
      ) : loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={Colors.accent} />
        </View>
      ) : list.length === 0 ? (
        <View style={styles.center}>
          <Text style={styles.emptyIcon}>🔔</Text>
          <Text style={[styles.emptyTxt, isRtl && styles.rtl]}>{t.notificationCenter.emptyMsg}</Text>
        </View>
      ) : (
        <FlatList
          data={list}
          keyExtractor={(item) => item.id}
          contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 40 }]}
          showsVerticalScrollIndicator={false}
          viewabilityConfig={reactionSeenViewability}
          onViewableItemsChanged={onReactionRowsViewable}
          renderItem={({ item }) => {
            const name = item.actor_username ?? "?";
            const actionText =
              item.type === "follow" ? t.notificationCenter.followText(name)
              : item.type === "comment" ? t.notificationCenter.commentText(name)
              : item.type === "comment_reaction" ? t.notificationCenter.commentReactionText(name)
              : item.type === "profile_question_answer" ? t.notificationCenter.profileQuestionAnswerText(name)
              : item.type === "evolution" ? t.notificationCenter.evolutionText
              : item.type === "answer_removed" ? t.notificationCenter.answerRemovedText
              : item.type === "comment_removed" ? t.notificationCenter.commentRemovedText
              : item.type === "profile_question_published" ? t.notificationCenter.profileQuestionPublishedText(name)
              : t.notificationCenter.reactionText(name);
            const preview =
              item.type === "comment" || item.type === "comment_reaction" || item.type === "comment_removed"
                ? item.comment_preview
                : item.answer_preview;

            return (
              <TouchableOpacity
                style={[styles.row, flexRow(isRtl), !item.is_read && styles.rowUnread]}
                onPress={() => handlePress(item)}
                activeOpacity={0.7}
              >
                {!item.is_read && <View style={[styles.unreadDot, isRtl ? { right: 10 } : { left: 10 }]} />}
                <Avatar uri={item.actor_avatar_url} label={name} size={40} />
                <View style={styles.rowBody}>
                  <View style={[styles.actionRow, flexRow(isRtl)]}>
                    <Text style={styles.typeIcon}>{TYPE_ICON[item.type]}</Text>
                    <Text style={[styles.actionTxt, isRtl && styles.rtl]}>{actionText}</Text>
                  </View>
                  {!!preview && (
                    <Text style={[styles.preview, isRtl && styles.rtl]} numberOfLines={2}>
                      {preview}
                    </Text>
                  )}
                  <Text style={[styles.time, isRtl && styles.rtl]}>{formatRelativeTime(item.created_at, t.notificationCenter)}</Text>
                </View>
              </TouchableOpacity>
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
  title: { ...Typography.body, fontSize: 18, fontWeight: "800", color: Colors.text },

  center: { flex: 1, justifyContent: "center", alignItems: "center", gap: Spacing.sm, paddingHorizontal: Spacing.xl },
  emptyIcon: { fontSize: 36 },
  emptyTxt: { ...Typography.body, color: Colors.muted, textAlign: "center" },

  list: { paddingHorizontal: Spacing.md, gap: Spacing.sm },
  row: {
    alignItems: "center",
    gap: Spacing.sm,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.md,
    marginBottom: Spacing.sm,
  },
  rowUnread: { backgroundColor: Colors.accentDim, borderColor: Colors.accent + "55" },
  unreadDot: { position: "absolute", top: 10, width: 8, height: 8, borderRadius: 4, backgroundColor: Colors.accent },

  rowBody: { flex: 1, gap: 3 },
  actionRow: { alignItems: "center", gap: 6 },
  typeIcon: { fontSize: 13 },
  actionTxt: { ...Typography.body, fontWeight: "700", color: Colors.text, flexShrink: 1 },
  preview: { ...Typography.caption, color: Colors.muted },
  time: { ...Typography.caption, color: Colors.muted, fontSize: 11 },

  tabs: { gap: Spacing.sm, paddingHorizontal: Spacing.md, paddingBottom: Spacing.md },
  tab: {
    flex: 1, alignItems: "center", paddingVertical: 9, borderRadius: BorderRadius.full,
    backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border,
  },
  tabOn: { backgroundColor: Colors.accentDim, borderColor: Colors.accent },
  tabTxt: { ...Typography.body, fontWeight: "700", color: Colors.muted },
  tabTxtOn: { color: Colors.accent },
  friendRow: { alignItems: "flex-start" },
  friendQuestion: { ...Typography.caption, color: Colors.muted, fontStyle: "italic" },
  friendAnswer: { ...Typography.body, color: Colors.text },
  findBtn: { marginTop: Spacing.sm, backgroundColor: Colors.accent, borderRadius: BorderRadius.full, paddingHorizontal: Spacing.lg, paddingVertical: 10 },
  findBtnTxt: { ...Typography.body, fontWeight: "800", color: "#fff" },

  rtl: { textAlign: "right", writingDirection: "rtl" },
});
