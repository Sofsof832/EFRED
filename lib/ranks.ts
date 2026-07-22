// lib/ranks.ts
// Rank titles tied to level — a universal ladder (not per-companion-type)
// so it reads as one shared progression track regardless of which
// creature a player has awakened. Logic only; the actual DE/AR/EN strings
// live in lib/i18n.ts's `ranks.titles` (indexed by the tier this returns).

export type RankTier = 0 | 1 | 2 | 3 | 4;

// Lvl 1-4 -> 0, 5-9 -> 1, 10-19 -> 2, 20-34 -> 3, 35+ -> 4.
const RANK_THRESHOLDS: { tier: RankTier; minLevel: number }[] = [
  { tier: 0, minLevel: 1 },
  { tier: 1, minLevel: 5 },
  { tier: 2, minLevel: 10 },
  { tier: 3, minLevel: 20 },
  { tier: 4, minLevel: 35 },
];

export function rankForLevel(level: number): RankTier {
  let current: RankTier = 0;
  for (const { tier, minLevel } of RANK_THRESHOLDS) {
    if (level >= minLevel) current = tier;
    else break;
  }
  return current;
}
