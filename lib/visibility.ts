// lib/visibility.ts
// Pure geometry for "is this element really on screen" checks outside a
// FlatList (which has viewabilityConfig built in). Heute's results live in
// a plain ScrollView, so app/(tabs)/index.tsx measures the own-answer card
// and the ScrollView's viewport with measureInWindow (same coordinate
// space) and asks this helper how much of the card is inside it. Kept free
// of React Native imports so lib/__tests__ can test it directly.

export interface VerticalRect {
  y: number;      // top edge, window coordinates
  height: number;
}

// Same thresholds as the Notifications list's FlatList viewabilityConfig
// (app/notifications.tsx: itemVisiblePercentThreshold 50, minimumViewTime
// 500), so first_answer_reaction_seen means the same thing everywhere.
export const REACTION_SEEN_MIN_FRACTION = 0.5;
export const REACTION_SEEN_MIN_VIEW_MS = 500;

// Fraction (0..1) of `item`'s height that lies inside `viewport`. Anything
// unmeasured or degenerate (zero/negative height, NaN) counts as not
// visible — a failed measurement must never be read as "seen".
export function visibleFraction(item: VerticalRect, viewport: VerticalRect): number {
  const valid = (r: VerticalRect) => Number.isFinite(r.y) && Number.isFinite(r.height) && r.height > 0;
  if (!valid(item) || !valid(viewport)) return 0;
  const top = Math.max(item.y, viewport.y);
  const bottom = Math.min(item.y + item.height, viewport.y + viewport.height);
  return Math.max(0, bottom - top) / item.height;
}

export function isSufficientlyVisible(item: VerticalRect, viewport: VerticalRect): boolean {
  return visibleFraction(item, viewport) >= REACTION_SEEN_MIN_FRACTION;
}
