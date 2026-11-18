// app/plus-look.tsx
// Wardrobe for the companion look (lib/plus.ts AURAS / EMBLEMS / FRAMES).
// Everyone can open it and preview; saving needs Plus or the 24 h pass a
// non-member can earn once a day with a rewarded video (only offered
// while ads are on). The server checks the right again
// (set_companion_look in supabase/sql/efred_plus.sql).
import React, { useEffect, useState } from "react";
import { View, Text, TouchableOpacity, ScrollView, ActivityIndicator, StyleSheet } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Colors, Spacing, Typography, BorderRadius, TextOnGold } from "../constants/design";
import { translations } from "../lib/i18n";
import { useAuthStore, useLangStore } from "../store";
import { AURAS, EMBLEMS, FRAMES, SKINS, PLUS_ENABLED, frameById, type CompanionLook } from "../lib/plus";
import { plus as plusApi } from "../lib/supabase";
import { refreshPlus, usePlus, usePlusStore } from "../lib/usePlus";
import { useOwnCompanion } from "../lib/useOwnCompanion";
import { Companion, CompanionEgg } from "../components/Companion";
import { CompanionLookView } from "../components/CompanionLookView";
import { rewardedAvailable, showRewarded } from "../lib/ads";
import { trackEvent } from "../lib/analytics";
import { flexRow } from "../lib/rtl";

export default function PlusLookScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { lang } = useLangStore();
  const langKey = lang === "AR" ? "ar" : lang === "EN" ? "en" : "de";
  const t = translations[lang].plus;
  const isRtl = lang === "AR";
  const rtl = isRtl ? styles.rtl : null;
  const user = useAuthStore((s) => s.user);
  const { plus, looksUnlocked, look: saved, status } = usePlus();
  const { companion, companionStage } = useOwnCompanion();

  const [draft, setDraft] = useState<CompanionLook>(saved);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => { setDraft(saved); }, [saved]);

  const dirty = draft.skin !== saved.skin || draft.aura !== saved.aura || draft.emblem !== saved.emblem || draft.frame !== saved.frame;
  const frame = frameById(draft.frame);
  const trialHours = status.lookTrialUntil ? Math.max(1, Math.ceil((Date.parse(status.lookTrialUntil) - Date.now()) / 3600000)) : 0;

  const save = async () => {
    if (busy || !dirty) return;
    setBusy(true);
    setNote(null);
    try {
      await plusApi.setLook(draft);
      usePlusStore.getState().set({ look: draft });
      setNote(t.saved);
      void trackEvent("plus_look_saved", { skin: draft.skin, aura: draft.aura, emblem: draft.emblem, frame: draft.frame, trial: !plus });
    } catch (e: any) {
      setNote(e?.reason === "plus_required" ? t.lockedHint : t.saveFailed);
    } finally {
      setBusy(false);
    }
  };

  const tryFree = async () => {
    if (busy) return;
    setBusy(true);
    setNote(null);
    const result = await showRewarded();
    void trackEvent("ad_rewarded_result", { result, reward: "look_trial" });
    if (result === "earned") {
      try {
        await plusApi.claimLookTrial();
        await refreshPlus(user?.id ?? null);
      } catch (e: any) {
        setNote(e?.reason === "too_soon" ? t.trialTooSoon : t.saveFailed);
      }
    } else if (result === "unavailable") {
      setNote(t.adUnavailable);
    }
    setBusy(false);
  };

  const chip = (key: string, label: string, active: boolean, onPress: () => void, swatch?: string) => (
    <TouchableOpacity key={key} style={[styles.chip, active && styles.chipOn]} onPress={onPress} activeOpacity={0.8}
      accessibilityRole="radio" accessibilityState={{ selected: active }}>
      {!!swatch && <View style={[styles.swatch, { backgroundColor: swatch }]} />}
      <Text style={[styles.chipTxt, active && styles.chipTxtOn]}>{label}</Text>
    </TouchableOpacity>
  );

  return (
    <View style={styles.root}>
      <ScrollView contentContainerStyle={[styles.content, { paddingTop: insets.top + Spacing.sm, paddingBottom: insets.bottom + 140 }]}>
        <View style={[styles.headerRow, flexRow(isRtl)]}>
          <TouchableOpacity style={styles.backBtn} onPress={() => router.back()} activeOpacity={0.7}>
            <Text style={styles.backIcon}>{isRtl ? "→" : "←"}</Text>
          </TouchableOpacity>
          <Text style={styles.title}>🎨 {t.looksTitle}</Text>
        </View>

        <View style={styles.preview}>
          <CompanionLookView look={draft} size={170}>
            {companion ? <Companion type={companion.id} stage={companionStage} size={170} render3d interactive outfit={draft.emblem} skin={draft.skin} /> : <CompanionEgg size={170} />}
          </CompanionLookView>
          <Text style={[styles.previewName, frame && { color: frame.colors[0] }]}>{user?.username ? `@${user.username}` : "EFRED"}</Text>
          <Text style={styles.muted}>{t.looksIntro}</Text>
        </View>

        <Text style={[styles.section, rtl]}>{t.skin}</Text>
        <View style={[styles.chips, flexRow(isRtl)]}>
          {chip("none", t.skinOriginal, !draft.skin, () => setDraft({ ...draft, skin: null }))}
          {SKINS.map((k) => chip(k.id, k.names[langKey], draft.skin === k.id, () => setDraft({ ...draft, skin: k.id }), k.swatch[0]))}
        </View>

        <Text style={[styles.section, rtl]}>{t.aura}</Text>
        <View style={[styles.chips, flexRow(isRtl)]}>
          {chip("none", t.none, !draft.aura, () => setDraft({ ...draft, aura: null }))}
          {AURAS.map((a) => chip(a.id, a.names[langKey], draft.aura === a.id, () => setDraft({ ...draft, aura: a.id }), a.color))}
        </View>

        <Text style={[styles.section, rtl]}>{t.emblem}</Text>
        <View style={[styles.chips, flexRow(isRtl)]}>
          {chip("none", t.none, !draft.emblem, () => setDraft({ ...draft, emblem: null }))}
          {EMBLEMS.map((e) => chip(e.id, `${e.icon} ${e.names[langKey]}`, draft.emblem === e.id, () => setDraft({ ...draft, emblem: e.id })))}
        </View>

        <Text style={[styles.section, rtl]}>{t.frame}</Text>
        <View style={[styles.chips, flexRow(isRtl)]}>
          {chip("none", t.none, !draft.frame, () => setDraft({ ...draft, frame: null }))}
          {FRAMES.map((f) => chip(f.id, f.names[langKey], draft.frame === f.id, () => setDraft({ ...draft, frame: f.id }), f.colors[0]))}
        </View>

        {!plus && trialHours > 0 && <Text style={[styles.trial, rtl]}>⏳ {t.trialActive(trialHours)}</Text>}
        {!!note && <Text style={[styles.note, rtl]}>{note}</Text>}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + Spacing.sm }]}>
        {looksUnlocked ? (
          <TouchableOpacity style={[styles.primary, (!dirty || busy) && styles.disabled]} onPress={save} disabled={!dirty || busy} activeOpacity={0.85}>
            {busy ? <ActivityIndicator color={TextOnGold} /> : <Text style={styles.primaryTxt}>{t.save_}</Text>}
          </TouchableOpacity>
        ) : (
          <>
            <Text style={[styles.muted, styles.centerTxt]}>🔒 {t.lockedHint}</Text>
            {PLUS_ENABLED && (
              <TouchableOpacity style={styles.primary} onPress={() => router.push({ pathname: "/plus", params: { source: "looks" } })} activeOpacity={0.85}>
                <Text style={styles.primaryTxt}>👑 {t.cta}</Text>
              </TouchableOpacity>
            )}
            {rewardedAvailable() && !!user && (
              <TouchableOpacity style={[styles.secondary, busy && styles.disabled]} onPress={tryFree} disabled={busy} activeOpacity={0.85}>
                {busy ? <ActivityIndicator color={Colors.text} /> : (
                  <Text style={styles.secondaryTxt}>▶ {t.tryFree} · {t.tryFreeSub}</Text>
                )}
              </TouchableOpacity>
            )}
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bg },
  content: { paddingHorizontal: Spacing.md, gap: Spacing.sm, maxWidth: 560, width: "100%", alignSelf: "center" },
  headerRow: { alignItems: "center", gap: Spacing.sm },
  backBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border, justifyContent: "center", alignItems: "center" },
  backIcon: { fontSize: 16, color: Colors.text, fontWeight: "700" },
  title: { ...Typography.h2, color: Colors.text, fontWeight: "900" },
  preview: { alignItems: "center", gap: 6, paddingVertical: Spacing.xl, backgroundColor: Colors.surface, borderRadius: 28, borderWidth: 1, borderColor: Colors.border, overflow: "hidden" },
  previewName: { fontSize: 20, fontWeight: "900", color: Colors.text, marginTop: Spacing.sm },
  muted: { ...Typography.caption, color: Colors.muted },
  centerTxt: { textAlign: "center" },
  section: { ...Typography.body, color: Colors.sub, fontWeight: "800", marginTop: Spacing.sm },
  chips: { flexWrap: "wrap", gap: 8 },
  chip: { flexDirection: "row", alignItems: "center", gap: 6, borderRadius: BorderRadius.full, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface, paddingHorizontal: 12, paddingVertical: 8 },
  chipOn: { borderColor: Colors.gold, backgroundColor: Colors.goldDim },
  chipTxt: { color: Colors.text, fontWeight: "700", fontSize: 13 },
  chipTxtOn: { color: Colors.gold },
  swatch: { width: 14, height: 14, borderRadius: 7 },
  trial: { ...Typography.caption, color: Colors.gold, fontWeight: "800", marginTop: Spacing.sm },
  note: { ...Typography.caption, color: Colors.gold, fontWeight: "700" },
  footer: { position: "absolute", left: 0, right: 0, bottom: 0, paddingHorizontal: Spacing.md, paddingTop: Spacing.sm, gap: 8, backgroundColor: Colors.bg, borderTopWidth: 1, borderTopColor: Colors.border },
  primary: { backgroundColor: Colors.gold, borderRadius: BorderRadius.full, paddingVertical: 14, alignItems: "center" },
  primaryTxt: { color: TextOnGold, fontWeight: "900", fontSize: 16 },
  secondary: { borderRadius: BorderRadius.full, borderWidth: 1, borderColor: Colors.borderBright, paddingVertical: 12, alignItems: "center" },
  secondaryTxt: { color: Colors.text, fontWeight: "800", fontSize: 14 },
  disabled: { opacity: 0.5 },
  rtl: { textAlign: "right", writingDirection: "rtl" },
});
