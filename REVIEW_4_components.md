# REVIEW 4 — components/

---

## components/AnswerCard.tsx

```tsx
// components/AnswerCard.tsx

import React, { useRef } from "react";
import { View, Text, TouchableOpacity, Animated, StyleSheet } from "react-native";
import { Colors, Spacing, Typography } from "../constants/design";
import type { Answer } from "../store";

interface Props {
  answer: Answer;
  onVote: () => void;
  hasVoted: boolean;
  isVoted: boolean;
  isWinner?: boolean;
  showBar?: boolean;
  totalVotes?: number;
}

export function AnswerCard({
  answer,
  onVote,
  hasVoted,
  isVoted,
  isWinner = false,
  showBar = false,
  totalVotes = 0,
}: Props) {
  const scaleAnim = useRef(new Animated.Value(1)).current;

  const handlePress = () => {
    if (hasVoted) return;
    Animated.sequence([
      Animated.timing(scaleAnim, { toValue: 0.97, duration: 80, useNativeDriver: true }),
      Animated.timing(scaleAnim, { toValue: 1, duration: 80, useNativeDriver: true }),
    ]).start();
    onVote();
  };

  const percentage = totalVotes > 0
    ? Math.round((answer.vote_count / totalVotes) * 100)
    : 0;

  return (
    <Animated.View style={{ transform: [{ scale: scaleAnim }], marginBottom: Spacing.sm }}>
      <TouchableOpacity
        style={[
          styles.card,
          isWinner && styles.cardWinner,
          isVoted && styles.cardVoted,
        ]}
        onPress={handlePress}
        activeOpacity={hasVoted ? 1 : 0.8}
      >
        {/* User info */}
        <View style={styles.header}>
          <View style={styles.avatarPlaceholder}>
            <Text style={styles.avatarText}>
              {answer.users?.username?.charAt(0).toUpperCase() ?? "?"}
            </Text>
          </View>
          <View style={styles.meta}>
            <Text style={styles.username}>
              {answer.users?.username ?? "Anonym"}
            </Text>
            <Text style={styles.level}>
              Lv. {answer.users?.level ?? 1}
            </Text>
          </View>
          {isWinner && <Text style={styles.winnerBadge}>🏆</Text>}
          {!hasVoted && (
            <View style={styles.voteHint}>
              <Text style={styles.voteHintText}>❤</Text>
            </View>
          )}
          {hasVoted && (
            <Text style={styles.voteCount}>{answer.vote_count}</Text>
          )}
        </View>

        {/* Answer text */}
        <Text style={styles.answerText}>{answer.text}</Text>

        {/* Vote bar (results only) */}
        {showBar && hasVoted && (
          <View style={styles.barContainer}>
            <Animated.View
              style={[
                styles.barFill,
                {
                  width: `${percentage}%`,
                  backgroundColor: isWinner ? Colors.amber : Colors.purpleMid,
                },
              ]}
            />
            <Text style={styles.percentage}>{percentage}%</Text>
          </View>
        )}
      </TouchableOpacity>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.surface,
    borderRadius: 14,
    padding: Spacing.md,
    borderWidth: 0.5,
    borderColor: Colors.border,
  },
  cardWinner: {
    borderColor: Colors.amber,
    backgroundColor: "#FFFBEB",
  },
  cardVoted: {
    borderColor: Colors.purpleMid,
    backgroundColor: Colors.purpleLight,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 8,
  },
  avatarPlaceholder: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: Colors.purpleMid,
    justifyContent: "center",
    alignItems: "center",
  },
  avatarText: {
    ...Typography.caption,
    color: "#fff",
    fontWeight: "700",
  },
  meta: { flex: 1 },
  username: { ...Typography.label, color: Colors.text, fontWeight: "600" },
  level: { ...Typography.caption, color: Colors.muted },
  winnerBadge: { fontSize: 18 },
  voteHint: {
    backgroundColor: Colors.purpleLight,
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  voteHintText: { fontSize: 14, color: Colors.purple },
  voteCount: { ...Typography.h3, color: Colors.purple },
  answerText: { ...Typography.body, color: Colors.text, lineHeight: 20 },
  barContainer: {
    height: 4,
    backgroundColor: Colors.border,
    borderRadius: 2,
    marginTop: 10,
    overflow: "hidden",
    position: "relative",
  },
  barFill: { height: "100%", borderRadius: 2 },
  percentage: {
    ...Typography.caption,
    color: Colors.muted,
    marginTop: 2,
  },
});
```

---

## components/EmotionBar.tsx

```tsx
import { View, Text, StyleSheet } from "react-native";
import { Colors, Spacing, Typography, BorderRadius } from "../constants/design";

interface EmotionStats {
  funny_pct?: number;
  honest_pct?: number;
  brave_pct?: number;
  empathy_pct?: number;
}

interface Props {
  stats?: EmotionStats;
}

const EMOTIONS = [
  { key: "funny_pct",   label: "Witzig",   emoji: "😂", color: Colors.amber },
  { key: "honest_pct",  label: "Ehrlich",  emoji: "💙", color: Colors.teal },
  { key: "brave_pct",   label: "Mutig",    emoji: "🔥", color: Colors.red },
  { key: "empathy_pct", label: "Empathie", emoji: "🤝", color: Colors.purple },
] as const;

export function EmotionBar({ stats }: Props) {
  return (
    <View style={styles.container}>
      <Text style={styles.title}>Weltstimmung heute</Text>
      {EMOTIONS.map(({ key, label, emoji, color }) => {
        const pct = stats?.[key] ?? 0;
        return (
          <View key={key} style={styles.row}>
            <Text style={styles.emoji}>{emoji}</Text>
            <View style={styles.labelWrap}>
              <View style={styles.labelRow}>
                <Text style={styles.label}>{label}</Text>
                <Text style={[styles.pct, { color }]}>{pct}%</Text>
              </View>
              <View style={styles.track}>
                <View style={[styles.fill, { width: `${pct}%`, backgroundColor: color }]} />
              </View>
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    padding: Spacing.md,
    borderWidth: 0.5,
    borderColor: Colors.border,
    marginBottom: Spacing.md,
  },
  title: { ...Typography.label, color: Colors.muted, textTransform: "uppercase", letterSpacing: 1, marginBottom: Spacing.md },
  row: { flexDirection: "row", alignItems: "center", gap: Spacing.sm, marginBottom: Spacing.sm },
  emoji: { fontSize: 18, width: 28 },
  labelWrap: { flex: 1 },
  labelRow: { flexDirection: "row", justifyContent: "space-between", marginBottom: 4 },
  label: { ...Typography.caption, color: Colors.text },
  pct: { ...Typography.caption, fontWeight: "600" },
  track: { height: 6, backgroundColor: Colors.border, borderRadius: BorderRadius.full, overflow: "hidden" },
  fill: { height: "100%", borderRadius: BorderRadius.full },
});
```

---

## components/PlayerAvatar.tsx

```tsx
import { View, Text, StyleSheet } from "react-native";
import { Colors, Typography, BorderRadius } from "../constants/design";
import type { Participant } from "../store";

interface Props {
  participant: Participant;
  isHost?: boolean;
}

export function PlayerAvatar({ participant, isHost = false }: Props) {
  const name = participant.guest_name ?? "?";
  const initial = name.charAt(0).toUpperCase();

  return (
    <View style={styles.wrapper}>
      <View style={[styles.avatar, isHost && styles.avatarHost]}>
        <Text style={styles.initial}>{initial}</Text>
      </View>
      {isHost && <Text style={styles.hostBadge}>👑</Text>}
      <Text style={styles.name} numberOfLines={1}>{name}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { alignItems: "center", marginRight: 12, width: 52 },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.purpleMid,
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 2,
    borderColor: Colors.border,
  },
  avatarHost: { borderColor: Colors.amber },
  initial: { ...Typography.h3, color: "#fff" },
  hostBadge: { position: "absolute", top: -4, right: 0, fontSize: 12 },
  name: { ...Typography.caption, color: Colors.muted, marginTop: 2, maxWidth: 52 },
});
```

---

## components/RoundProgress.tsx

```tsx
import { View, Text, StyleSheet } from "react-native";
import { Colors, Typography, BorderRadius } from "../constants/design";

interface Props {
  current: number;
  total: number;
}

export function RoundProgress({ current, total }: Props) {
  return (
    <View style={styles.container}>
      {Array.from({ length: total }, (_, i) => (
        <View
          key={i}
          style={[styles.dot, i < current && styles.dotActive]}
        />
      ))}
      <Text style={styles.label}>{current}/{total}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flexDirection: "row", alignItems: "center", gap: 4 },
  dot: {
    width: 8,
    height: 8,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.border,
  },
  dotActive: { backgroundColor: Colors.purple },
  label: { ...Typography.caption, color: Colors.muted, marginLeft: 4 },
});
```

---

## components/ShareCard.tsx

```tsx
import { View, Text, TouchableOpacity, StyleSheet, Share } from "react-native";
import { Colors, Spacing, Typography, BorderRadius, Shadow } from "../constants/design";
import type { Answer } from "../store";

interface Props {
  answer: Answer;
  onClose: () => void;
}

export function ShareCard({ answer, onClose }: Props) {
  const handleShare = async () => {
    try {
      await Share.share({ message: `"${answer.text}" — efred.app` });
    } catch {
      // no-op
    }
  };

  return (
    <View style={styles.overlay}>
      <View style={styles.card}>
        <Text style={styles.title}>Du hast gewonnen! 🏆</Text>
        <View style={styles.answerBox}>
          <Text style={styles.answerText}>{answer.text}</Text>
        </View>
        <TouchableOpacity style={styles.shareBtn} onPress={handleShare}>
          <Text style={styles.shareBtnText}>Teilen</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.closeBtn} onPress={onClose}>
          <Text style={styles.closeBtnText}>Schließen</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "center",
    alignItems: "center",
    padding: Spacing.lg,
  },
  card: {
    backgroundColor: Colors.bg,
    borderRadius: BorderRadius.xl,
    padding: Spacing.xl,
    width: "100%",
    ...Shadow.md,
  },
  title: { ...Typography.h2, color: Colors.text, textAlign: "center", marginBottom: Spacing.md },
  answerBox: {
    backgroundColor: Colors.purpleLight,
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    borderWidth: 0.5,
    borderColor: Colors.purple,
    marginBottom: Spacing.lg,
  },
  answerText: { ...Typography.body, color: Colors.text, textAlign: "center" },
  shareBtn: {
    backgroundColor: Colors.purple,
    borderRadius: BorderRadius.lg,
    padding: Spacing.md,
    alignItems: "center",
    marginBottom: Spacing.sm,
  },
  shareBtnText: { ...Typography.button, color: "#fff" },
  closeBtn: { padding: Spacing.sm, alignItems: "center" },
  closeBtnText: { ...Typography.body, color: Colors.muted },
});
```

---

## components/XPToast.tsx

```tsx
import { useEffect, useRef } from "react";
import { Animated, Text, StyleSheet } from "react-native";
import { Colors, Typography, BorderRadius, Spacing } from "../constants/design";

interface Props {
  xp: number;
}

export function XPToast({ xp }: Props) {
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const slideAnim = useRef(new Animated.Value(20)).current;

  useEffect(() => {
    Animated.sequence([
      Animated.parallel([
        Animated.timing(fadeAnim, { toValue: 1, duration: 300, useNativeDriver: true }),
        Animated.timing(slideAnim, { toValue: 0, duration: 300, useNativeDriver: true }),
      ]),
      Animated.delay(2000),
      Animated.timing(fadeAnim, { toValue: 0, duration: 300, useNativeDriver: true }),
    ]).start();
  }, []);

  return (
    <Animated.View
      style={[styles.toast, { opacity: fadeAnim, transform: [{ translateY: slideAnim }] }]}
    >
      <Text style={styles.text}>+{xp} XP</Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  toast: {
    position: "absolute",
    bottom: 100,
    alignSelf: "center",
    backgroundColor: Colors.purple,
    borderRadius: BorderRadius.full,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
  },
  text: { ...Typography.button, color: "#fff" },
});
```
