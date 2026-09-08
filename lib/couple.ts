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

// "Erstes Kapitel" (new couples) vs "Tiefe Verbindung" (long-term couples) —
// two curated slices of the same 8-level progression above, picked on the
// Party screen (see party.tsx's coupleModeCards) before ever creating a
// room. Purely a choice of WHICH 4 of the 8 existing sub-levels to play —
// icebreaker/flirt (lighter, getting-to-know-you) for "new", closer/deep
// (deeper, more vulnerable) for "deep" — not a new question pool or a new
// game_mode. A room with no coupleMode param at all (the pre-existing
// couple.tsx entry point) still plays all 8, unaffected by any of this.
export type CoupleMode = "new" | "deep";

export const COUPLE_MODE_LEVEL_INDEX: Record<CoupleMode, { start: number; end: number }> = {
  new: { start: 0, end: COUPLE_LEVELS.length / 2 - 1 },
  deep: { start: COUPLE_LEVELS.length / 2, end: COUPLE_LEVELS.length - 1 },
};

// The room-actions create_room payload for a given sub-mode — only ever
// needs ONE of start_round/total_rounds, since the other half of the pair
// already matches create_room's own defaults (round 1, total 24):
//   - "new" plays rounds 1..12 — total_rounds:12 is the only override needed.
//   - "deep" plays rounds 13..24 — start_round:13 is the only override
//     needed (total_rounds is already 24 by default).
// A room created with neither key (mode undefined) is byte-for-byte the
// same create_room call couple.tsx has always sent.
export function coupleModeCreatePayload(mode: CoupleMode | undefined): { start_round?: number; total_rounds?: number } {
  if (!mode) return {};
  const { start, end } = COUPLE_MODE_LEVEL_INDEX[mode];
  const payload: { start_round?: number; total_rounds?: number } = {};
  if (start > 0) payload.start_round = start * COUPLE_QUESTIONS_PER_LEVEL + 1;
  if (end < COUPLE_LEVELS.length - 1) payload.total_rounds = (end + 1) * COUPLE_QUESTIONS_PER_LEVEL;
  return payload;
}
