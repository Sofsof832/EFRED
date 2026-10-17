// app/(tabs)/play/whosaidit.tsx
// "Wer hat das gesagt?" — social-deduction Party variant. Own screen
// rather than a phase branch inside party.tsx (that file is already a
// 2600+ line, deeply stateful phase machine for voting-based Party; this
// mode's phase machine — answering -> guessing -> reveal — is different
// enough that bolting it on there would risk both, exactly the couple.tsx
// precedent this file follows: same `rooms` infrastructure
// (mode='whosaidit', max_players=8), own screen, own phase machine).
//
// Answer phase reuses answers.submit unchanged (room_id is set, so these
// stay out of the Feed, same as every other Party/Couple answer). Guessing
// and reveal are new: see supabase/sql/whosaidit_mode.sql (answer_guesses
// table, submit_guesses/close_guessing_round RPCs) and
// supabase/functions/room-actions/index.ts (close_answering, plus the
// whosaidit branch in advance_round that picks the next round's question).
//
// Every Animated.Value in this file is native-driver-only (opacity/
// transform) — no width bars, no JS-driven interpolations sharing a style
// object with a native one. See feedback_animation_rules: mixing native-
// and JS-driven animation in the same style object has crashed this app
// three times; the fix here is structural (nothing to mix) rather than
// "be careful."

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
  Share,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import * as Haptics from "expo-haptics";
import * as Clipboard from "expo-clipboard";
import { safeImpact, safeNotification } from "../../../lib/haptics";
import { playSound } from "../../../lib/sound";
import { Colors, Spacing, Typography, BorderRadius } from "../../../constants/design";
import { useLangStore, useAuthStore, useRoomStore, useGameStore, type Room, type Answer } from "../../../store";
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
import { ARENAS } from "../../../lib/arenas";
import { showAlert, confirmAlert } from "../../../lib/alert";
import { alertIfUgcError } from "../../../lib/ugcAlert";

type Phase = "entry" | "lobby" | "answering" | "guessing" | "reveal" | "ended";
type Style = "funny" | "honest" | "brave" | "empathy";

// P1.7 — deliberately NOT reconciled to PartyModeColors.whosaidit (=
// Colors.teal, "#3DD9C0"), unlike impostor.tsx/guessme.tsx's equivalent
// constants. PartyModeColors.whosaidit.text is TextOnTeal (dark), because
// Colors.teal is a light fill — but every gradient button in this file
// (submitBtnTxt, langTxtOn, joinBtnTxt, codeCard*) assumes white text
// across BOTH stops of a two-stop gradient. Colors.teal is too light for
// white text at the gradient's start; TextOnTeal is too dark to read
// against the gradient's own dark stop at the end — there's no single
// text color that reads well at both ends, so repointing the fill here
// would regress contrast on every primary button in this file. Fixing
// that properly means redesigning this file's button treatment, which is
// out of scope for a token-reconciliation pass — left as its own color.
const WHOSAIDIT_COLOR = "#5DCAA5";
const ANSWER_TIME = 45;
const MIN_PLAYERS = 3;
const MAX_PLAYERS = 8;
const MAX_CARDS = 8;

const STYLE_EMOJI: Record<Style, string> = {
  funny: "😂", honest: "💙", brave: "🔥", empathy: "🤝",
};

function entryCardGradient(color: string): [string, string] {
  return [color + "35", Colors.bg];
}

// Fisher-Yates — pure display-order shuffle, computed once when guessing
// starts and held in state so re-renders (e.g. a vote-unrelated realtime
// tick) never reshuffle the cards mid-round.
function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Stable module-level refetch helpers — read fresh state via getState()
// rather than closing over component state, since the realtime
// subscription is created once per room-join. Same idiom as party.tsx/
// couple.tsx.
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

async function refetchAnswers() {
  const room = useRoomStore.getState().room;
  if (!room?.question_id) return;
  try {
    const rows = await answersApi.getForQuestion(room.question_id, room.id);
    useGameStore.getState().setAnswers(
      (rows ?? []).map((r: any) => ({
        id: r.id,
        user_id: r.user_id,
        guest_name: r.guest_name ?? null,
        text: r.text,
        style: r.style,
        vote_count: r.vote_count ?? 0,
        is_winner: r.is_winner ?? false,
        users: r.users ?? undefined,
      }))
    );
  } catch {
    // Best-effort; the list just stays as it was.
  }
}

export default function WhoSaidItScreen() {
  const insets = useSafeAreaInsets();
  const { lang, setLang } = useLangStore();
  const t = translations[lang];
  const langKey = lang.toLowerCase() as "de" | "ar" | "en";
  const isRtl = lang === "AR";
  const currentUser = useAuthStore((s) => s.user);
  const { prefillCode } = useLocalSearchParams<{ prefillCode?: string }>();

  const { room, participants, isHost, setRoom, setParticipants, setChannel, setIsHost, leaveRoom } = useRoomStore();
  const { answers, setAnswers } = useGameStore();

  const [phase, setPhase] = useState<Phase>("entry");
  const [joinInput, setJoinInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [pendingArenaId, setPendingArenaId] = useState<string | null>(null);
  const [codeCopied, setCodeCopied] = useState(false);

  const [input, setInput] = useState("");
  const [timeLeft, setTimeLeft] = useState(ANSWER_TIME);
  const [submitted, setSubmitted] = useState(false);
  const [questionText, setQuestionText] = useState("");
  const [questionCredit, setQuestionCredit] = useState<{
    submittedByUserId: string; showAuthor: boolean; submitterUsername: string | null;
  } | null>(null);

  const [guessOrder, setGuessOrder] = useState<string[]>([]);
  const [guesses, setGuesses] = useState<Record<string, string>>({});
  const [guessesSubmitted, setGuessesSubmitted] = useState(false);

  const [revealGuesses, setRevealGuesses] = useState<
    { answer_id: string; guesser_id: string; guessed_user_id: string; guesser: { username: string; avatar_url: string | null } | null }[]
  >([]);
  const [revealLoading, setRevealLoading] = useState(false);

  const mySubmittedAnswerId = useRef<string | null>(null);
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

  const fadeAnim = useRef(new Animated.Value(1)).current;
  const cardAnims = useRef(Array.from({ length: MAX_CARDS }, () => new Animated.Value(0))).current;

  // ── Unmount only ─────────────────────────────────────────────
  useEffect(() => () => {
    stopTimer();
    // The shared store's channel may belong to another mode's room by now.
    if (isOwn()) useRoomStore.getState().channel?.unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Pre-fills the join field when arriving here via party.tsx's redirect
  // (a whosaidit-room code typed into the Party tab's generic join field)
  // — see handleJoin there. Same pattern as couple.tsx. A plain useEffect
  // (not a lazy useState initializer) so it still applies if this tab is
  // already mounted from an earlier visit and the param changes on a
  // fresh push.
  useEffect(() => {
    if (typeof prefillCode === "string" && prefillCode) {
      setJoinInput(prefillCode.toUpperCase().slice(0, 6));
    }
  }, [prefillCode]);

  // ── Question text for the room's current question_id ──────────
  useEffect(() => {
    let cancelled = false;
    if (room && !isOwnRoom(room.id, ownRoomIdRef.current)) return;
    if (!room?.question_id) { setQuestionText(""); setQuestionCredit(null); return; }
    (async () => {
      try {
        const q = await questionsApi.getById(room.question_id!);
        if (cancelled) return;
        const text = !q ? null : lang === "AR" ? q.text_ar : lang === "EN" ? (q.text_en ?? q.text_de) : q.text_de;
        setQuestionText(text ?? "");
        setQuestionCredit(
          q?.submitted_by_user_id
            ? {
                submittedByUserId: q.submitted_by_user_id as string,
                showAuthor: !!q.show_author,
                submitterUsername: (q.submitter?.username as string | undefined) ?? null,
              }
            : null
        );
      } catch {
        if (!cancelled) { setQuestionText(""); setQuestionCredit(null); }
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room?.question_id, lang]);

  // ── Single round/phase-transition effect — the whole game loop.
  // Tracks the room's own (phase, round_number) snapshot in a ref (same
  // stale-fetch guard idiom as party.tsx/couple.tsx: a bare
  // useEffect([room?.phase]) would miss a same-value re-entry, e.g. a
  // reconnect redelivering the identical row) and dispatches exactly one
  // local transition per real server-side change. Every branch below is
  // reachable from any client (host included) — nobody special-cases their
  // own writes; everyone just reacts to the same `rooms` UPDATE realtime
  // subscription (see enterRoom's onRoomUpdate).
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
    if (room.phase === "guessing" && !roundChanged) {
      enterGuessing();
      return;
    }
    if (room.phase === "scoring" && !roundChanged) {
      enterReveal();
      return;
    }
    if (room.phase === "playing" && roundChanged) {
      beginAnswering();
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
    notePartyRoomPhase("whosaidit", statsRoomId, statsRoomPhase);
  }, [statsRoomPhase, statsRoomId]);

  // ── Lobby -> playing: the first round. start_game only flips the phase
  // (round_number stays 1), which the round/phase-transition effect above
  // deliberately ignores ("playing" there means a NEW round) — so without
  // this, nobody ever left the lobby. Same shape as party.tsx/couple.tsx.
  useEffect(() => {
    if (shouldEnterFirstRound(room?.phase, phase, isOwnRoom(room?.id, ownRoomIdRef.current))) {
      beginAnswering();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room?.phase, phase]);

  // Anchored to room.round_advanced_at (+ANSWER_TIME) instead of counting
  // down a local integer — a bare per-tick decrement drifts between
  // devices (JS timer imprecision, worse under Android's more aggressive
  // background/low-power throttling than iOS), and every client reading
  // the same DB timestamp gives everyone the same countdown instead of
  // each starting their own clock whenever their socket happened to
  // receive the round-start update. Falls back to Date.now() when
  // round_advanced_at isn't set yet (round 1 — start_game never writes
  // it, see room-actions/index.ts). Unlike party.tsx, nothing here calls
  // startTimer before its own server write lands (handleAdvanceRound just
  // awaits roomsApi.advanceRound; the actual restart happens in the
  // round-transition effect above, after room.round_advanced_at is
  // already fresh), so no explicit-deadline override is needed.
  const startTimer = () => {
    stopTimer();
    if (!isOwn()) return;
    const currentRoom = useRoomStore.getState().room;
    const anchorMs = currentRoom?.round_advanced_at
      ? new Date(currentRoom.round_advanced_at).getTime()
      : Date.now();
    const deadline = anchorMs + ANSWER_TIME * 1000;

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
  const handleTimeUp = () => {
    stopTimer();
    if (!isOwn()) return;
    if (input.trim() && !submitted) submitAnswer();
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
      onAnswerNew: refetchAnswers,
      onRoomUpdate: (payload: any) => useRoomStore.getState().setRoom(payload.new as Room),
    });
    setChannel(channel);

    if (roomRow.phase === "playing") beginAnswering();
    else if (roomRow.phase === "guessing") enterGuessing();
    else if (roomRow.phase === "scoring") enterReveal();
    else if (roomRow.phase === "ended") setPhase("ended");
    else setPhase("lobby");
  };

  const handleCreate = async (arenaId: string) => {
    if (!currentUser) {
      showAlert(t.whosaidit.notLoggedInTitle, t.whosaidit.notLoggedInMsg);
      return;
    }
    if (busy) return;
    setBusy(true);
    setPendingArenaId(arenaId);
    try {
      const roomRow = await roomsApi.create({
        tier: "standard",
        mode: "whosaidit",
        max_players: MAX_PLAYERS,
        category: arenaId === "mixed" ? undefined : arenaId,
      });
      enterRoom(roomRow as Room, true);
    } catch (err) {
      if (alertIfUgcError(err, t)) return;
      console.error("[WhoSaidIt] handleCreate failed:", err instanceof Error ? err.message : err);
      showAlert(t.whosaidit.createFailedTitle, t.whosaidit.createFailedMsg);
    } finally {
      setPendingArenaId(null);
      setBusy(false);
    }
  };

  const handleJoin = async () => {
    const code = joinInput.trim().toUpperCase();
    if (code.length < 6) {
      showAlert(t.whosaidit.invalidCodeTitle, t.whosaidit.invalidCodeMsg);
      return;
    }
    if (!currentUser) {
      showAlert(t.whosaidit.notLoggedInTitle, t.whosaidit.notLoggedInMsg);
      return;
    }
    if (busy) return;
    setBusy(true);
    try {
      const roomRow = await roomsApi.join(code, undefined, "whosaidit");
      if (roomRow.mode !== "whosaidit") {
        showAlert("", t.whosaidit.wrongModeMsg);
        return;
      }
      enterRoom(roomRow as Room, roomRow.host_id === currentUser?.id);
    } catch (err) {
      if (alertIfUgcError(err, t)) return;
      const msg = err instanceof Error ? err.message : "";
      if (msg.includes("Room mode mismatch")) {
        showAlert("", t.whosaidit.wrongModeMsg);
        return;
      }
      if (msg.includes("requires an account")) {
        showAlert(t.whosaidit.notLoggedInTitle, t.whosaidit.notLoggedInMsg);
        return;
      }
      showAlert(t.whosaidit.invalidCodeTitle, t.whosaidit.invalidCodeMsg);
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
      await Share.share({ message: t.whosaidit.shareMessage(room.code) });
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
    ownRoomIdRef.current = null;
    setPhase("entry");
    setJoinInput("");
    setInput("");
    setGuesses({});
    setGuessesSubmitted(false);
    setSubmitted(false);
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
      console.error("[WhoSaidIt] startGame failed:", err instanceof Error ? err.message : err);
      showAlert(t.whosaidit.createFailedTitle, t.whosaidit.createFailedMsg);
    } finally {
      setBusy(false);
    }
  };

  // ── Answering ────────────────────────────────────────────────
  const beginAnswering = () => {
    stopTimer();
    setInput("");
    mySubmittedAnswerId.current = null;
    setSubmitted(false);
    setAnswers([]);
    setGuessOrder([]);
    setGuesses({});
    setGuessesSubmitted(false);
    setRevealGuesses([]);
    setPhase("answering");
    startTimer();
  };

  const submitAnswer = async () => {
    if (!isOwn()) return;
    const currentRoom = useRoomStore.getState().room;
    if (!input.trim() || busy || submitted || !currentRoom?.question_id) return;
    const submitKey = `${currentRoom.round_number}:${currentRoom.question_id}`;
    if (!canSubmitAnswer({ questionId: submitKey, submittedQuestionId: submitLockRef.current, timedOut: false, alreadyAnsweredOnServer: false })) return;
    submitLockRef.current = submitKey;
    safeImpact(Haptics.ImpactFeedbackStyle.Medium);
    playSound("submit");
    setBusy(true);
    try {
      const real = await answersApi.submit({
        question_id: currentRoom.question_id,
        text: input.trim(),
        style: null,
        language: lang.toLowerCase() as Enums<"language_code">,
        room_id: currentRoom.id,
      });
      mySubmittedAnswerId.current = real.id;
      stopTimer();
      setSubmitted(true);
      await refetchAnswers();
    } catch (err) {
      console.error("[WhoSaidIt] submitAnswer failed:", err instanceof Error ? err.message : err);
      // Not saved — release the lock so the player can try again.
      if (submitLockRef.current === submitKey) submitLockRef.current = null;
      // Content filter / block / suspension (lib/ugcErrors.ts): say why.
      const safetyMsg = ugcErrorMessage(err, t.safety);
      showAlert(safetyMsg ? "" : t.whosaidit.createFailedTitle, safetyMsg ?? t.whosaidit.createFailedMsg);
    } finally {
      setBusy(false);
    }
  };

  const handleCloseAnswering = async () => {
    if (!room || busy) return;
    setBusy(true);
    try {
      await roomsApi.closeAnswering(room.id);
    } catch (err) {
      console.error("[WhoSaidIt] closeAnswering failed:", err instanceof Error ? err.message : err);
    } finally {
      setBusy(false);
    }
  };

  // ── Guessing ─────────────────────────────────────────────────
  const enterGuessing = async () => {
    const currentRoom = useRoomStore.getState().room;
    if (!currentRoom?.question_id) return;
    let ids: string[] = [];
    try {
      const rows = await answersApi.getForQuestion(currentRoom.question_id, currentRoom.id);
      const mapped: Answer[] = (rows ?? []).map((r: any) => ({
        id: r.id,
        user_id: r.user_id,
        guest_name: r.guest_name ?? null,
        text: r.text,
        style: r.style,
        vote_count: r.vote_count ?? 0,
        is_winner: r.is_winner ?? false,
        users: r.users ?? undefined,
      }));
      setAnswers(mapped);
      ids = mapped.map((a) => a.id);
    } catch (err) {
      console.error("[WhoSaidIt] enterGuessing fetch failed:", err instanceof Error ? err.message : err);
      ids = useGameStore.getState().answers.map((a) => a.id);
    }
    setGuessOrder(shuffle(ids));
    setGuesses({});
    setGuessesSubmitted(false);
    setPhase("guessing");
  };

  const handleSelectGuess = (answerId: string, guessedUserId: string) => {
    safeImpact(Haptics.ImpactFeedbackStyle.Light);
    setGuesses((prev) => ({ ...prev, [answerId]: guessedUserId }));
  };

  const guessableIds = useMemo(
    () => guessOrder.filter((id) => id !== mySubmittedAnswerId.current),
    [guessOrder]
  );
  const assignedCount = guessableIds.filter((id) => !!guesses[id]).length;
  const allAssigned = guessableIds.length > 0 && assignedCount === guessableIds.length;

  const handleSubmitGuesses = async () => {
    if (!room || busy || !allAssigned) return;
    setBusy(true);
    try {
      const payload = guessableIds.map((id) => ({ answer_id: id, guessed_user_id: guesses[id] }));
      await roomsApi.submitGuesses(room.id, room.round_number, payload);
      safeNotification(Haptics.NotificationFeedbackType.Success);
      setGuessesSubmitted(true);
    } catch (err) {
      console.error("[WhoSaidIt] submitGuesses failed:", err instanceof Error ? err.message : err);
      showAlert(t.whosaidit.createFailedTitle, t.whosaidit.createFailedMsg);
    } finally {
      setBusy(false);
    }
  };

  const handleCloseGuessing = async () => {
    if (!room || busy) return;
    setBusy(true);
    try {
      await roomsApi.closeGuessingRound(room.id, room.round_number);
    } catch (err) {
      console.error("[WhoSaidIt] closeGuessingRound failed:", err instanceof Error ? err.message : err);
    } finally {
      setBusy(false);
    }
  };

  // ── Reveal ───────────────────────────────────────────────────
  const playRevealAnimation = (count: number) => {
    cardAnims.forEach((v) => v.setValue(0));
    for (let i = 0; i < Math.min(count, MAX_CARDS); i++) {
      Animated.sequence([
        Animated.delay(i * 350),
        Animated.spring(cardAnims[i], { toValue: 1, friction: 7, useNativeDriver: true }),
      ]).start();
    }
  };

  const enterReveal = async () => {
    const currentRoom = useRoomStore.getState().room;
    if (!currentRoom) return;
    setRevealLoading(true);
    try {
      const rows = await roomsApi.getGuessesForRound(currentRoom.id, currentRoom.round_number);
      setRevealGuesses(rows);
    } catch (err) {
      console.error("[WhoSaidIt] getGuessesForRound failed:", err instanceof Error ? err.message : err);
      setRevealGuesses([]);
    } finally {
      setRevealLoading(false);
    }
    await refetchParticipants();
    setPhase("reveal");
    playRevealAnimation(guessOrder.length || answers.length);
  };

  const handleAdvanceRound = async () => {
    if (!room || busy) return;
    setBusy(true);
    try {
      await roomsApi.advanceRound(room.id);
    } catch (err) {
      console.error("[WhoSaidIt] advanceRound failed:", err instanceof Error ? err.message : err);
    } finally {
      setBusy(false);
    }
  };

  // Client-side recomputation of the same scoring rule
  // close_guessing_round already applied server-side (+10 correct, +5 per
  // wrong guess against the author) — purely presentational (every
  // client, host included, computes this identically from the same raw
  // answer_guesses rows via RLS, since close_guessing_round's own RETURNS
  // TABLE only ever reaches the host who called it). users.xp/score are
  // already updated server-side by the time this runs; nothing here writes
  // anything.
  const revealData = useMemo(() => {
    const byAnswer = new Map<
      string,
      { text: string; authorId: string | null; authorName: string; guesses: { guesserName: string; isCorrect: boolean }[] }
    >();
    for (const a of answers) {
      byAnswer.set(a.id, {
        text: a.text,
        authorId: a.user_id,
        authorName: a.users?.username ?? "?",
        guesses: [],
      });
    }
    const totals = new Map<string, { username: string; avatarUrl: string | null; correct: number; fooled: number }>();
    for (const p of participants) {
      if (!p.user_id) continue;
      totals.set(p.user_id, { username: p.username ?? "?", avatarUrl: p.avatar_url ?? null, correct: 0, fooled: 0 });
    }
    for (const g of revealGuesses) {
      const entry = byAnswer.get(g.answer_id);
      if (!entry) continue;
      const isCorrect = g.guessed_user_id === entry.authorId;
      entry.guesses.push({ guesserName: g.guesser?.username ?? "?", isCorrect });
      if (isCorrect) {
        const totalRow = totals.get(g.guesser_id);
        if (totalRow) totalRow.correct += 1;
      } else if (entry.authorId) {
        const totalRow = totals.get(entry.authorId);
        if (totalRow) totalRow.fooled += 1;
      }
    }
    return { byAnswer, totals };
  }, [answers, revealGuesses, participants]);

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

  // ── GameHUD props — pure display mapping over already-existing state,
  // computed here once instead of duplicated across the phase branches
  // below. See components/GameHUD.tsx: never feed it anything this
  // viewer isn't already safe to see.
  const hudPhaseLabel =
    phase === "guessing" ? t.whosaidit.guessingTitle :
    phase === "reveal"   ? t.whosaidit.revealTitle :
    undefined;
  const hudRoundLabel =
    phase === "answering" && room ? t.whosaidit.roundLabel(room.round_number, room.total_rounds) : undefined;
  const hudRoundCompact =
    phase === "answering" && room ? `${room.round_number}/${room.total_rounds}` : undefined;
  const hudTimerSeconds = phase === "answering" && !submitted ? timeLeft : undefined;
  const hudPlayersLabel = phase === "lobby" ? `${participants.length}/${MAX_PLAYERS}` : undefined;
  const hudStatusLabel =
    phase === "guessing" && !guessesSubmitted ? t.whosaidit.progressLabel(assignedCount, guessableIds.length) : undefined;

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
          modeTitle={t.whosaidit.entryTitle}
          roomCode={phase !== "entry" && room ? room.code : undefined}
          phaseLabel={hudPhaseLabel}
          roundLabel={hudRoundLabel}
          roundCompact={hudRoundCompact}
          timerSeconds={hudTimerSeconds}
          playersLabel={hudPlayersLabel}
          statusLabel={hudStatusLabel}
          onExit={phase !== "entry" ? handleExitPress : undefined}
          accentColor={WHOSAIDIT_COLOR}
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

        <Animated.View style={{ opacity: fadeAnim }}>

          {/* ══════════════ ENTRY ══════════════ */}
          {phase === "entry" && (
            <View style={styles.entryWrap}>
              <Text style={styles.entryEmoji}>🕵️</Text>
              <Text style={[styles.entryTitle, isRtl && styles.rtl]}>{t.whosaidit.entryTitle}</Text>
              <Text style={[styles.entrySub, isRtl && styles.rtl]}>{t.whosaidit.entrySub}</Text>

              <Text style={[styles.sectionLabel, isRtl && styles.rtl]}>{t.whosaidit.pickCategoryTitle}</Text>
              <View style={[styles.modeGrid, flexRow(isRtl)]}>
                {ARENAS.map((a) => {
                  const isMixed = a.id === "mixed";
                  const title = isMixed ? t.whosaidit.freePlayTitle : a.names[langKey];
                  const subtitle = isMixed ? t.whosaidit.freePlaySubtitle : t.whosaidit.arenaCardSubtitle(a.names[langKey]);
                  return (
                    <TouchableOpacity
                      key={a.id}
                      onPress={() => handleCreate(a.id)}
                      activeOpacity={0.85}
                      disabled={busy}
                      style={styles.modeCardWrap}
                    >
                      <LinearGradient
                        colors={entryCardGradient(WHOSAIDIT_COLOR)}
                        start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
                        style={[styles.entryModeCard, { borderColor: WHOSAIDIT_COLOR + "40" }]}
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
                <Text style={styles.dividerTxt}>{t.whosaidit.orJoin}</Text>
                <View style={styles.dividerLine} />
              </View>

              <View style={[styles.joinRow, flexRow(isRtl)]}>
                <TextInput
                  // P1.10 — join code stays LTR regardless of app language.
                  style={styles.codeInput}
                  placeholder={t.whosaidit.codePlaceholder}
                  placeholderTextColor={Colors.muted}
                  value={joinInput}
                  onChangeText={(text) => setJoinInput(text.toUpperCase().slice(0, 6))}
                  autoCapitalize="characters"
                  maxLength={6}
                />
                <TouchableOpacity
                  style={[styles.joinBtn, (joinInput.trim().length < 6 || busy) && styles.joinBtnOff]}
                  onPress={handleJoin}
                  disabled={joinInput.trim().length < 6 || busy}
                  activeOpacity={0.85}
                >
                  <Text style={styles.joinBtnTxt}>{t.whosaidit.join}</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {/* ══════════════ LOBBY ══════════════ */}
          {phase === "lobby" && room && (
            <View>
              <LinearGradient
                colors={[WHOSAIDIT_COLOR, "#2E8B74"]}
                start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
                style={styles.codeCard}
              >
                <Text style={styles.codeCardLabel}>{t.whosaidit.roomCodeLabel}</Text>
                <Text style={styles.codeCardCode}>{room.code}</Text>
                <Text style={styles.codeCardHint}>{t.whosaidit.shareCode}</Text>
                <View style={[styles.codeActionsRow, flexRow(isRtl)]}>
                  <TouchableOpacity onPress={handleCopyCode} style={styles.codeActionBtn} activeOpacity={0.8}>
                    <Text style={styles.codeActionBtnTxt}>{codeCopied ? t.whosaidit.copiedConfirm : t.whosaidit.copyCode}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={handleShareInvite} style={styles.codeActionBtn} activeOpacity={0.8}>
                    <Text style={styles.codeActionBtnTxt}>{t.whosaidit.shareInvite}</Text>
                  </TouchableOpacity>
                </View>
              </LinearGradient>

              <Text style={[styles.playersReadyTxt, isRtl && styles.rtl]}>{t.whosaidit.playersReady(participants.length)}</Text>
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

              {isHost ? (
                <>
                  <TouchableOpacity
                    onPress={handleStartGame}
                    disabled={busy || participants.length < MIN_PLAYERS}
                    activeOpacity={0.85}
                  >
                    <LinearGradient
                      colors={[WHOSAIDIT_COLOR, "#2E8B74"]}
                      start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
                      style={[styles.submitBtn, (busy || participants.length < MIN_PLAYERS) && styles.submitBtnOff]}
                    >
                      {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.submitBtnTxt}>{t.whosaidit.startGame}</Text>}
                    </LinearGradient>
                  </TouchableOpacity>
                  {participants.length < MIN_PLAYERS && (
                    <Text style={[styles.minPlayersHint, isRtl && styles.rtl]}>{t.whosaidit.minPlayersHint(participants.length)}</Text>
                  )}
                </>
              ) : (
                <Text style={[styles.waitingTxt, isRtl && styles.rtl]}>{t.whosaidit.hostHint}</Text>
              )}
            </View>
          )}

          {/* ══════════════ ANSWERING ══════════════ */}
          {phase === "answering" && room && (
            <View style={styles.answerWrap}>
              <Text style={[styles.questionTxt, isRtl && styles.rtl]}>{questionText}</Text>
              <QuestionAttribution
                lang={lang}
                submittedByUserId={questionCredit?.submittedByUserId}
                showAuthor={questionCredit?.showAuthor}
                submitterUsername={questionCredit?.submitterUsername}
              />

              {!submitted ? (
                <>
                  <TextInput
                    style={[styles.answerInput, isRtl && styles.rtl]}
                    placeholder={t.whosaidit.placeholder}
                    placeholderTextColor={Colors.muted}
                    value={input}
                    onChangeText={(text) => setInput(text.slice(0, 80))}
                    multiline
                    maxLength={80}
                  />
                  <TouchableOpacity onPress={submitAnswer} disabled={!input.trim() || busy} activeOpacity={0.85}>
                    <LinearGradient
                      colors={[WHOSAIDIT_COLOR, "#2E8B74"]}
                      start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
                      style={[styles.submitBtn, (!input.trim() || busy) && styles.submitBtnOff]}
                    >
                      {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.submitBtnTxt}>{t.whosaidit.submit}</Text>}
                    </LinearGradient>
                  </TouchableOpacity>
                </>
              ) : (
                <View style={styles.waitingCard}>
                  <ActivityIndicator color={WHOSAIDIT_COLOR} />
                  <Text style={[styles.waitingTxt, isRtl && styles.rtl]}>{t.whosaidit.waitingForOthers}</Text>
                  {isHost && (
                    <TouchableOpacity onPress={handleCloseAnswering} disabled={busy} activeOpacity={0.85}>
                      <View style={[styles.hostBtn, { borderColor: WHOSAIDIT_COLOR }]}>
                        <Text style={[styles.hostBtnTxt, { color: WHOSAIDIT_COLOR }]}>{t.whosaidit.startGuessingBtn}</Text>
                      </View>
                    </TouchableOpacity>
                  )}
                </View>
              )}
            </View>
          )}

          {/* ══════════════ GUESSING ══════════════ */}
          {phase === "guessing" && room && (
            <View style={styles.guessWrap}>
              {guessOrder.map((answerId) => {
                const a = answers.find((x) => x.id === answerId);
                if (!a) return null;
                const isMine = answerId === mySubmittedAnswerId.current;

                if (isMine) {
                  return (
                    <View key={answerId} style={[styles.guessCard, styles.guessCardMine]}>
                      <Text style={styles.yourAnswerLabel}>{t.whosaidit.yourAnswerLabel}</Text>
                      <Text style={[styles.guessCardTxt, isRtl && styles.rtl]}>{a.text}</Text>
                    </View>
                  );
                }

                const others = participants.filter((p) => p.user_id && p.user_id !== currentUser?.id);
                return (
                  <View key={answerId} style={styles.guessCard}>
                    <Text style={[styles.guessCardTxt, isRtl && styles.rtl]}>{a.text}</Text>
                    <View style={[styles.chipRow, flexRow(isRtl)]}>
                      {others.map((p) => {
                        const selected = guesses[answerId] === p.user_id;
                        return (
                          <TouchableOpacity
                            key={p.id}
                            onPress={() => handleSelectGuess(answerId, p.user_id!)}
                            activeOpacity={0.8}
                            style={[styles.guessChip, flexRow(isRtl), selected && { borderColor: WHOSAIDIT_COLOR, backgroundColor: WHOSAIDIT_COLOR + "22" }]}
                          >
                            <Avatar uri={p.avatar_url} label={p.username ?? "?"} size={22} />
                            <Text style={[styles.guessChipTxt, selected && { color: WHOSAIDIT_COLOR }]}>{p.username ?? "?"}</Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </View>
                );
              })}

              {!guessesSubmitted ? (
                <TouchableOpacity onPress={handleSubmitGuesses} disabled={!allAssigned || busy} activeOpacity={0.85}>
                  <LinearGradient
                    colors={[WHOSAIDIT_COLOR, "#2E8B74"]}
                    start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
                    style={[styles.submitBtn, (!allAssigned || busy) && styles.submitBtnOff]}
                  >
                    {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.submitBtnTxt}>{t.whosaidit.submitGuessesBtn}</Text>}
                  </LinearGradient>
                </TouchableOpacity>
              ) : (
                <View style={styles.waitingCard}>
                  <ActivityIndicator color={WHOSAIDIT_COLOR} />
                  <Text style={[styles.waitingTxt, isRtl && styles.rtl]}>{t.whosaidit.guessesSubmittedWaiting}</Text>
                  {isHost && (
                    <TouchableOpacity onPress={handleCloseGuessing} disabled={busy} activeOpacity={0.85}>
                      <View style={[styles.hostBtn, { borderColor: WHOSAIDIT_COLOR }]}>
                        <Text style={[styles.hostBtnTxt, { color: WHOSAIDIT_COLOR }]}>{t.whosaidit.closeGuessingBtn}</Text>
                      </View>
                    </TouchableOpacity>
                  )}
                </View>
              )}
            </View>
          )}

          {/* ══════════════ REVEAL ══════════════ */}
          {phase === "reveal" && room && (
            <View style={styles.guessWrap}>
              {revealLoading ? (
                <ActivityIndicator color={WHOSAIDIT_COLOR} style={{ marginTop: Spacing.lg }} />
              ) : (
                guessOrder.map((answerId, i) => {
                  const entry = revealData.byAnswer.get(answerId);
                  if (!entry) return null;
                  const anim = cardAnims[i % MAX_CARDS];
                  return (
                    <Animated.View
                      key={answerId}
                      style={[
                        styles.revealCard,
                        { opacity: anim, transform: [{ scale: anim.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }) }] },
                      ]}
                    >
                      <Text style={[styles.guessCardTxt, isRtl && styles.rtl]}>{entry.text}</Text>
                      <Text style={[styles.revealAuthorTxt, isRtl && styles.rtl]}>{t.whosaidit.realAuthorLabel(entry.authorName)}</Text>
                      {entry.guesses.length === 0 ? (
                        <Text style={styles.noOneGuessedTxt}>{t.whosaidit.noOneGuessed}</Text>
                      ) : (
                        <View style={[styles.chipRow, flexRow(isRtl)]}>
                          {entry.guesses.map((g, gi) => (
                            <View
                              key={gi}
                              style={[
                                styles.verdictChip,
                                { borderColor: g.isCorrect ? WHOSAIDIT_COLOR : Colors.red, backgroundColor: (g.isCorrect ? WHOSAIDIT_COLOR : Colors.red) + "18" },
                              ]}
                            >
                              <Text style={[styles.verdictChipTxt, { color: g.isCorrect ? WHOSAIDIT_COLOR : Colors.red }]}>
                                {g.guesserName} {g.isCorrect ? t.whosaidit.correctBadge : t.whosaidit.wrongBadge}
                              </Text>
                            </View>
                          ))}
                        </View>
                      )}
                    </Animated.View>
                  );
                })
              )}

              {!revealLoading && (
                <View style={styles.scoreboardWrap}>
                  <Text style={[styles.sectionLabel, isRtl && styles.rtl]}>{t.whosaidit.scoreboardTitle}</Text>
                  {sortedParticipants.map((p) => {
                    const totalRow = p.user_id ? revealData.totals.get(p.user_id) : undefined;
                    return (
                      <View key={p.id} style={[styles.scoreRow, flexRow(isRtl)]}>
                        <View style={[styles.scoreRowLeft, flexRow(isRtl)]}>
                          <Avatar uri={p.avatar_url} label={p.username ?? "?"} size={26} />
                          <Text style={styles.playerName}>{p.username ?? "?"}</Text>
                        </View>
                        <Text style={[styles.scoreRowRight, isRtl && styles.rtl]}>
                          {totalRow
                            ? t.whosaidit.roundScoreLabel(totalRow.correct, totalRow.fooled, totalRow.correct * 10 + totalRow.fooled * 5)
                            : `${p.score ?? 0} XP`}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              )}

              {isHost ? (
                <TouchableOpacity onPress={handleAdvanceRound} disabled={busy} activeOpacity={0.85}>
                  <LinearGradient
                    colors={[WHOSAIDIT_COLOR, "#2E8B74"]}
                    start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
                    style={styles.submitBtn}
                  >
                    {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.submitBtnTxt}>{t.whosaidit.continueBtn}</Text>}
                  </LinearGradient>
                </TouchableOpacity>
              ) : (
                <Text style={[styles.waitingTxt, isRtl && styles.rtl]}>{t.whosaidit.waitingForHost}</Text>
              )}
            </View>
          )}

          {/* ══════════════ ENDED ══════════════ */}
          {phase === "ended" && (
            <View style={styles.entryWrap}>
              <Text style={styles.entryEmoji}>🏁</Text>
              <Text style={[styles.entryTitle, isRtl && styles.rtl]}>{t.whosaidit.gameOverTitle}</Text>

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
                mode="whosaidit"
                roomId={room?.id ?? null}
                players={participants.map((p) => ({ userId: p.user_id, name: p.username ?? "?", avatarUrl: p.avatar_url }))}
                showFollow
                onLeaveRoom={leaveRoomLocally}
              />

              <TouchableOpacity onPress={handleLeave} activeOpacity={0.85}>
                <LinearGradient
                  colors={[WHOSAIDIT_COLOR, "#2E8B74"]}
                  start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
                  style={styles.submitBtn}
                >
                  <Text style={styles.submitBtnTxt}>{t.whosaidit.leaveLobby}</Text>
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

  langPill: { flexDirection: "row", backgroundColor: Colors.surface, borderRadius: BorderRadius.full, padding: 2 },
  langBtn: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: BorderRadius.full },
  langBtnOn: { backgroundColor: WHOSAIDIT_COLOR },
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
  joinBtn: { backgroundColor: WHOSAIDIT_COLOR, borderRadius: BorderRadius.md, paddingHorizontal: Spacing.lg, justifyContent: "center" },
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
  playerChipYou: { borderColor: WHOSAIDIT_COLOR },
  playerName: { ...Typography.caption, color: Colors.text, fontWeight: "600" },

  minPlayersHint: { ...Typography.caption, color: Colors.muted, textAlign: "center", marginTop: Spacing.sm },
  waitingCard: { alignItems: "center", gap: Spacing.sm, paddingVertical: Spacing.lg },
  waitingTxt: { ...Typography.body, color: Colors.sub, textAlign: "center" },
  hostBtn: { marginTop: Spacing.sm, borderWidth: 1.5, borderRadius: BorderRadius.full, paddingVertical: 8, paddingHorizontal: Spacing.lg },
  hostBtnTxt: { ...Typography.button, fontWeight: "700" },

  answerWrap: { alignItems: "center" },
  questionTxt: { ...Typography.h1, color: Colors.text, textAlign: "center", marginBottom: Spacing.lg },
  answerInput: {
    width: "100%", minHeight: 90, backgroundColor: Colors.surface, borderRadius: BorderRadius.lg,
    borderWidth: 1.5, borderColor: Colors.accent + "40", padding: Spacing.md, color: Colors.text,
    textAlignVertical: "top", marginBottom: Spacing.md,
  },
  submitBtn: { borderRadius: BorderRadius.lg, paddingVertical: Spacing.md, paddingHorizontal: Spacing.xl, alignItems: "center", minWidth: 220 },
  submitBtnOff: { opacity: 0.4 },
  submitBtnTxt: { ...Typography.button, color: "#fff" },

  guessWrap: { alignItems: "stretch" },
  guessCard: {
    backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, borderWidth: 1, borderColor: Colors.border,
    padding: Spacing.md, marginBottom: Spacing.sm,
  },
  guessCardMine: { borderColor: WHOSAIDIT_COLOR, backgroundColor: WHOSAIDIT_COLOR + "10" },
  yourAnswerLabel: { ...Typography.label, color: WHOSAIDIT_COLOR, marginBottom: 4, fontWeight: "700" },
  guessCardTxt: { ...Typography.body, color: Colors.text },
  chipRow: { flexWrap: "wrap", gap: Spacing.xs, marginTop: Spacing.sm },
  guessChip: {
    alignItems: "center", gap: 6, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surfaceHigh,
    borderRadius: BorderRadius.full, paddingVertical: 6, paddingHorizontal: Spacing.sm,
  },
  guessChipTxt: { ...Typography.caption, color: Colors.text, fontWeight: "600" },

  revealCard: {
    backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, borderWidth: 1, borderColor: Colors.border,
    padding: Spacing.md, marginBottom: Spacing.sm,
  },
  revealAuthorTxt: { ...Typography.caption, color: WHOSAIDIT_COLOR, fontWeight: "700", marginTop: 6 },
  noOneGuessedTxt: { ...Typography.caption, color: Colors.muted, marginTop: Spacing.xs, fontStyle: "italic" },
  verdictChip: { borderWidth: 1, borderRadius: BorderRadius.full, paddingVertical: 4, paddingHorizontal: Spacing.sm },
  verdictChipTxt: { ...Typography.caption, fontWeight: "700" },

  scoreboardWrap: { width: "100%", marginTop: Spacing.md, marginBottom: Spacing.lg },
  scoreRow: {
    justifyContent: "space-between", alignItems: "center", paddingVertical: Spacing.sm,
    borderBottomWidth: 1, borderBottomColor: Colors.border,
  },
  scoreRowLeft: { alignItems: "center", gap: Spacing.xs },
  scoreRowRight: { ...Typography.caption, color: Colors.sub },
  rankTxt: { ...Typography.body, color: Colors.muted, fontWeight: "800", width: 24 },
});
