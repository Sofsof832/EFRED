// app/leaderboard.tsx
// Friends leaderboard — the people the signed-in player follows, plus
// themselves, ranked by total XP (supabase/sql/leaderboard.sql's
// get_friends_leaderboard, ranked by users.xp directly — not xp_events,
// which is still logged but only for a possible future weekly view).
// Reached from the "🏆 Rangliste" button on app/(tabs)/profile.tsx.

import React, { useEffect, useState } from "react";
import { View, Text, ScrollView, TouchableOpacity, ActivityIndicator, StyleSheet } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Colors, Spacing, Typography, BorderRadius, type StyleKey } from "../constants/design";
import { useLangStore, useAuthStore } from "../store";
import { translations } from "../lib/i18n";
import { flexRow } from "../lib/rtl";
import { social } from "../lib/supabase";
import { Avatar } from "../components/Avatar";
import { Companion, CompanionEgg } from "../components/Companion";
import { companionForStyle, stageForStyleCount } from "../lib/companions";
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
  // player's overall level. See get_friends_leaderboard in
  // supabase/sql/leaderboard.sql.
  dominant_style_count: number;
}

const MEDALS = ["🥇", "🥈", "🥉"];

export default function LeaderboardScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { lang } = useLangStore();
  const t = translations[lang];
  const isRtl = lang === "AR";
  const currentUser = useAuthStore((s) => s.user);

  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<LeaderboardRow[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (!currentUser) { setLoading(false); return; }
    (async () => {
      setLoading(true);
      setLoadFailed(false);
      try {
        const data = await social.getFriendsLeaderboard(currentUser.id);
        if (cancelled) return;
        setRows(data);
      } catch (err) {
        console.error("[Leaderboard] load failed:", err);
        if (!cancelled) setLoadFailed(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [currentUser?.id]);

  // get_friends_leaderboard always includes the caller — a lone row means
  // they follow nobody yet.
  const isEmpty = !loading && !loadFailed && rows.length <= 1;

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 40 }]}
      showsVerticalScrollIndicator={false}
    >
      <TouchableOpacity
        style={[styles.backBtn, { alignSelf: isRtl ? "flex-end" : "flex-start" }]}
        onPress={() => router.back()}
        activeOpacity={0.7}
      >
        <Text style={styles.backIcon}>{isRtl ? "→" : "←"}</Text>
      </TouchableOpacity>

      <Text style={[styles.title, isRtl && styles.rtl]}>{t.leaderboard.title}</Text>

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
            const companion = row.dominant_style ? companionForStyle(row.dominant_style as StyleKey) : null;
            const companionStage = stageForStyleCount(row.dominant_style_count ?? 0);
            return (
              <View key={row.user_id} style={[styles.row, flexRow(isRtl), isMe && styles.rowMine]}>
                <View style={styles.rankWrap}>
                  {i < 3 ? (
                    <Text style={styles.medal}>{MEDALS[i]}</Text>
                  ) : (
                    <Text style={styles.rankTxt}>#{i + 1}</Text>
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
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bg },
  content: { paddingHorizontal: Spacing.md },

  backBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border, justifyContent: "center", alignItems: "center" },
  backIcon: { fontSize: 18, color: Colors.text },

  title: { ...Typography.h1, color: Colors.text, marginTop: Spacing.md, marginBottom: Spacing.md },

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
