// app/plus.tsx
// EFRED Plus: the paywall for everyone else, the member home for
// subscribers. Prices come from the store through RevenueCat
// (lib/purchases.ts) — nothing is hard-coded. While Plus is switched off
// (lib/plus.ts PLUS_ENABLED) or the SDK is missing, the benefits are shown
// with "startet bald" instead of buy buttons.
// Required by the stores and kept visible here: price and period per
// plan, auto-renew note, restore, links to terms and privacy.
import React, { useEffect, useMemo, useState } from "react";
import { View, Text, TouchableOpacity, ScrollView, ActivityIndicator, StyleSheet, Linking } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { Colors, Spacing, Typography, BorderRadius } from "../constants/design";
import { translations } from "../lib/i18n";
import { useAuthStore, useLangStore } from "../store";
import { PLUS_BENEFITS, PLUS_ENABLED, annualSavingPercent, skinById, type PlusBenefit, type PlusPackage } from "../lib/plus";
import { useOwnCompanion } from "../lib/useOwnCompanion";
import { Companion } from "../components/Companion";
import { loadPlusPackages, manageSubscriptionUrl, purchasePlus, purchasesAvailable, restorePlus } from "../lib/purchases";
import { refreshPlus, usePlus, usePlusStore } from "../lib/usePlus";
import { PRIVACY_POLICY_URL, TERMS_OF_SERVICE_URL } from "../lib/legal";
import { PlusBadge } from "../components/PlusBadge";
import { trackEvent } from "../lib/analytics";
import { flexRow } from "../lib/rtl";

const BENEFIT_ICON: Record<PlusBenefit, string> = { noAds: "🚫", looks: "🎩", decks: "🌌", streak: "🛡️", room: "🚪", stats: "📊", badge: "👑", founder: "🏅" };
const GOLD: [string, string] = ["#F59E0B", "#FDE68A"];
const SHOWCASE: { skin: string; outfit: string | null }[] = [
  { skin: "gold", outfit: "crown" }, { skin: "kosmos", outfit: "star" }, { skin: "neon", outfit: "headset" },
  { skin: "frost", outfit: "diamond" }, { skin: "midnight", outfit: "tophat" }, { skin: "sakura", outfit: "flower" },
  { skin: "prisma", outfit: "shades" },
];
const ON_GOLD = "#3B2500";

export default function PlusScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { source } = useLocalSearchParams<{ source?: string }>();
  const { lang } = useLangStore();
  const t = translations[lang].plus;
  const isRtl = lang === "AR";
  const rtl = isRtl ? styles.rtl : null;
  const userId = useAuthStore((s) => s.user?.id ?? null);
  const { plus, founder, status } = usePlus();

  const [packages, setPackages] = useState<PlusPackage[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [justJoined, setJustJoined] = useState(false);
  const canBuy = PLUS_ENABLED && purchasesAvailable();
  // The player's own companion, wearing one skin after the other.
  const { companion, companionStage } = useOwnCompanion();
  const [showIdx, setShowIdx] = useState(0);
  useEffect(() => {
    if (plus) return;
    const id = setInterval(() => setShowIdx((i) => (i + 1) % SHOWCASE.length), 2800);
    return () => clearInterval(id);
  }, [plus]);
  const showcase = SHOWCASE[showIdx];

  useEffect(() => { void trackEvent("plus_paywall_opened", { source: source ?? "direct", member: plus }); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!canBuy || plus) return;
    let cancelled = false;
    loadPlusPackages().then((list) => {
      if (cancelled) return;
      const sorted = [...list].sort((a, b) => (a.kind === "annual" ? -1 : 1) - (b.kind === "annual" ? -1 : 1));
      setPackages(sorted);
      setSelected((sorted.find((p) => p.kind === "annual") ?? sorted[0])?.id ?? null);
    });
    return () => { cancelled = true; };
  }, [canBuy, plus]);

  const monthly = packages?.find((p) => p.kind === "monthly");
  const annual = packages?.find((p) => p.kind === "annual");
  const saving = monthly && annual ? annualSavingPercent(monthly.price, annual.price) : null;
  const chosen = useMemo(() => packages?.find((p) => p.id === selected) ?? null, [packages, selected]);

  const buy = async () => {
    if (!chosen || busy) return;
    if (!userId) { setNote(t.signInFirst); return; }
    setBusy(true);
    setNote(null);
    const res = await purchasePlus(chosen);
    setBusy(false);
    void trackEvent("plus_purchase_result", { package: chosen.kind, ok: res.ok, cancelled: res.cancelled });
    if (res.ok) {
      usePlusStore.getState().set({ devicePlus: res.plus });
      setJustJoined(true);
      setTimeout(() => { void refreshPlus(userId); }, 4000);
    } else if (!res.cancelled) {
      setNote(t.purchaseFailed);
    }
  };

  const restore = async () => {
    if (busy) return;
    setBusy(true);
    setNote(null);
    const res = await restorePlus();
    setBusy(false);
    void trackEvent("plus_restore_result", { ok: res.ok, plus: res.plus });
    if (res.plus) { usePlusStore.getState().set({ devicePlus: true }); void refreshPlus(userId); }
    else setNote(t.restoreNone);
  };

  const fmtDate = (iso: string) => new Date(iso).toLocaleDateString(lang === "AR" ? "ar" : lang === "EN" ? "en-GB" : "de-DE");

  const header = (
    <View style={[styles.headerRow, flexRow(isRtl)]}>
      <TouchableOpacity style={styles.backBtn} onPress={() => router.back()} activeOpacity={0.7} accessibilityRole="button">
        <Text style={styles.backIcon}>{isRtl ? "→" : "←"}</Text>
      </TouchableOpacity>
    </View>
  );

  // ── Member home ────────────────────────────────────────────
  if (plus) {
    return (
      <ScrollView style={styles.root} contentContainerStyle={[styles.content, { paddingTop: insets.top + Spacing.sm, paddingBottom: insets.bottom + 40 }]}>
        {header}
        <LinearGradient colors={GOLD} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.memberCard}>
          <Text style={styles.memberCrown}>👑</Text>
          <Text style={styles.memberTitle}>{justJoined ? t.welcomeTitle : t.memberTitle}</Text>
          {founder && <Text style={styles.memberFounder}>🏅 {t.memberFounder}</Text>}
          {justJoined && <Text style={styles.memberBody}>{t.welcomeBody}</Text>}
          {!!status.expiresAt && (
            <Text style={styles.memberMeta}>{status.willRenew ? t.renews(fmtDate(status.expiresAt)) : t.ends(fmtDate(status.expiresAt))}</Text>
          )}
        </LinearGradient>

        <TouchableOpacity style={styles.rowBtn} onPress={() => router.push("/plus-look")} activeOpacity={0.85}>
          <Text style={[styles.rowBtnTxt, rtl]}>🎨 {t.openLooks}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.rowBtn} onPress={() => router.push("/plus-room")} activeOpacity={0.85}>
          <Text style={[styles.rowBtnTxt, rtl]}>🚪 {t.openRoom}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.rowBtn} onPress={() => router.push("/plus-stats")} activeOpacity={0.85}>
          <Text style={[styles.rowBtnTxt, rtl]}>📊 {t.openStats}</Text>
        </TouchableOpacity>
        {(status.streakSaveAvailable || !!status.streakSaveUsedOn) && (
          <View style={styles.rowBtn}>
            <Text style={[styles.rowNote, rtl]}>
              {status.streakSaveAvailable ? t.streakSaveReady : t.streakSaveUsed(fmtDate(status.streakSaveUsedOn!))}
            </Text>
          </View>
        )}
        <View style={styles.rowBtn}><Text style={[styles.rowBtnTxt, rtl]}>🚫 {t.adFree}</Text></View>

        {status.source === "gift" || status.source === "admin" ? (
          <Text style={[styles.legal, styles.centerTxt]}>{status.source === "admin" ? t.sourceAdmin : t.sourceGift}</Text>
        ) : (
          <TouchableOpacity onPress={() => Linking.openURL(manageSubscriptionUrl())} activeOpacity={0.7} style={styles.linkBtn}>
            <Text style={styles.link}>{t.manage}</Text>
          </TouchableOpacity>
        )}
      </ScrollView>
    );
  }

  // ── Paywall ────────────────────────────────────────────────
  const trialDays = chosen?.trialDays ?? 0;
  return (
    <ScrollView style={styles.root} contentContainerStyle={[styles.content, { paddingTop: insets.top + Spacing.sm, paddingBottom: insets.bottom + 40 }]}>
      {header}
      <View style={styles.hero}>
        {companion ? (
          <View style={styles.heroStage}>
            <Companion type={companion.id} stage={companionStage} size={190} render3d interactive skin={showcase.skin} outfit={showcase.outfit} />
            <Text style={styles.heroSkinName}>{skinById(showcase.skin)?.names[lang === "AR" ? "ar" : lang === "EN" ? "en" : "de"]}</Text>
          </View>
        ) : (
          <Text style={styles.heroCrown}>👑</Text>
        )}
        <Text style={styles.heroTitle}>{t.name}</Text>
        <Text style={[styles.heroTagline, styles.centerTxt]}>{t.tagline}</Text>
        <PlusBadge />
      </View>

      {PLUS_BENEFITS.map((b) => (
        <View key={b} style={[styles.benefit, flexRow(isRtl)]}>
          <Text style={styles.benefitIcon}>{BENEFIT_ICON[b]}</Text>
          <View style={styles.benefitTexts}>
            <Text style={[styles.benefitTitle, rtl]}>{t.benefitTitle[b]}</Text>
            <Text style={[styles.benefitBody, rtl]}>{t.benefitBody[b]}</Text>
          </View>
        </View>
      ))}

      {!canBuy ? (
        <View style={styles.soonCard}><Text style={[styles.soonTxt, styles.centerTxt]}>{t.soon}</Text></View>
      ) : packages === null ? (
        <ActivityIndicator color={Colors.gold} style={{ marginVertical: Spacing.lg }} />
      ) : packages.length === 0 ? (
        <View style={styles.soonCard}><Text style={[styles.soonTxt, styles.centerTxt]}>{t.soon}</Text></View>
      ) : (
        <>
          {packages.map((p) => {
            const active = p.id === selected;
            const label = p.kind === "annual" ? t.annual : p.kind === "monthly" ? t.monthly : p.id;
            return (
              <TouchableOpacity
                key={p.id}
                style={[styles.plan, active && styles.planActive]}
                onPress={() => setSelected(p.id)}
                activeOpacity={0.85}
                accessibilityRole="radio"
                accessibilityState={{ selected: active }}
              >
                <View style={[styles.planRow, flexRow(isRtl)]}>
                  <View style={styles.planTexts}>
                    <Text style={[styles.planLabel, rtl]}>{label}</Text>
                    <Text style={[styles.planPrice, rtl]}>
                      {p.priceString} {p.kind === "annual" ? t.perYear : p.kind === "monthly" ? t.perMonth : ""}
                    </Text>
                    {p.trialDays > 0 && <Text style={[styles.planTrial, rtl]}>{t.trial(p.trialDays)}</Text>}
                  </View>
                  {p.kind === "annual" && saving !== null && (
                    <View style={styles.saveTag}><Text style={styles.saveTagTxt}>{t.save(saving)}</Text></View>
                  )}
                </View>
              </TouchableOpacity>
            );
          })}

          <TouchableOpacity onPress={buy} disabled={busy || !chosen} activeOpacity={0.9} style={(busy || !chosen) && styles.disabled}>
            <LinearGradient colors={GOLD} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.cta}>
              {busy ? <ActivityIndicator color={ON_GOLD} /> : (
                <Text style={styles.ctaTxt}>{trialDays > 0 ? t.ctaTrial(trialDays) : t.cta}</Text>
              )}
            </LinearGradient>
          </TouchableOpacity>
          <Text style={[styles.legal, styles.centerTxt]}>{t.legal}</Text>
          <TouchableOpacity onPress={restore} disabled={busy} activeOpacity={0.7} style={styles.linkBtn}>
            <Text style={styles.link}>{t.restore}</Text>
          </TouchableOpacity>
        </>
      )}

      {!!note && <Text style={[styles.note, styles.centerTxt]}>{note}</Text>}

      <View style={[styles.legalLinks, flexRow(isRtl)]}>
        <TouchableOpacity onPress={() => Linking.openURL(TERMS_OF_SERVICE_URL)} activeOpacity={0.7}>
          <Text style={styles.link}>{t.terms}</Text>
        </TouchableOpacity>
        <Text style={styles.dot}>·</Text>
        <TouchableOpacity onPress={() => Linking.openURL(PRIVACY_POLICY_URL)} activeOpacity={0.7}>
          <Text style={styles.link}>{t.privacy}</Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bg },
  content: { paddingHorizontal: Spacing.md, gap: Spacing.sm, maxWidth: 560, width: "100%", alignSelf: "center" },
  headerRow: { alignItems: "center" },
  backBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border, justifyContent: "center", alignItems: "center" },
  backIcon: { fontSize: 16, color: Colors.text, fontWeight: "700" },
  centerTxt: { textAlign: "center" },
  hero: { alignItems: "center", gap: 6, paddingVertical: Spacing.md },
  heroCrown: { fontSize: 54 },
  heroStage: { alignItems: "center", paddingTop: Spacing.lg, paddingBottom: 4 },
  heroSkinName: { fontSize: 13, fontWeight: "800", color: Colors.gold, letterSpacing: 1, textTransform: "uppercase", marginTop: 6 },
  heroTitle: { fontSize: 30, fontWeight: "900", color: Colors.gold, letterSpacing: -0.5 },
  heroTagline: { ...Typography.body, color: Colors.sub, marginBottom: 4 },
  benefit: { gap: Spacing.sm, alignItems: "flex-start", backgroundColor: Colors.surface, borderRadius: BorderRadius.xl, borderWidth: 1, borderColor: Colors.border, padding: Spacing.md },
  benefitIcon: { fontSize: 24 },
  benefitTexts: { flex: 1, gap: 2 },
  benefitTitle: { ...Typography.body, color: Colors.text, fontWeight: "800" },
  benefitBody: { ...Typography.caption, color: Colors.sub },
  soonCard: { backgroundColor: Colors.goldDim, borderColor: Colors.gold, borderWidth: 1, borderRadius: BorderRadius.xl, padding: Spacing.lg, marginTop: Spacing.sm },
  soonTxt: { ...Typography.body, color: Colors.text, fontWeight: "800" },
  plan: { borderRadius: BorderRadius.xl, borderWidth: 2, borderColor: Colors.border, backgroundColor: Colors.surface, padding: Spacing.md, marginTop: 4 },
  planActive: { borderColor: Colors.gold, backgroundColor: Colors.goldDim },
  planRow: { alignItems: "center", justifyContent: "space-between", gap: Spacing.sm },
  planTexts: { flex: 1, gap: 2 },
  planLabel: { ...Typography.body, color: Colors.text, fontWeight: "900" },
  planPrice: { ...Typography.body, color: Colors.sub },
  planTrial: { ...Typography.caption, color: Colors.gold, fontWeight: "800" },
  saveTag: { backgroundColor: Colors.gold, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  saveTagTxt: { color: ON_GOLD, fontWeight: "900", fontSize: 12 },
  cta: { borderRadius: 999, paddingVertical: 16, alignItems: "center", marginTop: Spacing.sm },
  ctaTxt: { color: ON_GOLD, fontWeight: "900", fontSize: 17 },
  disabled: { opacity: 0.6 },
  legal: { fontSize: 11, lineHeight: 16, color: Colors.muted, marginTop: 4 },
  legalLinks: { justifyContent: "center", alignItems: "center", gap: 8, marginTop: Spacing.sm },
  linkBtn: { alignSelf: "center", paddingVertical: 8 },
  link: { fontSize: 13, fontWeight: "700", color: Colors.sub, textDecorationLine: "underline" },
  dot: { color: Colors.muted },
  note: { ...Typography.caption, color: Colors.gold, fontWeight: "700", marginTop: 4 },
  memberCard: { borderRadius: 28, padding: Spacing.xl, alignItems: "center", gap: 6, marginVertical: Spacing.sm },
  memberCrown: { fontSize: 48 },
  memberTitle: { fontSize: 22, fontWeight: "900", color: ON_GOLD, textAlign: "center" },
  memberFounder: { fontSize: 14, fontWeight: "900", color: ON_GOLD },
  memberBody: { fontSize: 14, color: ON_GOLD, textAlign: "center" },
  memberMeta: { fontSize: 12, fontWeight: "700", color: "#6B4A00", marginTop: 4 },
  rowBtn: { backgroundColor: Colors.surface, borderRadius: BorderRadius.xl, borderWidth: 1, borderColor: Colors.border, padding: Spacing.md },
  rowBtnTxt: { ...Typography.body, color: Colors.text, fontWeight: "800" },
  rowNote: { ...Typography.caption, color: Colors.sub, fontWeight: "700" },
  rtl: { textAlign: "right", writingDirection: "rtl" },
});
