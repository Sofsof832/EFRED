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
import { Share } from "react-native";
import type ViewShot from "react-native-view-shot";
import { trackEvent } from "./analytics";
import { answerUrl, playerUrl } from "./links";

// The link printed on a shared card / appended to a text share: the
// player's way back into EFRED. Since the product analysis (Baustein 1)
// this is an https address on efred.app (lib/links.ts) instead of the
// efred:// scheme — an efred:// link did nothing for anyone without the
// app installed. With the app installed the same address opens the app
// (universal/app links); without it, the web build shows the content.
export function answerDeepLink(answerId: string): string {
  return answerUrl(answerId);
}

// DailySummaryShareCard has no single answer id (it's 3 Q&A pairs in one
// image) — the player's own profile is the closest existing "shareable
// identifier" for that case (same public, no-account-needed read as
// /answer/[id] — see app/player/[id].tsx).
export function profileDeepLink(userId: string): string {
  return playerUrl(userId);
}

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
export const CAPTURE_TIMEOUT_MS = 8000;
// DailySummaryShareCard (the "share all 3" composite) is a visibly
// heavier off-screen view than any single ShareCard — three stacked
// quote blocks, a gradient, and a companion image, at a taller capture
// resolution — so it can take meaningfully longer to paint and capture,
// especially on a slower device. Callers sharing that card should pass
// this instead of the default above.
export const CAPTURE_TIMEOUT_MS_SUMMARY = 15000;

// Phase 6 P0 — analytics context a caller can optionally supply, since
// captureAndShare() itself has no idea what's mounted under `ref` (that's
// entirely the caller's ShareCard/DailySummaryShareCard/
// CoupleCompatibilityShareCard choice). Both fields are best-effort: a
// caller passes whatever it already has in scope, nothing is fetched or
// threaded through new plumbing to populate them (e.g. Party/Couple's
// win/compatibility shares have no single answer_id readily at hand, so
// they only pass `source`).
export interface ShareAnalyticsContext {
  answerId?: string;
  source?: string;
}

export async function captureAndShare(
  ref: RefObject<ViewShot>,
  dialogTitle: string,
  timeoutMs: number = CAPTURE_TIMEOUT_MS,
  context: ShareAnalyticsContext = {}
): Promise<void> {
  const uri = await Promise.race([
    ref.current?.capture?.(),
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("ShareCard capture timed out")), timeoutMs)
    ),
  ]);
  if (!uri) throw new Error("ShareCard capture returned no image");

  const available = await Sharing.isAvailableAsync();
  if (!available) throw new Error("Sharing is not available on this device");

  await Sharing.shareAsync(uri, { mimeType: "image/png", dialogTitle, UTI: "public.png" });

  // Fires once the OS has accepted the share hand-off — not once the
  // user picks a destination app: expo-sharing/the underlying native
  // share sheet doesn't reliably report "completed vs. dismissed" the
  // same way across iOS and Android, so "reached the OS share sheet
  // without erroring" is the one boundary this can measure consistently.
  // Fire-and-forget (trackEvent never throws), and deliberately only on
  // this success path — a failed capture/share (see the catch blocks in
  // every caller) never reaches here, so it never fires a misleading
  // share_created for a share that didn't actually happen.
  void trackEvent("share_created", {
    answer_id: context.answerId,
    source: context.source,
  });
}

// Party-room invite (the "Einladen" button in every multiplayer lobby) — a
// plain text message through react-native's Share sheet, now measured
// (Baustein 2: which invites go out, per mode). action is what the OS
// reports: iOS tells "sharedAction" from "dismissedAction", Android always
// reports "sharedAction" once the sheet opened.
export async function shareRoomInvite(message: string, mode: string, roomId: string): Promise<void> {
  const result = await Share.share({ message });
  void trackEvent("room_invite_shared", { mode, room_id: roomId, action: result.action });
}
