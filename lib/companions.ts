// lib/companions.ts
// "Seelen-Begleiter" (soul companion) definitions — a creature per answer
// style, evolving in appearance as the player levels up. Rendered by
// components/Companion.tsx.

import type { StyleKey } from "../constants/design";

export type CompanionType = "anka" | "dschinn" | "saqr" | "layla";
export type CompanionStage = 1 | 2 | 3 | 4 | 5;

export interface CompanionDef {
  id: CompanionType;
  style: StyleKey;
  names: { de: string; ar: string; en: string };
  // Gradient: [start, end] — see components/Companion.tsx's <LinearGradient>.
  colors: [string, string];
  // One name per evolution stage (1: lvl 1-4, 2: lvl 5-9, 3: lvl 10-19, 4: lvl 20-34, 5: lvl 35+).
  stageNames: {
    de: [string, string, string, string, string];
    ar: [string, string, string, string, string];
    en: [string, string, string, string, string];
  };
}

export const COMPANIONS: Record<CompanionType, CompanionDef> = {
  anka: {
    id: "anka",
    style: "brave",
    names: { de: "Anka", ar: "العنقاء", en: "Anka" },
    colors: ["#DC2626", "#F59E0B"],
    stageNames: {
      de: ["Glutküken", "Flammenschwinge", "Feuervogel", "Phönixherrscher", "Urphönix"],
      ar: ["كتكوت الجمر", "جناح اللهب", "طائر النار", "سيد العنقاء", "العنقاء الأولى"],
      en: ["Ember Chick", "Flame Wing", "Firebird", "Phoenix Sovereign", "Primal Phoenix"],
    },
  },
  dschinn: {
    id: "dschinn",
    style: "funny",
    names: { de: "Dschinn", ar: "الجني", en: "Djinn" },
    colors: ["#D97706", "#FCD34D"],
    stageNames: {
      de: ["Rauchwicht", "Schalkgeist", "Wunschbringer", "Wesir der Wünsche", "Sultan der Wünsche"],
      ar: ["مارد الدخان", "روح شقية", "جالب الأمنيات", "وزير الأمنيات", "سلطان الأمنيات"],
      en: ["Smoke Sprite", "Trickster Wisp", "Wish Bringer", "Vizier of Wishes", "Sultan of Wishes"],
    },
  },
  saqr: {
    id: "saqr",
    style: "honest",
    names: { de: "Saqr", ar: "الصقر", en: "Saqr" },
    colors: ["#0F766E", "#5EEAD4"],
    stageNames: {
      de: ["Spiegelküken", "Klarblick", "Spiegelfalke", "Wahrheitsseher", "Sonnenfalke"],
      ar: ["كتكوت المرآة", "الرؤية الصافية", "صقر المرآة", "رائي الحقيقة", "صقر الشمس"],
      en: ["Mirror Hatchling", "Clear Sight", "Mirror Falcon", "Truthseer", "Sun Falcon"],
    },
  },
  layla: {
    id: "layla",
    style: "empathy",
    names: { de: "Layla", ar: "ليلى", en: "Layla" },
    colors: ["#6D28D9", "#C4B5FD"],
    stageNames: {
      de: ["Mondraupe", "Dämmerflügel", "Mondmotte", "Herzenshüterin", "Mondkönigin"],
      ar: ["يرقة القمر", "جناح الغسق", "فراشة القمر", "حارسة القلوب", "ملكة القمر"],
      en: ["Moon Larva", "Dusk Wing", "Moon Moth", "Heartkeeper", "Moon Queen"],
    },
  },
};

const STYLE_TO_COMPANION: Record<StyleKey, CompanionType> = {
  brave: "anka",
  funny: "dschinn",
  honest: "saqr",
  empathy: "layla",
};

export function companionForStyle(style: StyleKey): CompanionDef {
  return COMPANIONS[STYLE_TO_COMPANION[style]];
}

// Each companion's own progression: counts of THAT companion's style
// (e.g. Anka/brave counts only brave-style answers), independent of the
// player's overall level or any other style. 0-9 -> stage 1, 10-24 -> 2,
// 25-49 -> 3, 50-99 -> 4, 100+ -> 5. A companion is never truly "locked"
// once the player has answered at least one question in its style — see
// components/CompanionShowcase.tsx, which only shows the lock overlay at
// count === 0.
const STYLE_COUNT_THRESHOLDS = [10, 25, 50, 100] as const;

export function stageForStyleCount(count: number): CompanionStage {
  if (count >= 100) return 5;
  if (count >= 50) return 4;
  if (count >= 25) return 3;
  if (count >= 10) return 2;
  return 1;
}

// The answer count needed to reach the NEXT stage — null once already at
// stage 5 (maxed, nothing left to progress toward). Pairs with
// stageForStyleCount so a progress bar can show "count/threshold".
export function nextStyleCountThreshold(count: number): number | null {
  for (const threshold of STYLE_COUNT_THRESHOLDS) {
    if (count < threshold) return threshold;
  }
  return null;
}

// Argmax over per-style counts (or percentages — the ratio is what matters,
// not the unit). Ties break toward whichever style is checked first in
// STYLE_ORDER below, so the result is deterministic. Returns null when
// every count is 0 (no answers yet) — callers show the mystery-egg state.
const STYLE_ORDER: StyleKey[] = ["funny", "honest", "brave", "empathy"];

export function dominantStyleFromCounts(counts: Partial<Record<StyleKey, number>>): StyleKey | null {
  let best: StyleKey | null = null;
  let bestCount = 0;
  for (const key of STYLE_ORDER) {
    const c = counts[key] ?? 0;
    if (c > bestCount) {
      bestCount = c;
      best = key;
    }
  }
  return best;
}
