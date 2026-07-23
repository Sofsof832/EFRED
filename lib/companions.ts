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

// Levels 1-4 -> stage 1, 5-9 -> stage 2, 10-19 -> stage 3, 20-34 -> stage 4, 35+ -> stage 5.
export function stageForLevel(level: number): CompanionStage {
  if (level >= 35) return 5;
  if (level >= 20) return 4;
  if (level >= 10) return 3;
  if (level >= 5) return 2;
  return 1;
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
