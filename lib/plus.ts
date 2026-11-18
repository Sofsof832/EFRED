// lib/plus.ts
// EFRED Plus (subscription) + ads: switches, catalog and pure rules.
// No SDK imports here — lib/purchases.ts and lib/ads.ts talk to the SDKs,
// lib/usePlus.ts holds the state. Tested in lib/__tests__/plus.test.ts.
//
// Switches (EAS env / .env, values "1" to turn on — names only, the keys
// below are PUBLIC app keys, not secrets):
//   EXPO_PUBLIC_PLUS_ENABLED          show the paywall and sell Plus
//   EXPO_PUBLIC_ADS_ENABLED           show ads to non-Plus players
//   EXPO_PUBLIC_REVENUECAT_IOS_KEY    RevenueCat public SDK key (appl_…)
//   EXPO_PUBLIC_REVENUECAT_ANDROID_KEY RevenueCat public SDK key (goog_…)
//   EXPO_PUBLIC_ADMOB_INTERSTITIAL_IOS / _ANDROID   ad unit ids
//   EXPO_PUBLIC_ADMOB_REWARDED_IOS / _ANDROID
//   EXPO_PUBLIC_ADMOB_BANNER_IOS / _ANDROID
// With both switches off (the default) the app behaves exactly as before:
// no paywall entry, no ads, no SDK call.

const on = (v: string | undefined) => v === "1" || v === "true";

export const PLUS_ENABLED = on(process.env.EXPO_PUBLIC_PLUS_ENABLED);
export const ADS_ENABLED = on(process.env.EXPO_PUBLIC_ADS_ENABLED);

// RevenueCat entitlement identifier (create it with this exact name).
export const PLUS_ENTITLEMENT = "plus";

// ── What Plus includes (paywall order) ───────────────────────
export type PlusBenefit = "noAds" | "looks" | "decks" | "streak" | "room" | "stats" | "badge" | "founder";
export const PLUS_BENEFITS: readonly PlusBenefit[] = ["noAds", "looks", "decks", "streak", "room", "stats", "badge", "founder"];

// ── Companion looks ──────────────────────────────────────────
// ids are stored server-side (supabase/sql/efred_plus.sql keeps the same
// allow-list — lib/__tests__/plus.test.ts checks they match).
export interface AuraDef { id: string; color: string; names: { de: string; ar: string; en: string } }
export interface EmblemDef { id: string; icon: string; names: { de: string; ar: string; en: string } }
export interface FrameDef { id: string; colors: [string, string]; names: { de: string; ar: string; en: string } }

export const AURAS: readonly AuraDef[] = [
  { id: "gold",     color: "#FBBF24", names: { de: "Gold",        ar: "ذهبي",        en: "Gold" } },
  { id: "rose",     color: "#FB7185", names: { de: "Rosé",        ar: "وردي",        en: "Rosé" } },
  { id: "ice",      color: "#67E8F9", names: { de: "Eis",         ar: "جليدي",       en: "Ice" } },
  { id: "emerald",  color: "#34D399", names: { de: "Smaragd",     ar: "زمردي",       en: "Emerald" } },
  { id: "violet",   color: "#A78BFA", names: { de: "Violett",     ar: "بنفسجي",      en: "Violet" } },
  { id: "ember",    color: "#F97316", names: { de: "Glut",        ar: "جمري",        en: "Ember" } },
  { id: "moon",     color: "#E5E7EB", names: { de: "Mondlicht",   ar: "ضوء القمر",   en: "Moonlight" } },
];

export const EMBLEMS: readonly EmblemDef[] = [
  { id: "crown",    icon: "👑", names: { de: "Krone",       ar: "تاج",         en: "Crown" } },
  { id: "shades",   icon: "🕶️", names: { de: "Sonnenbrille", ar: "نظارة شمسية", en: "Shades" } },
  { id: "tophat",   icon: "🎩", names: { de: "Zylinder",    ar: "قبعة",        en: "Top hat" } },
  { id: "star",     icon: "⭐", names: { de: "Stern",       ar: "نجمة",        en: "Star" } },
  { id: "flower",   icon: "🌸", names: { de: "Blüte",       ar: "زهرة",        en: "Blossom" } },
  { id: "headset",  icon: "🎧", names: { de: "Kopfhörer",   ar: "سماعات",      en: "Headphones" } },
  { id: "moon",     icon: "🌙", names: { de: "Halbmond",    ar: "هلال",        en: "Crescent" } },
  { id: "diamond",  icon: "💎", names: { de: "Diamant",     ar: "ألماسة",      en: "Diamond" } },
];

// Name colour / card frame on the profile.
export const FRAMES: readonly FrameDef[] = [
  { id: "gold",     colors: ["#F59E0B", "#FDE68A"], names: { de: "Gold",     ar: "ذهبي",   en: "Gold" } },
  { id: "aurora",   colors: ["#34D399", "#A78BFA"], names: { de: "Aurora",   ar: "شفق",    en: "Aurora" } },
  { id: "sunset",   colors: ["#FB7185", "#F97316"], names: { de: "Sunset",   ar: "غروب",   en: "Sunset" } },
  { id: "ocean",    colors: ["#38BDF8", "#6366F1"], names: { de: "Ozean",    ar: "محيط",   en: "Ocean" } },
];

// Skins: the whole 3D companion transformed (lib/companion3d/skins.ts has
// the same ids with the actual colours and effects).
export interface SkinInfo { id: string; swatch: [string, string]; names: { de: string; ar: string; en: string } }
export const SKINS: readonly SkinInfo[] = [
  { id: "gold",     swatch: ["#F0A81C", "#FFF6C8"], names: { de: "Goldkönig",   ar: "الملك الذهبي", en: "Golden King" } },
  { id: "kosmos",   swatch: ["#4B2BC4", "#B9F3FF"], names: { de: "Kosmos",      ar: "الكون",        en: "Cosmos" } },
  { id: "frost",    swatch: ["#7CCBF2", "#FFFFFF"], names: { de: "Eiskristall", ar: "بلّور الجليد", en: "Ice Crystal" } },
  { id: "midnight", swatch: ["#3D2666", "#FF2D7A"], names: { de: "Mitternacht", ar: "منتصف الليل",  en: "Midnight" } },
  { id: "neon",     swatch: ["#1B4BFF", "#3DFFF3"], names: { de: "Neon",        ar: "نيون",         en: "Neon" } },
  { id: "sakura",   swatch: ["#F58DB8", "#FFF1F6"], names: { de: "Kirschblüte", ar: "زهر الكرز",    en: "Cherry Blossom" } },
  { id: "prisma",   swatch: ["#FF4FA3", "#FFF06B"], names: { de: "Prisma",      ar: "قوس قزح",      en: "Prism" } },
];
export const skinById = (id: string | null | undefined) => SKINS.find((a) => a.id === id) ?? null;

export interface CompanionLook { skin: string | null; aura: string | null; emblem: string | null; frame: string | null }
export const NO_LOOK: CompanionLook = { skin: null, aura: null, emblem: null, frame: null };

export const auraById = (id: string | null | undefined) => AURAS.find((a) => a.id === id) ?? null;
export const emblemById = (id: string | null | undefined) => EMBLEMS.find((a) => a.id === id) ?? null;
export const frameById = (id: string | null | undefined) => FRAMES.find((a) => a.id === id) ?? null;

// Unknown ids (older app, removed item) fall back to "none".
export function sanitizeLook(raw: unknown): CompanionLook {
  const r = (raw ?? {}) as Record<string, unknown>;
  return {
    skin: skinById(r.skin as string)?.id ?? null,
    aura: auraById(r.aura as string)?.id ?? null,
    emblem: emblemById(r.emblem as string)?.id ?? null,
    frame: frameById(r.frame as string)?.id ?? null,
  };
}

// ── Entitlement ──────────────────────────────────────────────
export interface PlusStatus {
  plus: boolean;          // paid (or trial of the subscription) and not expired
  founder: boolean;       // subscribed during the founder window
  expiresAt: string | null;
  willRenew: boolean;
  lookTrialUntil: string | null; // 24 h "try the looks" pass from a rewarded ad
  streakSaveAvailable: boolean;  // this month's Streak-Schutz is still unused
  streakSaveUsedOn: string | null;
  source: "store" | "gift" | "admin" | null; // paid, given by an admin, or an admin account
}
export const NO_PLUS: PlusStatus = {
  plus: false, founder: false, expiresAt: null, willRenew: false, lookTrialUntil: null,
  streakSaveAvailable: false, streakSaveUsedOn: null, source: null,
};

export function parsePlusStatus(raw: unknown, now: number = Date.now()): PlusStatus {
  const r = (raw ?? {}) as Record<string, unknown>;
  const expiresAt = typeof r.expires_at === "string" ? r.expires_at : null;
  const notExpired = !expiresAt || Date.parse(expiresAt) > now;
  const trial = typeof r.look_trial_until === "string" && Date.parse(r.look_trial_until) > now ? r.look_trial_until : null;
  return {
    plus: r.plus === true && notExpired,
    founder: r.founder === true,
    expiresAt,
    willRenew: r.will_renew === true,
    lookTrialUntil: trial,
    streakSaveAvailable: r.plus === true && notExpired && r.streak_save_available === true,
    streakSaveUsedOn: typeof r.streak_save_used_on === "string" ? r.streak_save_used_on : null,
    source: r.source === "store" || r.source === "gift" || r.source === "admin" ? r.source : null,
  };
}

export const canUseLooks = (s: PlusStatus, now: number = Date.now()) =>
  s.plus || (!!s.lookTrialUntil && Date.parse(s.lookTrialUntil) > now);

// ── Ads rules ────────────────────────────────────────────────
// Full-screen ad after a finished game: never for Plus, never in the
// first session minutes, at most one every few minutes and a few per day.
export const INTERSTITIAL = {
  graceMs: 3 * 60 * 1000,        // nothing in the first 3 minutes after app start
  minGapMs: 6 * 60 * 1000,       // at least 6 minutes between two
  perDay: 6,
} as const;

export interface InterstitialState { appStartedAt: number; lastShownAt: number | null; shownToday: number; day: string }

export const dayKey = (now: number) => new Date(now).toISOString().slice(0, 10);

export function shouldShowInterstitial(
  s: InterstitialState, now: number, opts: { adsEnabled: boolean; plus: boolean },
): boolean {
  if (!opts.adsEnabled || opts.plus) return false;
  if (now - s.appStartedAt < INTERSTITIAL.graceMs) return false;
  if (s.lastShownAt !== null && now - s.lastShownAt < INTERSTITIAL.minGapMs) return false;
  const today = s.day === dayKey(now) ? s.shownToday : 0;
  return today < INTERSTITIAL.perDay;
}

export function afterInterstitial(s: InterstitialState, now: number): InterstitialState {
  const d = dayKey(now);
  return { ...s, lastShownAt: now, day: d, shownToday: (s.day === d ? s.shownToday : 0) + 1 };
}

// ── Paywall packages ─────────────────────────────────────────
export interface PlusPackage {
  id: string;                 // RevenueCat package identifier
  kind: "monthly" | "annual" | "other";
  priceString: string;        // localized store price, e.g. "3,99 €"
  price: number;
  trialDays: number;          // 0 = no free trial
  raw: unknown;               // SDK object, passed back to purchase()
}

// "−48 %" for the yearly plan compared with 12× monthly; null if not cheaper.
export function annualSavingPercent(monthly: number, annual: number): number | null {
  if (!(monthly > 0) || !(annual > 0)) return null;
  const pct = Math.round((1 - annual / (monthly * 12)) * 100);
  return pct >= 5 ? pct : null;
}

// ISO-8601 period ("P1W", "P7D", "P3D", "P1M") → days, for the trial label.
export function periodDays(iso: string | null | undefined): number {
  const m = /^P(?:(\d+)Y)?(?:(\d+)M)?(?:(\d+)W)?(?:(\d+)D)?$/.exec(iso ?? "");
  if (!m) return 0;
  return (+m[1] || 0) * 365 + (+m[2] || 0) * 30 + (+m[3] || 0) * 7 + (+m[4] || 0);
}
