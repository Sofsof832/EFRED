# REVIEW_C_party.md

## app/(tabs)/play/party.tsx (complete)

```tsx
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
  Alert,
  ActivityIndicator,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Colors, Spacing, Typography, BorderRadius } from "../../../constants/design";
import { useLangStore, useAuthStore, useRoomStore, useGameStore, type Room, type Participant, type Answer } from "../../../store";
import { rooms as roomsApi, answers as answersApi, questions as questionsApi, social } from "../../../lib/supabase";
import { translations, LANGS, type Lang } from "../../../lib/i18n";
import { flexRow } from "../../../lib/rtl";
import { Avatar } from "../../../components/Avatar";

// ── Types ──────────────────────────────────────────────────────
type Phase = "entry" | "lobby" | "style" | "answering" | "voting" | "scoreboard";
type Style = "funny" | "honest" | "brave" | "empathy";

interface RoundWinner {
  answerId: string;
  text: string;
  name: string | null;
  votes: number;
  style: Style;
  isMine: boolean;
}

interface RoundResult {
  winners: RoundWinner[];
  isTie: boolean;
}

// Results-reveal sequence, run once per round from the scoreboard phase:
// 'countdown' (3-2-1) -> 'ranking' (losers revealed last-place-first) ->
// 'finale' (winner or tie treatment) -> 'done' (normal static scoreboard,
// unchanged from before this feature). Defaults to 'done' so rejoining a
// room already on the scoreboard (no fresh round just ended locally)
// renders the plain scoreboard instead of waiting on a sequence that will
// never start.
type RevealStage = "countdown" | "ranking" | "finale" | "done";

interface RevealCard {
  answerId: string;
  text: string;
  name: string | null;
  votes: number;
  style: Style;
  isMine: boolean;
  rank: number;
}

// ── Static content ─────────────────────────────────────────────
const STYLE_META: { key: Style; emoji: string; color: string }[] = [
  { key: "funny",   emoji: "😂", color: Colors.amber   },
  { key: "honest",  emoji: "💙", color: "#0F766E" },
  { key: "brave",   emoji: "🔥", color: Colors.red     },
  { key: "empathy", emoji: "🤝", color: Colors.accent  },
];

const ANSWER_TIME = 45;

// Party rooms cap at 8 players (see t.party.playerCount, "2–8 Spieler"),
// so at most 7 non-winning answers ever need a reveal card/animation slot.
const MAX_REVEAL_CARDS = 7;
const CONFETTI_COUNT = 24;
const CONFETTI_COLORS = [Colors.amber, Colors.accent, "#EF4444", "#22C55E", "#3B82F6"];
const WAVE_CHAR_SLOTS = 20;

// Stable module-level refetch helpers — read fresh state via getState()
// rather than closing over component props/state, since the realtime
// subscription is created once per room-join, not once per render (a
// closure captured then would go stale the moment room/answers change).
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

// ── Component ──────────────────────────────────────────────────
export default function PartyScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { lang, setLang } = useLangStore();
  const t = translations[lang];
  const currentUser = useAuthStore((s) => s.user);
  const { addAnswerToHistory, updateLatestAnswer } = useAuthStore();

  const { room, participants, isHost, setRoom, setParticipants, setChannel, setIsHost, leaveRoom } = useRoomStore();
  const { answers, hasVoted, votedAnswerId, setAnswers, setHasVoted, resetRound } = useGameStore();

  const [phase,      setPhase]      = useState<Phase>("entry");
  const [joinInput,  setJoinInput]  = useState("");
  const [busy,       setBusy]       = useState(false);
  const [style,      setStyle]      = useState<Style | null>(null);
  const [input,      setInput]      = useState("");
  const [timeLeft,   setTimeLeft]   = useState(ANSWER_TIME);
  const [questionText, setQuestionText] = useState("");
  const [roundResult, setRoundResult] = useState<RoundResult | null>(null);
  const [revealStage, setRevealStage] = useState<RevealStage>("done");
  const [countdownNum, setCountdownNum] = useState(3);
  const [revealList, setRevealList] = useState<RevealCard[]>([]);
  const [followingIds, setFollowingIds] = useState<Set<string>>(new Set());
  const [followBusyId, setFollowBusyId] = useState<string | null>(null);

  const myAnswerId = useRef<string | null>(null);
  const lastRoundNumberRef = useRef<number | null>(null);
  const autoClosedRoundRef = useRef<number | null>(null);
  const revealTimeoutsRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const shimmerLoopRef = useRef<Animated.CompositeAnimation | null>(null);
  const waveLoopsRef = useRef<Animated.CompositeAnimation[]>([]);

  // Results-reveal animated values — all reset/driven by startReveal()
  // and stopped by stopReveal(). Single shared values (not one per round)
  // since only one reveal ever plays at a time.
  const cardAnims   = useRef(Array.from({ length: MAX_REVEAL_CARDS }, () => new Animated.Value(0))).current;
  const barAnims    = useRef(Array.from({ length: MAX_REVEAL_CARDS }, () => new Animated.Value(0))).current;
  const countdownScale   = useRef(new Animated.Value(1)).current;
  const countdownOpacity = useRef(new Animated.Value(0)).current;
  const goldFlashAnim = useRef(new Animated.Value(0)).current;
  const trophyScale   = useRef(new Animated.Value(0)).current;
  const xpFlyAnim     = useRef(new Animated.Value(0)).current;
  const shimmerAnim   = useRef(new Animated.Value(0)).current;
  const toastAnim      = useRef(new Animated.Value(0)).current;
  const newRoundBtnAnim = useRef(new Animated.Value(1)).current;
  const waveAnims = useRef(Array.from({ length: WAVE_CHAR_SLOTS }, () => new Animated.Value(0))).current;
  const confettiRef = useRef(
    Array.from({ length: CONFETTI_COUNT }, () => ({
      driver: new Animated.Value(0),
      left: Math.random() * 100,
      spin: Math.random() * 360 - 180 + 720,
      color: CONFETTI_COLORS[Math.floor(Math.random() * CONFETTI_COLORS.length)],
      key: Math.random().toString(36),
    }))
  ).current;

  // getForQuestion orders by vote_count desc and refetches on every vote,
  // so rendering `answers` directly would reshuffle cards mid-vote and
  // "Player 2" would silently become a different answer. Sort by id for a
  // stable on-screen order while voting is open; vote counts still update
  // live within each card.
  const votingOrderAnswers = useMemo(
    () => [...answers].sort((a, b) => a.id.localeCompare(b.id)),
    [answers]
  );

  const timerRef     = useRef<ReturnType<typeof setInterval> | null>(null);
  const progressAnim = useRef(new Animated.Value(1)).current;
  const fadeAnim      = useRef(new Animated.Value(1)).current;

  // Unmount only — leaveRoom() (used for the explicit "Leave" action) also
  // clears room/participants state, which we don't want here: this just
  // prevents the realtime channel from leaking if the screen unmounts.
  useEffect(() => () => {
    stopTimer();
    stopReveal();
    useRoomStore.getState().channel?.unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Fetch the room's current question text whenever it changes ──
  useEffect(() => {
    let cancelled = false;
    if (!room?.question_id) { setQuestionText(t.party.question); return; }
    (async () => {
      try {
        const q = await questionsApi.getById(room.question_id!);
        if (cancelled) return;
        const text = !q
          ? null
          : lang === "AR" ? q.text_ar
          : lang === "EN" ? (q.text_en ?? q.text_de)
          : q.text_de;
        setQuestionText(text ?? t.party.question);
      } catch {
        if (!cancelled) setQuestionText(t.party.question);
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room?.question_id, lang]);

  // ── Lobby -> playing, driven by the room row (host and joiners alike) ──
  useEffect(() => {
    if (room?.phase === "playing" && phase === "lobby") {
      setPhase("style");
    }
  }, [room?.phase, phase]);

  // ── Round advanced or game ended — everyone reacts the same way,
  // regardless of whether they were still answering, still voting, or
  // already waiting. The round that just ended is computed from whatever
  // is still in `answers` (not cleared until "Continue" is tapped).
  useEffect(() => {
    if (!room) return;
    if (lastRoundNumberRef.current === null) {
      lastRoundNumberRef.current = room.round_number;
      return;
    }
    const roundChanged = room.round_number !== lastRoundNumberRef.current;
    const justEnded = room.phase === "ended" && phase !== "scoreboard";
    if (!roundChanged && !justEnded) return;

    lastRoundNumberRef.current = room.round_number;
    stopTimer();

    // Every answer tied for the top vote count is a winner, not just
    // whichever one happens to sort first — a 2+ way tie shows all of
    // them instead of silently picking one.
    const ending = useGameStore.getState().answers;
    const maxVotes = ending.reduce((max, a) => Math.max(max, a.vote_count ?? 0), 0);
    const topAnswers = maxVotes > 0 ? ending.filter((a) => (a.vote_count ?? 0) === maxVotes) : [];
    const isTie = topAnswers.length > 1;

    setRoundResult({
      isTie,
      winners: topAnswers.map((w) => ({
        answerId: w.id,
        text: w.text,
        name: w.users?.username ?? null,
        votes: w.vote_count ?? 0,
        style: (w.style as Style) ?? "honest",
        isMine: w.id === myAnswerId.current,
      })),
    });
    // A sole winner earns the full 100 XP; a tie splits it to 50 XP each
    // (matches xpPerWinner in room-actions/index.ts close_round).
    if (topAnswers.some((w) => w.id === myAnswerId.current)) {
      updateLatestAnswer({ won: true, xpDelta: isTie ? 50 : 100 });
    }
    refetchParticipants();
    setPhase("scoreboard");
    startReveal(topAnswers, ending);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room?.round_number, room?.phase]);

  // ── Host only: once every participant has voted, close the round
  // automatically instead of waiting for a manual tap. Votes aren't
  // tracked per-voter on the client, so this approximates "everyone
  // voted" as total votes-cast >= participant count; the manual
  // "Abstimmung beenden" button above covers any case this misses (e.g.
  // a participant who never votes). autoClosedRoundRef guards against
  // firing more than once for the same round while waiting for the
  // server's round-change to come back over realtime.
  useEffect(() => {
    if (!isHost || !room || phase !== "voting" || busy) return;
    if (participants.length <= 1) return;
    if (autoClosedRoundRef.current === room.round_number) return;

    const totalVotes = answers.reduce((sum, a) => sum + (a.vote_count ?? 0), 0);
    if (totalVotes < participants.length) return;

    autoClosedRoundRef.current = room.round_number;
    handleNextRound();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [answers, participants.length, phase, isHost, room?.round_number, busy]);

  // ── Results reveal: countdown -> ranking -> finale -> done ──────
  // Cancels any in-flight timers/loops from a previous reveal (defensive —
  // in practice a new reveal only ever starts after the previous one
  // reached 'done') and resets every animated value to its rest position.
  const stopReveal = () => {
    revealTimeoutsRef.current.forEach(clearTimeout);
    revealTimeoutsRef.current = [];
    shimmerLoopRef.current?.stop();
    shimmerLoopRef.current = null;
    waveLoopsRef.current.forEach((l) => l.stop());
    waveLoopsRef.current = [];
  };

  const startReveal = (winners: Answer[], endingAnswers: Answer[]) => {
    stopReveal();

    const isTie = winners.length > 1;
    const winnerIds = new Set(winners.map((w) => w.id));
    const sortedDesc = [...endingAnswers].sort((a, b) => (b.vote_count ?? 0) - (a.vote_count ?? 0));
    // Losers revealed last-place-first (ascending votes), each stopping
    // one place short of the winner(s) — the winner/tie gets its own
    // finale treatment instead of appearing in this list.
    const losers: RevealCard[] = sortedDesc
      .filter((a) => !winnerIds.has(a.id))
      .map((a) => ({
        answerId: a.id,
        text: a.text,
        name: a.users?.username ?? null,
        votes: a.vote_count ?? 0,
        style: (a.style as Style) ?? "honest",
        isMine: a.id === myAnswerId.current,
        rank: sortedDesc.findIndex((x) => x.id === a.id) + 1,
      }))
      .reverse()
      .slice(0, MAX_REVEAL_CARDS);

    setRevealList(losers);
    setRevealStage("countdown");
    setCountdownNum(3);

    // Reset every animated value to its rest position before replaying.
    cardAnims.forEach((v) => v.setValue(0));
    barAnims.forEach((v) => v.setValue(0));
    countdownScale.setValue(1);
    countdownOpacity.setValue(0);
    goldFlashAnim.setValue(0);
    trophyScale.setValue(0);
    xpFlyAnim.setValue(0);
    shimmerAnim.setValue(0);
    toastAnim.setValue(0);
    newRoundBtnAnim.setValue(0);
    waveAnims.forEach((v) => v.setValue(0));

    const pulseCountdown = () => {
      countdownScale.setValue(0.4);
      countdownOpacity.setValue(0);
      Animated.parallel([
        Animated.spring(countdownScale, { toValue: 1, friction: 4, useNativeDriver: true }),
        Animated.timing(countdownOpacity, { toValue: 1, duration: 180, useNativeDriver: true }),
      ]).start();
    };

    pulseCountdown();
    const tick2 = setTimeout(() => { setCountdownNum(2); pulseCountdown(); }, 1000);
    const tick1 = setTimeout(() => { setCountdownNum(1); pulseCountdown(); }, 2000);
    const toRanking = setTimeout(() => {
      setRevealStage("ranking");

      losers.forEach((_, i) => {
        const delay = i * 600;
        const tt = setTimeout(() => {
          Animated.spring(cardAnims[i], { toValue: 1, friction: 7, useNativeDriver: true }).start();
          Animated.timing(barAnims[i], { toValue: 1, duration: 500, useNativeDriver: false }).start();
        }, delay);
        revealTimeoutsRef.current.push(tt);
      });

      const rankingDuration = losers.length * 600 + 700;
      const toFinale = setTimeout(() => {
        setRevealStage("finale");

        if (isTie) {
          shimmerLoopRef.current = Animated.loop(
            Animated.sequence([
              Animated.timing(shimmerAnim, { toValue: 1, duration: 1100, useNativeDriver: true }),
              Animated.timing(shimmerAnim, { toValue: 0, duration: 0, useNativeDriver: true }),
            ])
          );
          shimmerLoopRef.current.start();

          const chars = Array.from(t.party.tieTitle).slice(0, WAVE_CHAR_SLOTS);
          waveLoopsRef.current = chars.map((_, i) =>
            Animated.loop(
              Animated.sequence([
                Animated.delay(i * 60),
                Animated.timing(waveAnims[i], { toValue: 1, duration: 260, useNativeDriver: true }),
                Animated.timing(waveAnims[i], { toValue: 0, duration: 260, useNativeDriver: true }),
                Animated.delay((chars.length - i) * 60),
              ])
            )
          );
          waveLoopsRef.current.forEach((l) => l.start());

          Animated.sequence([
            Animated.delay(300),
            Animated.spring(toastAnim, { toValue: 1, friction: 6, useNativeDriver: true }),
          ]).start();
        } else {
          Animated.sequence([
            Animated.timing(goldFlashAnim, { toValue: 1, duration: 120, useNativeDriver: true }),
            Animated.timing(goldFlashAnim, { toValue: 0, duration: 550, useNativeDriver: true }),
          ]).start();
          Animated.spring(trophyScale, { toValue: 1, friction: 4, useNativeDriver: true }).start();
          Animated.sequence([
            Animated.delay(250),
            Animated.timing(xpFlyAnim, { toValue: 1, duration: 900, useNativeDriver: true }),
          ]).start();
          confettiRef.forEach((c) => {
            c.driver.setValue(0);
            Animated.timing(c.driver, {
              toValue: 1,
              duration: 1400 + Math.random() * 600,
              delay: Math.random() * 300,
              useNativeDriver: true,
            }).start();
          });
        }

        const toDone = setTimeout(() => {
          setRevealStage("done");
          shimmerLoopRef.current?.stop();
          waveLoopsRef.current.forEach((l) => l.stop());
          Animated.spring(newRoundBtnAnim, { toValue: 1, friction: 5, tension: 60, useNativeDriver: true }).start();
        }, 3000);
        revealTimeoutsRef.current.push(toDone);
      }, rankingDuration);
      revealTimeoutsRef.current.push(toFinale);
    }, 3000);
    revealTimeoutsRef.current.push(tick2, tick1, toRanking);
  };

  // ── Follow buttons on the scoreboard: batch-check once per results
  // view — one query for every other participant instead of one
  // social.isFollowing() round trip per row.
  useEffect(() => {
    if (phase !== "scoreboard" || !currentUser) { setFollowingIds(new Set()); return; }
    const otherIds = Array.from(new Set(
      participants.filter((p) => p.user_id && p.user_id !== currentUser.id).map((p) => p.user_id as string)
    ));
    if (otherIds.length === 0) { setFollowingIds(new Set()); return; }
    let cancelled = false;
    (async () => {
      try {
        const following = await social.getFollowingAmong(currentUser.id, otherIds);
        if (!cancelled) setFollowingIds(following);
      } catch {
        // Best-effort; buttons just default to "Follow" if this fails.
      }
    })();
    return () => { cancelled = true; };
  }, [phase, participants, currentUser?.id]);

  const handleToggleFollow = async (userId: string) => {
    if (followBusyId) return;
    const isFollowing = followingIds.has(userId);
    setFollowBusyId(userId);
    setFollowingIds((prev) => {
      const next = new Set(prev);
      if (isFollowing) next.delete(userId); else next.add(userId);
      return next;
    });
    try {
      if (isFollowing) await social.unfollowUser(userId);
      else await social.followUser(userId);
    } catch {
      setFollowingIds((prev) => {
        const next = new Set(prev);
        if (isFollowing) next.add(userId); else next.delete(userId);
        return next;
      });
    } finally {
      setFollowBusyId(null);
    }
  };

  // ── Timer (local pacing only — not synced across clients) ──────
  const startTimer = () => {
    setTimeLeft(ANSWER_TIME);
    progressAnim.setValue(1);
    Animated.timing(progressAnim, {
      toValue: 0,
      duration: ANSWER_TIME * 1000,
      useNativeDriver: false,
    }).start();
    timerRef.current = setInterval(() => {
      setTimeLeft((tv) => {
        if (tv <= 1) { clearInterval(timerRef.current!); handleTimeUp(); return 0; }
        return tv - 1;
      });
    }, 1000);
  };

  const stopTimer = () => {
    if (timerRef.current) clearInterval(timerRef.current);
    progressAnim.stopAnimation();
  };

  const handleTimeUp = () => {
    submitAnswer(true);
  };

  // ── Room actions ───────────────────────────────────────────────
  const requireLogin = () => {
    if (currentUser) return true;
    Alert.alert(t.party.notLoggedInTitle, t.party.notLoggedInMsg);
    return false;
  };

  const enterRoom = (roomRow: Room, host: boolean) => {
    setRoom(roomRow);
    setIsHost(host);
    lastRoundNumberRef.current = roomRow.round_number;
    refetchParticipants();

    const channel = roomsApi.subscribeToRoom(roomRow.id, {
      onParticipantJoin: refetchParticipants,
      onParticipantUpdate: refetchParticipants,
      onAnswerNew: refetchAnswers,
      onVoteUpdate: refetchAnswers,
      onRoomUpdate: (payload: any) => useRoomStore.getState().setRoom(payload.new as Room),
      onAdvanceRound: applyNewRound,
    });
    setChannel(channel);

    setPhase(roomRow.phase === "playing" ? "style" : roomRow.phase === "ended" ? "scoreboard" : "lobby");
  };

  const handleCreate = async () => {
    console.log("[Party] handleCreate called", { userId: currentUser?.id ?? null, busy });

    if (!currentUser) {
      console.log("[Party] handleCreate blocked: no authenticated user");
      Alert.alert(t.party.notLoggedInTitle, t.party.createNotLoggedInMsg);
      return;
    }
    if (busy) return;

    setBusy(true);
    try {
      const roomRow = await roomsApi.create({ tier: "standard", mode: "party", total_rounds: 5 });
      console.log("[Party] room created", roomRow?.id, roomRow?.code);
      enterRoom(roomRow as Room, true);
    } catch (err) {
      console.error("[Party] handleCreate failed:", err);
      Alert.alert(t.party.createFailedTitle, t.party.createFailedMsg);
    } finally {
      setBusy(false);
    }
  };

  const handleJoin = async () => {
    const code = joinInput.trim().toUpperCase();
    console.log("[Party] handleJoin called", { code, userId: currentUser?.id ?? null, busy });

    if (code.length < 6) {
      Alert.alert(t.party.invalidCodeTitle, t.party.invalidCodeMsg);
      return;
    }
    if (!requireLogin() || busy) return;
    setBusy(true);
    try {
      const roomRow = await roomsApi.join(code);
      console.log("[Party] joined room", roomRow?.id, roomRow?.code);
      enterRoom(roomRow as Room, roomRow.host_id === currentUser!.id);
    } catch (err) {
      console.error("[Party] handleJoin failed:", err);
      Alert.alert(t.party.invalidCodeTitle, t.party.invalidCodeMsg);
    } finally {
      setBusy(false);
    }
  };

  const handleStartGame = async () => {
    if (!room || busy) return;
    setBusy(true);
    try {
      await roomsApi.startGame(room.id);
      // Realtime onRoomUpdate flips room.phase -> "playing"; the effect
      // above drives the local phase transition for every client.
    } catch {
      // Best-effort — host can just tap again.
    } finally {
      setBusy(false);
    }
  };

  // ── Style + answer ─────────────────────────────────────────────
  const handleStyleSelect = (s: Style) => {
    setStyle(s);
    setPhase("answering");
    startTimer();
  };

  const submitAnswer = async (timedOut = false) => {
    stopTimer();
    const currentRoom = useRoomStore.getState().room;
    const text = timedOut || !input.trim() ? t.common.noAnswer : input.trim();
    const chosenStyle = style ?? "honest";

    if (currentRoom?.question_id) {
      try {
        const real = await answersApi.submit({
          question_id: currentRoom.question_id,
          text,
          style: chosenStyle,
          language: lang.toLowerCase(),
          room_id: currentRoom.id,
        });
        myAnswerId.current = real.id;
        if (!timedOut) {
          addAnswerToHistory({
            question: questionText,
            answer: text,
            style: chosenStyle,
            xp: 10,
            date: new Date().toISOString(),
            won: false,
          });
        }
      } catch {
        // Best-effort — the round continues on whatever's already fetched.
      }
    }

    setInput("");
    setHasVoted(false);
    await refetchAnswers();
    setPhase("voting");
  };

  // ── Vote ───────────────────────────────────────────────────────
  const handleVote = async (answerId: string) => {
    if (hasVoted) return;
    const currentRoom = useRoomStore.getState().room;
    if (!currentRoom) return;
    setHasVoted(true, answerId);
    setAnswers(answers.map((a) => (a.id === answerId ? { ...a, vote_count: a.vote_count + 1 } : a)));
    try {
      await answersApi.vote(answerId, currentRoom.id);
    } catch {
      // Best-effort; the next answers/vote realtime event reconciles this.
    }
  };

  // ── Host: end the current round (picks winner, advances or ends game) ──
  const handleNextRound = async () => {
    if (!room || busy) return;
    setBusy(true);
    try {
      await roomsApi.closeRound(room.id);
      // Realtime onRoomUpdate + the round-change effect above handle the
      // transition for every client, host included.
    } catch {
      // Best-effort — host can just tap again.
    } finally {
      setBusy(false);
    }
  };

  // ── Leave the scoreboard for the next round — applied locally on
  // every client, either by the host directly tapping "Neue Runde" or by
  // everyone else receiving that tap's realtime broadcast (onAdvanceRound
  // below). round_number/question_id already moved server-side when
  // close_round ran; this only resets local round UI state.
  const applyNewRound = () => {
    stopReveal();
    setRevealStage("done");
    resetRound();
    myAnswerId.current = null;
    setRoundResult(null);
    setStyle(null);
    setInput("");
    setPhase("style");
  };

  // ── Host only: starts the next round for everyone at once ──────────
  const handleNewRound = () => {
    if (!isHost) return;
    applyNewRound();
    useRoomStore.getState().channel?.send({ type: "broadcast", event: "advance_round", payload: {} });
  };

  const handleLeave = () => {
    stopTimer();
    stopReveal();
    setRevealStage("done");
    leaveRoom();
    resetRound();
    lastRoundNumberRef.current = null;
    autoClosedRoundRef.current = null;
    myAnswerId.current = null;
    setRoundResult(null);
    setPhase("entry");
    setJoinInput("");
    setStyle(null);
    setInput("");
    progressAnim.setValue(1);
  };

  const switchLang = (l: Lang) => {
    if (l === lang) return;
    Animated.sequence([
      Animated.timing(fadeAnim, { toValue: 0, duration: 100, useNativeDriver: true }),
      Animated.timing(fadeAnim, { toValue: 1, duration: 200, useNativeDriver: true }),
    ]).start();
    setLang(l);
  };

  const isRtl      = lang === "AR";
  const timerColor = timeLeft <= 10 ? Colors.red : Colors.accent;
  const sortedParticipants = [...participants].sort((a, b) => b.score - a.score);
  const canControlRound = isHost && room?.phase === "playing";
  const maxRoundVotes = roundResult?.winners[0]?.votes || 1;

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 12 }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* ── Top bar ─────────────────────────────────────── */}
        <View style={[styles.topBar, flexRow(isRtl)]}>
          <Text style={styles.wordmark}>
            {phase === "entry" || !room ? "Party" : `Party  ·  ${room.code}`}
          </Text>
          <View style={styles.topRight}>
            <View style={styles.langPill}>
              {LANGS.map((l) => (
                <TouchableOpacity key={l} onPress={() => switchLang(l)}
                  style={[styles.langBtn, lang === l && styles.langBtnOn]} activeOpacity={0.7}>
                  <Text style={[styles.langTxt, lang === l && styles.langTxtOn]}>{l}</Text>
                </TouchableOpacity>
              ))}
            </View>
            {phase !== "entry" && (
              <TouchableOpacity onPress={handleLeave} style={styles.leaveBtn}>
                <Text style={styles.leaveTxt}>✕</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>

        {canControlRound && (phase === "style" || phase === "answering" || phase === "voting") && (
          <TouchableOpacity style={styles.hostNextBtn} onPress={handleNextRound} disabled={busy} activeOpacity={0.85}>
            {busy
              ? <ActivityIndicator size="small" color={Colors.accent} />
              : <Text style={styles.hostNextBtnTxt}>
                  👑 {phase === "voting" ? t.party.endVotingBtn : t.party.nextRoundBtn}
                </Text>
            }
          </TouchableOpacity>
        )}

        <Animated.View style={{ opacity: fadeAnim }}>

          {/* ════════════════════════════════════════════════
              PHASE: ENTRY
          ════════════════════════════════════════════════ */}
          {phase === "entry" && (
            <View style={styles.entryWrap}>
              <Text style={[styles.entryTitle, isRtl && styles.rtl]}>{t.party.playWithFriends}</Text>
              <Text style={[styles.entrySub, isRtl && styles.rtl]}>{t.party.playerCount}</Text>

              {/* Create */}
              <TouchableOpacity style={styles.createBtn} onPress={handleCreate} activeOpacity={0.85} disabled={busy}>
                <Text style={styles.createBtnEmoji}>🎉</Text>
                <View>
                  <Text style={styles.createBtnTitle}>{t.party.createRoom}</Text>
                  <Text style={styles.createBtnSub}>{t.party.youBecomeHost}</Text>
                </View>
              </TouchableOpacity>

              {/* Divider */}
              <View style={[styles.dividerRow, flexRow(isRtl)]}>
                <View style={styles.dividerLine} />
                <Text style={styles.dividerTxt}>{t.party.orJoin}</Text>
                <View style={styles.dividerLine} />
              </View>

              {/* Join */}
              <View style={[styles.joinRow, flexRow(isRtl)]}>
                <TextInput
                  style={[styles.codeInput, isRtl && styles.rtl]}
                  placeholder={t.party.codePlaceholder}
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
                  <Text style={styles.joinBtnTxt}>{t.party.join}</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {/* ════════════════════════════════════════════════
              PHASE: LOBBY
          ════════════════════════════════════════════════ */}
          {phase === "lobby" && room && (
            <View>
              {/* Room code card */}
              <View style={styles.codeCard}>
                <Text style={styles.codeCardLabel}>{t.party.roomCodeLabel}</Text>
                <Text style={styles.codeCardCode}>{room.code}</Text>
                <Text style={styles.codeCardHint}>{t.party.shareCode}</Text>
              </View>

              {/* Players */}
              <Text style={[styles.sectionLabel, isRtl && styles.rtl]}>
                {t.party.playersReady(participants.length)}
              </Text>
              <View style={styles.playersGrid}>
                {participants.map((p) => (
                  <View key={p.id} style={[styles.playerChip, flexRow(isRtl), p.user_id === currentUser?.id && styles.playerChipYou]}>
                    <Avatar uri={p.avatar_url} label={p.username ?? p.guest_name ?? "?"} size={26} />
                    <Text style={styles.playerName}>{p.username ?? p.guest_name ?? "?"}</Text>
                    {p.user_id === room.host_id && <Text style={styles.hostBadge}>👑</Text>}
                  </View>
                ))}
              </View>

              {/* Start (host only) */}
              {isHost ? (
                <TouchableOpacity style={styles.startBtn} onPress={handleStartGame} activeOpacity={0.85} disabled={busy}>
                  {busy
                    ? <ActivityIndicator color="#fff" />
                    : <Text style={styles.startBtnTxt}>{t.party.startGame}</Text>
                  }
                </TouchableOpacity>
              ) : (
                <Text style={[styles.hint, isRtl && styles.rtl]}>{t.party.hostHint}</Text>
              )}
            </View>
          )}

          {/* ════════════════════════════════════════════════
              PHASE: STYLE / ANSWERING — shared question card
          ════════════════════════════════════════════════ */}
          {(phase === "style" || phase === "answering" || phase === "voting") && (
            <View style={styles.questionCard}>
              <View style={styles.accentBar} />
              <Text style={[styles.qLabel, isRtl && styles.rtl]}>{t.party.partyRound}</Text>
              <Text style={[styles.qText, isRtl && styles.rtl]}>{questionText}</Text>
            </View>
          )}

          {phase === "style" && (
            <View>
              <Text style={[styles.sectionLabel, isRtl && styles.rtl]}>{t.common.chooseStyle}</Text>
              <View style={styles.styleGrid}>
                {STYLE_META.map(({ key, emoji, color }) => (
                  <TouchableOpacity key={key}
                    style={[styles.styleCard, { borderColor: color + "55" }]}
                    onPress={() => handleStyleSelect(key)} activeOpacity={0.75}>
                    <View style={[styles.styleIconWrap, { backgroundColor: color + "22" }]}>
                      <Text style={styles.styleIcon}>{emoji}</Text>
                    </View>
                    <Text style={[styles.styleCardLabel, { color: Colors.text }]}>{t.common.styles[key]}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          )}

          {/* ════════════════════════════════════════════════
              PHASE: ANSWERING
          ════════════════════════════════════════════════ */}
          {phase === "answering" && (
            <View>
              {/* Timer — local pacing only, not synced across players */}
              <View style={[styles.timerRow, flexRow(isRtl)]}>
                <View style={[styles.timerTrack, isRtl && { transform: [{ scaleX: -1 }] }]}>
                  <Animated.View style={[styles.timerFill, {
                    width: progressAnim.interpolate({ inputRange: [0, 1], outputRange: ["0%", "100%"] }),
                    backgroundColor: timerColor,
                  }]} />
                </View>
                <Text style={[styles.timerNum, { color: timerColor }]}>{timeLeft}s</Text>
              </View>

              {style && (() => {
                const m = STYLE_META.find((s) => s.key === style)!;
                return (
                  <View style={[styles.activeBadge, { borderColor: m.color, backgroundColor: m.color + "18" }]}>
                    <Text style={styles.activeBadgeEmoji}>{m.emoji}</Text>
                    <Text style={[styles.activeBadgeTxt, { color: m.color }]}>{t.common.styles[style]}</Text>
                  </View>
                );
              })()}

              <View style={styles.inputWrap}>
                <TextInput
                  style={[styles.input, isRtl && styles.rtl]}
                  placeholder={t.party.placeholder}
                  placeholderTextColor={Colors.muted}
                  value={input}
                  onChangeText={(text) => setInput(text.slice(0, 80))}
                  multiline maxLength={80} textAlignVertical="top" autoFocus
                />
                <Text style={styles.charCount}>{input.length}/80</Text>
              </View>

              <TouchableOpacity
                style={[styles.submitBtn, !input.trim() && styles.submitBtnOff]}
                onPress={() => submitAnswer(false)} disabled={!input.trim()} activeOpacity={0.85}>
                <Text style={styles.submitTxt}>{t.party.submit}</Text>
              </TouchableOpacity>
            </View>
          )}

          {/* ════════════════════════════════════════════════
              PHASE: VOTING — real answers for this room+question,
              synced via realtime; names stay anonymous throughout.
          ════════════════════════════════════════════════ */}
          {phase === "voting" && (
            <View>
              <Text style={[styles.sectionLabel, isRtl && styles.rtl]}>{t.common.voteForBest}</Text>

              {votingOrderAnswers.map((a, idx) => {
                const isOwn   = a.user_id === currentUser?.id || a.id === myAnswerId.current;
                const isVoted = votedAnswerId === a.id;
                const styleKey = ((a.style as Style) ?? "honest");
                const m = STYLE_META.find((s) => s.key === styleKey) ?? STYLE_META[1];
                const anonLabel = isOwn ? t.common.ownTag : t.party.playerLabel(idx + 1);

                return (
                  <TouchableOpacity key={a.id}
                    style={[styles.answerCard, isOwn && styles.answerCardOwn, isVoted && styles.answerCardVoted]}
                    onPress={() => !isOwn && handleVote(a.id)}
                    activeOpacity={isOwn || hasVoted ? 1 : 0.75}
                    disabled={isOwn || hasVoted}>
                    <View style={[styles.answerTop, flexRow(isRtl)]}>
                      <View style={[styles.playerRow, flexRow(isRtl)]}>
                        <Text style={styles.answerAvatar}>{isOwn ? "😎" : "👤"}</Text>
                        <Text style={[styles.answerPlayerName, !isOwn && styles.answerPlayerNameAnon]}>
                          {anonLabel}
                        </Text>
                        <View style={[styles.styleBadge, { backgroundColor: m.color + "22" }]}>
                          <Text style={styles.styleBadgeEmoji}>{m.emoji}</Text>
                          <Text style={[styles.styleBadgeTxt, { color: m.color }]}>{t.common.styles[styleKey]}</Text>
                        </View>
                      </View>
                      {isOwn
                        ? <Text style={styles.ownTag}>{t.common.ownTag}</Text>
                        : !hasVoted
                          ? <Text style={styles.voteHint}>{t.common.voteHint}</Text>
                          : null}
                    </View>
                    <Text style={[styles.answerTxt, isRtl && styles.rtl]}>{a.text}</Text>
                    <View style={[styles.voteCountRow, flexRow(isRtl)]}>
                      <Text style={styles.voteCountTxt}>❤️ {a.vote_count}</Text>
                      {isVoted && <Text style={styles.votedMark}>{t.common.yourPick}</Text>}
                    </View>
                  </TouchableOpacity>
                );
              })}

              {hasVoted && !canControlRound && (
                <Text style={[styles.waitingHint, isRtl && styles.rtl]}>{t.party.waitingForHost}</Text>
              )}
            </View>
          )}

          {/* ════════════════════════════════════════════════
              PHASE: SCOREBOARD
          ════════════════════════════════════════════════ */}
          {phase === "scoreboard" && (
            <View>
              <Text style={[styles.sectionLabel, isRtl && styles.rtl]}>
                {room?.phase === "ended" ? t.party.gameOverTitle : t.party.scoreboard}
              </Text>

              {/* ── Ranking reveal: losers, last place first ────── */}
              {revealStage === "ranking" && (
                <View style={{ marginBottom: Spacing.lg, gap: Spacing.sm }}>
                  {revealList.map((r, i) => {
                    const m = STYLE_META.find((s) => s.key === r.style) ?? STYLE_META[1];
                    const pct = maxRoundVotes > 0 ? Math.min(100, (r.votes / maxRoundVotes) * 100) : 0;
                    const cardAnim = cardAnims[i] ?? cardAnims[cardAnims.length - 1];
                    const barAnim = barAnims[i] ?? barAnims[barAnims.length - 1];
                    return (
                      <Animated.View
                        key={r.answerId}
                        style={[
                          styles.rankCard,
                          {
                            opacity: cardAnim,
                            transform: [{ translateY: cardAnim.interpolate({ inputRange: [0, 1], outputRange: [40, 0] }) }],
                          },
                        ]}
                      >
                        <View style={[styles.rankTop, flexRow(isRtl)]}>
                          <Text style={styles.rankBadge}>#{r.rank}</Text>
                          <View style={[styles.styleBadge, { backgroundColor: m.color + "22" }]}>
                            <Text style={styles.styleBadgeEmoji}>{m.emoji}</Text>
                            <Text style={[styles.styleBadgeTxt, { color: m.color }]}>{t.common.styles[r.style]}</Text>
                          </View>
                        </View>
                        <Text style={[styles.rankTxt, isRtl && styles.rtl]}>{r.text}</Text>
                        <View style={[styles.rankBarRow, flexRow(isRtl)]}>
                          <View style={[styles.rankBarTrack, isRtl && { transform: [{ scaleX: -1 }] }]}>
                            <Animated.View style={[styles.rankBarFill, {
                              width: barAnim.interpolate({ inputRange: [0, 1], outputRange: ["0%", `${pct}%`] }),
                            }]} />
                          </View>
                          <Text style={styles.rankVotesTxt}>❤️ {r.votes}</Text>
                        </View>
                      </Animated.View>
                    );
                  })}
                </View>
              )}

              {/* ── Finale: winner or tie treatment ─────────────── */}
              {(revealStage === "finale" || revealStage === "done") && roundResult && roundResult.winners.length > 0 && (
                <View style={{ marginBottom: Spacing.lg, gap: Spacing.sm }}>
                  {roundResult.isTie && (
                    <View style={styles.tieBanner}>
                      <View style={[styles.waveTextRow, flexRow(isRtl)]}>
                        {Array.from(t.party.tieTitle).map((ch, i) => {
                          const wa = waveAnims[i] ?? waveAnims[waveAnims.length - 1];
                          return (
                            <Animated.Text
                              key={i}
                              style={[
                                styles.tieBannerTitle,
                                { transform: [{ translateY: wa.interpolate({ inputRange: [0, 1], outputRange: [0, -8] }) }] },
                              ]}
                            >
                              {ch}
                            </Animated.Text>
                          );
                        })}
                      </View>
                      <Text style={styles.tieBannerMsg}>{t.party.tieMsg}</Text>
                    </View>
                  )}

                  {roundResult.winners.map((w) => (
                    <View key={w.answerId} style={styles.winnerCardWrap}>
                      <View
                        style={[
                          styles.winnerCard,
                          roundResult.isTie ? styles.winnerCardTie : styles.winnerCardGlow,
                          w.isMine && styles.winnerCardMine,
                        ]}
                      >
                        {!roundResult.isTie && (
                          <Animated.Text style={[styles.trophyEmoji, { transform: [{ scale: trophyScale }] }]}>
                            🏆
                          </Animated.Text>
                        )}
                        <Text style={styles.winnerLabel}>{roundResult.isTie ? "🤝" : "🏆"} {w.name ?? t.common.ownTag}</Text>
                        <Text style={styles.winnerTxt}>{w.text}</Text>
                        <Text style={styles.winnerVotes}>❤️ {w.votes}</Text>
                        {!roundResult.isTie && revealStage === "finale" && (
                          <Animated.Text
                            style={[
                              styles.xpFlyTxt,
                              {
                                opacity: xpFlyAnim.interpolate({ inputRange: [0, 0.15, 0.8, 1], outputRange: [0, 1, 1, 0] }),
                                transform: [{ translateY: xpFlyAnim.interpolate({ inputRange: [0, 1], outputRange: [0, -60] }) }],
                              },
                            ]}
                          >
                            +100 XP
                          </Animated.Text>
                        )}
                      </View>
                      {/* Rendered after (on top of) the card so the sweep is visible
                          instead of being painted-over by the card's opaque background. */}
                      {roundResult.isTie && revealStage === "finale" && (
                        <Animated.View
                          pointerEvents="none"
                          style={[
                            styles.shimmerSweep,
                            { transform: [{ translateX: shimmerAnim.interpolate({ inputRange: [0, 1], outputRange: [-160, 320] }) }] },
                          ]}
                        />
                      )}
                    </View>
                  ))}

                  {roundResult.isTie && revealStage === "finale" && (
                    <Animated.View
                      style={[
                        styles.tieToast,
                        {
                          opacity: toastAnim,
                          transform: [{ translateY: toastAnim.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) }],
                        },
                      ]}
                    >
                      <Text style={styles.tieToastTxt}>{t.party.tieXpToast}</Text>
                    </Animated.View>
                  )}
                </View>
              )}

              {/* ── Leaderboard + actions, once the reveal has settled ── */}
              {revealStage === "done" && (
                <>
                  {sortedParticipants.map((p, i) => {
                    const medal = i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : `#${i + 1}`;
                    const maxScore = sortedParticipants[0]?.score || 1;
                    const barPct = (p.score / maxScore) * 100;
                    const isYou = p.user_id === currentUser?.id;
                    const name = p.username ?? p.guest_name ?? "?";
                    return (
                      <View key={p.id} style={[styles.scoreRow, isYou && styles.scoreRowYou, i === 0 && styles.scoreRowFirst]}>
                        {i === 0 && <View style={styles.scoreRowGlow} />}
                        <Text style={styles.scoreMedal}>{medal}</Text>
                        <Avatar uri={p.avatar_url} label={name} size={30} />
                        <View style={styles.scoreBody}>
                          <View style={[styles.scoreNameRow, flexRow(isRtl)]}>
                            {p.user_id && !isYou ? (
                              <TouchableOpacity onPress={() => router.push(`/player/${p.user_id}`)} activeOpacity={0.7}>
                                <Text style={[styles.scoreName, styles.scoreNameLink]}>{name}</Text>
                              </TouchableOpacity>
                            ) : (
                              <Text style={styles.scoreName}>{name}</Text>
                            )}
                            {p.user_id === room?.host_id && <Text style={styles.scoreHostBadge}>👑</Text>}
                            {isYou && <Text style={styles.scoreYouBadge}>{t.common.ownTag}</Text>}
                            {currentUser && p.user_id && !isYou && (() => {
                              const uid = p.user_id as string;
                              const isFollowing = followingIds.has(uid);
                              return (
                                <TouchableOpacity
                                  style={[styles.miniFollowBtn, isFollowing && styles.miniFollowBtnOn]}
                                  onPress={() => handleToggleFollow(uid)}
                                  disabled={followBusyId === uid}
                                  activeOpacity={0.85}
                                >
                                  {followBusyId === uid ? (
                                    <ActivityIndicator size="small" color={isFollowing ? Colors.accent : "#fff"} />
                                  ) : (
                                    <Text style={[styles.miniFollowBtnTxt, isFollowing && styles.miniFollowBtnTxtOn]}>
                                      {isFollowing ? t.player.followingBtn : t.player.followBtn}
                                    </Text>
                                  )}
                                </TouchableOpacity>
                              );
                            })()}
                          </View>
                          <View style={[styles.scoreBarRow, flexRow(isRtl)]}>
                            <View style={[styles.scoreTrack, isRtl && { transform: [{ scaleX: -1 }] }]}>
                              <View style={[styles.scoreFill, {
                                width: `${barPct}%` as any,
                                backgroundColor: i === 0 ? Colors.amber : Colors.accent,
                              }]} />
                            </View>
                            <Text style={[styles.scorePoints, { color: i === 0 ? Colors.amber : Colors.sub }]}>
                              {p.score} XP
                            </Text>
                          </View>
                        </View>
                      </View>
                    );
                  })}

                  {/* Actions */}
                  <View style={styles.scoreActions}>
                    {room?.phase === "ended" ? (
                      <TouchableOpacity style={styles.leaveRoomBtn} onPress={handleLeave} activeOpacity={0.85}>
                        <Text style={styles.leaveRoomTxt}>{t.party.leaveLobby}</Text>
                      </TouchableOpacity>
                    ) : isHost ? (
                      <Animated.View style={{ transform: [{ scale: newRoundBtnAnim }], opacity: newRoundBtnAnim }}>
                        <TouchableOpacity style={styles.newRoundBtn} onPress={handleNewRound} activeOpacity={0.85}>
                          <Text style={styles.newRoundTxt}>👑 {t.party.continueBtn}</Text>
                        </TouchableOpacity>
                      </Animated.View>
                    ) : (
                      <Text style={[styles.waitingHint, isRtl && styles.rtl]}>{t.party.waitingForHost}</Text>
                    )}
                  </View>
                </>
              )}
            </View>
          )}

        </Animated.View>
      </ScrollView>

      {/* ── Countdown overlay: full screen, dark, 3-2-1 pulse ────── */}
      {revealStage === "countdown" && (
        <View style={styles.countdownOverlay} pointerEvents="none">
          <Animated.Text
            style={[
              styles.countdownNum,
              { opacity: countdownOpacity, transform: [{ scale: countdownScale }] },
            ]}
          >
            {countdownNum}
          </Animated.Text>
        </View>
      )}

      {/* ── Winner finale overlay: gold flash + confetti ─────────── */}
      {revealStage === "finale" && roundResult && !roundResult.isTie && (
        <View style={styles.finaleOverlay} pointerEvents="none">
          <Animated.View style={[styles.goldFlash, { opacity: goldFlashAnim }]} />
          {confettiRef.map((c) => (
            <Animated.View
              key={c.key}
              style={[
                styles.confettiPiece,
                {
                  left: `${c.left}%`,
                  backgroundColor: c.color,
                  opacity: c.driver.interpolate({ inputRange: [0, 0.85, 1], outputRange: [1, 1, 0] }),
                  transform: [
                    { translateY: c.driver.interpolate({ inputRange: [0, 1], outputRange: [-20, 640] }) },
                    { rotate: c.driver.interpolate({ inputRange: [0, 1], outputRange: ["0deg", `${c.spin}deg`] }) },
                  ],
                },
              ]}
            />
          ))}
        </View>
      )}
    </KeyboardAvoidingView>
  );
}

// ── Styles ─────────────────────────────────────────────────────
const styles = StyleSheet.create({
  root:    { flex: 1, backgroundColor: Colors.bg },
  content: { paddingHorizontal: Spacing.md, paddingBottom: 120 },

  topBar:   { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: Spacing.md },
  wordmark: { fontSize: 18, fontWeight: "800", color: Colors.text, letterSpacing: -0.3, flex: 1 },
  topRight: { flexDirection: "row", alignItems: "center", gap: Spacing.sm },
  langPill: { flexDirection: "row", backgroundColor: Colors.surface, borderRadius: BorderRadius.full, borderWidth: 1, borderColor: Colors.border, padding: 3, gap: 2 },
  langBtn:  { paddingHorizontal: 10, paddingVertical: 4, borderRadius: BorderRadius.full },
  langBtnOn:{ backgroundColor: Colors.accent },
  langTxt:  { ...Typography.label, color: Colors.muted, fontWeight: "700" },
  langTxtOn:{ color: "#fff" },
  leaveBtn: { backgroundColor: Colors.surface, borderRadius: BorderRadius.full, width: 32, height: 32, justifyContent: "center", alignItems: "center", borderWidth: 1, borderColor: Colors.border },
  leaveTxt: { ...Typography.label, color: Colors.muted, fontWeight: "700" },

  hostNextBtn: { alignSelf: "flex-end", flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: Colors.accentDim, borderWidth: 1, borderColor: Colors.accent + "55", borderRadius: BorderRadius.full, paddingHorizontal: 14, paddingVertical: 8, marginBottom: Spacing.md },
  hostNextBtnTxt: { ...Typography.caption, fontWeight: "700", color: Colors.accent },

  entryWrap:  { paddingTop: Spacing.lg },
  entryTitle: { fontSize: 28, fontWeight: "800", color: Colors.text, letterSpacing: -0.5, marginBottom: Spacing.xs },
  entrySub:   { ...Typography.body, color: Colors.muted, marginBottom: Spacing.xl },
  createBtn:  { flexDirection: "row", alignItems: "center", gap: Spacing.md, backgroundColor: Colors.accent, borderRadius: BorderRadius.xl, padding: Spacing.lg, marginBottom: Spacing.lg, shadowColor: Colors.accent, shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.4, shadowRadius: 16, elevation: 8 },
  createBtnEmoji: { fontSize: 32 },
  createBtnTitle: { ...Typography.h2, color: "#fff" },
  createBtnSub:   { ...Typography.caption, color: "rgba(255,255,255,0.65)" },
  dividerRow:  { flexDirection: "row", alignItems: "center", gap: Spacing.sm, marginBottom: Spacing.lg },
  dividerLine: { flex: 1, height: 1, backgroundColor: Colors.border },
  dividerTxt:  { ...Typography.caption, color: Colors.muted },
  joinRow:     { flexDirection: "row", gap: Spacing.sm },
  codeInput:   { flex: 1, backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, borderWidth: 1, borderColor: Colors.border, paddingHorizontal: Spacing.md, paddingVertical: 14, ...Typography.h2, color: Colors.text, letterSpacing: 4 },
  joinBtn:     { backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, paddingHorizontal: Spacing.md, justifyContent: "center", borderWidth: 1, borderColor: Colors.accent },
  joinBtnOff:  { borderColor: Colors.border, opacity: 0.5 },
  joinBtnTxt:  { ...Typography.button, color: Colors.accent },

  codeCard:       { backgroundColor: Colors.surface, borderRadius: BorderRadius.xl, padding: Spacing.xl, alignItems: "center", borderWidth: 1, borderColor: Colors.border, marginBottom: Spacing.lg, gap: Spacing.sm },
  codeCardLabel:  { ...Typography.label, color: Colors.muted, textTransform: "uppercase", letterSpacing: 1.5 },
  codeCardCode:   { fontSize: 40, fontWeight: "900", color: Colors.text, letterSpacing: 8 },
  codeCardHint:   { ...Typography.caption, color: Colors.muted, textAlign: "center" },
  sectionLabel:   { ...Typography.label, color: Colors.muted, textTransform: "uppercase", letterSpacing: 1.2, marginBottom: Spacing.sm },
  playersGrid:    { flexDirection: "row", flexWrap: "wrap", gap: Spacing.sm, marginBottom: Spacing.lg },
  playerChip:     { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: Colors.surface, borderRadius: BorderRadius.full, paddingHorizontal: 12, paddingVertical: 8, borderWidth: 1, borderColor: Colors.border },
  playerChipYou:  { borderColor: Colors.accent, backgroundColor: Colors.accentDim },
  playerName:     { ...Typography.body, color: Colors.text, fontWeight: "600" },
  hostBadge:      { fontSize: 14 },
  startBtn:       { backgroundColor: Colors.accent, borderRadius: BorderRadius.lg, paddingVertical: 16, alignItems: "center", marginBottom: Spacing.sm, shadowColor: Colors.accent, shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.4, shadowRadius: 16, elevation: 8 },
  startBtnTxt:    { ...Typography.button, color: "#fff", fontSize: 17 },
  hint:           { ...Typography.caption, color: Colors.muted, textAlign: "center" },

  questionCard: { backgroundColor: Colors.surface, borderRadius: BorderRadius.xl, padding: Spacing.lg, marginBottom: Spacing.lg, borderWidth: 1, borderColor: Colors.border, overflow: "hidden" },
  accentBar:    { position: "absolute", top: 0, left: 0, right: 0, height: 3, backgroundColor: Colors.accent },
  qLabel:       { ...Typography.label, color: Colors.accent, textTransform: "uppercase", letterSpacing: 1.5, marginBottom: Spacing.sm, marginTop: 2 },
  qText:        { fontSize: 20, fontWeight: "700", color: Colors.text, lineHeight: 28 },

  styleGrid:     { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: Spacing.md },
  styleCard:     { width: "47.5%", backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, paddingVertical: 12, paddingHorizontal: 12, alignItems: "center", borderWidth: 1, borderColor: Colors.border, gap: 4 },
  styleIconWrap: { width: 36, height: 36, borderRadius: BorderRadius.full, justifyContent: "center", alignItems: "center" },
  styleIcon:     { fontSize: 20 },
  styleCardLabel:{ ...Typography.body, fontWeight: "700" },

  timerRow:   { flexDirection: "row", alignItems: "center", gap: Spacing.sm, marginBottom: Spacing.md },
  timerTrack: { flex: 1, height: 10, backgroundColor: Colors.border, borderRadius: BorderRadius.full, overflow: "hidden" },
  timerFill:  { height: "100%", borderRadius: BorderRadius.full },
  timerNum:   { fontSize: 16, fontWeight: "900", minWidth: 36, textAlign: "right" },

  activeBadge:      { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: BorderRadius.full, paddingHorizontal: 14, paddingVertical: 6, borderWidth: 1, marginBottom: Spacing.md, alignSelf: "flex-start" },
  activeBadgeEmoji: { fontSize: 16 },
  activeBadgeTxt:   { ...Typography.body, fontWeight: "600" },

  inputWrap:    { backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, borderWidth: 1, borderColor: Colors.border, padding: Spacing.md, marginBottom: Spacing.sm },
  input:        { ...Typography.body, color: Colors.text, minHeight: 80, textAlignVertical: "top" },
  charCount:    { ...Typography.caption, color: Colors.muted, textAlign: "right", marginTop: 6 },
  submitBtn:    { backgroundColor: Colors.accent, borderRadius: BorderRadius.lg, paddingVertical: 15, alignItems: "center", marginBottom: Spacing.lg, shadowColor: Colors.accent, shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.35, shadowRadius: 14, elevation: 6 },
  submitBtnOff: { opacity: 0.35, shadowOpacity: 0 },
  submitTxt:    { ...Typography.button, color: "#fff", fontSize: 16 },

  answerCard:      { backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, padding: Spacing.md, marginBottom: Spacing.sm, borderWidth: 1, borderColor: Colors.border, gap: Spacing.sm },
  answerCardOwn:   { borderColor: Colors.accent, backgroundColor: "rgba(109,40,217,0.08)" },
  answerCardVoted: { borderColor: "#BE185D", backgroundColor: "rgba(190,24,93,0.07)" },
  answerTop:       { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  playerRow:       { flexDirection: "row", alignItems: "center", gap: 6, flex: 1 },
  answerAvatar:    { fontSize: 18 },
  answerPlayerName:{ ...Typography.caption, color: Colors.sub, fontWeight: "600", marginRight: 4 },
  styleBadge:      { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: BorderRadius.full, paddingHorizontal: 8, paddingVertical: 3 },
  styleBadgeEmoji: { fontSize: 12 },
  styleBadgeTxt:   { ...Typography.caption, fontWeight: "600" },
  ownTag:             { ...Typography.caption, color: Colors.accent, fontWeight: "700" },
  answerPlayerNameAnon: { color: Colors.muted, fontStyle: "italic" },
  voteHint:           { ...Typography.caption, color: Colors.muted },
  answerTxt:       { ...Typography.body, color: Colors.text, lineHeight: 22 },
  voteCountRow:    { alignItems: "center", gap: Spacing.sm, marginTop: 2 },
  voteCountTxt:    { ...Typography.caption, color: Colors.sub, fontWeight: "700" },
  votedMark:       { ...Typography.caption, color: "#BE185D", fontWeight: "600" },
  waitingHint:     { ...Typography.caption, color: Colors.muted, textAlign: "center", marginTop: Spacing.sm },

  winnerCardWrap: { borderRadius: BorderRadius.xl, overflow: "hidden" },
  winnerCard:   { backgroundColor: Colors.surface, borderRadius: BorderRadius.xl, padding: Spacing.lg, borderWidth: 1, borderColor: Colors.amber, gap: 6 },
  winnerCardMine: { backgroundColor: "rgba(217,119,6,0.1)" },
  winnerCardTie: { borderColor: "#C0C0C0", borderWidth: 2 },
  winnerCardGlow: {
    borderWidth: 2, shadowColor: Colors.amber, shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.6, shadowRadius: 16, elevation: 10,
  },
  winnerLabel:  { ...Typography.label, color: Colors.amber, textTransform: "uppercase", letterSpacing: 1 },
  winnerTxt:    { fontSize: 17, fontWeight: "700", color: Colors.text, lineHeight: 24 },
  winnerVotes:  { ...Typography.caption, color: Colors.amber, fontWeight: "700" },
  trophyEmoji:  { fontSize: 40, alignSelf: "center", marginBottom: 2 },
  xpFlyTxt:     { position: "absolute", top: -8, right: Spacing.lg, fontSize: 18, fontWeight: "900", color: Colors.amber },
  shimmerSweep: {
    position: "absolute", top: 0, bottom: 0, width: 90,
    backgroundColor: "rgba(255,255,255,0.35)", transform: [{ skewX: "-20deg" }],
  },

  tieBanner:      { alignItems: "center", backgroundColor: "rgba(192,192,192,0.15)", borderWidth: 1, borderColor: "#C0C0C0", borderRadius: BorderRadius.lg, paddingVertical: Spacing.md, gap: 2 },
  tieBannerTitle: { fontSize: 18, fontWeight: "800", color: Colors.text },
  tieBannerMsg:   { ...Typography.caption, color: Colors.sub, fontWeight: "600" },
  waveTextRow:    { flexDirection: "row" },
  tieToast: {
    alignSelf: "center", backgroundColor: Colors.surfaceHigh, borderWidth: 1, borderColor: "#C0C0C0",
    borderRadius: BorderRadius.full, paddingHorizontal: Spacing.lg, paddingVertical: 8, marginTop: 4,
  },
  tieToastTxt: { ...Typography.body, color: Colors.text, fontWeight: "700" },

  rankCard: { backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, padding: Spacing.md, borderWidth: 1, borderColor: Colors.border, gap: Spacing.sm },
  rankTop:  { alignItems: "center", justifyContent: "space-between" },
  rankBadge: { fontSize: 15, fontWeight: "900", color: Colors.muted },
  rankTxt:   { ...Typography.body, color: Colors.text, lineHeight: 22 },
  rankBarRow:   { alignItems: "center", gap: Spacing.sm },
  rankBarTrack: { flex: 1, height: 6, backgroundColor: Colors.border, borderRadius: BorderRadius.full, overflow: "hidden" },
  rankBarFill:  { height: "100%", borderRadius: BorderRadius.full, backgroundColor: Colors.accent },
  rankVotesTxt: { ...Typography.caption, color: Colors.sub, fontWeight: "700", minWidth: 40, textAlign: "right" },

  countdownOverlay: {
    ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(10,6,20,0.92)",
    justifyContent: "center", alignItems: "center", zIndex: 50,
  },
  countdownNum: { fontSize: 140, fontWeight: "900", color: Colors.accent },

  finaleOverlay: { ...StyleSheet.absoluteFillObject, zIndex: 50 },
  goldFlash: { ...StyleSheet.absoluteFillObject, backgroundColor: Colors.amber },
  confettiPiece: { position: "absolute", top: 0, width: 10, height: 14, borderRadius: 2 },

  scoreRow:      { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, padding: Spacing.md, marginBottom: Spacing.sm, borderWidth: 1, borderColor: Colors.border, overflow: "hidden" },
  scoreRowYou:   { borderColor: Colors.accent, backgroundColor: "rgba(109,40,217,0.08)" },
  scoreRowFirst: { borderColor: Colors.amber },
  scoreRowGlow:  { position: "absolute", top: 0, left: 0, right: 0, height: 2, backgroundColor: Colors.amber },
  scoreMedal:    { fontSize: 20, width: 28 },
  scoreBody:     { flex: 1 },
  scoreNameRow:  { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 4 },
  scoreName:     { ...Typography.body, color: Colors.text, fontWeight: "700" },
  scoreNameLink: { textDecorationLine: "underline" },
  scoreHostBadge:{ fontSize: 13 },
  scoreYouBadge: { ...Typography.caption, color: Colors.accent, fontWeight: "700", backgroundColor: Colors.accentDim, paddingHorizontal: 6, paddingVertical: 1, borderRadius: BorderRadius.full },
  miniFollowBtn: {
    minWidth: 74, alignItems: "center", justifyContent: "center",
    backgroundColor: Colors.accent, borderRadius: BorderRadius.full,
    paddingHorizontal: 10, paddingVertical: 4,
  },
  miniFollowBtnOn: { backgroundColor: Colors.surfaceHigh, borderWidth: 1, borderColor: Colors.accent + "55" },
  miniFollowBtnTxt: { fontSize: 11, fontWeight: "700", color: "#fff" },
  miniFollowBtnTxtOn: { color: Colors.accent },
  scoreBarRow:   { flexDirection: "row", alignItems: "center", gap: Spacing.sm },
  scoreTrack:    { flex: 1, height: 5, backgroundColor: Colors.border, borderRadius: BorderRadius.full, overflow: "hidden" },
  scoreFill:     { height: "100%", borderRadius: BorderRadius.full },
  scorePoints:   { ...Typography.caption, fontWeight: "700", minWidth: 50, textAlign: "right" },
  scoreActions:  { marginTop: Spacing.xl, borderTopWidth: 1, borderTopColor: Colors.border, paddingTop: Spacing.lg, gap: Spacing.sm },
  newRoundBtn:   { backgroundColor: Colors.accent, borderRadius: BorderRadius.lg, paddingVertical: 16, alignItems: "center", shadowColor: Colors.accent, shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.4, shadowRadius: 16, elevation: 8 },
  newRoundTxt:   { ...Typography.button, color: "#fff", fontSize: 17 },
  leaveRoomBtn:  { backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, paddingVertical: 14, alignItems: "center", borderWidth: 1, borderColor: Colors.border },
  leaveRoomTxt:  { ...Typography.button, color: Colors.muted },

  rtl: { textAlign: "right", writingDirection: "rtl" },
});
```

---

## supabase/functions/room-actions/index.ts (complete)

```typescript
// supabase/functions/room-actions/index.ts
// Handles: create room, start game, join room, close round
//
// Fixed two bugs in this pass (see supabase/sql/party_rooms.sql for the
// schema side of this fix):
//   - `supabase.rpc(...)` was being passed directly as a column value in
//     `.update({ score: supabase.rpc("increment", {x:1}) })` — that's a
//     PostgrestFilterBuilder object, not a number, so it never incremented
//     anything; it just serialized garbage into the column. Replaced with
//     plain read-modify-write against the already-fetched values.
//   - No "start_game" action existed, so nothing ever moved a room out of
//     'lobby' — added below, host-only like close_round.
//   - close_round's winner query was `.order(vote_count desc).limit(1)
//     .single()` — on a tie this silently picked whichever tied row the
//     DB happened to return first and declared it the sole winner. Now
//     fetches every answer and treats all rows matching the max vote
//     count as winners; a sole winner gets 100 XP, a tie splits it to 50
//     XP each (matches the client's "+50 XP alle" tie-reveal toast).
//   - Question selection (create_room and close_round's next-question
//     pick) used `order by play_count asc limit 1` — deterministic
//     (always the least-played question), not random, and only filtered
//     by tier. Both now call get_random_question() (see
//     supabase/sql/random_question_rpc.sql), matching the same
//     category='debate' OR tier='standard' random pick the Home screen
//     uses, and excluding rooms.used_question_ids so a room never repeats
//     a question across its own rounds.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return new Response("Method not allowed", { status: 405, headers: corsHeaders });
  }

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
  );

  // Auth
  const jwt = req.headers.get("Authorization")?.replace("Bearer ", "");
  const { data: { user }, error: authError } = await supabase.auth.getUser(jwt!);
  if (authError || !user) return new Response("Unauthorized", { status: 401, headers: corsHeaders });

  const { action, payload } = await req.json();

  switch (action) {
    // ── CREATE ROOM ────────────────────────────────────────
    case "create_room": {
      const { tier, mode, total_rounds, is_live_event, creator_handle } = payload;

      // Generate unique code
      let code: string;
      let attempts = 0;
      do {
        const { data } = await supabase.rpc("generate_room_code");
        code = data;
        const { data: existing } = await supabase
          .from("rooms")
          .select("id")
          .eq("code", code)
          .eq("is_active", true)
          .single();
        if (!existing) break;
        attempts++;
      } while (attempts < 5);

      // Random starting question (category='debate' OR tier='standard') —
      // the room-level `tier` param no longer narrows this pick; it still
      // gets stored on the room row for other uses.
      const { data: firstQuestions, error: questionError } = await supabase.rpc("get_random_question", { exclude_ids: [] });
      if (questionError) console.error("get_random_question failed:", questionError);
      const question = firstQuestions?.[0] ?? null;

      const { data: room, error } = await supabase
        .from("rooms")
        .insert({
          code,
          host_id: user.id,
          question_id: question?.id,
          used_question_ids: question ? [question.id] : [],
          mode,
          tier,
          total_rounds: total_rounds ?? 5,
          is_live_event: is_live_event ?? false,
          creator_handle: creator_handle ?? null,
        })
        .select()
        .single();

      if (error) {
        return new Response(JSON.stringify({ error }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Auto-join host
      await supabase.from("room_participants").insert({
        room_id: room.id,
        user_id: user.id,
        is_ready: true,
      });

      return new Response(JSON.stringify({ room }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ── JOIN ROOM ──────────────────────────────────────────
    case "join_room": {
      const { code, guest_name } = payload;

      const { data: room } = await supabase
        .from("rooms")
        .select("*")
        .eq("code", code.toUpperCase())
        .eq("is_active", true)
        .single();

      if (!room) {
        return new Response(JSON.stringify({ error: "Room not found or expired" }), {
          status: 404,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Check capacity
      const { count } = await supabase
        .from("room_participants")
        .select("id", { count: "exact" })
        .eq("room_id", room.id);

      if ((count ?? 0) >= room.max_players) {
        return new Response(JSON.stringify({ error: "Room is full" }), {
          status: 409,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { error } = await supabase.from("room_participants").upsert({
        room_id: room.id,
        user_id: user.id,
        guest_name: guest_name ?? null,
      });

      if (error) {
        return new Response(JSON.stringify({ error }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      return new Response(JSON.stringify({ room }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ── START GAME (host only) ─────────────────────────────
    case "start_game": {
      const { room_id } = payload;

      const { data: room } = await supabase
        .from("rooms")
        .select("host_id, phase")
        .eq("id", room_id)
        .single();

      if (room?.host_id !== user.id) {
        return new Response("Forbidden", { status: 403, headers: corsHeaders });
      }
      if (room.phase !== "lobby") {
        return new Response(JSON.stringify({ error: "Game already started" }), {
          status: 409,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { data: updated, error } = await supabase
        .from("rooms")
        .update({ phase: "playing" })
        .eq("id", room_id)
        .select()
        .single();

      if (error) {
        return new Response(JSON.stringify({ error }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      return new Response(JSON.stringify({ room: updated }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ── CLOSE VOTING (host only) ───────────────────────────
    case "close_round": {
      const { room_id } = payload;

      // Verify host
      const { data: room } = await supabase
        .from("rooms")
        .select("host_id, question_id, round_number, total_rounds, used_question_ids")
        .eq("id", room_id)
        .single();

      if (room?.host_id !== user.id) {
        return new Response("Forbidden", { status: 403, headers: corsHeaders });
      }

      // Find winner(s) — every answer tied for the most votes, not just
      // whichever row `.limit(1).single()` happened to return first. That
      // was the previous bug: a 2-way (or more) tie silently declared an
      // arbitrary "winner" instead of being recognized as a tie at all.
      const { data: roundAnswers } = await supabase
        .from("answers")
        .select("id, user_id, vote_count")
        .eq("room_id", room_id)
        .eq("question_id", room.question_id)
        .order("vote_count", { ascending: false });

      const maxVotes = roundAnswers?.[0]?.vote_count ?? 0;
      const winners = maxVotes > 0 ? (roundAnswers ?? []).filter((a) => a.vote_count === maxVotes) : [];
      const isTie = winners.length > 1;
      // Sole winner gets the full 100 XP; a tie splits it to 50 XP each
      // (matches the "+50 XP alle" tie toast in the client's results
      // reveal) — each tied player is still credited a full win, though.
      const xpPerWinner = isTie ? 50 : 100;

      if (winners.length > 0) {
        // Mark winners
        await supabase
          .from("answers")
          .update({ is_winner: true, xp_earned: xpPerWinner })
          .in("id", winners.map((w) => w.id));

        for (const winner of winners) {
          if (!winner.user_id) continue;

          await supabase.rpc("award_xp", {
            p_user_id: winner.user_id,
            p_xp: xpPerWinner,
          });

          // Read-modify-write, not `supabase.rpc(...)` passed as a column
          // value (that's a builder object, not a number; it never
          // actually incremented).
          const { data: winnerUser } = await supabase
            .from("users")
            .select("total_wins")
            .eq("id", winner.user_id)
            .single();
          if (winnerUser) {
            await supabase
              .from("users")
              .update({ total_wins: (winnerUser.total_wins ?? 0) + 1 })
              .eq("id", winner.user_id);
          }

          const { data: winnerParticipant } = await supabase
            .from("room_participants")
            .select("score")
            .eq("room_id", room_id)
            .eq("user_id", winner.user_id)
            .single();
          if (winnerParticipant) {
            await supabase
              .from("room_participants")
              .update({ score: (winnerParticipant.score ?? 0) + xpPerWinner })
              .eq("room_id", room_id)
              .eq("user_id", winner.user_id);
          }
        }
      }

      // Advance round or end game
      const isLastRound = room.round_number >= room.total_rounds;

      if (isLastRound) {
        await supabase
          .from("rooms")
          .update({ is_active: false, phase: "ended" })
          .eq("id", room_id);
      } else {
        // Random next question, excluding everything already asked in
        // this room so far this game.
        const usedIds: string[] = room.used_question_ids ?? [];
        const { data: nextQuestions, error: nextQuestionError } = await supabase.rpc("get_random_question", { exclude_ids: usedIds });
        if (nextQuestionError) console.error("get_random_question failed:", nextQuestionError);
        const nextQ = nextQuestions?.[0] ?? null;

        await supabase
          .from("rooms")
          .update({
            round_number: room.round_number + 1,
            question_id: nextQ?.id,
            used_question_ids: nextQ ? [...usedIds, nextQ.id] : usedIds,
          })
          .eq("id", room_id);
      }

      return new Response(
        JSON.stringify({ winners, is_tie: isTie, game_over: isLastRound }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    default:
      return new Response(JSON.stringify({ error: "Unknown action" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
  }
});
```
