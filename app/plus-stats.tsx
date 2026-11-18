// app/plus-stats.tsx
// Plus statistics (get_plus_stats in supabase/sql/efred_plus.sql): numbers
// about the player's own answers only. Non-members see what's inside and
// a button to the paywall; the server refuses the data without Plus.
import React, { useEffect, useState } from "react";
import { View, Text, TouchableOpacity, ScrollView, ActivityIndicator, StyleSheet } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Colors, Spacing, Typography, BorderRadius, TextOnGold } from "../constants/design";
import { translations } from "../lib/i18n";
import { useLangStore } from "../store";
import { PLUS_ENABLED } from "../lib/plus";
import { plus as plusApi } from "../lib/supabase";
import { usePlus } from "../lib/usePlus";
import { ALL_ARENAS } from "../lib/regionalArenas";
import { trackEvent } from "../lib/analytics";
import { flexRow } from "../lib/rtl";

interface Stats {
  answers: number; active_days: number; longest_streak: number; votes_received: number; wins: number;
  reactions_received: number; best_hour: number | null; xp_percentile: number | null;
  reactions: { emoji: string; n: number }[];
  weekdays: { dow: number; n: number }[];
  weeks: { start: string; n: number }[];
  categories: { category: string; n: number }[];
  languages: { language: string; n: number }[];
  top_answer: { text: string; votes: number; reactions: number } | null;
}

function Bars({ values, labels, height = 64 }: { values: number[]; labels?: string[]; height?: number }) {
  const max = Math.max(1, ...values);
  return (
    <View style={styles.bars}>
      {values.map((v, i) => (
        <View key={i} style={styles.barCol}>
          <View style={[styles.barTrack, { height }]}>
            <View style={[styles.bar, { height: Math.max(v > 0 ? 3 : 0, Math.round((v / max) * height)) }]} />
          </View>
          {!!labels && <Text style={styles.barLabel}>{labels[i]}</Text>}
        </View>
      ))}
    </View>
  );
}

export default function PlusStatsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { lang } = useLangStore();
  const langKey = lang === "AR" ? "ar" : lang === "EN" ? "en" : "de";
  const t = translations[lang].plus;
  const tw = translations[lang].worldAnswers;
  const isRtl = lang === "AR";
  const rtl = isRtl ? styles.rtl : null;
  const { plus, loaded } = usePlus();
  const [stats, setStats] = useState<Stats | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "locked" | "error">("loading");

  useEffect(() => {
    if (!loaded) return;
    if (!plus) { setState("locked"); return; }
    let cancelled = false;
    void trackEvent("plus_stats_opened", {});
    plusApi.stats(-new Date().getTimezoneOffset())
      .then((s) => { if (!cancelled) { setStats(s as Stats); setState("ready"); } })
      .catch((e: any) => { if (!cancelled) setState(e?.reason === "plus_required" ? "locked" : "error"); });
    return () => { cancelled = true; };
  }, [plus, loaded]);

  const tile = (label: string, value: string | number) => (
    <View style={styles.tile} key={label}>
      <Text style={styles.tileValue}>{value}</Text>
      <Text style={styles.tileLabel}>{label}</Text>
    </View>
  );
  const categoryName = (id: string) => {
    const a = ALL_ARENAS.find((x) => x.id === id);
    return a ? `${a.icon} ${a.names[langKey]}` : id;
  };

  return (
    <ScrollView style={styles.root} contentContainerStyle={[styles.content, { paddingTop: insets.top + Spacing.sm, paddingBottom: insets.bottom + 40 }]}>
      <View style={[styles.headerRow, flexRow(isRtl)]}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()} activeOpacity={0.7}>
          <Text style={styles.backIcon}>{isRtl ? "→" : "←"}</Text>
        </TouchableOpacity>
        <Text style={styles.title}>📊 {t.statsTitle}</Text>
      </View>

      {state === "loading" && <ActivityIndicator color={Colors.gold} style={{ marginTop: Spacing.xl }} />}

      {state === "locked" && (
        <View style={styles.card}>
          <Text style={[styles.body, styles.centerTxt]}>🔒 {t.statsLocked}</Text>
          <Text style={[styles.muted, styles.centerTxt]}>{t.benefitBody.stats}</Text>
          {PLUS_ENABLED && (
            <TouchableOpacity style={styles.primary} onPress={() => router.push({ pathname: "/plus", params: { source: "stats" } })} activeOpacity={0.85}>
              <Text style={styles.primaryTxt}>👑 {t.cta}</Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {state === "error" && <Text style={[styles.muted, styles.centerTxt]}>{t.saveFailed}</Text>}

      {state === "ready" && stats && (stats.answers === 0 ? (
        <Text style={[styles.muted, styles.centerTxt, { marginTop: Spacing.xl }]}>{t.statsEmpty}</Text>
      ) : (
        <>
          <View style={styles.tiles}>
            {tile(t.statAnswers, stats.answers)}
            {tile(t.statActiveDays, stats.active_days)}
            {tile(t.statLongestStreak, stats.longest_streak)}
            {tile(t.statWins, stats.wins)}
            {tile(t.statVotes, stats.votes_received)}
            {tile(t.statReactions, stats.reactions_received)}
          </View>

          {stats.xp_percentile !== null && (
            <View style={[styles.card, styles.goldCard]}>
              <Text style={[styles.goldTxt, styles.centerTxt]}>🏆 {t.statPercentile(stats.xp_percentile)}</Text>
            </View>
          )}

          {stats.best_hour !== null && (
            <View style={styles.card}>
              <Text style={[styles.cardTitle, rtl]}>{t.statBestHour}</Text>
              <Text style={[styles.big, rtl]}>🕒 {t.hourLabel(stats.best_hour)}</Text>
            </View>
          )}

          <View style={styles.card}>
            <Text style={[styles.cardTitle, rtl]}>{t.statWeeks}</Text>
            <Bars values={stats.weeks.map((w) => w.n)} />
          </View>

          <View style={styles.card}>
            <Text style={[styles.cardTitle, rtl]}>{t.statWeekdays}</Text>
            <Bars
              values={[1, 2, 3, 4, 5, 6, 7].map((d) => stats.weekdays.find((w) => w.dow === d)?.n ?? 0)}
              labels={[...t.weekdayShort]}
            />
          </View>

          {!!stats.top_answer && (
            <View style={styles.card}>
              <Text style={[styles.cardTitle, rtl]}>{t.statTopAnswer}</Text>
              <Text style={[styles.quote, rtl]}>“{stats.top_answer.text}”</Text>
              <Text style={[styles.muted, rtl]}>
                {stats.top_answer.votes} {t.statVotes} · {stats.top_answer.reactions} {t.statReactions}
              </Text>
            </View>
          )}

          {stats.reactions.length > 0 && (
            <View style={styles.card}>
              <Text style={[styles.cardTitle, rtl]}>{t.statTopReactions}</Text>
              <View style={[styles.pills, flexRow(isRtl)]}>
                {stats.reactions.map((r) => (
                  <View key={r.emoji} style={styles.pill}><Text style={styles.pillTxt}>{r.emoji} {r.n}</Text></View>
                ))}
              </View>
            </View>
          )}

          {stats.categories.length > 0 && (
            <View style={styles.card}>
              <Text style={[styles.cardTitle, rtl]}>{t.statCategories}</Text>
              {stats.categories.map((c) => (
                <View key={c.category} style={[styles.line, flexRow(isRtl)]}>
                  <Text style={styles.body}>{categoryName(c.category)}</Text>
                  <Text style={styles.muted}>{c.n}</Text>
                </View>
              ))}
            </View>
          )}

          {stats.languages.length > 1 && (
            <View style={styles.card}>
              <Text style={[styles.cardTitle, rtl]}>{t.statLanguages}</Text>
              <View style={[styles.pills, flexRow(isRtl)]}>
                {stats.languages.map((l) => (
                  <View key={l.language} style={styles.pill}>
                    <Text style={styles.pillTxt}>{tw.langName[l.language as "de" | "ar" | "en"] ?? l.language} · {l.n}</Text>
                  </View>
                ))}
              </View>
            </View>
          )}
        </>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bg },
  content: { paddingHorizontal: Spacing.md, gap: Spacing.sm, maxWidth: 560, width: "100%", alignSelf: "center" },
  headerRow: { alignItems: "center", gap: Spacing.sm },
  backBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border, justifyContent: "center", alignItems: "center" },
  backIcon: { fontSize: 16, color: Colors.text, fontWeight: "700" },
  title: { ...Typography.h2, color: Colors.text, fontWeight: "900" },
  centerTxt: { textAlign: "center" },
  body: { ...Typography.body, color: Colors.text, fontWeight: "700" },
  muted: { ...Typography.caption, color: Colors.muted },
  tiles: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  tile: { flexGrow: 1, flexBasis: "30%", backgroundColor: Colors.surface, borderRadius: BorderRadius.xl, borderWidth: 1, borderColor: Colors.border, paddingVertical: Spacing.md, alignItems: "center", gap: 2 },
  tileValue: { fontSize: 24, fontWeight: "900", color: Colors.text },
  tileLabel: { ...Typography.caption, color: Colors.muted },
  card: { backgroundColor: Colors.surface, borderRadius: BorderRadius.xl, borderWidth: 1, borderColor: Colors.border, padding: Spacing.md, gap: 8 },
  goldCard: { backgroundColor: Colors.goldDim, borderColor: Colors.gold },
  goldTxt: { ...Typography.body, color: Colors.gold, fontWeight: "900" },
  cardTitle: { ...Typography.caption, color: Colors.sub, fontWeight: "800" },
  big: { fontSize: 26, fontWeight: "900", color: Colors.text },
  quote: { ...Typography.body, color: Colors.text, fontWeight: "700", fontStyle: "italic" },
  bars: { flexDirection: "row", alignItems: "flex-end", gap: 4 },
  barCol: { flex: 1, alignItems: "center", gap: 4 },
  barTrack: { width: "100%", justifyContent: "flex-end", backgroundColor: Colors.well, borderRadius: 6, overflow: "hidden" },
  bar: { width: "100%", backgroundColor: Colors.gold, borderRadius: 6 },
  barLabel: { fontSize: 10, color: Colors.muted, fontWeight: "700" },
  pills: { flexWrap: "wrap", gap: 8 },
  pill: { borderRadius: 999, backgroundColor: Colors.well, paddingHorizontal: 12, paddingVertical: 6 },
  pillTxt: { color: Colors.text, fontWeight: "800", fontSize: 14 },
  line: { justifyContent: "space-between", alignItems: "center" },
  primary: { backgroundColor: Colors.gold, borderRadius: BorderRadius.full, paddingVertical: 14, alignItems: "center", marginTop: 4 },
  primaryTxt: { color: TextOnGold, fontWeight: "900", fontSize: 16 },
  rtl: { textAlign: "right", writingDirection: "rtl" },
});
