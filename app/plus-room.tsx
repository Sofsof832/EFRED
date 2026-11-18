// app/plus-room.tsx
// Raum-Design (EFRED Plus): the colour and greeting every room this member
// hosts shows in its lobby (components/RoomStyleBanner.tsx). Saving needs
// Plus; the server checks it and runs the greeting through the word filter
// (set_room_style in supabase/sql/efred_plus.sql).
import React, { useEffect, useState } from "react";
import { View, Text, TextInput, TouchableOpacity, ScrollView, ActivityIndicator, StyleSheet } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Colors, Spacing, Typography, BorderRadius, TextOnGold } from "../constants/design";
import { translations } from "../lib/i18n";
import { useAuthStore, useLangStore } from "../store";
import { FRAMES, PLUS_ENABLED } from "../lib/plus";
import { plus as plusApi } from "../lib/supabase";
import { usePlus } from "../lib/usePlus";
import { RoomStyleCard } from "../components/RoomStyleBanner";
import { flexRow } from "../lib/rtl";

export default function PlusRoomScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { lang } = useLangStore();
  const langKey = lang === "AR" ? "ar" : lang === "EN" ? "en" : "de";
  const t = translations[lang].plus;
  const isRtl = lang === "AR";
  const rtl = isRtl ? styles.rtl : null;
  const username = useAuthStore((s) => s.user?.username ?? "efred");
  const { plus } = usePlus();
  const [theme, setTheme] = useState("gold");
  const [greeting, setGreeting] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    plusApi.myRoomStyle().then((s) => {
      if (cancelled || !s) return;
      setTheme(s.theme);
      setGreeting(s.greeting ?? "");
    });
    return () => { cancelled = true; };
  }, []);

  const save = async () => {
    if (busy) return;
    setBusy(true);
    setNote(null);
    try {
      await plusApi.setRoomStyle(theme, greeting.trim());
      setNote(t.saved);
    } catch (e: any) {
      setNote(e?.reason === "disallowed" ? t.roomDisallowed : e?.reason === "plus_required" ? t.lockedHint : t.saveFailed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView style={styles.root} contentContainerStyle={[styles.content, { paddingTop: insets.top + Spacing.sm, paddingBottom: insets.bottom + 40 }]} keyboardShouldPersistTaps="handled">
      <View style={[styles.headerRow, flexRow(isRtl)]}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()} activeOpacity={0.7}>
          <Text style={styles.backIcon}>{isRtl ? "→" : "←"}</Text>
        </TouchableOpacity>
        <Text style={styles.title}>🚪 {t.roomTitle}</Text>
      </View>
      <Text style={[styles.muted, rtl]}>{t.roomIntro}</Text>

      <View style={styles.preview}>
        <RoomStyleCard theme={theme} greeting={greeting.trim() || null} host={username} />
      </View>

      <Text style={[styles.section, rtl]}>{t.roomTheme}</Text>
      <View style={[styles.chips, flexRow(isRtl)]}>
        {FRAMES.map((f) => (
          <TouchableOpacity key={f.id} style={[styles.chip, theme === f.id && styles.chipOn]} onPress={() => setTheme(f.id)} activeOpacity={0.8}
            accessibilityRole="radio" accessibilityState={{ selected: theme === f.id }}>
            <View style={[styles.swatch, { backgroundColor: f.colors[0] }]} />
            <Text style={[styles.chipTxt, theme === f.id && styles.chipTxtOn]}>{f.names[langKey]}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <Text style={[styles.section, rtl]}>{t.roomGreeting}</Text>
      <TextInput
        value={greeting}
        onChangeText={(v) => setGreeting(v.slice(0, 80))}
        placeholder={t.roomGreetingPlaceholder}
        placeholderTextColor={Colors.muted}
        style={[styles.input, rtl]}
        maxLength={80}
      />

      {!!note && <Text style={[styles.note, rtl]}>{note}</Text>}

      {plus ? (
        <TouchableOpacity style={[styles.primary, busy && styles.disabled]} onPress={save} disabled={busy} activeOpacity={0.85}>
          {busy ? <ActivityIndicator color={TextOnGold} /> : <Text style={styles.primaryTxt}>{t.save_}</Text>}
        </TouchableOpacity>
      ) : (
        <>
          <Text style={[styles.muted, styles.centerTxt]}>🔒 {t.lockedHint}</Text>
          {PLUS_ENABLED && (
            <TouchableOpacity style={styles.primary} onPress={() => router.push({ pathname: "/plus", params: { source: "room" } })} activeOpacity={0.85}>
              <Text style={styles.primaryTxt}>👑 {t.cta}</Text>
            </TouchableOpacity>
          )}
        </>
      )}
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
  muted: { ...Typography.caption, color: Colors.muted },
  centerTxt: { textAlign: "center" },
  preview: { paddingVertical: Spacing.lg, backgroundColor: Colors.surface, borderRadius: 28, borderWidth: 1, borderColor: Colors.border },
  section: { ...Typography.body, color: Colors.sub, fontWeight: "800", marginTop: Spacing.sm },
  chips: { flexWrap: "wrap", gap: 8 },
  chip: { flexDirection: "row", alignItems: "center", gap: 6, borderRadius: BorderRadius.full, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface, paddingHorizontal: 12, paddingVertical: 8 },
  chipOn: { borderColor: Colors.gold, backgroundColor: Colors.goldDim },
  chipTxt: { color: Colors.text, fontWeight: "700", fontSize: 13 },
  chipTxtOn: { color: Colors.gold },
  swatch: { width: 14, height: 14, borderRadius: 7 },
  input: { backgroundColor: Colors.well, borderRadius: BorderRadius.lg, borderWidth: 1, borderColor: Colors.border, color: Colors.text, paddingHorizontal: Spacing.md, paddingVertical: 12, fontSize: 16 },
  note: { ...Typography.caption, color: Colors.gold, fontWeight: "700" },
  primary: { backgroundColor: Colors.gold, borderRadius: BorderRadius.full, paddingVertical: 14, alignItems: "center", marginTop: Spacing.sm },
  primaryTxt: { color: TextOnGold, fontWeight: "900", fontSize: 16 },
  disabled: { opacity: 0.5 },
  rtl: { textAlign: "right", writingDirection: "rtl" },
});
