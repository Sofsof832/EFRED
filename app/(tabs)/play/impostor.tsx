// app/(tabs)/play/impostor.tsx
// "Der Hochstapler" — hidden-role deduction Party variant. Own screen
// rather than a phase branch inside party.tsx or whosaidit.tsx, same
// precedent as both of those (couple.tsx originally, whosaidit.tsx after
// it): a distinct enough phase machine (answering -> accusing -> reveal)
// to not risk bolting it onto an already-large stateful screen.
//
// Answer phase reuses answers.submit unchanged (room_id set, so these
// stay out of the Feed, same as every other Party/whosaidit answer) —
// but unlike every other mode, each player's question_id here is NOT
// rooms.question_id (that column stays null for the whole room — see
// room-actions/index.ts's create_room). Every player fetches their OWN
// assigned variant via get_my_question (supabase/sql/impostor_mode.sql);
// the impostor is never told which variant they got.
//
// Every Animated.Value in this file is native-driver-only (opacity/
// transform) — no width bars, no JS-driven interpolations sharing a style
// object with a native one. See feedback_animation_rules: mixing native-
// and JS-driven animation in the same style object has crashed this app
// three times; the fix here is structural (nothing to mix), same as
// whosaidit.tsx.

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
import { Colors, Spacing, Typography, BorderRadius, PartyModeColors } from "../../../constants/design";
import { useLangStore, useAuthStore, useRoomStore, type Room } from "../../../store";
import { rooms as roomsApi, answers as answersApi, questions as questionsApi, serverNow } from "../../../lib/supabase";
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

type Phase = "entry" | "lobby" | "answering" | "accusing" | "reveal" | "ended";

type RoundAnswer = { answer_id: string; user_id: string; username: string; avatar_url: string | null; text: string };
type MyQuestion = {
  question_id: string; text_de: string; text_ar: string; text_en: string;
  submitted_by_user_id: string | null; show_author: boolean; submitter_username: string | null;
};
type ImpostorVoteRow = {
  voter_id: string;
  suspected_user_id: string;
  voter: { username: string; avatar_url: string | null } | null;
  suspected: { username: string; avatar_url: string | null } | null;
};
// impostorUserId is nullable: ON DELETE SET NULL fires if the impostor's
// account is later deleted (see account_deletion_fk_hardening.sql). Every
// read site below must guard against it explicitly — a naive `x ===
// revealInfo.impostorUserId` would accidentally match a GUEST's answer or
// participant row (also user_id === null) once this is null, wrongly
// flagging a guest as the impostor.
type RevealInfo = { impostorUserId: string | null; variantAText: string; variantBText: string; votes: ImpostorVoteRow[] };

// P1.7 — reconciled to the central PartyModeColors entry (party.tsx's
// entry-card identity for this mode) instead of its own divergent hex, so
// the mode's accent is the same color everywhere it appears. Text stays
// white throughout this file (submitBtnTxt, langTxtOn, etc.) — safe here
// because PartyModeColors.impostor.text is already white, unlike
// whosaidit's teal (which pairs with dark text and isn't reconciled for
// that reason — see whosaidit.tsx's WHOSAIDIT_COLOR comment).
const IMPOSTOR_COLOR = PartyModeColors.impostor.fill;
const IMPOSTOR_COLOR_DARK = PartyModeColors.impostor.shadow; // gradient's dark stop, same source as the fill above
const VARIANT_A_COLOR = "#5DCAA5";
const ANSWER_TIME = 45;
const MIN_PLAYERS = 4;
const MAX_PLAYERS = 8;
const MAX_CARDS = 8;
const QUESTION_RETRY_ATTEMPTS = 6;
const QUESTION_RETRY_DELAY_MS = 500;

function entryCardGradient(color: string): [string, string] {
  return [color + "35", Colors.bg];
}

function pickText(q: { text_de: string; text_ar: string; text_en: string | null } | null | undefined, lang: Lang): string {
  if (!q) return "";
  return lang === "AR" ? q.text_ar : lang === "EN" ? (q.text_en ?? q.text_de) : q.text_de;
}

// Fisher-Yates — pure display-order shuffle, same idiom as whosaidit.tsx.
function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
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

export default function ImpostorScreen() {
  const insets = useSafeAreaInsets();
  const { lang, setLang } = useLangStore();
  const t = translations[lang];
  const langKey = lang.toLowerCase() as "de" | "ar" | "en";
  const isRtl = lang === "AR";
  const currentUser = useAuthStore((s) => s.user);
  const { prefillCode } = useLocalSearchParams<{ prefillCode?: string }>();

  const { room, participants, isHost, setRoom, setParticipants, setChannel, setIsHost, leaveRoom } = useRoomStore();

  const [phase, setPhase] = useState<Phase>("entry");
  const [joinInput, setJoinInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [pendingArenaId, setPendingArenaId] = useState<string | null>(null);
  const [codeCopied, setCodeCopied] = useState(false);

  const [input, setInput] = useState("");
  const [timeLeft, setTimeLeft] = useState(ANSWER_TIME);
  const [submitted, setSubmitted] = useState(false);
  const [myQuestion, setMyQuestion] = useState<MyQuestion | null>(null);
  const [questionLoadFailed, setQuestionLoadFailed] = useState(false);

  const [roundAnswers, setRoundAnswers] = useState<RoundAnswer[]>([]);
  const [myVote, setMyVote] = useState<string | null>(null);
  const [voteSubmitted, setVoteSubmitted] = useState(false);

  const [revealInfo, setRevealInfo] = useState<RevealInfo | null>(null);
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
  const impostorBannerAnim = useRef(new Animated.Value(0)).current;

  // ── Unmount only ─────────────────────────────────────────────
  useEffect(() => () => {
    stopTimer();
    // The shared store's channel may belong to another mode's room by now.
    if (isOwn()) useRoomStore.getState().channel?.unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Pre-fills the join field when arriving here via party.tsx's redirect
  // (an impostor-room code typed into the Party tab's generic join field)
  // — see handleJoin there. Same pattern as couple.tsx. A plain useEffect
  // (not a lazy useState initializer) so it still applies if this tab is
  // already mounted from an earlier visit and the param changes on a
  // fresh push.
  useEffect(() => {
    if (typeof prefillCode === "string" && prefillCode) {
      setJoinInput(prefillCode.toUpperCase().slice(0, 6));
    }
  }, [prefillCode]);

  // ── Single round/phase-transition effect — the whole game loop.
  // Same stale-fetch guard idiom as whosaidit.tsx/party.tsx: tracks the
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
    if (room.phase === "accusing" && !roundChanged) {
      enterAccusing();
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
    notePartyRoomPhase("impostor", statsRoomId, statsRoomPhase);
  }, [statsRoomPhase, statsRoomId]);

  // ── Lobby -> playing: the first round. start_game only flips the phase
  // (round_number stays 1; the round's pair + impostor were already set up
  // server-side before the flip), which the transition effect above
  // deliberately ignores ("playing" there means a NEW round) — so without
  // this, nobody ever left the lobby. Same shape as party.tsx/couple.tsx.
  useEffect(() => {
    if (shouldEnterFirstRound(room?.phase, phase, isOwnRoom(room?.id, ownRoomIdRef.current))) {
      enterAnswering();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room?.phase, phase]);

  // Anchored to room.round_advanced_at (+ANSWER_TIME) instead of counting
  // down a local integer — a bare per-tick decrement drifts between
  // devices (JS timer imprecision, worse under Android's more aggressive
  // background/low-power throttling than iOS), and every client reading
  // the same DB timestamp gives everyone the same countdown instead of
  // each starting their own clock whenever their socket happened to
  // receive the round-start update. Falls back to serverNow() when
  // round_advanced_at isn't set yet (round 1 — start_game never writes
  // it, see room-actions/index.ts). enterAnswering awaits
  // fetchMyQuestionWithRetry before calling this — reading the deadline
  // fresh here (not captured earlier) correctly reflects any time already
  // lost to that retry loop, same as every other client's clock.
  // Bug #7 fix: serverNow() instead of Date.now() so a device clock
  // running ahead/behind the Supabase server doesn't give each player a
  // different countdown.
  const startTimer = () => {
    stopTimer();
    if (!isOwn()) return;
    const currentRoom = useRoomStore.getState().room;
    const anchorMs = currentRoom?.round_advanced_at
      ? new Date(currentRoom.round_advanced_at).getTime()
      : serverNow();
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
      { now: serverNow, setInterval: (fn, ms) => setInterval(fn, ms), clearInterval: (h) => clearInterval(h as ReturnType<typeof setInterval>) },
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
      onRoomUpdate: (payload: any) => useRoomStore.getState().setRoom(payload.new as Room),
    });
    setChannel(channel);

    if (roomRow.phase === "playing") enterAnswering();
    else if (roomRow.phase === "accusing") enterAccusing();
    else if (roomRow.phase === "scoring") enterReveal();
    else if (roomRow.phase === "ended") setPhase("ended");
    else setPhase("lobby");
  };

  const handleCreate = async (arenaId: string) => {
    if (!currentUser) {
      showAlert(t.impostor.notLoggedInTitle, t.impostor.notLoggedInMsg);
      return;
    }
    if (busy) return;
    setBusy(true);
    setPendingArenaId(arenaId);
    try {
      const roomRow = await roomsApi.create({
        tier: "standard",
        mode: "impostor",
        max_players: MAX_PLAYERS,
        category: arenaId === "mixed" ? undefined : arenaId,
      });
      enterRoom(roomRow as Room, true);
    } catch (err) {
      if (alertIfUgcError(err, t)) return;
      console.error("[Impostor] handleCreate failed:", err instanceof Error ? err.message : err);
      showAlert(t.impostor.createFailedTitle, t.impostor.createFailedMsg);
    } finally {
      setPendingArenaId(null);
      setBusy(false);
    }
  };

  const handleJoin = async () => {
    const code = joinInput.trim().toUpperCase();
    if (code.length < 6) {
      showAlert(t.impostor.invalidCodeTitle, t.impostor.invalidCodeMsg);
      return;
    }
    if (!currentUser) {
      showAlert(t.impostor.notLoggedInTitle, t.impostor.notLoggedInMsg);
      return;
    }
    if (busy) return;
    setBusy(true);
    try {
      const roomRow = await roomsApi.join(code, undefined, "impostor");
      if (roomRow.mode !== "impostor") {
        showAlert("", t.impostor.wrongModeMsg);
        return;
      }
      enterRoom(roomRow as Room, roomRow.host_id === currentUser?.id);
    } catch (err) {
      if (alertIfUgcError(err, t)) return;
      const msg = err instanceof Error ? err.message : "";
      if (msg.includes("Room mode mismatch")) {
        showAlert("", t.impostor.wrongModeMsg);
        return;
      }
      if (msg.includes("requires an account")) {
        showAlert(t.impostor.notLoggedInTitle, t.impostor.notLoggedInMsg);
        return;
      }
      showAlert(t.impostor.invalidCodeTitle, t.impostor.invalidCodeMsg);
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
      await Share.share({ message: t.impostor.shareMessage(room.code) });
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
    setMyQuestion(null);
    setRoundAnswers([]);
    setMyVote(null);
    setVoteSubmitted(false);
    setRevealInfo(null);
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
      console.error("[Impostor] startGame failed:", err instanceof Error ? err.message : err);
      showAlert(t.impostor.createFailedTitle, t.impostor.createFailedMsg);
    } finally {
      setBusy(false);
    }
  };

  // ── Answering ────────────────────────────────────────────────
  // Fetches this player's own assigned variant (see get_my_question in
  // supabase/sql/impostor_mode.sql). A short retry loop covers the brief
  // window right after the host's "Continue" tap where the room's phase
  // has already flipped to 'playing' but the new round's impostor_rounds
  // row hasn't committed yet — see advance_round's comment in
  // room-actions/index.ts. Not a new sync mechanism, just a bounded retry
  // on a single RPC call.
  const fetchMyQuestionWithRetry = async () => {
    const currentRoom = useRoomStore.getState().room;
    if (!currentRoom) return;
    for (let attempt = 0; attempt < QUESTION_RETRY_ATTEMPTS; attempt++) {
      try {
        const q = await roomsApi.getMyQuestion(currentRoom.id, currentRoom.round_number);
        if (q) {
          setMyQuestion(q);
          setQuestionLoadFailed(false);
          return;
        }
      } catch (err) {
        console.error("[Impostor] getMyQuestion failed:", err instanceof Error ? err.message : err);
      }
      await new Promise((resolve) => setTimeout(resolve, QUESTION_RETRY_DELAY_MS));
    }
    setQuestionLoadFailed(true);
  };

  const enterAnswering = async () => {
    stopTimer();
    setInput("");
    mySubmittedAnswerId.current = null;
    setSubmitted(false);
    setMyQuestion(null);
    setQuestionLoadFailed(false);
    setRoundAnswers([]);
    setMyVote(null);
    setVoteSubmitted(false);
    setRevealInfo(null);
    setPhase("answering");
    await fetchMyQuestionWithRetry();
    startTimer();
  };

  const submitAnswer = async () => {
    if (!isOwn()) return;
    const currentRoom = useRoomStore.getState().room;
    if (!input.trim() || busy || submitted || !currentRoom || !myQuestion?.question_id) return;
    const submitKey = `${currentRoom.round_number}:${myQuestion.question_id}`;
    if (!canSubmitAnswer({ questionId: submitKey, submittedQuestionId: submitLockRef.current, timedOut: false, alreadyAnsweredOnServer: false })) return;
    submitLockRef.current = submitKey;
    safeImpact(Haptics.ImpactFeedbackStyle.Medium);
    playSound("submit");
    setBusy(true);
    try {
      const real = await answersApi.submit({
        question_id: myQuestion.question_id,
        text: input.trim(),
        // Impostor mode has no style-pick step — same as every other
        // Party/group mode now (see app/(tabs)/index.tsx's daily flow,
        // the first place this went null).
        style: null,
        language: lang.toLowerCase() as Enums<"language_code">,
        room_id: currentRoom.id,
      });
      mySubmittedAnswerId.current = real.id;
      stopTimer();
      setSubmitted(true);
    } catch (err) {
      console.error("[Impostor] submitAnswer failed:", err instanceof Error ? err.message : err);
      // Not saved — release the lock so the player can try again.
      if (submitLockRef.current === submitKey) submitLockRef.current = null;
      // Content filter / block / suspension (lib/ugcErrors.ts): say why.
      const safetyMsg = ugcErrorMessage(err, t.safety);
      showAlert(safetyMsg ? "" : t.impostor.createFailedTitle, safetyMsg ?? t.impostor.createFailedMsg);
    } finally {
      setBusy(false);
    }
  };

  const handleCloseAnswering = async () => {
    if (!room || busy) return;
    setBusy(true);
    try {
      await roomsApi.closeImpostorAnswering(room.id);
    } catch (err) {
      console.error("[Impostor] closeImpostorAnswering failed:", err instanceof Error ? err.message : err);
    } finally {
      setBusy(false);
    }
  };

  // ── Accusing ─────────────────────────────────────────────────
  const enterAccusing = async () => {
    const currentRoom = useRoomStore.getState().room;
    stopTimer();
    if (currentRoom) {
      try {
        const rows = await roomsApi.getRoundAnswers(currentRoom.id, currentRoom.round_number);
        setRoundAnswers(shuffle(rows));
      } catch (err) {
        console.error("[Impostor] getRoundAnswers failed:", err instanceof Error ? err.message : err);
        setRoundAnswers([]);
      }
    }
    setMyVote(null);
    setVoteSubmitted(false);
    setPhase("accusing");
  };

  const handleSelectVote = (userId: string) => {
    if (voteSubmitted) return;
    safeImpact(Haptics.ImpactFeedbackStyle.Light);
    setMyVote(userId);
  };

  const handleSubmitVote = async () => {
    if (!room || !myVote || busy) return;
    setBusy(true);
    try {
      await roomsApi.submitImpostorVote(room.id, room.round_number, myVote);
      safeNotification(Haptics.NotificationFeedbackType.Success);
      setVoteSubmitted(true);
    } catch (err) {
      console.error("[Impostor] submitImpostorVote failed:", err instanceof Error ? err.message : err);
      showAlert(t.impostor.createFailedTitle, t.impostor.createFailedMsg);
    } finally {
      setBusy(false);
    }
  };

  const handleCloseAccusing = async () => {
    if (!room || busy) return;
    setBusy(true);
    try {
      await roomsApi.closeImpostorRound(room.id, room.round_number);
    } catch (err) {
      console.error("[Impostor] closeImpostorRound failed:", err instanceof Error ? err.message : err);
    } finally {
      setBusy(false);
    }
  };

  // ── Reveal ───────────────────────────────────────────────────
  const playRevealAnimation = (count: number) => {
    cardAnims.forEach((v) => v.setValue(0));
    impostorBannerAnim.setValue(0);
    for (let i = 0; i < Math.min(count, MAX_CARDS); i++) {
      Animated.sequence([
        Animated.delay(i * 350),
        Animated.spring(cardAnims[i], { toValue: 1, friction: 7, useNativeDriver: true }),
      ]).start();
    }
    Animated.sequence([
      Animated.delay(Math.min(count, MAX_CARDS) * 350 + 300),
      Animated.spring(impostorBannerAnim, { toValue: 1, friction: 6, useNativeDriver: true }),
    ]).start();
  };

  // Every client (host included) independently rebuilds the reveal from
  // raw RLS-readable rows once phase='scoring' — same pattern as
  // whosaidit.tsx's revealData: close_impostor_round's RETURNS TABLE only
  // ever reaches the host who called it.
  const enterReveal = async () => {
    const currentRoom = useRoomStore.getState().room;
    if (!currentRoom) return;
    setRevealLoading(true);
    try {
      const roundRow = await roomsApi.getImpostorRound(currentRoom.id, currentRoom.round_number);
      if (roundRow) {
        const [pairRow, votes] = await Promise.all([
          roomsApi.getQuestionPair(roundRow.pair_id),
          roomsApi.getImpostorVotesForRound(currentRoom.id, currentRoom.round_number),
        ]);
        let variantAText = "";
        let variantBText = "";
        if (pairRow) {
          const [qa, qb] = await Promise.all([
            questionsApi.getById(pairRow.question_a_id),
            questionsApi.getById(pairRow.question_b_id),
          ]);
          variantAText = pickText(qa as any, lang);
          variantBText = pickText(qb as any, lang);
        }
        setRevealInfo({ impostorUserId: roundRow.impostor_user_id, variantAText, variantBText, votes: votes as ImpostorVoteRow[] });
      } else {
        setRevealInfo(null);
      }
    } catch (err) {
      console.error("[Impostor] enterReveal fetch failed:", err instanceof Error ? err.message : err);
      setRevealInfo(null);
    } finally {
      setRevealLoading(false);
    }
    await refetchParticipants();
    setPhase("reveal");
    playRevealAnimation(roundAnswers.length);
  };

  const handleAdvanceRound = async () => {
    if (!room || busy) return;
    setBusy(true);
    try {
      await roomsApi.advanceRound(room.id);
    } catch (err) {
      console.error("[Impostor] advanceRound failed:", err instanceof Error ? err.message : err);
    } finally {
      setBusy(false);
    }
  };

  // Client-side recomputation of the same scoring rule
  // close_impostor_round already applied server-side (+10 correct
  // accusation, +15 to an undetected impostor) — purely presentational,
  // same reasoning as whosaidit.tsx's revealData.
  const revealComputed = useMemo(() => {
    if (!revealInfo) return null;
    const votesMap = new Map<string, string>();
    for (const v of revealInfo.votes) votesMap.set(v.voter_id, v.suspected_user_id);

    const totalPlayers = participants.filter((p) => p.user_id).length;
    // votes.suspected_user_id is never null (ON DELETE CASCADE, not SET
    // NULL — see account_deletion_fk_hardening.sql), so this filter can
    // never accidentally match on null===null — but if the impostor's own
    // account was deleted (impostorUserId null), it also can never match
    // anything, so votesAgainstImpostor is not a meaningful count anymore:
    // once the account is gone there is no way to know which votes were
    // "against" them. impostorOutcome makes that explicit as 'unknown'
    // rather than defaulting impostorSurvived to true and asserting a
    // result we can't verify (the actual XP was already correctly awarded
    // server-side at round-close time, in close_impostor_round — this is
    // purely about not re-asserting an outcome on a later redisplay).
    const votesAgainstImpostor = revealInfo.votes.filter((v) => v.suspected_user_id === revealInfo.impostorUserId).length;
    const impostorSurvived = totalPlayers === 0 ? true : votesAgainstImpostor < totalPlayers / 2;
    const impostorOutcome: "survived" | "caught" | "unknown" =
      revealInfo.impostorUserId == null ? "unknown" : impostorSurvived ? "survived" : "caught";

    const perAnswer = roundAnswers.map((a) => {
      // Guard is load-bearing: a.user_id is null for guest answers too, so
      // without the impostorUserId != null check, a deleted impostor would
      // make an arbitrary guest's answer read as "the impostor's answer".
      const isImpostorAnswer = revealInfo.impostorUserId != null && a.user_id === revealInfo.impostorUserId;
      const accusers = revealInfo.votes
        .filter((v) => v.suspected_user_id === a.user_id)
        .map((v) => ({ name: v.voter?.username ?? "?", correct: isImpostorAnswer }));
      return { ...a, isImpostorAnswer, accusers };
    });

    const totals = new Map<string, { username: string; avatarUrl: string | null; xp: number; isImpostor: boolean; correct: boolean | null }>();
    for (const p of participants) {
      if (!p.user_id) continue;
      // p.user_id is guaranteed non-null here, so this specific comparison
      // was never at risk of a null===null false match.
      const isImp = p.user_id === revealInfo.impostorUserId;
      const theirVote = votesMap.get(p.user_id) ?? null;
      // Guard is load-bearing: theirVote defaults to null for anyone who
      // didn't vote. Without the impostorUserId != null check, a deleted
      // impostor would make every non-voter read as "correctly identified
      // the impostor".
      const correct = isImp ? null : revealInfo.impostorUserId != null && theirVote === revealInfo.impostorUserId;
      const xp = isImp ? (impostorSurvived ? 15 : 0) : correct ? 10 : 0;
      totals.set(p.user_id, { username: p.username ?? "?", avatarUrl: p.avatar_url ?? null, xp, isImpostor: isImp, correct });
    }

    return { totalPlayers, votesAgainstImpostor, impostorSurvived, impostorOutcome, perAnswer, totals };
  }, [revealInfo, roundAnswers, participants]);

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

  const votableAnswers = useMemo(
    () => roundAnswers.filter((a) => a.user_id !== currentUser?.id),
    [roundAnswers, currentUser?.id]
  );
  const myOwnAnswer = useMemo(
    () => roundAnswers.find((a) => a.user_id === currentUser?.id) ?? null,
    [roundAnswers, currentUser?.id]
  );

  // ── GameHUD props — pure display mapping over already-existing state.
  // See components/GameHUD.tsx: never feed it anything this viewer isn't
  // already safe to see (no "your role" signal exists client-side for this
  // mode pre-reveal, so none is ever passed here).
  const hudPhaseLabel =
    phase === "accusing" ? t.impostor.accusingTitle :
    phase === "reveal"   ? t.impostor.revealTitle :
    undefined;
  const hudRoundLabel =
    phase === "answering" && room ? t.impostor.roundLabel(room.round_number, room.total_rounds) : undefined;
  const hudRoundCompact =
    phase === "answering" && room ? `${room.round_number}/${room.total_rounds}` : undefined;
  const hudTimerSeconds = phase === "answering" && !!myQuestion && !submitted ? timeLeft : undefined;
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
          modeTitle={t.impostor.entryTitle}
          roomCode={phase !== "entry" && room ? room.code : undefined}
          phaseLabel={hudPhaseLabel}
          roundLabel={hudRoundLabel}
          roundCompact={hudRoundCompact}
          timerSeconds={hudTimerSeconds}
          playersLabel={hudPlayersLabel}
          onExit={phase !== "entry" ? handleExitPress : undefined}
          accentColor={IMPOSTOR_COLOR}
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
              <Text style={styles.entryEmoji}>🎭</Text>
              <Text style={[styles.entryTitle, isRtl && styles.rtl]}>{t.impostor.entryTitle}</Text>
              <Text style={[styles.entrySub, isRtl && styles.rtl]}>{t.impostor.entrySub}</Text>

              <Text style={[styles.sectionLabel, isRtl && styles.rtl]}>{t.impostor.pickCategoryTitle}</Text>
              <View style={[styles.modeGrid, flexRow(isRtl)]}>
                {ARENAS.map((a) => {
                  const isMixed = a.id === "mixed";
                  const title = isMixed ? t.impostor.freePlayTitle : a.names[langKey];
                  const subtitle = isMixed ? t.impostor.freePlaySubtitle : t.impostor.arenaCardSubtitle(a.names[langKey]);
                  return (
                    <TouchableOpacity
                      key={a.id}
                      onPress={() => handleCreate(a.id)}
                      activeOpacity={0.85}
                      disabled={busy}
                      style={styles.modeCardWrap}
                    >
                      <LinearGradient
                        colors={entryCardGradient(IMPOSTOR_COLOR)}
                        start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
                        style={[styles.entryModeCard, { borderColor: IMPOSTOR_COLOR + "40" }]}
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
                <Text style={styles.dividerTxt}>{t.impostor.orJoin}</Text>
                <View style={styles.dividerLine} />
              </View>

              <View style={[styles.joinRow, flexRow(isRtl)]}>
                <TextInput
                  // P1.10 — join code stays LTR regardless of app language.
                  style={styles.codeInput}
                  placeholder={t.impostor.codePlaceholder}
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
                  <Text style={styles.joinBtnTxt}>{t.impostor.join}</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {/* ══════════════ LOBBY ══════════════ */}
          {phase === "lobby" && room && (
            <View>
              <LinearGradient
                colors={[IMPOSTOR_COLOR, IMPOSTOR_COLOR_DARK]}
                start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
                style={styles.codeCard}
              >
                <Text style={styles.codeCardLabel}>{t.impostor.roomCodeLabel}</Text>
                <Text style={styles.codeCardCode}>{room.code}</Text>
                <Text style={styles.codeCardHint}>{t.impostor.shareCode}</Text>
                <View style={[styles.codeActionsRow, flexRow(isRtl)]}>
                  <TouchableOpacity onPress={handleCopyCode} style={styles.codeActionBtn} activeOpacity={0.8}>
                    <Text style={styles.codeActionBtnTxt}>{codeCopied ? t.impostor.copiedConfirm : t.impostor.copyCode}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={handleShareInvite} style={styles.codeActionBtn} activeOpacity={0.8}>
                    <Text style={styles.codeActionBtnTxt}>{t.impostor.shareInvite}</Text>
                  </TouchableOpacity>
                </View>
              </LinearGradient>

              <Text style={[styles.playersReadyTxt, isRtl && styles.rtl]}>{t.impostor.playersReady(participants.length)}</Text>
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
                      colors={[IMPOSTOR_COLOR, IMPOSTOR_COLOR_DARK]}
                      start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
                      style={[styles.submitBtn, (busy || participants.length < MIN_PLAYERS) && styles.submitBtnOff]}
                    >
                      {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.submitBtnTxt}>{t.impostor.startGame}</Text>}
                    </LinearGradient>
                  </TouchableOpacity>
                  {participants.length < MIN_PLAYERS && (
                    <Text style={[styles.minPlayersHint, isRtl && styles.rtl]}>{t.impostor.minPlayersHint(participants.length)}</Text>
                  )}
                </>
              ) : (
                <Text style={[styles.waitingTxt, isRtl && styles.rtl]}>{t.impostor.hostHint}</Text>
              )}
            </View>
          )}

          {/* ══════════════ ANSWERING ══════════════ */}
          {phase === "answering" && room && (
            <View style={styles.answerWrap}>
              {!myQuestion ? (
                questionLoadFailed ? (
                  <Text style={[styles.waitingTxt, isRtl && styles.rtl]}>{t.impostor.createFailedMsg}</Text>
                ) : (
                  <ActivityIndicator color={IMPOSTOR_COLOR} style={{ marginVertical: Spacing.lg }} />
                )
              ) : (
                <>
                  <Text style={[styles.questionTxt, isRtl && styles.rtl]}>{pickText(myQuestion, lang)}</Text>
                  <QuestionAttribution
                    lang={lang}
                    submittedByUserId={myQuestion.submitted_by_user_id}
                    showAuthor={myQuestion.show_author}
                    submitterUsername={myQuestion.submitter_username}
                  />

                  {!submitted ? (
                    <>
                      <TextInput
                        style={[styles.answerInput, isRtl && styles.rtl]}
                        placeholder={t.impostor.placeholder}
                        placeholderTextColor={Colors.muted}
                        value={input}
                        onChangeText={(text) => setInput(text.slice(0, 80))}
                        multiline
                        maxLength={80}
                      />
                      <TouchableOpacity onPress={submitAnswer} disabled={!input.trim() || busy} activeOpacity={0.85}>
                        <LinearGradient
                          colors={[IMPOSTOR_COLOR, IMPOSTOR_COLOR_DARK]}
                          start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
                          style={[styles.submitBtn, (!input.trim() || busy) && styles.submitBtnOff]}
                        >
                          {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.submitBtnTxt}>{t.impostor.submit}</Text>}
                        </LinearGradient>
                      </TouchableOpacity>
                    </>
                  ) : (
                    <View style={styles.waitingCard}>
                      <ActivityIndicator color={IMPOSTOR_COLOR} />
                      <Text style={[styles.waitingTxt, isRtl && styles.rtl]}>{t.impostor.waitingForOthers}</Text>
                      {isHost && (
                        <TouchableOpacity onPress={handleCloseAnswering} disabled={busy} activeOpacity={0.85}>
                          <View style={[styles.hostBtn, { borderColor: IMPOSTOR_COLOR }]}>
                            <Text style={[styles.hostBtnTxt, { color: IMPOSTOR_COLOR }]}>{t.impostor.startAccusingBtn}</Text>
                          </View>
                        </TouchableOpacity>
                      )}
                    </View>
                  )}
                </>
              )}
            </View>
          )}

          {/* ══════════════ ACCUSING ══════════════ */}
          {phase === "accusing" && room && (
            <View style={styles.guessWrap}>
              <Text style={[styles.accusingSubTxt, isRtl && styles.rtl]}>{t.impostor.accusingSub}</Text>

              {myOwnAnswer && (
                <View style={[styles.guessCard, styles.guessCardMine]}>
                  <Text style={styles.yourAnswerLabel}>{t.impostor.yourAnswerLabel}</Text>
                  <Text style={[styles.guessCardTxt, isRtl && styles.rtl]}>{myOwnAnswer.text}</Text>
                </View>
              )}

              {votableAnswers.map((a) => {
                const selected = myVote === a.user_id;
                return (
                  <TouchableOpacity
                    key={a.answer_id}
                    onPress={() => handleSelectVote(a.user_id)}
                    disabled={voteSubmitted}
                    activeOpacity={0.85}
                    style={[styles.voteCard, selected && { borderColor: IMPOSTOR_COLOR, backgroundColor: IMPOSTOR_COLOR + "14" }]}
                  >
                    <View style={[styles.voteCardHeader, flexRow(isRtl)]}>
                      <Avatar uri={a.avatar_url} label={a.username ?? "?"} size={26} />
                      <Text style={styles.playerName}>{a.username ?? "?"}</Text>
                      {selected && <Text style={[styles.voteSelectedMark, { color: IMPOSTOR_COLOR }]}>●</Text>}
                    </View>
                    <Text style={[styles.guessCardTxt, isRtl && styles.rtl]}>{a.text}</Text>
                  </TouchableOpacity>
                );
              })}

              {!voteSubmitted ? (
                <TouchableOpacity onPress={handleSubmitVote} disabled={!myVote || busy} activeOpacity={0.85}>
                  <LinearGradient
                    colors={[IMPOSTOR_COLOR, IMPOSTOR_COLOR_DARK]}
                    start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
                    style={[styles.submitBtn, (!myVote || busy) && styles.submitBtnOff]}
                  >
                    {busy ? <ActivityIndicator color="#fff" /> : (
                      <Text style={styles.submitBtnTxt}>
                        {myVote ? t.impostor.voteConfirmedLabel(roundAnswers.find((a) => a.user_id === myVote)?.username ?? "?") : t.impostor.startAccusingBtn}
                      </Text>
                    )}
                  </LinearGradient>
                </TouchableOpacity>
              ) : (
                <View style={styles.waitingCard}>
                  <ActivityIndicator color={IMPOSTOR_COLOR} />
                  <Text style={[styles.waitingTxt, isRtl && styles.rtl]}>{t.impostor.voteSubmittedWaiting}</Text>
                  {isHost && (
                    <TouchableOpacity onPress={handleCloseAccusing} disabled={busy} activeOpacity={0.85}>
                      <View style={[styles.hostBtn, { borderColor: IMPOSTOR_COLOR }]}>
                        <Text style={[styles.hostBtnTxt, { color: IMPOSTOR_COLOR }]}>{t.impostor.closeAccusingBtn}</Text>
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
              {revealLoading || !revealComputed ? (
                <ActivityIndicator color={IMPOSTOR_COLOR} style={{ marginTop: Spacing.lg }} />
              ) : (
                <>
                  <View style={[styles.variantRow, flexRow(isRtl)]}>
                    <View style={[styles.variantCard, { borderColor: VARIANT_A_COLOR }]}>
                      <Text style={[styles.variantLabel, { color: VARIANT_A_COLOR }]}>{t.impostor.variantALabel}</Text>
                      <Text style={[styles.variantTxt, isRtl && styles.rtl]}>{revealInfo?.variantAText}</Text>
                    </View>
                    <View style={[styles.variantCard, { borderColor: IMPOSTOR_COLOR }]}>
                      <Text style={[styles.variantLabel, { color: IMPOSTOR_COLOR }]}>{t.impostor.variantBLabel}</Text>
                      <Text style={[styles.variantTxt, isRtl && styles.rtl]}>{revealInfo?.variantBText}</Text>
                    </View>
                  </View>

                  {revealComputed.perAnswer.map((a, i) => {
                    const anim = cardAnims[i % MAX_CARDS];
                    return (
                      <Animated.View
                        key={a.answer_id}
                        style={[
                          styles.revealCard,
                          a.isImpostorAnswer && { borderColor: IMPOSTOR_COLOR },
                          { opacity: anim, transform: [{ scale: anim.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }) }] },
                        ]}
                      >
                        <View style={[styles.revealCardHeader, flexRow(isRtl)]}>
                          <Avatar uri={a.avatar_url} label={a.username ?? "?"} size={24} />
                          <Text style={styles.playerName}>{a.username ?? "?"}</Text>
                          {a.isImpostorAnswer && <Text style={styles.impostorTag}>🎭</Text>}
                        </View>
                        <Text style={[styles.guessCardTxt, isRtl && styles.rtl]}>{a.text}</Text>
                        {a.accusers.length === 0 ? (
                          <Text style={styles.noOneGuessedTxt}>{t.impostor.didNotVoteLabel}</Text>
                        ) : (
                          <View style={[styles.chipRow, flexRow(isRtl)]}>
                            {a.accusers.map((acc, ai) => (
                              <View
                                key={ai}
                                style={[
                                  styles.verdictChip,
                                  { borderColor: acc.correct ? IMPOSTOR_COLOR : Colors.border, backgroundColor: (acc.correct ? IMPOSTOR_COLOR : Colors.border) + "18" },
                                ]}
                              >
                                <Text style={[styles.verdictChipTxt, { color: acc.correct ? IMPOSTOR_COLOR : Colors.sub }]}>
                                  {t.impostor.votedForLabel(acc.name)} {acc.correct ? t.impostor.correctVoteBadge : t.impostor.wrongVoteBadge}
                                </Text>
                              </View>
                            ))}
                          </View>
                        )}
                      </Animated.View>
                    );
                  })}

                  <Animated.View
                    style={[
                      styles.impostorBanner,
                      { opacity: impostorBannerAnim, transform: [{ scale: impostorBannerAnim.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1] }) }] },
                    ]}
                  >
                    <Text style={styles.impostorBannerTitle}>
                      {t.impostor.impostorRevealLabel(
                        // Strict === null, not == null: revealInfo itself
                        // being unloaded yields undefined here, which must
                        // still fall through to "?", not the deleted-user
                        // label — only an explicitly-null impostorUserId on
                        // an already-loaded revealInfo means "deleted".
                        revealInfo?.impostorUserId === null
                          ? t.party.deletedUserLabel
                          : participants.find((p) => p.user_id === revealInfo?.impostorUserId)?.username ?? "?"
                      )}
                    </Text>
                    <Text
                      style={[
                        styles.impostorBannerSub,
                        { color: revealComputed.impostorOutcome === "unknown" ? Colors.sub : revealComputed.impostorOutcome === "survived" ? IMPOSTOR_COLOR : Colors.sub },
                      ]}
                    >
                      {revealComputed.impostorOutcome === "unknown"
                        ? t.impostor.unknownOutcomeLabel
                        : revealComputed.impostorOutcome === "survived"
                        ? t.impostor.survivedLabel
                        : t.impostor.caughtLabel}
                    </Text>
                  </Animated.View>

                  <View style={styles.scoreboardWrap}>
                    <Text style={[styles.sectionLabel, isRtl && styles.rtl]}>{t.impostor.scoreboardTitle}</Text>
                    {sortedParticipants.map((p) => {
                      const totalRow = p.user_id ? revealComputed.totals.get(p.user_id) : undefined;
                      return (
                        <View key={p.id} style={[styles.scoreRow, flexRow(isRtl)]}>
                          <View style={[styles.scoreRowLeft, flexRow(isRtl)]}>
                            <Avatar uri={p.avatar_url} label={p.username ?? "?"} size={26} />
                            <Text style={styles.playerName}>{p.username ?? "?"}</Text>
                          </View>
                          <Text style={[styles.scoreRowRight, isRtl && styles.rtl]}>
                            {totalRow ? t.impostor.roundScoreLabel(totalRow.xp) : `${p.score ?? 0} XP`}
                          </Text>
                        </View>
                      );
                    })}
                  </View>
                </>
              )}

              {isHost ? (
                <TouchableOpacity onPress={handleAdvanceRound} disabled={busy} activeOpacity={0.85}>
                  <LinearGradient
                    colors={[IMPOSTOR_COLOR, IMPOSTOR_COLOR_DARK]}
                    start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
                    style={styles.submitBtn}
                  >
                    {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.submitBtnTxt}>{t.impostor.continueBtn}</Text>}
                  </LinearGradient>
                </TouchableOpacity>
              ) : (
                <Text style={[styles.waitingTxt, isRtl && styles.rtl]}>{t.impostor.waitingForHost}</Text>
              )}
            </View>
          )}

          {/* ══════════════ ENDED ══════════════ */}
          {phase === "ended" && (
            <View style={styles.entryWrap}>
              <Text style={styles.entryEmoji}>🏁</Text>
              <Text style={[styles.entryTitle, isRtl && styles.rtl]}>{t.impostor.gameOverTitle}</Text>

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
                mode="impostor"
                roomId={room?.id ?? null}
                players={participants.map((p) => ({ userId: p.user_id, name: p.username ?? "?", avatarUrl: p.avatar_url }))}
                showFollow
                onLeaveRoom={leaveRoomLocally}
              />

              <TouchableOpacity onPress={handleLeave} activeOpacity={0.85}>
                <LinearGradient
                  colors={[IMPOSTOR_COLOR, IMPOSTOR_COLOR_DARK]}
                  start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
                  style={styles.submitBtn}
                >
                  <Text style={styles.submitBtnTxt}>{t.impostor.leaveLobby}</Text>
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
  langBtnOn: { backgroundColor: IMPOSTOR_COLOR },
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
  joinBtn: { backgroundColor: IMPOSTOR_COLOR, borderRadius: BorderRadius.md, paddingHorizontal: Spacing.lg, justifyContent: "center" },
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
  playerChipYou: { borderColor: IMPOSTOR_COLOR },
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
  accusingSubTxt: { ...Typography.caption, color: Colors.sub, textAlign: "center", marginBottom: Spacing.md },
  guessCard: {
    backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, borderWidth: 1, borderColor: Colors.border,
    padding: Spacing.md, marginBottom: Spacing.sm,
  },
  guessCardMine: { borderColor: IMPOSTOR_COLOR, backgroundColor: IMPOSTOR_COLOR + "10" },
  yourAnswerLabel: { ...Typography.label, color: IMPOSTOR_COLOR, marginBottom: 4, fontWeight: "700" },
  guessCardTxt: { ...Typography.body, color: Colors.text },
  chipRow: { flexWrap: "wrap", gap: Spacing.xs, marginTop: Spacing.sm },

  voteCard: {
    backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, borderWidth: 1, borderColor: Colors.border,
    padding: Spacing.md, marginBottom: Spacing.sm,
  },
  voteCardHeader: { alignItems: "center", gap: Spacing.xs, marginBottom: Spacing.xs },
  voteSelectedMark: { fontSize: 18, marginLeft: "auto" },

  revealCard: {
    backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, borderWidth: 1, borderColor: Colors.border,
    padding: Spacing.md, marginBottom: Spacing.sm,
  },
  revealCardHeader: { alignItems: "center", gap: Spacing.xs, marginBottom: 4 },
  impostorTag: { fontSize: 16, marginLeft: 4 },
  noOneGuessedTxt: { ...Typography.caption, color: Colors.muted, marginTop: Spacing.xs, fontStyle: "italic" },
  verdictChip: { borderWidth: 1, borderRadius: BorderRadius.full, paddingVertical: 4, paddingHorizontal: Spacing.sm },
  verdictChipTxt: { ...Typography.caption, fontWeight: "700" },

  variantRow: { flexWrap: "wrap", gap: Spacing.sm, marginBottom: Spacing.md },
  variantCard: {
    flex: 1, minWidth: 140, backgroundColor: Colors.surface, borderRadius: BorderRadius.lg,
    borderWidth: 1.5, padding: Spacing.md,
  },
  variantLabel: { ...Typography.label, fontWeight: "800", marginBottom: 4, textTransform: "uppercase" },
  variantTxt: { ...Typography.body, color: Colors.text },

  impostorBanner: {
    alignItems: "center", backgroundColor: Colors.surfaceHigh, borderRadius: BorderRadius.lg,
    borderWidth: 1, borderColor: IMPOSTOR_COLOR, paddingVertical: Spacing.lg, marginVertical: Spacing.md,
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
