// components/CreatorStageEntry.tsx
// Profile row that opens the Creator-Bühne host screen (app/stage/host.tsx).
// Renders nothing unless the signed-in player is an approved creator or an
// admin (is_stage_creator, supabase/sql/creator_stage.sql) — so for
// everyone else, and before the SQL is run, the profile looks unchanged.
import React, { useEffect, useState } from "react";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import { useRouter } from "expo-router";
import { Colors, Spacing, BorderRadius, Typography } from "../constants/design";
import { stage as stageApi } from "../lib/supabase";
import { translations } from "../lib/i18n";
import { useLangStore } from "../store";
import { flexRow } from "../lib/rtl";

export function CreatorStageEntry({ isRtl }: { isRtl: boolean }) {
  const router = useRouter();
  const { lang } = useLangStore();
  const t = translations[lang].stage;
  const [allowed, setAllowed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    stageApi.isCreator().then((ok) => { if (!cancelled) setAllowed(ok); });
    return () => { cancelled = true; };
  }, []);

  if (!allowed) return null;
  return (
    <TouchableOpacity style={styles.row} onPress={() => router.push("/stage/host")} activeOpacity={0.8}>
      <View style={[styles.inner, flexRow(isRtl)]}>
        <View style={styles.texts}>
          <Text style={[styles.label, isRtl && styles.rtl]}>{t.profileEntry}</Text>
          <Text style={[styles.sub, isRtl && styles.rtl]}>{t.profileEntrySub}</Text>
        </View>
        <Text style={styles.chevron}>{isRtl ? "‹" : "›"}</Text>
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  row: {
    marginHorizontal: Spacing.md, marginTop: Spacing.md, backgroundColor: Colors.goldDim, borderColor: Colors.gold,
    borderWidth: 1, borderRadius: BorderRadius.xl, padding: Spacing.md,
  },
  inner: { alignItems: "center", justifyContent: "space-between" },
  texts: { flex: 1, gap: 2 },
  label: { ...Typography.body, color: Colors.text, fontWeight: "800" },
  sub: { ...Typography.caption, color: Colors.sub },
  chevron: { color: Colors.gold, fontSize: 22, fontWeight: "800" },
  rtl: { textAlign: "right", writingDirection: "rtl" },
});
