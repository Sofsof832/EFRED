// lib/partyHandoff.ts
// Pure helpers behind components/PartyDailyHandoff.tsx — kept free of
// React/Supabase imports so lib/__tests__/partyHandoff.test.ts can test
// them directly.

export type PartyMode = "party" | "couple" | "guessme" | "impostor" | "whosaidit";

export interface HandoffPlayer {
  userId: string | null;
  name: string;
  avatarUrl?: string | null;
}

export interface FollowablePlayer {
  userId: string;
  name: string;
  avatarUrl?: string | null;
}

// True the first time a room id is seen in `seen` — the once-per-room guard
// for party_completed / party_to_daily_cta_viewed. Keyed on the room id, not
// on a phase value: re-rendering or remounting the same game-over screen
// must not count the same party twice.
export function markOncePerRoom(seen: Set<string>, roomId: string | null): boolean {
  if (!roomId || seen.has(roomId)) return false;
  seen.add(roomId);
  return true;
}

// Registered players other than the viewer, deduped — guests (userId null)
// and deleted accounts can't be followed.
export function followablePlayers(players: HandoffPlayer[], currentUserId: string | null): FollowablePlayer[] {
  const seen = new Set<string>();
  const out: FollowablePlayer[] = [];
  for (const p of players) {
    if (!p.userId || p.userId === currentUserId || seen.has(p.userId)) continue;
    seen.add(p.userId);
    out.push({ userId: p.userId, name: p.name, avatarUrl: p.avatarUrl });
  }
  return out;
}
