// lib/plusDecks.ts
// Plus decks (supabase/sql/efred_plus.sql plus_decks): card decks that are
// Plus-first for a while, then open to everyone. Shown in the category
// step of Party / Wer hat's gesagt / Impostor / Errat mich right after
// "Gemischt" and the seasonal decks. A member who hosts unlocks the deck
// for the whole room; the server checks the host again (room-actions).
import { router } from "expo-router";
import type { Arena } from "./arenas";

export const PLUS_DECK_COLORS: [string, string] = ["#F59E0B", "#FDE68A"];

// Server rows -> Arenas. Unknown/broken rows are dropped.
export function decksToArenas(raw: unknown): Arena[] {
  if (!Array.isArray(raw)) return [];
  const out: Arena[] = [];
  for (const d of raw as Record<string, any>[]) {
    const id = typeof d?.category === "string" ? d.category : "";
    const n = d?.names;
    if (!/^plusdeck_[a-z0-9_]{2,40}$/.test(id) || typeof n?.de !== "string") continue;
    out.push({
      id,
      icon: typeof d.icon === "string" ? d.icon : "👑",
      names: { de: n.de, ar: typeof n.ar === "string" ? n.ar : n.de, en: typeof n.en === "string" ? n.en : n.de },
      colors: PLUS_DECK_COLORS,
      plus: d.exclusive === true,
      locked: d.unlocked !== true,
    });
  }
  return out;
}

// Gemischt first, then the given decks, then the rest.
export function withPlusDecks(arenas: Arena[], decks: Arena[]): Arena[] {
  if (decks.length === 0) return arenas;
  const [mixed, ...rest] = arenas;
  const seasonal = rest.filter((a) => (a as { seasonal?: boolean }).seasonal);
  const others = rest.filter((a) => !(a as { seasonal?: boolean }).seasonal);
  return [mixed, ...seasonal, ...decks, ...others];
}

export const arenaTitlePrefix = (a: Arena): string => (a.locked ? "🔒 " : a.plus ? "👑 " : "");

// Category tile pressed: locked decks lead to the paywall instead.
export function pressArena(a: Arena, create: (id: string) => void): void {
  if (a.locked) router.push({ pathname: "/plus", params: { source: "deck" } });
  else create(a.id);
}
