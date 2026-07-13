import React from "react";
import { View, Text, Image, StyleSheet } from "react-native";
import { Colors } from "../constants/design";

interface AvatarProps {
  uri?: string | null;
  // Username/display name — only the first character is used, as the
  // fallback shown when there's no photo (or it fails to load).
  label: string;
  size?: number;
}

export function Avatar({ uri, label, size = 40 }: AvatarProps) {
  const [failed, setFailed] = React.useState(false);
  const initial = (label || "?").trim()[0]?.toUpperCase() ?? "?";
  const dim = { width: size, height: size, borderRadius: size / 2 };

  if (uri && !failed) {
    return <Image source={{ uri }} style={[styles.circle, dim]} onError={() => setFailed(true)} />;
  }
  return (
    <View style={[styles.circle, styles.fallback, dim]}>
      <Text style={[styles.initial, { fontSize: size * 0.42 }]}>{initial}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  circle:   { justifyContent: "center", alignItems: "center", overflow: "hidden" },
  fallback: { backgroundColor: Colors.surfaceHigh, borderWidth: 1, borderColor: Colors.border },
  initial:  { fontWeight: "800", color: Colors.text },
});
