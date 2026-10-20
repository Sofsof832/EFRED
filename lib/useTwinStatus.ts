// lib/useTwinStatus.ts — the player's KI-Zwilling status, shared by Heute
// (components/TwinGuess.tsx), Ich (components/CharacterCard.tsx) and
// app/character.tsx. One get_twin_status call per few minutes instead of
// one per card; app/character.tsx calls invalidateTwinStatus() after
// consent / revoke / build so the others pick the change up. Cached per
// signed-in user, so a different account never sees the previous status.
import { useEffect, useState } from "react";
import { twin, type TwinStatus } from "./supabase";
import { useAuthStore } from "../store";

const MAX_AGE_MS = 5 * 60_000;
let cache: { uid: string; at: number; value: TwinStatus | null } | null = null;
let inflight: { uid: string; promise: Promise<TwinStatus | null> } | null = null;
const listeners = new Set<(uid: string, s: TwinStatus | null) => void>();

function publish(uid: string, value: TwinStatus | null) {
  cache = { uid, at: Date.now(), value };
  listeners.forEach((l) => l(uid, value));
}

export async function loadTwinStatus(uid: string, force = false): Promise<TwinStatus | null> {
  if (!force && cache && cache.uid === uid && Date.now() - cache.at < MAX_AGE_MS) return cache.value;
  if (inflight && inflight.uid === uid) return inflight.promise;
  const promise = twin.status()
    .catch(() => null)
    .then((value) => { publish(uid, value); return value; })
    .finally(() => { if (inflight?.promise === promise) inflight = null; });
  inflight = { uid, promise };
  return promise;
}

// After consent / revoke / build: hand over the fresh status (from the RPC
// result) or reload it.
export function invalidateTwinStatus(uid: string | null | undefined, next?: TwinStatus | null): void {
  if (!uid) { cache = null; return; }
  if (next !== undefined) publish(uid, next);
  else void loadTwinStatus(uid, true);
}

// null while loading, when signed out, or when ai_character.sql isn't in
// the database — every caller treats null as "no twin".
export function useTwinStatus(): TwinStatus | null {
  const uid = useAuthStore((s) => s.user?.id ?? null);
  const [status, setStatus] = useState<TwinStatus | null>(
    uid && cache?.uid === uid ? cache.value : null,
  );
  useEffect(() => {
    if (!uid) { setStatus(null); return; }
    let alive = true;
    const listener = (who: string, s: TwinStatus | null) => { if (alive && who === uid) setStatus(s); };
    listeners.add(listener);
    loadTwinStatus(uid).then((s) => { if (alive) setStatus(s); });
    return () => { alive = false; listeners.delete(listener); };
  }, [uid]);
  return status;
}
