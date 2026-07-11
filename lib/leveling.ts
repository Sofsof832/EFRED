// Level ↔ XP curve. Only a handful of levels are pinned by design; the
// rest are derived so the curve stays smooth and leveling never stalls.
const LEVEL_ANCHORS: [level: number, xp: number][] = [
  [1, 0],
  [2, 100],
  [3, 300],
  [5, 800],
  [10, 2500],
];

export function xpForLevel(level: number): number {
  const exact = LEVEL_ANCHORS.find(([l]) => l === level);
  if (exact) return exact[1];

  for (let i = 0; i < LEVEL_ANCHORS.length - 1; i++) {
    const [l1, x1] = LEVEL_ANCHORS[i];
    const [l2, x2] = LEVEL_ANCHORS[i + 1];
    if (level > l1 && level < l2) {
      const t = (level - l1) / (l2 - l1);
      return Math.round(x1 + t * (x2 - x1));
    }
  }

  // Beyond the last anchor: keep extrapolating at the last segment's slope.
  const [lLast, xLast] = LEVEL_ANCHORS[LEVEL_ANCHORS.length - 1];
  const [lPrev, xPrev] = LEVEL_ANCHORS[LEVEL_ANCHORS.length - 2];
  const slope = (xLast - xPrev) / (lLast - lPrev);
  return Math.round(xLast + slope * (level - lLast));
}

export function levelForXP(xp: number): number {
  let level = 1;
  while (xpForLevel(level + 1) <= xp) level++;
  return level;
}
