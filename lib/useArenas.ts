// lib/useArenas.ts
// The Arena list for a mode's category step, with Ramadan/regional decks
// (lib/regionalArenas.ts). Starts with the plain order (no seasonal deck)
// and adds the seasonal ones once the server answered — one call per app
// session, shared by all modes.
import { useEffect, useMemo, useState } from "react";
import type { Arena } from "./arenas";
import { arenasForPlay, detectRegion } from "./regionalArenas";
import { seasons, plus as plusApi } from "./supabase";
import { decksToArenas, withPlusDecks } from "./plusDecks";
import { usePlusStore } from "./usePlus";

let seasonalCache: string[] | null = null;
let pending: Promise<string[]> | null = null;

function loadSeasonal(): Promise<string[]> {
  if (seasonalCache) return Promise.resolve(seasonalCache);
  pending ??= seasons.active().then((list) => { seasonalCache = list; return list; }).finally(() => { pending = null; });
  return pending;
}

export function useArenas(): Arena[] {
  const [seasonal, setSeasonal] = useState<string[]>(seasonalCache ?? []);
  const [decks, setDecks] = useState<Arena[]>([]);
  // re-read when Plus changes: a new member's decks unlock right away
  const isPlus = usePlusStore((s) => s.status.plus || s.devicePlus);
  useEffect(() => {
    let cancelled = false;
    plusApi.decks().then((raw) => { if (!cancelled) setDecks(decksToArenas(raw)); });
    return () => { cancelled = true; };
  }, [isPlus]);
  const region = useMemo(() => detectRegion(), []);
  useEffect(() => {
    let cancelled = false;
    loadSeasonal().then((list) => { if (!cancelled) setSeasonal(list); });
    return () => { cancelled = true; };
  }, []);
  return useMemo(() => {
    // a device-side purchase unlocks before the server row arrives
    const shown = isPlus ? decks.map((d) => ({ ...d, locked: false })) : decks;
    return withPlusDecks(arenasForPlay(region, seasonal), shown);
  }, [region, seasonal, decks, isPlus]);
}
