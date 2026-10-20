// components/TimerToggle.tsx
// Lobby switch "😌 Ohne Zeitdruck" ⇄ "⏱ Mit Zeitdruck · 45 s" — relaxed is
// the default for every new room (rooms.timer_seconds null). The host taps
// to switch (room-actions' set_room_timer, lobby only); everyone else sees
// the room's current setting as a quiet line. On a server without the
// feature the host gets a short note and the room simply stays relaxed.
import React, { useState } from "react";
import { View, Text, TouchableOpacity, StyleSheet, ActivityIndicator } from "react-native";
import * as Haptics from "expo-haptics";
import { Colors, Spacing, Typography, BorderRadius } from "../constants/design";
import { safeImpact } from "../lib/haptics";
import { showAlert } from "../lib/alert";
import { rooms as roomsApi } from "../lib/supabase";
import { DEFAULT_TIMER_SECONDS, roomTimerSeconds } from "../lib/partyFlow";
import { useRoomStore, type Room } from "../store";
import type { Translations } from "../lib/i18n";

interface Props {
  room: Room;
  isHost: boolean;
  isRtl: boolean;
  t: Translations["partyFlow"];
  accentColor: string;
}

export function TimerToggle({ room, isHost, isRtl, t, accentColor }: Props) {
  const [busy, setBusy] = useState(false);
  const seconds = roomTimerSeconds(room);

  if (!isHost) {
    return <Text style={[styles.info, isRtl && styles.rtl]}>{t.timerInfo(seconds)}</Text>;
  }

  const toggle = async () => {
    if (busy) return;
    safeImpact(Haptics.ImpactFeedbackStyle.Light);
    setBusy(true);
    try {
      const updated = await roomsApi.setRoomTimer(room.id, seconds ? null : DEFAULT_TIMER_SECONDS);
      const current = useRoomStore.getState().room;
      if (updated && current?.id === room.id) {
        useRoomStore.getState().setRoom({ ...current, ...(updated as Partial<Room>) } as Room);
      }
    } catch (err) {
      const reason = (err as { reason?: string } | null)?.reason;
      const msg = err instanceof Error ? err.message : "";
      if (reason === "timer_unavailable" || /unknown action/i.test(msg)) showAlert("", t.timerUnavailable);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.wrap}>
      <TouchableOpacity onPress={toggle} disabled={busy} activeOpacity={0.85}>
        <View
          style={[
            styles.pill,
            seconds
              ? { backgroundColor: accentColor + "22", borderColor: accentColor }
              : { backgroundColor: Colors.surface, borderColor: Colors.border },
          ]}
        >
          {busy ? (
            <ActivityIndicator color={accentColor} />
          ) : (
            <Text style={[styles.pillTxt, seconds ? { color: accentColor } : null]}>
              {seconds ? t.timerOn(seconds) : t.timerOff}
            </Text>
          )}
        </View>
      </TouchableOpacity>
      <Text style={[styles.hint, isRtl && styles.rtl]}>{t.timerHostHint}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: "center", gap: 4, marginBottom: Spacing.md },
  rtl: { textAlign: "right", writingDirection: "rtl" },
  pill: {
    borderWidth: 1.5, borderRadius: BorderRadius.full, paddingVertical: 8, paddingHorizontal: Spacing.lg,
    minWidth: 200, alignItems: "center", justifyContent: "center",
  },
  pillTxt: { ...Typography.button, color: Colors.text },
  hint: { ...Typography.label, color: Colors.muted },
  info: { ...Typography.caption, color: Colors.sub, textAlign: "center", marginBottom: Spacing.md },
});
