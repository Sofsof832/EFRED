import React from "react";
import { View, Text, Image, StyleSheet, PixelRatio } from "react-native";
import { Colors } from "../constants/design";

// Rewrites a Supabase Storage object URL to the /render/image/ endpoint so
// the fetched image is pre-sized to roughly what's actually displayed,
// instead of decoding whatever pixel dimensions the upload happened to
// store (see PERFORMANCE_AUDIT.md §3.4). This is read-side, so it covers
// every avatar_url already in the database, not just newly-uploaded ones —
// auth.uploadAvatar (lib/supabase.ts) resizes new uploads to 512px before
// they ever reach Storage, but existing rows predate that fix and this is
// the only thing that helps them. Falls back to the plain uri untouched if
// it doesn't match our own Storage object URL shape — every avatar_url in
// this app is written by that one function and always does match, but a
// silent fallback is cheap insurance against a malformed value breaking
// display instead of just not being resized.
const OBJECT_PATH = "/storage/v1/object/public/";
const RENDER_PATH = "/storage/v1/render/image/public/";

function sizedUri(uri: string, size: number): string {
  const idx = uri.indexOf(OBJECT_PATH);
  if (idx === -1) return uri;
  const px = Math.round(size * PixelRatio.get());
  const rendered = uri.slice(0, idx) + RENDER_PATH + uri.slice(idx + OBJECT_PATH.length);
  const sep = rendered.includes("?") ? "&" : "?";
  return `${rendered}${sep}width=${px}&height=${px}&resize=cover`;
}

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
    return <Image source={{ uri: sizedUri(uri, size) }} style={[styles.circle, dim]} onError={() => setFailed(true)} />;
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
