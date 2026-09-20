// app/followers.tsx
// Follower/following list — reached by tapping the follower or following
// count on app/(tabs)/profile.tsx (own profile) or app/player/[id].tsx
// (public profile). Params: userId (whose list), type ("followers" |
// "following"), username (optional, for the header subtitle — passed by
// the caller since it's already loaded there, avoiding an extra fetch).
import React, { useEffect, useState } from "react";
import { View, Text, TouchableOpacity, FlatList, ActivityIndicator, StyleSheet } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Colors, Spacing, Typography, BorderRadius } from "../constants/design";
import { social } from "../lib/supabase";
import { trackEvent } from "../lib/analytics";
import { useLangStore, useAuthStore } from "../store";
import { translations } from "../lib/i18n";
import { flexRow } from "../lib/rtl";
import { Avatar } from "../components/Avatar";
import { toggleFollow } from "../lib/follow";

interface ListedUser {
  id: string;
  username: string;
  display_name: string | null;
  avatar_url: string | null;
  level: number | null;
}

type ListType = "followers" | "following";

export default function FollowersScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { userId, type, username } = useLocalSearchParams<{ userId: string; type: string; username?: string }>();
  const listType: ListType = type === "following" ? "following" : "followers";
  const { lang } = useLangStore();
  const t = translations[lang];
  const isRtl = lang === "AR";
  const currentUser = useAuthStore((s) => s.user);

  const [loading, setLoading] = useState(true);
  const [results, setResults] = useState<ListedUser[]>([]);
  const [followingIds, setFollowingIds] = useState<Set<string>>(new Set());
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!userId) { setLoading(false); return; }
    (async () => {
      setLoading(true);
      try {
        const rows = listType === "followers"
          ? await social.getFollowersList(userId)
          : await social.getFollowingList(userId);
        if (cancelled) return;
        setResults(rows);
        if (currentUser) {
          const following = await social.getFollowingAmong(currentUser.id, rows.map((u) => u.id));
          if (!cancelled) setFollowingIds(following);
        }
      } catch (err) {
        console.error("[Followers] list fetch failed:", err);
        if (!cancelled) setResults([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [userId, listType, currentUser?.id]);

  // P1.10 — was calling social.followUser/unfollowUser directly: a guest
  // (this screen needs no auth to view) could tap Follow, see the
  // optimistic flip, then watch it silently revert when the RPC rejected
  // (auth.uid() required server-side) — no sign-up nudge, unlike
  // player/[id].tsx and search.tsx's identical action, both already routed
  // through this same shared helper. Same source-label shape as before
  // (`${listType}_list`), just produced by the helper's own follow_created
  // call now instead of inline here.
  const handleToggleFollow = (targetId: string) => {
    if (busyId) return;
    toggleFollow({
      userId: targetId,
      currentlyFollowing: followingIds.has(targetId),
      t,
      source: `${listType}_list`,
      onSignupPrompt: () => router.push("/(tabs)/profile"),
      applyOptimistic: (next) => setFollowingIds((prev) => {
        const s = new Set(prev);
        if (next) s.add(targetId); else s.delete(targetId);
        return s;
      }),
      rollback: (appliedNext) => setFollowingIds((prev) => {
        const s = new Set(prev);
        if (appliedNext) s.delete(targetId); else s.add(targetId);
        return s;
      }),
      setBusy: (busy) => setBusyId(busy ? targetId : null),
    });
  };

  const title = listType === "followers" ? t.followList.followersTitle : t.followList.followingTitle;
  const emptyMsg = listType === "followers" ? t.followList.followersEmpty : t.followList.followingEmpty;

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={[styles.topBar, flexRow(isRtl)]}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()} activeOpacity={0.7}>
          <Text style={styles.backIcon}>{isRtl ? "→" : "←"}</Text>
        </TouchableOpacity>
        <View style={styles.titleWrap}>
          <Text style={[styles.title, isRtl && styles.rtl]}>{title}</Text>
          {!!username && <Text style={[styles.subtitle, isRtl && styles.rtl]}>@{username}</Text>}
        </View>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={Colors.accent} />
        </View>
      ) : results.length === 0 ? (
        <View style={styles.center}>
          <Text style={styles.promptIcon}>👥</Text>
          <Text style={[styles.promptTxt, isRtl && styles.rtl]}>{emptyMsg}</Text>
        </View>
      ) : (
        <FlatList
          data={results}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          showsVerticalScrollIndicator={false}
          renderItem={({ item }) => {
            const isMe = item.id === currentUser?.id;
            const isFollowing = followingIds.has(item.id);
            return (
              <TouchableOpacity
                style={[styles.row, flexRow(isRtl)]}
                onPress={() => {
                  void trackEvent("profile_opened", { viewed_user_id: item.id, source: `${listType}_list` });
                  router.push(`/player/${item.id}`);
                }}
                activeOpacity={0.7}
              >
                <Avatar uri={item.avatar_url} label={item.display_name ?? item.username} size={40} />
                <View style={styles.rowBody}>
                  <View style={[styles.nameRow, flexRow(isRtl)]}>
                    <Text style={styles.username}>@{item.username}</Text>
                    <View style={styles.levelBadge}>
                      <Text style={styles.levelTxt}>Lv {item.level ?? 1}</Text>
                    </View>
                  </View>
                  {!!item.display_name && item.display_name !== item.username && (
                    <Text style={styles.displayName}>{item.display_name}</Text>
                  )}
                </View>
                {!isMe && (
                  <TouchableOpacity
                    style={[styles.followBtn, isFollowing && styles.followBtnOn]}
                    onPress={() => handleToggleFollow(item.id)}
                    disabled={busyId === item.id}
                    activeOpacity={0.85}
                  >
                    {busyId === item.id ? (
                      <ActivityIndicator size="small" color={isFollowing ? Colors.accent : "#fff"} />
                    ) : (
                      <Text style={[styles.followBtnTxt, isFollowing && styles.followBtnTxtOn]}>
                        {isFollowing ? t.player.followingBtn : t.player.followBtn}
                      </Text>
                    )}
                  </TouchableOpacity>
                )}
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

  topBar: { alignItems: "center", gap: Spacing.sm, paddingHorizontal: Spacing.md, paddingBottom: Spacing.md },
  backBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border, justifyContent: "center", alignItems: "center" },
  backIcon: { fontSize: 16, color: Colors.text, fontWeight: "700" },
  titleWrap: { gap: 1 },
  title: { fontSize: 18, fontWeight: "800", color: Colors.text },
  subtitle: { ...Typography.caption, color: Colors.muted },

  center: { flex: 1, justifyContent: "center", alignItems: "center", gap: Spacing.sm, paddingHorizontal: Spacing.xl },
  promptIcon: { fontSize: 36 },
  promptTxt: { ...Typography.body, color: Colors.muted, textAlign: "center" },

  list: { paddingHorizontal: Spacing.md, paddingBottom: 40, gap: Spacing.sm },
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
  rowBody: { flex: 1, gap: 2 },
  nameRow: { alignItems: "center", gap: 6 },
  username: { ...Typography.body, fontWeight: "700", color: Colors.text },
  displayName: { ...Typography.caption, color: Colors.muted },
  levelBadge: { backgroundColor: Colors.accentDim, borderRadius: BorderRadius.full, paddingHorizontal: 8, paddingVertical: 2, borderWidth: 1, borderColor: Colors.accent + "55" },
  levelTxt: { fontSize: 11, fontWeight: "700", color: Colors.accent },

  followBtn: {
    minWidth: 96,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Colors.accent,
    borderRadius: BorderRadius.full,
    paddingHorizontal: Spacing.md,
    paddingVertical: 8,
  },
  followBtnOn: { backgroundColor: Colors.surfaceHigh, borderWidth: 1, borderColor: Colors.accent + "55" },
  followBtnTxt: { ...Typography.caption, fontWeight: "700", color: "#fff" },
  followBtnTxtOn: { color: Colors.accent },

  rtl: { textAlign: "right", writingDirection: "rtl" },
});
