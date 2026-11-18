// app/admin-plus.tsx
// Admin: EFRED Plus as a gift. Search a player, unlock Plus for 30 days,
// a year or until revoked, and take it back. Lists everyone unlocked so
// far and how many members pay through the stores.
// Server-side every call checks admin_flags (supabase/sql/efred_plus.sql
// admin_grant_plus / admin_revoke_plus / admin_list_plus) — for anyone
// else this screen stays empty. Admin accounts have Plus automatically.
import React, { useCallback, useEffect, useState } from "react";
import { View, Text, TextInput, TouchableOpacity, ScrollView, ActivityIndicator, StyleSheet } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Colors, Spacing, Typography, BorderRadius, TextOnGold } from "../constants/design";
import { translations } from "../lib/i18n";
import { useLangStore } from "../store";
import { admin as adminApi } from "../lib/supabase";
import { flexRow } from "../lib/rtl";

type Grant = { user_id: string; username: string; expires_at: string | null; note: string | null; active: boolean; granted_by: string | null };
type Found = { id: string; username: string; display_name: string | null; state?: { plus: boolean; store: boolean; gift: boolean; admin: boolean } | null };
const DURATIONS: (number | null)[] = [30, 365, null];

export default function AdminPlusScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { lang } = useLangStore();
  const t = translations[lang].plus;
  const isRtl = lang === "AR";
  const rtl = isRtl ? styles.rtl : null;

  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [paying, setPaying] = useState(0);
  const [grants, setGrants] = useState<Grant[]>([]);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<Found[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      const d = await adminApi.listPlus();
      setPaying(d.paying);
      setGrants(d.grants);
      setAllowed(true);
    } catch {
      setAllowed(false);
    }
  }, []);
  useEffect(() => { void reload(); }, [reload]);

  useEffect(() => {
    let cancelled = false;
    const id = setTimeout(async () => {
      const list = await adminApi.searchUsers(query).catch(() => []);
      const withState: Found[] = await Promise.all(list.slice(0, 8).map(async (u) => ({ ...u, state: await adminApi.plusOf(u.id) })));
      if (!cancelled) setFound(withState);
    }, 300);
    return () => { cancelled = true; clearTimeout(id); };
  }, [query, grants]);

  const run = async (key: string, fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(key);
    setNote(null);
    try { await fn(); await reload(); } catch { setNote(t.adminFailed); } finally { setBusy(null); }
  };
  const fmtDate = (iso: string) => new Date(iso).toLocaleDateString(lang === "AR" ? "ar" : lang === "EN" ? "en-GB" : "de-DE");

  const header = (
    <View style={[styles.headerRow, flexRow(isRtl)]}>
      <TouchableOpacity style={styles.backBtn} onPress={() => router.back()} activeOpacity={0.7}>
        <Text style={styles.backIcon}>{isRtl ? "→" : "←"}</Text>
      </TouchableOpacity>
      <Text style={styles.title}>👑 {t.adminTitle}</Text>
    </View>
  );

  if (allowed === null) return <View style={[styles.root, styles.center]}><ActivityIndicator color={Colors.gold} /></View>;
  if (!allowed) return <View style={[styles.root, { paddingTop: insets.top + Spacing.sm, paddingHorizontal: Spacing.md }]}>{header}</View>;

  return (
    <ScrollView style={styles.root} contentContainerStyle={[styles.content, { paddingTop: insets.top + Spacing.sm, paddingBottom: insets.bottom + 40 }]} keyboardShouldPersistTaps="handled">
      {header}
      <Text style={[styles.muted, rtl]}>{t.adminIntro}</Text>
      <View style={styles.statCard}><Text style={styles.statTxt}>{t.adminPaying(paying)}</Text></View>

      <TextInput
        value={query}
        onChangeText={setQuery}
        placeholder={t.adminSearch}
        placeholderTextColor={Colors.muted}
        style={[styles.input, rtl]}
        autoCapitalize="none"
        autoCorrect={false}
      />
      {found.map((u) => {
        const st = u.state;
        const tag = st?.admin ? t.adminIsAdmin : st?.store ? t.adminHasStore : st?.gift ? t.adminHasGift : null;
        return (
          <View key={u.id} style={styles.card}>
            <View style={[styles.line, flexRow(isRtl)]}>
              <Text style={styles.name}>@{u.username}</Text>
              {!!tag && <View style={styles.tag}><Text style={styles.tagTxt}>👑 {tag}</Text></View>}
            </View>
            {!st?.admin && (
              <View style={[styles.btnRow, flexRow(isRtl)]}>
                {DURATIONS.map((d) => (
                  <TouchableOpacity key={String(d)} style={[styles.grantBtn, !!busy && styles.disabled]} disabled={!!busy} activeOpacity={0.8}
                    onPress={() => run(`${u.id}:${d}`, () => adminApi.grantPlus(u.id, d))}>
                    {busy === `${u.id}:${d}` ? <ActivityIndicator color={TextOnGold} size="small" /> : <Text style={styles.grantTxt}>{t.adminGrant(d)}</Text>}
                  </TouchableOpacity>
                ))}
              </View>
            )}
          </View>
        );
      })}

      {!!note && <Text style={[styles.note, rtl]}>{note}</Text>}

      <Text style={[styles.section, rtl]}>{t.adminGifts}</Text>
      {grants.length === 0 ? (
        <Text style={[styles.muted, rtl]}>{t.adminNoGifts}</Text>
      ) : grants.map((g) => (
        <View key={g.user_id} style={styles.card}>
          <View style={[styles.line, flexRow(isRtl)]}>
            <View style={styles.flex}>
              <Text style={[styles.name, rtl]}>@{g.username}</Text>
              <Text style={[styles.muted, rtl]}>
                {!g.active ? t.adminExpired : g.expires_at ? t.adminUntil(fmtDate(g.expires_at)) : t.adminForever}
                {g.granted_by ? ` · @${g.granted_by}` : ""}
              </Text>
            </View>
            <TouchableOpacity style={[styles.revokeBtn, !!busy && styles.disabled]} disabled={!!busy} activeOpacity={0.8}
              onPress={() => run(`r:${g.user_id}`, async () => { await adminApi.revokePlus(g.user_id); })}>
              {busy === `r:${g.user_id}` ? <ActivityIndicator color={Colors.text} size="small" /> : <Text style={styles.revokeTxt}>{t.adminRevoke}</Text>}
            </TouchableOpacity>
          </View>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bg },
  center: { justifyContent: "center", alignItems: "center" },
  content: { paddingHorizontal: Spacing.md, gap: Spacing.sm, maxWidth: 560, width: "100%", alignSelf: "center" },
  headerRow: { alignItems: "center", gap: Spacing.sm },
  backBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border, justifyContent: "center", alignItems: "center" },
  backIcon: { fontSize: 16, color: Colors.text, fontWeight: "700" },
  title: { ...Typography.h2, color: Colors.text, fontWeight: "900" },
  muted: { ...Typography.caption, color: Colors.muted },
  section: { ...Typography.body, color: Colors.sub, fontWeight: "800", marginTop: Spacing.md },
  statCard: { backgroundColor: Colors.goldDim, borderColor: Colors.gold, borderWidth: 1, borderRadius: BorderRadius.xl, padding: Spacing.md },
  statTxt: { ...Typography.body, color: Colors.gold, fontWeight: "900" },
  input: { backgroundColor: Colors.well, borderRadius: BorderRadius.lg, borderWidth: 1, borderColor: Colors.border, color: Colors.text, paddingHorizontal: Spacing.md, paddingVertical: 12, fontSize: 16 },
  card: { backgroundColor: Colors.surface, borderRadius: BorderRadius.xl, borderWidth: 1, borderColor: Colors.border, padding: Spacing.md, gap: 8 },
  line: { alignItems: "center", justifyContent: "space-between", gap: 8 },
  flex: { flex: 1 },
  name: { ...Typography.body, color: Colors.text, fontWeight: "800" },
  tag: { backgroundColor: Colors.goldDim, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 },
  tagTxt: { color: Colors.gold, fontWeight: "800", fontSize: 12 },
  btnRow: { gap: 8, flexWrap: "wrap" },
  grantBtn: { backgroundColor: Colors.gold, borderRadius: BorderRadius.full, paddingHorizontal: 14, paddingVertical: 8, minWidth: 84, alignItems: "center" },
  grantTxt: { color: TextOnGold, fontWeight: "900", fontSize: 13 },
  revokeBtn: { borderRadius: BorderRadius.full, borderWidth: 1, borderColor: Colors.borderBright, paddingHorizontal: 14, paddingVertical: 8, minWidth: 84, alignItems: "center" },
  revokeTxt: { color: Colors.text, fontWeight: "800", fontSize: 13 },
  disabled: { opacity: 0.5 },
  note: { ...Typography.caption, color: Colors.gold, fontWeight: "700" },
  rtl: { textAlign: "right", writingDirection: "rtl" },
});
