// app/stage/host.tsx
// Creator-Bühne, host side (in the app, signed-in creator only —
// supabase/sql/creator_stage.sql is_stage_creator). The creator opens a
// round with one question, shares efred.app/stage/<CODE> in their live,
// and moderates: every viewer answer arrives as "Neu" and is only visible
// to viewers after "Zeigen". "Gewinner" pins one answer. "Bühnen-Ansicht"
// is a big, clean screen of the latest shown answer to hold into the
// camera or screen-share. Polls every 3 s while open.
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  View, Text, TextInput, TouchableOpacity, ScrollView, ActivityIndicator, StyleSheet, Share, KeyboardAvoidingView, Platform,
} from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Clipboard from "expo-clipboard";
import { Colors, Spacing, Typography, BorderRadius, TextOnGold } from "../../constants/design";
import { stage as stageApi, type StageEntry, type StageHostView } from "../../lib/supabase";
import { useLangStore } from "../../store";
import { translations } from "../../lib/i18n";
import { stageUrl, displayLink } from "../../lib/links";
import { flexRow } from "../../lib/rtl";

const POLL_MS = 3000;
type Tab = "pending" | "shown" | "hidden";

export default function StageHostScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { lang } = useLangStore();
  const t = translations[lang].stage;
  const isRtl = lang === "AR";
  const rtl = isRtl ? styles.rtl : null;

  const [phase, setPhase] = useState<"loading" | "denied" | "create" | "live">("loading");
  const [question, setQuestion] = useState("");
  const [stageId, setStageId] = useState<string | null>(null);
  const [view, setView] = useState<StageHostView | null>(null);
  const [tab, setTab] = useState<Tab>("pending");
  const [big, setBig] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    (async () => {
      if (!(await stageApi.isCreator())) { setPhase("denied"); return; }
      const open = await stageApi.myOpen();
      if (open) { setStageId(open.id); setPhase("live"); } else setPhase("create");
    })();
  }, []);

  const refresh = useCallback(async () => {
    if (!stageId) return;
    try { setView(await stageApi.host(stageId)); } catch { /* next poll */ }
  }, [stageId]);

  useEffect(() => {
    if (phase !== "live" || !stageId) return;
    void refresh();
    const id = setInterval(() => { void refresh(); }, POLL_MS);
    return () => clearInterval(id);
  }, [phase, stageId, refresh]);

  const create = async () => {
    const q = question.trim();
    if (q.length < 3 || creating) return;
    setCreating(true);
    setNote(null);
    try {
      const s = await stageApi.create(q);
      setStageId(s.id);
      setView(null);
      setTab("pending");
      setBig(false);
      setPhase("live");
    } catch (e: any) {
      setNote(String(e?.reason ?? "").includes("disallowed") ? t.errDisallowed : t.errFailed);
    } finally {
      setCreating(false);
    }
  };

  const act = async (entry: StageEntry, action: "show" | "hide" | "winner") => {
    setBusyId(entry.id);
    try {
      await stageApi.moderate(entry.id, action);
      await refresh();
    } catch {
      setNote(t.errFailed);
    } finally {
      setBusyId(null);
    }
  };

  const closeRound = async () => {
    if (!stageId) return;
    try {
      await stageApi.close(stageId);
      await refresh();
      setNote(t.roundClosed);
    } catch {
      setNote(t.errFailed);
    }
  };

  const newRound = () => {
    setQuestion("");
    setStageId(null);
    setView(null);
    setNote(null);
    setPhase("create");
  };

  const link = view ? stageUrl(view.code) : "";
  const copy = async () => {
    await Clipboard.setStringAsync(link);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };
  const share = () => { void Share.share({ message: t.shareMessage(view?.question ?? "", link) }); };

  const entries = useMemo(() => (view?.entries ?? []).filter((e) => e.status === tab), [view, tab]);
  const latestShown = useMemo(() => {
    if (!view) return null;
    const w = view.entries.find((e) => e.id === view.winner_entry_id);
    return w ?? view.entries.find((e) => e.status === "shown") ?? null;
  }, [view]);

  const back = (
    <TouchableOpacity style={styles.backBtn} onPress={() => router.back()} activeOpacity={0.7}>
      <Text style={styles.backIcon}>{isRtl ? "→" : "←"}</Text>
    </TouchableOpacity>
  );

  if (phase === "loading") {
    return <View style={[styles.root, styles.center]}><ActivityIndicator size="large" color={Colors.accent} /></View>;
  }

  if (phase === "denied") {
    return (
      <View style={[styles.root, { paddingTop: insets.top + Spacing.sm }]}>
        <View style={styles.pad}>{back}</View>
        <View style={styles.center}><Text style={[styles.body, styles.centerTxt]}>{t.notCreator}</Text></View>
      </View>
    );
  }

  if (phase === "create") {
    return (
      <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={[styles.content, { paddingTop: insets.top + Spacing.sm }]} keyboardShouldPersistTaps="handled">
          {back}
          <Text style={[styles.title, rtl]}>🎤 {t.title}</Text>
          <Text style={[styles.body, rtl]}>{t.hostIntro}</Text>
          <TextInput
            value={question}
            onChangeText={(v) => setQuestion(v.slice(0, 200))}
            placeholder={t.questionPlaceholder}
            placeholderTextColor={Colors.muted}
            style={[styles.input, rtl]}
            multiline
            maxLength={200}
          />
          <TouchableOpacity
            style={[styles.primaryBtn, (question.trim().length < 3 || creating) && styles.disabled]}
            onPress={create}
            disabled={question.trim().length < 3 || creating}
            activeOpacity={0.85}
          >
            {creating ? <ActivityIndicator color={TextOnGold} /> : <Text style={styles.primaryBtnTxt}>{t.open}</Text>}
          </TouchableOpacity>
          {!!note && <Text style={[styles.note, rtl]}>{note}</Text>}
        </ScrollView>
      </KeyboardAvoidingView>
    );
  }

  // live
  if (big && view) {
    const isWinner = !!latestShown && latestShown.id === view.winner_entry_id;
    return (
      <TouchableOpacity style={[styles.root, styles.bigRoot]} activeOpacity={1} onPress={() => setBig(false)}>
        <Text style={[styles.bigQuestion, rtl]}>{view.question}</Text>
        {latestShown ? (
          <View style={[styles.bigCard, isWinner && styles.bigCardWinner]}>
            {isWinner && <Text style={styles.bigWinner}>{t.winner}</Text>}
            <Text style={[styles.bigAnswer, rtl]}>{latestShown.text}</Text>
            <Text style={[styles.bigName, rtl]}>— {latestShown.viewer_name}</Text>
          </View>
        ) : (
          <Text style={styles.bigLink}>{displayLink(link)}</Text>
        )}
        <Text style={styles.bigFooter}>{displayLink(link)} · {t.listView} ↩</Text>
      </TouchableOpacity>
    );
  }

  const closed = view?.status === "closed";
  return (
    <View style={styles.root}>
      <ScrollView contentContainerStyle={[styles.content, { paddingTop: insets.top + Spacing.sm, paddingBottom: insets.bottom + 40 }]}>
        <View style={[styles.row, flexRow(isRtl)]}>
          {back}
          {view && !closed && (
            <TouchableOpacity style={styles.chip} onPress={() => setBig(true)} activeOpacity={0.8}>
              <Text style={styles.chipTxt}>📺 {t.bigView}</Text>
            </TouchableOpacity>
          )}
        </View>

        {!view ? (
          <ActivityIndicator color={Colors.accent} style={{ marginTop: Spacing.xl }} />
        ) : (
          <>
            <Text style={[styles.title, rtl]}>{view.question}</Text>
            <Text style={[styles.muted, rtl]}>{t.counts(view.counts.total, view.counts.pending)}</Text>

            {!closed && (
              <View style={styles.linkCard}>
                <Text style={[styles.muted, rtl]}>{t.linkLabel}</Text>
                <Text style={styles.linkTxt} selectable>{displayLink(link)}</Text>
                <View style={[styles.row, flexRow(isRtl)]}>
                  <TouchableOpacity style={styles.smallBtn} onPress={copy} activeOpacity={0.8}>
                    <Text style={styles.smallBtnTxt}>{copied ? t.copied : t.copyLink}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.smallBtn} onPress={share} activeOpacity={0.8}>
                    <Text style={styles.smallBtnTxt}>{t.shareLink}</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            <View style={[styles.row, flexRow(isRtl)]}>
              {(["pending", "shown", "hidden"] as Tab[]).map((k) => (
                <TouchableOpacity key={k} style={[styles.chip, tab === k && styles.chipOn]} onPress={() => setTab(k)} activeOpacity={0.8}>
                  <Text style={[styles.chipTxt, tab === k && styles.chipTxtOn]}>
                    {k === "pending" ? `${t.pending} · ${view.counts.pending}` : k === "shown" ? `${t.shownTab} · ${view.counts.shown}` : t.hiddenTab}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            {entries.length === 0 ? (
              <Text style={[styles.muted, rtl, { marginTop: Spacing.md }]}>{tab === "pending" ? t.empty : "—"}</Text>
            ) : (
              entries.map((e) => {
                const isWinner = e.id === view.winner_entry_id;
                return (
                  <View key={e.id} style={[styles.entry, isWinner && styles.entryWinner]}>
                    {isWinner && <Text style={styles.winnerTag}>{t.winner}</Text>}
                    <Text style={[styles.entryTxt, rtl]}>{e.text}</Text>
                    <Text style={[styles.muted, rtl]}>— {e.viewer_name}{e.has_account ? " ✓" : ""}</Text>
                    <View style={[styles.row, flexRow(isRtl)]}>
                      {busyId === e.id ? <ActivityIndicator color={Colors.accent} /> : (
                        <>
                          {e.status !== "shown" && (
                            <TouchableOpacity style={[styles.smallBtn, styles.showBtn]} onPress={() => act(e, "show")} activeOpacity={0.8}>
                              <Text style={styles.showBtnTxt}>{t.show}</Text>
                            </TouchableOpacity>
                          )}
                          {e.status !== "hidden" && (
                            <TouchableOpacity style={styles.smallBtn} onPress={() => act(e, "hide")} activeOpacity={0.8}>
                              <Text style={styles.smallBtnTxt}>{t.hide}</Text>
                            </TouchableOpacity>
                          )}
                          {!isWinner && (
                            <TouchableOpacity style={styles.smallBtn} onPress={() => act(e, "winner")} activeOpacity={0.8}>
                              <Text style={styles.smallBtnTxt}>🏆 {t.pickWinner}</Text>
                            </TouchableOpacity>
                          )}
                        </>
                      )}
                    </View>
                  </View>
                );
              })
            )}

            {!!note && <Text style={[styles.note, rtl]}>{note}</Text>}

            {closed ? (
              <TouchableOpacity style={[styles.primaryBtn, { marginTop: Spacing.lg }]} onPress={newRound} activeOpacity={0.85}>
                <Text style={styles.primaryBtnTxt}>{t.newRound}</Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity style={[styles.secondaryBtn, { marginTop: Spacing.lg }]} onPress={closeRound} activeOpacity={0.85}>
                <Text style={styles.secondaryBtnTxt}>{t.closeRound}</Text>
              </TouchableOpacity>
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bg },
  center: { flex: 1, justifyContent: "center", alignItems: "center", padding: Spacing.xl },
  centerTxt: { textAlign: "center" },
  pad: { paddingHorizontal: Spacing.md },
  content: { paddingHorizontal: Spacing.md, gap: Spacing.sm, maxWidth: 640, width: "100%", alignSelf: "center" },
  row: { alignItems: "center", gap: Spacing.sm, flexWrap: "wrap" },
  backBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border, justifyContent: "center", alignItems: "center" },
  backIcon: { fontSize: 16, color: Colors.text, fontWeight: "700" },
  title: { ...Typography.h2, color: Colors.text, fontWeight: "900" },
  body: { ...Typography.body, color: Colors.sub },
  muted: { ...Typography.caption, color: Colors.muted },
  note: { ...Typography.caption, color: Colors.gold, fontWeight: "700" },
  input: {
    backgroundColor: Colors.well, borderRadius: BorderRadius.lg, borderWidth: 1, borderColor: Colors.border,
    color: Colors.text, padding: Spacing.md, fontSize: 16, minHeight: 90, textAlignVertical: "top",
  },
  primaryBtn: { backgroundColor: Colors.gold, borderRadius: BorderRadius.full, paddingVertical: 14, alignItems: "center" },
  primaryBtnTxt: { color: TextOnGold, fontWeight: "900", fontSize: 16 },
  secondaryBtn: { borderRadius: BorderRadius.full, borderWidth: 1, borderColor: Colors.borderBright, paddingVertical: 12, alignItems: "center" },
  secondaryBtnTxt: { color: Colors.text, fontWeight: "800" },
  disabled: { opacity: 0.5 },
  linkCard: { backgroundColor: Colors.surface, borderRadius: BorderRadius.xl, padding: Spacing.md, gap: 6, borderWidth: 1, borderColor: Colors.border },
  linkTxt: { color: Colors.text, fontWeight: "800", fontSize: 16 },
  chip: { borderRadius: BorderRadius.full, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface, paddingHorizontal: 12, paddingVertical: 6 },
  chipOn: { backgroundColor: Colors.accent, borderColor: Colors.accent },
  chipTxt: { color: Colors.text, fontWeight: "700", fontSize: 13 },
  chipTxtOn: { color: "#FFFFFF" },
  smallBtn: { borderRadius: BorderRadius.full, borderWidth: 1, borderColor: Colors.border, paddingHorizontal: 12, paddingVertical: 6 },
  smallBtnTxt: { color: Colors.text, fontWeight: "700", fontSize: 13 },
  showBtn: { backgroundColor: Colors.teal, borderColor: Colors.teal },
  showBtnTxt: { color: "#0B3B33", fontWeight: "900", fontSize: 13 },
  entry: { backgroundColor: Colors.surface, borderRadius: BorderRadius.xl, borderWidth: 1, borderColor: Colors.border, padding: Spacing.md, gap: 6 },
  entryWinner: { borderColor: Colors.gold, borderWidth: 2 },
  winnerTag: { color: Colors.gold, fontWeight: "900" },
  entryTxt: { ...Typography.body, color: Colors.text, fontWeight: "700" },
  bigRoot: { justifyContent: "center", padding: Spacing.xl, gap: Spacing.lg },
  bigQuestion: { color: Colors.sub, fontSize: 22, fontWeight: "800", textAlign: "center" },
  bigCard: { backgroundColor: Colors.surface, borderRadius: 28, padding: Spacing.xl, gap: Spacing.sm, borderWidth: 2, borderColor: Colors.borderBright },
  bigCardWinner: { borderColor: Colors.gold, backgroundColor: Colors.goldDim },
  bigWinner: { color: Colors.gold, fontSize: 22, fontWeight: "900", textAlign: "center" },
  bigAnswer: { color: Colors.text, fontSize: 32, fontWeight: "900", textAlign: "center", lineHeight: 40 },
  bigName: { color: Colors.muted, fontSize: 18, fontWeight: "700", textAlign: "center" },
  bigLink: { color: Colors.gold, fontSize: 26, fontWeight: "900", textAlign: "center" },
  bigFooter: { color: Colors.muted, fontSize: 14, textAlign: "center" },
  rtl: { textAlign: "right", writingDirection: "rtl" },
});
