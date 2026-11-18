// app/(tabs)/play/couple.tsx
// "Zu zweit" — a private 2-person room (reuses the same rooms
// infrastructure as Party, mode='couple', max_players=2). No voting, no
// winner: both partners answer the same question, answers stay hidden
// until both have submitted, then a side-by-side reveal where each can
// (optionally) tap "😍 Das trifft es" on the OTHER partner's answer.
//
// "Hidden until both submit" is enforced purely client-side (see the
// phase==="answering" render below) — postgres_changes delivers a
// partner's answer row the instant they insert it, before this client has
// necessarily answered, so the gate is "don't render the text", not "don't
// fetch it". There's no server-side concept of a couple round being
// closed for voting; close_round (room-actions/index.ts) just advances
// round_number/question_id for this mode, skipping all vote/winner logic.

import React, { useState, useRef, useEffect } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  Animated,
  Easing,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import * as Haptics from "expo-haptics";
import * as Clipboard from "expo-clipboard";
import ViewShot from "react-native-view-shot";
import { safeImpact, safeNotification } from "../../../lib/haptics";
import { playSound } from "../../../lib/sound";
import { captureAndShare, shareRoomInvite } from "../../../lib/share";
import { Colors, Spacing, Typography, BorderRadius, PartyGameTheme } from "../../../constants/design";
import { useLangStore, useAuthStore, useRoomStore, useGameStore, type Room } from "../../../store";
import { rooms as roomsApi, answers as answersApi, questions as questionsApi } from "../../../lib/supabase";
import { isOwnRoom, shouldEnterFirstRound } from "../../../lib/roomGuards";
import { ugcErrorMessage } from "../../../lib/ugcErrors";
import type { Enums } from "../../../lib/database.types";
import { translations, LANGS, type Lang } from "../../../lib/i18n";
import { flexRow } from "../../../lib/rtl";
import { Avatar } from "../../../components/Avatar";
import { GameHUD } from "../../../components/GameHUD";
import { PartyDailyHandoff } from "../../../components/PartyDailyHandoff";
import { notePartyRoomPhase } from "../../../lib/partyAnalytics";
import { QuestionAttribution } from "../../../components/QuestionAttribution";
import { CoupleCompatibilityShareCard } from "../../../components/CoupleCompatibilityShareCard";
import { showAlert, confirmAlert } from "../../../lib/alert";
import { alertIfUgcError } from "../../../lib/ugcAlert";
import { roomTimerSeconds } from "../../../lib/partyFlow";
import { roomErrorKind, roomErrorText } from "../../../lib/roomErrors";
import {
  COUPLE_LEVELS,
  coupleLevelIndexForRound,
  COUPLE_TOTAL_ROUNDS,
  COUPLE_MODE_LEVEL_INDEX,
  coupleModeCreatePayload,
  type CoupleMode,
} from "../../../lib/couple";

type Phase = "entry" | "lobby" | "levelup" | "answering" | "revealing" | "ended";

// The countdown is gone by default ("entspannt"): a couple answers at
// their own pace — it never did anything when it hit zero anyway, it only
// added pressure. Shown again only for a room with rooms.timer_seconds set.
const ANSWER_TIME = 45;
const HEART_COUNT = 6;
const LEVEL_EMOJI = ["👀", "🦋", "✨", "🔥", "💬", "🤝", "🕊️", "💫"];

// The vertical "level path" — top of screen at start of the game to the
// deepest level at the end. Pink at the current level, fading to purple
// then to nothing further down, since levels beyond "next" are never named
// (see CoupleLevelPath below).
const PATH_PINK = "#D4537E";
const PATH_PURPLE = "#7F77DD";

// Renders the couple's progression as a path instead of a grid of 8 equally
// visible pills: only the active level is named in full, the level right
// after it is a locked "?" (so advancing feels like an unlock, not a menu
// pick), and everything past that is an unlabeled fading trail — the whole
// point is that neither partner can see what's coming.
//
// Owns its own one-shot "reveal" animation: when `activeIndex` increases
// from what it was on the previous render (i.e. the couple just leveled
// up), the active slot morphs from the locked "?" look to the real
// icon+name via an opacity/scale crossfade — both driver-native so it can
// run underneath the full-screen level-up interstitial (see the `levelup`
// phase below) without jank. On first mount (starting fresh, or the
// gameplay header mounting at whatever level a joiner's room already sits
// at) there's nothing to reveal, so it snaps straight to the resolved
// state instead of animating from a "?" that was never shown.
function CoupleLevelPath({
  activeIndex,
  isRtl,
  nextLevelHint,
  levelName,
  caption,
  endIndex = COUPLE_LEVELS.length - 1,
}: {
  activeIndex: number;
  isRtl: boolean;
  nextLevelHint: string;
  levelName: (i: number) => string;
  caption?: string;
  // The last level index THIS room's path ever reaches — COUPLE_LEVELS'
  // last index (7) for a default/no-coupleMode room, or the sub-mode's own
  // last index (3 for "new", 7 for "deep" — see COUPLE_MODE_LEVEL_INDEX)
  // for an "Erstes Kapitel"/"Tiefe Verbindung" room. Bounds hasNext/
  // trailCount below so the "coming soon" node and fading trail never
  // imply levels this room will never actually play.
  endIndex?: number;
}) {
  const prevActiveIndexRef = useRef(activeIndex);
  const revealAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (activeIndex > prevActiveIndexRef.current) {
      revealAnim.setValue(0);
      Animated.timing(revealAnim, {
        toValue: 1,
        duration: 450,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    }
    prevActiveIndexRef.current = activeIndex;
  }, [activeIndex, revealAnim]);

  const ghostOpacity = revealAnim.interpolate({ inputRange: [0, 1], outputRange: [1, 0] });
  const ghostScale = revealAnim.interpolate({ inputRange: [0, 1], outputRange: [1, 0.7] });
  const revealScale = revealAnim.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1] });

  const nextIndex = activeIndex + 1;
  const hasNext = nextIndex <= endIndex;
  const trailCount = Math.max(0, endIndex - activeIndex - 1);

  return (
    <View style={pathStyles.wrap}>
      <View style={[pathStyles.row, flexRow(isRtl)]}>
        <View style={pathStyles.lineCol}>
          <LinearGradient
            colors={[PATH_PINK, PATH_PURPLE, "transparent"]}
            style={StyleSheet.absoluteFill}
          />
        </View>

        <View style={pathStyles.nodesCol}>
          {/* ── Active level — the only fully named/selected one ── */}
          <View style={[pathStyles.nodeRow, flexRow(isRtl)]}>
            <View style={pathStyles.activeSlot}>
              <Animated.View
                style={[pathStyles.ghostCircle, { opacity: ghostOpacity, transform: [{ scale: ghostScale }] }]}
              >
                <Text style={pathStyles.ghostCircleTxt}>?</Text>
              </Animated.View>
              <Animated.View
                style={[pathStyles.activeBadge, { opacity: revealAnim, transform: [{ scale: revealScale }] }]}
              >
                <Text style={pathStyles.activeBadgeEmoji}>{LEVEL_EMOJI[activeIndex]}</Text>
              </Animated.View>
            </View>
            <Animated.View style={[pathStyles.activePill, flexRow(isRtl), { opacity: revealAnim }]}>
              <Text style={[pathStyles.activePillTxt, isRtl && styles.rtl]}>{levelName(activeIndex)}</Text>
              <Text style={pathStyles.activeCheck}>✓</Text>
            </Animated.View>
          </View>

          {/* ── Next level — visible but locked, the "coming soon" beat ── */}
          {hasNext && (
            <View style={[pathStyles.nodeRow, flexRow(isRtl)]}>
              <View style={pathStyles.nextCircle}>
                <Text style={pathStyles.nextCircleTxt}>?</Text>
              </View>
              <Text style={[pathStyles.nextLabel, isRtl && styles.rtl]}>{nextLevelHint}</Text>
            </View>
          )}

          {/* ── Everything beyond that — an unlabeled, fading trail ── */}
          {trailCount > 0 && (
            <View style={pathStyles.trailCol}>
              {Array.from({ length: trailCount }).map((_, i) => (
                <View key={i} style={[pathStyles.trailDot, { opacity: Math.max(0.06, 0.32 - i * 0.05) }]} />
              ))}
            </View>
          )}
        </View>
      </View>

      {caption ? <Text style={[pathStyles.caption, isRtl && styles.rtl]}>{caption}</Text> : null}
    </View>
  );
}

// Stable module-level refetch helpers — same idiom as party.tsx: read
// fresh state via getState() rather than closing over component state,
// since the realtime subscription is created once per room-join.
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
  } catch (err) {
    // Was silently swallowed — if this fails on the host's device,
    // participants.length never reaches 2 and the couple auto-start
    // effect below never fires, with nothing anywhere to explain why.
    console.error("[Couple] refetchParticipants failed:", err);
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

export default function CoupleScreen() {
  const insets = useSafeAreaInsets();
  const { prefillCode, coupleMode: coupleModeParamRaw, autoJoin } = useLocalSearchParams<{ prefillCode?: string; coupleMode?: string; autoJoin?: string }>();
  // Only "new"/"deep" are ever meaningful — anything else (missing param,
  // a stray value) falls back to undefined, which is the pre-existing
  // "all 8 sub-levels" behavior everywhere below.
  const coupleMode: CoupleMode | undefined =
    coupleModeParamRaw === "new" || coupleModeParamRaw === "deep" ? coupleModeParamRaw : undefined;
  const { lang, setLang } = useLangStore();
  const t = translations[lang];
  const currentUser = useAuthStore((s) => s.user);

  const { room, participants, isHost, setRoom, setIsHost, setChannel, leaveRoom } = useRoomStore();
  const { answers, setAnswers } = useGameStore();

  const [phase, setPhase] = useState<Phase>("entry");
  const [joinInput, setJoinInput] = useState("");
  const [guestName, setGuestName] = useState("");
  const [busy, setBusy] = useState(false);
  // Brief "Kopiert!" confirmation swapped in for the copy button's own
  // label — same idiom as party.tsx's handleCopyCode.
  const [codeCopied, setCodeCopied] = useState(false);
  const [input, setInput] = useState("");
  const [timeLeft, setTimeLeft] = useState(ANSWER_TIME);
  const [questionText, setQuestionText] = useState("");
  const [questionCredit, setQuestionCredit] = useState<{
    submittedByUserId: string; showAuthor: boolean; submitterUsername: string | null;
  } | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [myChoice, setMyChoice] = useState<"agree" | "disagree" | null>(null);
  const [partnerChoice, setPartnerChoice] = useState<"agree" | "disagree" | null>(null);
  const [levelUpIndex, setLevelUpIndex] = useState(0);
  const [compatScore, setCompatScore] = useState<{ agreedRounds: number; totalRounds: number } | null>(null);
  const [shareBusy, setShareBusy] = useState(false);

  const mySubmittedAnswerId = useRef<string | null>(null);
  const lastRoundNumberRef = useRef<number | null>(null);
  const lastLevelIndexRef = useRef<number | null>(null);
  // Guards awardCoupleAgreementBonus so it's only ever requested once per
  // round from this client — the RPC itself is also server-guarded
  // (bonus_awarded), this just avoids a redundant call/error on every
  // realtime re-delivery of the same "both agreed" state.
  const bonusRequestedRoundRef = useRef<number | null>(null);
  const shareCardRef = useRef<ViewShot>(null);
  // The room's round_number at the moment THIS client entered it (create or
  // join) — always the room's true first round (1, or 13 for "deep"), since
  // a couple room's phase stays 'lobby' (round_number untouched) until both
  // partners are present. Lets the round label and level path show numbers
  // relative to this sub-mode's own 4-level window (see roundLabel/
  // gameEndLevelIndex below) instead of leaking the absolute 1..24 space a
  // "new"/"deep" room is secretly carved out of.
  const gameStartRoundRef = useRef<number | null>(null);
  const autoStartedRef = useRef(false);
  const autoJoinDoneRef = useRef<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // The room THIS screen entered — every game-mode tab stays mounted and
  // shares useRoomStore.room (and isHost), so effects/actions here must
  // never act on a room another mode's screen put there — e.g. auto-start a
  // party lobby as "host" (lib/roomGuards.ts).
  const ownRoomIdRef = useRef<string | null>(null);
  const isOwn = () => isOwnRoom(useRoomStore.getState().room?.id, ownRoomIdRef.current);

  const fadeAnim = useRef(new Animated.Value(1)).current;
  const heartAnims = useRef(Array.from({ length: HEART_COUNT }, () => new Animated.Value(0))).current;
  const matchPulse = useRef(new Animated.Value(0)).current;
  const matchToastAnim = useRef(new Animated.Value(0)).current;

  const isRtl = lang === "AR";

  // Pre-fills the join field when arriving here via party.tsx's redirect
  // (a couple-room code typed into the Party tab's generic join field) —
  // see handleJoin there. A plain useEffect (not a lazy useState
  // initializer) so it still applies if this tab is already mounted from
  // an earlier visit and the param changes on a fresh push.
  useEffect(() => {
    if (typeof prefillCode === "string" && prefillCode) {
      setJoinInput(prefillCode.toUpperCase().slice(0, 6));
    }
  }, [prefillCode]);

  // Unmount only — leaveRoom() (the explicit "Leave" action) also clears
  // room/participants state, which we don't want here.
  useEffect(() => () => {
    stopTimer();
    // The shared store's channel may belong to another mode's room by now.
    if (isOwn()) useRoomStore.getState().channel?.unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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

  // ── Auto-start once both partners are in the lobby — a couple room
  // never needs a manual "Start" tap since capacity is always exactly 2.
  // Logs its four gate values on every run — the previous version gave no
  // visibility into which one was false, or whether startGame itself was
  // failing (401/403/409/429 rate limit/network — all silently swallowed
  // before). Also retries a transient startGame failure a few times: once
  // both partners have settled into the lobby, nothing about isHost/
  // room?.phase/room?.id/participants.length changes again on its own, so
  // just resetting autoStartedRef on failure (the old behavior) could
  // never actually trigger a retry — it would wedge the room forever with
  // no error visible anywhere.
  useEffect(() => {
    console.log("[Couple] auto-start check", {
      isHost,
      roomPhase: room?.phase,
      roomId: room?.id,
      participantCount: participants.length,
      autoStarted: autoStartedRef.current,
    });
    if (!isHost || room?.phase !== "lobby" || participants.length < 2 || autoStartedRef.current) return;
    // isHost is shared across modes — only ever auto-start this screen's room.
    if (!isOwnRoom(room.id, ownRoomIdRef.current)) return;
    autoStartedRef.current = true;

    const roomId = room.id;
    const attemptStart = (attempt: number) => {
      roomsApi.startGame(roomId).catch((err) => {
        console.error(`[Couple] startGame failed (attempt ${attempt}):`, err);
        if (attempt < 3) {
          setTimeout(() => attemptStart(attempt + 1), 2000);
        } else {
          // Give up for now — resetting the ref lets a later change to
          // isHost/room?.phase/room?.id/participants.length (e.g. a
          // realtime reconnect re-delivering the join) try again.
          autoStartedRef.current = false;
        }
      });
    };
    attemptStart(1);
  }, [isHost, room?.phase, room?.id, participants.length]);

  // ── Lobby -> playing: first entry into round 1, no level-up screen ──
  useEffect(() => {
    if (room && shouldEnterFirstRound(room.phase, phase, isOwnRoom(room.id, ownRoomIdRef.current))) {
      lastRoundNumberRef.current = room.round_number;
      lastLevelIndexRef.current = coupleLevelIndexForRound(room.round_number);
      beginAnswering();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room?.phase, phase]);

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
    notePartyRoomPhase("couple", statsRoomId, statsRoomPhase);
  }, [statsRoomPhase, statsRoomId]);

  // ── Round advanced (either partner tapped "Weiter") or game ended ──
  useEffect(() => {
    if (!room || phase === "entry" || phase === "lobby") return;
    if (!isOwnRoom(room.id, ownRoomIdRef.current)) return;
    if (room.phase === "ended" && phase !== "ended") {
      stopTimer();
      setPhase("ended");
      return;
    }
    if (lastRoundNumberRef.current === null) {
      lastRoundNumberRef.current = room.round_number;
      return;
    }
    if (room.round_number !== lastRoundNumberRef.current) {
      lastRoundNumberRef.current = room.round_number;
      const newLevelIndex = coupleLevelIndexForRound(room.round_number);
      const crossedLevel = lastLevelIndexRef.current !== null && newLevelIndex > lastLevelIndexRef.current;
      lastLevelIndexRef.current = newLevelIndex;
      if (crossedLevel) {
        setLevelUpIndex(newLevelIndex);
        setPhase("levelup");
        const timeout = setTimeout(beginAnswering, 3000);
        return () => clearTimeout(timeout);
      }
      beginAnswering();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room?.round_number, room?.phase]);

  // ── Both answers in AND I've submitted mine -> reveal. Gated on
  // `submitted` (not just answers.length) so a partner's answer that
  // arrives first is never shown before this client has answered too.
  useEffect(() => {
    if (!isOwn()) return;
    if (phase === "answering" && submitted && answers.length >= 2) {
      stopTimer();
      setPhase("revealing");
      refetchAgreementState();
      startHeartLoop();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, submitted, answers.length]);

  // ── Game over — compute the end-of-game compatibility score once ──
  useEffect(() => {
    if (phase === "ended") fetchCompatibilityScore();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  // ── Both partners have tapped agree/disagree for this round — show the
  // result. Only the both-agreed case gets the celebration animation
  // (reusing the pulse/toast originally built for the old mutual-love
  // match) and the XP bonus; a disagreed/mixed result is deliberately
  // neutral — no animation, no bonus, just the plain result shown in JSX.
  useEffect(() => {
    if (myChoice === null || partnerChoice === null) return;
    const bothAgreed = myChoice === "agree" && partnerChoice === "agree";
    if (!bothAgreed) return;

    matchToastAnim.setValue(0);
    matchPulse.setValue(0);
    Animated.sequence([
      Animated.timing(matchToastAnim, { toValue: 1, duration: 250, useNativeDriver: true }),
      Animated.delay(2200),
      Animated.timing(matchToastAnim, { toValue: 0, duration: 400, useNativeDriver: true }),
    ]).start();
    Animated.spring(matchPulse, { toValue: 1, useNativeDriver: true, speed: 10, bounciness: 12 }).start();
    safeNotification(Haptics.NotificationFeedbackType.Success);
    playSound("win");

    // Ref-guarded so a realtime re-delivery of the same state (e.g. a
    // reconnect) doesn't re-request the bonus — the RPC itself is also
    // server-guarded (bonus_awarded), this just avoids a redundant call.
    const currentRoom = useRoomStore.getState().room;
    if (currentRoom && isOwn() && bonusRequestedRoundRef.current !== currentRoom.round_number) {
      bonusRequestedRoundRef.current = currentRoom.round_number;
      roomsApi.awardCoupleAgreementBonus(currentRoom.id, currentRoom.round_number).catch(() => {
        // Each partner's own client calls this for their own account (the
        // RPC only ever credits auth.uid()) — a failure here just means
        // this client already requested it for this round (bonus_awarded
        // guard on the server), not a race with the partner's client.
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myChoice, partnerChoice]);

  const startTimer = () => {
    stopTimer();
    timerRef.current = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          stopTimer();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  };
  const stopTimer = () => {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
  };

  const startHeartLoop = () => {
    heartAnims.forEach((anim, i) => {
      anim.setValue(0);
      Animated.loop(
        Animated.sequence([
          Animated.delay(i * 420),
          Animated.timing(anim, { toValue: 1, duration: 3400 + i * 220, easing: Easing.linear, useNativeDriver: true }),
        ])
      ).start();
    });
  };

  const beginAnswering = () => {
    setInput("");
    setTimeLeft(ANSWER_TIME);
    mySubmittedAnswerId.current = null;
    setSubmitted(false);
    setMyChoice(null);
    setPartnerChoice(null);
    setAnswers([]);
    setPhase("answering");
    const seconds = roomTimerSeconds(useRoomStore.getState().room);
    if (seconds) {
      setTimeLeft(seconds);
      startTimer();
    } else {
      stopTimer();
    }
  };

  // Reads both partners' agree/disagree choices for the CURRENT round from
  // couple_agreements. Called on entering `revealing` and as the realtime
  // callback for INSERTs on that table (see subscribeToRoom below) — a
  // plain re-fetch rather than deriving from the payload, since a payload
  // only ever carries one row and this needs both.
  const refetchAgreementState = async () => {
    const currentRoom = useRoomStore.getState().room;
    if (!currentRoom || !currentUser) return;
    try {
      const rows = await roomsApi.getCoupleAgreements(currentRoom.id);
      const roundRows = rows.filter((r) => r.round_number === currentRoom.round_number);
      const mine = roundRows.find((r) => r.user_id === currentUser.id);
      const partner = roundRows.find((r) => r.user_id !== currentUser.id);
      setMyChoice(mine ? (mine.agreed ? "agree" : "disagree") : null);
      setPartnerChoice(partner ? (partner.agreed ? "agree" : "disagree") : null);
    } catch {
      // Best-effort — the tap button's own response is still authoritative
      // for this client's own choice.
    }
  };

  // ── Room actions ─────────────────────────────────────────────
  const enterRoom = (roomRow: Room, host: boolean) => {
    // Bug #8 fix: this ref otherwise survives from whichever room this
    // screen instance last auto-started — without resetting it here, a
    // second room (e.g. a plain "Zu zweit" room followed by an "Erstes
    // Kapitel"/"Tiefe Verbindung" one, without this component unmounting
    // in between) finds the gate already "used" and never calls
    // startGame at all, silently, forever.
    autoStartedRef.current = false;
    ownRoomIdRef.current = roomRow.id;
    setRoom(roomRow);
    setIsHost(host);
    lastRoundNumberRef.current = roomRow.round_number;
    lastLevelIndexRef.current = coupleLevelIndexForRound(roomRow.round_number);
    gameStartRoundRef.current = roomRow.round_number;
    refetchParticipants();

    const channel = roomsApi.subscribeToRoom(roomRow.id, {
      onParticipantJoin: refetchParticipants,
      onParticipantUpdate: refetchParticipants,
      onAnswerNew: refetchAnswers,
      onRoomUpdate: (payload: any) => useRoomStore.getState().setRoom(payload.new as Room),
      onCoupleAgreementUpdate: refetchAgreementState,
    });
    setChannel(channel);

    if (roomRow.phase === "playing") {
      beginAnswering();
      // Back in a running round ("Zurück ins Spiel"): an answer already
      // sent counts — the reveal opens as soon as the partner's is in.
      void restoreOwnAnswer();
    } else if (roomRow.phase === "ended") {
      setPhase("ended");
    } else {
      setPhase("lobby");
    }
  };

  const restoreOwnAnswer = async () => {
    const me = currentUser?.id;
    if (!me) return;
    await refetchAnswers();
    const mine = useGameStore.getState().answers.find((a) => a.user_id === me);
    if (!mine || !isOwn()) return;
    mySubmittedAnswerId.current = mine.id;
    setSubmitted(true);
  };

  // Plain-words create/join errors (lib/roomErrors.ts).
  const explainRoomError = (err: unknown, fallbackTitle: string, fallbackMsg: string) => {
    const text = roomErrorText(roomErrorKind(err), t.partyFlow.errors, err);
    showAlert(text ? "" : fallbackTitle, text ?? fallbackMsg);
  };

  const handleCreate = async () => {
    // Bug #8 fix — see enterRoom's comment; reset here too so a stale
    // `true` from a previous room can't block this attempt even before
    // enterRoom runs.
    autoStartedRef.current = false;
    if (!currentUser) {
      showAlert(t.couple.notLoggedInTitle, t.couple.notLoggedInMsg);
      return;
    }
    if (busy) return;
    setBusy(true);
    try {
      // No start_round/total_rounds override for a plain "Zu zweit" room
      // (coupleMode undefined) — couples begin at level 1 and play all 8,
      // same as always. "Erstes Kapitel"/"Tiefe Verbindung" (see
      // party.tsx's coupleModeCards) send exactly one override each via
      // coupleModeCreatePayload — letting a host jump to an arbitrary
      // later level would defeat the point of hiding future levels for
      // suspense (see CoupleLevelPath above), but jumping to a sub-mode's
      // own fixed starting level is the whole point of picking it.
      const roomRow = await roomsApi.create({
        tier: "standard",
        mode: "couple",
        max_players: 2,
        ...coupleModeCreatePayload(coupleMode),
      });
      enterRoom(roomRow as Room, true);
    } catch (err) {
      if (alertIfUgcError(err, t)) return;
      explainRoomError(err, t.couple.createFailedTitle, t.couple.createFailedMsg);
    } finally {
      setBusy(false);
    }
  };

  const handleJoin = async (codeOverride?: string) => {
    // Bug #8 fix — see enterRoom's comment.
    autoStartedRef.current = false;
    const code = (codeOverride ?? joinInput).trim().toUpperCase();
    const trimmedGuestName = guestName.trim();
    if (code.length < 6) {
      showAlert(t.couple.invalidCodeTitle, t.couple.invalidCodeMsg);
      return;
    }
    if (!currentUser && !trimmedGuestName) return;
    if (busy) return;
    setBusy(true);
    try {
      const roomRow = await roomsApi.join(code, currentUser ? undefined : trimmedGuestName, "couple");
      // Still checked even though expected_mode:"couple" above now makes
      // join_room reject a party room server-side before ever inserting a
      // room_participants row — this covers the window where an
      // already-deployed (not yet redeployed) function still ignores
      // expected_mode entirely and returns the room as before.
      if (roomRow.mode !== "couple") {
        showAlert("", t.couple.wrongModeNotCoupleMsg);
        return;
      }
      enterRoom(roomRow as Room, roomRow.host_id === currentUser?.id);
    } catch (err) {
      if (alertIfUgcError(err, t)) return;
      // "Room mode mismatch" (see join_room's expected_mode check) means a
      // party-room code was typed into this field — same message as the
      // roomRow.mode branch above, just reached via the rejection path.
      if (err instanceof Error && err.message.includes("Room mode mismatch")) {
        showAlert("", t.couple.wrongModeNotCoupleMsg);
        return;
      }
      // join_room now rejects a guest joining Couple — see
      // supabase/functions/room-actions/index.ts's join_room and
      // supabase/sql/rls_answer_visibility.sql for why (RLS now scopes
      // Couple's rooms/participants/answers to real participants only, so
      // admitting a guest here would have left them looking at a
      // permanently empty room instead of a clear rejection). Same string
      // pair handleCreate above already uses for the create-without-an-
      // account case — one message covers both now that its wording isn't
      // create-specific.
      if (err instanceof Error && err.message.includes("requires an account")) {
        showAlert(t.couple.notLoggedInTitle, t.couple.notLoggedInMsg);
        return;
      }
      explainRoomError(err, t.couple.invalidCodeTitle, t.couple.invalidCodeMsg);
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

  // react-native's core Share module, not expo-sharing (expo-sharing's
  // shareAsync only accepts a local file URI — there's no way to hand it a
  // plain text message, which is all an invite like this needs).
  const handleShareInvite = async () => {
    if (!room) return;
    try {
      await shareRoomInvite(t.couple.shareMessage(room.code), "couple", room.id);
    } catch {
      // Best-effort — the user may have dismissed the share sheet.
    }
  };

  const handleLeave = () => {
    // Bug #8 fix — see enterRoom's comment.
    autoStartedRef.current = false;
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
  // Daily CTA must never close the room for the partner). See party.tsx.
  const leaveRoomLocally = () => {
    autoStartedRef.current = false;
    stopTimer();
    if (isOwn()) leaveRoom();
    resetLocalRoomState();
  };

  // This screen's own, local-only state back to the entry screen — never
  // touches the shared room/game stores. Used by handleLeave, and on its
  // own when another mode's screen has taken over the shared room store
  // (effect above): this game is over here, the other one keeps running.
  const resetLocalRoomState = () => {
    stopTimer();
    autoStartedRef.current = false;
    ownRoomIdRef.current = null;
    setPhase("entry");
    setJoinInput("");
    setGuestName("");
    setInput("");
  };

  // P1.10 — see party.tsx's identical handleExitPress comment: GameHUD's
  // exit "✕" had no confirmation, and for the host that instantly ends the
  // room for the other partner with no undo.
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

  const submitAnswer = async () => {
    if (!isOwn()) return;
    const currentRoom = useRoomStore.getState().room;
    if (!input.trim() || busy || !currentRoom?.question_id) return;
    safeImpact(Haptics.ImpactFeedbackStyle.Medium);
    playSound("submit");
    setBusy(true);
    try {
      // Couple mode has no funny/honest/brave/empathy concept — "honest" is
      // a neutral filler for the (required) style column, never surfaced.
      const real = await answersApi.submit({
        question_id: currentRoom.question_id,
        text: input.trim(),
        style: "honest",
        language: lang.toLowerCase() as Enums<"language_code">,
        room_id: currentRoom.id,
        guest_name: currentUser ? undefined : guestName.trim() || undefined,
      });
      mySubmittedAnswerId.current = real.id;
      setSubmitted(true);
      await refetchAnswers();
    } catch (err) {
      // Content filter / suspension (lib/ugcErrors.ts): say why.
      const safetyMsg = ugcErrorMessage(err, t.safety);
      showAlert(safetyMsg ? "" : t.couple.createFailedTitle, safetyMsg ?? t.couple.createFailedMsg);
    } finally {
      setBusy(false);
    }
  };

  // Each partner votes independently on whether the two answers just
  // revealed feel aligned — not "tap the other person's answer" like the
  // old love-tap, but a single choice about the pair as a whole. Optimistic
  // local set; refetchAgreementState (fired by the realtime INSERT this
  // causes) is what confirms it and picks up the partner's row.
  const handleAgreementTap = async (choice: "agree" | "disagree") => {
    if (!currentUser || !room || myChoice !== null || busy) return;
    safeImpact(Haptics.ImpactFeedbackStyle.Light);
    setMyChoice(choice);
    try {
      await roomsApi.submitCoupleAgreement(room.id, room.round_number, choice === "agree");
    } catch (err) {
      // undo the optimistic choice first, then say why (suspended/blocked)
      setMyChoice(null);
      alertIfUgcError(err, t);
    }
  };

  const handleAdvanceRound = async () => {
    if (!room || busy || !currentUser) return;
    setBusy(true);
    try {
      const result = await roomsApi.closeRound(room.id);
      if (result?.room) useRoomStore.getState().setRoom(result.room as Room);
    } catch {
      // Best-effort — either partner can just tap again.
    } finally {
      setBusy(false);
    }
  };

  // Fired once on entering the "ended" phase (see the phase effect above)
  // — aggregates every round's couple_agreements rows into the
  // end-of-game percentage. A plain client-side reduce rather than a new
  // RPC/view: at most 24 rows for the longest room, and RLS already
  // permits reading every row for the caller's own room.
  const fetchCompatibilityScore = async () => {
    const currentRoom = useRoomStore.getState().room;
    if (!currentRoom) return;
    try {
      const rows = await roomsApi.getCoupleAgreements(currentRoom.id);
      const byRound = new Map<number, boolean[]>();
      for (const r of rows) {
        const list = byRound.get(r.round_number) ?? [];
        list.push(r.agreed);
        byRound.set(r.round_number, list);
      }
      let agreedRounds = 0;
      for (const list of byRound.values()) {
        if (list.length >= 2 && list.every(Boolean)) agreedRounds++;
      }
      setCompatScore({ agreedRounds, totalRounds: currentRoom.total_rounds ?? COUPLE_TOTAL_ROUNDS });
    } catch {
      setCompatScore({ agreedRounds: 0, totalRounds: currentRoom.total_rounds ?? COUPLE_TOTAL_ROUNDS });
    }
  };

  // Captures the off-screen CoupleCompatibilityShareCard (rendered further
  // below, mounted only while phase==='ended') — same captureAndShare
  // helper Home/Party's own "Teilen" buttons use (see lib/share.ts).
  const handleShareCompat = async () => {
    setShareBusy(true);
    try {
      await captureAndShare(shareCardRef, t.share.dialogTitle, undefined, { source: "couple_compatibility" });
    } catch (err) {
      console.error("[Couple] compatibility share failed:", err);
      showAlert("", t.share.shareFailed);
    } finally {
      setShareBusy(false);
    }
  };

  const switchLang = (l: Lang) => {
    if (l === lang) return;
    Animated.sequence([
      Animated.timing(fadeAnim, { toValue: 0, duration: 100, useNativeDriver: true }),
      Animated.timing(fadeAnim, { toValue: 1, duration: 200, useNativeDriver: true }),
    ]).start();
    setLang(l);
  };

  const levelIndex = room ? coupleLevelIndexForRound(room.round_number) : 0;
  // The last level index THIS room's path will ever reach — see
  // CoupleLevelPath's endIndex doc above. Derived from room.total_rounds
  // (24 by default, 12 for "new", 24 again for "deep" — see
  // coupleModeCreatePayload) so both partners, host or joiner alike, agree
  // on it without needing coupleMode itself to have made it into the URL
  // they each opened couple.tsx from.
  const gameEndLevelIndex = room
    ? coupleLevelIndexForRound(room.total_rounds ?? COUPLE_TOTAL_ROUNDS)
    : COUPLE_LEVELS.length - 1;
  // Round label numbers relative to THIS room's own start (see
  // gameStartRoundRef) — "Frage 1 von 12" for a fresh "Erstes Kapitel"
  // room that actually starts at the absolute round 1, and just as much
  // "Frage 1 von 12" (not "Frage 13 von 24") for a fresh "Tiefe
  // Verbindung" room that actually starts at absolute round 13. A
  // no-coupleMode room's start is always absolute round 1, so this is
  // identical to the plain round_number/total_rounds shown before.
  const roundOffset = (gameStartRoundRef.current ?? 1) - 1;
  const relativeRoundNumber = room ? room.round_number - roundOffset : 1;
  const relativeTotalRounds = (room?.total_rounds ?? COUPLE_TOTAL_ROUNDS) - roundOffset;
  // Entry-screen preview range — before any room exists, the only signal
  // for "which 4 (or 8) levels will this room play" is the coupleMode URL
  // param itself (see handleCreate/coupleModeCreatePayload).
  const entryPreviewRange = coupleMode ? COUPLE_MODE_LEVEL_INDEX[coupleMode] : { start: 0, end: COUPLE_LEVELS.length - 1 };
  const myAnswer = answers.find((a) => a.id === mySubmittedAnswerId.current);
  const partnerAnswer = answers.find((a) => a.id !== mySubmittedAnswerId.current);

  // Which end-of-game copy set to use — derived from room.total_rounds,
  // same reasoning as gameEndLevelIndex above: a joining partner never has
  // the coupleMode URL param, only the host does, so this can't read from
  // `coupleMode`. total_rounds:12 only ever happens for "Erstes Kapitel"
  // (see coupleModeCreatePayload); every other room (plain "Zu zweit" or
  // "Tiefe Verbindung") is 24 and shares "Tiefe Verbindung"'s copy.
  const coupleModeForEnd: "new" | "deep" = room?.total_rounds === 12 ? "new" : "deep";
  const compatPercentage = compatScore
    ? Math.round((compatScore.agreedRounds / Math.max(1, compatScore.totalRounds)) * 100)
    : 0;
  const partnerHasAnswered = !myAnswer && answers.length >= 1;

  // ── GameHUD props — pure display mapping over already-existing state.
  // See components/GameHUD.tsx: never feed it anything this viewer isn't
  // already safe to see. Couple has no host-gated UI anywhere (unlike the
  // other four modes) — onExit/roomCode/timer are the only overlap.
  const hudRoundLabel = phase === "answering" ? t.couple.roundLabel(relativeRoundNumber, relativeTotalRounds) : undefined;
  const hudRoundCompact = phase === "answering" ? `${relativeRoundNumber}/${relativeTotalRounds}` : undefined;
  const hudTimerSeconds = phase === "answering" && !submitted && roomTimerSeconds(room) ? timeLeft : undefined;

  // "Zurück ins Spiel" from the Party tab lands here with ?autoJoin=CODE.
  useEffect(() => {
    if (typeof autoJoin !== "string" || !autoJoin || autoJoinDoneRef.current === autoJoin) return;
    if (phase !== "entry" || busy || !currentUser) return;
    autoJoinDoneRef.current = autoJoin;
    void handleJoin(autoJoin);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoJoin, phase, busy, currentUser?.id]);
  const hudPlayersLabel = phase === "lobby" ? `${participants.length}/2` : undefined;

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
          modeTitle={t.couple.entryTitle}
          roomCode={phase !== "entry" && room ? room.code : undefined}
          roundLabel={hudRoundLabel}
          roundCompact={hudRoundCompact}
          timerSeconds={hudTimerSeconds}
          playersLabel={hudPlayersLabel}
          onExit={phase !== "entry" ? handleExitPress : undefined}
          accentColor={PartyGameTheme.accent}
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

        {/* Level path — visible for the whole game once past the lobby */}
        {phase !== "entry" && phase !== "lobby" && (
          <CoupleLevelPath
            activeIndex={levelIndex}
            isRtl={isRtl}
            nextLevelHint={t.couple.nextLevelHint}
            levelName={(i) => t.couple.levelNames[i]}
            endIndex={gameEndLevelIndex}
          />
        )}

        <Animated.View style={{ opacity: fadeAnim }}>

          {/* ══════════════ ENTRY ══════════════ */}
          {phase === "entry" && (
            <View style={styles.entryWrap}>
              <Text style={styles.entryEmoji}>💜</Text>
              <Text style={[styles.entryTitle, isRtl && styles.rtl]}>{t.couple.cardTitle}</Text>
              <Text style={[styles.entrySub, isRtl && styles.rtl]}>{t.couple.entrySub}</Text>

              {/* A preview of the path ahead — level 1 for a plain "Zu
                  zweit" room, or the sub-mode's own fixed starting level
                  for "Erstes Kapitel"/"Tiefe Verbindung" (see
                  COUPLE_MODE_LEVEL_INDEX) — never a free pick, since
                  letting a host jump to an arbitrary later level would
                  defeat the point of hiding future levels for suspense. */}
              <CoupleLevelPath
                activeIndex={entryPreviewRange.start}
                isRtl={isRtl}
                nextLevelHint={t.couple.nextLevelHint}
                levelName={(i) => t.couple.levelNames[i]}
                caption={t.couple.levelPathCaption(entryPreviewRange.end - entryPreviewRange.start + 1)}
                endIndex={entryPreviewRange.end}
              />

              <TouchableOpacity onPress={handleCreate} activeOpacity={0.85} disabled={busy}>
                <LinearGradient
                  colors={[PartyGameTheme.accent, PartyGameTheme.accentDark]}
                  start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
                  style={styles.createBtn}
                >
                  {busy ? <ActivityIndicator color="#fff" /> : (
                    <>
                      <Text style={styles.createBtnEmoji}>🚪</Text>
                      <View>
                        <Text style={styles.createBtnTitle}>{t.couple.createRoom}</Text>
                        <Text style={styles.createBtnSub}>{t.couple.youBecomeHost}</Text>
                      </View>
                    </>
                  )}
                </LinearGradient>
              </TouchableOpacity>

              <View style={[styles.dividerRow, flexRow(isRtl)]}>
                <View style={styles.dividerLine} />
                <Text style={styles.dividerTxt}>{t.couple.orJoin}</Text>
                <View style={styles.dividerLine} />
              </View>

              {!currentUser && (
                <TextInput
                  style={[styles.guestNameInput, isRtl && styles.rtl]}
                  placeholder={t.couple.guestNamePlaceholder}
                  placeholderTextColor={Colors.muted}
                  value={guestName}
                  onChangeText={(text) => setGuestName(text.slice(0, 20))}
                  maxLength={20}
                />
              )}

              <View style={[styles.joinRow, flexRow(isRtl)]}>
                <TextInput
                  // P1.10 — join code stays LTR regardless of app language.
                  style={styles.codeInput}
                  placeholder={t.couple.codePlaceholder}
                  placeholderTextColor={Colors.muted}
                  value={joinInput}
                  onChangeText={(text) => setJoinInput(text.toUpperCase().slice(0, 6))}
                  autoCapitalize="characters"
                  maxLength={6}
                />
                <TouchableOpacity
                  style={[
                    styles.joinBtn,
                    (joinInput.trim().length < 6 || busy || (!currentUser && !guestName.trim())) && styles.joinBtnOff,
                  ]}
                  onPress={() => handleJoin()}
                  disabled={joinInput.trim().length < 6 || busy || (!currentUser && !guestName.trim())}
                  activeOpacity={0.85}
                >
                  <Text style={styles.joinBtnTxt}>{t.couple.join}</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {/* ══════════════ LOBBY ══════════════ */}
          {phase === "lobby" && room && (
            <View>
              <LinearGradient
                colors={[PartyGameTheme.accent, PartyGameTheme.accentDark]}
                start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
                style={styles.codeCard}
              >
                <Text style={styles.codeCardLabel}>{t.couple.roomCodeLabel}</Text>
                <Text style={styles.codeCardCode}>{room.code}</Text>
                <Text style={styles.codeCardHint}>{t.couple.shareCode}</Text>
                <View style={[styles.codeActionsRow, flexRow(isRtl)]}>
                  <TouchableOpacity onPress={handleCopyCode} style={styles.codeActionBtn} activeOpacity={0.8}>
                    <Text style={styles.codeActionBtnTxt}>{codeCopied ? t.couple.copiedConfirm : t.couple.copyCode}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={handleShareInvite} style={styles.codeActionBtn} activeOpacity={0.8}>
                    <Text style={styles.codeActionBtnTxt}>{t.couple.shareInvite}</Text>
                  </TouchableOpacity>
                </View>
              </LinearGradient>

              <View style={styles.playersGrid}>
                {participants.map((p) => (
                  <View key={p.id} style={[styles.playerChip, flexRow(isRtl), p.user_id === currentUser?.id && styles.playerChipYou]}>
                    <Avatar uri={p.avatar_url} label={p.username ?? p.guest_name ?? (p.user_id === null ? t.party.deletedUserLabel : "?")} size={26} />
                    <Text style={styles.playerName}>{p.username ?? p.guest_name ?? (p.user_id === null ? t.party.deletedUserLabel : "?")}</Text>
                  </View>
                ))}
              </View>

              {participants.length < 2 && (
                <View style={styles.waitingCard}>
                  <ActivityIndicator color={PartyGameTheme.accent} />
                  <Text style={[styles.waitingTxt, isRtl && styles.rtl]}>{t.couple.waitingForPartner}</Text>
                </View>
              )}
            </View>
          )}

          {/* ══════════════ LEVEL UP ══════════════ */}
          {phase === "levelup" && (
            <View style={styles.levelUpWrap}>
              <Text style={styles.levelUpEmoji}>{LEVEL_EMOJI[levelUpIndex]}</Text>
              <Text style={[styles.levelUpTitle, isRtl && styles.rtl]}>{t.couple.levelUpTitle(levelUpIndex)}</Text>
              <Text style={[styles.levelUpSub, isRtl && styles.rtl]}>{t.couple.levelUpSubtitle(levelUpIndex)}</Text>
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
                  {partnerHasAnswered && (
                    <Text style={[styles.nudgeTxt, isRtl && styles.rtl]}>{t.couple.waitingForYou}</Text>
                  )}
                  <TextInput
                    style={[styles.answerInput, isRtl && styles.rtl]}
                    placeholder={t.couple.placeholder}
                    placeholderTextColor={Colors.muted}
                    value={input}
                    onChangeText={setInput}
                    multiline
                    maxLength={280}
                  />
                  <TouchableOpacity onPress={submitAnswer} disabled={!input.trim() || busy} activeOpacity={0.85}>
                    <LinearGradient
                      colors={[PartyGameTheme.accent, PartyGameTheme.accentDark]}
                      start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
                      style={[styles.submitBtn, (!input.trim() || busy) && styles.submitBtnOff]}
                    >
                      {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.submitBtnTxt}>{t.couple.submit}</Text>}
                    </LinearGradient>
                  </TouchableOpacity>
                </>
              ) : (
                <View style={styles.waitingCard}>
                  <ActivityIndicator color={PartyGameTheme.accent} />
                  <Text style={[styles.waitingTxt, isRtl && styles.rtl]}>{t.couple.waitingForPartner}</Text>
                </View>
              )}
            </View>
          )}

          {/* ══════════════ REVEALING ══════════════ */}
          {phase === "revealing" && room && (
            <View style={styles.revealWrap}>
              {/* Floating heart particles */}
              {heartAnims.map((anim, i) => {
                const translateY = anim.interpolate({ inputRange: [0, 1], outputRange: [0, -260] });
                const opacity = anim.interpolate({ inputRange: [0, 0.15, 0.85, 1], outputRange: [0, 0.85, 0.4, 0] });
                const left = 12 + ((i * 71) % 300);
                return (
                  <Animated.View
                    key={i}
                    pointerEvents="none"
                    style={[styles.floatingHeart, { left, opacity, transform: [{ translateY }] }]}
                  >
                    <Text style={styles.floatingHeartTxt}>💜</Text>
                  </Animated.View>
                );
              })}

              <Text style={[styles.bothAnsweredTxt, isRtl && styles.rtl]}>{t.couple.bothAnswered}</Text>
              <Text style={[styles.questionTxtSmall, isRtl && styles.rtl]}>{questionText}</Text>

              <View style={styles.revealCardsRow}>
                <View style={styles.revealCard}>
                  <Text style={styles.revealCardLabel}>{t.couple.yourAnswer}</Text>
                  <Text style={[styles.revealCardTxt, isRtl && styles.rtl]}>{myAnswer?.text ?? ""}</Text>
                </View>

                <Animated.Text style={[styles.heartBetween, { transform: [{ scale: matchPulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.6] }) }] }]}>
                  {myChoice !== null && partnerChoice !== null
                    ? (myChoice === "agree" && partnerChoice === "agree" ? "💞" : "💔")
                    : "🤍"}
                </Animated.Text>

                <View style={styles.revealCard}>
                  <Text style={styles.revealCardLabel}>{t.couple.partnerAnswer}</Text>
                  <Text style={[styles.revealCardTxt, isRtl && styles.rtl]}>{partnerAnswer?.text ?? ""}</Text>
                </View>
              </View>

              {/* Each partner votes independently on whether the two
                  answers above feel aligned — not tied to either card. */}
              <View style={[styles.agreeRow, flexRow(isRtl)]}>
                <TouchableOpacity
                  onPress={() => handleAgreementTap("agree")}
                  disabled={myChoice !== null}
                  style={[styles.agreeBtn, myChoice === "agree" && styles.agreeBtnPicked, myChoice === "disagree" && styles.agreeBtnDimmed]}
                  activeOpacity={0.8}
                >
                  <Text style={styles.agreeBtnEmoji}>❤️</Text>
                  <Text style={[styles.agreeBtnTxt, isRtl && styles.rtl]}>{t.couple.agreeButton}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => handleAgreementTap("disagree")}
                  disabled={myChoice !== null}
                  style={[styles.agreeBtn, myChoice === "disagree" && styles.agreeBtnPicked, myChoice === "agree" && styles.agreeBtnDimmed]}
                  activeOpacity={0.8}
                >
                  <Text style={styles.agreeBtnEmoji}>💔</Text>
                  <Text style={[styles.agreeBtnTxt, isRtl && styles.rtl]}>{t.couple.disagreeButton}</Text>
                </TouchableOpacity>
              </View>
              {myChoice !== null && partnerChoice === null && (
                <Text style={[styles.waitingTxt, isRtl && styles.rtl]}>{t.couple.waitingForPartnerChoice}</Text>
              )}

              <Animated.View
                pointerEvents="none"
                style={[styles.matchToast, { opacity: matchToastAnim, transform: [{ translateY: matchToastAnim.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }] }]}
              >
                <Text style={styles.matchToastTxt}>{t.couple.matchedToast}</Text>
              </Animated.View>

              {myChoice !== null && partnerChoice !== null ? (
                currentUser ? (
                  <TouchableOpacity onPress={handleAdvanceRound} disabled={busy} activeOpacity={0.85}>
                    <LinearGradient
                      colors={[PartyGameTheme.accent, PartyGameTheme.accentDark]}
                      start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
                      style={styles.nextBtn}
                    >
                      {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.nextBtnTxt}>{t.couple.nextQuestion}</Text>}
                    </LinearGradient>
                  </TouchableOpacity>
                ) : (
                  <Text style={[styles.waitingTxt, isRtl && styles.rtl]}>{t.couple.waitingForPartner}</Text>
                )
              ) : null}
            </View>
          )}

          {/* ══════════════ ENDED (compatibility score) ══════════════ */}
          {phase === "ended" && (
            <View style={styles.entryWrap}>
              <Text style={styles.entryEmoji}>💜</Text>
              <Text style={[styles.entryTitle, isRtl && styles.rtl]}>
                {coupleModeForEnd === "new" ? t.couple.compatTitleNew : t.couple.compatTitleDeep}
              </Text>

              <Text style={styles.compatPercentage}>{compatPercentage}%</Text>
              <View style={styles.compatMeterTrack}>
                <View style={[styles.compatMeterFill, { width: `${compatPercentage}%` }]} />
              </View>
              <Text style={[styles.entrySub, isRtl && styles.rtl]}>
                {coupleModeForEnd === "new" ? t.couple.compatLabelNew(compatPercentage) : t.couple.compatLabelDeep(compatPercentage)}
              </Text>
              {compatScore && (
                <Text style={[styles.compatCountTxt, isRtl && styles.rtl]}>
                  {t.couple.questionsAgreedLabel(compatScore.agreedRounds, compatScore.totalRounds)}
                </Text>
              )}

              <TouchableOpacity onPress={handleShareCompat} disabled={shareBusy} activeOpacity={0.85} style={styles.shareCompatBtn}>
                {shareBusy
                  ? <ActivityIndicator color={PartyGameTheme.accent} />
                  : <Text style={styles.shareCompatBtnTxt}>{t.couple.shareCompatButton}</Text>}
              </TouchableOpacity>

              {/* Strategic realignment Block 1 — Party → Daily handoff
                  (follow the players you just played with, then today's
                  question). Game over only. */}
              <PartyDailyHandoff
                lang={lang}
                mode="couple"
                roomId={room?.id ?? null}
                players={participants.map((p) => ({ userId: p.user_id, name: p.username ?? "?", avatarUrl: p.avatar_url }))}
                showFollow
                onLeaveRoom={leaveRoomLocally}
              />

              <TouchableOpacity onPress={handleLeave} activeOpacity={0.85}>
                <LinearGradient
                  colors={[PartyGameTheme.accent, PartyGameTheme.accentDark]}
                  start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
                  style={styles.submitBtn}
                >
                  <Text style={styles.submitBtnTxt}>{t.couple.leaveLobby}</Text>
                </LinearGradient>
              </TouchableOpacity>
            </View>
          )}
        </Animated.View>
      </ScrollView>

      {/* Off-screen compatibility ShareCard — mounted only while phase is
          'ended' so the "Teilen" button can be tapped. Same far-outside-
          viewport pattern party.tsx uses for its own off-screen ShareCard. */}
      {phase === "ended" && compatScore && (
        <View style={styles.shareCardOffscreen} pointerEvents="none">
          <ViewShot ref={shareCardRef} options={{ format: "png", quality: 1, width: 1080, height: 1920 }}>
            <CoupleCompatibilityShareCard
              lang={lang}
              percentage={compatPercentage}
              title={coupleModeForEnd === "new" ? t.couple.compatTitleNew : t.couple.compatTitleDeep}
              resultLabel={coupleModeForEnd === "new" ? t.couple.compatLabelNew(compatPercentage) : t.couple.compatLabelDeep(compatPercentage)}
              agreedRounds={compatScore.agreedRounds}
              totalRounds={compatScore.totalRounds}
            />
          </ViewShot>
        </View>
      )}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bg },
  content: { padding: Spacing.lg, paddingBottom: Spacing.xxl },
  rtl: { textAlign: "right", writingDirection: "rtl" },

  langPill: { flexDirection: "row", backgroundColor: Colors.surface, borderRadius: BorderRadius.full, padding: 2 },
  langBtn: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: BorderRadius.full },
  langBtnOn: { backgroundColor: PartyGameTheme.accent },
  langTxt: { ...Typography.caption, color: Colors.muted, fontWeight: "700" },
  langTxtOn: { color: "#fff" },

  entryWrap: { alignItems: "center", paddingTop: Spacing.xl },
  entryEmoji: { fontSize: 48, marginBottom: Spacing.sm },
  entryTitle: { ...Typography.h1, color: Colors.text, textAlign: "center" },
  entrySub: { ...Typography.body, color: Colors.sub, textAlign: "center", marginTop: Spacing.xs, marginBottom: Spacing.xl },

  createBtn: {
    flexDirection: "row", alignItems: "center", gap: Spacing.md,
    borderRadius: BorderRadius.lg, paddingVertical: Spacing.md, paddingHorizontal: Spacing.lg,
    width: 300, justifyContent: "center",
  },
  createBtnEmoji: { fontSize: 28 },
  createBtnTitle: { ...Typography.button, color: "#fff" },
  createBtnSub: { ...Typography.caption, color: "rgba(255,255,255,0.85)" },

  dividerRow: { alignItems: "center", gap: Spacing.sm, marginVertical: Spacing.lg, width: 300 },
  dividerLine: { flex: 1, height: 1, backgroundColor: Colors.border },
  dividerTxt: { ...Typography.caption, color: Colors.muted },

  guestNameInput: {
    width: 300, backgroundColor: Colors.surface, borderRadius: BorderRadius.md,
    borderWidth: 1, borderColor: Colors.border, padding: Spacing.md, color: Colors.text, marginBottom: Spacing.sm,
  },
  joinRow: { gap: Spacing.sm, width: 300 },
  codeInput: {
    flex: 1, backgroundColor: Colors.surface, borderRadius: BorderRadius.md,
    borderWidth: 1, borderColor: Colors.border, padding: Spacing.md, color: Colors.text,
    letterSpacing: 4, textAlign: "center", fontWeight: "700",
  },
  joinBtn: { backgroundColor: PartyGameTheme.accent, borderRadius: BorderRadius.md, paddingHorizontal: Spacing.lg, justifyContent: "center" },
  joinBtnOff: { opacity: 0.4 },
  joinBtnTxt: { ...Typography.button, color: "#fff" },

  codeCard: { borderRadius: BorderRadius.xl, padding: Spacing.xl, alignItems: "center", marginBottom: Spacing.lg },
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

  playersGrid: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.sm, marginBottom: Spacing.lg },
  playerChip: {
    alignItems: "center", gap: Spacing.xs, backgroundColor: Colors.surface,
    borderRadius: BorderRadius.full, paddingVertical: 6, paddingHorizontal: Spacing.md,
    borderWidth: 1, borderColor: Colors.border,
  },
  playerChipYou: { borderColor: PartyGameTheme.accent },
  playerName: { ...Typography.caption, color: Colors.text, fontWeight: "600" },

  waitingCard: { alignItems: "center", gap: Spacing.sm, paddingVertical: Spacing.xl },
  waitingTxt: { ...Typography.body, color: Colors.sub, textAlign: "center" },
  nudgeTxt: { ...Typography.caption, color: PartyGameTheme.accent, textAlign: "center", marginBottom: Spacing.sm },

  levelUpWrap: { alignItems: "center", paddingTop: Spacing.xxl },
  levelUpEmoji: { fontSize: 56, marginBottom: Spacing.md },
  levelUpTitle: { ...Typography.h1, color: Colors.text, textAlign: "center" },
  levelUpSub: { ...Typography.body, color: Colors.sub, textAlign: "center", marginTop: Spacing.sm },

  answerWrap: { alignItems: "center" },
  questionTxt: { ...Typography.h1, color: Colors.text, textAlign: "center", marginBottom: Spacing.lg },
  questionTxtSmall: { ...Typography.body, color: Colors.sub, textAlign: "center", marginBottom: Spacing.lg },
  answerInput: {
    width: "100%", minHeight: 100, backgroundColor: Colors.surface, borderRadius: BorderRadius.lg,
    borderWidth: 1.5, borderColor: Colors.accent + "40", padding: Spacing.md, color: Colors.text,
    textAlignVertical: "top", marginBottom: Spacing.md,
  },
  submitBtn: { borderRadius: BorderRadius.lg, paddingVertical: Spacing.md, paddingHorizontal: Spacing.xl, alignItems: "center", minWidth: 200 },
  submitBtnOff: { opacity: 0.4 },
  submitBtnTxt: { ...Typography.button, color: "#fff" },

  revealWrap: { alignItems: "center" },
  bothAnsweredTxt: { ...Typography.h2, color: Colors.text, textAlign: "center", marginBottom: Spacing.xs },
  revealCardsRow: { flexDirection: "row", alignItems: "flex-start", gap: Spacing.sm, marginTop: Spacing.md, marginBottom: Spacing.lg },
  revealCard: {
    flex: 1, backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, borderWidth: 1,
    borderColor: Colors.border, padding: Spacing.md, minHeight: 140,
  },
  revealCardLabel: { ...Typography.label, color: PartyGameTheme.accent, marginBottom: Spacing.xs, textAlign: "center" },
  revealCardTxt: { ...Typography.body, color: Colors.text, textAlign: "center" },
  heartBetween: { fontSize: 28, marginTop: Spacing.lg },

  // Large, obvious touch targets for the agree/disagree vote — each ~72pt
  // tall including padding, well above the ~44pt minimum tap-target
  // guidance, since this is the one interaction the whole reveal moment
  // hinges on.
  agreeRow: { flexDirection: "row", gap: Spacing.md, marginTop: Spacing.lg, width: "100%" },
  agreeBtn: {
    flex: 1, alignItems: "center", justifyContent: "center", gap: 4,
    backgroundColor: Colors.surface, borderRadius: BorderRadius.xl, borderWidth: 2,
    borderColor: Colors.border, paddingVertical: Spacing.md,
  },
  agreeBtnPicked: { borderColor: PartyGameTheme.accent, backgroundColor: PartyGameTheme.accent + "1A" },
  agreeBtnDimmed: { opacity: 0.4 },
  agreeBtnEmoji: { fontSize: 36 },
  agreeBtnTxt: { ...Typography.caption, color: Colors.text, fontWeight: "700", textAlign: "center" },

  matchToast: {
    position: "absolute", top: 0, alignSelf: "center", backgroundColor: PartyGameTheme.accentDark,
    borderRadius: BorderRadius.full, paddingVertical: Spacing.xs, paddingHorizontal: Spacing.md,
  },
  matchToastTxt: { ...Typography.caption, color: "#fff", fontWeight: "700" },

  nextBtn: { borderRadius: BorderRadius.lg, paddingVertical: Spacing.md, paddingHorizontal: Spacing.xl, alignItems: "center", minWidth: 200 },
  nextBtnTxt: { ...Typography.button, color: "#fff" },

  floatingHeart: { position: "absolute", bottom: 0 },
  floatingHeartTxt: { fontSize: 18 },

  // ── End-of-game compatibility score ──
  compatPercentage: { fontSize: 56, fontWeight: "900", color: PartyGameTheme.accent, marginTop: Spacing.md },
  compatMeterTrack: {
    width: "100%", height: 14, borderRadius: BorderRadius.full, backgroundColor: Colors.surfaceHigh,
    overflow: "hidden", marginTop: Spacing.sm, borderWidth: 1, borderColor: Colors.border,
  },
  compatMeterFill: { height: "100%", borderRadius: BorderRadius.full, backgroundColor: PartyGameTheme.accent },
  compatCountTxt: { ...Typography.caption, color: Colors.muted, marginTop: -Spacing.sm, marginBottom: Spacing.lg },
  shareCompatBtn: {
    borderRadius: BorderRadius.lg, borderWidth: 1.5, borderColor: PartyGameTheme.accent,
    paddingVertical: Spacing.sm, paddingHorizontal: Spacing.xl, alignItems: "center", marginBottom: Spacing.md,
  },
  shareCompatBtnTxt: { ...Typography.button, color: PartyGameTheme.accent },
  // Off-screen ShareCard mount point — see the render comment above for why
  // it must still be mounted (not display:none) for the "Teilen" button to
  // capture it. Same pattern party.tsx uses for its own off-screen ShareCard.
  shareCardOffscreen: { position: "absolute", top: -100000, left: -100000 },
});

const PATH_ICON_SIZE = 44;

const pathStyles = StyleSheet.create({
  wrap: { marginBottom: Spacing.lg, width: 300, alignSelf: "center" },
  row: { alignItems: "stretch" },
  lineCol: { width: 3, borderRadius: 2, overflow: "hidden", marginHorizontal: Spacing.sm },
  nodesCol: { flex: 1, gap: Spacing.sm, paddingVertical: 2 },

  nodeRow: { alignItems: "center", gap: Spacing.sm },

  activeSlot: { width: PATH_ICON_SIZE, height: PATH_ICON_SIZE },
  ghostCircle: {
    position: "absolute", top: 0, left: 0, width: PATH_ICON_SIZE, height: PATH_ICON_SIZE,
    borderRadius: PATH_ICON_SIZE / 2, borderWidth: 2, borderStyle: "dashed", borderColor: Colors.border,
    alignItems: "center", justifyContent: "center",
  },
  ghostCircleTxt: { ...Typography.body, color: Colors.muted, fontWeight: "800" },
  activeBadge: {
    position: "absolute", top: 0, left: 0, width: PATH_ICON_SIZE, height: PATH_ICON_SIZE,
    borderRadius: PATH_ICON_SIZE / 2, backgroundColor: PATH_PINK,
    alignItems: "center", justifyContent: "center",
  },
  activeBadgeEmoji: { fontSize: 22 },
  activePill: {
    flex: 1, alignItems: "center", gap: 6, backgroundColor: Colors.surface,
    borderWidth: 1.5, borderColor: PATH_PINK, borderRadius: BorderRadius.full,
    paddingVertical: 8, paddingHorizontal: Spacing.md,
  },
  activePillTxt: { ...Typography.body, color: Colors.text, fontWeight: "700", flexShrink: 1 },
  activeCheck: { color: PATH_PINK, fontWeight: "800", fontSize: 16 },

  nextCircle: {
    width: PATH_ICON_SIZE, height: PATH_ICON_SIZE, borderRadius: PATH_ICON_SIZE / 2,
    borderWidth: 2, borderStyle: "dashed", borderColor: Colors.border,
    alignItems: "center", justifyContent: "center",
  },
  nextCircleTxt: { ...Typography.body, color: Colors.muted, fontWeight: "800" },
  nextLabel: { ...Typography.caption, color: Colors.muted, fontStyle: "italic" },

  trailCol: { width: PATH_ICON_SIZE, alignItems: "center", gap: 8, paddingTop: 2 },
  trailDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: PATH_PURPLE },

  caption: { ...Typography.caption, color: Colors.muted, textAlign: "center", marginTop: Spacing.sm },
});
