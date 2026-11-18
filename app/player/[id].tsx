import React, { useEffect, useState } from "react";
import { View, Text, ScrollView, TouchableOpacity, ActivityIndicator, StyleSheet, RefreshControl } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Colors, Spacing, Typography, BorderRadius, StyleColors, CompanionStyleColors, type StyleKey, type CompanionStyleKey } from "../../constants/design";
import { auth, answers as answersApi, social, users as usersApi } from "../../lib/supabase";
import { ActionMenu } from "../../components/ActionMenu";
import { confirmAndBlockUser, unblockUser } from "../../lib/blocking";
import { useLangStore, useAuthStore } from "../../store";
import { translations } from "../../lib/i18n";
import { toggleFollow } from "../../lib/follow";
import { flexRow } from "../../lib/rtl";
import { Avatar } from "../../components/Avatar";
import { CommentSection } from "../../components/CommentSection";
import { Companion, CompanionEgg } from "../../components/Companion";
import { CompanionLookView } from "../../components/CompanionLookView";
import { PlusBadge } from "../../components/PlusBadge";
import { useLookOf } from "../../lib/usePlus";
import { frameById } from "../../lib/plus";
import { ProfileQuestionSection } from "../../components/ProfileQuestionSection";
import { companionForStyle, stageForStyleCount, dominantStyleFromCounts } from "../../lib/companions";
import { rankForLevel } from "../../lib/ranks";

// Received-reaction styles, incl. 😈 → "cheeky" (Fanak) — this screen's
// identity bar and companion read get_style_counts, not answers.style.
const STYLE_ORDER: CompanionStyleKey[] = ["funny", "honest", "brave", "empathy", "cheeky"];
const STYLE_EMOJI: Record<StyleKey, string> = { funny: "😂", honest: "💙", brave: "🔥", empathy: "🤝" };

interface PublicProfile {
  id: string;
  username: string;
  display_name: string | null;
  avatar_url: string | null;
  bio: string | null;
  level: number | null;
  xp: number | null;
  streak_days: number | null;
}

interface PublicAnswer {
  id: string;
  text: string;
  style: string | null;
  vote_count: number | null;
  is_winner: boolean | null;
  created_at: string;
  question: string | null;
}

// get_style_counts (supabase/sql/feed_optimization.sql) returns one row per
// style already grouped/counted server-side — one row per style, not one
// per answer — so this sums counts per bucket instead of counting rows.
const EMPTY_STYLE_COUNTS: Record<CompanionStyleKey, number> = { funny: 0, honest: 0, brave: 0, empathy: 0, cheeky: 0 };

function sumStyleCounts(rows: { style: string | null; count: number }[]): Record<CompanionStyleKey, number> {
  const counts: Record<CompanionStyleKey, number> = { ...EMPTY_STYLE_COUNTS };
  rows.forEach((r) => {
    if (r.style && (r.style as CompanionStyleKey) in counts) {
      counts[r.style as CompanionStyleKey] += Number(r.count) || 0;
    }
  });
  return counts;
}

function percentsFromCounts(counts: Record<CompanionStyleKey, number>): Record<CompanionStyleKey, number> {
  const total = STYLE_ORDER.reduce((sum, k) => sum + counts[k], 0);
  const pct: Record<CompanionStyleKey, number> = { ...EMPTY_STYLE_COUNTS };
  if (total === 0) return pct;
  STYLE_ORDER.forEach((k) => { pct[k] = Math.round((counts[k] / total) * 100); });
  return pct;
}

export default function PlayerProfileScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const theirLook = useLookOf(id);
  const theirFrame = frameById(theirLook.frame);
  const { lang } = useLangStore();
  const t = translations[lang];
  const isRtl = lang === "AR";
  const currentUser = useAuthStore((s) => s.user);
  const isOwnProfile = !!currentUser && currentUser.id === id;

  const [loading, setLoading]   = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [profile, setProfile]   = useState<PublicProfile | null>(null);
  const [stylePct, setStylePct] = useState<Record<CompanionStyleKey, number>>({ ...EMPTY_STYLE_COUNTS });
  const [styleCounts, setStyleCounts] = useState<Record<CompanionStyleKey, number>>({ ...EMPTY_STYLE_COUNTS });
  const [history, setHistory]   = useState<PublicAnswer[]>([]);

  const [followerCount, setFollowerCount]   = useState(0);
  const [followingCount, setFollowingCount] = useState(0);
  const [isFollowingUser, setIsFollowingUser] = useState(false);
  const [followBusy, setFollowBusy] = useState(false);

  // Profile Daily Question is now components/ProfileQuestionSection.tsx
  // (Profile hierarchy pass) — self-contained/self-fetching, same as
  // WeeklyArchive/CompanionShowcase elsewhere. refreshKey forces it to
  // remount (and refetch) on pull-to-refresh, same trick this codebase
  // already uses for SubmitQuestionPrompt/SubmitQuestionTile — it exposes
  // no imperative refetch of its own.
  const [refreshKey, setRefreshKey] = useState(0);

  const fetchProfileAndHistory = async (isCancelled: () => boolean = () => false, clearOnError = false) => {
    if (!id) return;
    try {
      const [profileRow, styleRows, historyRows] = await Promise.all([
        auth.getPublicProfile(id),
        answersApi.getStyleCounts(id),
        answersApi.getPublicForUser(id, 10),
      ]);
      if (isCancelled()) return;
      setProfile(profileRow as PublicProfile | null);
      const counts = sumStyleCounts((styleRows ?? []) as { style: string | null; count: number }[]);
      setStyleCounts(counts);
      setStylePct(percentsFromCounts(counts));
      setHistory(
        ((historyRows ?? []) as any[]).map((row) => {
          const q = Array.isArray(row.questions) ? row.questions[0] : row.questions;
          return {
            id: row.id,
            text: row.text,
            style: row.style,
            vote_count: row.vote_count,
            is_winner: row.is_winner,
            created_at: row.created_at,
            question: q?.text_de ?? q?.text_ar ?? null,
          };
        })
      );
    } catch {
      // A refresh-triggered failure should never blank out an already-
      // loaded profile the user is currently reading — only the initial
      // mount fetch (clearOnError) falls through to the "not found" state.
      if (!isCancelled() && clearOnError) setProfile(null);
    }
  };

  useEffect(() => {
    let cancelled = false;
    if (!id) { setLoading(false); return; }
    (async () => {
      setLoading(true);
      await fetchProfileAndHistory(() => cancelled, true);
      if (!cancelled) setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [id]);

  // Separate from the profile/history load above so switching auth state
  // (e.g. logging in while viewing this screen) doesn't re-fetch everything.
  const fetchFollowState = async (isCancelled: () => boolean = () => false) => {
    if (!id) return;
    try {
      const [followers, following, followingFlag] = await Promise.all([
        social.getFollowers(id),
        social.getFollowing(id),
        currentUser && currentUser.id !== id ? social.isFollowing(id) : Promise.resolve(false),
      ]);
      if (isCancelled()) return;
      setFollowerCount(followers);
      setFollowingCount(following);
      setIsFollowingUser(followingFlag);
    } catch {
      // Best-effort; counts/button just keep their previous values.
    }
  };

  useEffect(() => {
    let cancelled = false;
    if (!id) return;
    fetchFollowState(() => cancelled);
    return () => { cancelled = true; };
  }, [id, currentUser?.id]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([fetchProfileAndHistory(), fetchFollowState()]);
      setRefreshKey((k) => k + 1);
    } finally {
      setRefreshing(false);
    }
  };

  // ── Block / unblock (App Store readiness, Guideline 1.2) ──
  // Server-side the block then stops every interaction both ways and the
  // follow between the two (supabase/sql/block_enforcement.sql).
  const [isBlockedUser, setIsBlockedUser] = useState(false);
  const [blockBusy, setBlockBusy] = useState(false);
  const currentUserId = currentUser?.id ?? null;
  useEffect(() => {
    let cancelled = false;
    if (!id || !currentUserId || currentUserId === id) { setIsBlockedUser(false); return; }
    usersApi.isBlocked(id).then((blocked) => { if (!cancelled) setIsBlockedUser(blocked); });
    return () => { cancelled = true; };
  }, [id, currentUserId]);

  const handleToggleBlock = () => {
    if (!id || !currentUser || blockBusy) return;
    if (isBlockedUser) {
      setBlockBusy(true);
      unblockUser({ userId: id, t, onUnblocked: () => setIsBlockedUser(false) })
        .finally(() => setBlockBusy(false));
      return;
    }
    confirmAndBlockUser({
      userId: id,
      username: profile?.username ?? null,
      t,
      onBlocked: () => {
        setIsBlockedUser(true);
        // The block also ended any follow between the two (server-side).
        if (isFollowingUser) {
          setIsFollowingUser(false);
          setFollowerCount((c) => Math.max(0, c - 1));
        }
      },
    });
  };

  const handleToggleFollow = () => {
    if (!id || followBusy) return;
    toggleFollow({
      userId: id,
      currentlyFollowing: isFollowingUser,
      t,
      source: "player_profile",
      onSignupPrompt: () => router.push("/(tabs)/profile"),
      applyOptimistic: (next) => {
        setIsFollowingUser(next);
        setFollowerCount((c) => Math.max(0, c + (next ? 1 : -1)));
      },
      rollback: (appliedNext) => {
        setIsFollowingUser(!appliedNext);
        setFollowerCount((c) => Math.max(0, c + (appliedNext ? -1 : 1)));
      },
      setBusy: setFollowBusy,
    });
  };

  if (loading) {
    return (
      <View style={[styles.center, { paddingTop: insets.top }]}>
        <ActivityIndicator size="large" color={Colors.accent} />
      </View>
    );
  }

  if (!profile) {
    return (
      <View style={[styles.center, { paddingTop: insets.top, paddingHorizontal: Spacing.xl }]}>
        <TouchableOpacity
          style={[styles.backBtn, { top: insets.top + 12 }, isRtl ? { right: Spacing.md } : { left: Spacing.md }]}
          onPress={() => router.back()}
          activeOpacity={0.7}
        >
          <Text style={styles.backIcon}>{isRtl ? "→" : "←"}</Text>
        </TouchableOpacity>
        <Text style={[styles.notFoundTitle, isRtl && styles.rtl]}>{t.player.notFoundTitle}</Text>
        <Text style={[styles.notFoundMsg, isRtl && styles.rtl]}>{t.player.notFoundMsg}</Text>
      </View>
    );
  }

  const streak = profile.streak_days ?? 0;
  const hasStyleData = STYLE_ORDER.some((k) => stylePct[k] > 0);
  const dominantStyle = dominantStyleFromCounts(stylePct);
  const companion = dominantStyle ? companionForStyle(dominantStyle) : null;
  const companionStage = dominantStyle ? stageForStyleCount(styleCounts[dominantStyle]) : 1;
  const langKey = lang.toLowerCase() as "de" | "ar" | "en";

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
      <View style={[styles.headerRow, flexRow(isRtl)]}>
        <TouchableOpacity
          style={styles.backBtnInline}
          onPress={() => router.back()}
          activeOpacity={0.7}
        >
          <Text style={styles.backIcon}>{isRtl ? "→" : "←"}</Text>
        </TouchableOpacity>
        {/* ⋯ -> Block / Unblock (App Store Guideline 1.2) */}
        {!isOwnProfile && !!currentUser && (
          <ActionMenu
            isRtl={isRtl}
            accessibilityLabel={t.safety.moreActionsLabel}
            cancelLabel={t.safety.cancelAction}
            items={[
              isBlockedUser
                ? { key: "unblock", label: t.safety.unblockBtn, onPress: handleToggleBlock }
                : { key: "block", label: `🚫 ${t.safety.blockUserBtn}`, destructive: true, onPress: handleToggleBlock },
            ]}
          />
        )}
      </View>

      {/* ── Avatar + identity ─────────────────────────────── */}
      <View style={styles.avatarSection}>
        <View style={styles.avatarRing}>
          <View style={styles.avatarCircle}>
            <Avatar uri={profile.avatar_url} label={profile.display_name ?? profile.username} size={80} />
          </View>
        </View>
        <Text style={[styles.displayName, theirFrame && { color: theirFrame.colors[0] }]}>{profile.display_name ?? profile.username}</Text>
        {theirLook.plus && <PlusBadge founder={theirLook.founder} />}
        <Text style={styles.handle}>@{profile.username}</Text>

        {!!profile.bio && (
          <Text style={[styles.bioTxt, isRtl && styles.rtl]}>{profile.bio}</Text>
        )}

        <View style={[styles.followCountsRow, flexRow(isRtl)]}>
          <TouchableOpacity
            onPress={() => router.push({ pathname: "/followers", params: { userId: profile.id, type: "followers", username: profile.username } })}
            activeOpacity={0.7}
          >
            <Text style={[styles.followCounts, isRtl && styles.rtl]}>{followerCount} {t.player.followersLabel}</Text>
          </TouchableOpacity>
          <Text style={styles.followCountsDot}>·</Text>
          <TouchableOpacity
            onPress={() => router.push({ pathname: "/followers", params: { userId: profile.id, type: "following", username: profile.username } })}
            activeOpacity={0.7}
          >
            <Text style={[styles.followCounts, isRtl && styles.rtl]}>{followingCount} {t.player.followingLabel}</Text>
          </TouchableOpacity>
        </View>

        {!isOwnProfile && (
          <TouchableOpacity
            style={[styles.followBtn, isFollowingUser && styles.followBtnOn]}
            onPress={handleToggleFollow}
            disabled={followBusy}
            activeOpacity={0.85}
          >
            {followBusy ? (
              <ActivityIndicator size="small" color={isFollowingUser ? Colors.accent : "#fff"} />
            ) : (
              <Text style={[styles.followBtnTxt, isFollowingUser && styles.followBtnTxtOn]}>
                {isFollowingUser ? t.player.followingBtn : t.player.followBtn}
              </Text>
            )}
          </TouchableOpacity>
        )}

        {isBlockedUser && (
          <Text style={[styles.blockedNote, isRtl && styles.rtl]}>🚫 {t.safety.blockedToastNamed(`@${profile.username}`)}</Text>
        )}
      </View>

      {/* ── Soul companion ───────────────────────────────── */}
      <View style={styles.companionSection}>
        {companion ? (
          <>
            <CompanionLookView look={theirLook} size={140}>
              <Companion type={companion.id} stage={companionStage} size={140} render3d interactive outfit={theirLook.emblem} skin={theirLook.skin} />
            </CompanionLookView>
            <Text style={[styles.companionName, isRtl && styles.rtl]}>
              {t.companion.stageLine(companion.stageNames[langKey][companionStage - 1], companionStage)}
            </Text>
          </>
        ) : (
          <>
            <CompanionEgg size={140} />
            <Text style={[styles.companionName, isRtl && styles.rtl]}>{t.companion.mysteryHint}</Text>
          </>
        )}
      </View>

      {/* ── Today's Question (Profile hierarchy pass) — moved ahead of
          Stats/Style-identity, right after identity+companion, per
          "Identity > Companion > Today's Question > Social/Stats >
          History". Same component/props on app/(tabs)/profile.tsx (own
          profile) — see that file and components/ProfileQuestionSection.tsx
          for the shared implementation. */}
      <ProfileQuestionSection userId={id!} isOwnProfile={isOwnProfile} lang={lang} key={`pq-${refreshKey}`} />

      {/* ── Stats: level / streak / XP ──────────────────────── */}
      <View style={styles.statsGrid}>
        <View style={[styles.statCard, styles.statCardAccent]}>
          <Text style={styles.statIcon}>⚡</Text>
          <Text style={styles.statVal}>{profile.level ?? 1}</Text>
          <Text style={styles.statLbl}>{t.player.levelLabel}</Text>
          <Text style={styles.rankTitle}>{t.ranks.titles[rankForLevel(profile.level ?? 1)]}</Text>
        </View>
        <View style={[styles.statCard, streak > 0 && styles.statCardAmber]}>
          <Text style={styles.statIcon}>🔥</Text>
          <Text style={[styles.statVal, streak > 0 && styles.statValAmber]}>{streak}</Text>
          <Text style={styles.statLbl}>{streak === 1 ? t.player.streakSingular : t.player.streakPlural}</Text>
        </View>
        <View style={styles.statCard}>
          <Text style={styles.statIcon}>🏆</Text>
          <Text style={styles.statVal}>{(profile.xp ?? 0).toLocaleString()}</Text>
          <Text style={styles.statLbl}>{t.player.xpLabel}</Text>
        </View>
      </View>

      {/* ── Style identity bar ──────────────────────────────── */}
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, isRtl && styles.rtl]}>{t.player.identityTitle}</Text>
        {!hasStyleData ? (
          <View style={styles.emptyCard}>
            <Text style={[styles.emptyTxt, isRtl && styles.rtl]}>{t.player.identityEmpty}</Text>
          </View>
        ) : (
          <View style={styles.identityCard}>
            <View style={[styles.identityTrack, flexRow(isRtl)]}>
              {STYLE_ORDER.map((k) => stylePct[k] > 0 && (
                <View key={k} style={{ width: `${stylePct[k]}%`, backgroundColor: CompanionStyleColors[k] }} />
              ))}
            </View>
            <View style={styles.identityLegend}>
              {STYLE_ORDER.map((k) => (
                <View key={k} style={[styles.legendItem, flexRow(isRtl)]}>
                  <View style={[styles.legendDot, { backgroundColor: CompanionStyleColors[k] }]} />
                  <Text style={[styles.legendTxt, isRtl && styles.rtl]}>
                    {stylePct[k]}% {t.common.styles[k]}
                  </Text>
                </View>
              ))}
            </View>
          </View>
        )}
      </View>

      {/* ── Public answers ──────────────────────────────────── */}
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, isRtl && styles.rtl]}>{t.player.historyTitle}</Text>
        {history.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={[styles.emptyTxt, isRtl && styles.rtl]}>{t.player.historyEmpty}</Text>
          </View>
        ) : (
          history.map((entry) => {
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
              <View key={entry.id} style={styles.historyCard}>
                {entry.question && (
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
                    {!!styleLabel && <Text style={[styles.historyStyleTxt, { color: meta.color }]}>{styleLabel}</Text>}
                  </View>
                  <View style={[styles.historyMetaRight, flexRow(isRtl)]}>
                    {entry.is_winner && <Text style={styles.historyTrophy}>🏆</Text>}
                    <Text style={styles.historyDate}>{dateLabel}</Text>
                  </View>
                </View>

                {/* Main use case for this screen: visiting someone else's
                    profile and leaving a comment on their answer —
                    readOnly stays false (the default) here. */}
                <CommentSection answerId={entry.id} isRtl={isRtl} startExpanded={false} readOnly={false} />
              </View>
            );
          })
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root:   { flex: 1, backgroundColor: Colors.bg },
  center: { flex: 1, backgroundColor: Colors.bg, justifyContent: "center", alignItems: "center" },
  content:{ paddingHorizontal: Spacing.md, gap: Spacing.lg },

  backBtn: { position: "absolute", width: 36, height: 36, borderRadius: 18, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border, justifyContent: "center", alignItems: "center" },
  backBtnInline: { width: 36, height: 36, borderRadius: 18, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border, justifyContent: "center", alignItems: "center" },
  backIcon: { fontSize: 16, color: Colors.text, fontWeight: "700" },

  notFoundTitle: { fontSize: 22, fontWeight: "800", color: Colors.text, textAlign: "center", marginBottom: Spacing.sm },
  notFoundMsg:   { ...Typography.body, color: Colors.muted, textAlign: "center" },

  avatarSection: { alignItems: "center", gap: Spacing.sm, paddingVertical: Spacing.sm },
  avatarRing:    { width: 92, height: 92, borderRadius: 46, padding: 3, backgroundColor: Colors.accent, justifyContent: "center", alignItems: "center", shadowColor: Colors.accent, shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.4, shadowRadius: 20, elevation: 8 },
  avatarCircle:  { width: 86, height: 86, borderRadius: 43, backgroundColor: Colors.surfaceHigh, justifyContent: "center", alignItems: "center", overflow: "hidden" },
  displayName:   { fontSize: 24, fontWeight: "800", color: Colors.text, letterSpacing: -0.5 },
  handle:        { ...Typography.body, color: Colors.muted },
  bioTxt:        { ...Typography.body, color: Colors.text, textAlign: "center", paddingHorizontal: Spacing.lg, marginTop: 2 },

  followCountsRow: { alignItems: "center", gap: 6, marginTop: 2 },
  followCounts: { ...Typography.body, color: Colors.sub, fontWeight: "600" },
  followCountsDot: { ...Typography.body, color: Colors.muted },

  headerRow: { alignItems: "center", justifyContent: "space-between" },
  blockedNote: { ...Typography.caption, color: Colors.muted, marginTop: Spacing.xs },
  followBtn: {
    marginTop: Spacing.xs,
    minWidth: 150,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Colors.accent,
    borderRadius: BorderRadius.full,
    paddingHorizontal: Spacing.xl,
    paddingVertical: 11,
    shadowColor: Colors.accent,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 5,
  },
  followBtnOn: {
    backgroundColor: Colors.surfaceHigh,
    borderWidth: 1,
    borderColor: Colors.accent + "55",
    shadowOpacity: 0,
    elevation: 0,
  },
  followBtnTxt:   { ...Typography.button, color: "#fff" },
  followBtnTxtOn: { color: Colors.accent },

  companionSection: { alignItems: "center", gap: Spacing.xs, paddingVertical: Spacing.sm },
  companionName: { ...Typography.body, color: Colors.sub, fontWeight: "700" },

  statsGrid: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.sm },
  statCard:  { flex: 1, minWidth: "30%", backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, padding: Spacing.md, alignItems: "center", gap: 4, borderWidth: 1, borderColor: Colors.border },
  statCardAccent:{ borderColor: Colors.accent + "55", backgroundColor: Colors.accentDim },
  statCardAmber: { borderColor: Colors.amber + "55", backgroundColor: Colors.amberDim },
  statIcon:  { fontSize: 20 },
  statVal:   { fontSize: 22, fontWeight: "900", color: Colors.text, letterSpacing: -1 },
  statValAmber:{ color: Colors.amber },
  statLbl:   { ...Typography.caption, color: Colors.muted, textAlign: "center" },
  rankTitle: { ...Typography.label, color: Colors.accent, fontWeight: "800", textAlign: "center", marginTop: 2 },

  section:      { gap: Spacing.sm },
  sectionTitle: { ...Typography.label, color: Colors.muted, textTransform: "uppercase", letterSpacing: 1.2 },

  emptyCard: { backgroundColor: Colors.surface, borderRadius: BorderRadius.xl, borderWidth: 1, borderColor: Colors.border, padding: Spacing.lg, alignItems: "center" },
  emptyTxt:  { ...Typography.body, color: Colors.muted, textAlign: "center" },

  identityCard:  { backgroundColor: Colors.surface, borderRadius: BorderRadius.xl, borderWidth: 1, borderColor: Colors.border, padding: Spacing.md, gap: Spacing.sm },
  identityTrack: { height: 12, borderRadius: BorderRadius.full, overflow: "hidden", backgroundColor: Colors.surfaceHigh },
  identityLegend:{ gap: 6 },
  legendItem:    { alignItems: "center", gap: 6 },
  legendDot:     { width: 8, height: 8, borderRadius: 4 },
  legendTxt:     { ...Typography.caption, color: Colors.sub },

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
