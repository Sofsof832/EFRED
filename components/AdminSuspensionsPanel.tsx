// components/AdminSuspensionsPanel.tsx
// Admin tab section: find a user by username and suspend them, see who is
// suspended, unsuspend. Uses the admin RPCs from supabase/sql/user_
// suspension.sql + user_suspension_extend.sql — every one checks
// is_admin() server-side, so rendering this for a non-admin would only
// produce "Not authorized" errors (the Admin tab itself is admin-only).
// Suspension is permanent until lifted (the table has no expiry).
import React, { useCallback, useEffect, useState } from "react";
import { View, Text, TextInput, TouchableOpacity, ActivityIndicator, StyleSheet } from "react-native";
import { Colors, Spacing, Typography, BorderRadius } from "../constants/design";
import { admin } from "../lib/supabase";
import { showAlert, confirmAlert } from "../lib/alert";
import { flexRow } from "../lib/rtl";
import type { Translations } from "../lib/i18n";

interface Props {
  t: Translations;
  isRtl: boolean;
  currentUserId: string | null;
}

type Suspension = { user_id: string; username: string; reason: string | null; created_at: string };
type Found = { id: string; username: string; display_name: string | null };

export function AdminSuspensionsPanel({ t, isRtl, currentUserId }: Props) {
  const [suspensions, setSuspensions] = useState<Suspension[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Found[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setSuspensions(await admin.listSuspensions());
    } catch {
      showAlert("", t.safety.adminLoadFailedMsg);
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => { load(); }, [load]);

  // Debounced username search.
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const rows = await admin.searchUsers(query);
        if (!cancelled) setResults(rows);
      } catch {
        if (!cancelled) setResults([]);
      }
    }, 300);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [query]);

  const suspendedIds = new Set(suspensions.map((s) => s.user_id));

  const handleSuspend = (user: Found) => {
    confirmAlert({
      title: t.safety.adminSuspendConfirmTitle,
      message: `@${user.username}\n\n${t.safety.adminSuspendConfirmMsg}`,
      confirmLabel: t.safety.adminSuspendUserBtn,
      cancelLabel: t.safety.cancelAction,
      destructive: true,
      onConfirm: async () => {
        setBusyId(user.id);
        try {
          await admin.suspendUser(user.id);
          showAlert("", t.safety.adminUserSuspendedToast(`@${user.username}`));
          await load();
        } catch {
          showAlert("", t.safety.adminSuspendFailedMsg);
        } finally {
          setBusyId(null);
        }
      },
    });
  };

  const handleUnsuspend = async (s: Suspension) => {
    setBusyId(s.user_id);
    try {
      await admin.unsuspendUser(s.user_id);
      showAlert("", t.safety.adminUserUnsuspendedToast(`@${s.username}`));
      await load();
    } catch {
      showAlert("", t.safety.adminSuspendFailedMsg);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <View style={styles.wrap}>
      <Text style={[styles.title, isRtl && styles.rtl]}>🚫 {t.safety.adminSuspensionsTitle}</Text>

      <TextInput
        style={[styles.input, isRtl && styles.rtl]}
        placeholder={t.safety.adminSearchPlaceholder}
        placeholderTextColor={Colors.muted}
        value={query}
        onChangeText={setQuery}
        autoCapitalize="none"
        autoCorrect={false}
      />
      {query.trim().length >= 2 && results.length === 0 && (
        <Text style={[styles.muted, isRtl && styles.rtl]}>{t.safety.adminSearchNoResults}</Text>
      )}
      {results.map((u) => {
        const already = suspendedIds.has(u.id);
        const self = u.id === currentUserId;
        return (
          <View key={u.id} style={[styles.row, flexRow(isRtl)]}>
            <Text style={[styles.rowName, isRtl && styles.rtl]} numberOfLines={1}>@{u.username}</Text>
            {!already && !self && (
              <TouchableOpacity style={styles.dangerBtn} onPress={() => handleSuspend(u)} disabled={busyId === u.id} activeOpacity={0.85}>
                {busyId === u.id
                  ? <ActivityIndicator size="small" color={Colors.red} />
                  : <Text style={styles.dangerTxt}>{t.safety.adminSuspendUserBtn}</Text>}
              </TouchableOpacity>
            )}
          </View>
        );
      })}

      <View style={styles.divider} />

      {loading ? (
        <ActivityIndicator size="small" color={Colors.accent} />
      ) : suspensions.length === 0 ? (
        <Text style={[styles.muted, isRtl && styles.rtl]}>{t.safety.adminNoSuspensions}</Text>
      ) : (
        suspensions.map((s) => (
          <View key={s.user_id} style={[styles.row, flexRow(isRtl)]}>
            <View style={styles.rowText}>
              <Text style={[styles.rowName, isRtl && styles.rtl]} numberOfLines={1}>@{s.username}</Text>
              <Text style={[styles.muted, isRtl && styles.rtl]} numberOfLines={2}>
                {new Date(s.created_at).toLocaleDateString()}{s.reason ? ` · ${s.reason}` : ""}
              </Text>
            </View>
            <TouchableOpacity style={styles.neutralBtn} onPress={() => handleUnsuspend(s)} disabled={busyId === s.user_id} activeOpacity={0.85}>
              {busyId === s.user_id
                ? <ActivityIndicator size="small" color={Colors.text} />
                : <Text style={styles.neutralTxt}>{t.safety.adminUnsuspendBtn}</Text>}
            </TouchableOpacity>
          </View>
        ))
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, borderWidth: 1, borderColor: Colors.border,
    padding: Spacing.md, gap: Spacing.sm, marginTop: Spacing.lg,
  },
  title: { ...Typography.body, fontWeight: "800", color: Colors.text },
  input: {
    borderWidth: 1, borderColor: Colors.border, borderRadius: BorderRadius.md, paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm, color: Colors.text, backgroundColor: Colors.bg,
  },
  row: { alignItems: "center", justifyContent: "space-between", gap: Spacing.sm, minHeight: 44 },
  rowText: { flex: 1 },
  rowName: { ...Typography.body, color: Colors.text, fontWeight: "700", flexShrink: 1 },
  muted: { ...Typography.caption, color: Colors.muted },
  divider: { height: 1, backgroundColor: Colors.border, marginVertical: Spacing.xs },
  dangerBtn: { borderWidth: 1, borderColor: Colors.red, borderRadius: BorderRadius.full, paddingHorizontal: Spacing.md, minHeight: 36, justifyContent: "center" },
  dangerTxt: { ...Typography.caption, color: Colors.red, fontWeight: "800" },
  neutralBtn: { borderWidth: 1, borderColor: Colors.border, borderRadius: BorderRadius.full, paddingHorizontal: Spacing.md, minHeight: 36, justifyContent: "center" },
  neutralTxt: { ...Typography.caption, color: Colors.text, fontWeight: "800" },
  rtl: { textAlign: "right", writingDirection: "rtl" },
});
