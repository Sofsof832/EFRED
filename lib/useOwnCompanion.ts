// lib/useOwnCompanion.ts
// Derives the signed-in player's own companion (dominant answer style +
// level stage) from global store state — same derivation previously
// duplicated in app/(tabs)/index.tsx, app/(tabs)/profile.tsx, and now
// app/(tabs)/play/party.tsx and components/ShareCard.tsx call sites.
// Extracted once a third near-identical copy was about to be added.

import { useMemo } from "react";
import { useAuthStore, useProgressStore } from "../store";
import type { StyleKey } from "../constants/design";
import {
  companionForStyle,
  stageForLevel,
  dominantStyleFromCounts,
  type CompanionDef,
  type CompanionStage,
} from "./companions";

export function useOwnCompanion(): { companion: CompanionDef | null; companionStage: CompanionStage } {
  const answerHistory = useAuthStore((s) => s.answerHistory);
  const level = useProgressStore((s) => s.level);

  const dominantStyle = useMemo(() => {
    const counts: Partial<Record<StyleKey, number>> = {};
    for (const entry of answerHistory) {
      const k = entry.style as StyleKey;
      counts[k] = (counts[k] ?? 0) + 1;
    }
    return dominantStyleFromCounts(counts);
  }, [answerHistory]);

  const companion = dominantStyle ? companionForStyle(dominantStyle) : null;
  const companionStage = stageForLevel(level);

  return { companion, companionStage };
}
