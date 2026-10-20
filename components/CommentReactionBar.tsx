// components/CommentReactionBar.tsx
// Compact emoji reaction bar for a single COMMENT — same fixed 4-emoji
// set, same one-reaction-per-user, same optimistic-update-with-rollback
// shape as components/ReactionBar.tsx, but talks to
// commentReactions.toggle/getForComment (comment_reactions table,
// supabase/sql/engagement_notifications_v2.sql) instead of
// reactions.toggle/getForAnswer.
//
// Deliberately a SEPARATE component rather than a generalized ReactionBar
// (e.g. a `kind: "answer" | "comment"` prop) — ReactionBar was the exact
// site of a real regression earlier this QA pass (reactions silently
// rolling back — see supabase/sql/reaction_xp_regression_fix.sql); adding
// a second code path through it risks that fix, for a component that's
// already small enough to duplicate safely. If the two ever need to
// converge, do it once ReactionBar has had a full release cycle with no
// further reaction-flow bugs.
//
// No XP, no companion effect: comment_reactions is a fully separate table
// from public.reactions — get_style_counts only ever reads the latter, so
// this can never influence a companion's style count/dominant style/stage
// (see that SQL file's header for the explicit guardrail).

import React, { useEffect, useRef, useState } from "react";
import { View, Text, TouchableOpacity, Animated, StyleSheet } from "react-native";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import { safeImpact } from "../lib/haptics";
import { playSound } from "../lib/sound";
import { Colors, BorderRadius, Typography } from "../constants/design";
import { commentReactions as commentReactionsApi, engagement as engagementApi } from "../lib/supabase";
import { flexRow } from "../lib/rtl";
import { useAuthStore, useLangStore } from "../store";
import { translations } from "../lib/i18n";
import { maybeShowSignupNudge } from "../lib/signupNudge";
import { showAlert } from "../lib/alert";
import { ugcErrorMessage } from "../lib/ugcErrors";

// Same five as answers (components/ReactionBar.tsx) so the vocabulary is
// identical everywhere — comment reactions still never feed a companion.
const REACTION_EMOJIS = ["😂", "🔥", "💯", "🤝", "😈"] as const;

interface CommentReactionBarProps {
  commentId: string;
  isRtl: boolean;
  // Same reasoning as ReactionBar's isOwn — the server blocks a self-react
  // too (toggle_comment_reaction's own guard), this just skips rendering a
  // control that would only ever fail.
  isOwn?: boolean;
}

export function CommentReactionBar({ commentId, isRtl, isOwn }: CommentReactionBarProps) {
  const currentUser = useAuthStore((s) => s.user);
  const { lang } = useLangStore();
  const t = translations[lang];
  const router = useRouter();
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [myReaction, setMyReaction] = useState<string | null>(null);
  const scaleAnims = useRef<Record<string, Animated.Value>>(
    Object.fromEntries(REACTION_EMOJIS.map((e) => [e, new Animated.Value(1)])) as Record<string, Animated.Value>
  ).current;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const rows = await commentReactionsApi.getForComment(commentId);
        if (cancelled) return;
        const c: Record<string, number> = {};
        let mine: string | null = null;
        rows.forEach((row) => {
          c[row.emoji] = row.count;
          if (row.reacted_by_me) mine = row.emoji;
        });
        setCounts(c);
        setMyReaction(mine);
      } catch {
        // Best-effort — bar just shows all-zero counts if this fails.
      }
    })();
    return () => { cancelled = true; };
  }, [commentId]);

  const handleTap = async (emoji: string) => {
    if (!currentUser) {
      maybeShowSignupNudge(t, "react", () => router.push("/(tabs)/profile"));
      return;
    }
    safeImpact(Haptics.ImpactFeedbackStyle.Light);
    playSound("reaction");

    const previous = myReaction;
    const isSame = previous === emoji;

    setMyReaction(isSame ? null : emoji);
    setCounts((prev) => {
      const next = { ...prev };
      if (previous) next[previous] = Math.max(0, (next[previous] ?? 0) - 1);
      if (!isSame) next[emoji] = (next[emoji] ?? 0) + 1;
      return next;
    });

    scaleAnims[emoji].setValue(1);
    Animated.sequence([
      Animated.spring(scaleAnims[emoji], { toValue: 1.35, useNativeDriver: true, speed: 30, bounciness: 12 }),
      Animated.spring(scaleAnims[emoji], { toValue: 1, useNativeDriver: true, speed: 20, bounciness: 8 }),
    ]).start();

    try {
      const nowReacted = await commentReactionsApi.toggle(commentId, emoji);
      // Same first-time-only boundary as ReactionBar's push notify call —
      // a switch shouldn't spam a second push for a still-ongoing reaction.
      if (nowReacted && !previous) engagementApi.notifyCommentReaction(commentId);
    } catch (err) {
      setMyReaction(previous);
      // Block / suspension (block_enforcement.sql, user_suspension.sql): say why.
      const safetyMsg = ugcErrorMessage(err, t.safety);
      if (safetyMsg) showAlert("", safetyMsg);
      setCounts((prev) => {
        const next = { ...prev };
        if (previous) next[previous] = (next[previous] ?? 0) + 1;
        if (!isSame) next[emoji] = Math.max(0, (next[emoji] ?? 0) - 1);
        return next;
      });
    }
  };

  if (isOwn) return null;

  return (
    <View style={[styles.row, flexRow(isRtl)]}>
      {REACTION_EMOJIS.map((emoji) => {
        const count = counts[emoji] ?? 0;
        const isReacted = myReaction === emoji;
        return (
          <TouchableOpacity
            key={emoji}
            style={[styles.pill, isReacted && styles.pillOn]}
            onPress={() => handleTap(emoji)}
            activeOpacity={0.7}
            hitSlop={{ top: 6, bottom: 6, left: 3, right: 3 }}
          >
            <Animated.Text style={[styles.emoji, { transform: [{ scale: scaleAnims[emoji] }] }]}>
              {emoji}
            </Animated.Text>
            {count > 0 && <Text style={[styles.count, isReacted && styles.countOn]}>{count}</Text>}
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { gap: 5, flexWrap: "wrap", marginTop: 2 },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  pillOn: { borderColor: Colors.accent, backgroundColor: Colors.accentDim },
  emoji: { fontSize: 12 },
  count: { ...Typography.caption, fontSize: 10, color: Colors.muted, fontWeight: "700" },
  countOn: { color: Colors.accent },
});
