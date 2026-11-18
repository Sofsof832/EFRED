// lib/regionalArenas.ts
// Ramadan- und Regional-Karten: extra Arenas (same shape as lib/arenas.ts)
// for the category step of Party, Wer hat's gesagt, Impostor and Errat
// mich. Their questions come from supabase/sql/regional_cards.sql.
//
// - Regional decks (Golf, Levante, Leben in Deutschland) are always there;
//   the deck of the player's own region is moved to the front.
// - Seasonal decks (Ramadan) only show while the server says the season is
//   on (active_seasonal_categories(); seasonal_windows table). Outside the
//   window their questions are switched off server-side too, so they never
//   turn up in "Gemischt" or Heute off-season.
// - Kept out of lib/arenas.ts on purpose: ARENAS also feeds "Frage
//   einreichen", where these decks aren't offered.
//
// Region comes from the device only (time zone, then locale region) — no
// location permission, nothing is sent anywhere.
import { ARENAS, type Arena } from "./arenas";

export type Region = "gulf" | "levant" | "dach";

export const REGIONAL_ARENAS: (Arena & { region?: Region; seasonal?: boolean })[] = [
  {
    id: "ramadan",
    icon: "🌙",
    names: { de: "Ramadan", ar: "رمضان", en: "Ramadan" },
    colors: ["#1E3A8A", "#F59E0B"],
    seasonal: true,
  },
  {
    id: "region_gulf",
    icon: "🏜️",
    names: { de: "Golf-Edition", ar: "نسخة الخليج", en: "Gulf Edition" },
    colors: ["#B45309", "#FBBF24"],
    region: "gulf",
  },
  {
    id: "region_levant",
    icon: "🫒",
    names: { de: "Levante-Edition", ar: "نسخة بلاد الشام", en: "Levant Edition" },
    colors: ["#3F6212", "#84CC16"],
    region: "levant",
  },
  {
    id: "region_dach",
    icon: "🥨",
    names: { de: "Leben in Deutschland", ar: "الحياة في ألمانيا", en: "Life in Germany" },
    colors: ["#1F2937", "#EAB308"],
    region: "dach",
  },
];

// Every category an admin can tag a question with (admin screen).
export const ALL_ARENAS: Arena[] = [...ARENAS, ...REGIONAL_ARENAS];

const TZ_REGION: Record<string, Region> = {
  "Asia/Riyadh": "gulf", "Asia/Dubai": "gulf", "Asia/Qatar": "gulf", "Asia/Kuwait": "gulf",
  "Asia/Bahrain": "gulf", "Asia/Muscat": "gulf",
  "Asia/Damascus": "levant", "Asia/Amman": "levant", "Asia/Beirut": "levant", "Asia/Gaza": "levant",
  "Asia/Hebron": "levant", "Asia/Jerusalem": "levant", "Asia/Baghdad": "levant",
  "Europe/Berlin": "dach", "Europe/Busingen": "dach", "Europe/Vienna": "dach", "Europe/Zurich": "dach",
};
const COUNTRY_REGION: Record<string, Region> = {
  SA: "gulf", AE: "gulf", QA: "gulf", KW: "gulf", BH: "gulf", OM: "gulf",
  SY: "levant", JO: "levant", LB: "levant", PS: "levant", IQ: "levant",
  DE: "dach", AT: "dach", CH: "dach",
};

// Pure: time zone first (where the phone is), locale region as fallback
// (a German phone set to Arabic still says Europe/Berlin).
export function regionFrom(timeZone: string | null | undefined, locale: string | null | undefined): Region | null {
  if (timeZone && TZ_REGION[timeZone]) return TZ_REGION[timeZone];
  const country = locale?.split(/[-_]/)[1]?.toUpperCase();
  return country && COUNTRY_REGION[country] ? COUNTRY_REGION[country] : null;
}

export function detectRegion(): Region | null {
  try {
    const opts = Intl.DateTimeFormat().resolvedOptions();
    return regionFrom(opts.timeZone, opts.locale);
  } catch {
    return null;
  }
}

// Order for the category grid: Gemischt, active seasonal decks, the
// player's own regional deck, the regular Arenas, the other regional decks.
export function arenasForPlay(region: Region | null, activeSeasonal: readonly string[]): Arena[] {
  const [mixed, ...rest] = ARENAS;
  const seasonal = REGIONAL_ARENAS.filter((a) => a.seasonal && activeSeasonal.includes(a.id));
  const regional = REGIONAL_ARENAS.filter((a) => !a.seasonal);
  const own = regional.filter((a) => a.region === region);
  const others = regional.filter((a) => a.region !== region);
  return [mixed, ...seasonal, ...own, ...rest, ...others];
}
