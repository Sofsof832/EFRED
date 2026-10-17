// lib/dailyResults.ts
// Pure ranking helpers for Heute's results phase (Block 2A). Kept free of
// React/Supabase imports so lib/__tests__/dailyResults.test.ts can test them.
//
// Data contract (answers.getDailyResults in lib/supabase.ts): the newest
// DAILY_RESULTS_WINDOW daily answers for a question — room_id null, not a
// profile-question answer, not flagged — ordered created_at DESC, id DESC
// (stable, unique tie-breaker). Reaction counts can't be ordered by in a
// PostgREST query (they're an embedded aggregate), so ranking by reactions
// happens here, over that window:
//   - winner card / near-miss / claim pre-check: rankByReactions(window)[0]
//   - "all results" list: selectDailyResultsList — top DAILY_RESULTS_LIST_MAX
//     by reactions, own answer always kept visible, each with its REAL rank
//     in the window (an own answer pulled in from #23 shows "#23", not
//     its list position).
//   getDailyResults also appends the signed-in player's own answer when it
//   is older than the window, so it never drops out on re-entry.
// Ties keep the window's order (newest first) — Array.prototype.sort is
// stable, so equal reaction counts never reshuffle between refetches.

export const DAILY_RESULTS_WINDOW = 50;
export const DAILY_RESULTS_LIST_MAX = 10;

interface RankableAnswer {
  id: string;
  reactionCount: number;
  isOwn?: boolean;
}

export function rankByReactions<T extends RankableAnswer>(answers: readonly T[]): T[] {
  return [...answers].sort((a, b) => b.reactionCount - a.reactionCount);
}

export interface RankedEntry<T> {
  item: T;
  rank: number; // 1-based position in the whole ranked window
}

export function selectDailyResultsList<T extends RankableAnswer>(
  answers: readonly T[],
  max: number = DAILY_RESULTS_LIST_MAX
): RankedEntry<T>[] {
  if (max <= 0) return [];
  const ranked = rankByReactions(answers).map((item, i) => ({ item, rank: i + 1 }));
  const list = ranked.slice(0, max);
  const own = ranked.find((e) => e.item.isOwn);
  if (own && !list.includes(own)) list[list.length - 1] = own;
  return list;
}

// Pure merge used by getDailyResults: appends the own row when the window
// (newest N) doesn't already contain it. Window order is kept.
export function mergeOwnIntoWindow<T extends { id: string }>(window: readonly T[], own: T | null | undefined): T[] {
  if (!own || window.some((r) => r.id === own.id)) return [...window];
  return [...window, own];
}
