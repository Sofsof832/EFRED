// components/ActionMenu.tsx
// The "⋯" button + bottom sheet used on answer cards (Report / Block user)
// and on the player profile (Block / Unblock). Plain RN Modal — no new
// dependency. Each action closes the sheet first, then runs.
import React, { useState } from "react";
import { View, Text, TouchableOpacity, Modal, StyleSheet } from "react-native";
import { Colors, Spacing, Typography, BorderRadius } from "../constants/design";

export interface ActionMenuItem {
  key: string;
  label: string;
  destructive?: boolean;
  onPress: () => void;
}

interface ActionMenuProps {
  items: ActionMenuItem[];
  accessibilityLabel: string;
  cancelLabel: string;
  isRtl?: boolean;
  // Small inline variant for answer cards; default fits a header.
  compact?: boolean;
}

export function ActionMenu({ items, accessibilityLabel, cancelLabel, isRtl, compact }: ActionMenuProps) {
  const [open, setOpen] = useState(false);
  if (items.length === 0) return null;

  return (
    <>
      <TouchableOpacity
        onPress={() => setOpen(true)}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        style={compact ? styles.triggerCompact : styles.trigger}
      >
        <Text style={compact ? styles.triggerTxtCompact : styles.triggerTxt}>⋯</Text>
      </TouchableOpacity>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <TouchableOpacity style={styles.overlay} activeOpacity={1} onPress={() => setOpen(false)}>
          <View style={styles.sheet}>
            {items.map((item) => (
              <TouchableOpacity
                key={item.key}
                style={styles.item}
                activeOpacity={0.75}
                accessibilityRole="button"
                onPress={() => {
                  setOpen(false);
                  // after the sheet is gone, so a follow-up dialog isn't
                  // stacked on top of a closing modal
                  setTimeout(item.onPress, 250);
                }}
              >
                <Text style={[styles.itemTxt, item.destructive && styles.itemTxtDestructive, isRtl && styles.rtl]}>
                  {item.label}
                </Text>
              </TouchableOpacity>
            ))}
            <TouchableOpacity style={[styles.item, styles.cancel]} activeOpacity={0.75} onPress={() => setOpen(false)}>
              <Text style={[styles.itemTxt, styles.cancelTxt]}>{cancelLabel}</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  trigger: {
    width: 36, height: 36, borderRadius: 18, backgroundColor: Colors.surface,
    borderWidth: 1, borderColor: Colors.border, alignItems: "center", justifyContent: "center",
  },
  triggerTxt: { fontSize: 18, color: Colors.text, fontWeight: "800", marginTop: -4 },
  triggerCompact: { paddingHorizontal: 6, minHeight: 28, justifyContent: "center" },
  triggerTxtCompact: { fontSize: 16, color: Colors.muted, fontWeight: "800" },
  overlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "flex-end", padding: Spacing.md },
  sheet: {
    backgroundColor: Colors.bg, borderRadius: BorderRadius.xl, borderWidth: 1, borderColor: Colors.border,
    overflow: "hidden", marginBottom: Spacing.lg,
  },
  item: { minHeight: 52, justifyContent: "center", paddingHorizontal: Spacing.lg, borderBottomWidth: 1, borderBottomColor: Colors.border },
  itemTxt: { ...Typography.body, color: Colors.text, fontWeight: "700", textAlign: "center" },
  itemTxtDestructive: { color: Colors.red },
  cancel: { borderBottomWidth: 0 },
  cancelTxt: { color: Colors.muted },
  rtl: { writingDirection: "rtl" },
});
