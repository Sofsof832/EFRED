// lib/share.ts
// Shared "capture the offscreen ShareCard and open the native share
// sheet" flow for Home/Heute (own answer) and Party (winning answer).
// react-native-view-shot's ViewShot.capture() renders whatever is
// currently mounted under the ref to a PNG file; expo-sharing then hands
// that file to the OS share sheet (WhatsApp, Instagram, etc). Both
// callers keep their ShareCard mounted off-screen (position: absolute,
// far outside the viewport) for the whole results phase rather than
// mounting it just-in-time on tap — capturing a view the instant it
// mounts risks grabbing a blank frame before the first paint completes.
import type { RefObject } from "react";
import * as Sharing from "expo-sharing";
import type ViewShot from "react-native-view-shot";

export async function captureAndShare(ref: RefObject<ViewShot>, dialogTitle: string): Promise<void> {
  const uri = await ref.current?.capture?.();
  if (!uri) throw new Error("ShareCard capture returned no image");

  const available = await Sharing.isAvailableAsync();
  if (!available) throw new Error("Sharing is not available on this device");

  await Sharing.shareAsync(uri, { mimeType: "image/png", dialogTitle, UTI: "public.png" });
}
