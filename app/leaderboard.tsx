// app/leaderboard.tsx
// Two tabs: 🌍 Global (top 100 players worldwide, get_global_leaderboard)
// and 👥 Freunde (the people the signed-in player follows, plus
// themselves, get_friends_leaderboard — the screen's original/only view
// before the global tab was added). Both ranked by total XP directly
// (users.xp — not xp_events, which is still logged but only for a
// possible future weekly view). See supabase/sql/leaderboard.sql.
// Reached from the "🏆 Rangliste" button on app/(tabs)/profile.tsx.

import React, { useEffect, useState } from "react";
import { View, Text, ScrollView, TouchableOpacity, ActivityIndicator, StyleSheet, RefreshControl } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Colors, Spacing, Typography, BorderRadius, type StyleKey } from "../constants/design";
import { useLangStore, useAuthStore } from "../store";
import { translations } from "../lib/i18n";
import { flexRow } from "../lib/rtl";
import { social } from "../lib/supabase";
import { Avatar } from "../components/Avatar";
import { Companion, CompanionEgg } from "../components/Companion";
import { AdBanner } from "../components/AdBanner";
import { companionForStyle, stageForStyleCount } from "../lib/companions";
import { useOwnCompanion } from "../lib/useOwnCompanion";
import { rankForLevel } from "../lib/ranks";

interface LeaderboardRow {
  user_id: string;
  username: string;
  avatar_url: string | null;
  level: number;
  total_xp: number;
  dominant_style: string | null;
  // How many answers this player has in their own dominant_style — drives
  // that companion's own progression stage (stageForStyleCount), not the
  // player's overall level. See get_friends_leaderboard/get_global_leaderboard
  // in supabase/sql/leaderboard.sql.
  dominant_style_count: number;
  // Only present on global-tab rows (get_global_leaderboard's own rank
  // column) — friends-tab rows have no server-computed rank, the list's
  // own array index (already xp-ordered) is the rank there, same as before.
  rank?: number;
}

type Tab = "global" | "friends";

const MEDALS = ["🥇", "🥈", "🥉"];

export default function LeaderboardScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { lang } = useLangStore();
  const t = translations[lang];
  const isRtl = lang === "AR";
  const currentUser = useAuthStore((s) => s.user);
  // For the "Dein Rang" card when the caller isn't in the global top 100
  // — get_global_leaderboard has no reason to also carry the caller's own
  // username/avatar/level/companion when they're already known locally.
  const { companion: myCompanion, companionStage: myCompanionStage } = useOwnCompanion();

  const [tab, setTab] = useState<Tab>("global");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [rows, setRows] = useState<LeaderboardRow[]>([]);
  const [myRank, setMyRank] = useState<{ rank: number; total_xp: number } | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  // clearOnError: true for the initial-mount/tab-switch fetch (a failure
  // there means the list on screen belongs to the WRONG tab and must not
  // be left up), false for a pull-to-refresh (a failure there should leave
  // the already-loaded list exactly as it was, not blank it out).
  const fetchLeaderboard = async (isCancelled: () => boolean = () => false, clearOnError = false) => {
    if (!currentUser) return;
    setLoadFailed(false);
    try {
      if (tab === "global") {
        const [globalRows, rank] = await Promise.all([
          social.getGlobalLeaderboard(100),
          social.getMyGlobalRank(),
        ]);
        if (isCancelled()) return;
        setRows(globalRows);
        setMyRank(rank);
      } else {
        const data = await social.getFriendsLeaderboard(currentUser.id);
        if (isCancelled()) return;
        setRows(data);
      }
    } catch (err) {
      console.error("[Leaderboard] load failed:", err);
      if (isCancelled()) return;
      if (clearOnError) { setRows([]); setLoadFailed(true); }
    }
  };

  useEffect(() => {
    let cancelled = false;
    if (!currentUser) { setLoading(false); return; }
    (async () => {
      setLoading(true);
      await fetchLeaderboard(() => cancelled, true);
      if (!cancelled) setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [currentUser?.id, tab]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await fetchLeaderboard();
    } finally {
      setRefreshing(false);
    }
  };

  // Friends: get_friends_leaderboard always includes the caller — a lone
  // row means they follow nobody yet, which is exactly what emptyMsg
  // ("Folge Freunden…") is for. Global: that same "just me" case is
  // meaningless (get_global_leaderboard has no reason to ever return
  // only the caller), so it only counts as empty if the RPC genuinely
  // returned nothing at all.
  const isEmpty = !loading && !loadFailed && (tab === "friends" ? rows.length <= 1 : rows.length === 0);
  // Shown as a separate card below the list — only when on the global
  // tab, the caller has a real rank, and that rank fell outside the
  // fetched top 100 (i.e. their own row isn't already in `rows`).
  const showMyRankCard = tab === "global" && !loading && !loadFailed
    && !!currentUser && !!myRank && !rows.some((r) => r.user_id === currentUser.id);

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 40 }]}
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
      <TouchableOpacity
        style={[styles.backBtn, { alignSelf: isRtl ? "flex-end" : "flex-start" }]}
        onPress={() => router.back()}
        activeOpacity={0.7}
      >
        <Text style={styles.backIcon}>{isRtl ? "→" : "←"}</Text>
      </TouchableOpacity>

      <Text style={[styles.title, isRtl && styles.rtl]}>{t.leaderboard.title}</Text>

      <View style={[styles.tabRow, flexRow(isRtl)]}>
        <TouchableOpacity
          style={[styles.tabBtn, tab === "global" && styles.tabBtnActive]}
          onPress={() => setTab("global")}
          activeOpacity={0.8}
        >
          <Text style={[styles.tabBtnTxt, tab === "global" && styles.tabBtnTxtActive]}>{t.leaderboard.globalTab}</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tabBtn, tab === "friends" && styles.tabBtnActive]}
          onPress={() => setTab("friends")}
          activeOpacity={0.8}
        >
          <Text style={[styles.tabBtnTxt, tab === "friends" && styles.tabBtnTxtActive]}>{t.leaderboard.friendsTab}</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.weekHeader}>
        <Text style={[styles.weekLabel, isRtl && styles.centerRtl]}>{t.leaderboard.totalHeader}</Text>
      </View>

      {loading ? (
        <ActivityIndicator size="small" color={Colors.accent} style={styles.spinner} />
      ) : loadFailed ? (
        <Text style={[styles.emptyTxt, isRtl && styles.rtl]}>{t.leaderboard.loadFailed}</Text>
      ) : isEmpty ? (
        <Text style={[styles.emptyTxt, isRtl && styles.rtl]}>{t.leaderboard.emptyMsg}</Text>
      ) : (
        <View style={styles.list}>
          {rows.map((row, i) => {
            const isMe = row.user_id === currentUser?.id;
            const rankNum = row.rank ?? i + 1;
            const companion = row.dominant_style ? companionForStyle(row.dominant_style as StyleKey) : null;
            const companionStage = stageForStyleCount(row.dominant_style_count ?? 0);
            return (
              <View key={row.user_id} style={[styles.row, flexRow(isRtl), isMe && styles.rowMine]}>
                <View style={styles.rankWrap}>
                  {rankNum <= 3 ? (
                    <Text style={styles.medal}>{MEDALS[rankNum - 1]}</Text>
                  ) : (
                    <Text style={styles.rankTxt}>#{rankNum}</Text>
                  )}
                </View>

                <Avatar uri={row.avatar_url} label={row.username} size={40} />

                <View style={styles.identityWrap}>
                  <Text style={[styles.username, isRtl && styles.rtl]} numberOfLines={1}>
                    @{row.username}{isMe ? ` (${t.common.ownTag})` : ""}
                  </Text>
                  <Text style={[styles.rankTitle, isRtl && styles.rtl]}>
                    {t.ranks.titles[rankForLevel(row.level)]}
                  </Text>
                </View>

                <View style={styles.companionWrap} pointerEvents="none">
                  {companion ? (
                    <Companion type={companion.id} stage={companionStage} size={36} />
                  ) : (
                    <CompanionEgg size={36} />
                  )}
                </View>

                <View style={styles.xpWrap}>
                  <Text style={styles.xpVal}>{row.total_xp}</Text>
                  <Text style={styles.xpLbl}>{t.leaderboard.totalXpLabel}</Text>
                </View>
              </View>
            );
          })}

          {showMyRankCard && currentUser && myRank && (
            <View style={[styles.row, styles.myRankRow, flexRow(isRtl)]}>
              <View style={styles.rankWrap}>
                <Text style={styles.rankTxt}>#{myRank.rank}</Text>
              </View>

              <Avatar uri={currentUser.avatar_url} label={currentUser.username} size={40} />

              <View style={styles.identityWrap}>
                <Text style={[styles.username, isRtl && styles.rtl]} numberOfLines={1}>
                  @{currentUser.username} ({t.common.ownTag})
                </Text>
                <Text style={[styles.rankTitle, isRtl && styles.rtl]}>{t.leaderboard.myRankLabel(myRank.rank)}</Text>
              </View>

              <View style={styles.companionWrap} pointerEvents="none">
                {myCompanion ? (
                  <Companion type={myCompanion.id} stage={myCompanionStage} size={36} />
                ) : (
                  <CompanionEgg size={36} />
                )}
              </View>

              <View style={styles.xpWrap}>
                <Text style={styles.xpVal}>{myRank.total_xp}</Text>
                <Text style={styles.xpLbl}>{t.leaderboard.totalXpLabel}</Text>
              </View>
            </View>
          )}
        </View>
      )}
      <AdBanner />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bg },
  content: { paddingHorizontal: Spacing.md },

  backBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border, justifyContent: "center", alignItems: "center" },
  backIcon: { fontSize: 18, color: Colors.text },

  title: { ...Typography.h1, color: Colors.text, marginTop: Spacing.md, marginBottom: Spacing.md },

  tabRow: { gap: Spacing.sm, marginBottom: Spacing.md },
  tabBtn: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 10,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
  },
  tabBtnActive: { borderColor: Colors.accent, backgroundColor: Colors.accentDim },
  tabBtnTxt: { ...Typography.button, color: Colors.muted, fontWeight: "700" },
  tabBtnTxtActive: { color: Colors.accent, fontWeight: "800" },

  weekHeader: { alignItems: "center", gap: 2, marginBottom: Spacing.lg },
  weekLabel: { ...Typography.label, color: Colors.accent, fontWeight: "800", textTransform: "uppercase", letterSpacing: 1.2 },

  spinner: { marginTop: Spacing.xxl },
  emptyTxt: { ...Typography.body, color: Colors.muted, textAlign: "center", marginTop: Spacing.xxl, paddingHorizontal: Spacing.lg },

  list: { gap: Spacing.sm },
  row: {
    alignItems: "center",
    gap: Spacing.sm,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.sm,
  },
  rowMine: { borderColor: Colors.accent, backgroundColor: Colors.accentDim },
  // "Dein Rang" card — visually separated from the top-100 list (dashed
  // border + a bit of extra top margin) since it's not actually
  // contiguous with rank #100, unlike every other row's rank being
  // exactly one more than the row above it.
  myRankRow: { borderColor: Colors.accent, borderStyle: "dashed", marginTop: Spacing.sm },

  rankWrap: { width: 32, alignItems: "center" },
  medal: { fontSize: 22 },
  rankTxt: { ...Typography.body, color: Colors.muted, fontWeight: "800" },

  identityWrap: { flex: 1, gap: 1 },
  username: { ...Typography.body, color: Colors.text, fontWeight: "700" },
  rankTitle: { ...Typography.caption, color: Colors.amber, fontWeight: "700" },

  companionWrap: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },

  xpWrap: { alignItems: "center", minWidth: 52 },
  xpVal: { fontSize: 16, fontWeight: "900", color: Colors.accent },
  xpLbl: { ...Typography.label, color: Colors.muted },

  rtl: { textAlign: "right", writingDirection: "rtl" },
  // Centered text (weekLabel/weekCountdown) that must still get correct
  // Arabic shaping — writingDirection only, never textAlign:"right" (that
  // would pull centered content to one edge instead of keeping it centered).
  centerRtl: { writingDirection: "rtl" },
});
