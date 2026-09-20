// components/GameHUD.tsx
// Shared top HUD for the five real multiplayer game screens (party, couple,
// whosaidit, impostor, guessme). Pure presentation + events only — no game
// logic, no state machines, no RPCs, no timer computation. Every value it
// renders is a prop the caller already computed; this component only lays
// them out consistently and applies a purely visual 3-tier color treatment
// to an already-ticking `timerSeconds` number.
//
// Layout: LEFT = exit (+ optional small accessory, e.g. the lang switcher).
// CENTER = mode title + room code, with a small phase/status line under it.
// The room code is its own non-shrinking Text — it must never truncate, so
// only the mode title (flexShrink) gives up space when the row is tight.
// RIGHT = one chip: timer when active (with an optional compact "round ·
// players" caption riding along in the same chip, e.g. "45s · 2/5 · 6"),
// else round, else players — whichever the caller passes, so it never
// competes with itself. An optional thin status line can render below the
// main row.
//
// RTL: every multi-child row here uses flexRow(isRtl) (not a hardcoded
// "row") so DOM order — not a manual left/right swap — determines physical
// position, same convention as every screen that renders this. That keeps
// the exit control at the reading "start" (physical right in AR) and the
// right-slot chip at the "end" (physical left in AR), not just a mirrored
// box with the same corners.
//
// Secrecy note (see the P0.5 brief's role/hidden-info constraints): this
// component never derives status/role text from anything — `phaseLabel`
// and `statusLabel` are opaque, pre-resolved strings the caller decides are
// safe to show *this* viewer. GameHUD must stay that way; do not add any
// prop that takes raw room/round data and formats it here. `roundCompact`
// is the one exception worth calling out: it's still caller-supplied and
// opaque (e.g. "2/5"), just a shorter sibling of `roundLabel` for when it
// has to share the chip with the timer.

import React from "react";
import { View, Text, TouchableOpacity, StyleSheet, Animated } from "react-native";
import { Colors, Spacing, Typography, BorderRadius } from "../constants/design";
import { flexRow } from "../lib/rtl";

export interface GameHUDProps {
  isRtl: boolean;
  modeTitle: string;
  roomCode?: string | null;
  phaseLabel?: string;
  statusLabel?: string;

  // RIGHT slot. timerSeconds takes over the chip when set; roundCompact/
  // playersLabel then ride along as a small caption in that same chip
  // (e.g. "45s · 2/5 · 6") instead of being hidden. With no timer, the
  // chip falls back to roundLabel (a full sentence), else playersLabel —
  // unchanged from before.
  timerSeconds?: number;
  timerLowAt?: number;       // default 15 — purely visual amber threshold
  timerCriticalAt?: number;  // default 10 — matches every screen's existing threshold
  timerProgress?: Animated.Value; // optional fill-bar driver (party.tsx only); omit elsewhere
  roundLabel?: string;    // full sentence, shown alone when no timer is active
  roundCompact?: string;  // short form (e.g. "2/5"), shown alongside the timer
  playersLabel?: string;

  onExit?: () => void;
  accentColor?: string;
  accessory?: React.ReactNode; // e.g. the existing lang-switcher pill, unchanged
}

export function GameHUD({
  isRtl,
  modeTitle,
  roomCode,
  phaseLabel,
  statusLabel,
  timerSeconds,
  timerLowAt = 15,
  timerCriticalAt = 10,
  timerProgress,
  roundLabel,
  roundCompact,
  playersLabel,
  onExit,
  accentColor = Colors.accent,
  accessory,
}: GameHUDProps) {
  let timerColor = accentColor;
  let timerDim = accentColor + "22";
  if (timerSeconds != null) {
    if (timerSeconds <= timerCriticalAt) {
      timerColor = Colors.red;
      timerDim = Colors.redDim;
    } else if (timerSeconds <= timerLowAt) {
      timerColor = Colors.amber;
      timerDim = Colors.amberDim;
    }
  }

  const timerCaption = [roundCompact, playersLabel].filter(Boolean).join(" · ");

  return (
    <View style={styles.wrap}>
      <View style={[styles.row, flexRow(isRtl)]}>
        <View style={[styles.leftCluster, flexRow(isRtl)]}>
          {onExit && (
            <TouchableOpacity
              onPress={onExit}
              style={styles.exitBtn}
              activeOpacity={0.7}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Text style={styles.exitTxt}>✕</Text>
            </TouchableOpacity>
          )}
          {accessory}
        </View>

        <View style={styles.center}>
          <View style={[styles.titleRow, flexRow(isRtl)]}>
            <Text style={[styles.title, isRtl && styles.centerRtl]} numberOfLines={1} ellipsizeMode="tail">
              {modeTitle}
            </Text>
            {!!roomCode && (
              <>
                <Text style={styles.titleDot}>·</Text>
                {/* Never truncated: flexShrink:0 + no numberOfLines, so the
                    title above gives up space first (see the header note). */}
                <Text style={styles.roomCode}>{roomCode}</Text>
              </>
            )}
          </View>
          {!!phaseLabel && (
            <Text style={[styles.phase, isRtl && styles.centerRtl]} numberOfLines={1}>{phaseLabel}</Text>
          )}
        </View>

        <View style={styles.right}>
          {timerSeconds != null ? (
            <View style={[styles.chip, flexRow(isRtl), { backgroundColor: timerDim, borderColor: timerColor }]}>
              {timerProgress && (
                <View style={styles.timerTrack}>
                  <Animated.View
                    style={[
                      styles.timerFill,
                      {
                        backgroundColor: timerColor,
                        width: timerProgress.interpolate({ inputRange: [0, 1], outputRange: ["0%", "100%"] }),
                      },
                      isRtl && { transform: [{ scaleX: -1 }] },
                    ]}
                  />
                </View>
              )}
              <Text style={[styles.chipTxt, { color: timerColor }]} numberOfLines={1}>{timerSeconds}s</Text>
              {!!timerCaption && (
                <Text style={[styles.chipCaption, { color: timerColor }]} numberOfLines={1}>{timerCaption}</Text>
              )}
            </View>
          ) : roundLabel ? (
            <View style={[styles.chip, flexRow(isRtl), { backgroundColor: accentColor + "22", borderColor: accentColor }]}>
              <Text style={[styles.chipTxt, { color: accentColor }]} numberOfLines={1}>{roundLabel}</Text>
            </View>
          ) : playersLabel ? (
            <View style={[styles.chip, flexRow(isRtl), { backgroundColor: accentColor + "22", borderColor: accentColor }]}>
              <Text style={[styles.chipTxt, { color: accentColor }]} numberOfLines={1}>{playersLabel}</Text>
            </View>
          ) : null}
        </View>
      </View>

      {!!statusLabel && (
        <Text style={[styles.status, isRtl && styles.centerRtl]} numberOfLines={1}>{statusLabel}</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: Spacing.md },
  row: { alignItems: "center", justifyContent: "space-between" },

  leftCluster: { alignItems: "center", gap: Spacing.xs, flexShrink: 0 },
  exitBtn: { width: 30, height: 30, borderRadius: 15, backgroundColor: Colors.surface, alignItems: "center", justifyContent: "center" },
  exitTxt: { color: Colors.sub, fontSize: 14, fontWeight: "700" },

  center: { flex: 1, minWidth: 0, alignItems: "center", paddingHorizontal: Spacing.xs },
  titleRow: { alignItems: "baseline", gap: 6, maxWidth: "100%" },
  title: { ...Typography.h2, color: Colors.text, flexShrink: 1, minWidth: 0 },
  titleDot: { ...Typography.h2, color: Colors.muted, flexShrink: 0 },
  roomCode: { ...Typography.h2, color: Colors.text, fontWeight: "800", letterSpacing: 1, flexShrink: 0 },
  centerRtl: { writingDirection: "rtl" },
  phase: { ...Typography.label, color: Colors.muted, marginTop: 2 },

  right: { flexShrink: 0, minWidth: 0, alignItems: "flex-end" },
  chip: {
    alignItems: "center", gap: 6,
    borderWidth: 1, borderRadius: BorderRadius.full,
    paddingVertical: 4, paddingHorizontal: 10,
  },
  chipTxt: { ...Typography.caption, fontWeight: "800" },
  chipCaption: { ...Typography.label, fontWeight: "600", opacity: 0.75 },
  timerTrack: { width: 28, height: 4, backgroundColor: Colors.well, borderRadius: BorderRadius.full, overflow: "hidden" },
  timerFill: { height: "100%", borderRadius: BorderRadius.full },

  status: { ...Typography.caption, color: Colors.sub, textAlign: "center", marginTop: Spacing.xs },
});
