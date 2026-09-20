import React, { useEffect, useRef, useState } from "react";
import { View, Text, TextInput, TouchableOpacity, FlatList, ActivityIndicator, StyleSheet } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Colors, Spacing, Typography, BorderRadius } from "../constants/design";
import { social } from "../lib/supabase";
import { useLangStore, useAuthStore } from "../store";
import { translations } from "../lib/i18n";
import { toggleFollow } from "../lib/follow";
import { trackEvent } from "../lib/analytics";
import { flexRow } from "../lib/rtl";
import { Avatar } from "../components/Avatar";

interface SearchResult {
  id: string;
  username: string;
  display_name: string | null;
  avatar_url: string | null;
  level: number | null;
}

export default function SearchScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { lang } = useLangStore();
  const t = translations[lang];
  const isRtl = lang === "AR";
  const currentUser = useAuthStore((s) => s.user);

  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [followingIds, setFollowingIds] = useState<Set<string>>(new Set());
  const [busyId, setBusyId] = useState<string | null>(null);

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    const q = query.trim();
    if (!q) { setResults([]); setLoading(false); return; }

    setLoading(true);
    debounceRef.current = setTimeout(async () => {
      try {
        const rows = await social.searchUsers(q, currentUser?.id ?? null, 20);
        const users = (rows ?? []) as SearchResult[];
        setResults(users);
        if (currentUser) {
          const following = await social.getFollowingAmong(currentUser.id, users.map((u) => u.id));
          setFollowingIds(following);
        }
      } catch {
        setResults([]);
      } finally {
        setLoading(false);
      }
    }, 300);

    return () => { if (debounceRef.current) clearTimeout(debounceRef.current); };
  }, [query, currentUser?.id]);

  const handleToggleFollow = (userId: string) => {
    if (busyId) return;
    const isFollowing = followingIds.has(userId);
    toggleFollow({
      userId,
      currentlyFollowing: isFollowing,
      t,
      source: "search",
      onSignupPrompt: () => router.push("/(tabs)/profile"),
      applyOptimistic: (next) => setFollowingIds((prev) => {
        const s = new Set(prev);
        if (next) s.add(userId); else s.delete(userId);
        return s;
      }),
      rollback: (appliedNext) => setFollowingIds((prev) => {
        const s = new Set(prev);
        if (appliedNext) s.delete(userId); else s.add(userId);
        return s;
      }),
      setBusy: (busy) => setBusyId(busy ? userId : null),
    });
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={[styles.topBar, flexRow(isRtl)]}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()} activeOpacity={0.7}>
          <Text style={styles.backIcon}>{isRtl ? "→" : "←"}</Text>
        </TouchableOpacity>
        <TextInput
          style={[styles.input, isRtl && styles.rtl]}
          placeholder={t.search.placeholder}
          placeholderTextColor={Colors.muted}
          value={query}
          onChangeText={setQuery}
          autoFocus
          autoCapitalize="none"
          autoCorrect={false}
        />
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={Colors.accent} />
        </View>
      ) : query.trim() === "" ? (
        <View style={styles.center}>
          <Text style={styles.promptIcon}>🔍</Text>
          <Text style={[styles.promptTxt, isRtl && styles.rtl]}>{t.search.prompt}</Text>
        </View>
      ) : results.length === 0 ? (
        <View style={styles.center}>
          <Text style={[styles.promptTxt, isRtl && styles.rtl]}>{t.search.noResults}</Text>
        </View>
      ) : (
        <FlatList
          data={results}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          showsVerticalScrollIndicator={false}
          renderItem={({ item }) => {
            const isFollowing = followingIds.has(item.id);
            return (
              <TouchableOpacity
                style={[styles.row, flexRow(isRtl)]}
                onPress={() => {
                  void trackEvent("profile_opened", { viewed_user_id: item.id, source: "search" });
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
  input: {
    flex: 1,
    ...Typography.body,
    color: Colors.text,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
  },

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
