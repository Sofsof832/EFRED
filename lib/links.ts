// lib/links.ts
// Public web links for everything a player shares (Baustein 1 + 7 of the
// product analysis: "Links, die ohne App funktionieren" and "Mitspielen im
// Browser").
//
// One https address per thing, on the app's own domain:
//   https://efred.app/answer/<id>   an answer          (app/answer/[id].tsx)
//   https://efred.app/player/<id>   a profile          (app/player/[id].tsx)
//   https://efred.app/join/<CODE>   a party room       (app/join/[code].tsx)
//   https://efred.app/stage/<CODE>  a creator stage    (app/stage/[code].tsx)
//
// Same paths as the expo-router screens, so one link works three ways:
//   - app installed + universal/app links set up -> opens in the app
//     (app.json ios.associatedDomains / android.intentFilters,
//     public/.well-known/*)
//   - no app -> the web build of EFRED hosted on the same domain opens the
//     same screen in the browser; a room can be played there as a guest
//   - old efred:// links keep working (app.json "scheme").
//
// EXPO_PUBLIC_WEB_ORIGIN overrides the domain for a staging host; it is not
// a secret (EXPO_PUBLIC_ values are bundled into the app).
export const WEB_ORIGIN: string = (process.env.EXPO_PUBLIC_WEB_ORIGIN || "https://efred.app").replace(/\/+$/, "");

// Shown without "https://" where a link is printed on an image (share
// cards) — shorter and still recognised as a web address by people reading it.
export function displayLink(url: string): string {
  return url.replace(/^https?:\/\//, "");
}

export function answerUrl(answerId: string): string {
  return `${WEB_ORIGIN}/answer/${encodeURIComponent(answerId)}`;
}

export function playerUrl(userId: string): string {
  return `${WEB_ORIGIN}/player/${encodeURIComponent(userId)}`;
}

// Room codes are 6 characters, upper-case (room-actions create_room).
export function joinUrl(code: string): string {
  return `${WEB_ORIGIN}/join/${encodeURIComponent(code.trim().toUpperCase())}`;
}

export function stageUrl(code: string): string {
  return `${WEB_ORIGIN}/stage/${encodeURIComponent(code.trim().toUpperCase())}`;
}

// Store pages, for the "get the app" banner on the web build. The Play
// Store address follows from the package name; the App Store address only
// exists once the app has an Apple ID (App Store Connect -> App
// Information -> Apple ID). Until EXPO_PUBLIC_APP_STORE_URL is set, the
// banner shows no iPhone button.
export const PLAY_STORE_URL = "https://play.google.com/store/apps/details?id=app.efred.mobile";
export const APP_STORE_URL: string | null = process.env.EXPO_PUBLIC_APP_STORE_URL || null;

// Paths a link from outside can open directly, without the onboarding
// slides first (app/_layout.tsx) — the person came for that content.
export const DEEP_LINK_PREFIXES = ["/answer/", "/player/", "/join/", "/stage/"] as const;

export function isDeepLinkedPath(pathname: string): boolean {
  return DEEP_LINK_PREFIXES.some((p) => pathname.startsWith(p));
}
