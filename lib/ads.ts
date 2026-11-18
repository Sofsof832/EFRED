// lib/ads.ts
// Thin wrapper around Google AdMob (react-native-google-mobile-ads). Like
// lib/purchases.ts the package is optional: until it is installed, the
// AdMob app ids are in app.json and EXPO_PUBLIC_ADS_ENABLED=1 is set,
// nothing here does anything (docs/PLUS_SETUP.md). No ads on web, and
// never for Plus members — callers pass `plus`.
//
// Formats used:
//   interstitial  after a finished game, capped (lib/plus.ts INTERSTITIAL)
//   rewarded      only when the player taps "watch a video" themselves
//   banner        components/AdBanner.tsx
// Consent: Google's UMP form is shown where required (EEA/UK) before the
// first ad request; if the player may not be asked for ads, none are loaded.
// Content rating is capped at "T" (teen).
import { Platform } from "react-native";
import { ADS_ENABLED, afterInterstitial, dayKey, shouldShowInterstitial, type InterstitialState } from "./plus";

let GMA: any = null;
let looked = false;
function sdk(): any {
  if (looked) return GMA;
  looked = true;
  if (!ADS_ENABLED || Platform.OS === "web") return null;
  try {
    GMA = require("react-native-google-mobile-ads") ?? null;
  } catch {
    GMA = null;
  }
  return GMA;
}

type Slot = "interstitial" | "rewarded" | "banner";
function unitId(slot: Slot): string | null {
  const G = sdk();
  if (!G) return null;
  if (__DEV__) {
    // Google's public test units — never real ads in development.
    return slot === "interstitial" ? G.TestIds.INTERSTITIAL : slot === "rewarded" ? G.TestIds.REWARDED : G.TestIds.ADAPTIVE_BANNER;
  }
  const ios = Platform.OS === "ios";
  const id =
    slot === "interstitial" ? (ios ? process.env.EXPO_PUBLIC_ADMOB_INTERSTITIAL_IOS : process.env.EXPO_PUBLIC_ADMOB_INTERSTITIAL_ANDROID)
    : slot === "rewarded" ? (ios ? process.env.EXPO_PUBLIC_ADMOB_REWARDED_IOS : process.env.EXPO_PUBLIC_ADMOB_REWARDED_ANDROID)
    : (ios ? process.env.EXPO_PUBLIC_ADMOB_BANNER_IOS : process.env.EXPO_PUBLIC_ADMOB_BANNER_ANDROID);
  return id && id.startsWith("ca-app-pub-") ? id : null;
}

let ready: Promise<boolean> | null = null;
let state: InterstitialState = { appStartedAt: Date.now(), lastShownAt: null, shownToday: 0, day: dayKey(Date.now()) };
let interstitial: any = null;
let interstitialLoaded = false;

// Idempotent. Resolves true when ads may be requested.
export function initAds(): Promise<boolean> {
  const G = sdk();
  if (!G) return Promise.resolve(false);
  ready ??= (async () => {
    try {
      try {
        await G.AdsConsent.requestInfoUpdate();
        await G.AdsConsent.loadAndShowConsentFormIfRequired();
      } catch { /* consent service unreachable: decided by canRequestAds below */ }
      const info = await G.AdsConsent.getConsentInfo().catch(() => null);
      if (info && info.canRequestAds === false) return false;
      await G.default().setRequestConfiguration({ maxAdContentRating: G.MaxAdContentRating.T });
      await G.default().initialize();
      preloadInterstitial();
      return true;
    } catch {
      return false;
    }
  })();
  return ready;
}

function preloadInterstitial(): void {
  const G = sdk();
  const id = unitId("interstitial");
  if (!G || !id) return;
  try {
    interstitialLoaded = false;
    interstitial = G.InterstitialAd.createForAdRequest(id);
    interstitial.addAdEventListener(G.AdEventType.LOADED, () => { interstitialLoaded = true; });
    interstitial.addAdEventListener(G.AdEventType.ERROR, () => { interstitialLoaded = false; });
    interstitial.load();
  } catch {
    interstitial = null;
  }
}

// After a finished game. Resolves when the ad is closed (or right away
// when none is due/loaded) — true if one was shown.
export async function maybeShowInterstitial(plus: boolean): Promise<boolean> {
  const G = sdk();
  if (!G || plus) return false;
  if (!(await initAds())) return false;
  const now = Date.now();
  if (!shouldShowInterstitial(state, now, { adsEnabled: true, plus })) return false;
  if (!interstitial || !interstitialLoaded) { if (!interstitial) preloadInterstitial(); return false; }
  const ad = interstitial;
  return new Promise<boolean>((resolve) => {
    let done = false;
    const finish = (shown: boolean) => {
      if (done) return;
      done = true;
      if (shown) state = afterInterstitial(state, Date.now());
      preloadInterstitial();
      resolve(shown);
    };
    try {
      ad.addAdEventListener(G.AdEventType.CLOSED, () => finish(true));
      ad.addAdEventListener(G.AdEventType.ERROR, () => finish(false));
      ad.show();
    } catch {
      finish(false);
    }
  });
}

export function rewardedAvailable(): boolean {
  return !!sdk() && !!unitId("rewarded");
}

// The player asked for it. "earned" only if the video was watched to the end.
export async function showRewarded(): Promise<"earned" | "dismissed" | "unavailable"> {
  const G = sdk();
  const id = unitId("rewarded");
  if (!G || !id || !(await initAds())) return "unavailable";
  return new Promise((resolve) => {
    let earned = false;
    let done = false;
    const finish = (r: "earned" | "dismissed" | "unavailable") => { if (!done) { done = true; clearTimeout(timer); resolve(r); } };
    const timer = setTimeout(() => finish("unavailable"), 12000);
    try {
      const ad = G.RewardedAd.createForAdRequest(id);
      ad.addAdEventListener(G.RewardedAdEventType.LOADED, () => { clearTimeout(timer); ad.show().catch(() => finish("unavailable")); });
      ad.addAdEventListener(G.RewardedAdEventType.EARNED_REWARD, () => { earned = true; });
      ad.addAdEventListener(G.AdEventType.CLOSED, () => finish(earned ? "earned" : "dismissed"));
      ad.addAdEventListener(G.AdEventType.ERROR, () => finish("unavailable"));
      ad.load();
    } catch {
      finish("unavailable");
    }
  });
}

// For components/AdBanner.tsx: the SDK's banner component + what it needs.
export function bannerParts(): { BannerAd: any; size: string; unitId: string } | null {
  const G = sdk();
  const id = unitId("banner");
  if (!G || !id) return null;
  return { BannerAd: G.BannerAd, size: G.BannerAdSize.ANCHORED_ADAPTIVE_BANNER, unitId: id };
}
