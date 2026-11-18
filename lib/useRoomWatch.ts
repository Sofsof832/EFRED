// lib/useRoomWatch.ts
// Safety net for the multi-round modes (whosaidit, impostor, guessme):
// every round change reaches the screens as a `rooms` UPDATE over
// realtime. When that one event is lost (socket hiccup, a phone that
// briefly slept, a channel that is "subscribed" but deaf) the host's
// "Weiter" seemed to do nothing and the game hung after round 1.
//
// pullRoom re-reads the room row and hands it to the store when the server
// is ahead of what this device saw; the screens' own transition effects do
// the rest, exactly as for a realtime event. useRoomWatch runs it on a
// short interval while a screen is in a room (foreground only), and the
// host calls it right after a round action so their own screen never waits
// on the echo.
import { useEffect } from "react";
import { AppState } from "react-native";
import { supabase } from "./supabase";
import { useRoomStore, type Room } from "../store";

const WATCH_MS = 4000;

// Fields whose change means "the game moved on" (or the host changed).
function differs(a: Room, b: Room): boolean {
  return (
    a.phase !== b.phase ||
    a.round_number !== b.round_number ||
    a.question_id !== b.question_id ||
    a.round_advanced_at !== b.round_advanced_at ||
    a.host_id !== b.host_id
  );
}

export async function pullRoom(roomId: string): Promise<void> {
  const before = useRoomStore.getState().room;
  if (!before || before.id !== roomId) return;
  try {
    const { data, error } = await supabase.from("rooms").select("*").eq("id", roomId).maybeSingle();
    if (error || !data) return;
    const now = useRoomStore.getState().room;
    // A realtime event landed while this read was in flight — it is at
    // least as new as what came back here, so keep it.
    if (!now || now !== before || now.id !== roomId) return;
    const fresh = data as unknown as Room;
    // Never step back into an earlier round.
    if (fresh.round_number < now.round_number) return;
    if (differs(now, fresh)) useRoomStore.getState().setRoom(fresh);
  } catch {
    // Offline for a moment — the next tick (or realtime) catches up.
  }
}

export function useRoomWatch(roomId: string | null | undefined, enabled: boolean): void {
  useEffect(() => {
    if (!roomId || !enabled) return;
    const timer = setInterval(() => {
      if (AppState.currentState === "active") void pullRoom(roomId);
    }, WATCH_MS);
    return () => clearInterval(timer);
  }, [roomId, enabled]);
}
