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
  Alert,
  ActivityIndicator,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import * as Haptics from "expo-haptics";
import { safeImpact, safeNotification } from "../../../lib/haptics";
import { playSound } from "../../../lib/sound";
import { Colors, Spacing, Typography, BorderRadius, CoupleColors } from "../../../constants/design";
import { useLangStore, useAuthStore, useRoomStore, useGameStore, type Room } from "../../../store";
import { rooms as roomsApi, answers as answersApi, questions as questionsApi } from "../../../lib/supabase";
import { translations, LANGS, type Lang } from "../../../lib/i18n";
import { flexRow } from "../../../lib/rtl";
import { Avatar } from "../../../components/Avatar";
import { COUPLE_LEVELS, coupleLevelIndexForRound, COUPLE_TOTAL_ROUNDS } from "../../../lib/couple";

type Phase = "entry" | "lobby" | "levelup" | "answering" | "revealing" | "ended";

const ANSWER_TIME = 45;
const HEART_COUNT = 6;
const LEVEL_EMOJI = ["💜", "🔥", "💫", "🌙"];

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

export default function CoupleScreen() {
  const insets = useSafeAreaInsets();
  const { lang, setLang } = useLangStore();
  const t = translations[lang];
  const currentUser = useAuthStore((s) => s.user);

  const { room, participants, isHost, setRoom, setIsHost, setChannel, leaveRoom } = useRoomStore();
  const { answers, setAnswers } = useGameStore();

  const [phase, setPhase] = useState<Phase>("entry");
  const [joinInput, setJoinInput] = useState("");
  const [guestName, setGuestName] = useState("");
  const [busy, setBusy] = useState(false);
  const [input, setInput] = useState("");
  const [timeLeft, setTimeLeft] = useState(ANSWER_TIME);
  const [questionText, setQuestionText] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [iTapped, setITapped] = useState(false);
  const [partnerTapped, setPartnerTapped] = useState(false);
  const [matched, setMatched] = useState(false);
  const [levelUpIndex, setLevelUpIndex] = useState(0);

  const mySubmittedAnswerId = useRef<string | null>(null);
  const lastRoundNumberRef = useRef<number | null>(null);
  const lastLevelIndexRef = useRef<number | null>(null);
  const autoStartedRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const fadeAnim = useRef(new Animated.Value(1)).current;
  const heartAnims = useRef(Array.from({ length: HEART_COUNT }, () => new Animated.Value(0))).current;
  const matchPulse = useRef(new Animated.Value(0)).current;
  const matchToastAnim = useRef(new Animated.Value(0)).current;

  const isRtl = lang === "AR";

  // Unmount only — leaveRoom() (the explicit "Leave" action) also clears
  // room/participants state, which we don't want here.
  useEffect(() => () => {
    stopTimer();
    useRoomStore.getState().channel?.unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Question text for the room's current question_id ──────────
  useEffect(() => {
    let cancelled = false;
    if (!room?.question_id) { setQuestionText(""); return; }
    (async () => {
      try {
        const q = await questionsApi.getById(room.question_id!);
        if (cancelled) return;
        const text = !q ? null : lang === "AR" ? q.text_ar : lang === "EN" ? (q.text_en ?? q.text_de) : q.text_de;
        setQuestionText(text ?? "");
      } catch {
        if (!cancelled) setQuestionText("");
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room?.question_id, lang]);

  // ── Auto-start once both partners are in the lobby — a couple room
  // never needs a manual "Start" tap since capacity is always exactly 2.
  useEffect(() => {
    if (isHost && room?.phase === "lobby" && participants.length >= 2 && !autoStartedRef.current) {
      autoStartedRef.current = true;
      roomsApi.startGame(room.id).catch(() => { autoStartedRef.current = false; });
    }
  }, [isHost, room?.phase, room?.id, participants.length]);

  // ── Lobby -> playing: first entry into round 1, no level-up screen ──
  useEffect(() => {
    if (room?.phase === "playing" && phase === "lobby") {
      lastRoundNumberRef.current = room.round_number;
      lastLevelIndexRef.current = coupleLevelIndexForRound(room.round_number);
      beginAnswering();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room?.phase, phase]);

  // ── Round advanced (either partner tapped "Weiter") or game ended ──
  useEffect(() => {
    if (!room || phase === "entry" || phase === "lobby") return;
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
    if (phase === "answering" && submitted && answers.length >= 2) {
      stopTimer();
      setPhase("revealing");
      refetchCoupleLoveState();
      startHeartLoop();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, submitted, answers.length]);

  useEffect(() => {
    if (!matched) return;
    matchToastAnim.setValue(0);
    matchPulse.setValue(0);
    Animated.sequence([
      Animated.timing(matchToastAnim, { toValue: 1, duration: 250, useNativeDriver: true }),
      Animated.delay(2200),
      Animated.timing(matchToastAnim, { toValue: 0, duration: 400, useNativeDriver: true }),
    ]).start();
    Animated.spring(matchPulse, { toValue: 1, useNativeDriver: true, speed: 10, bounciness: 12 }).start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matched]);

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
    setITapped(false);
    setPartnerTapped(false);
    setMatched(false);
    setAnswers([]);
    setPhase("answering");
    startTimer();
  };

  const refetchCoupleLoveState = async () => {
    const currentRoom = useRoomStore.getState().room;
    if (!currentRoom?.question_id || !currentUser) return;
    try {
      const row = await roomsApi.getCoupleLove(currentRoom.id, currentRoom.question_id);
      const ids = row?.loved_user_ids ?? [];
      setITapped(ids.includes(currentUser.id));
      setPartnerTapped(ids.some((id) => id !== currentUser.id));
      setMatched(ids.length >= 2);
    } catch {
      // Best-effort — the tap button's own response is still authoritative.
    }
  };

  // ── Room actions ─────────────────────────────────────────────
  const enterRoom = (roomRow: Room, host: boolean) => {
    setRoom(roomRow);
    setIsHost(host);
    lastRoundNumberRef.current = roomRow.round_number;
    lastLevelIndexRef.current = coupleLevelIndexForRound(roomRow.round_number);
    refetchParticipants();

    const channel = roomsApi.subscribeToRoom(roomRow.id, {
      onParticipantJoin: refetchParticipants,
      onParticipantUpdate: refetchParticipants,
      onAnswerNew: refetchAnswers,
      onRoomUpdate: (payload: any) => useRoomStore.getState().setRoom(payload.new as Room),
      onCoupleLoveUpdate: refetchCoupleLoveState,
    });
    setChannel(channel);

    if (roomRow.phase === "playing") {
      beginAnswering();
    } else if (roomRow.phase === "ended") {
      setPhase("ended");
    } else {
      setPhase("lobby");
    }
  };

  const handleCreate = async () => {
    if (!currentUser) {
      Alert.alert(t.couple.notLoggedInTitle, t.couple.notLoggedInMsg);
      return;
    }
    if (busy) return;
    setBusy(true);
    try {
      const roomRow = await roomsApi.create({ tier: "standard", mode: "couple", max_players: 2 });
      enterRoom(roomRow as Room, true);
    } catch {
      Alert.alert(t.couple.createFailedTitle, t.couple.createFailedMsg);
    } finally {
      setBusy(false);
    }
  };

  const handleJoin = async () => {
    const code = joinInput.trim().toUpperCase();
    const trimmedGuestName = guestName.trim();
    if (code.length < 6) {
      Alert.alert(t.couple.invalidCodeTitle, t.couple.invalidCodeMsg);
      return;
    }
    if (!currentUser && !trimmedGuestName) return;
    if (busy) return;
    setBusy(true);
    try {
      const roomRow = await roomsApi.join(code, currentUser ? undefined : trimmedGuestName);
      enterRoom(roomRow as Room, roomRow.host_id === currentUser?.id);
    } catch {
      Alert.alert(t.couple.invalidCodeTitle, t.couple.invalidCodeMsg);
    } finally {
      setBusy(false);
    }
  };

  const handleLeave = () => {
    stopTimer();
    leaveRoom();
    setPhase("entry");
    setJoinInput("");
    setGuestName("");
    setInput("");
  };

  const submitAnswer = async () => {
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
        language: lang.toLowerCase(),
        room_id: currentRoom.id,
        guest_name: currentUser ? undefined : guestName.trim() || undefined,
      });
      mySubmittedAnswerId.current = real.id;
      setSubmitted(true);
      await refetchAnswers();
    } catch {
      Alert.alert(t.couple.createFailedTitle, t.couple.createFailedMsg);
    } finally {
      setBusy(false);
    }
  };

  const handleLoveTap = async (answerId: string) => {
    if (!currentUser || !room || iTapped || busy) return;
    safeImpact(Haptics.ImpactFeedbackStyle.Light);
    setITapped(true);
    try {
      const res = await roomsApi.coupleReveal(room.id, answerId);
      if (res.matched) {
        setMatched(true);
        safeNotification(Haptics.NotificationFeedbackType.Success);
        playSound("win");
      }
    } catch {
      setITapped(false);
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

  const switchLang = (l: Lang) => {
    if (l === lang) return;
    Animated.sequence([
      Animated.timing(fadeAnim, { toValue: 0, duration: 100, useNativeDriver: true }),
      Animated.timing(fadeAnim, { toValue: 1, duration: 200, useNativeDriver: true }),
    ]).start();
    setLang(l);
  };

  const levelIndex = room ? coupleLevelIndexForRound(room.round_number) : 0;
  const myAnswer = answers.find((a) => a.id === mySubmittedAnswerId.current);
  const partnerAnswer = answers.find((a) => a.id !== mySubmittedAnswerId.current);
  const partnerHasAnswered = !myAnswer && answers.length >= 1;
  const timerColor = timeLeft <= 10 ? Colors.red : CoupleColors.to;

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
            {phase === "entry" || !room ? t.couple.entryTitle : `${t.couple.entryTitle}  ·  ${room.code}`}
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

        {/* Level dots — visible for the whole game once past the lobby */}
        {phase !== "entry" && phase !== "lobby" && (
          <View style={[styles.levelDotsRow, flexRow(isRtl)]}>
            {COUPLE_LEVELS.map((_, i) => (
              <View key={i} style={[styles.levelDot, i <= levelIndex && styles.levelDotOn]} />
            ))}
          </View>
        )}

        <Animated.View style={{ opacity: fadeAnim }}>

          {/* ══════════════ ENTRY ══════════════ */}
          {phase === "entry" && (
            <View style={styles.entryWrap}>
              <Text style={styles.entryEmoji}>💜</Text>
              <Text style={[styles.entryTitle, isRtl && styles.rtl]}>{t.couple.cardTitle}</Text>
              <Text style={[styles.entrySub, isRtl && styles.rtl]}>{t.couple.entrySub}</Text>

              <TouchableOpacity onPress={handleCreate} activeOpacity={0.85} disabled={busy}>
                <LinearGradient
                  colors={[CoupleColors.from, CoupleColors.to]}
                  start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
                  style={styles.createBtn}
                >
                  {busy ? <ActivityIndicator color="#fff" /> : (
                    <>
                      <Text style={styles.createBtnEmoji}>💌</Text>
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
                  style={[styles.codeInput, isRtl && styles.rtl]}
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
                  onPress={handleJoin}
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
                colors={[CoupleColors.from, CoupleColors.to]}
                start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
                style={styles.codeCard}
              >
                <Text style={styles.codeCardLabel}>{t.couple.roomCodeLabel}</Text>
                <Text style={styles.codeCardCode}>{room.code}</Text>
                <Text style={styles.codeCardHint}>{t.couple.shareCode}</Text>
              </LinearGradient>

              <View style={styles.playersGrid}>
                {participants.map((p) => (
                  <View key={p.id} style={[styles.playerChip, flexRow(isRtl), p.user_id === currentUser?.id && styles.playerChipYou]}>
                    <Avatar uri={p.avatar_url} label={p.username ?? p.guest_name ?? "?"} size={26} />
                    <Text style={styles.playerName}>{p.username ?? p.guest_name ?? "?"}</Text>
                  </View>
                ))}
              </View>

              {participants.length < 2 && (
                <View style={styles.waitingCard}>
                  <ActivityIndicator color={CoupleColors.to} />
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
              <Text style={[styles.roundLabel, isRtl && styles.rtl]}>
                {t.couple.roundLabel(room.round_number, room.total_rounds ?? COUPLE_TOTAL_ROUNDS)}
              </Text>
              <Text style={[styles.questionTxt, isRtl && styles.rtl]}>{questionText}</Text>

              {!submitted ? (
                <>
                  <Text style={[styles.timerTxt, { color: timerColor }]}>{timeLeft}s</Text>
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
                      colors={[CoupleColors.from, CoupleColors.to]}
                      start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
                      style={[styles.submitBtn, (!input.trim() || busy) && styles.submitBtnOff]}
                    >
                      {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.submitBtnTxt}>{t.couple.submit}</Text>}
                    </LinearGradient>
                  </TouchableOpacity>
                </>
              ) : (
                <View style={styles.waitingCard}>
                  <ActivityIndicator color={CoupleColors.to} />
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
                  {matched ? "💞" : "🤍"}
                </Animated.Text>

                <View style={styles.revealCard}>
                  <Text style={styles.revealCardLabel}>{t.couple.partnerAnswer}</Text>
                  <Text style={[styles.revealCardTxt, isRtl && styles.rtl]}>{partnerAnswer?.text ?? ""}</Text>
                  {currentUser && partnerAnswer && (
                    <TouchableOpacity
                      onPress={() => handleLoveTap(partnerAnswer.id)}
                      disabled={iTapped}
                      style={[styles.matchBtn, iTapped && styles.matchBtnOff]}
                      activeOpacity={0.8}
                    >
                      <Text style={styles.matchBtnTxt}>{t.couple.matchButton}</Text>
                    </TouchableOpacity>
                  )}
                  {partnerTapped && !matched && (
                    <Text style={styles.partnerTappedHint}>💜</Text>
                  )}
                </View>
              </View>

              <Animated.View
                pointerEvents="none"
                style={[styles.matchToast, { opacity: matchToastAnim, transform: [{ translateY: matchToastAnim.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }] }]}
              >
                <Text style={styles.matchToastTxt}>{t.couple.matchedToast}</Text>
              </Animated.View>

              {currentUser ? (
                <TouchableOpacity onPress={handleAdvanceRound} disabled={busy} activeOpacity={0.85}>
                  <LinearGradient
                    colors={[CoupleColors.from, CoupleColors.to]}
                    start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
                    style={styles.nextBtn}
                  >
                    {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.nextBtnTxt}>{t.couple.nextQuestion}</Text>}
                  </LinearGradient>
                </TouchableOpacity>
              ) : (
                <Text style={[styles.waitingTxt, isRtl && styles.rtl]}>{t.couple.waitingForPartner}</Text>
              )}
            </View>
          )}

          {/* ══════════════ ENDED ══════════════ */}
          {phase === "ended" && (
            <View style={styles.entryWrap}>
              <Text style={styles.entryEmoji}>💜</Text>
              <Text style={[styles.entryTitle, isRtl && styles.rtl]}>{t.couple.gameCompleteTitle}</Text>
              <Text style={[styles.entrySub, isRtl && styles.rtl]}>{t.couple.gameCompleteSub}</Text>
              <TouchableOpacity onPress={handleLeave} activeOpacity={0.85}>
                <LinearGradient
                  colors={[CoupleColors.from, CoupleColors.to]}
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
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bg },
  content: { padding: Spacing.lg, paddingBottom: Spacing.xxl },
  rtl: { textAlign: "right", writingDirection: "rtl" },

  topBar: { justifyContent: "space-between", alignItems: "center", marginBottom: Spacing.md },
  wordmark: { ...Typography.h2, color: Colors.text },
  topRight: { flexDirection: "row", alignItems: "center", gap: Spacing.sm },
  langPill: { flexDirection: "row", backgroundColor: Colors.surface, borderRadius: BorderRadius.full, padding: 2 },
  langBtn: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: BorderRadius.full },
  langBtnOn: { backgroundColor: CoupleColors.to },
  langTxt: { ...Typography.caption, color: Colors.muted, fontWeight: "700" },
  langTxtOn: { color: "#fff" },
  leaveBtn: { width: 30, height: 30, borderRadius: 15, backgroundColor: Colors.surface, alignItems: "center", justifyContent: "center" },
  leaveTxt: { color: Colors.sub, fontSize: 14, fontWeight: "700" },

  levelDotsRow: { justifyContent: "center", gap: Spacing.sm, marginBottom: Spacing.lg },
  levelDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: Colors.surfaceHigh },
  levelDotOn: { backgroundColor: CoupleColors.to },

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
  joinBtn: { backgroundColor: CoupleColors.to, borderRadius: BorderRadius.md, paddingHorizontal: Spacing.lg, justifyContent: "center" },
  joinBtnOff: { opacity: 0.4 },
  joinBtnTxt: { ...Typography.button, color: "#fff" },

  codeCard: { borderRadius: BorderRadius.xl, padding: Spacing.xl, alignItems: "center", marginBottom: Spacing.lg },
  codeCardLabel: { ...Typography.caption, color: "rgba(255,255,255,0.85)" },
  codeCardCode: { fontSize: 40, fontWeight: "800", letterSpacing: 8, color: "#fff", marginVertical: Spacing.xs },
  codeCardHint: { ...Typography.caption, color: "rgba(255,255,255,0.85)" },

  playersGrid: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.sm, marginBottom: Spacing.lg },
  playerChip: {
    alignItems: "center", gap: Spacing.xs, backgroundColor: Colors.surface,
    borderRadius: BorderRadius.full, paddingVertical: 6, paddingHorizontal: Spacing.md,
    borderWidth: 1, borderColor: Colors.border,
  },
  playerChipYou: { borderColor: CoupleColors.to },
  playerName: { ...Typography.caption, color: Colors.text, fontWeight: "600" },

  waitingCard: { alignItems: "center", gap: Spacing.sm, paddingVertical: Spacing.xl },
  waitingTxt: { ...Typography.body, color: Colors.sub, textAlign: "center" },
  nudgeTxt: { ...Typography.caption, color: CoupleColors.to, textAlign: "center", marginBottom: Spacing.sm },

  levelUpWrap: { alignItems: "center", paddingTop: Spacing.xxl },
  levelUpEmoji: { fontSize: 56, marginBottom: Spacing.md },
  levelUpTitle: { ...Typography.h1, color: Colors.text, textAlign: "center" },
  levelUpSub: { ...Typography.body, color: Colors.sub, textAlign: "center", marginTop: Spacing.sm },

  answerWrap: { alignItems: "center" },
  roundLabel: { ...Typography.label, color: Colors.muted, textAlign: "center", marginBottom: Spacing.sm },
  questionTxt: { ...Typography.h1, color: Colors.text, textAlign: "center", marginBottom: Spacing.lg },
  questionTxtSmall: { ...Typography.body, color: Colors.sub, textAlign: "center", marginBottom: Spacing.lg },
  timerTxt: { fontSize: 22, fontWeight: "800", marginBottom: Spacing.md },
  answerInput: {
    width: "100%", minHeight: 100, backgroundColor: Colors.surface, borderRadius: BorderRadius.lg,
    borderWidth: 1, borderColor: Colors.border, padding: Spacing.md, color: Colors.text,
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
  revealCardLabel: { ...Typography.label, color: CoupleColors.to, marginBottom: Spacing.xs },
  revealCardTxt: { ...Typography.body, color: Colors.text },
  heartBetween: { fontSize: 28, marginTop: Spacing.lg },
  matchBtn: {
    marginTop: Spacing.sm, backgroundColor: CoupleColors.to + "22", borderRadius: BorderRadius.full,
    paddingVertical: 6, paddingHorizontal: Spacing.sm, alignSelf: "flex-start",
  },
  matchBtnOff: { opacity: 0.5 },
  matchBtnTxt: { ...Typography.caption, color: CoupleColors.to, fontWeight: "700" },
  partnerTappedHint: { marginTop: Spacing.xs, fontSize: 14 },

  matchToast: {
    position: "absolute", top: 0, alignSelf: "center", backgroundColor: CoupleColors.from,
    borderRadius: BorderRadius.full, paddingVertical: Spacing.xs, paddingHorizontal: Spacing.md,
  },
  matchToastTxt: { ...Typography.caption, color: "#fff", fontWeight: "700" },

  nextBtn: { borderRadius: BorderRadius.lg, paddingVertical: Spacing.md, paddingHorizontal: Spacing.xl, alignItems: "center", minWidth: 200 },
  nextBtnTxt: { ...Typography.button, color: "#fff" },

  floatingHeart: { position: "absolute", bottom: 0 },
  floatingHeartTxt: { fontSize: 18 },
});
