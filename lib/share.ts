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

// react-native-view-shot's capture() waits for the wrapped view's first
// onLayout before ever calling the native capture (see its source) — but
// if its internal `root` view ref is ever null at that point (e.g. the
// offscreen ShareCard un/re-mounted around the same tap), it resolves
// capture() to a promise that never settles, not one that rejects
// (`neverEndingPromise` in react-native-view-shot). Without a bound here
// that leaves callers awaiting forever: no image, no error, no `finally`
// — from the user's side, indistinguishable from the button doing
// nothing. Racing against a timeout turns that hang into an actual
// rejection so callers' catch/finally still run.
const CAPTURE_TIMEOUT_MS = 8000;

export async function captureAndShare(ref: RefObject<ViewShot>, dialogTitle: string): Promise<void> {
  const uri = await Promise.race([
    ref.current?.capture?.(),
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("ShareCard capture timed out")), CAPTURE_TIMEOUT_MS)
    ),
  ]);
  if (!uri) throw new Error("ShareCard capture returned no image");

  const available = await Sharing.isAvailableAsync();
  if (!available) throw new Error("Sharing is not available on this device");

  await Sharing.shareAsync(uri, { mimeType: "image/png", dialogTitle, UTI: "public.png" });
}
