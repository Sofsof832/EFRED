// components/WaitingOn.tsx
// "Wartet noch auf …" — who the current phase is still waiting for, shown
// under the player's own "submitted" state in every Party mode. Fed by
// lib/partyFlow.ts waitingOn() over get_round_progress + get_room_presence
// (lib/useRoomLive.ts); renders nothing when that data isn't available
// (older database) so the screen looks exactly as before.
//
// Optional host action ("Nicht mehr warten — weiter"): the escape hatch
// for a straggler — always offered to the host in relaxed rooms, so a
// round can never hang on one person.
import React from "react";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import { Colors, Spacing, Typography, BorderRadius } from "../constants/design";
import { flexRow } from "../lib/rtl";
import { Avatar } from "./Avatar";
import type { Translations } from "../lib/i18n";
import type { WaitingResult } from "../lib/partyFlow";

export interface WaitingOnPlayer { userId: string; name: string; avatarUrl: string | null }

interface Props {
  isRtl: boolean;
  t: Translations["partyFlow"];
  players: WaitingOnPlayer[];
  result: WaitingResult | null;
  accentColor: string;
  hostAction?: { label: string; onPress: () => void; disabled?: boolean } | null;
}

export function WaitingOn({ isRtl, t, players, result, accentColor, hostAction }: Props) {
  if (!result && !hostAction) return null;
  const byId = new Map(players.map((p) => [p.userId, p]));
  const total = result ? result.waiting.length + result.away.length + result.finished.length : 0;

  return (
    <View style={styles.wrap}>
      {result && (
        result.allDone ? (
          <View style={[styles.doneRow, flexRow(isRtl), { borderColor: Colors.green + "55" }]}>
            <Text style={[styles.doneTxt, isRtl && styles.rtl]}>{t.allDone}</Text>
          </View>
        ) : (
          <>
            <View style={[styles.headRow, flexRow(isRtl)]}>
              <Text style={[styles.title, isRtl && styles.rtl]}>{t.waitingTitle}</Text>
              {total > 0 && (
                <Text style={[styles.count, { color: accentColor }]}>{t.doneCount(result.finished.length, total)}</Text>
              )}
            </View>
            <View style={[styles.chips, flexRow(isRtl)]}>
              {result.waiting.map((id) => {
                const p = byId.get(id);
                return (
                  <View key={id} style={[styles.chip, flexRow(isRtl), { borderColor: accentColor + "66" }]}>
                    <Avatar uri={p?.avatarUrl ?? null} label={p?.name ?? "?"} size={20} />
                    <Text style={styles.chipTxt} numberOfLines={1}>{p?.name ?? "?"}</Text>
                  </View>
                );
              })}
              {result.away.map((id) => {
                const p = byId.get(id);
                return (
                  <View key={id} style={[styles.chip, styles.chipAway, flexRow(isRtl)]}>
                    <Avatar uri={p?.avatarUrl ?? null} label={p?.name ?? "?"} size={20} />
                    <Text style={[styles.chipTxt, styles.chipTxtAway]} numberOfLines={1}>
                      {p?.name ?? "?"} · {t.awayLabel}
                    </Text>
                  </View>
                );
              })}
            </View>
          </>
        )
      )}
      {hostAction && (
        <TouchableOpacity onPress={hostAction.onPress} disabled={hostAction.disabled} activeOpacity={0.85}>
          <View style={[styles.hostBtn, { borderColor: accentColor }, hostAction.disabled && styles.hostBtnOff]}>
            <Text style={[styles.hostBtnTxt, { color: accentColor }]}>👑 {hostAction.label}</Text>
          </View>
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignSelf: "stretch", alignItems: "center", gap: Spacing.sm, marginTop: Spacing.sm },
  rtl: { textAlign: "right", writingDirection: "rtl" },
  headRow: { alignItems: "center", gap: Spacing.sm },
  title: { ...Typography.label, color: Colors.muted, textTransform: "uppercase", letterSpacing: 0.6 },
  count: { ...Typography.label, fontWeight: "700" },
  chips: { flexWrap: "wrap", justifyContent: "center", gap: Spacing.xs },
  chip: {
    alignItems: "center", gap: 6, borderWidth: 1, borderRadius: BorderRadius.full,
    paddingVertical: 4, paddingHorizontal: Spacing.sm, backgroundColor: Colors.surface,
    maxWidth: 180,
  },
  chipAway: { borderColor: Colors.border, opacity: 0.6 },
  chipTxt: { ...Typography.caption, color: Colors.text, fontWeight: "600", flexShrink: 1 },
  chipTxtAway: { color: Colors.muted },
  doneRow: {
    alignItems: "center", justifyContent: "center", borderWidth: 1, borderRadius: BorderRadius.full,
    paddingVertical: 6, paddingHorizontal: Spacing.md, backgroundColor: Colors.greenDim,
  },
  doneTxt: { ...Typography.caption, color: Colors.green, fontWeight: "700" },
  hostBtn: {
    marginTop: Spacing.xs, borderWidth: 1.5, borderRadius: BorderRadius.full,
    paddingVertical: 8, paddingHorizontal: Spacing.lg,
  },
  hostBtnOff: { opacity: 0.4 },
  hostBtnTxt: { ...Typography.button, fontWeight: "700" },
});
