// components/RoomStyleBanner.tsx
// Lobby banner for rooms hosted by a Plus member (Raum-Design): the
// host's colour and greeting, for everyone in the room. Renders nothing
// for other rooms (get_room_style returns null) — so lobbies of non-members
// look exactly as before.
import React, { useEffect, useState } from "react";
import { Text, StyleSheet } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Spacing, BorderRadius } from "../constants/design";
import { frameById, FRAMES } from "../lib/plus";
import { plus as plusApi } from "../lib/supabase";
import { translations } from "../lib/i18n";
import { useLangStore } from "../store";

export function RoomStyleCard({ theme, greeting, host }: { theme: string; greeting: string | null; host: string }) {
  const { lang } = useLangStore();
  const t = translations[lang].plus;
  const frame = frameById(theme) ?? FRAMES[0];
  return (
    <LinearGradient colors={frame.colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.card}>
      <Text style={styles.title} numberOfLines={1}>{t.roomPreviewTitle(host)}</Text>
      {!!greeting && <Text style={styles.greeting}>{greeting}</Text>}
    </LinearGradient>
  );
}

export function RoomStyleBanner({ code }: { code: string | null | undefined }) {
  const [style, setStyle] = useState<{ theme: string; greeting: string | null; host: string | null } | null>(null);
  useEffect(() => {
    let cancelled = false;
    setStyle(null);
    if (!code) return;
    plusApi.roomStyle(code).then((s) => { if (!cancelled) setStyle(s); });
    return () => { cancelled = true; };
  }, [code]);
  if (!style?.host) return null;
  return <RoomStyleCard theme={style.theme} greeting={style.greeting} host={style.host} />;
}

const styles = StyleSheet.create({
  card: { borderRadius: BorderRadius.xl, paddingVertical: Spacing.sm, paddingHorizontal: Spacing.md, marginHorizontal: Spacing.md, marginBottom: Spacing.sm, gap: 2, alignItems: "center" },
  title: { color: "#2A1A00", fontWeight: "900", fontSize: 15 },
  greeting: { color: "#2A1A00", fontWeight: "700", fontSize: 14, textAlign: "center" },
});
