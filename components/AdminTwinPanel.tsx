// components/AdminTwinPanel.tsx
// Admin tab ("users"): the KI-Zwilling switch — off / admins only / all
// (admin_set_twin_mode, supabase/sql/ai_character.sql) — plus counts only
// (consents, portraits, questions in the last 7 days, hit rate). No
// content of anybody's twin is ever shown here. "All" asks once more,
// because it must wait for the updated privacy policy.
import React, { useCallback, useEffect, useState } from "react";
import { View, Text, TouchableOpacity, ActivityIndicator, StyleSheet } from "react-native";
import { Colors, Spacing, Typography, BorderRadius, TextOnGold } from "../constants/design";
import { admin, type TwinAdminOverview } from "../lib/supabase";
import { showAlert, confirmAlert } from "../lib/alert";
import { flexRow } from "../lib/rtl";
import type { Translations } from "../lib/i18n";
import { invalidateTwinStatus } from "../lib/useTwinStatus";
import { useAuthStore } from "../store";

type Mode = "off" | "admins" | "all";
const MODES: Mode[] = ["off", "admins", "all"];

export function AdminTwinPanel({ t, isRtl }: { t: Translations; isRtl: boolean }) {
  const a = t.adminTwin;
  const uid = useAuthStore((s) => s.user?.id ?? null);
  const [overview, setOverview] = useState<TwinAdminOverview | null | undefined>(undefined);
  const [switching, setSwitching] = useState(false);

  const load = useCallback(async () => {
    setOverview(await admin.twinOverview());
  }, []);
  useEffect(() => { void load(); }, [load]);

  const apply = async (mode: Mode) => {
    setSwitching(true);
    try {
      await admin.setTwinMode(mode);
      showAlert("", a.changed(a.modes[mode]));
      invalidateTwinStatus(uid);
    } catch {
      showAlert("", a.failed);
    } finally {
      await load();
      setSwitching(false);
    }
  };

  const choose = (mode: Mode) => {
    if (!overview || mode === overview.mode || switching) return;
    if (mode === "all") {
      confirmAlert({
        title: a.confirmAllTitle,
        message: a.confirmAllMsg,
        confirmLabel: a.confirmBtn,
        cancelLabel: a.cancelBtn,
        onConfirm: () => { void apply(mode); },
      });
    } else {
      void apply(mode);
    }
  };

  if (overview === null) return null; // ai_character.sql not in the database yet

  return (
    <View style={styles.wrap}>
      <Text style={[styles.title, isRtl && styles.rtl]}>{a.title}</Text>
      {overview === undefined ? (
        <ActivityIndicator size="small" color={Colors.accent} />
      ) : (
        <>
          <View style={[styles.seg, flexRow(isRtl)]} accessibilityRole="radiogroup">
            {MODES.map((m) => {
              const on = overview.mode === m;
              return (
                <TouchableOpacity
                  key={m}
                  style={[styles.segBtn, on && styles.segBtnOn]}
                  onPress={() => choose(m)}
                  disabled={switching}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on }}
                  activeOpacity={0.85}
                >
                  <Text style={[styles.segTxt, on && styles.segTxtOn]} numberOfLines={1}>{a.modes[m]}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
          {switching && <ActivityIndicator size="small" color={Colors.accent} />}
          <Text style={[styles.muted, isRtl && styles.rtl]}>{a.hint}</Text>
          <Text style={[styles.stat, isRtl && styles.rtl]}>
            {a.overview(overview.consents, overview.personas, overview.messages_7d)}
          </Text>
          {overview.guesses > 0 && (
            <Text style={[styles.stat, isRtl && styles.rtl]}>{a.accuracy(overview.hits, overview.guesses)}</Text>
          )}
        </>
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
  seg: { borderWidth: 1, borderColor: Colors.border, borderRadius: BorderRadius.full, overflow: "hidden" },
  segBtn: { flex: 1, minHeight: 38, alignItems: "center", justifyContent: "center", paddingHorizontal: 6 },
  segBtnOn: { backgroundColor: Colors.gold },
  segTxt: { ...Typography.caption, color: Colors.sub, fontWeight: "800" },
  segTxtOn: { color: TextOnGold, fontWeight: "900" },
  muted: { ...Typography.caption, color: Colors.muted },
  stat: { ...Typography.caption, color: Colors.sub, fontWeight: "700" },
  rtl: { textAlign: "right", writingDirection: "rtl" },
});
