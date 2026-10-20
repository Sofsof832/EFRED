// components/HostRescueBanner.tsx
// "Die Spielleitung ist weg — 👑 Spielleitung übernehmen". Shown to the
// other signed-in players of a room whose host has stopped checking in
// (lib/partyFlow.ts hostLooksGone — same thresholds room-actions'
// claim_host enforces). One tap makes this player the host; every
// client's useRoomStore.setRoom then flips its host controls by itself
// from the new rooms.host_id. Renders nothing otherwise — including on a
// database without room_presence (presence stays null).
import React, { useState } from "react";
import { View, Text, TouchableOpacity, StyleSheet, ActivityIndicator } from "react-native";
import * as Haptics from "expo-haptics";
import { Colors, Spacing, Typography, BorderRadius, TextOnGold } from "../constants/design";
import { flexRow } from "../lib/rtl";
import { safeNotification } from "../lib/haptics";
import { showAlert } from "../lib/alert";
import { rooms as roomsApi } from "../lib/supabase";
import { hostLooksGone, type PresenceMap } from "../lib/partyFlow";
import { useRoomStore, type Room } from "../store";
import type { Translations } from "../lib/i18n";

interface Props {
  room: Room | null;
  myUserId: string | null;
  presence: PresenceMap | null;
  hostName: string;
  isRtl: boolean;
  t: Translations["partyFlow"];
  onClaimed?: () => void;
}

export function HostRescueBanner({ room, myUserId, presence, hostName, isRtl, t, onClaimed }: Props) {
  const [busy, setBusy] = useState(false);
  const [dismissedFor, setDismissedFor] = useState<string | null>(null);

  const gone = hostLooksGone({ hostId: room?.host_id, myUserId, presence, roomPhase: room?.phase });
  // A refused claim ("host is still here") hides the banner until the
  // presence data next changes — not forever.
  const presenceStamp = room?.host_id ? String(presence?.get(room.host_id) ?? "") : "";
  if (!room || !gone || dismissedFor === `${room.id}:${room.host_id}:${presenceStamp}`) return null;

  const claim = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const { room: updated } = await roomsApi.claimHost(room.id);
      const current = useRoomStore.getState().room;
      if (updated && current?.id === room.id) {
        useRoomStore.getState().setRoom({ ...current, ...(updated as Partial<Room>) } as Room);
      }
      safeNotification(Haptics.NotificationFeedbackType.Success);
      showAlert(t.claimHostDone);
      onClaimed?.();
    } catch (err) {
      const reason = (err as { reason?: string } | null)?.reason;
      if (reason === "host_present" || reason === "already_claimed") {
        setDismissedFor(`${room.id}:${room.host_id}:${presenceStamp}`);
        showAlert(t.claimHostTooEarly);
      } else {
        showAlert(t.claimHostFailed);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.banner}>
      <Text style={[styles.title, isRtl && styles.rtl]}>{t.hostGoneTitle}</Text>
      <Text style={[styles.msg, isRtl && styles.rtl]}>{t.hostGoneMsg(hostName)}</Text>
      <TouchableOpacity onPress={claim} disabled={busy} activeOpacity={0.85}>
        <View style={[styles.btn, flexRow(isRtl)]}>
          {busy ? <ActivityIndicator color={TextOnGold} /> : <Text style={styles.btnTxt}>{t.claimHostBtn}</Text>}
        </View>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    backgroundColor: Colors.goldDim, borderColor: Colors.gold + "88", borderWidth: 1.5,
    borderRadius: BorderRadius.lg, padding: Spacing.md, marginBottom: Spacing.md, gap: Spacing.xs,
    alignItems: "center",
  },
  rtl: { textAlign: "right", writingDirection: "rtl" },
  title: { ...Typography.h3, color: Colors.gold, textAlign: "center" },
  msg: { ...Typography.caption, color: Colors.sub, textAlign: "center" },
  btn: {
    marginTop: Spacing.xs, backgroundColor: Colors.gold, borderRadius: BorderRadius.full,
    paddingVertical: 10, paddingHorizontal: Spacing.lg, alignItems: "center", justifyContent: "center", minWidth: 220,
  },
  btnTxt: { ...Typography.button, color: TextOnGold, fontWeight: "800" },
});
