// lib/couple.ts
// "Zu zweit" (couples) mode — level progression derived purely from
// rooms.round_number, so no extra DB column is needed to track "which
// level are we on": both partners compute the same level independently
// from the same synced round_number (see app/(tabs)/play/couple.tsx).
//
// This exact formula is duplicated in supabase/functions/room-actions —
// see coupleCategoryForRound there — the same intentional duplication
// pattern the combo-XP curve already uses across the Deno/Expo boundary.

export type CoupleLevel = "icebreaker" | "flirt" | "closer" | "deep";

export const COUPLE_LEVELS: CoupleLevel[] = ["icebreaker", "flirt", "closer", "deep"];
export const COUPLE_QUESTIONS_PER_LEVEL = 5;
export const COUPLE_TOTAL_ROUNDS = COUPLE_LEVELS.length * COUPLE_QUESTIONS_PER_LEVEL;

export function coupleLevelIndexForRound(roundNumber: number): number {
  return Math.min(COUPLE_LEVELS.length - 1, Math.floor((roundNumber - 1) / COUPLE_QUESTIONS_PER_LEVEL));
}

export function coupleLevelForRound(roundNumber: number): CoupleLevel {
  return COUPLE_LEVELS[coupleLevelIndexForRound(roundNumber)];
}

export function coupleCategoryForRound(roundNumber: number): string {
  return `couple_${coupleLevelForRound(roundNumber)}`;
}
