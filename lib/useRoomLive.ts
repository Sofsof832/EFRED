// lib/useRoomLive.ts
// Live "who's here / who's done" for the room a mode screen is playing:
//   presence — get_room_presence (seconds since each player's last
//              check-in), polled while `presenceEnabled`;
//   progress — get_round_progress (answered / acted per player), polled
//              while `progressEnabled` (only in phases that wait for
//              everyone) and re-read right away via refreshProgress() after
//              a realtime event or this player's own submit.
// Both come from supabase/sql/party_rescue.sql. On a database without it
// the first "function not found" flips `supported` to false and polling
// stops — the screens then simply show their host buttons as before.
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { rooms as roomsApi, isMissingFunctionError } from "./supabase";
import { toPresenceMap, toProgressMap, type PresenceMap, type ProgressMap } from "./partyFlow";

const PRESENCE_POLL_MS = 10_000;
const PROGRESS_POLL_MS = 4_000;

let progressSupported: boolean | null = null;
let presenceSupportedFlag: boolean | null = null;

export interface RoomLive {
  presence: PresenceMap | null;
  progress: ProgressMap | null;
  // null = not known yet, false = this database doesn't have it
  progressSupported: boolean | null;
  presenceSupported: boolean | null;
  refreshProgress: () => void;
}

export function useRoomLive(
  roomId: string | null | undefined,
  opts: { presenceEnabled: boolean; progressEnabled: boolean; progressKey?: string | number | null },
): RoomLive {
  const [presence, setPresence] = useState<PresenceMap | null>(null);
  const [progress, setProgress] = useState<ProgressMap | null>(null);
  const [progressOk, setProgressOk] = useState<boolean | null>(progressSupported);
  const [presenceOk, setPresenceOk] = useState<boolean | null>(presenceSupportedFlag);
  const roomRef = useRef<string | null>(roomId ?? null);
  roomRef.current = roomId ?? null;
  const inFlightRef = useRef(false);

  const loadProgress = useCallback(async () => {
    const id = roomRef.current;
    if (!id || progressSupported === false || inFlightRef.current) return;
    inFlightRef.current = true;
    try {
      const rows = await roomsApi.getRoundProgress(id);
      if (roomRef.current !== id) return;
      progressSupported = true;
      setProgressOk(true);
      setProgress(toProgressMap(rows));
    } catch (err) {
      if (isMissingFunctionError(err)) {
        progressSupported = false;
        setProgressOk(false);
      }
    } finally {
      inFlightRef.current = false;
    }
  }, []);

  const loadPresence = useCallback(async () => {
    const id = roomRef.current;
    if (!id || presenceSupportedFlag === false) return;
    try {
      const rows = await roomsApi.getRoomPresence(id);
      if (roomRef.current !== id) return;
      presenceSupportedFlag = true;
      setPresenceOk(true);
      setPresence(toPresenceMap(rows));
    } catch (err) {
      if (isMissingFunctionError(err)) {
        presenceSupportedFlag = false;
        setPresenceOk(false);
      }
    }
  }, []);

  // New room: forget the old one's data.
  useEffect(() => {
    setPresence(null);
    setProgress(null);
  }, [roomId]);

  // New round/phase: the old progress no longer applies.
  useEffect(() => {
    setProgress(null);
  }, [opts.progressKey]);

  useEffect(() => {
    if (!roomId || !opts.presenceEnabled) return;
    void loadPresence();
    const iv = setInterval(() => {
      if (AppState.currentState === "active") void loadPresence();
    }, PRESENCE_POLL_MS);
    return () => clearInterval(iv);
  }, [roomId, opts.presenceEnabled, loadPresence]);

  useEffect(() => {
    if (!roomId || !opts.progressEnabled) return;
    void loadProgress();
    const iv = setInterval(() => {
      if (AppState.currentState === "active") void loadProgress();
    }, PROGRESS_POLL_MS);
    return () => clearInterval(iv);
  }, [roomId, opts.progressEnabled, opts.progressKey, loadProgress]);

  return {
    presence,
    progress,
    progressSupported: progressOk,
    presenceSupported: presenceOk,
    refreshProgress: () => { void loadProgress(); },
  };
}

// Runs `onStep` once, AUTO_ADVANCE-style: when `ready` holds for `delayMs`
// without changing, and only once per `stepKey`. Cancelled the moment
// `ready` flips back or the key changes (a late answer arrives, the phase
// moved on by a tap).
export function useAutoStep(stepKey: string | null, ready: boolean, delayMs: number, onStep: () => void): void {
  const doneRef = useRef<string | null>(null);
  const stepRef = useRef(onStep);
  stepRef.current = onStep;
  useEffect(() => {
    if (!stepKey || !ready || doneRef.current === stepKey) return;
    const t = setTimeout(() => {
      doneRef.current = stepKey;
      stepRef.current();
    }, delayMs);
    return () => clearTimeout(t);
  }, [stepKey, ready, delayMs]);
}
