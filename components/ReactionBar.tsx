// components/ReactionBar.tsx
// Compact emoji reaction bar shown under an answer — Heute (voting +
// results), Party (voting + scoreboard), and Feed cards all render one of
// these per answer. Fixed 5-emoji set, no free text (moderation-safe —
// see supabase/sql/reactions.sql). Guests (no session) can see counts and
// can still tap — toggle_reaction requires auth.uid(), so a guest tap
// opens the sign-up nudge (lib/signupNudge.ts) instead of round-tripping
// to a call that will fail. The pill stays tappable rather than disabled:
// a control that just sits there with no explanation reads as broken.
//
// One reaction per user per answer (not one per emoji) — tapping a
// different emoji than the one you already reacted with SWITCHES it
// (decrements the old emoji's count, increments the new one's), it never
// stacks. Tapping your current emoji again removes it. myReaction tracks
// this as a single "which emoji, if any" value rather than a per-emoji
// boolean map, matching the DB's unique(answer_id, user_id) invariant.
//
// Each tap is optimistic (count/myReaction flip immediately, rolled back
// only if the RPC call actually fails) plus a per-emoji scale-pop —
// native driver only (opacity/transform), same discipline as every other
// animation in this app.
//
// "Lebendige Begleiter" pass: adding a reaction (not removing one) also
// fires that reaction's companion element out of the pill — 🔥 Anka's
// fire, 😂 Dschinn's lightning, 💯 Saqr's ice, 🤝 Layla's butterflies,
// 😈 Fanak's fox-fire —
// with a tiny cameo of the companion it feeds (components/CompanionFX.tsx's
// ReactionBurst). It's mounted only for the ~1 s it plays, so a long feed
// of ReactionBars costs nothing extra at rest.

import React, { useEffect, useRef, useState } from "react";
import { View, Text, TouchableOpacity, Animated, StyleSheet, type LayoutChangeEvent } from "react-native";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import { safeImpact } from "../lib/haptics";
import { playSound } from "../lib/sound";
import { Colors, Spacing, BorderRadius, Typography } from "../constants/design";
import { reactions as reactionsApi, engagement as engagementApi } from "../lib/supabase";
import { flexRow } from "../lib/rtl";
import { useAuthStore, useLangStore } from "../store";
import { translations } from "../lib/i18n";
import { showAlert } from "../lib/alert";
import { ugcErrorMessage } from "../lib/ugcErrors";
import { maybeShowSignupNudge } from "../lib/signupNudge";
import { ReactionBurst } from "./CompanionFX";
import type { CompanionType } from "../lib/companions";

// One per companion style — 😂 funny, 🔥 brave, 💯 honest, 🤝 empathy (see
// STYLE_TO_COMPANION in lib/companions.ts and get_style_counts's emoji
// mapping in reaction_companion_migration.sql). Was a 5-emoji set
// (🥺/👏 had no companion mapping) before that migration.
// 😈 ("fies & frech") is the fifth: the one cheeky/negative-playful option,
// feeding Fanak — supabase/sql/cheeky_reaction.sql must be live before a
// build with it ships, or the server rejects the tap (silent rollback).
export const REACTION_EMOJIS = ["😂", "🔥", "💯", "🤝", "😈"] as const;

// Which companion each reaction feeds — the same mapping as
// CompanionShowcase's STYLE_EMOJI + lib/companions.ts's STYLE_TO_COMPANION.
const REACTION_COMPANION: Record<(typeof REACTION_EMOJIS)[number], CompanionType> = {
  "😂": "dschinn",
  "🔥": "anka",
  "💯": "saqr",
  "🤝": "layla",
  "😈": "fanak",
};

// Side of the burst box centered on the tapped pill.
const BURST_SIZE = 110;
const BURST_MS = 1100;

interface ReactionBarProps {
  answerId: string;
  isRtl: boolean;
  // True when this answer belongs to the current user — reacting to your
  // own answer is blocked server-side too (see supabase/sql/reactions.sql's
  // toggle_reaction), this just skips rendering the bar entirely instead
  // of showing a control that would only ever fail.
  isOwn?: boolean;
}

export function ReactionBar({ answerId, isRtl, isOwn }: ReactionBarProps) {
  const currentUser = useAuthStore((s) => s.user);
  const { lang } = useLangStore();
  const t = translations[lang];
  const router = useRouter();
  const [counts, setCounts] = useState<Record<string, number>>({});
  // The one emoji the current user has reacted with on this answer, or
  // null — never a per-emoji map, since the DB now guarantees at most one
  // reaction row per (answer, user).
  const [myReaction, setMyReaction] = useState<string | null>(null);
  const scaleAnims = useRef<Record<string, Animated.Value>>(
    Object.fromEntries(REACTION_EMOJIS.map((e) => [e, new Animated.Value(1)])) as Record<string, Animated.Value>
  ).current;
  // Pill centers (relative to the row), recorded on layout so the burst
  // can be centered on whichever pill was tapped — RTL row-reverse and
  // wrapping included.
  const pillCenters = useRef<Record<string, { x: number; y: number }>>({});
  const [burst, setBurst] = useState<{ emoji: (typeof REACTION_EMOJIS)[number]; key: number } | null>(null);
  const burstTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (burstTimer.current) clearTimeout(burstTimer.current); }, []);

  const playBurst = (emoji: (typeof REACTION_EMOJIS)[number]) => {
    if (burstTimer.current) clearTimeout(burstTimer.current);
    setBurst({ emoji, key: Date.now() });
    burstTimer.current = setTimeout(() => setBurst(null), BURST_MS);
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const rows = await reactionsApi.getForAnswer(answerId);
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
  }, [answerId]);

  const handleTap = async (emoji: (typeof REACTION_EMOJIS)[number]) => {
    if (!currentUser) {
      maybeShowSignupNudge(t, "react", () => router.push("/(tabs)/profile"));
      return;
    }
    const previous = myReaction;
    const isSame = previous === emoji;

    // Adding/switching is the moment worth celebrating (firmer tap + the
    // companion burst); taking a reaction back stays a light, quiet tap.
    safeImpact(isSame ? Haptics.ImpactFeedbackStyle.Light : Haptics.ImpactFeedbackStyle.Medium);
    playSound("reaction");
    if (!isSame) playBurst(emoji);

    // Optimistic update: same emoji tapped again -> remove it; a
    // different emoji (or none yet) -> switch/add, decrementing whatever
    // the previous emoji's count was and incrementing the new one's —
    // never both counted at once.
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
      const nowReacted = await reactionsApi.toggle(answerId, emoji);
      // Only a genuine first-time add (no reaction before this tap) counts
      // as "adding a reaction" for the push notification — a switch
      // (previous emoji A -> B) also returns true from toggle() but isn't
      // a new engagement worth re-notifying the author about, and would
      // otherwise let rapid emoji-switching spam their push notifications.
      if (nowReacted && !previous) engagementApi.notify(answerId, "reaction");
    } catch (err) {
      // Roll back to exactly the previous state — the server never saw
      // this as applied.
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

  // After all hooks (rules-of-hooks) — hiding the bar for your own answer
  // is purely a render decision, the fetch above is harmless either way.
  if (isOwn) return null;

  const burstCenter = burst ? pillCenters.current[burst.emoji] : undefined;

  return (
    <View style={[styles.row, flexRow(isRtl)]}>
      {REACTION_EMOJIS.map((emoji) => {
        const count = counts[emoji] ?? 0;
        const isReacted = myReaction === emoji;
        return (
          <TouchableOpacity
            key={emoji}
            style={[styles.pill, isReacted && styles.pillOn]}
            onLayout={(e: LayoutChangeEvent) => {
              const { x, y, width, height } = e.nativeEvent.layout;
              pillCenters.current[emoji] = { x: x + width / 2, y: y + height / 2 };
            }}
            onPress={() => handleTap(emoji)}
            activeOpacity={0.7}
            // P1.10 — pills are ~26-28px tall with only a 6px gap between
            // them; a larger hitSlop would make adjacent pills' hit zones
            // overlap, so this only closes the vertical shortfall and adds
            // just enough horizontally that neighboring zones meet without
            // overlapping (gap:6 below, hitSlop 3+3).
            hitSlop={{ top: 6, bottom: 6, left: 3, right: 3 }}
          >
            <Animated.Text style={[styles.emoji, { transform: [{ scale: scaleAnims[emoji] }] }]}>
              {emoji}
            </Animated.Text>
            {count > 0 && <Text style={[styles.count, isReacted && styles.countOn]}>{count}</Text>}
          </TouchableOpacity>
        );
      })}
      {burst && burstCenter && (
        <View
          pointerEvents="none"
          style={[styles.burst, { left: burstCenter.x - BURST_SIZE / 2, top: burstCenter.y - BURST_SIZE / 2 }]}
        >
          <ReactionBurst type={REACTION_COMPANION[burst.emoji]} size={BURST_SIZE} playKey={burst.key} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { gap: 6, flexWrap: "wrap", marginTop: Spacing.xs },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    backgroundColor: Colors.surfaceHigh,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  pillOn: { borderColor: Colors.accent, backgroundColor: Colors.accentDim },
  emoji: { fontSize: 15 },
  count: { ...Typography.caption, color: Colors.muted, fontWeight: "700" },
  countOn: { color: Colors.accent },
  burst: { position: "absolute", width: BURST_SIZE, height: BURST_SIZE, zIndex: 10 },
});
