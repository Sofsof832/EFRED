// lib/couple.ts
// "Zu zweit" (couples) mode — level progression derived purely from
// rooms.round_number, so no extra DB column is needed to track "which
// level are we on": both partners compute the same level independently
// from the same synced round_number (see app/(tabs)/play/couple.tsx).
//
// This exact formula is duplicated in supabase/functions/room-actions —
// see coupleCategoryForRound there — the same intentional duplication
// pattern the combo-XP curve already uses across the Deno/Expo boundary.
//
// 8 sub-levels, 2 per category (icebreaker/flirt/closer/deep) — each
// category's 25 questions were split roughly in half via a `sub_level`
// column (1 or 2) on public.questions, see supabase/sql/couple_sublevels.sql.
// The category (for get_random_question's p_category) and sub_level (for
// its p_sub_level) are derived separately from the same level index below.

export type CoupleCategory = "icebreaker" | "flirt" | "closer" | "deep";

export const COUPLE_CATEGORIES: CoupleCategory[] = ["icebreaker", "flirt", "closer", "deep"];

// One entry per sub-level, in play order — index i's category is
// COUPLE_CATEGORIES[Math.floor(i / 2)], its sub_level is (i % 2) + 1.
export const COUPLE_LEVELS = COUPLE_CATEGORIES.flatMap((c) => [`${c}_1`, `${c}_2`] as const);

export const COUPLE_QUESTIONS_PER_LEVEL = 3;
export const COUPLE_TOTAL_ROUNDS = COUPLE_LEVELS.length * COUPLE_QUESTIONS_PER_LEVEL;

export function coupleLevelIndexForRound(roundNumber: number): number {
  return Math.min(COUPLE_LEVELS.length - 1, Math.floor((roundNumber - 1) / COUPLE_QUESTIONS_PER_LEVEL));
}

export function coupleCategoryForRound(roundNumber: number): string {
  const categoryIndex = Math.floor(coupleLevelIndexForRound(roundNumber) / 2);
  return `couple_${COUPLE_CATEGORIES[categoryIndex]}`;
}

export function coupleSubLevelForRound(roundNumber: number): 1 | 2 {
  return (coupleLevelIndexForRound(roundNumber) % 2) + 1 as 1 | 2;
}
