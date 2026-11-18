// app/stage/[code].tsx
// Creator-Bühne, viewer side: https://efred.app/stage/<CODE> (lib/links.ts
// stageUrl). Opened from a TikTok/Instagram live in the browser — no app
// and no account needed (also works in the app via universal links).
// Shows the creator's question, a name + answer form, and the answers the
// creator has put on stage (only those: everything starts hidden until
// the creator shows it — supabase/sql/creator_stage.sql). Polls every 5 s.
// Exempt from the onboarding redirect (lib/links.ts isDeepLinkedPath).
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  View, Text, TextInput, TouchableOpacity, ScrollView, ActivityIndicator, StyleSheet, KeyboardAvoidingView, Platform,
} from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Colors, Spacing, Typography, BorderRadius, TextOnGold } from "../../constants/design";
import { stage as stageApi, type StagePublicView } from "../../lib/supabase";
import { useAuthStore, useLangStore } from "../../store";
import { translations } from "../../lib/i18n";
import { getDeviceKey } from "../../lib/deviceKey";
import { trackEvent } from "../../lib/analytics";

const POLL_MS = 5000;
const NAME_KEY = "efred.stageName.v1";

export default function StageViewerScreen() {
  const { code: rawCode } = useLocalSearchParams<{ code?: string }>();
  const code = typeof rawCode === "string" ? rawCode.trim().toUpperCase().slice(0, 6) : "";
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { lang } = useLangStore();
  const t = translations[lang].stage;
  const isRtl = lang === "AR";
  const username = useAuthStore((s) => s.user?.username ?? null);

  const [view, setView] = useState<StagePublicView | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "not_found">("loading");
  const [name, setName] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const trackedRef = useRef(false);

  useEffect(() => {
    (async () => {
      try {
        const saved = await AsyncStorage.getItem(NAME_KEY);
        if (saved) { setName(saved); return; }
      } catch { /* no saved name */ }
      if (username) setName(username.slice(0, 24));
    })();
  }, [username]);

  const load = useCallback(async () => {
    if (code.length !== 6) { setState("not_found"); return; }
    try {
      const v = await stageApi.getPublic(code);
      if (!v) { setState("not_found"); return; }
      setView(v);
      setState("ready");
      if (!trackedRef.current) {
        trackedRef.current = true;
        void trackEvent("stage_link_opened", { status: v.status, platform: Platform.OS });
      }
    } catch {
      // keep what we have; the next poll tries again
      setState((s) => (s === "loading" ? "not_found" : s));
    }
  }, [code]);

  useEffect(() => {
    void load();
    const id = setInterval(() => { void load(); }, POLL_MS);
    return () => clearInterval(id);
  }, [load]);

  const send = async () => {
    const n = name.trim();
    const a = text.trim();
    if (!n || !a || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      await stageApi.submit(code, n, a, await getDeviceKey());
      try { await AsyncStorage.setItem(NAME_KEY, n); } catch { /* ok */ }
      setText("");
      setMessage({ kind: "ok", text: t.sent(view?.host_username ?? "EFRED") });
      void trackEvent("stage_answer_sent", { ok: true, platform: Platform.OS });
    } catch (e: any) {
      const r = e?.reason as string | undefined;
      const msg = r === "rate_limited" ? t.errRateLimited
        : r === "disallowed" ? t.errDisallowed
        : r === "full" ? t.errFull
        : r === "duplicate" ? t.errDuplicate
        : r === "closed" ? t.closed
        : r === "not_found" ? t.notFound
        : t.errFailed;
      setMessage({ kind: "err", text: msg });
      if (r === "closed") void load();
      void trackEvent("stage_answer_sent", { ok: false, reason: r ?? "failed", platform: Platform.OS });
    } finally {
      setBusy(false);
    }
  };

  if (state === "loading") {
    return (
      <View style={[styles.root, styles.center]}>
        <ActivityIndicator size="large" color={Colors.accent} />
        <Text style={styles.muted}>{t.loading}</Text>
      </View>
    );
  }

  if (state === "not_found" || !view) {
    return (
      <View style={[styles.root, styles.center, { paddingTop: insets.top }]}>
        <Text style={[styles.body, styles.centerTxt]}>{t.notFound}</Text>
        <TouchableOpacity style={styles.secondaryBtn} onPress={() => router.replace("/")} activeOpacity={0.8}>
          <Text style={styles.secondaryBtnTxt}>{translations[lang].webLinks.goHome}</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const open = view.status === "open";
  const rtl = isRtl ? styles.rtl : null;

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + Spacing.md, paddingBottom: insets.bottom + 120 }]}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={[styles.kicker, rtl]}>
          🎤 {view.host_username ? t.liveWith(view.host_username) : t.title}
        </Text>
        <Text style={[styles.question, rtl]}>{view.question}</Text>
        <Text style={[styles.muted, rtl]}>{t.answersCount(view.answer_count)}</Text>

        {open ? (
          <View style={styles.form}>
            <TextInput
              value={name}
              onChangeText={(v) => setName(v.slice(0, 24))}
              placeholder={t.namePlaceholder}
              placeholderTextColor={Colors.muted}
              style={[styles.input, rtl]}
              maxLength={24}
              autoCapitalize="words"
              autoCorrect={false}
            />
            <TextInput
              value={text}
              onChangeText={(v) => setText(v.slice(0, 200))}
              placeholder={t.answerPlaceholder}
              placeholderTextColor={Colors.muted}
              style={[styles.input, styles.inputMulti, rtl]}
              maxLength={200}
              multiline
            />
            <TouchableOpacity
              style={[styles.primaryBtn, (!name.trim() || !text.trim() || busy) && styles.btnDisabled]}
              onPress={send}
              disabled={!name.trim() || !text.trim() || busy}
              activeOpacity={0.85}
            >
              {busy ? <ActivityIndicator color={TextOnGold} /> : <Text style={styles.primaryBtnTxt}>{t.send}</Text>}
            </TouchableOpacity>
            {!!message && (
              <Text style={[message.kind === "ok" ? styles.okTxt : styles.errTxt, rtl]}>{message.text}</Text>
            )}
          </View>
        ) : (
          <View style={styles.closedCard}>
            <Text style={[styles.body, styles.centerTxt]}>{t.closed}</Text>
          </View>
        )}

        {!!view.winner && (
          <View style={styles.winnerCard}>
            <Text style={styles.winnerLabel}>{t.winner}</Text>
            <Text style={[styles.winnerTxt, rtl]}>{view.winner.text}</Text>
            <Text style={[styles.entryName, rtl]}>— {view.winner.viewer_name}</Text>
          </View>
        )}

        <Text style={[styles.sectionTitle, rtl]}>{t.shownTitle}</Text>
        {view.shown.length === 0 ? (
          <Text style={[styles.muted, rtl]}>{t.noneShown}</Text>
        ) : (
          view.shown.map((e) => (
            <View key={e.id} style={styles.entryCard}>
              <Text style={[styles.entryTxt, rtl]}>{e.text}</Text>
              <Text style={[styles.entryName, rtl]}>— {e.viewer_name}</Text>
            </View>
          ))
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bg },
  center: { justifyContent: "center", alignItems: "center", gap: Spacing.md, padding: Spacing.xl },
  centerTxt: { textAlign: "center" },
  content: { paddingHorizontal: Spacing.lg, gap: Spacing.sm, maxWidth: 560, width: "100%", alignSelf: "center" },
  kicker: { ...Typography.caption, color: Colors.gold, fontWeight: "800" },
  question: { ...Typography.h2, color: Colors.text, fontWeight: "900" },
  body: { ...Typography.body, color: Colors.text },
  muted: { ...Typography.caption, color: Colors.muted },
  form: { gap: Spacing.sm, marginTop: Spacing.sm },
  input: {
    backgroundColor: Colors.well, borderRadius: BorderRadius.lg, borderWidth: 1, borderColor: Colors.border,
    color: Colors.text, paddingHorizontal: Spacing.md, paddingVertical: 12, fontSize: 16,
  },
  inputMulti: { minHeight: 90, textAlignVertical: "top" },
  primaryBtn: { backgroundColor: Colors.gold, borderRadius: BorderRadius.full, paddingVertical: 14, alignItems: "center" },
  primaryBtnTxt: { color: TextOnGold, fontWeight: "900", fontSize: 16 },
  btnDisabled: { opacity: 0.5 },
  secondaryBtn: { borderRadius: BorderRadius.full, borderWidth: 1, borderColor: Colors.borderBright, paddingVertical: 10, paddingHorizontal: Spacing.lg },
  secondaryBtnTxt: { color: Colors.text, fontWeight: "700" },
  okTxt: { ...Typography.caption, color: Colors.teal, fontWeight: "700" },
  errTxt: { ...Typography.caption, color: Colors.red, fontWeight: "700" },
  closedCard: { backgroundColor: Colors.surface, borderRadius: BorderRadius.xl, padding: Spacing.lg, marginTop: Spacing.sm },
  winnerCard: {
    backgroundColor: Colors.goldDim, borderColor: Colors.gold, borderWidth: 2, borderRadius: BorderRadius.xl,
    padding: Spacing.md, gap: 4, marginTop: Spacing.md,
  },
  winnerLabel: { color: Colors.gold, fontWeight: "900" },
  winnerTxt: { ...Typography.body, color: Colors.text, fontWeight: "800", fontSize: 18 },
  sectionTitle: { ...Typography.body, color: Colors.sub, fontWeight: "800", marginTop: Spacing.lg },
  entryCard: { backgroundColor: Colors.surface, borderRadius: BorderRadius.xl, borderWidth: 1, borderColor: Colors.border, padding: Spacing.md, gap: 4 },
  entryTxt: { ...Typography.body, color: Colors.text, fontWeight: "700" },
  entryName: { ...Typography.caption, color: Colors.muted },
  rtl: { textAlign: "right", writingDirection: "rtl" },
});
