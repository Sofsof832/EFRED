// app/(tabs)/play/guessme.tsx
// "Errate meine Antwort" — "how well do you know me" Party variant. Own
// screen rather than a phase branch inside party.tsx, same precedent as
// whosaidit.tsx/impostor.tsx: a distinct enough phase machine (answering
// -> predicting -> judging -> reveal) to not risk bolting it onto an
// already-large stateful screen.
//
// Unlike impostor mode, this DOES reuse a single shared rooms.question_id
// per round (same as Party/whosaidit) — the thing that varies per round is
// WHO answers it (guessme_rounds.target_user_id), not the question itself.
// Answer phase reuses answers.submit unchanged (room_id set, so it stays
// out of the Feed, same as every other Party/whosaidit answer).
//
// See supabase/sql/guessme_mode.sql's header comment (decision #1) for the
// one security gap this app's own UI cannot fully close on its own: the
// target's answer text is technically queryable directly against
// public.answers by anyone who knows the room's question_id, because that
// table's RLS predates this mode and is shared by every mode that writes
// into it. This screen never exposes it through any path it controls
// before reveal (guessme_rounds.target_answer_id itself stays null until
// then) — see getGuessmeRound/enterReveal below.
//
// Every Animated.Value in this file is native-driver-only (opacity/
// transform) — no width bars, no JS-driven interpolations sharing a style
// object with a native one. See feedback_animation_rules: mixing native-
// and JS-driven animation in the same style object has crashed this app
// three times; the fix here is structural (nothing to mix), same as
// whosaidit.tsx/impostor.tsx.

import React, { useState, useRef, useEffect, useMemo } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  Animated,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import * as Haptics from "expo-haptics";
import * as Clipboard from "expo-clipboard";
import { safeImpact, safeNotification } from "../../../lib/haptics";
import { playSound } from "../../../lib/sound";
import { Colors, Spacing, Typography, BorderRadius, PartyGameTheme } from "../../../constants/design";
import { useLangStore, useAuthStore, useRoomStore, type Room } from "../../../store";
import { rooms as roomsApi, answers as answersApi, questions as questionsApi } from "../../../lib/supabase";
import { isOwnRoom, shouldEnterFirstRound, startCountdown, canSubmitAnswer } from "../../../lib/roomGuards";
import { ugcErrorMessage } from "../../../lib/ugcErrors";
import type { Enums } from "../../../lib/database.types";
import { translations, LANGS, type Lang } from "../../../lib/i18n";
import { flexRow } from "../../../lib/rtl";
import { Avatar } from "../../../components/Avatar";
import { GameHUD } from "../../../components/GameHUD";
import { PartyDailyHandoff } from "../../../components/PartyDailyHandoff";
import { notePartyRoomPhase } from "../../../lib/partyAnalytics";
import { QuestionAttribution } from "../../../components/QuestionAttribution";
import { useArenas } from "../../../lib/useArenas";
import { arenaTitlePrefix, pressArena } from "../../../lib/plusDecks";
import { useGameEndAd } from "../../../lib/useGameEndAd";
import { RoomStyleBanner } from "../../../components/RoomStyleBanner";
import { showAlert, confirmAlert } from "../../../lib/alert";
import { alertIfUgcError } from "../../../lib/ugcAlert";
import { useRoomLive, useAutoStep } from "../../../lib/useRoomLive";
import { useRoomWatch, pullRoom } from "../../../lib/useRoomWatch";
import { PartyAutoNext, PARTY_AUTO_NEXT_SECONDS } from "../../../components/PartyAutoNext";
import {
  roomTimerSeconds, answerDeadline, waitingOn, autoAdvanceKey, isPresent,
  AUTO_ADVANCE_GRACE_MS,
} from "../../../lib/partyFlow";
import { roomErrorKind, roomErrorText } from "../../../lib/roomErrors";
import { shareRoomInvite } from "../../../lib/share";
import { WaitingOn } from "../../../components/WaitingOn";
import { HostRescueBanner } from "../../../components/HostRescueBanner";
import { TimerToggle } from "../../../components/TimerToggle";

type Phase = "entry" | "lobby" | "answering" | "predicting" | "judging" | "reveal" | "ended";

// target_user_id is nullable: ON DELETE SET NULL fires if the target's
// account is later deleted (see account_deletion_fk_hardening.sql). Every
// read site below must guard against it explicitly — a naive `p.user_id
// === guessmeRound.target_user_id` would accidentally match a GUEST
// participant (also user_id === null) once this is null, wrongly
// resolving a deleted target to a random guest.
type GuessmeRound = { target_user_id: string | null; target_answer_id: string | null };
type PredictionRow = {
  predictor_id: string;
  prediction_text: string;
  is_correct: boolean | null;
  predictor: { username: string; avatar_url: string | null } | null;
};
type RevealPrediction = { predictorId: string; username: string; avatarUrl: string | null; text: string; correct: boolean };
type RevealInfo = { targetUserId: string | null; targetAnswerText: string; predictions: RevealPrediction[] };

// P1.7 — reconciled to the central PartyModeColors entry (party.tsx's
// entry-card identity for this mode) instead of its own divergent hex.
// Text stays white throughout this file — safe here because
// PartyModeColors.guessme.text is already white (see impostor.tsx's
// IMPOSTOR_COLOR comment for the one mode where this wasn't safe).
// One look for every Party game (constants/design.ts PartyGameTheme).
const GUESSME_COLOR = PartyGameTheme.accent;
const GUESSME_COLOR_DARK = PartyGameTheme.accentDark;
// No fixed ANSWER_TIME anymore: relaxed (no countdown for the one who
// answers) unless the host switched "Mit Zeitdruck" on — rooms.timer_seconds.
// 2 players are enough: one answers, the other guesses, roles swap every
// round (was 3).
const MIN_PLAYERS = 2;
const MAX_PLAYERS = 8;
const MAX_CARDS = 8;
const ROUND_RETRY_ATTEMPTS = 3;
const ROUND_RETRY_DELAY_MS = 300;
const FORCE_ADVANCE_DELAY_MS = 30_000;

function entryCardGradient(color: string): [string, string] {
  return [color + "35", Colors.bg];
}

function pickText(q: { text_de: string; text_ar: string; text_en: string | null } | null | undefined, lang: Lang): string {
  if (!q) return "";
  return lang === "AR" ? q.text_ar : lang === "EN" ? (q.text_en ?? q.text_de) : q.text_de;
}

async function refetchParticipants() {
  const room = useRoomStore.getState().room;
  if (!room) return;
  try {
    const rows = await roomsApi.getParticipants(room.id);
    useRoomStore.getState().setParticipants(
      (rows ?? []).map((r: any) => ({
        id: r.id,
        room_id: r.room_id,
        user_id: r.user_id,
        guest_name: r.guest_name,
        score: r.score,
        is_ready: r.is_ready,
        username: r.users?.username ?? null,
        avatar_url: r.users?.avatar_url ?? null,
      }))
    );
  } catch {
    // Best-effort; the list just stays as it was.
  }
}

export default function GuessmeScreen() {
  const arenas = useArenas();
  const insets = useSafeAreaInsets();
  const { lang, setLang } = useLangStore();
  const t = translations[lang];
  const langKey = lang.toLowerCase() as "de" | "ar" | "en";
  const isRtl = lang === "AR";
  const currentUser = useAuthStore((s) => s.user);
  const { prefillCode, autoJoin } = useLocalSearchParams<{ prefillCode?: string; autoJoin?: string }>();

  const { room, participants, isHost, setRoom, setParticipants, setChannel, setIsHost, leaveRoom } = useRoomStore();

  const [phase, setPhase] = useState<Phase>("entry");
  useGameEndAd(phase === "ended", "guessme");
  const [joinInput, setJoinInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [pendingArenaId, setPendingArenaId] = useState<string | null>(null);
  const [codeCopied, setCodeCopied] = useState(false);

  const [input, setInput] = useState("");
  const [timeLeft, setTimeLeft] = useState(0);
  // Timed rooms only: the target's countdown reached zero on this device.
  const [timeUp, setTimeUp] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [myAnswerText, setMyAnswerText] = useState("");
  const [currentQuestion, setCurrentQuestion] = useState<{
    text_de: string; text_ar: string; text_en: string;
    submitted_by_user_id?: string | null; show_author?: boolean; submitter?: { username: string } | null;
  } | null>(null);
  const [guessmeRound, setGuessmeRound] = useState<GuessmeRound | null>(null);

  const [predictionSubmitted, setPredictionSubmitted] = useState(false);

  const [predictions, setPredictions] = useState<PredictionRow[]>([]);
  const [judgeMarks, setJudgeMarks] = useState<Record<string, boolean>>({});

  const [revealInfo, setRevealInfo] = useState<RevealInfo | null>(null);
  const [revealLoading, setRevealLoading] = useState(false);

  // Host force-advance: gates the "Runde beenden"/"Runde überspringen"
  // buttons behind FORCE_ADVANCE_DELAY_MS so they're never a first-resort
  // tap (see MULTIPLAYER_EDGE_CASES.md §4 and the brief that scoped this).
  // Keyed off phase-entry (armForceAdvanceTimer, called from
  // enterAnswering/enterPredicting/enterJudging), not mount — a host who
  // reconnects mid-phase still gets a fresh 30s wait rather than an
  // instant button, since there's no per-phase server timestamp to derive
  // "how long has this actually been stuck" from. Known, accepted
  // imprecision for this minimal pass, not a functional problem: the
  // round was already stuck before they reconnected either way.
  const [forceAdvanceReady, setForceAdvanceReady] = useState(false);
  const forceAdvanceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const lastRoomStateRef = useRef<{ phase: string; round: number } | null>(null);
  // Stops the running countdown (lib/roomGuards.ts startCountdown).
  const timerStopRef = useRef<(() => void) | null>(null);
  // The room THIS screen entered — every game-mode tab stays mounted and
  // shares useRoomStore.room, so effects/timers/submits here must never act
  // on a room another mode's screen put there (lib/roomGuards.ts).
  const ownRoomIdRef = useRef<string | null>(null);
  const isOwn = () => isOwnRoom(useRoomStore.getState().room?.id, ownRoomIdRef.current);
  // "round:question" this client is submitting / has submitted — at most one
  // submit per question. Claimed synchronously before the network request,
  // so a timeout firing while the answer is still being saved (busy/
  // submitted are stale in that closure) can never send it a second time.
  const submitLockRef = useRef<string | null>(null);
  // Fresh values for the countdown's expiry callback (created when the
  // round started — reading state there saw the start values).
  const inputRef = useRef("");
  const submittedRef = useRef(false);
  useEffect(() => { inputRef.current = input; }, [input]);
  useEffect(() => { submittedRef.current = submitted; }, [submitted]);
  const autoJoinDoneRef = useRef<string | null>(null);

  const fadeAnim = useRef(new Animated.Value(1)).current;
  const cardAnims = useRef(Array.from({ length: MAX_CARDS }, () => new Animated.Value(0))).current;
  const targetBannerAnim = useRef(new Animated.Value(0)).current;

  // ── Unmount only ─────────────────────────────────────────────
  useEffect(() => () => {
    stopTimer();
    if (forceAdvanceTimerRef.current) clearTimeout(forceAdvanceTimerRef.current);
    // The shared store's channel may belong to another mode's room by now.
    if (isOwn()) useRoomStore.getState().channel?.unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Pre-fills the join field when arriving here via party.tsx's redirect
  // (a guessme-room code typed into the Party tab's generic join field) —
  // see handleJoin there. Same pattern as couple.tsx. A plain useEffect
  // (not a lazy useState initializer) so it still applies if this tab is
  // already mounted from an earlier visit and the param changes on a
  // fresh push.
  useEffect(() => {
    if (typeof prefillCode === "string" && prefillCode) {
      setJoinInput(prefillCode.toUpperCase().slice(0, 6));
    }
  }, [prefillCode]);

  const armForceAdvanceTimer = () => {
    if (forceAdvanceTimerRef.current) clearTimeout(forceAdvanceTimerRef.current);
    setForceAdvanceReady(false);
    forceAdvanceTimerRef.current = setTimeout(() => setForceAdvanceReady(true), FORCE_ADVANCE_DELAY_MS);
  };

  // ── Single round/phase-transition effect — the whole game loop.
  // Same stale-fetch guard idiom as whosaidit.tsx/impostor.tsx: tracks the
  // room's own (phase, round_number) in a ref so a same-value re-delivery
  // (e.g. a reconnect) never re-dispatches a transition that already ran.
  useEffect(() => {
    if (!room || !isOwnRoom(room.id, ownRoomIdRef.current)) return;
    const prev = lastRoomStateRef.current;
    lastRoomStateRef.current = { phase: room.phase, round: room.round_number };
    if (!prev) return;

    const roundChanged = room.round_number !== prev.round;
    const phaseChanged = room.phase !== prev.phase;
    if (!roundChanged && !phaseChanged) return;

    if (room.phase === "ended") {
      stopTimer();
      setPhase("ended");
      return;
    }
    // Missed the new round's start (lost realtime event, caught up by a
    // resync/useRoomWatch): set up the new round first, then join the
    // phase the room is in by now.
    if (roundChanged && room.phase !== "playing") {
      void enterAnswering().then(() => {
        const now = useRoomStore.getState().room;
        if (!now || !isOwnRoom(now.id, ownRoomIdRef.current)) return;
        stopTimer();
        if (now.phase === "predicting") enterPredicting();
        else if (now.phase === "judging") enterJudging();
        else if (now.phase === "scoring") enterReveal();
      });
      return;
    }
    if (room.phase === "predicting" && !roundChanged) {
      enterPredicting();
      return;
    }
    if (room.phase === "judging" && !roundChanged) {
      enterJudging();
      return;
    }
    if (room.phase === "scoring" && !roundChanged) {
      enterReveal();
      return;
    }
    if (room.phase === "playing" && roundChanged) {
      enterAnswering();
      return;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room?.phase, room?.round_number]);

  // ── Host force-ended the room — non-host players redirect silently back.
  // The host's own client is unaffected: leaveRoom() clears room from
  // Zustand synchronously inside handleLeave, before endRoom's fire-and-
  // forget write could possibly arrive back on the realtime channel.
  // ── Another mode's screen took over the shared room store (or cleared
  // it) while this screen was still in its own room: reset locally only,
  // never leave/end the other room.
  useEffect(() => {
    if (!ownRoomIdRef.current || room?.id === ownRoomIdRef.current) return;
    resetLocalRoomState();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room?.id]);

  useEffect(() => {
    if (room?.phase !== "closed" || !isOwnRoom(room.id, ownRoomIdRef.current)) return;
    handleLeave();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room?.phase]);

  // party_completed (lib/partyAnalytics.ts) — fires the moment THIS
  // screen's own room reaches "ended" after having been seen live,
  // independent of the results animation or the handoff card, so leaving
  // early still counts. Idempotent per room id (memory + AsyncStorage).
  const statsRoomId = room?.id;
  const statsRoomPhase = room?.phase;
  useEffect(() => {
    if (!statsRoomId || !isOwnRoom(statsRoomId, ownRoomIdRef.current)) return;
    notePartyRoomPhase("guessme", statsRoomId, statsRoomPhase);
  }, [statsRoomPhase, statsRoomId]);

  // ── Lobby -> playing: the first round. start_game only flips the phase
  // (round_number stays 1; round 1's target was already set up server-side
  // before the flip), which the transition effect above deliberately
  // ignores ("playing" there means a NEW round) — so without this, nobody
  // ever left the lobby. Same shape as party.tsx/couple.tsx.
  useEffect(() => {
    if (shouldEnterFirstRound(room?.phase, phase, isOwnRoom(room?.id, ownRoomIdRef.current))) {
      enterAnswering();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room?.phase, phase]);

  // The target's countdown — timed rooms only ("Mit Zeitdruck"); relaxed
  // rooms (the default) have none. Anchored to room.round_advanced_at;
  // lib/partyFlow.ts answerDeadline ignores an anchor that can't belong to
  // this round (the previous round's stamp made the question appear with
  // its time already up).
  const startTimer = () => {
    stopTimer();
    setTimeUp(false);
    if (!isOwn()) return;
    const currentRoom = useRoomStore.getState().room;
    const seconds = roomTimerSeconds(currentRoom);
    if (!seconds) return;
    const deadline = answerDeadline({ anchorIso: currentRoom?.round_advanced_at, seconds, nowMs: Date.now() });

    // Handle exists before the first tick; expiry fires exactly once.
    let lastRemaining = Infinity;
    timerStopRef.current = startCountdown(
      deadline,
      (remaining) => {
        if (remaining !== lastRemaining) {
          if (remaining <= 5 && remaining > 0) safeImpact(Haptics.ImpactFeedbackStyle.Light);
          lastRemaining = remaining;
        }
        setTimeLeft(remaining);
      },
      () => {
        timerStopRef.current = null;
        handleTimeUp();
      },
      { now: Date.now, setInterval: (fn, ms) => setInterval(fn, ms), clearInterval: (h) => clearInterval(h as ReturnType<typeof setInterval>) },
    );
  };
  const stopTimer = () => {
    timerStopRef.current?.();
    timerStopRef.current = null;
  };
  // Time's up: whatever the target typed still counts (refs, not the stale
  // state this callback was created with).
  const handleTimeUp = () => {
    stopTimer();
    if (!isOwn()) return;
    setTimeUp(true);
    if (inputRef.current.trim() && !submittedRef.current) void submitAnswer();
  };

  // ── Room actions ───────────────────────────────────────────────
  const enterRoom = (roomRow: Room, host: boolean) => {
    ownRoomIdRef.current = roomRow.id;
    setRoom(roomRow);
    setIsHost(host);
    lastRoomStateRef.current = { phase: roomRow.phase, round: roomRow.round_number };
    refetchParticipants();

    const channel = roomsApi.subscribeToRoom(roomRow.id, {
      onParticipantJoin: refetchParticipants,
      onParticipantUpdate: refetchParticipants,
      onRoomUpdate: (payload: any) => useRoomStore.getState().setRoom(payload.new as Room),
    });
    setChannel(channel);

    if (roomRow.phase === "playing") void enterAnswering().then(restoreOwnProgress);
    else if (roomRow.phase === "predicting") void enterPredicting().then(restoreOwnProgress);
    else if (roomRow.phase === "judging") enterJudging();
    else if (roomRow.phase === "scoring") enterReveal();
    else if (roomRow.phase === "ended") setPhase("ended");
    else setPhase("lobby");
  };

  // Back in a running round ("Zurück ins Spiel", app restart): the
  // target's answer / a guesser's prediction already sent counts.
  const restoreOwnProgress = async () => {
    const me = currentUser?.id;
    const currentRoom = useRoomStore.getState().room;
    if (!me || !currentRoom) return;
    try {
      const rows = await roomsApi.getRoundProgress(currentRoom.id);
      const mine = rows.find((r) => r.user_id === me);
      if (!mine || !isOwn()) return;
      if (currentRoom.phase === "playing" && mine.answered) {
        submitLockRef.current = `${currentRoom.round_number}:${currentRoom.question_id}`;
        stopTimer();
        setSubmitted(true);
        // Answered but the round never moved on (the app died in between):
        // finish the target's own step now.
        void handleCloseAnswering();
      }
      if (currentRoom.phase === "predicting" && mine.acted) setPredictionSubmitted(true);
    } catch {
      // Older database without get_round_progress — nothing to restore.
    }
  };

  // Plain-words create/join/start errors (lib/roomErrors.ts).
  const explainRoomError = (err: unknown, fallbackTitle: string, fallbackMsg: string) => {
    const text = roomErrorText(roomErrorKind(err), t.partyFlow.errors, err);
    showAlert(text ? "" : fallbackTitle, text ?? fallbackMsg);
  };

  const handleCreate = async (arenaId: string) => {
    if (!currentUser) {
      showAlert(t.guessme.notLoggedInTitle, t.guessme.notLoggedInMsg);
      return;
    }
    if (busy) return;
    setBusy(true);
    setPendingArenaId(arenaId);
    try {
      const roomRow = await roomsApi.create({
        tier: "standard",
        mode: "guessme",
        max_players: MAX_PLAYERS,
        category: arenaId === "mixed" ? undefined : arenaId,
      });
      enterRoom(roomRow as Room, true);
    } catch (err) {
      if (alertIfUgcError(err, t)) return;
      console.error("[Guessme] handleCreate failed:", err instanceof Error ? err.message : err);
      explainRoomError(err, t.guessme.createFailedTitle, t.guessme.createFailedMsg);
    } finally {
      setPendingArenaId(null);
      setBusy(false);
    }
  };

  const handleJoin = async (codeOverride?: string) => {
    const code = (codeOverride ?? joinInput).trim().toUpperCase();
    if (code.length < 6) {
      showAlert(t.guessme.invalidCodeTitle, t.guessme.invalidCodeMsg);
      return;
    }
    if (!currentUser) {
      showAlert(t.guessme.notLoggedInTitle, t.guessme.notLoggedInMsg);
      return;
    }
    if (busy) return;
    setBusy(true);
    try {
      const roomRow = await roomsApi.join(code, undefined, "guessme");
      if (roomRow.mode !== "guessme") {
        showAlert("", t.guessme.wrongModeMsg);
        return;
      }
      enterRoom(roomRow as Room, roomRow.host_id === currentUser?.id);
    } catch (err) {
      if (alertIfUgcError(err, t)) return;
      const msg = err instanceof Error ? err.message : "";
      if (msg.includes("Room mode mismatch")) {
        showAlert("", t.guessme.wrongModeMsg);
        return;
      }
      if (msg.includes("requires an account")) {
        showAlert(t.guessme.notLoggedInTitle, t.guessme.notLoggedInMsg);
        return;
      }
      explainRoomError(err, t.guessme.invalidCodeTitle, t.guessme.invalidCodeMsg);
    } finally {
      setBusy(false);
    }
  };

  const handleCopyCode = async () => {
    if (!room) return;
    await Clipboard.setStringAsync(room.code);
    safeImpact(Haptics.ImpactFeedbackStyle.Light);
    setCodeCopied(true);
    setTimeout(() => setCodeCopied(false), 1500);
  };

  const handleShareInvite = async () => {
    if (!room) return;
    try {
      await shareRoomInvite(t.guessme.shareMessage(room.code), "guessme", room.id);
    } catch {
      // Best-effort — the user may have dismissed the share sheet.
    }
  };

  const handleLeave = () => {
    // Bug #9 fix: host leaving ends the room for everyone — same fire-and-forget
    // pattern as party.tsx. Non-hosts just call leaveRoom() and reset locally.
    const currentRoom = useRoomStore.getState().room;
    // Only this screen's own room is ended/left — another mode's room in the
    // shared store stays untouched.
    const ownsStoreRoom = isOwn();
    if (ownsStoreRoom && isHost && currentRoom) {
      roomsApi.endRoom(currentRoom.id, useRoomStore.getState().hostToken ?? undefined).catch(() => {});
    }
    leaveRoomLocally();
  };

  // handleLeave minus endRoom — this client only (PartyDailyHandoff's
  // Daily CTA must never close the room for others). See party.tsx.
  const leaveRoomLocally = () => {
    stopTimer();
    if (forceAdvanceTimerRef.current) clearTimeout(forceAdvanceTimerRef.current);
    setForceAdvanceReady(false);
    if (isOwn()) leaveRoom();
    resetLocalRoomState();
  };

  // This screen's own, local-only state back to the entry screen — never
  // touches the shared room/game stores. Used by handleLeave, and on its
  // own when another mode's screen has taken over the shared room store
  // (effect above): this game is over here, the other one keeps running.
  const resetLocalRoomState = () => {
    submitLockRef.current = null;
    stopTimer();
    if (forceAdvanceTimerRef.current) clearTimeout(forceAdvanceTimerRef.current);
    setForceAdvanceReady(false);
    ownRoomIdRef.current = null;
    setPhase("entry");
    setJoinInput("");
    setInput("");
    setSubmitted(false);
    setMyAnswerText("");
    setCurrentQuestion(null);
    setGuessmeRound(null);
    setPredictionSubmitted(false);
    setPredictions([]);
    setJudgeMarks({});
    setRevealInfo(null);
  };

  // P1.10 — see party.tsx's identical handleExitPress comment.
  const handleExitPress = () => {
    const currentRoom = useRoomStore.getState().room;
    if (isHost && currentRoom) {
      confirmAlert({
        title: t.common.endRoomConfirmTitle,
        message: t.common.endRoomConfirmMsg,
        confirmLabel: t.common.endRoomConfirmYes,
        cancelLabel: t.common.endRoomConfirmCancel,
        destructive: true,
        onConfirm: handleLeave,
      });
      return;
    }
    handleLeave();
  };

  const handleStartGame = async () => {
    if (!room || busy || participants.length < MIN_PLAYERS) return;
    setBusy(true);
    try {
      await roomsApi.startGame(room.id);
    } catch (err) {
      console.error("[Guessme] startGame failed:", err instanceof Error ? err.message : err);
      if (roomErrorKind(err) !== "already_started") explainRoomError(err, t.guessme.createFailedTitle, t.guessme.createFailedMsg);
    } finally {
      setBusy(false);
    }
  };

  // ── Answering ────────────────────────────────────────────────
  // getGuessmeRound tells this client who's answering this round — a short
  // retry loop covers the (in practice, race-free — see
  // room-actions/index.ts's advance_round comment for why guessme's
  // start_guessme_round call is ordered to avoid it entirely) window right
  // after a round starts, purely as defensive insurance, not because a
  // known race requires it.
  const fetchGuessmeRoundWithRetry = async (roomId: string, roundNumber: number): Promise<GuessmeRound | null> => {
    for (let attempt = 0; attempt < ROUND_RETRY_ATTEMPTS; attempt++) {
      try {
        const gr = await roomsApi.getGuessmeRound(roomId, roundNumber);
        if (gr) return gr;
      } catch (err) {
        console.error("[Guessme] getGuessmeRound failed:", err instanceof Error ? err.message : err);
      }
      await new Promise((resolve) => setTimeout(resolve, ROUND_RETRY_DELAY_MS));
    }
    return null;
  };

  const enterAnswering = async () => {
    stopTimer();
    armForceAdvanceTimer();
    setInput("");
    inputRef.current = "";
    submittedRef.current = false;
    setSubmitted(false);
    setMyAnswerText("");
    setCurrentQuestion(null);
    setGuessmeRound(null);
    setPredictionSubmitted(false);
    setPredictions([]);
    setJudgeMarks({});
    setRevealInfo(null);
    setPhase("answering");
    const currentRoom = useRoomStore.getState().room;
    if (!currentRoom) return;
    const [q, gr] = await Promise.all([
      currentRoom.question_id ? questionsApi.getById(currentRoom.question_id).catch(() => null) : Promise.resolve(null),
      fetchGuessmeRoundWithRetry(currentRoom.id, currentRoom.round_number),
    ]);
    if (q) setCurrentQuestion(q as any);
    setGuessmeRound(gr);
    if (gr?.target_user_id === currentUser?.id) startTimer();
  };

  const submitAnswer = async () => {
    if (!isOwn()) return;
    const currentRoom = useRoomStore.getState().room;
    const text = inputRef.current.trim();
    if (!text || submittedRef.current || !currentRoom?.question_id) return;
    const submitKey = `${currentRoom.round_number}:${currentRoom.question_id}`;
    if (!canSubmitAnswer({ questionId: submitKey, submittedQuestionId: submitLockRef.current, timedOut: false, alreadyAnsweredOnServer: false })) return;
    submitLockRef.current = submitKey;
    safeImpact(Haptics.ImpactFeedbackStyle.Medium);
    playSound("submit");
    setBusy(true);
    try {
      await answersApi.submit({
        question_id: currentRoom.question_id,
        text,
        // No style-pick step in this mode — same as every other
        // Party/group mode now (see app/(tabs)/index.tsx's daily flow,
        // the first place this went null).
        style: null,
        language: lang.toLowerCase() as Enums<"language_code">,
        room_id: currentRoom.id,
      });
      setMyAnswerText(text);
      stopTimer();
      submittedRef.current = true;
      setSubmitted(true);
      await handleCloseAnswering();
    } catch (err) {
      console.error("[Guessme] submitAnswer failed:", err instanceof Error ? err.message : err);
      // Not saved — release the lock so the player can try again.
      if (submitLockRef.current === submitKey) submitLockRef.current = null;
      // Content filter / block / suspension (lib/ugcErrors.ts): say why.
      const safetyMsg = ugcErrorMessage(err, t.safety);
      showAlert(safetyMsg ? "" : t.guessme.createFailedTitle, safetyMsg ?? t.guessme.createFailedMsg);
    } finally {
      setBusy(false);
    }
  };

  // Self-triggered by the target right after their own submit succeeds —
  // nothing left for them to decide at this point, unlike
  // handleStartJudging below. A couple of quiet retries cover a transient
  // network hiccup; a persistent failure just leaves the target on a
  // brief spinner, logged, same "best-effort, not a new sync mechanism"
  // posture as every other close_* action in this app.
  const handleCloseAnswering = async (attempts = 2) => {
    const currentRoom = useRoomStore.getState().room;
    if (!currentRoom) return;
    for (let i = 0; i < attempts; i++) {
      try {
        await roomsApi.closeGuessmeAnswering(currentRoom.id);
        return;
      } catch (err) {
        console.error("[Guessme] closeGuessmeAnswering failed:", err instanceof Error ? err.message : err);
        if (i < attempts - 1) await new Promise((resolve) => setTimeout(resolve, 400));
      }
    }
  };

  // Host-only escape hatch, only reachable after forceAdvanceReady flips
  // (see armForceAdvanceTimer) — the target never answered this round at
  // all, so there's nothing to score; this skips straight to the next
  // round with a new target (see room-actions/index.ts's
  // host_force_skip_guessme_round).
  const handleForceSkipRound = async () => {
    const currentRoom = useRoomStore.getState().room;
    if (!currentRoom || busy) return;
    setBusy(true);
    try {
      await roomsApi.hostForceSkipGuessmeRound(currentRoom.id);
    } catch (err) {
      console.error("[Guessme] hostForceSkipGuessmeRound failed:", err instanceof Error ? err.message : err);
      showAlert(t.guessme.createFailedTitle, t.guessme.createFailedMsg);
    } finally {
      setBusy(false);
    }
  };

  // ── Predicting ───────────────────────────────────────────────
  const enterPredicting = async () => {
    stopTimer();
    armForceAdvanceTimer();
    setPredictionSubmitted(false);
    setInput("");
    setPhase("predicting");
    const currentRoom = useRoomStore.getState().room;
    if (!currentRoom) return;
    const [q, gr] = await Promise.all([
      currentRoom.question_id ? questionsApi.getById(currentRoom.question_id).catch(() => null) : Promise.resolve(null),
      roomsApi.getGuessmeRound(currentRoom.id, currentRoom.round_number).catch(() => null),
    ]);
    if (q) setCurrentQuestion(q as any);
    if (gr) setGuessmeRound(gr);
  };

  const submitPrediction = async () => {
    const currentRoom = useRoomStore.getState().room;
    if (!input.trim() || busy || !currentRoom) return;
    safeImpact(Haptics.ImpactFeedbackStyle.Medium);
    playSound("submit");
    setBusy(true);
    try {
      await roomsApi.submitPrediction(currentRoom.id, currentRoom.round_number, input.trim());
      setPredictionSubmitted(true);
      live.refreshProgress();
    } catch (err) {
      console.error("[Guessme] submitPrediction failed:", err instanceof Error ? err.message : err);
      showAlert(t.guessme.createFailedTitle, t.guessme.createFailedMsg);
    } finally {
      setBusy(false);
    }
  };

  const handleStartJudging = async () => {
    const currentRoom = useRoomStore.getState().room;
    if (!currentRoom || busy) return;
    setBusy(true);
    try {
      await roomsApi.closeGuessmePredicting(currentRoom.id);
    } catch (err) {
      console.error("[Guessme] closeGuessmePredicting failed:", err instanceof Error ? err.message : err);
    } finally {
      setBusy(false);
    }
  };

  // Host-only escape hatch, only reachable after forceAdvanceReady flips —
  // the target answered but left before ever tapping "start judging"
  // (handleStartJudging above). Whatever predictions already came in just
  // proceed into judging normally; nothing here scores anything (see
  // room-actions/index.ts's host_force_close_guessme_predicting).
  const handleForceClosePredicting = async () => {
    const currentRoom = useRoomStore.getState().room;
    if (!currentRoom || busy) return;
    setBusy(true);
    try {
      await roomsApi.hostForceCloseGuessmePredicting(currentRoom.id);
    } catch (err) {
      console.error("[Guessme] hostForceCloseGuessmePredicting failed:", err instanceof Error ? err.message : err);
    } finally {
      setBusy(false);
    }
  };

  // ── Judging ──────────────────────────────────────────────────
  const enterJudging = async () => {
    armForceAdvanceTimer();
    setPhase("judging");
    const currentRoom = useRoomStore.getState().room;
    if (!currentRoom) return;
    let gr: GuessmeRound | null = null;
    try {
      gr = await roomsApi.getGuessmeRound(currentRoom.id, currentRoom.round_number);
    } catch (err) {
      console.error("[Guessme] getGuessmeRound failed:", err instanceof Error ? err.message : err);
    }
    if (gr) setGuessmeRound(gr);
    if (gr?.target_user_id === currentUser?.id) {
      // myAnswerText is only ever populated locally by this session's own
      // submitAnswer — a target who reloads, backgrounds, or joins mid-
      // round straight into 'judging' (see enterRoom's initial dispatch)
      // would otherwise see their own pinned answer render blank. This is
      // the target reading their OWN answer (answers.getOwnForQuestion,
      // user_id-scoped), unrelated to the reveal-secrecy design above.
      if (!myAnswerText && currentRoom.question_id) {
        try {
          const mine = await answersApi.getOwnForQuestion(currentRoom.question_id, currentUser!.id);
          if (mine?.text) setMyAnswerText(mine.text);
        } catch (err) {
          console.error("[Guessme] getOwnForQuestion failed:", err instanceof Error ? err.message : err);
        }
      }
      try {
        const preds = await roomsApi.getGuessmePredictions(currentRoom.id, currentRoom.round_number);
        const rows = preds as unknown as PredictionRow[];
        setPredictions(rows);
        const marks: Record<string, boolean> = {};
        for (const p of rows) marks[p.predictor_id] = false;
        setJudgeMarks(marks);
      } catch (err) {
        console.error("[Guessme] getGuessmePredictions failed:", err instanceof Error ? err.message : err);
        setPredictions([]);
      }
    }
  };

  const toggleJudgeMark = (predictorId: string) => {
    safeImpact(Haptics.ImpactFeedbackStyle.Light);
    setJudgeMarks((prev) => ({ ...prev, [predictorId]: !prev[predictorId] }));
  };

  const handleFinishJudging = async () => {
    const currentRoom = useRoomStore.getState().room;
    if (!currentRoom || busy) return;
    setBusy(true);
    try {
      const results = predictions.map((p) => ({ predictor_id: p.predictor_id, is_correct: !!judgeMarks[p.predictor_id] }));
      await roomsApi.judgePredictions(currentRoom.id, currentRoom.round_number, results);
    } catch (err) {
      console.error("[Guessme] judgePredictions failed:", err instanceof Error ? err.message : err);
      showAlert(t.guessme.createFailedTitle, t.guessme.createFailedMsg);
    } finally {
      setBusy(false);
    }
  };

  // Host-only escape hatch, only reachable after forceAdvanceReady flips —
  // the target left during judging itself, the worst stall in
  // MULTIPLAYER_EDGE_CASES.md (§4). Reuses judge_predictions' own
  // unmarked-defaults-to-miss path via an empty result set, same as
  // handleFinishJudging above but without needing the target's own marks
  // (see supabase/sql/multiplayer_stall_hardening.sql's
  // host_force_judge_predictions).
  const handleForceJudging = async () => {
    const currentRoom = useRoomStore.getState().room;
    if (!currentRoom || busy) return;
    setBusy(true);
    try {
      await roomsApi.hostForceJudgePredictions(currentRoom.id, currentRoom.round_number);
    } catch (err) {
      console.error("[Guessme] hostForceJudgePredictions failed:", err instanceof Error ? err.message : err);
      showAlert(t.guessme.createFailedTitle, t.guessme.createFailedMsg);
    } finally {
      setBusy(false);
    }
  };

  // ── Reveal ───────────────────────────────────────────────────
  const playRevealAnimation = (count: number) => {
    cardAnims.forEach((v) => v.setValue(0));
    targetBannerAnim.setValue(0);
    for (let i = 0; i < Math.min(count, MAX_CARDS); i++) {
      Animated.sequence([
        Animated.delay(i * 350),
        Animated.spring(cardAnims[i], { toValue: 1, friction: 7, useNativeDriver: true }),
      ]).start();
    }
    Animated.sequence([
      Animated.delay(Math.min(count, MAX_CARDS) * 350 + 300),
      Animated.spring(targetBannerAnim, { toValue: 1, friction: 6, useNativeDriver: true }),
    ]).start();
  };

  // Every client independently rebuilds the reveal from raw RLS-readable
  // rows once phase='scoring' — same pattern as impostor.tsx's
  // enterReveal: judge_predictions' RETURNS TABLE only ever reaches the
  // target who called it, so this is the one path every client (target
  // included) actually renders from.
  const enterReveal = async () => {
    const currentRoom = useRoomStore.getState().room;
    if (!currentRoom) return;
    setRevealLoading(true);
    let predCount = 0;
    try {
      const [gr, preds] = await Promise.all([
        roomsApi.getGuessmeRound(currentRoom.id, currentRoom.round_number),
        roomsApi.getGuessmePredictions(currentRoom.id, currentRoom.round_number),
      ]);
      const rows = preds as unknown as PredictionRow[];
      predCount = rows.length;
      let targetAnswerText = "";
      if (gr?.target_answer_id) {
        const ans = await answersApi.getById(gr.target_answer_id).catch(() => null);
        targetAnswerText = (ans as any)?.text ?? "";
      }
      if (gr) setGuessmeRound(gr);
      setRevealInfo({
        targetUserId: gr?.target_user_id ?? null,
        targetAnswerText,
        predictions: rows.map((p) => ({
          predictorId: p.predictor_id,
          username: p.predictor?.username ?? "?",
          avatarUrl: p.predictor?.avatar_url ?? null,
          text: p.prediction_text,
          correct: !!p.is_correct,
        })),
      });
    } catch (err) {
      console.error("[Guessme] enterReveal fetch failed:", err instanceof Error ? err.message : err);
      setRevealInfo(null);
    } finally {
      setRevealLoading(false);
    }
    await refetchParticipants();
    setPhase("reveal");
    playRevealAnimation(predCount);
  };

  const handleAdvanceRound = async () => {
    if (!room || busy) return;
    setBusy(true);
    try {
      await roomsApi.advanceRound(room.id);
      void pullRoom(room.id);
    } catch (err) {
      console.error("[Guessme] advanceRound failed:", err instanceof Error ? err.message : err);
    } finally {
      setBusy(false);
    }
  };

  // is_correct is already server-authoritative (judge_predictions wrote
  // it) — this is purely a display-side tally, not a recomputation of the
  // scoring rule itself (unlike impostor.tsx's revealComputed, which does
  // have to recompute a vote tally client-side).
  const revealComputed = useMemo(() => {
    if (!revealInfo) return null;
    const correctCount = revealInfo.predictions.filter((p) => p.correct).length;
    return { correctCount, targetXp: correctCount * 3 };
  }, [revealInfo]);

  const switchLang = (l: Lang) => {
    if (l === lang) return;
    Animated.sequence([
      Animated.timing(fadeAnim, { toValue: 0, duration: 100, useNativeDriver: true }),
      Animated.timing(fadeAnim, { toValue: 1, duration: 200, useNativeDriver: true }),
    ]).start();
    setLang(l);
  };

  const sortedParticipants = useMemo(
    () => [...participants].sort((a, b) => (b.score ?? 0) - (a.score ?? 0)),
    [participants]
  );

  const isTarget = !!currentUser && guessmeRound?.target_user_id === currentUser.id;
  // guessmeRound?.target_user_id == null guard is load-bearing, not
  // defensive style: without it, a null target_user_id (deleted account)
  // would match the first guest participant found (user_id also null).
  const targetParticipant = useMemo(
    () =>
      guessmeRound?.target_user_id == null
        ? null
        : participants.find((p) => p.user_id === guessmeRound.target_user_id) ?? null,
    [participants, guessmeRound]
  );
  // ── Live table state: who's here, who's done (lib/useRoomLive.ts,
  // supabase/sql/party_rescue.sql) ───────────────────────────────
  const ownRoomNow = isOwnRoom(room?.id, ownRoomIdRef.current);
  const inRoom = !!room && ownRoomNow && phase !== "entry" && phase !== "ended";
  useRoomWatch(inRoom ? room?.id : null, inRoom);
  const live = useRoomLive(inRoom ? room?.id : null, {
    presenceEnabled: inRoom,
    progressEnabled: inRoom && phase === "predicting",
    progressKey: room ? `${room.round_number}:${phase}` : null,
  });
  const playerIds = useMemo(
    () => participants.map((p) => p.user_id).filter((id): id is string => !!id),
    [participants]
  );
  const waitingPlayers = useMemo(
    () => participants
      .filter((p) => !!p.user_id)
      .map((p) => ({ userId: p.user_id as string, name: p.username ?? "?", avatarUrl: p.avatar_url ?? null })),
    [participants]
  );
  const targetId = guessmeRound?.target_user_id ?? null;
  // The one whose turn it is has stopped checking in — the host gets the
  // skip/close buttons right away instead of after FORCE_ADVANCE_DELAY_MS.
  const targetAway = !!targetId && !!live.presence && !isPresent(live.presence, targetId);
  const hostCanForce = isHost && (forceAdvanceReady || targetAway);
  const predictingWait = phase === "predicting" && live.progress && targetId
    ? waitingOn({ playerIds, progress: live.progress, presence: live.presence, kind: "acted", exclude: [targetId] })
    : null;
  const timerSeconds = roomTimerSeconds(room);
  const hostName = participants.find((p) => !!room?.host_id && p.user_id === room.host_id)?.username ?? "?";

  // Everyone at the table has guessed → judging starts by itself: from the
  // target's own app, or — target gone — from the host's (the host's
  // force path). Once per round.
  const stepKey = (step: string) => (room && inRoom ? autoAdvanceKey(room.id, room.round_number, step) : null);
  useAutoStep(stepKey("predicting-done"), isTarget && phase === "predicting" && !!predictingWait?.allDone, AUTO_ADVANCE_GRACE_MS, () => {
    const r = useRoomStore.getState().room;
    if (r && isOwn()) roomsApi.closeGuessmePredicting(r.id).catch(() => undefined);
  });
  useAutoStep(
    stepKey("predicting-done-target-away"),
    isHost && !isTarget && targetAway && phase === "predicting" && !!predictingWait?.allDone,
    AUTO_ADVANCE_GRACE_MS,
    () => {
      const r = useRoomStore.getState().room;
      if (r && isOwn()) roomsApi.hostForceCloseGuessmePredicting(r.id).catch(() => undefined);
    },
  );
  // Reveal -> next round on its own (PartyAutoNext shows the countdown).
  useAutoStep(
    phase === "reveal" ? stepKey("reveal-next") : null,
    isHost && phase === "reveal" && !revealLoading,
    PARTY_AUTO_NEXT_SECONDS * 1000,
    () => { void handleAdvanceRound(); },
  );

  // "Zurück ins Spiel" from the Party tab lands here with ?autoJoin=CODE.
  useEffect(() => {
    if (typeof autoJoin !== "string" || !autoJoin || autoJoinDoneRef.current === autoJoin) return;
    if (phase !== "entry" || busy || !currentUser) return;
    autoJoinDoneRef.current = autoJoin;
    void handleJoin(autoJoin);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoJoin, phase, busy, currentUser?.id]);

  // Same null-guard reasoning as targetParticipant above.
  const revealTargetParticipant = useMemo(
    () =>
      revealInfo?.targetUserId == null
        ? null
        : participants.find((p) => p.user_id === revealInfo.targetUserId) ?? null,
    [participants, revealInfo]
  );

  // ── GameHUD props — pure display mapping over already-existing state.
  // See components/GameHUD.tsx: never feed it anything this viewer isn't
  // already safe to see. Non-targets never get hudTimerSeconds (matches
  // the original body: the countdown was only ever rendered inside the
  // isTarget branch) — this preserves that secrecy boundary exactly.
  const hudPhaseLabel =
    phase === "judging" ? t.guessme.judgingTitle :
    phase === "reveal"  ? t.guessme.revealTitle :
    undefined;
  const hudRoundLabel =
    (phase === "answering" || phase === "predicting") && room
      ? t.guessme.roundLabel(room.round_number, room.total_rounds)
      : undefined;
  const hudRoundCompact =
    (phase === "answering" || phase === "predicting") && room
      ? `${room.round_number}/${room.total_rounds}`
      : undefined;
  const hudTimerSeconds = phase === "answering" && isTarget && !submitted && timerSeconds ? timeLeft : undefined;
  const hudStatusLabel = phase === "answering" && isTarget && !timerSeconds ? t.partyFlow.relaxedBadge : undefined;
  const hudPlayersLabel = phase === "lobby" ? `${participants.length}/${MAX_PLAYERS}` : undefined;

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 12 }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* ── HUD ─────────────────────────────────────────── */}
        <GameHUD
          isRtl={isRtl}
          modeTitle={t.guessme.entryTitle}
          roomCode={phase !== "entry" && room ? room.code : undefined}
          phaseLabel={hudPhaseLabel}
          roundLabel={hudRoundLabel}
          roundCompact={hudRoundCompact}
          timerSeconds={hudTimerSeconds}
          playersLabel={hudPlayersLabel}
          statusLabel={hudStatusLabel}
          onExit={phase !== "entry" ? handleExitPress : undefined}
          accentColor={GUESSME_COLOR}
          accessory={
            <View style={styles.langPill}>
              {LANGS.map((l) => (
                <TouchableOpacity key={l} onPress={() => switchLang(l)}
                  style={[styles.langBtn, lang === l && styles.langBtnOn]} activeOpacity={0.7}>
                  <Text style={[styles.langTxt, lang === l && styles.langTxtOn]}>{l}</Text>
                </TouchableOpacity>
              ))}
            </View>
          }
        />

        {inRoom && (
          <HostRescueBanner
            room={room}
            myUserId={currentUser?.id ?? null}
            presence={live.presence}
            hostName={hostName}
            isRtl={isRtl}
            t={t.partyFlow}
          />
        )}

        <Animated.View style={{ opacity: fadeAnim }}>

          {/* ══════════════ ENTRY ══════════════ */}
          {phase === "entry" && (
            <View style={styles.entryWrap}>
              <Text style={styles.entryEmoji}>🔮</Text>
              <Text style={[styles.entryTitle, isRtl && styles.rtl]}>{t.guessme.entryTitle}</Text>
              <Text style={[styles.entrySub, isRtl && styles.rtl]}>{t.guessme.entrySub}</Text>

              <Text style={[styles.sectionLabel, isRtl && styles.rtl]}>{t.guessme.pickCategoryTitle}</Text>
              <View style={[styles.modeGrid, flexRow(isRtl)]}>
                {arenas.map((a) => {
                  const isMixed = a.id === "mixed";
                  const title = isMixed ? t.guessme.freePlayTitle : arenaTitlePrefix(a) + a.names[langKey];
                  const subtitle = isMixed ? t.guessme.freePlaySubtitle : t.guessme.arenaCardSubtitle(a.names[langKey]);
                  return (
                    <TouchableOpacity
                      key={a.id}
                      onPress={() => pressArena(a, handleCreate)}
                      activeOpacity={0.85}
                      disabled={busy}
                      style={styles.modeCardWrap}
                    >
                      <LinearGradient
                        colors={entryCardGradient(GUESSME_COLOR)}
                        start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
                        style={[styles.entryModeCard, { borderColor: GUESSME_COLOR + "40" }]}
                      >
                        <Text style={styles.entryModeCardEmoji}>{a.icon}</Text>
                        <Text style={[styles.entryModeCardTitle, isRtl && styles.rtl]} numberOfLines={1}>{title}</Text>
                        <Text style={[styles.entryModeCardSub, isRtl && styles.rtl]} numberOfLines={2}>{subtitle}</Text>
                        {pendingArenaId === a.id && <ActivityIndicator color="#fff" />}
                      </LinearGradient>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <View style={[styles.dividerRow, flexRow(isRtl)]}>
                <View style={styles.dividerLine} />
                <Text style={styles.dividerTxt}>{t.guessme.orJoin}</Text>
                <View style={styles.dividerLine} />
              </View>

              <View style={[styles.joinRow, flexRow(isRtl)]}>
                <TextInput
                  // P1.10 — join code stays LTR regardless of app language.
                  style={styles.codeInput}
                  placeholder={t.guessme.codePlaceholder}
                  placeholderTextColor={Colors.muted}
                  value={joinInput}
                  onChangeText={(text) => setJoinInput(text.toUpperCase().slice(0, 6))}
                  autoCapitalize="characters"
                  maxLength={6}
                />
                <TouchableOpacity
                  style={[styles.joinBtn, (joinInput.trim().length < 6 || busy) && styles.joinBtnOff]}
                  onPress={() => handleJoin()}
                  disabled={joinInput.trim().length < 6 || busy}
                  activeOpacity={0.85}
                >
                  <Text style={styles.joinBtnTxt}>{t.guessme.join}</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {/* ══════════════ LOBBY ══════════════ */}
          {phase === "lobby" && room && <RoomStyleBanner code={room.code} />}
          {phase === "lobby" && room && (
            <View>
              <LinearGradient
                colors={[GUESSME_COLOR, GUESSME_COLOR_DARK]}
                start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
                style={styles.codeCard}
              >
                <Text style={styles.codeCardLabel}>{t.guessme.roomCodeLabel}</Text>
                <Text style={styles.codeCardCode}>{room.code}</Text>
                <Text style={styles.codeCardHint}>{t.guessme.shareCode}</Text>
                <View style={[styles.codeActionsRow, flexRow(isRtl)]}>
                  <TouchableOpacity onPress={handleCopyCode} style={styles.codeActionBtn} activeOpacity={0.8}>
                    <Text style={styles.codeActionBtnTxt}>{codeCopied ? t.guessme.copiedConfirm : t.guessme.copyCode}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={handleShareInvite} style={styles.codeActionBtn} activeOpacity={0.8}>
                    <Text style={styles.codeActionBtnTxt}>{t.guessme.shareInvite}</Text>
                  </TouchableOpacity>
                </View>
              </LinearGradient>

              <Text style={[styles.playersReadyTxt, isRtl && styles.rtl]}>{t.guessme.playersReady(participants.length)}</Text>
              <View style={styles.playersGrid}>
                {participants.map((p) => (
                  <View key={p.id} style={[styles.playerChip, flexRow(isRtl), p.user_id === currentUser?.id && styles.playerChipYou]}>
                    <Avatar uri={p.avatar_url} label={p.username ?? "?"} size={26} />
                    <Text style={styles.playerName}>
                      {p.username ?? "?"}{p.user_id === room.host_id ? " 👑" : ""}
                    </Text>
                  </View>
                ))}
              </View>

              <TimerToggle room={room} isHost={isHost} isRtl={isRtl} t={t.partyFlow} accentColor={GUESSME_COLOR} />

              {isHost ? (
                <>
                  <TouchableOpacity
                    onPress={handleStartGame}
                    disabled={busy || participants.length < MIN_PLAYERS}
                    activeOpacity={0.85}
                  >
                    <LinearGradient
                      colors={[GUESSME_COLOR, GUESSME_COLOR_DARK]}
                      start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
                      style={[styles.submitBtn, (busy || participants.length < MIN_PLAYERS) && styles.submitBtnOff]}
                    >
                      {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.submitBtnTxt}>{t.guessme.startGame}</Text>}
                    </LinearGradient>
                  </TouchableOpacity>
                  {participants.length < MIN_PLAYERS && (
                    <Text style={[styles.minPlayersHint, isRtl && styles.rtl]}>{t.guessme.minPlayersHint(participants.length)}</Text>
                  )}
                </>
              ) : (
                <Text style={[styles.waitingTxt, isRtl && styles.rtl]}>{t.guessme.hostHint}</Text>
              )}
            </View>
          )}

          {/* ══════════════ ANSWERING ══════════════ */}
          {phase === "answering" && room && (
            <View style={styles.answerWrap}>
              {!currentQuestion || !guessmeRound ? (
                <ActivityIndicator color={GUESSME_COLOR} style={{ marginVertical: Spacing.lg }} />
              ) : isTarget ? (
                <>
                  <Text style={[styles.yourTurnTxt, { color: GUESSME_COLOR }, isRtl && styles.rtl]}>{t.guessme.yourTurnLabel}</Text>
                  <Text style={[styles.questionTxt, isRtl && styles.rtl]}>{pickText(currentQuestion, lang)}</Text>
                  <QuestionAttribution
                    lang={lang}
                    submittedByUserId={currentQuestion?.submitted_by_user_id}
                    showAuthor={currentQuestion?.show_author}
                    submitterUsername={currentQuestion?.submitter?.username}
                  />

                  {!submitted ? (
                    <>
                      {timeUp && <Text style={[styles.timeUpTxt, isRtl && styles.rtl]}>{t.partyFlow.timeUpMoveOn}</Text>}
                      <TextInput
                        style={[styles.answerInput, isRtl && styles.rtl]}
                        placeholder={t.guessme.placeholder}
                        placeholderTextColor={Colors.muted}
                        value={input}
                        onChangeText={(text) => setInput(text.slice(0, 80))}
                        multiline
                        maxLength={80}
                      />
                      <TouchableOpacity onPress={submitAnswer} disabled={!input.trim() || busy} activeOpacity={0.85}>
                        <LinearGradient
                          colors={[GUESSME_COLOR, GUESSME_COLOR_DARK]}
                          start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
                          style={[styles.submitBtn, (!input.trim() || busy) && styles.submitBtnOff]}
                        >
                          {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.submitBtnTxt}>{t.guessme.submit}</Text>}
                        </LinearGradient>
                      </TouchableOpacity>
                    </>
                  ) : (
                    <View style={styles.waitingCard}>
                      <ActivityIndicator color={GUESSME_COLOR} />
                    </View>
                  )}
                </>
              ) : (
                <View style={styles.waitingCard}>
                  <Text style={[styles.questionTxt, isRtl && styles.rtl]}>{pickText(currentQuestion, lang)}</Text>
                  <QuestionAttribution
                    lang={lang}
                    submittedByUserId={currentQuestion?.submitted_by_user_id}
                    showAuthor={currentQuestion?.show_author}
                    submitterUsername={currentQuestion?.submitter?.username}
                  />
                  <Avatar uri={targetParticipant?.avatar_url ?? null} label={targetParticipant?.username ?? (guessmeRound?.target_user_id === null ? t.party.deletedUserLabel : "?")} size={40} />
                  <ActivityIndicator color={GUESSME_COLOR} />
                  <Text style={[styles.waitingTxt, isRtl && styles.rtl]}>
                    {t.guessme.waitingForTargetLabel(targetParticipant?.username ?? (guessmeRound?.target_user_id === null ? t.party.deletedUserLabel : "?"))}
                  </Text>
                  {hostCanForce && (
                    <View style={styles.forceAdvanceWrap}>
                      <Text style={[styles.forceAdvanceWarning, isRtl && styles.rtl]}>{t.guessme.forceSkipWarning}</Text>
                      <TouchableOpacity onPress={handleForceSkipRound} disabled={busy} activeOpacity={0.85}>
                        <View style={styles.forceAdvanceBtn}>
                          <Text style={styles.forceAdvanceBtnTxt}>{t.guessme.forceSkipBtn}</Text>
                        </View>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              )}
            </View>
          )}

          {/* ══════════════ PREDICTING ══════════════ */}
          {phase === "predicting" && room && (
            <View style={styles.answerWrap}>
              {isTarget ? (
                <View style={styles.waitingCard}>
                  {!predictingWait?.allDone && <ActivityIndicator color={GUESSME_COLOR} />}
                  <Text style={[styles.waitingTxt, isRtl && styles.rtl]}>{t.guessme.waitingForPredictions}</Text>
                  <WaitingOn isRtl={isRtl} t={t.partyFlow} players={waitingPlayers} result={predictingWait} accentColor={GUESSME_COLOR} />
                  <TouchableOpacity onPress={handleStartJudging} disabled={busy} activeOpacity={0.85}>
                    <View style={[styles.hostBtn, { borderColor: GUESSME_COLOR }]}>
                      <Text style={[styles.hostBtnTxt, { color: GUESSME_COLOR }]}>{t.guessme.startJudgingBtn}</Text>
                    </View>
                  </TouchableOpacity>
                </View>
              ) : (
                <>
                  <Text style={[styles.questionTxt, isRtl && styles.rtl]}>{pickText(currentQuestion, lang)}</Text>
                  <QuestionAttribution
                    lang={lang}
                    submittedByUserId={currentQuestion?.submitted_by_user_id}
                    showAuthor={currentQuestion?.show_author}
                    submitterUsername={currentQuestion?.submitter?.username}
                  />
                  <Text style={[styles.predictTitleTxt, isRtl && styles.rtl]}>{t.guessme.predictTitle}</Text>
                  <Text style={[styles.predictSubTxt, isRtl && styles.rtl]}>{t.guessme.predictSub(targetParticipant?.username ?? (guessmeRound?.target_user_id === null ? t.party.deletedUserLabel : "?"))}</Text>

                  {!predictionSubmitted ? (
                    <>
                      <TextInput
                        style={[styles.answerInput, isRtl && styles.rtl]}
                        placeholder={t.guessme.predictPlaceholder}
                        placeholderTextColor={Colors.muted}
                        value={input}
                        onChangeText={(text) => setInput(text.slice(0, 80))}
                        multiline
                        maxLength={80}
                      />
                      <TouchableOpacity onPress={submitPrediction} disabled={!input.trim() || busy} activeOpacity={0.85}>
                        <LinearGradient
                          colors={[GUESSME_COLOR, GUESSME_COLOR_DARK]}
                          start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
                          style={[styles.submitBtn, (!input.trim() || busy) && styles.submitBtnOff]}
                        >
                          {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.submitBtnTxt}>{t.guessme.submitPredictionBtn}</Text>}
                        </LinearGradient>
                      </TouchableOpacity>
                    </>
                  ) : (
                    <View style={styles.waitingCard}>
                      {!predictingWait?.allDone && <ActivityIndicator color={GUESSME_COLOR} />}
                      <Text style={[styles.waitingTxt, isRtl && styles.rtl]}>{t.guessme.predictionSubmittedWaiting}</Text>
                      <WaitingOn isRtl={isRtl} t={t.partyFlow} players={waitingPlayers} result={predictingWait} accentColor={GUESSME_COLOR} />
                    </View>
                  )}

                  {hostCanForce && (
                    <View style={styles.forceAdvanceWrap}>
                      <Text style={[styles.forceAdvanceWarning, isRtl && styles.rtl]}>{t.guessme.forceCloseWarning}</Text>
                      <TouchableOpacity onPress={handleForceClosePredicting} disabled={busy} activeOpacity={0.85}>
                        <View style={styles.forceAdvanceBtn}>
                          <Text style={styles.forceAdvanceBtnTxt}>{t.guessme.forceCloseBtn}</Text>
                        </View>
                      </TouchableOpacity>
                    </View>
                  )}
                </>
              )}
            </View>
          )}

          {/* ══════════════ JUDGING ══════════════ */}
          {phase === "judging" && room && (
            <View style={styles.guessWrap}>
              {isTarget ? (
                <>
                  <Text style={[styles.accusingSubTxt, isRtl && styles.rtl]}>{t.guessme.judgingSub}</Text>

                  <View style={[styles.guessCard, styles.guessCardMine]}>
                    <Text style={styles.yourAnswerLabel}>{t.guessme.yourAnswerLabel}</Text>
                    <Text style={[styles.guessCardTxt, isRtl && styles.rtl]}>{myAnswerText}</Text>
                  </View>

                  {predictions.map((p) => {
                    const hit = !!judgeMarks[p.predictor_id];
                    return (
                      <TouchableOpacity
                        key={p.predictor_id}
                        onPress={() => toggleJudgeMark(p.predictor_id)}
                        activeOpacity={0.85}
                        style={[
                          styles.voteCard,
                          hit
                            ? { borderColor: GUESSME_COLOR, backgroundColor: GUESSME_COLOR + "14" }
                            : { borderColor: Colors.border },
                        ]}
                      >
                        <View style={[styles.voteCardHeader, flexRow(isRtl)]}>
                          <Avatar uri={p.predictor?.avatar_url ?? null} label={p.predictor?.username ?? "?"} size={26} />
                          <Text style={styles.playerName}>{p.predictor?.username ?? "?"}</Text>
                          <Text style={[styles.judgeMarkTxt, { color: hit ? GUESSME_COLOR : Colors.muted }]}>
                            {hit ? t.guessme.hitLabel : t.guessme.missLabel}
                          </Text>
                        </View>
                        <Text style={[styles.guessCardTxt, isRtl && styles.rtl]}>{p.prediction_text}</Text>
                      </TouchableOpacity>
                    );
                  })}

                  <TouchableOpacity onPress={handleFinishJudging} disabled={busy} activeOpacity={0.85}>
                    <LinearGradient
                      colors={[GUESSME_COLOR, GUESSME_COLOR_DARK]}
                      start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
                      style={styles.submitBtn}
                    >
                      {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.submitBtnTxt}>{t.guessme.judgingDoneBtn}</Text>}
                    </LinearGradient>
                  </TouchableOpacity>
                </>
              ) : (
                <View style={styles.waitingCard}>
                  <ActivityIndicator color={GUESSME_COLOR} />
                  <Text style={[styles.waitingTxt, isRtl && styles.rtl]}>{t.guessme.waitingForJudging}</Text>
                  {hostCanForce && (
                    <View style={styles.forceAdvanceWrap}>
                      <Text style={[styles.forceAdvanceWarning, isRtl && styles.rtl]}>{t.guessme.forceCloseWarning}</Text>
                      <TouchableOpacity onPress={handleForceJudging} disabled={busy} activeOpacity={0.85}>
                        <View style={styles.forceAdvanceBtn}>
                          <Text style={styles.forceAdvanceBtnTxt}>{t.guessme.forceCloseBtn}</Text>
                        </View>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              )}
            </View>
          )}

          {/* ══════════════ REVEAL ══════════════ */}
          {phase === "reveal" && room && (
            <View style={styles.guessWrap}>
              {revealLoading || !revealComputed || !revealInfo ? (
                <ActivityIndicator color={GUESSME_COLOR} style={{ marginTop: Spacing.lg }} />
              ) : (
                <>
                  <View style={[styles.variantCard, { borderColor: GUESSME_COLOR, width: "100%" }]}>
                    <Text style={[styles.variantLabel, { color: GUESSME_COLOR }]}>{t.guessme.realAnswerLabel}</Text>
                    <Text style={[styles.variantTxt, isRtl && styles.rtl]}>{revealInfo.targetAnswerText}</Text>
                  </View>

                  {revealInfo.predictions.map((p, i) => {
                    const anim = cardAnims[i % MAX_CARDS];
                    return (
                      <Animated.View
                        key={p.predictorId}
                        style={[
                          styles.revealCard,
                          p.correct && { borderColor: GUESSME_COLOR },
                          { opacity: anim, transform: [{ scale: anim.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }) }] },
                        ]}
                      >
                        <View style={[styles.revealCardHeader, flexRow(isRtl)]}>
                          <Avatar uri={p.avatarUrl} label={p.username} size={24} />
                          <Text style={styles.playerName}>{p.username}</Text>
                        </View>
                        <Text style={[styles.guessCardTxt, isRtl && styles.rtl]}>{p.text}</Text>
                        <View
                          style={[
                            styles.verdictChip,
                            { borderColor: p.correct ? GUESSME_COLOR : Colors.border, backgroundColor: (p.correct ? GUESSME_COLOR : Colors.border) + "18", alignSelf: "flex-start", marginTop: Spacing.xs },
                          ]}
                        >
                          <Text style={[styles.verdictChipTxt, { color: p.correct ? GUESSME_COLOR : Colors.sub }]}>
                            {p.correct ? `${t.guessme.correctBadge} ${t.guessme.predictorXpLabel(10)}` : t.guessme.wrongBadge}
                          </Text>
                        </View>
                      </Animated.View>
                    );
                  })}

                  <Animated.View
                    style={[
                      styles.impostorBanner,
                      { borderColor: GUESSME_COLOR },
                      { opacity: targetBannerAnim, transform: [{ scale: targetBannerAnim.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1] }) }] },
                    ]}
                  >
                    <Text style={styles.impostorBannerTitle}>{revealTargetParticipant?.username ?? (revealInfo?.targetUserId === null ? t.party.deletedUserLabel : "?")}</Text>
                    <Text style={[styles.impostorBannerSub, { color: GUESSME_COLOR }]}>
                      {t.guessme.targetXpLabel(revealComputed.targetXp)}
                    </Text>
                  </Animated.View>

                  <View style={styles.scoreboardWrap}>
                    <Text style={[styles.sectionLabel, isRtl && styles.rtl]}>{t.guessme.scoreboardTitle}</Text>
                    {sortedParticipants.map((p) => (
                      <View key={p.id} style={[styles.scoreRow, flexRow(isRtl)]}>
                        <View style={[styles.scoreRowLeft, flexRow(isRtl)]}>
                          <Avatar uri={p.avatar_url} label={p.username ?? "?"} size={26} />
                          <Text style={styles.playerName}>{p.username ?? "?"}</Text>
                        </View>
                        <Text style={[styles.scoreRowRight, isRtl && styles.rtl]}>{p.score ?? 0} XP</Text>
                      </View>
                    ))}
                  </View>
                </>
              )}

              {/* The next round starts by itself — nobody waits for the
                  host to find "Weiter"; the host can still go early. */}
              {!revealLoading && (
                <PartyAutoNext
                  runKey={`${room.id}:${room.round_number}`}
                  isLastRound={room.round_number >= room.total_rounds}
                  isHost={isHost}
                  busy={busy}
                  onNow={handleAdvanceRound}
                  labels={t.partyFlow}
                  isRtl={isRtl}
                />
              )}
            </View>
          )}

          {/* ══════════════ ENDED ══════════════ */}
          {phase === "ended" && (
            <View style={styles.entryWrap}>
              <Text style={styles.entryEmoji}>🏁</Text>
              <Text style={[styles.entryTitle, isRtl && styles.rtl]}>{t.guessme.gameOverTitle}</Text>

              <View style={styles.scoreboardWrap}>
                {sortedParticipants.map((p, i) => (
                  <View key={p.id} style={[styles.scoreRow, flexRow(isRtl)]}>
                    <View style={[styles.scoreRowLeft, flexRow(isRtl)]}>
                      <Text style={styles.rankTxt}>#{i + 1}</Text>
                      <Avatar uri={p.avatar_url} label={p.username ?? "?"} size={26} />
                      <Text style={styles.playerName}>{p.username ?? "?"}</Text>
                    </View>
                    <Text style={[styles.scoreRowRight, isRtl && styles.rtl]}>{p.score ?? 0} XP</Text>
                  </View>
                ))}
              </View>

              {/* Strategic realignment Block 1 — Party → Daily handoff
                  (follow the players you just played with, then today's
                  question). Game over only. */}
              <PartyDailyHandoff
                lang={lang}
                mode="guessme"
                roomId={room?.id ?? null}
                players={participants.map((p) => ({ userId: p.user_id, name: p.username ?? "?", avatarUrl: p.avatar_url }))}
                showFollow
                onLeaveRoom={leaveRoomLocally}
              />

              <TouchableOpacity onPress={handleLeave} activeOpacity={0.85}>
                <LinearGradient
                  colors={[GUESSME_COLOR, GUESSME_COLOR_DARK]}
                  start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
                  style={styles.submitBtn}
                >
                  <Text style={styles.submitBtnTxt}>{t.guessme.leaveLobby}</Text>
                </LinearGradient>
              </TouchableOpacity>
            </View>
          )}
        </Animated.View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bg },
  content: { padding: Spacing.lg, paddingBottom: Spacing.xxl },
  rtl: { textAlign: "right", writingDirection: "rtl" },
  timeUpTxt: { ...Typography.caption, color: Colors.amber, fontWeight: "700", textAlign: "center", marginBottom: Spacing.sm },

  langPill: { flexDirection: "row", backgroundColor: Colors.surface, borderRadius: BorderRadius.full, padding: 2 },
  langBtn: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: BorderRadius.full },
  langBtnOn: { backgroundColor: GUESSME_COLOR },
  langTxt: { ...Typography.caption, color: Colors.muted, fontWeight: "700" },
  langTxtOn: { color: "#fff" },

  entryWrap: { alignItems: "center", paddingTop: Spacing.lg },
  entryEmoji: { fontSize: 48, marginBottom: Spacing.sm },
  entryTitle: { ...Typography.h1, color: Colors.text, textAlign: "center" },
  entrySub: { ...Typography.body, color: Colors.sub, textAlign: "center", marginTop: Spacing.xs, marginBottom: Spacing.lg },
  sectionLabel: { ...Typography.label, color: Colors.muted, textTransform: "uppercase", marginBottom: Spacing.sm, alignSelf: "stretch" },

  modeGrid: { flexWrap: "wrap", gap: Spacing.sm, width: 300, marginBottom: Spacing.md },
  modeCardWrap: { width: "48%" },
  entryModeCard: {
    borderRadius: BorderRadius.lg, borderWidth: 1, padding: Spacing.md, minHeight: 100,
    justifyContent: "center",
  },
  entryModeCardEmoji: { fontSize: 24, marginBottom: 4 },
  entryModeCardTitle: { ...Typography.h3, color: Colors.text },
  entryModeCardSub: { ...Typography.caption, color: Colors.sub, marginTop: 2 },

  dividerRow: { alignItems: "center", gap: Spacing.sm, marginVertical: Spacing.md, width: 300 },
  dividerLine: { flex: 1, height: 1, backgroundColor: Colors.border },
  dividerTxt: { ...Typography.caption, color: Colors.muted },

  joinRow: { gap: Spacing.sm, width: 300 },
  codeInput: {
    flex: 1, backgroundColor: Colors.surface, borderRadius: BorderRadius.md,
    borderWidth: 1, borderColor: Colors.border, padding: Spacing.md, color: Colors.text,
    letterSpacing: 4, textAlign: "center", fontWeight: "700",
  },
  joinBtn: { backgroundColor: GUESSME_COLOR, borderRadius: BorderRadius.md, paddingHorizontal: Spacing.lg, justifyContent: "center" },
  joinBtnOff: { opacity: 0.4 },
  joinBtnTxt: { ...Typography.button, color: "#fff" },

  codeCard: { borderRadius: BorderRadius.xl, padding: Spacing.xl, alignItems: "center", marginBottom: Spacing.md },
  codeCardLabel: { ...Typography.caption, color: "rgba(255,255,255,0.85)" },
  codeCardCode: { fontSize: 40, fontWeight: "800", letterSpacing: 8, color: "#fff", marginVertical: Spacing.xs },
  codeCardHint: { ...Typography.caption, color: "rgba(255,255,255,0.85)" },
  codeActionsRow: { justifyContent: "center", gap: Spacing.sm, marginTop: Spacing.md },
  codeActionBtn: {
    flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: "rgba(255,255,255,0.2)",
    borderRadius: BorderRadius.full, borderWidth: 1, borderColor: "rgba(255,255,255,0.4)",
    paddingVertical: 8, paddingHorizontal: Spacing.md,
  },
  codeActionBtnTxt: { ...Typography.caption, color: "#fff", fontWeight: "700" },

  playersReadyTxt: { ...Typography.body, color: Colors.sub, marginBottom: Spacing.sm },
  playersGrid: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.sm, marginBottom: Spacing.lg },
  playerChip: {
    alignItems: "center", gap: Spacing.xs, backgroundColor: Colors.surface,
    borderRadius: BorderRadius.full, paddingVertical: 6, paddingHorizontal: Spacing.md,
    borderWidth: 1, borderColor: Colors.border,
  },
  playerChipYou: { borderColor: GUESSME_COLOR },
  playerName: { ...Typography.caption, color: Colors.text, fontWeight: "600" },

  minPlayersHint: { ...Typography.caption, color: Colors.muted, textAlign: "center", marginTop: Spacing.sm },
  waitingCard: { alignItems: "center", gap: Spacing.sm, paddingVertical: Spacing.lg },
  waitingTxt: { ...Typography.body, color: Colors.sub, textAlign: "center" },
  hostBtn: { marginTop: Spacing.sm, borderWidth: 1.5, borderRadius: BorderRadius.full, paddingVertical: 8, paddingHorizontal: Spacing.lg },
  hostBtnTxt: { ...Typography.button, fontWeight: "700" },

  forceAdvanceWrap: { marginTop: Spacing.lg, paddingTop: Spacing.md, borderTopWidth: 1, borderTopColor: Colors.border, alignItems: "center", gap: Spacing.xs, width: "100%" },
  forceAdvanceWarning: { ...Typography.caption, color: Colors.amber, textAlign: "center" },
  forceAdvanceBtn: { borderWidth: 1.5, borderColor: Colors.amber, borderRadius: BorderRadius.full, paddingVertical: 8, paddingHorizontal: Spacing.lg },
  forceAdvanceBtnTxt: { ...Typography.button, fontWeight: "700", color: Colors.amber },

  answerWrap: { alignItems: "center" },
  yourTurnTxt: { ...Typography.caption, fontWeight: "700", textAlign: "center", marginBottom: Spacing.xs },
  questionTxt: { ...Typography.h1, color: Colors.text, textAlign: "center", marginBottom: Spacing.lg },
  predictTitleTxt: { ...Typography.h2, color: Colors.text, textAlign: "center" },
  predictSubTxt: { ...Typography.caption, color: Colors.sub, textAlign: "center", marginBottom: Spacing.md },
  answerInput: {
    width: "100%", minHeight: 90, backgroundColor: Colors.surface, borderRadius: BorderRadius.lg,
    borderWidth: 1.5, borderColor: Colors.accent + "40", padding: Spacing.md, color: Colors.text,
    textAlignVertical: "top", marginBottom: Spacing.md,
  },
  submitBtn: { borderRadius: BorderRadius.lg, paddingVertical: Spacing.md, paddingHorizontal: Spacing.xl, alignItems: "center", minWidth: 220 },
  submitBtnOff: { opacity: 0.4 },
  submitBtnTxt: { ...Typography.button, color: "#fff" },

  guessWrap: { alignItems: "stretch" },
  accusingSubTxt: { ...Typography.caption, color: Colors.sub, textAlign: "center", marginBottom: Spacing.md },
  guessCard: {
    backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, borderWidth: 1, borderColor: Colors.border,
    padding: Spacing.md, marginBottom: Spacing.sm,
  },
  guessCardMine: { borderColor: GUESSME_COLOR, backgroundColor: GUESSME_COLOR + "10" },
  yourAnswerLabel: { ...Typography.label, color: GUESSME_COLOR, marginBottom: 4, fontWeight: "700" },
  guessCardTxt: { ...Typography.body, color: Colors.text },

  voteCard: {
    backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, borderWidth: 1,
    padding: Spacing.md, marginBottom: Spacing.sm,
  },
  voteCardHeader: { alignItems: "center", gap: Spacing.xs, marginBottom: Spacing.xs },
  judgeMarkTxt: { ...Typography.caption, fontWeight: "800", marginLeft: "auto" },

  revealCard: {
    backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, borderWidth: 1, borderColor: Colors.border,
    padding: Spacing.md, marginBottom: Spacing.sm,
  },
  revealCardHeader: { alignItems: "center", gap: Spacing.xs, marginBottom: 4 },
  verdictChip: { borderWidth: 1, borderRadius: BorderRadius.full, paddingVertical: 4, paddingHorizontal: Spacing.sm },
  verdictChipTxt: { ...Typography.caption, fontWeight: "700" },

  variantCard: {
    backgroundColor: Colors.surface, borderRadius: BorderRadius.lg,
    borderWidth: 1.5, padding: Spacing.md, marginBottom: Spacing.md,
  },
  variantLabel: { ...Typography.label, fontWeight: "800", marginBottom: 4, textTransform: "uppercase" },
  variantTxt: { ...Typography.body, color: Colors.text },

  impostorBanner: {
    alignItems: "center", backgroundColor: Colors.surfaceHigh, borderRadius: BorderRadius.lg,
    borderWidth: 1, paddingVertical: Spacing.lg, marginVertical: Spacing.md,
  },
  impostorBannerTitle: { ...Typography.h2, color: Colors.text, textAlign: "center" },
  impostorBannerSub: { ...Typography.button, fontWeight: "800", marginTop: Spacing.xs },

  scoreboardWrap: { width: "100%", marginTop: Spacing.md, marginBottom: Spacing.lg },
  scoreRow: {
    justifyContent: "space-between", alignItems: "center", paddingVertical: Spacing.sm,
    borderBottomWidth: 1, borderBottomColor: Colors.border,
  },
  scoreRowLeft: { alignItems: "center", gap: Spacing.xs },
  scoreRowRight: { ...Typography.caption, color: Colors.sub },
  rankTxt: { ...Typography.body, color: Colors.muted, fontWeight: "800", width: 24 },
});
