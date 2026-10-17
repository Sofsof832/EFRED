// components/PartyDailyHandoff.tsx
// Strategic realignment Block 1 — Party → Daily handoff. Rendered on the
// game-over screen of all five room modes (party, couple, guessme,
// impostor, whosaidit), never between rounds, so the end of a party
// naturally points back to EFRED Daily: stay connected with the people you
// just played with (follow), then go to today's question.
//
// Analytics (guards in lib/partyAnalytics.ts): party_to_daily_cta_viewed
// once per room when this card renders, party_to_daily_cta_clicked on tap,
// follow_created per created follow + party_connection_created once per
// (user, room), only after a follow was actually created.
// party_completed is NOT fired here — each mode's screen fires it when its
// room reaches "ended", so leaving before this card appears still counts.
//
// The Daily CTA calls the screen's leaveRoomLocally BEFORE navigating: tab
// screens stay mounted, so just switching tabs would keep the room
// subscription alive. leaveRoomLocally never ends the room — not even for
// the host — so nobody else is kicked or loses the results (unlike the
// screen's own Leave button, whose host behavior is unchanged).
import React, { useEffect, useState } from "react";
import { View, Text, TouchableOpacity, StyleSheet, ActivityIndicator } from "react-native";
import { useRouter } from "expo-router";
import { Colors, Spacing, Typography, BorderRadius } from "../constants/design";
import { translations, type Lang } from "../lib/i18n";
import { flexRow } from "../lib/rtl";
import { toggleFollow } from "../lib/follow";
import { social } from "../lib/supabase";
import { useAuthStore } from "../store";
import { followablePlayers, type HandoffPlayer, type PartyMode } from "../lib/partyHandoff";
import { trackPartyCtaViewed, trackPartyCtaClicked, trackPartyConnectionCreated } from "../lib/partyAnalytics";
import { Avatar } from "./Avatar";

export type { HandoffPlayer, PartyMode };

interface PartyDailyHandoffProps {
  lang: Lang;
  mode: PartyMode;
  roomId: string | null;
  players: HandoffPlayer[];
  // false where the end screen already has its own follow buttons (party).
  showFollow: boolean;
  // Must leave for THIS client only (each mode's leaveRoomLocally), never
  // the regular handleLeave — see the header.
  onLeaveRoom: () => void;
}

export function PartyDailyHandoff({ lang, mode, roomId, players, showFollow, onLeaveRoom }: PartyDailyHandoffProps) {
  const router = useRouter();
  const t = translations[lang];
  const isRtl = lang === "AR";
  const currentUserId = useAuthStore((s) => s.user?.id ?? null);
  const [followingIds, setFollowingIds] = useState<Set<string>>(new Set());
  const [busyId, setBusyId] = useState<string | null>(null);

  // Guests can't follow — the rows are hidden for them, same as party.tsx's
  // scoreboard follow buttons, so toggleFollow's signup gate never runs here.
  const followable = showFollow && currentUserId ? followablePlayers(players, currentUserId) : [];
  const followableKey = followable.map((p) => p.userId).join(",");

  useEffect(() => {
    trackPartyCtaViewed(mode, roomId);
  }, [mode, roomId]);

  useEffect(() => {
    if (!currentUserId || !followableKey) return;
    let cancelled = false;
    social.getFollowingAmong(currentUserId, followableKey.split(","))
      .then((ids) => { if (!cancelled) setFollowingIds(ids); })
      .catch(() => { /* best-effort; buttons default to "Follow" */ });
    return () => { cancelled = true; };
  }, [currentUserId, followableKey]);

  const handleFollow = (userId: string) => {
    if (busyId) return;
    toggleFollow({
      userId,
      currentlyFollowing: followingIds.has(userId),
      t,
      source: `${mode}_end`,
      onSignupPrompt: () => {},
      applyOptimistic: (next) => setFollowingIds((prev) => {
        const s = new Set(prev);
        if (next) s.add(userId); else s.delete(userId);
        return s;
      }),
      rollback: (applied) => setFollowingIds((prev) => {
        const s = new Set(prev);
        if (applied) s.delete(userId); else s.add(userId);
        return s;
      }),
      setBusy: (b) => setBusyId(b ? userId : null),
      trackProps: { mode, room_id: roomId },
      // Only reached after a follow was actually created (see toggleFollow).
      onFollowed: () => void trackPartyConnectionCreated(mode, roomId, userId, "handoff"),
    });
  };

  const handleDaily = () => {
    trackPartyCtaClicked(mode, roomId);
    onLeaveRoom();
    router.push("/(tabs)");
  };

  return (
    <View style={styles.card}>
      {followable.length > 0 && (
        <View style={styles.connect}>
          <Text style={[styles.connectTitle, isRtl && styles.rtl]}>{t.partyHandoff.connectTitle}</Text>
          {followable.map((p) => {
            const isFollowing = followingIds.has(p.userId);
            return (
              <View key={p.userId} style={[styles.playerRow, flexRow(isRtl)]}>
                <Avatar uri={p.avatarUrl ?? null} label={p.name} size={28} />
                <Text style={[styles.playerName, isRtl && styles.rtl]} numberOfLines={1}>{p.name}</Text>
                <TouchableOpacity
                  style={[styles.followBtn, isFollowing && styles.followBtnOn]}
                  onPress={() => handleFollow(p.userId)}
                  disabled={busyId === p.userId}
                  activeOpacity={0.85}
                >
                  {busyId === p.userId ? (
                    <ActivityIndicator size="small" color={isFollowing ? Colors.accent : "#fff"} />
                  ) : (
                    <Text style={[styles.followTxt, isFollowing && styles.followTxtOn]}>
                      {isFollowing ? t.player.followingBtn : t.player.followBtn}
                    </Text>
                  )}
                </TouchableOpacity>
              </View>
            );
          })}
        </View>
      )}

      <Text style={[styles.title, isRtl && styles.rtl]}>🌅 {t.partyHandoff.title}</Text>
      <Text style={[styles.body, isRtl && styles.rtl]}>{t.partyHandoff.body}</Text>
      <TouchableOpacity style={styles.dailyBtn} onPress={handleDaily} activeOpacity={0.85}>
        <Text style={styles.dailyBtnTxt}>{t.partyHandoff.dailyCta}</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    alignSelf: "stretch",
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.lg,
    marginVertical: Spacing.md,
    gap: Spacing.sm,
  },
  rtl: { textAlign: "right", writingDirection: "rtl" },
  connect: { gap: Spacing.xs, marginBottom: Spacing.sm },
  connectTitle: { ...Typography.caption, fontWeight: "800", color: Colors.sub },
  playerRow: { alignItems: "center", gap: Spacing.sm },
  playerName: { ...Typography.body, color: Colors.text, flex: 1 },
  followBtn: {
    minWidth: 84,
    alignItems: "center",
    backgroundColor: Colors.accent,
    borderRadius: BorderRadius.full,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  followBtnOn: { backgroundColor: "transparent", borderWidth: 1, borderColor: Colors.accent },
  followTxt: { ...Typography.caption, fontWeight: "800", color: "#fff" },
  followTxtOn: { color: Colors.accent },
  title: { ...Typography.body, fontWeight: "800", color: Colors.text },
  body: { ...Typography.caption, color: Colors.sub },
  dailyBtn: {
    alignItems: "center",
    backgroundColor: Colors.accent,
    borderRadius: BorderRadius.full,
    paddingVertical: 12,
    marginTop: Spacing.xs,
  },
  dailyBtnTxt: { ...Typography.body, fontWeight: "800", color: "#fff" },
});
