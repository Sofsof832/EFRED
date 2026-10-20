// lib/useRoomHeartbeat.ts
// One app-wide driver (mounted once in app/(tabs)/_layout.tsx) for the
// room the shared useRoomStore currently holds — whichever Party mode put
// it there:
//   - check-in ("I'm still at the table") right away, every
//     HEARTBEAT_INTERVAL_MS and whenever the app comes back to the
//     foreground — what lets the others see who's gone, skip them in
//     "wartet noch auf …", and take over a room whose host vanished
//     (supabase/sql/party_rescue.sql, room-actions' claim_host);
//   - "I'm leaving" the moment the room is left (store cleared), so
//     nobody keeps waiting ~45 s for someone who tapped ✕;
//   - the persisted "last room" (useLastRoomStore) behind the Party tab's
//     "Zurück ins Spiel": remembered while the room runs, forgotten when it
//     ends/closes or the player leaves.
// Guests (no account) have no check-in; the RPCs just answer false. On a
// database without party_rescue.sql the first "function not found" turns
// the check-ins off for the rest of the session — nothing else changes.
import { useEffect, useRef } from "react";
import { AppState } from "react-native";
import { useAuthStore, useLastRoomStore, useRoomStore } from "../store";
import { rooms as roomsApi, isMissingFunctionError } from "./supabase";
import { HEARTBEAT_INTERVAL_MS } from "./partyFlow";

let presenceSupported = true;

export function useRoomHeartbeat(): void {
  const roomId = useRoomStore((s) => s.room?.id ?? null);
  const roomCode = useRoomStore((s) => s.room?.code ?? null);
  const roomMode = useRoomStore((s) => s.room?.mode ?? null);
  const roomPhase = useRoomStore((s) => s.room?.phase ?? null);
  const userId = useAuthStore((s) => s.user?.id ?? null);
  const finished = roomPhase === "ended" || roomPhase === "closed";
  const lastRoomIdRef = useRef<string | null>(null);

  // ── last room bookkeeping ──
  useEffect(() => {
    const prev = lastRoomIdRef.current;
    lastRoomIdRef.current = roomId;
    if (roomId && roomCode && roomMode) {
      if (finished) useLastRoomStore.getState().forget(roomId);
      else useLastRoomStore.getState().remember({ code: roomCode, mode: roomMode, roomId });
    } else if (!roomId && prev) {
      // Left the room (leaveRoom cleared the store) — nothing to resume.
      useLastRoomStore.getState().forget(prev);
    }
  }, [roomId, roomCode, roomMode, finished]);

  // ── check-ins ──
  useEffect(() => {
    if (!roomId || !userId || finished) return;
    let stopped = false;
    const beat = () => {
      if (stopped || !presenceSupported || AppState.currentState !== "active") return;
      roomsApi.heartbeat(roomId).catch((err) => {
        if (isMissingFunctionError(err)) presenceSupported = false;
      });
    };
    beat();
    const interval = setInterval(beat, HEARTBEAT_INTERVAL_MS);
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") beat();
    });
    return () => {
      stopped = true;
      clearInterval(interval);
      sub.remove();
      // The room is being left (or ended) — say so right away. Skipped
      // when the store still holds this same room (e.g. sign-out mid-game
      // or a phase flip to ended is handled by the server-side rules).
      if (presenceSupported && useRoomStore.getState().room?.id !== roomId) {
        roomsApi.presenceLeave(roomId).catch(() => undefined);
      }
    };
  }, [roomId, userId, finished]);
}
