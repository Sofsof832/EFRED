// components/CharacterCard.tsx
// Ich tab: the door to "Dein Charakter" (app/character.tsx) — a few of the
// player's own numbers (get_my_character_stats, supabase/sql/
// ai_character.sql) and, once there is one, the first line of the twin's
// portrait. Only ever about the signed-in player. Renders nothing while
// the database doesn't have ai_character.sql yet.
import React, { useEffect, useState } from "react";
import { View, Text, TouchableOpacity, ActivityIndicator, StyleSheet } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { Colors, Spacing, Typography, BorderRadius } from "../constants/design";
import { twin, type CharacterStats } from "../lib/supabase";
import { useTwinStatus } from "../lib/useTwinStatus";
import { majorityShare, portraitText, twinStage } from "../lib/twin";
import { flexRow } from "../lib/rtl";
import type { Lang, Translations } from "../lib/i18n";

const ACCENT = "#C4B5FD";

export function CharacterCard({ t, lang, isRtl, refreshKey }: {
  t: Translations;
  lang: Lang;
  isRtl: boolean;
  refreshKey: number;
}) {
  const router = useRouter();
  const status = useTwinStatus();
  const stage = twinStage(status);
  // undefined = loading, null = not available (no SQL yet / offline)
  const [stats, setStats] = useState<CharacterStats | null | undefined>(undefined);
  const [teaser, setTeaser] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    twin.stats().then((s) => { if (alive) setStats(s); }).catch(() => { if (alive) setStats(null); });
    return () => { alive = false; };
  }, [refreshKey]);

  const builtAt = status?.persona?.built_at ?? null;
  useEffect(() => {
    let alive = true;
    if (!builtAt) { setTeaser(null); return; }
    twin.persona().then((p) => {
      if (!alive || !p) return;
      const summary = portraitText(p.portrait, lang).summary;
      // First sentence only — the rest is on the character page.
      const end = /[.!?\u061F](\s|$)/.exec(summary);
      setTeaser(end ? summary.slice(0, end.index + 1) : summary);
    }).catch(() => {});
    return () => { alive = false; };
  }, [builtAt, lang, refreshKey]);

  if (stats === null) return null;
  const c = t.character;
  const share = majorityShare(stats ?? null);
  const pills: { value: string; label: string }[] = stats
    ? [
        { value: String(stats.answers), label: c.statAnswers },
        share !== null ? { value: `${share}%`, label: c.majorityTitle } : { value: String(stats.days), label: c.statDays },
        { value: String(stats.stories), label: c.statStories },
      ]
    : [];
  const twinBadge = stage === "active" ? t.twin.cardTwinOn : stage === "intro" ? t.twin.cardTwinNew : null;

  return (
    <TouchableOpacity
      style={styles.card}
      onPress={() => router.push("/character")}
      activeOpacity={0.88}
      accessibilityRole="button"
      accessibilityLabel={`${c.title}. ${teaser ?? c.cardTeaser}`}
    >
      <LinearGradient
        colors={["rgba(196,181,253,0.20)", "rgba(74,40,120,0)"]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFillObject}
      />
      <View style={[styles.headRow, flexRow(isRtl)]}>
        <Text style={[styles.kicker, isRtl && styles.rtl]}>🧬 {c.title}</Text>
        <Text style={styles.chevron}>{isRtl ? "‹" : "›"}</Text>
      </View>
      <Text style={[styles.teaser, isRtl && styles.rtl]} numberOfLines={3}>
        {teaser ? `“${teaser}”` : c.cardTeaser}
      </Text>
      {stats === undefined ? (
        <ActivityIndicator size="small" color={ACCENT} style={{ alignSelf: "flex-start" }} />
      ) : (
        <View style={[styles.pillRow, flexRow(isRtl)]}>
          {pills.map((p) => (
            <View key={p.label} style={styles.pill}>
              <Text style={styles.pillValue}>{p.value}</Text>
              <Text style={styles.pillLabel} numberOfLines={1}>{p.label}</Text>
            </View>
          ))}
        </View>
      )}
      {!!twinBadge && (
        <View style={[styles.badge, isRtl && { alignSelf: "flex-end" }]}>
          <Text style={styles.badgeTxt}>{twinBadge}</Text>
        </View>
      )}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    marginTop: Spacing.lg, padding: Spacing.md, gap: Spacing.sm, overflow: "hidden",
    borderRadius: BorderRadius.lg, backgroundColor: Colors.surface, borderWidth: 1, borderColor: "rgba(196,181,253,0.45)",
  },
  headRow: { alignItems: "center", justifyContent: "space-between" },
  kicker: { ...Typography.label, color: ACCENT, fontWeight: "900", letterSpacing: 1.2, textTransform: "uppercase" },
  chevron: { color: ACCENT, fontSize: 20, fontWeight: "700" },
  teaser: { fontSize: 16, lineHeight: 22, fontWeight: "800", color: Colors.text },
  pillRow: { gap: Spacing.sm },
  pill: {
    flex: 1, paddingVertical: 8, paddingHorizontal: 8, alignItems: "center",
    borderRadius: BorderRadius.md, backgroundColor: Colors.well, borderWidth: 1, borderColor: Colors.border,
  },
  pillValue: { fontSize: 18, fontWeight: "900", color: Colors.text },
  pillLabel: { ...Typography.label, color: Colors.muted, fontWeight: "700" },
  badge: {
    alignSelf: "flex-start", paddingHorizontal: 10, paddingVertical: 3, borderRadius: BorderRadius.full,
    backgroundColor: Colors.tealDim, borderWidth: 1, borderColor: Colors.teal,
  },
  badgeTxt: { ...Typography.caption, color: Colors.teal, fontWeight: "800" },
  rtl: { textAlign: "right", writingDirection: "rtl" },
});
