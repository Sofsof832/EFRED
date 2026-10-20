// lib/useOwnCompanion.ts
// Derives the signed-in player's own companion (dominant answer style +
// that style's own progression stage) from global store state — same
// derivation previously duplicated in app/(tabs)/index.tsx,
// app/(tabs)/profile.tsx, and now app/(tabs)/play/party.tsx and
// components/ShareCard.tsx call sites. Extracted once a third
// near-identical copy was about to be added.
//
// Bug fix (2026-07-24): this used to derive WHICH companion from local
// answerHistory alone (synchronous, no DB round trip). That's wrong for
// anyone whose local answerHistory is empty or stale (fresh install,
// re-login, a cleared cache) while the DB (public.answers) already has
// plenty of rows for them — Home/Party kept showing the mystery-egg
// placeholder to players who very much had an unlocked companion. Now this
// hook fetches the same DB-backed get_style_counts RPC
// components/CompanionShowcase.tsx and app/(tabs)/profile.tsx's own
// headline already used (for the *stage* only, previously) and uses it for
// companion selection too, falling back to local answerHistory-derived
// counts (a) for guests, who have no user.id to fetch against, and (b)
// while the DB fetch is still in flight, so there's no egg-flash on every
// mount for a player who already has local history.
import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuthStore } from "../store";
import { answers as answersApi } from "./supabase";
import type { StyleKey, CompanionStyleKey } from "../constants/design";
import {
  companionForStyle,
  stageForStyleCount,
  dominantStyleFromCounts,
  type CompanionDef,
  type CompanionStage,
} from "./companions";

export function useOwnCompanion(): {
  companion: CompanionDef | null;
  companionStage: CompanionStage;
  styleCounts: Partial<Record<CompanionStyleKey, number>>;
  refetch: () => void;
} {
  const userId = useAuthStore((s) => s.user?.id ?? null);
  const answerHistory = useAuthStore((s) => s.answerHistory);
  // Bumped by refetch() to force the DB-counts effect below to re-run
  // without changing userId — e.g. pull-to-refresh on a screen that
  // already rendered this hook's data once.
  const [refreshNonce, setRefreshNonce] = useState(0);
  const refetch = useCallback(() => setRefreshNonce((n) => n + 1), []);

  const localCounts = useMemo(() => {
    const c: Partial<Record<CompanionStyleKey, number>> = {};
    for (const entry of answerHistory) {
      // Null for Heute answers since Phase 2 (no self-picked style) —
      // skip rather than let it collect under a bogus "null" bucket.
      // Still real for Solo/Party/Whosaidit/Impostor/Guessme entries.
      if (!entry.style) continue;
      const k = entry.style as StyleKey;
      c[k] = (c[k] ?? 0) + 1;
    }
    return c;
  }, [answerHistory]);

  const [dbCounts, setDbCounts] = useState<Partial<Record<CompanionStyleKey, number>> | null>(null);

  useEffect(() => {
    if (!userId) { setDbCounts(null); return; }
    let cancelled = false;
    (async () => {
      try {
        const rows = await answersApi.getStyleCounts(userId);
        if (cancelled) return;
        const next: Partial<Record<CompanionStyleKey, number>> = {};
        (rows ?? []).forEach((r) => { if (r.style) next[r.style as CompanionStyleKey] = Number(r.count) || 0; });
        setDbCounts(next);
      } catch {
        if (!cancelled) setDbCounts(null);
      }
    })();
    return () => { cancelled = true; };
  }, [userId, refreshNonce]);

  // DB counts once loaded (they're the authoritative, all-time count) —
  // local counts only as a guest fallback or while the DB fetch is still
  // in flight, per the bug-fix note above.
  const counts = dbCounts ?? localCounts;

  const dominantStyle = useMemo(() => dominantStyleFromCounts(counts), [counts]);

  const companion = dominantStyle ? companionForStyle(dominantStyle) : null;
  const companionStage = stageForStyleCount(dominantStyle ? counts[dominantStyle] ?? 0 : 0);

  return { companion, companionStage, styleCounts: counts, refetch };
}
