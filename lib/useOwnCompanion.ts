// lib/useOwnCompanion.ts
// Derives the signed-in player's own companion (dominant answer style +
// that style's own progression stage) from global store state — same
// derivation previously duplicated in app/(tabs)/index.tsx,
// app/(tabs)/profile.tsx, and now app/(tabs)/play/party.tsx and
// components/ShareCard.tsx call sites. Extracted once a third
// near-identical copy was about to be added.
//
// Stage comes from local answerHistory's per-style counts (synchronous,
// no DB round trip — this hook is read on every render across several
// screens) rather than a DB fetch. That's a deliberate, narrower scope
// than app/(tabs)/profile.tsx's own headline display and
// components/CompanionShowcase.tsx, both of which fetch DB-backed style
// counts instead (see get_style_counts) specifically because local
// history resets on logout/re-login and those two screens can be visible
// together, where a mismatch would be obvious. Here (Home's small badges,
// Party's reaction companion) that edge case is far less visible, and
// converting this hook to async would mean threading loading states
// through three screens for it.
import { useMemo } from "react";
import { useAuthStore } from "../store";
import type { StyleKey } from "../constants/design";
import {
  companionForStyle,
  stageForStyleCount,
  dominantStyleFromCounts,
  type CompanionDef,
  type CompanionStage,
} from "./companions";

export function useOwnCompanion(): { companion: CompanionDef | null; companionStage: CompanionStage } {
  const answerHistory = useAuthStore((s) => s.answerHistory);

  const counts = useMemo(() => {
    const c: Partial<Record<StyleKey, number>> = {};
    for (const entry of answerHistory) {
      const k = entry.style as StyleKey;
      c[k] = (c[k] ?? 0) + 1;
    }
    return c;
  }, [answerHistory]);

  const dominantStyle = useMemo(() => dominantStyleFromCounts(counts), [counts]);

  const companion = dominantStyle ? companionForStyle(dominantStyle) : null;
  const companionStage = stageForStyleCount(dominantStyle ? counts[dominantStyle] ?? 0 : 0);

  return { companion, companionStage };
}
