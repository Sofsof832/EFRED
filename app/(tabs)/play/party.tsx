import React, { useState, useRef, useEffect, useMemo } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  Animated,
  ImageBackground,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter, useLocalSearchParams } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import * as Haptics from "expo-haptics";
import * as Clipboard from "expo-clipboard";
import { safeImpact, safeNotification } from "../../../lib/haptics";
import { playSound } from "../../../lib/sound";
import { Colors, Spacing, Typography, BorderRadius, PartyModeColors, CategoryColors, Shadow, TextOnGold } from "../../../constants/design";
import { useLangStore, useAuthStore, useRoomStore, useGameStore, useProgressStore, useLastRoomStore, comboMultiplierForStreak, type Room, type Participant, type Answer } from "../../../store";
import { ComboBadge } from "../../../components/ComboBadge";
import { rooms as roomsApi, answers as answersApi, questions as questionsApi, social, supabase } from "../../../lib/supabase";
import { coalesce } from "../../../lib/coalesce";
import { partyPerf, setPartyPerfCounters, PARTY_PERF_ENABLED, type PerfFlow } from "../../../lib/partyPerf";
import type { Enums } from "../../../lib/database.types";
import { translations, LANGS, type Lang } from "../../../lib/i18n";
import { flexRow } from "../../../lib/rtl";
import { Avatar } from "../../../components/Avatar";
import { GameHUD } from "../../../components/GameHUD";
import { PartyDailyHandoff } from "../../../components/PartyDailyHandoff";
import { followUserTracked } from "../../../lib/follow";
import { notePartyRoomPhase, trackPartyConnectionCreated } from "../../../lib/partyAnalytics";
import { QuestionAttribution } from "../../../components/QuestionAttribution";
import { useArenas } from "../../../lib/useArenas";
import { arenaTitlePrefix, pressArena } from "../../../lib/plusDecks";
import { useGameEndAd } from "../../../lib/useGameEndAd";
import { RoomStyleBanner } from "../../../components/RoomStyleBanner";
import { useOwnCompanion } from "../../../lib/useOwnCompanion";
import {
  isOwnRoom, shouldEnterFirstRound, initialRoundAdvanceState, stepRoundAdvance,
  isCurrentEpoch, canSubmitAnswer, startCountdown, isQuestionSkip, type RoundAdvanceState,
} from "../../../lib/roomGuards";
import { NotificationBell } from "../../../components/NotificationBell";
import { ActionMenu, type ActionMenuItem } from "../../../components/ActionMenu";
import { canBlockUser, confirmAndBlockUser } from "../../../lib/blocking";
import ViewShot from "react-native-view-shot";
import { ShareCard } from "../../../components/ShareCard";
import { captureAndShare, shareRoomInvite } from "../../../lib/share";
import { trackEvent } from "../../../lib/analytics";
import { showAlert, confirmAlert } from "../../../lib/alert";
import { classifyUgcError, ugcErrorMessage } from "../../../lib/ugcErrors";
import { ReportModal } from "../../../components/ReportModal";
import { SectionHeaderLine } from "../../../components/SectionHeaderLine";
import { TimeCapsuleCard } from "../../../components/TimeCapsuleCard";
import { JourneyCard } from "../../../components/JourneyCard";
import { alertIfUgcError } from "../../../lib/ugcAlert";
import { useRoomLive } from "../../../lib/useRoomLive";
import {
  roomTimerSeconds, answerDeadline, waitingOn, isPresent, canOfferResume,
  PARTY_GAMES, PLAYER_COUNT_BUCKETS, orderGamesForBucket, gameFits,
  type PartyGameId, type PlayerCountBucket,
} from "../../../lib/partyFlow";
import { GameCard } from "../../../components/GameCard";
import { roomErrorKind, roomErrorText } from "../../../lib/roomErrors";
import { WaitingOn } from "../../../components/WaitingOn";
import { HostRescueBanner } from "../../../components/HostRescueBanner";
import { TimerToggle } from "../../../components/TimerToggle";

// ── Types ──────────────────────────────────────────────────────
type Phase = "entry" | "lobby" | "answering" | "voting" | "scoreboard";
type Style = "funny" | "honest" | "brave" | "empathy";

interface RoundWinner {
  answerId: string;
  text: string;
  name: string | null;
  votes: number;
  // Always null now — style is no longer shown on Party answer cards
  // (Bug #5). Kept only because ShareCard's variant="winner" still takes a
  // style prop (used elsewhere, e.g. Home's own answer share); null is
  // already the value it renders with no badge.
  style: Style | null;
  isMine: boolean;
  // XP actually credited for this win, combo bonus included — the finale's
  // "+N XP" fly-up shows this instead of a hardcoded 100 (see
  // xpForWinner in applyRoundEnd).
  xp: number;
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
  isMine: boolean;
  rank: number;
}

// ── Static content ─────────────────────────────────────────────
// No fixed answer time anymore: a room is "entspannt" (no countdown — the
// default) unless the host switched "Mit Zeitdruck" on in the lobby
// (rooms.timer_seconds, read via lib/partyFlow.ts roomTimerSeconds).

// Top-level room-size picker (entry phase, step 1 — see PartyRoomMode/
// PARTY_ROOM_MODES below and t.party.roomModes). Reveal-card animation
// slots are deliberately capped independent of these (MAX_REVEAL_CARDS
// below) rather than sized to "big"'s 100, so this cap alone never needs
// to change room-size math elsewhere in this file.
// Used to also include "duel" (2 players, ⚔️) — removed as redundant with
// "group" (2-8 players, login required either way); see room-actions/
// index.ts's isRoomHost for the guest-hosting path that went with it.
type PartyRoomModeId = "group" | "big";
interface PartyRoomMode {
  id: PartyRoomModeId;
  icon: string;
  maxPlayers: number;
  color: string;
}
// Each mode's color identity now lives in constants/design.ts's
// PartyModeColors (fill/shadow/text per card-game "hard bottom shadow"
// treatment — see entryModeCardShadow/entryModeCard below), keyed by the
// same ids used here.
const PARTY_ROOM_MODES: PartyRoomMode[] = [
  { id: "group", icon: "👥", maxPlayers: 8,   color: PartyModeColors.group.fill },
  { id: "big",   icon: "🎉", maxPlayers: 100, color: PartyModeColors.big.fill },
];
// Couple mode's two entry-phase cards — "Erstes Kapitel" (new couples) and
// "Tiefe Verbindung" (long-term couples), side by side in place of the
// single "Zu zweit" card this used to be. Distinct from PARTY_ROOM_MODES
// since couple mode isn't a room-size pick (each is a straight navigation
// to app/(tabs)/play/couple.tsx with a ?coupleMode= param — see the cards
// below and lib/couple.ts's CoupleMode). Their colors
// (PartyModeColors.coupleNew/coupleDeep) are deliberately local to this
// screen's card grid rather than reusing constants/design.ts's
// CoupleColors, which couple.tsx's own screen still owns and uses
// unchanged for its own in-game gradient.
const COUPLE_NEW_EMOJI = "💫"; // matches t.couple.newModeCardTitle's leading emoji
const COUPLE_DEEP_EMOJI = "🔥"; // matches t.couple.deepModeCardTitle's leading emoji

// "Wer hat das gesagt?" — social-deduction Party variant, own screen
// (app/(tabs)/play/whosaidit.tsx), same navigation-card pattern as Couple
// above (not a room-size pick — it's a distinct game_mode with its own
// answering->guessing->reveal phase machine, so it gets its own screen
// rather than a 4th PARTY_ROOM_MODES entry).
const WHOSAIDIT_EMOJI = "🕵️"; // matches the emoji already embedded in t.whosaidit.cardTitle

// "Der Hochstapler" — hidden-role deduction Party variant, own screen
// (app/(tabs)/play/impostor.tsx), same navigation-card pattern as
// whosaidit above (own answering->accusing->reveal phase machine).
const IMPOSTOR_EMOJI = "🎭"; // matches the emoji already embedded in t.impostor.cardTitle
const GUESSME_EMOJI = "🔮"; // matches the emoji already embedded in t.guessme.cardTitle

// Party tab picker: each game's card emoji + color band (components/GameCard.tsx).
const GAME_LOOK: Record<PartyGameId, { emoji: string; accent: string }> = {
  crew: { emoji: "👥", accent: PartyModeColors.group.fill },
  whosaidit: { emoji: WHOSAIDIT_EMOJI, accent: PartyModeColors.whosaidit.fill },
  impostor: { emoji: IMPOSTOR_EMOJI, accent: PartyModeColors.impostor.fill },
  guessme: { emoji: GUESSME_EMOJI, accent: PartyModeColors.guessme.fill },
  couple: { emoji: "💞", accent: PartyModeColors.coupleNew.fill },
  big: { emoji: "🎉", accent: PartyModeColors.big.fill },
};

// The results-reveal "ranking" sequence (see startReveal below) only ever
// shows the bottom N losers one-by-one before the winner's own finale —
// intentionally capped regardless of room size (previously safe to assume
// this meant "at most 7 players total" back when 8 was the only party
// size; Big Party rooms can now have up to 99 non-winning answers, of
// which only the bottom 7 ever get their own reveal card — see
// .slice(0, MAX_REVEAL_CARDS) in startReveal). A full one-by-one reveal
// of up to 99 answers would take almost a minute at the existing
// 600ms/card pace, so this cap is a deliberate scaling mitigation, not
// an oversight.
const MAX_REVEAL_CARDS = 7;
const CONFETTI_COUNT = 24;
const CONFETTI_COLORS = [Colors.gold, Colors.teal, Colors.accent, Colors.coral, Colors.pink];
const WAVE_CHAR_SLOTS = 20;

// Stable module-level refetch helpers — read fresh state via getState()
// rather than closing over component props/state, since the realtime
// subscription is created once per room-join, not once per render (a
// closure captured then would go stale the moment room/answers change).
//
// Coalesced (lib/coalesce.ts): every realtime answers/room_participants
// event used to start its own refetch, unbounded and in parallel — one
// burst of votes or close_round's writes queued many identical requests,
// on Android behind OkHttp's 5-requests-per-host limit together with the
// host's own close_round/advance_round call. Now at most one runs, plus
// one trailing run that reads fresh state; an awaiting caller still only
// resumes after a run that started after its call.
async function fetchParticipantsNow() {
  const room = useRoomStore.getState().room;
  if (!room) return;
  try {
    const rows = await roomsApi.getParticipants(room.id);
    // Left/switched rooms while in flight — never write another room's list.
    if (useRoomStore.getState().room?.id !== room.id) return;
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

async function fetchAnswersNow() {
  const room = useRoomStore.getState().room;
  if (!room?.question_id) return;
  try {
    const rows = await answersApi.getForQuestion(room.question_id, room.id);
    // The room or its question moved on while this was in flight — this
    // snapshot is for a question no longer on screen; the trailing run (or
    // the round-advance logic) reads the current one.
    const now = useRoomStore.getState().room;
    if (now?.id !== room.id || now?.question_id !== room.question_id) return;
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

const refetchParticipants = coalesce(fetchParticipantsNow);
const refetchAnswers = coalesce(fetchAnswersNow);

// lib/partyPerf.ts "update_received": the rooms UPDATE that ends a round
// (round_number moves on, or the game ends) and the one that starts the next
// (round_advanced_at changes). Labelled with the round that was closed /
// the round being started, the same numbers the host's own marks use.
function markRoomUpdateForPerf(prev: Room | null, next: Room | null | undefined) {
  if (!prev || !next || prev.id !== next.id) return;
  if (next.round_number !== prev.round_number || (next.phase === "ended" && prev.phase !== "ended")) {
    partyPerf.mark("close_round", "update_received", prev.round_number);
  }
  if (next.round_advanced_at && next.round_advanced_at !== prev.round_advanced_at) {
    partyPerf.mark("next_round", "update_received", next.round_number);
  }
}

// Identifies which room_participants row is the room's host, for the 👑
// badge in the lobby/scoreboard player lists. A plain `p.user_id ===
// room.host_id` breaks for a guest-hosted duel room (room.host_id null
// there, and EVERY guest participant also has user_id null — guests have
// no persistent identity, see room_participants.user_id — so that
// comparison would match every guest in the room, not just the host).
// Duel itself is gone (every room created from here on always has a real
// host_id), but this fallback stays for historical duel rooms still in
// the DB: falls back to a guest_name match against room.host_guest_name
// in that case — not airtight if two guests happened to pick the
// identical nickname, but correct in the overwhelmingly common case.
function isRoomHostParticipant(room: Room, p: Participant): boolean {
  if (room.host_id) return p.user_id === room.host_id;
  return p.user_id === null && !!room.host_guest_name && p.guest_name === room.host_guest_name;
}

// ── Component ──────────────────────────────────────────────────
export default function PartyScreen() {
  const arenas = useArenas();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { lang, setLang } = useLangStore();
  const t = translations[lang];
  const currentUser = useAuthStore((s) => s.user);
  const { addAnswerToHistory, updateLatestAnswer } = useAuthStore();
  const { winStreak, level, recordRoundResult, setPendingWin } = useProgressStore();
  // Reused as the share card's corner mascot when sharing a winning answer.
  const { companion, companionStage } = useOwnCompanion();

  const { room, participants, isHost, hostToken, setRoom, setParticipants, setChannel, setIsHost, leaveRoom } = useRoomStore();
  const { answers, hasVoted, votedAnswerId, setAnswers, setHasVoted, resetRound } = useGameStore();

  const [phase,      setPhase]      = useState<Phase>("entry");
  useGameEndAd(room?.phase === "ended" && phase === "scoreboard", "party");
  const [joinInput,  setJoinInput]  = useState("");
  // Arriving from an invite link (app/join/[code].tsx): prefillCode puts the
  // code in the field (a guest still adds a nickname); autoJoin joins right
  // away for a signed-in player — same params the other modes take.
  const { prefillCode, autoJoin } = useLocalSearchParams<{ prefillCode?: string; autoJoin?: string }>();
  const autoJoinDoneRef = useRef<string | null>(null);
  const [guestName,  setGuestName]  = useState("");
  const [busy,       setBusy]       = useState(false);
  // Brief "Kopiert!" confirmation swapped in for the copy button's own
  // label — reset on a timer rather than left to fade on its own so a
  // second tap right after always restarts the same 1.5s window.
  const [codeCopied, setCodeCopied] = useState(false);
  // Entry phase, step 1: which room size the player picked (2er/2-8er/Big
  // Party) — null shows the mode-select grid; set shows the existing
  // category/arena picker (step 2, ARENAS below) for that mode. Reset back
  // to null on leaving a room (handleLeave) so returning players always
  // start over at step 1.
  const [selectedRoomMode, setSelectedRoomMode] = useState<PartyRoomMode | null>(null);
  // Entry picker's "Wie viele seid ihr?" — only sorts/highlights the game
  // cards, never hides one.
  const [countBucket, setCountBucket] = useState<PlayerCountBucket>("all");
  // Which entry-phase mode card is currently creating a room — lets the
  // spinner show on the exact card that was tapped instead of always the
  // "Freies Spiel" one, while `busy` still gates every card as disabled.
  const [pendingArenaId, setPendingArenaId] = useState<string | null>(null);
  const [input,      setInput]      = useState("");
  // The countdown's expiry calls submitAnswer from a closure made when the
  // round started — it must read what's typed NOW (a timeout used to
  // replace a typed answer with "(keine Antwort)").
  const inputRef = useRef("");
  useEffect(() => { inputRef.current = input; }, [input]);
  const [timeLeft,   setTimeLeft]   = useState(0);
  const [questionText, setQuestionText] = useState("");
  const [questionCredit, setQuestionCredit] = useState<{
    submittedByUserId: string; showAuthor: boolean; submitterUsername: string | null;
  } | null>(null);
  const [roundResult, setRoundResult] = useState<RoundResult | null>(null);
  const [revealStage, setRevealStage] = useState<RevealStage>("done");
  const [countdownNum, setCountdownNum] = useState(3);
  const [revealList, setRevealList] = useState<RevealCard[]>([]);
  const [followingIds, setFollowingIds] = useState<Set<string>>(new Set());
  const [followBusyId, setFollowBusyId] = useState<string | null>(null);

  // ── Share as image: "📤 Teilen" on a winning answer's own card ──
  const [shareBusy, setShareBusy] = useState(false);
  const shareCardRef = useRef<ViewShot>(null);

  // ── Report (🚩): voting-phase cards and results/winner cards alike.
  // Reported answers vanish from this client immediately — no refetch,
  // no wait for admin action (report_count >= 3 auto-hides server-side,
  // see supabase/sql/reports.sql, but that's independent of this).
  const [reportingId, setReportingId] = useState<string | null>(null);
  const hideUserAnswers = (userId: string) => setHiddenAnswerIds((prev) => {
    const next = new Set(prev);
    useGameStore.getState().answers.forEach((x) => { if (x.user_id === userId) next.add(x.id); });
    return next;
  });
  const answerMenuItems = (answerId: string): ActionMenuItem[] => {
    const ans = useGameStore.getState().answers.find((x) => x.id === answerId);
    return [
      { key: "report", label: `🚩 ${t.safety.reportAction}`, onPress: () => setReportingId(answerId) },
      ...(canBlockUser(currentUser?.id, ans?.user_id)
        ? [{
            key: "block",
            label: `🚫 ${t.safety.blockUserBtn}`,
            destructive: true,
            onPress: () => confirmAndBlockUser({
              userId: ans!.user_id!,
              username: ans?.users?.username ?? null,
              t,
              onBlocked: hideUserAnswers,
            }),
          }]
        : []),
    ];
  };
  const [hiddenAnswerIds, setHiddenAnswerIds] = useState<Set<string>>(new Set());

  const myAnswerId = useRef<string | null>(null);
  const lastRoundNumberRef = useRef<number | null>(null);
  // Self-contained "did the question just get swapped mid-round" detector
  // for the skip-question effect below — deliberately its own ref pair,
  // not reusing lastRoundNumberRef (that one is mutated by the round-
  // advance effect further down; sharing it would make this depend on
  // effect declaration order for which value it sees mid-commit).
  const skipDetectRef = useRef<{ questionId: string | null; roundNumber: number } | null>(null);
  // room.round_advanced_at tracking now lives in roundAdvanceRef (below,
  // lib/roomGuards.ts stepRoundAdvance) — it's a real DB column delivered
  // over the same `rooms` UPDATE subscription as round end, so a client that
  // reconnects mid-scoreboard still catches up from the next room row.
  // close_round advances rooms.question_id to the *next* round's question
  // in the same write that advances round_number/phase, and the realtime
  // onRoomUpdate delivers both at once — so by the time a round-end is
  // detected, useRoomStore's room.question_id is already the NEXT
  // question, not the one that was just voted on. This ref tracks "the
  // question this client is actually playing" independent of that store
  // update: set on join (enterRoom) and only ever advanced again when a
  // new round visibly starts for this client (applyNewRound) — so it
  // stays correct for the whole scoreboard window in between.
  const activeQuestionIdRef = useRef<string | null>(null);
  // ── Release-blocker guards (device test 2026-10-04, see lib/roomGuards.ts) ──
  // The room THIS screen entered. Every game-mode tab stays mounted and all
  // of them share useRoomStore.room — this screen must never act (effects,
  // timers, submits, round end) on a room another mode's screen put there.
  const ownRoomIdRef = useRef<string | null>(null);
  // Bumped on every new round / room change; a slow applyRoundEnd whose
  // epoch is no longer current discards its result instead of flipping a
  // newer round back to the old scoreboard.
  const roundEpochRef = useRef(0);
  // Last question this client submitted for — at most one answer per
  // question, and a later timeout never adds a "(no answer)" on top.
  const submittedQuestionIdRef = useRef<string | null>(null);
  // round_advanced_at bookkeeping: an advance that arrives before this
  // client's scoreboard is kept pending instead of being lost.
  const roundAdvanceRef = useRef<RoundAdvanceState>(initialRoundAdvanceState());
  const isOwn = () => isOwnRoom(useRoomStore.getState().room?.id, ownRoomIdRef.current);
  // Set right after the host applies a round-end result directly from
  // close_round's response (see handleNextRound/applyRoundEnd) — tells the
  // round-change effect below to skip re-deriving (and re-animating) a
  // result the host already has. Left false if that direct call never
  // completed, so the effect's fetch-based path (same one every non-host
  // client uses) is still the fallback.
  const hostAppliedRoundEndRef = useRef(false);
  // Latest presence (useRoomLive below) for the auto-close effect, which is
  // declared before that hook runs.
  const livePresenceRef = useRef<ReadonlyMap<string, number> | null>(null);
  // Guards the auto-close-on-all-voted effect below from firing more than
  // once for the same round while waiting for the server's round-change to
  // come back over realtime (close_round is otherwise safe to call twice —
  // its atomic 'playing'->'scoring' claim in room-actions/index.ts means a
  // second call just gets already_closed:true — but there's no reason to
  // make the redundant request).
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

  // Stops the running countdown (lib/roomGuards.ts startCountdown).
  const timerStopRef = useRef<(() => void) | null>(null);
  // Deadline of the running round's countdown — lets a filter-rejected
  // submit resume the SAME countdown instead of restarting a fresh one.
  const lastDeadlineRef = useRef<number | null>(null);
  const progressAnim = useRef(new Animated.Value(1)).current;
  const fadeAnim      = useRef(new Animated.Value(1)).current;
  // Lobby background artwork fade-in — opacity only, native driver. Its
  // own Animated.Value/style object, independent of fadeAnim above (which
  // drives the whole-screen phase cross-fade and gets reset on every lang
  // switch) — reusing it here would fight that unrelated animation.
  const lobbyBgFadeAnim = useRef(new Animated.Value(0)).current;

  // Unmount only — leaveRoom() (used for the explicit "Leave" action) also
  // clears room/participants state, which we don't want here: this just
  // prevents the realtime channel from leaking if the screen unmounts.
  // ── Opt-in round-transition timing (lib/partyPerf.ts, EXPO_PUBLIC_PARTY_PERF=1).
  // perfVisibleRef: which flow's "state_applied" is waiting for its first
  // painted frame. Counters show whether anything piles up round by round:
  // refetch calls vs. runs actually sent, realtime channels on the socket,
  // pending reveal timeouts, a running countdown.
  const perfVisibleRef = useRef<PerfFlow | null>(null);
  useEffect(() => {
    if (!PARTY_PERF_ENABLED) return;
    setPartyPerfCounters(() => {
      const a = refetchAnswers.stats();
      const p = refetchParticipants.stats();
      refetchAnswers.resetStats();
      refetchParticipants.resetStats();
      return {
        answers_calls: a.calls,
        answers_runs: a.runs,
        participants_calls: p.calls,
        participants_runs: p.runs,
        channels: supabase.getChannels().length,
        reveal_timeouts: revealTimeoutsRef.current.length,
        countdown_running: timerStopRef.current ? 1 : 0,
      };
    });
    return () => setPartyPerfCounters(null);
  }, []);
  useEffect(() => {
    const flow = perfVisibleRef.current;
    if (!flow) return;
    if ((flow === "close_round" && phase !== "scoreboard") || (flow === "next_round" && phase !== "answering")) return;
    perfVisibleRef.current = null;
    const round = useRoomStore.getState().room?.round_number;
    requestAnimationFrame(() => partyPerf.mark(flow, "visible", round));
  }, [phase]);

  useEffect(() => () => {
    stopTimer();
    stopReveal();
    // The shared store's channel may belong to another mode's room by now.
    if (isOwn()) useRoomStore.getState().channel?.unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Lobby background artwork fades in each time the lobby phase is
  // (re)entered — reset to 0 first so leaving and coming back (e.g. a
  // Sudden Death round looping back, or a fresh room) replays the fade
  // instead of snapping straight to opaque on a value left at 1.
  useEffect(() => {
    if (phase !== "lobby") return;
    lobbyBgFadeAnim.setValue(0);
    Animated.timing(lobbyBgFadeAnim, { toValue: 1, duration: 700, useNativeDriver: true }).start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  // ── Fetch the room's current question text whenever it changes ──
  useEffect(() => {
    let cancelled = false;
    // Another mode's room in the shared store — not this screen's question.
    if (room && !isOwnRoom(room.id, ownRoomIdRef.current)) return;
    if (!room?.question_id) { setQuestionText(t.party.question); setQuestionCredit(null); return; }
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
        if (!cancelled) { setQuestionText(t.party.question); setQuestionCredit(null); }
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room?.question_id, lang]);

  // ── Host's "⏭️ Frage überspringen" swaps question_id without touching
  // round_number — every OTHER question_id change (a real round advance)
  // moves round_number too, and is already fully handled by the round-
  // advance effects (applyRoundEnd/applyNewRound). This is the one case
  // those don't cover: same round, different question, for every client
  // (host included) — the question card above already re-renders with the
  // new text via the effect right above this one, but a player who was
  // already mid-"answering" for the old question would otherwise be left
  // staring at their old typed input under a now-unrelated question. Safe
  // to unconditionally restart "answering": skip_question is rejected
  // server-side the moment anyone has actually submitted an answer (see
  // room-actions/index.ts), so nobody in the room can be past "answering"
  // yet when this fires.
  useEffect(() => {
    if (!room || !isOwnRoom(room.id, ownRoomIdRef.current)) return;
    const prev = skipDetectRef.current;
    const next = { questionId: room.question_id, roundNumber: room.round_number };
    skipDetectRef.current = next;
    // Only a real mid-round skip (see isQuestionSkip) — a new room entered
    // at the same round number is not one.
    if (!isQuestionSkip(prev, next, phase, room.phase)) return;
    stopTimer();
    setInput("");
    setPhase("answering");
    // skip_question never touches round_advanced_at (see
    // room-actions/index.ts) — an explicit deadline, not the default
    // room.round_advanced_at anchor, is the only correct fresh start here
    // (relaxed rooms: no countdown at all).
    const skipSeconds = roomTimerSeconds(room);
    startTimer(skipSeconds ? Date.now() + skipSeconds * 1000 : undefined);
  }, [room?.question_id, room?.round_number]);

  // ── Lobby -> playing, driven by the room row (host and joiners alike) ──
  useEffect(() => {
    if (shouldEnterFirstRound(room?.phase, phase, isOwnRoom(room?.id, ownRoomIdRef.current))) {
      setPhase("answering");
      startTimer();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room?.phase, phase]);

  // ── Resolves a round's outcome and shows it — the single place win/tie
  // is decided, for every client. Never recomputed from local vote_count
  // (that's what let host and non-host clients disagree — a vote landing
  // via realtime on one device a moment later than another meant they
  // could each compute a different "leader" at the instant the round
  // closed). close_round (room-actions/index.ts) is the only thing that
  // ever sets is_winner, and always fetches the same rows everyone else
  // does — so:
  //   - the host, which gets close_round's response directly, passes the
  //     server's own winnerIds/isTie straight through (see handleNextRound)
  //   - everyone else passes null/null, and winners/isTie are derived from
  //     is_winner on this fresh fetch instead
  // Both paths still fetch the full answer list (winners *and* losers,
  // with authoritative vote_count) since close_round's response itself
  // only contains winner ids/votes, not the full room for the loser-rank
  // reveal.
  const applyRoundEnd = async (winnerIds: Set<string> | null, isTieOverride: boolean | null) => {
    if (!isOwn()) return;
    stopTimer();
    const currentRoom = useRoomStore.getState().room;
    // The room this client is playing hasn't changed, but its question_id
    // has already moved on to the *next* round by now (see
    // activeQuestionIdRef above) — use the ref, not room.question_id, or
    // this fetches the wrong round's answers entirely.
    const endedQuestionId = activeQuestionIdRef.current;
    if (!currentRoom || !endedQuestionId) return;
    // A new round (or another room) may start while the fetch below is in
    // flight — this round end must then never flip the screen back to the
    // old scoreboard.
    const epochAtStart = roundEpochRef.current;
    const stillCurrent = () => isCurrentEpoch(epochAtStart, roundEpochRef.current) && isOwn();

    let ending: Answer[] = useGameStore.getState().answers;
    try {
      const rows = await answersApi.getForQuestion(endedQuestionId, currentRoom.id);
      if (!stillCurrent()) return;
      ending = (rows ?? []).map((r: any) => ({
        id: r.id,
        user_id: r.user_id,
        guest_name: r.guest_name ?? null,
        text: r.text,
        style: r.style,
        vote_count: r.vote_count ?? 0,
        is_winner: r.is_winner ?? false,
        xp_earned: r.xp_earned ?? undefined,
        users: r.users ?? undefined,
      }));
      setAnswers(ending);
    } catch {
      // Best-effort — fall back to whatever's already cached. Still never
      // recomputes win/tie from vote_count: if winnerIds came from the
      // host's close_round response, that's still authoritative even
      // without a fresh fetch; otherwise is_winner on the stale cache is
      // still a server-set flag, just possibly a round behind.
    }
    if (!stillCurrent()) return;

    // Falls back to a fresh vote_count comparison only when literally
    // nothing is flagged yet (e.g. this client's refetch raced close_round's
    // own writes) — safe here (unlike the anti-pattern the comment above
    // warns against) because voting is already closed by the time phase
    // leaves 'playing'; there's no in-flight vote left to race against.
    const anyWinnerFlagged = ending.some((a) => a.is_winner);
    const topAnswers = winnerIds
      ? ending.filter((a) => winnerIds.has(a.id))
      : anyWinnerFlagged
        ? ending.filter((a) => a.is_winner)
        : (() => {
            const maxVotes = ending.length ? Math.max(...ending.map((a) => a.vote_count ?? 0)) : 0;
            return maxVotes > 0 ? ending.filter((a) => (a.vote_count ?? 0) === maxVotes) : [];
          })();
    const isTie = isTieOverride ?? topAnswers.length > 1;

    console.log("[applyRoundEnd]", {
      isHost,
      winnerIdsFromResponse: winnerIds ? Array.from(winnerIds) : null,
      isTieOverride,
      fetchedAnswers: ending.map((a) => ({ id: a.id, vote_count: a.vote_count, is_winner: a.is_winner })),
      decidedIsTie: isTie,
      decidedWinnerIds: topAnswers.map((a) => a.id),
    });

    // Display only — close_round (room-actions/index.ts) is what actually
    // credits the XP, and writes the exact amount, combo bonus included,
    // to answers.xp_earned alongside is_winner. Read that back instead of
    // showing a flat 100. Fallback while it isn't there yet (this client's
    // refetch raced close_round): the same curve computed locally — a tie
    // is a flat 50, and a sole win only knows its combo for this device's
    // own player (winStreak + 1: recordRoundResult hasn't run for this
    // round yet, startReveal below does that).
    const xpForWinner = (a: Answer): number => {
      if (a.xp_earned) return a.xp_earned;
      if (isTie) return 50;
      return a.id === myAnswerId.current
        ? Math.round(100 * comboMultiplierForStreak(useProgressStore.getState().winStreak + 1))
        : 100;
    };

    setRoundResult({
      isTie,
      winners: topAnswers.map((w) => ({
        answerId: w.id,
        text: w.text,
        name: w.users?.username ?? (w.user_id == null ? (w.guest_name?.trim() || t.party.guestLabel) : null),
        votes: w.vote_count ?? 0,
        style: null,
        isMine: w.id === myAnswerId.current,
        xp: xpForWinner(w),
      })),
    });
    // A sole winner earns 100 XP x combo; a tie splits it to a flat 50 XP
    // each (matches xpPerWinner in room-actions/index.ts close_round).
    // Gated to anyWinnerFlagged so a client that raced close_round's own
    // writes with its refetch doesn't credit a win before the server has
    // actually flagged one.
    const myWinningAnswer = topAnswers.find((w) => w.id === myAnswerId.current);
    if (anyWinnerFlagged && myWinningAnswer) {
      updateLatestAnswer({ won: true, xpDelta: xpForWinner(myWinningAnswer) });
    }
    refetchParticipants();
    if (PARTY_PERF_ENABLED) {
      partyPerf.mark("close_round", "state_applied", useRoomStore.getState().room?.round_number);
      perfVisibleRef.current = "close_round";
    }
    setPhase("scoreboard");
    startReveal(topAnswers, ending);
  };

  // ── Round advanced or game ended — everyone reacts the same way,
  // regardless of whether they were still answering, still voting, or
  // already waiting.
  useEffect(() => {
    if (!room || !isOwnRoom(room.id, ownRoomIdRef.current)) return;
    if (lastRoundNumberRef.current === null) {
      lastRoundNumberRef.current = room.round_number;
      return;
    }
    const roundChanged = room.round_number !== lastRoundNumberRef.current;
    const justEnded = room.phase === "ended" && phase !== "scoreboard";
    if (!roundChanged && !justEnded) return;

    lastRoundNumberRef.current = room.round_number;

    // The host already resolved (and is showing) this round's result
    // directly from close_round's response — skip re-deriving it here so
    // the reveal animation doesn't restart out from under them. Only
    // falls through for the host if that direct call never completed
    // (e.g. a network hiccup on the response), in which case this is the
    // same fetch-based fallback every other client already uses.
    if (isHost && hostAppliedRoundEndRef.current) {
      hostAppliedRoundEndRef.current = false;
      return;
    }
    hostAppliedRoundEndRef.current = false;

    applyRoundEnd(null, null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room?.round_number, room?.phase, isHost]);

  // ── Host force-ended the room (handleLeave above, via room-actions'
  // end_room) — every OTHER participant gets a plain message and is sent
  // straight back to the party entry screen. Deliberately separate from
  // the justEnded branch above: that one assumes a genuinely completed
  // round exists to reveal (applyRoundEnd fetches real answers/votes) — a
  // forced early close usually has none of that, mid-round, and trying to
  // reveal it would be broken or empty. The host's own client never runs
  // this: leaveRoom() (called synchronously inside handleLeave, before
  // endRoom's fire-and-forget request could possibly resolve) unsubscribes
  // the realtime channel before any echo of its own write could arrive.
  // ── Another mode's screen took over the shared room store (or cleared
  // it) while this screen was still in its own room: this game is over for
  // this screen — reset locally only, never leave/end the other room.
  useEffect(() => {
    if (!ownRoomIdRef.current || room?.id === ownRoomIdRef.current) return;
    resetLocalRoomState();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room?.id]);

  useEffect(() => {
    if (room?.phase !== "closed" || !isOwnRoom(room.id, ownRoomIdRef.current)) return;
    showAlert(t.party.roomClosedTitle, t.party.roomClosedMsg);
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
    notePartyRoomPhase("party", statsRoomId, statsRoomPhase);
  }, [statsRoomPhase, statsRoomId]);

  // ── Non-host: leave the scoreboard once the host's "Continue" tap lands
  // — see room.round_advanced_at (Room type) and signalRoundAdvance above
  // for why this is a real DB column, not a bare broadcast. The host
  // already applied this locally the instant it tapped (handleNewRound),
  // so it's excluded here — reacting to its own write would just replay
  // applyNewRound needlessly (harmless, since that's idempotent, but
  // pointless). Applied only on the scoreboard so a stray/duplicate update
  // (e.g. two realtime deliveries of the same value after a reconnect)
  // can never yank a player who has already moved on back into
  // applyNewRound's resets — but an advance that arrives BEFORE this
  // client's scoreboard (applyRoundEnd still fetching) is kept pending and
  // applied the moment the scoreboard is reached, instead of being lost
  // (that stranded players on the old result). See stepRoundAdvance.
  useEffect(() => {
    if (!room || !isOwnRoom(room.id, ownRoomIdRef.current)) return;
    const { state, apply } = stepRoundAdvance(roundAdvanceRef.current, {
      roundAdvancedAt: room.round_advanced_at,
      roundNumber: room.round_number,
      phase,
      isHost,
    });
    roundAdvanceRef.current = state;
    if (apply) applyNewRound();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room?.round_advanced_at, room?.round_number, phase, isHost]);

  // ── Host only: once every participant has voted, close the round
  // automatically instead of relying solely on a manual tap. Votes aren't
  // tracked per-voter on the client, so this approximates "everyone voted"
  // as total votes-cast >= participant count; the 👑 host button below is
  // now gated to phase 'voting' plus at least one cast vote (see
  // canControlRound), so it's just a fallback for a straggler who never
  // votes, not exposed for the whole round the way it used to be.
  useEffect(() => {
    if (!isHost || !room || phase !== "voting" || busy) return;
    // isHost lives in the shared room store — another mode's room must
    // never be closed from here.
    if (!isOwnRoom(room.id, ownRoomIdRef.current)) return;
    if (participants.length <= 1) return;
    if (autoClosedRoundRef.current === room.round_number) return;

    const totalVotes = answers.reduce((sum, a) => sum + (a.vote_count ?? 0), 0);
    // Everyone still at the table — a player whose app went quiet
    // (get_room_presence) no longer blocks the round. Guests can't check
    // in, so they always count.
    const expectedVoters = participants.filter((p) => !p.user_id || isPresent(livePresenceRef.current, p.user_id)).length;
    if (expectedVoters <= 1 || totalVotes < expectedVoters) return;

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
    // A tie is explicitly not a win for combo purposes, even for the tied
    // players — only a sole win extends the streak.
    recordRoundResult(!isTie && winners.some((w) => w.id === myAnswerId.current));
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
          safeImpact(Haptics.ImpactFeedbackStyle.Heavy);
          playSound("win");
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
          // Trophy/confetti/gold-flash are shared spectacle shown to the
          // whole room, but the haptic + companion 'win' reaction are
          // personal feedback — only fire them for the local winner, not
          // for every client watching someone else win.
          if (winners.some((w) => w.id === myAnswerId.current)) {
            safeNotification(Haptics.NotificationFeedbackType.Success);
            playSound("win");
            setPendingWin(true);
          }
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
      if (isFollowing) {
        await social.unfollowUser(userId);
      } else {
        // follow_created fires inside followUserTracked, only once the
        // follow row exists; party_connection_created then fires at most
        // once per (user, room) — see lib/partyAnalytics.ts.
        await followUserTracked(userId, "party_scoreboard", { mode: "party", room_id: room?.id ?? null });
        void trackPartyConnectionCreated("party", room?.id ?? null, userId, "scoreboard");
      }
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

  // Captures the off-screen ShareCard (rendered further below, mounted
  // whenever there's a winning entry that's mine) and opens the native
  // share sheet — same helper Home/Heute's "Teilen" button uses.
  const handleShareWin = async () => {
    setShareBusy(true);
    try {
      await captureAndShare(shareCardRef, t.share.dialogTitle, undefined, { source: "party_win" });
    } catch (err) {
      console.error("[Party] share failed:", err);
      showAlert("", t.share.shareFailed);
    } finally {
      setShareBusy(false);
    }
  };

  // ── Timer — anchored to a shared deadline, not a decrementing local
  // counter. A bare setInterval that subtracts 1 each tick drifts between
  // devices: JS timer ticks aren't exactly 1000ms, and Android throttles
  // background/low-power JS timers harder than iOS, so the two platforms
  // fall out of sync over a 45s countdown. Every tick here instead
  // recomputes remaining time from a fixed deadline against the real
  // clock (Math.ceil((deadline - Date.now()) / 1000)), so a late or
  // skipped tick self-corrects on the next one instead of accumulating
  // error.
  //
  // `deadline` is normally derived from room.round_advanced_at (a real
  // DB timestamp every client observes via the same `rooms` UPDATE — see
  // room-actions/index.ts's advance_round), giving every player in the
  // room the same countdown instead of each starting their own clock
  // whenever their socket happened to receive the update. Falls back to
  // Date.now() when round_advanced_at isn't set yet — round 1's
  // start_game never writes it (see room-actions/index.ts), so this is
  // exactly the "lobby" case.
  //
  // An explicit `deadline` argument is for the one case reading
  // room.round_advanced_at at call time would be wrong: handleNewRound
  // and the skip-question effect below both restart the timer
  // synchronously, before their own signalRoundAdvance/skipQuestion
  // network call has written anything server-side — room.round_advanced_at
  // in the store at that instant is still the PREVIOUS round's value (or,
  // for skip_question, never touched at all, see room-actions/index.ts).
  // Passing Date.now() + seconds*1000 directly sidesteps reading that
  // stale value.
  const startTimer = (deadline?: number) => {
    timerStopRef.current?.();
    timerStopRef.current = null;
    // Never run a countdown for a room this screen didn't enter.
    if (!isOwn()) return;
    // Relaxed room (the default): no countdown at all — everyone answers
    // at their own pace.
    const currentRoom = useRoomStore.getState().room;
    const seconds = roomTimerSeconds(currentRoom);
    if (!seconds) {
      lastDeadlineRef.current = null;
      progressAnim.stopAnimation();
      progressAnim.setValue(1);
      return;
    }
    if (deadline === undefined) {
      // lib/partyFlow.ts answerDeadline: a stale anchor (an older round's
      // stamp, e.g. after re-entering mid-game) starts a fresh countdown
      // instead of an already-expired one.
      deadline = answerDeadline({ anchorIso: currentRoom?.round_advanced_at, seconds, nowMs: Date.now() });
    }

    lastDeadlineRef.current = deadline;
    const msRemaining = Math.max(0, deadline - Date.now());
    progressAnim.stopAnimation();
    progressAnim.setValue(Math.min(1, msRemaining / (seconds * 1000)));
    Animated.timing(progressAnim, {
      toValue: 0,
      duration: msRemaining,
      useNativeDriver: false,
    }).start();

    // startCountdown (lib/roomGuards.ts): the interval handle exists before
    // the first tick, and expiry fires exactly once — a deadline that has
    // already passed used to fire handleTimeUp synchronously AND again on
    // the first interval tick (two "(no answer)" rows).
    let lastRemaining = Infinity;
    timerStopRef.current = startCountdown(
      deadline,
      (remaining) => {
        if (remaining !== lastRemaining) {
          if (remaining <= 5 && remaining > 0) { safeImpact(Haptics.ImpactFeedbackStyle.Light); playSound("tick"); }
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
    progressAnim.stopAnimation();
  };

  const handleTimeUp = () => {
    submitAnswer(true);
  };

  // ── Room actions ───────────────────────────────────────────────
  const enterRoom = (roomRow: Room, host: boolean) => {
    // Own the room before it lands in the shared store, so this screen's
    // effects recognize it on the very first render with it.
    ownRoomIdRef.current = roomRow.id;
    roundEpochRef.current += 1;
    submittedQuestionIdRef.current = null;
    // Baseline is taken from the room row on the first effect run.
    roundAdvanceRef.current = initialRoundAdvanceState();
    // This room's own question is the skip-detection baseline — never the
    // previous room's (that misread a new room as a "skipped question").
    skipDetectRef.current = { questionId: roomRow.question_id ?? null, roundNumber: roomRow.round_number };
    setRoom(roomRow);
    setIsHost(host);
    lastRoundNumberRef.current = roomRow.round_number;
    activeQuestionIdRef.current = roomRow.question_id ?? null;
    refetchParticipants();

    const channel = roomsApi.subscribeToRoom(roomRow.id, {
      onParticipantJoin: refetchParticipants,
      onParticipantUpdate: refetchParticipants,
      onAnswerNew: refetchAnswers,
      onVoteUpdate: refetchAnswers,
      onRoomUpdate: (payload: any) => {
        if (PARTY_PERF_ENABLED) markRoomUpdateForPerf(useRoomStore.getState().room, payload.new as Room);
        useRoomStore.getState().setRoom(payload.new as Room);
      },
    });
    setChannel(channel);

    if (roomRow.phase === "playing") {
      setPhase("answering");
      startTimer();
      // Back in a running round ("Zurück ins Spiel", app restart): an
      // answer already sent for this question counts — straight to voting.
      void restoreOwnAnswer(roomRow);
    } else {
      setPhase(roomRow.phase === "ended" ? "scoreboard" : "lobby");
    }
  };

  const restoreOwnAnswer = async (roomRow: Room) => {
    if (!currentUser || !roomRow.question_id) return;
    try {
      const answered = await answersApi.hasOwnRoomAnswer(roomRow.question_id, roomRow.id);
      const now = useRoomStore.getState().room;
      if (!answered || !isOwn() || now?.question_id !== roomRow.question_id) return;
      submittedQuestionIdRef.current = roomRow.question_id;
      stopTimer();
      await refetchAnswers();
      if (isOwn()) setPhase("voting");
    } catch {
      // Best-effort — worst case the player sees the question again.
    }
  };

  // Plain-words create/join/start errors (lib/roomErrors.ts) instead of
  // one generic "didn't work" for a rate limit, a full room, a typo …
  const explainRoomError = (err: unknown, fallbackTitle: string, fallbackMsg: string) => {
    const text = roomErrorText(roomErrorKind(err), t.partyFlow.errors, err);
    showAlert(text ? "" : fallbackTitle, text ?? fallbackMsg);
  };

  // Entry phase, step 1 (mode card tap). Both room-size cards (group/big)
  // require login — see room-actions/index.ts's create_room, which
  // requires a resolved user unconditionally now. Used to also let a
  // logged-out player through for "duel" (2er) with just a nickname; that
  // guest-hosting path was removed along with the duel card itself.
  const handleSelectRoomMode = (m: PartyRoomMode) => {
    console.log("[Party] handleSelectRoomMode called", { modeId: m.id, userId: currentUser?.id ?? null });
    if (!currentUser) {
      // showAlert, not Alert.alert — react-native-web's Alert.alert is a
      // total no-op (node_modules/react-native-web/.../Alert/index.js is
      // literally `static alert() {}`), so on web this branch used to
      // silently swallow the tap: no dialog, no callback, nothing
      // visibly happens, and setSelectedRoomMode below never runs. See
      // lib/alert.ts for the full story — same bug class as the admin
      // delete-answers issue documented there.
      showAlert(t.party.notLoggedInTitle, t.party.createNotLoggedInMsg);
      return;
    }
    setSelectedRoomMode(m);
    console.log("[Party] selectedRoomMode set", m.id);
  };

  // arenaId comes straight from whichever category card was tapped (see
  // the entry-phase, step 2 card list below) — "mixed" (Freies Spiel) maps
  // to no category filter, every other id is a real Arena (lib/arenas.ts).
  // The room's max_players comes from whichever mode card was tapped in
  // step 1 (selectedRoomMode); total_rounds/voting_seconds are no longer
  // sent from here at all — room-actions/index.ts's create_room now
  // derives both itself from max_players (see its comments for the
  // per-mode reasoning), so this is the single source of truth instead of
  // being silently overridden by a client-sent value.
  const handleCreate = async (arenaId: string) => {
    console.log("[Party] handleCreate called", { userId: currentUser?.id ?? null, busy, arenaId, roomMode: selectedRoomMode?.id ?? null });

    // Defensive, not reachable from the UI — the category grid only
    // renders once selectedRoomMode is set, and handleSelectRoomMode
    // above already turned away a logged-out tap before that.
    if (!currentUser) {
      console.log("[Party] handleCreate blocked: no authenticated user");
      showAlert(t.party.notLoggedInTitle, t.party.createNotLoggedInMsg);
      return;
    }
    if (busy) return;
    const maxPlayers = selectedRoomMode?.maxPlayers ?? 8;

    setBusy(true);
    setPendingArenaId(arenaId);
    try {
      const roomRow = await roomsApi.create({
        tier: "standard",
        mode: "party",
        max_players: maxPlayers,
        category: arenaId === "mixed" ? undefined : arenaId,
      });
      console.log("[Party] room created", roomRow?.id, roomRow?.code);
      enterRoom(roomRow as Room, true);
    } catch (err) {
      if (alertIfUgcError(err, t)) return;
      // roomsApi.create's error already carries the server's actual
      // response body (see lib/supabase.ts: `room-actions ${status}: ${body}`)
      // — logged in full here since this is exactly the kind of failure
      // (a rejected create_room call — bad max_players, a missing SQL
      // migration column, etc.) that otherwise only ever shows up as
      // "nothing happened" to whoever's testing.
      console.error("[Party] handleCreate failed:", err instanceof Error ? err.message : err);
      // showAlert, not Alert.alert — see handleSelectRoomMode's comment
      // above; the same no-op-on-web bug was still here, making a real
      // create_room rejection (e.g. a not-yet-run SQL migration) look
      // exactly like the button doing nothing at all.
      explainRoomError(err, t.party.createFailedTitle, t.party.createFailedMsg);
    } finally {
      setPendingArenaId(null);
      setBusy(false);
    }
  };

  const handleJoin = async (codeOverride?: string, opts?: { rejoin?: boolean; guestName?: string | null }) => {
    const code = (codeOverride ?? joinInput).trim().toUpperCase();
    const trimmedGuestName = (opts?.guestName ?? guestName).trim();
    console.log("[Party] handleJoin called", { code, userId: currentUser?.id ?? null, busy });

    if (code.length < 6) {
      // showAlert, not Alert.alert — react-native-web no-op, see
      // handleSelectRoomMode's comment above for the full story.
      showAlert(t.party.invalidCodeTitle, t.party.invalidCodeMsg);
      return;
    }
    // No account required to join (unlike create) — a guest just needs a
    // nickname; see supabase/functions/room-actions/index.ts join_room.
    if (!currentUser && !trimmedGuestName) return;
    if (busy) return;
    setBusy(true);
    try {
      const roomRow = await roomsApi.join(code, currentUser ? undefined : trimmedGuestName, "party", opts?.rejoin);
      console.log("[Party] joined room", roomRow?.id, roomRow?.code);
      // Still checked even though expected_mode:"party" above now makes
      // join_room reject a couple room server-side before ever inserting a
      // room_participants row — this covers the window where an
      // already-deployed (not yet redeployed) function still ignores
      // expected_mode entirely and returns the room as before.
      if (roomRow.mode === "couple") {
        showAlert("", t.party.wrongModeCoupleMsg);
        router.push({ pathname: "/(tabs)/play/couple", params: { prefillCode: code } });
        return;
      }
      enterRoom(roomRow as Room, roomRow.host_id === currentUser?.id);
      // A guest comes back under the same nickname ("Zurück ins Spiel").
      if (!currentUser) {
        if (!guestName.trim()) setGuestName(trimmedGuestName);
        useLastRoomStore.getState().remember({ code: roomRow.code, mode: "party", roomId: roomRow.id, guestName: trimmedGuestName });
      }
    } catch (err) {
      if (alertIfUgcError(err, t)) return;
      // "Room mode mismatch" (see join_room's expected_mode check) means
      // this code belongs to some other mode — the rejection itself never
      // says which one, so get_room_mode_by_code (supabase/sql/
      // room_join_routing.sql) looks it up directly rather than assuming
      // couple, the only other mode that existed when this redirect was
      // first written (that used to send every whosaidit/impostor/guessme
      // code here too).
      if (err instanceof Error && err.message.includes("Room mode mismatch")) {
        let actualMode: string | null = null;
        try {
          actualMode = await roomsApi.getModeByCode(code);
        } catch (lookupErr) {
          console.error("[Party] getModeByCode failed:", lookupErr instanceof Error ? lookupErr.message : lookupErr);
        }
        switch (actualMode) {
          case "couple":
            showAlert("", t.party.wrongModeCoupleMsg);
            router.push({ pathname: "/(tabs)/play/couple", params: { prefillCode: code } });
            break;
          case "whosaidit":
            router.push({ pathname: "/(tabs)/play/whosaidit", params: { prefillCode: code } });
            break;
          case "impostor":
            router.push({ pathname: "/(tabs)/play/impostor", params: { prefillCode: code } });
            break;
          case "guessme":
            router.push({ pathname: "/(tabs)/play/guessme", params: { prefillCode: code } });
            break;
          default:
            // Lookup failed, or the code matched no active room at all
            // (e.g. it expired between the join attempt and this lookup) —
            // no mode to route to, so just say so instead of guessing.
            showAlert("", t.party.wrongModeUnknownMsg);
        }
        return;
      }
      console.error("[Party] handleJoin failed:", err instanceof Error ? err.message : err);
      explainRoomError(err, t.party.invalidCodeTitle, t.party.invalidCodeMsg);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (typeof prefillCode === "string" && prefillCode) {
      setJoinInput(prefillCode.toUpperCase().slice(0, 6));
    }
  }, [prefillCode]);

  useEffect(() => {
    if (typeof autoJoin !== "string" || !autoJoin || autoJoinDoneRef.current === autoJoin) return;
    if (room || busy || !currentUser) return;
    autoJoinDoneRef.current = autoJoin;
    void handleJoin(autoJoin);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoJoin, room, busy, currentUser?.id]);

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
      await shareRoomInvite(t.party.shareMessage(room.code), "party", room.id);
    } catch {
      // Best-effort — the user may have dismissed the share sheet.
    }
  };

  const handleStartGame = async () => {
    if (!room || busy) return;
    setBusy(true);
    try {
      await roomsApi.startGame(room.id, hostToken ?? undefined);
      // Realtime onRoomUpdate flips room.phase -> "playing"; the effect
      // above drives the local phase transition for every client.
    } catch (err) {
      // A double tap (already started) needs no message; anything else
      // (rate limit, connection) is said in plain words.
      const kind = roomErrorKind(err);
      if (kind !== "already_started" && kind !== "unknown") explainRoomError(err, t.party.createFailedTitle, t.party.createFailedMsg);
    } finally {
      setBusy(false);
    }
  };

  const submitAnswer = async (timedOut = false) => {
    // A timer or tap for a room this screen didn't enter — never write into it.
    if (!isOwn()) { stopTimer(); return; }
    const currentRoom = useRoomStore.getState().room;
    const questionId = currentRoom?.question_id ?? null;
    // At most one answer per question from this client: a timeout after the
    // player's own submit (or a second timeout) sends nothing.
    if (!canSubmitAnswer({
      questionId,
      submittedQuestionId: submittedQuestionIdRef.current,
      timedOut,
      alreadyAnsweredOnServer: false,
    })) {
      stopTimer();
      // Already answered this question: don't leave the player stuck in
      // "answering" with a dead button — move on to voting, same as after a
      // normal submit. (No question at all: nothing to do, as before.)
      if (questionId) {
        setInput("");
        await refetchAnswers();
        if (isOwn()) setPhase("voting");
      }
      return;
    }
    // Claimed synchronously, before any await — a concurrent second call
    // (tap + timeout in the same moment) is rejected by the check above.
    submittedQuestionIdRef.current = questionId;
    if (!timedOut) { safeImpact(Haptics.ImpactFeedbackStyle.Medium); playSound("submit"); }
    stopTimer();
    const typed = inputRef.current.trim();
    const text = typed || t.common.noAnswer;

    // The "(no answer)" fallback is only for a player who really didn't
    // answer: if the server already has this user's answer for the question
    // (e.g. an earlier submit whose response got lost), the timeout writes
    // nothing. On a failed check, the fallback is still sent — never worse
    // than before.
    let skipInsert = false;
    if (timedOut && currentRoom && questionId) {
      try {
        skipInsert = !canSubmitAnswer({
          questionId,
          submittedQuestionId: null,
          timedOut,
          alreadyAnsweredOnServer: await answersApi.hasOwnRoomAnswer(questionId, currentRoom.id),
        });
      } catch {
        skipInsert = false;
      }
      if (!isOwn()) return;
    }

    if (currentRoom?.question_id && !skipInsert) {
      try {
        const real = await answersApi.submit({
          question_id: currentRoom.question_id,
          text,
          style: null,
          language: lang.toLowerCase() as Enums<"language_code">,
          room_id: currentRoom.id,
          guest_name: currentUser ? undefined : guestName.trim() || undefined,
        });
        myAnswerId.current = real.id;
        if (typed) {
          addAnswerToHistory({
            question: questionText,
            answer: text,
            style: null,
            xp: 10,
            date: new Date().toISOString(),
            won: false,
          });
        }
      } catch (err) {
        // Was previously a silent best-effort catch — logged now because a
        // swallowed insert failure here (RLS, network, etc.) is exactly
        // what would make this player's answer never exist server-side
        // while their own client still moves on to voting as if it had.
        console.error("[Party] submitAnswer: answers.submit() FAILED", err);
        const kind = classifyUgcError(err);
        if (kind) showAlert("", ugcErrorMessage(err, t.safety) ?? "");
        // Rejected by the content filter: nothing was saved — keep the
        // player on this question with their text to edit, release the
        // one-submit lock, and resume the round's original countdown.
        // (A timeout never lands here: its "(no answer)" text passes.)
        if (kind === "disallowed" && !timedOut && isOwn()) {
          submittedQuestionIdRef.current = null;
          if (lastDeadlineRef.current) startTimer(lastDeadlineRef.current);
          return;
        }
      }
    }

    setInput("");
    inputRef.current = "";
    setHasVoted(false);
    await refetchAnswers();
    setPhase("voting");
    live.refreshProgress();
  };

  // ── Vote ───────────────────────────────────────────────────────
  const handleVote = async (answerId: string) => {
    if (hasVoted) return;
    const currentRoom = useRoomStore.getState().room;
    if (!currentRoom) return;
    safeImpact(Haptics.ImpactFeedbackStyle.Medium);
    playSound("vote");
    setHasVoted(true, answerId);
    setAnswers(answers.map((a) => (a.id === answerId ? { ...a, vote_count: a.vote_count + 1 } : a)));
    try {
      await answersApi.vote(answerId, currentRoom.id);
    } catch (err) {
      if (alertIfUgcError(err, t)) {
        setHasVoted(false);
        void refetchAnswers();
        return;
      }
      // Best-effort; the next answers/vote realtime event reconciles this.
    }
  };

  // ── Host: end the current round (picks winner, advances or ends game) ──
  const handleNextRound = async () => {
    if (!room || busy) return;
    setBusy(true);
    partyPerf.mark("close_round", "action", room.round_number);
    try {
      const result = await roomsApi.closeRound(room.id, hostToken ?? undefined);
      partyPerf.mark("close_round", "request_done", room.round_number);
      if (result.already_closed) {
        // Lost the server-side claim (room-actions/index.ts close_round's
        // atomic phase='scoring' guard) — someone/something else already
        // closed this round. Leave hostAppliedRoundEndRef false so the
        // round-change effect below resolves it the normal way, from the
        // realtime phase update, same as any non-host client.
        return;
      }
      // Realtime onRoomUpdate still drives round_number/phase for every
      // client, but the winner/tie *decision* comes only from this
      // response — never recomputed from local vote counts, which is what
      // let host and non-host clients disagree in the first place. A tie
      // is resolved (and round_number advanced) in this same close_round
      // call, so suppress the round-change effect's own re-derivation of
      // this round exactly like a normal, non-tie close.
      hostAppliedRoundEndRef.current = true;
      await applyRoundEnd(
        new Set((result.winners ?? []).map((w: { id: string }) => w.id)),
        !!result.is_tie
      );
    } catch {
      // Best-effort — host can just tap again. Leave
      // hostAppliedRoundEndRef false: if close_round actually succeeded
      // server-side but this client never saw the response, the
      // round-change effect still picks up the transition and resolves it
      // the same way every other client does.
    } finally {
      setBusy(false);
    }
  };

  // ── Leave the scoreboard for the next round — applied locally on every
  // client, either by the host directly tapping "Neue Runde" or by
  // everyone else reacting to room.round_advanced_at changing (see the
  // round-advance effect below). round_number/question_id already moved
  // server-side when close_round ran; this only resets local round UI
  // state.
  //
  // `timerDeadline` is passed only by handleNewRound (the host's own tap)
  // — see startTimer's comment for why reading room.round_advanced_at at
  // that instant would be stale. The round_advanced_at-reactive effect
  // below calls this with no argument, since by the time it fires
  // room.round_advanced_at already IS the fresh value.
  const applyNewRound = (timerDeadline?: number) => {
    if (!isOwn()) return;
    // Any applyRoundEnd still in flight belongs to the previous round now.
    roundEpochRef.current += 1;
    stopReveal();
    setRevealStage("done");
    resetRound();
    myAnswerId.current = null;
    // room.question_id already advanced to this round back when
    // close_round ran — only now is it correct to start treating it as
    // "the question currently being played" (see activeQuestionIdRef).
    activeQuestionIdRef.current = useRoomStore.getState().room?.question_id ?? null;
    setRoundResult(null);
    setInput("");
    if (PARTY_PERF_ENABLED) {
      partyPerf.mark("next_round", "state_applied", useRoomStore.getState().room?.round_number);
      perfVisibleRef.current = "next_round";
    }
    setPhase("answering");
    startTimer(timerDeadline);
  };

  // Signals every other client to leave the scoreboard for the next round
  // — a real `rooms.round_advanced_at` write (room-actions/index.ts's
  // advance_round), not a bare Realtime broadcast. A broadcast only ever
  // confirms the Realtime *server* received it, never that a given
  // client's socket was actually listening at that exact instant (e.g.
  // briefly reconnecting) — that gap was silently stranding non-host
  // players on the previous round's scoreboard forever, with no way to
  // recover (the "Continue" button only ever renders for the host). This
  // DB write instead rides the same `rooms` UPDATE subscription round-end
  // (round_number/phase) already relies on, so a client that missed it
  // still picks it up on its next reconnect. One retry on failure — cheap,
  // and advance_round is safe to call twice (it only ever bumps a
  // timestamp).
  const signalRoundAdvance = async () => {
    const currentRoom = useRoomStore.getState().room;
    if (!currentRoom) return;
    try {
      await roomsApi.advanceRound(currentRoom.id, hostToken ?? undefined);
      partyPerf.mark("next_round", "request_done", currentRoom.round_number);
    } catch (err) {
      console.error("[Party] advance_round signal failed, retrying:", err);
      try {
        await roomsApi.advanceRound(currentRoom.id, hostToken ?? undefined);
      } catch (retryErr) {
        console.error("[Party] advance_round signal retry also failed:", retryErr);
      }
    }
  };

  // ── Host only: starts the next round for everyone at once ──────────
  const handleNewRound = async () => {
    if (!isHost || busy) return;
    // signalRoundAdvance's DB write (round_advanced_at = now()) hasn't
    // happened yet at this point — applyNewRound's default deadline would
    // read the PREVIOUS round's stale room.round_advanced_at. Date.now()
    // here is what the server is about to stamp anyway (this client IS
    // the one causing that write), just without waiting on the round trip.
    partyPerf.mark("next_round", "action", useRoomStore.getState().room?.round_number);
    const nextSeconds = roomTimerSeconds(useRoomStore.getState().room);
    applyNewRound(nextSeconds ? Date.now() + nextSeconds * 1000 : undefined);
    signalRoundAdvance();
  };

  // ── Host only: swaps the current round's question for a different
  // random one from the same pool, without advancing round_number — see
  // supabase/functions/room-actions/index.ts's skip_question. Server-
  // capped at 1/round (409 once room.question_skipped_round already
  // equals room.round_number); the button itself is hidden past that
  // point too (see the style/answering render below), so reaching the
  // 409 at all means a race (e.g. a double-tap before the first response
  // lands) — best-effort like every other host action here, no error UI.
  // Applies the returned room directly for instant feedback rather than
  // waiting on the realtime echo.
  const handleSkipQuestion = async () => {
    if (!isHost || !room || busy) return;
    setBusy(true);
    try {
      const updated = await roomsApi.skipQuestion(room.id, hostToken ?? undefined);
      if (updated) useRoomStore.getState().setRoom(updated);
    } catch {
      // Best-effort — the room stays on its current question; host can retry.
    } finally {
      setBusy(false);
    }
  };

  const handleLeave = () => {
    // Host leaving ends the room for everyone, not just this client — see
    // room-actions/index.ts's end_room. Every host-only action (advancing
    // a round, skipping a question) already made the room unusable for
    // whoever's left the
    // moment the host walked away; this just makes that visible to them
    // instead of leaving them waiting on a room nothing can ever move
    // again. Fire-and-forget: this client's own screen leaves immediately
    // either way (leaveRoom() below unsubscribes before any echo of this
    // could arrive), and if the call fails the room is simply abandoned
    // silently, same as the old fully-local-only behavior — never worse.
    const currentRoom = useRoomStore.getState().room;
    // Only this screen's own room is ended/left — if another mode's screen
    // owns the room in the shared store by now, it must stay untouched.
    const ownsStoreRoom = isOwn();
    if (ownsStoreRoom && isHost && currentRoom) {
      roomsApi.endRoom(currentRoom.id, hostToken ?? undefined).catch(() => {});
    }
    leaveRoomLocally();
  };

  // Everything handleLeave does EXCEPT ending the room for everyone — only
  // this client unsubscribes and resets. Used by PartyDailyHandoff's Daily
  // CTA, which must never close the room or cut other players off from
  // the results, not even for the host. handleLeave's own behavior is
  // unchanged (it calls endRoom first, then exactly this).
  const leaveRoomLocally = () => {
    // Shared stores (room/channel, game answers) are only cleared when they
    // still hold this screen's room.
    if (isOwn()) {
      leaveRoom();
      resetRound();
    }
    resetLocalRoomState();
    setSelectedRoomMode(null);
    setJoinInput("");
    progressAnim.setValue(1);
  };

  // This screen's own, local-only game state back to the entry screen —
  // never touches the shared room/game stores. Used by handleLeave, and on
  // its own when another mode's screen has taken over the shared room store
  // (effect below): this screen's game is over then, but the other game
  // must keep running untouched.
  const resetLocalRoomState = () => {
    stopTimer();
    stopReveal();
    setRevealStage("done");
    ownRoomIdRef.current = null;
    roundEpochRef.current += 1;
    submittedQuestionIdRef.current = null;
    roundAdvanceRef.current = initialRoundAdvanceState();
    skipDetectRef.current = null;
    lastRoundNumberRef.current = null;
    autoClosedRoundRef.current = null;
    myAnswerId.current = null;
    setRoundResult(null);
    setPhase("entry");
    setInput("");
  };

  // P1.10 — GameHUD's exit "✕" had no confirmation at all, native to every
  // screen that renders it: a mis-tap (it sits 30x30 right next to the lang
  // pill) instantly ran handleLeave, which for the host means
  // roomsApi.endRoom — the room is gone for every other participant with
  // no undo. Only the host is gated; a non-host leaving only affects their
  // own client, same as before.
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

  const switchLang = (l: Lang) => {
    if (l === lang) return;
    Animated.sequence([
      Animated.timing(fadeAnim, { toValue: 0, duration: 100, useNativeDriver: true }),
      Animated.timing(fadeAnim, { toValue: 1, duration: 200, useNativeDriver: true }),
    ]).start();
    setLang(l);
  };

  const isRtl      = lang === "AR";
  const langKey    = lang.toLowerCase() as "de" | "ar" | "en";
  const sortedParticipants = [...participants].sort((a, b) => b.score - a.score);

  // ── Live table state: who's here, who has voted (lib/useRoomLive.ts,
  // supabase/sql/party_rescue.sql) ───────────────────────────────
  const ownRoomNow = isOwnRoom(room?.id, ownRoomIdRef.current);
  const inRoom = !!room && ownRoomNow && phase !== "entry" && room.phase !== "ended";
  // Crew-size rooms only for the per-player list — in a Big Party (up to
  // 100) the vote count and the host's button already say enough.
  const smallRoom = (room?.max_players ?? 8) <= 8;
  const live = useRoomLive(inRoom ? room?.id : null, {
    presenceEnabled: inRoom,
    progressEnabled: inRoom && smallRoom && phase === "voting",
    progressKey: room ? `${room.round_number}:${room.question_id ?? ""}:${phase}` : null,
  });
  // A vote landed (answers refetch) — re-read who has voted right away.
  useEffect(() => {
    if (phase === "voting" && smallRoom) live.refreshProgress();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [answers, phase]);
  livePresenceRef.current = live.presence;
  const timerSeconds = roomTimerSeconds(room);
  const hostName = participants.find((p) => !!room?.host_id && p.user_id === room.host_id)?.username ?? "?";
  const votingWait = phase === "voting" && hasVoted && live.progress
    ? waitingOn({
        playerIds: participants.map((p) => p.user_id),
        progress: live.progress,
        presence: live.presence,
        kind: "acted",
      })
    : null;
  const waitingPlayers = participants
    .filter((p) => !!p.user_id)
    .map((p) => ({ userId: p.user_id as string, name: p.username ?? "?", avatarUrl: p.avatar_url ?? null }));

  // ── "Zurück ins Spiel": the room this device was last playing in, if
  // it's still running (checked against the server once per entry visit).
  const lastRoom = useLastRoomStore((st) => st.last);
  const [resumeMode, setResumeMode] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    setResumeMode(null);
    if (phase !== "entry" || !canOfferResume(lastRoom, Date.now(), room?.id ?? null)) return;
    (async () => {
      try {
        const mode = await roomsApi.getModeByCode(lastRoom!.code);
        if (cancelled) return;
        if (!mode) { useLastRoomStore.getState().forget(lastRoom!.roomId); return; }
        setResumeMode(mode);
      } catch {
        // Offline — just don't offer it this time.
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, lastRoom?.roomId]);
  const resumeTitleFor = (mode: string): string =>
    mode === "whosaidit" ? t.whosaidit.entryTitle :
    mode === "impostor"  ? t.impostor.entryTitle :
    mode === "guessme"   ? t.guessme.entryTitle :
    mode === "couple"    ? t.couple.cardTitle :
    "Party";
  const handleResume = () => {
    if (!lastRoom || !resumeMode) return;
    if (resumeMode === "party") {
      // A guest without a remembered nickname: fill the code in and let
      // them type the name, instead of silently doing nothing.
      if (!currentUser && !lastRoom.guestName && !guestName.trim()) {
        setJoinInput(lastRoom.code);
        return;
      }
      void handleJoin(lastRoom.code, { rejoin: true, guestName: lastRoom.guestName ?? undefined });
      return;
    }
    const params = { autoJoin: lastRoom.code };
    switch (resumeMode) {
      case "couple": router.push({ pathname: "/(tabs)/play/couple", params }); break;
      case "whosaidit": router.push({ pathname: "/(tabs)/play/whosaidit", params }); break;
      case "impostor": router.push({ pathname: "/(tabs)/play/impostor", params }); break;
      case "guessme": router.push({ pathname: "/(tabs)/play/guessme", params }); break;
      default: break;
    }
  };
  // Host's manual "end round" control — deliberately withheld until voting
  // is both reachable AND actually underway (phase 'voting' plus at least
  // one cast vote), not just whenever room.phase === 'playing' (that alone
  // covers style/answering too, since the server has no separate phase for
  // them). Before this, the button was live from the moment a round
  // started; any tap during style/answering — habit, mis-tap, anything —
  // called close_round with zero answers/votes in and ended the round
  // instantly, before voting was ever visible. The auto-close-on-all-voted
  // effect above is the primary path now; this button is only a fallback
  // for a straggler who never votes.
  const roundVoteCount = answers.reduce((sum, a) => sum + (a.vote_count ?? 0), 0);
  const canControlRound = isHost && room?.phase === "playing" && phase === "voting" && roundVoteCount > 0;
  const maxRoundVotes = roundResult?.winners[0]?.votes || 1;
  // The player's own winning entry this round, if any — feeds both the
  // per-card "Teilen" button and the off-screen ShareCard below.
  const myWin = roundResult?.winners.find((w) => w.isMine) ?? null;
  // Bug #6: same, for a round I answered but didn't win — revealList
  // (losers only, see startReveal) persists past the ranking animation
  // into finale/done, same as myWin's roundResult does.
  const myLoserEntry = revealList.find((c) => c.isMine) ?? null;

  // ── GameHUD props — pure display mapping over already-existing state.
  // See components/GameHUD.tsx. Entry phase keeps its own topBar below
  // (it carries feedTopBtn, which GameHUD's prop set has no slot for) —
  // GameHUD covers lobby through scoreboard/ended only. Party never
  // tracks/shows a round number anywhere today, so hudRoundLabel has no
  // equivalent here (unlike the other four modes).
  const hudPhaseLabel =
    phase === "voting"     ? t.common.voteForBest :
    phase === "scoreboard" ? (room?.phase === "ended" ? t.party.gameOverTitle : t.party.scoreboard) :
    undefined;
  const hudTimerSeconds = phase === "answering" && timerSeconds ? timeLeft : undefined;
  const hudStatusLabel = phase === "answering" && !timerSeconds ? t.partyFlow.relaxedBadge : undefined;

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <ComboBadge streak={winStreak} label={t.common.comboBadge(winStreak)} top={insets.top + 8} isRtl={isRtl} />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 12 }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* ── Top bar / HUD ───────────────────────────────── */}
        {phase === "entry" ? (
          <View style={[styles.topBar, flexRow(isRtl)]}>
            <Text style={styles.wordmark}>Party</Text>
            <View style={styles.topRight}>
              {/* Global notification entry point (UX revision, 2026-09-23)
                  — same slot the old "go to feed" shortcut used (Feed is a
                  bottom tab again, so that shortcut is redundant now).
                  KNOWN LIMITATION: entry phase only, same restriction that
                  shortcut already had — once in an active room, this
                  screen switches to components/GameHUD.tsx (shared with
                  couple/whosaidit/impostor/guessme), whose fixed 3-slot
                  layout (exit / title+code / one status chip) has no free
                  corner for a bell without changing that shared component
                  for four other game modes this task never asked about.
                  So the bell is NOT visible for most of an active Party
                  session — see this feature's report. */}
              <NotificationBell lang={lang} compact />
              <View style={styles.langPill}>
                {LANGS.map((l) => (
                  <TouchableOpacity key={l} onPress={() => switchLang(l)}
                    style={[styles.langBtn, lang === l && styles.langBtnOn]} activeOpacity={0.7}>
                    <Text style={[styles.langTxt, lang === l && styles.langTxtOn]}>{l}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          </View>
        ) : (
          <GameHUD
            isRtl={isRtl}
            modeTitle="Party"
            roomCode={room?.code}
            phaseLabel={hudPhaseLabel}
            timerSeconds={hudTimerSeconds}
            timerProgress={phase === "answering" && timerSeconds ? progressAnim : undefined}
            statusLabel={hudStatusLabel}
            onExit={handleExitPress}
            accentColor={Colors.accent}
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
        )}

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

        {canControlRound && (
          <TouchableOpacity style={styles.hostNextBtn} onPress={() => handleNextRound()} disabled={busy} activeOpacity={0.85}>
            {busy
              ? <ActivityIndicator size="small" color={Colors.accent} />
              : <Text style={styles.hostNextBtnTxt}>👑 {t.party.endVotingBtn}</Text>
            }
          </TouchableOpacity>
        )}

        <Animated.View style={{ opacity: fadeAnim }}>

          {/* ════════════════════════════════════════════════
              PHASE: ENTRY
          ════════════════════════════════════════════════ */}
          {phase === "entry" && !selectedRoomMode && (
            <View style={styles.entryWrap}>
              {/* Hero banner — full-bleed (negative margin cancels
                  styles.content's paddingHorizontal), title over a
                  transparent-to-bg fade so it melts into the page instead
                  of sitting in a hard-edged box. No real artwork yet — see
                  assets/companions/README.md. Once party_hero.png exists,
                  drop it in as an absoluteFill Image ABOVE the tint
                  gradient and BELOW the fade gradient, both below. */}
              <View style={styles.heroBanner}>
                <LinearGradient
                  colors={["#3B2A6B", "#18102C"]}
                  start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
                  style={StyleSheet.absoluteFill}
                />
                <LinearGradient
                  colors={["transparent", Colors.bg]}
                  style={StyleSheet.absoluteFill}
                />
                <View style={styles.heroContent}>
                  <Text style={[styles.heroTitle, isRtl && styles.rtl]}>{t.party.playWithFriends}</Text>
                  <Text style={[styles.heroSub, isRtl && styles.rtl]}>{t.party.playerCount}</Text>
                </View>
              </View>

              <View style={styles.entryBelowHero}>
                {/* Not logged in: a nickname is required to join (any mode
                    — see room-actions/index.ts join_room), which is the
                    only thing a logged-out player can do here now (every
                    room-size/Paar card requires login — see
                    handleSelectRoomMode). Kept above the join row below
                    rather than moved into that card, since it used to also
                    cover creating a duel/2er room as a guest and there's no
                    strong reason to relocate it now that that's gone. */}
                {!currentUser && (
                  <TextInput
                    style={[styles.guestNameInput, isRtl && styles.rtl]}
                    placeholder={t.party.guestNamePlaceholder}
                    placeholderTextColor={Colors.muted}
                    value={guestName}
                    onChangeText={(text) => setGuestName(text.slice(0, 20))}
                    maxLength={20}
                  />
                )}

                {/* ════════════════════════════════════════════════
                    Party tab, top to bottom: "Zurück ins Spiel" (only while
                    a room this device was in is still running), "Wie viele
                    seid ihr?" (sorts the cards, hides nothing), the hand of
                    game cards (components/GameCard.tsx — every mode on equal
                    footing, same destinations as before: Crew/Big Party open
                    the category step via handleSelectRoomMode, the other
                    modes their own screens, Couple its two sub-modes), then
                    join by code and Discover, unchanged. Step 2's arena
                    picker below still uses modeGrid/modeCardWrap/
                    entryModeCard* as before. */}

                {/* ── Zurück ins Spiel — the room this device was last
                    playing in, still running (see resumeMode above). ── */}
                {resumeMode && lastRoom && (
                  <View style={styles.resumeCard}>
                    <View style={[styles.resumeRow, flexRow(isRtl)]}>
                      <View style={styles.resumeTextCol}>
                        <Text style={[styles.resumeTitle, isRtl && styles.rtl]}>{t.partyFlow.resumeTitle}</Text>
                        <Text style={[styles.resumeSub, isRtl && styles.rtl]} numberOfLines={1}>
                          {t.partyFlow.resumeSub(resumeTitleFor(resumeMode), lastRoom.code)}
                        </Text>
                      </View>
                      <TouchableOpacity
                        onPress={() => { useLastRoomStore.getState().forget(lastRoom.roomId); setResumeMode(null); }}
                        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                        accessibilityRole="button"
                        accessibilityLabel={t.partyFlow.resumeDismiss}
                      >
                        <Text style={styles.resumeDismiss}>✕</Text>
                      </TouchableOpacity>
                    </View>
                    <TouchableOpacity onPress={handleResume} disabled={busy} activeOpacity={0.85}>
                      <View style={styles.resumeBtn}>
                        {busy
                          ? <ActivityIndicator color={TextOnGold} />
                          : <Text style={styles.resumeBtnTxt}>{t.partyFlow.resumeBtn}</Text>}
                      </View>
                    </TouchableOpacity>
                  </View>
                )}

                {/* ── Wie viele seid ihr? — sorts the games below so the
                    ones that fit come first (nothing is hidden). ── */}
                <Text style={[styles.hubLabel, isRtl && styles.rtl]}>{t.partyFlow.hub.howMany}</Text>
                <View style={[styles.countRow, flexRow(isRtl)]}>
                  {PLAYER_COUNT_BUCKETS.map((b) => {
                    const on = countBucket === b;
                    const label = b === "all" ? t.partyFlow.hub.countAll : b === "many" ? t.partyFlow.hub.countMany : b === "4" ? "4+" : b;
                    return (
                      <TouchableOpacity
                        key={b}
                        onPress={() => { safeImpact(Haptics.ImpactFeedbackStyle.Light); setCountBucket(b); }}
                        activeOpacity={0.8}
                        style={[styles.countChip, on && styles.countChipOn]}
                        accessibilityRole="button"
                        accessibilityState={{ selected: on }}
                      >
                        <Text style={[styles.countChipTxt, on && styles.countChipTxtOn]}>{label}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {/* ── Wählt euer Spiel — every game as a card from the same
                    deck as Heute's question card (components/GameCard.tsx).
                    Same destinations as before: Crew/Big Party open the
                    category step, the other modes their own screens, Couple
                    its two sub-modes. ── */}
                <Text style={[styles.hubLabel, isRtl && styles.rtl]}>{t.partyFlow.hub.title}</Text>
                <View style={[styles.cardGrid, flexRow(isRtl)]}>
                  {orderGamesForBucket(PARTY_GAMES, countBucket).map((g, i) => {
                    const copy = t.partyFlow.hub.modes[g.id];
                    const fits = gameFits(g, countBucket);
                    const minOfBucket = countBucket === "2" ? 2 : countBucket === "3" ? 3 : countBucket === "4" ? 4 : countBucket === "many" ? 9 : 0;
                    const tag = countBucket === "all"
                      ? null
                      : fits
                        ? { label: `${t.partyFlow.hub.fitsBadge} ✓`, tone: "fits" as const }
                        : minOfBucket < g.min
                          ? { label: t.partyFlow.hub.notYet(g.min), tone: "notYet" as const }
                          : null;
                    const onPress =
                      g.id === "crew" ? () => { const m = PARTY_ROOM_MODES.find((x) => x.id === "group"); if (m) handleSelectRoomMode(m); } :
                      g.id === "big" ? () => { const m = PARTY_ROOM_MODES.find((x) => x.id === "big"); if (m) handleSelectRoomMode(m); } :
                      g.id === "whosaidit" ? () => router.push("/(tabs)/play/whosaidit") :
                      g.id === "impostor" ? () => router.push("/(tabs)/play/impostor") :
                      g.id === "guessme" ? () => router.push("/(tabs)/play/guessme") :
                      undefined;
                    return (
                      <GameCard
                        key={g.id}
                        emoji={GAME_LOOK[g.id].emoji}
                        accent={GAME_LOOK[g.id].accent}
                        title={copy.title}
                        pitch={copy.pitch}
                        players={copy.players}
                        isRtl={isRtl}
                        tag={tag}
                        dimmed={!fits}
                        dealIndex={i}
                        onPress={onPress}
                        disabled={busy}
                      >
                        {g.id === "couple" && (
                          <View style={[styles.cardPills, flexRow(isRtl)]}>
                            <TouchableOpacity
                              onPress={() => router.push({ pathname: "/(tabs)/play/couple", params: { coupleMode: "new" } })}
                              activeOpacity={0.85}
                              style={[styles.cardPill, { borderColor: PartyModeColors.coupleNew.fill }]}
                            >
                              <Text style={styles.cardPillTxt} numberOfLines={1}>{COUPLE_NEW_EMOJI} {t.couple.newModeLabel}</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                              onPress={() => router.push({ pathname: "/(tabs)/play/couple", params: { coupleMode: "deep" } })}
                              activeOpacity={0.85}
                              style={[styles.cardPill, { borderColor: PartyModeColors.coupleDeep.fill }]}
                            >
                              <Text style={styles.cardPillTxt} numberOfLines={1}>{COUPLE_DEEP_EMOJI} {t.couple.deepModeLabel}</Text>
                            </TouchableOpacity>
                          </View>
                        )}
                      </GameCard>
                    );
                  })}
                </View>
                <Text style={[styles.relaxedNote, isRtl && styles.rtl]}>{t.partyFlow.hub.relaxedNote}</Text>

                {/* ── SECTION 3: JOIN BY CODE — unchanged content/logic,
                    still easy to find (own divider + dashed card), just no
                    longer interleaved with the mode cards above. ── */}
                <View style={[styles.dividerRow, flexRow(isRtl)]}>
                  <View style={styles.dividerLine} />
                  <Text style={styles.dividerTxt}>{t.party.orJoin}</Text>
                  <View style={styles.dividerLine} />
                </View>

                <View style={styles.inviteCard}>
                  <Text style={[styles.inviteLabel, isRtl && styles.rtl]}>{t.party.inviteLabel}</Text>
                  <View style={[styles.joinRow, flexRow(isRtl)]}>
                    <TextInput
                      // P1.10 — a join code is always LTR/uppercase-alnum
                      // regardless of app language; flipping writingDirection
                      // to rtl here (as isRtl && styles.rtl did) reverses
                      // caret/insertion order as the player types.
                      style={styles.codeInput}
                      placeholder={t.party.codePlaceholder}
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
                      <Text style={styles.joinBtnTxt}>{t.party.join}</Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {/* ── SECTION 4: DISCOVER — Zeitkapsel/Reisen, unchanged
                    (still the same TimeCapsuleCard/JourneyCard tiles,
                    same discoverSectionTitle label). ── */}
                <View style={[styles.dividerLine, styles.soloDivider]} />
                <View style={styles.soloSection}>
                  <SectionHeaderLine emoji="🧭" label={t.home.discoverSectionTitle} isRtl={isRtl} />
                  <View style={[styles.soloTileRow, flexRow(isRtl)]}>
                    <TimeCapsuleCard lang={lang} />
                    <JourneyCard lang={lang} />
                  </View>
                </View>
              </View>
            </View>
          )}

          {/* ════════════════════════════════════════════════
              PHASE: ENTRY, STEP 2 — category/arena picker for
              whichever room size was picked in step 1 above. Same flow/
              back-arrow behavior as before the step-1 redesign; now
              restyled to match (entryModeCard* styles, mode-color accent),
              so it reads as a continuation of step 1 rather than a
              different screen. selectedRoomMode is always a group/big
              PartyRoomMode here (couple mode never sets it — see its own
              card in step 1), so .color/.icon are always defined.
          ════════════════════════════════════════════════ */}
          {phase === "entry" && selectedRoomMode && (
            <View style={styles.entryWrap}>
              <TouchableOpacity
                onPress={() => setSelectedRoomMode(null)}
                activeOpacity={0.7}
                disabled={busy}
                style={[styles.categoryBackRow, flexRow(isRtl)]}
              >
                <View style={styles.backBtn}>
                  <Text style={styles.backIcon}>{isRtl ? "→" : "←"}</Text>
                </View>
                <Text style={styles.categoryBackTxt}>{t.party.backToModes}</Text>
              </TouchableOpacity>

              {/* Selected-mode accent badge — "Crew 👥" in the mode's own
                  color, so the category step visibly carries step 1's
                  color identity forward instead of resetting to neutral. */}
              <View
                style={[
                  styles.categoryModePill,
                  { backgroundColor: selectedRoomMode.color + "22", borderColor: selectedRoomMode.color + "40" },
                  { alignSelf: isRtl ? "flex-end" : "flex-start" },
                ]}
              >
                <Text style={[styles.categoryModePillTxt, { color: selectedRoomMode.color }]}>
                  {t.party.roomModes[selectedRoomMode.id].title} {selectedRoomMode.icon}
                </Text>
              </View>

              <Text style={[styles.entryTitle, isRtl && styles.rtl]}>{t.party.pickCategoryTitle}</Text>
              <Text style={[styles.entrySub, isRtl && styles.rtl]}>{t.party.roomModes[selectedRoomMode.id].subtitle}</Text>

              {/* Category cards — tapping one both picks its category and
                  immediately creates the room (see handleCreate(arenaId));
                  a joiner just plays whatever category the host picked
                  (room.category), so there's nothing to choose on their
                  side. "Freies Spiel" (mixed, no category filter) is the
                  first card; every other Arena (lib/arenas.ts) follows, all
                  in the same 2-column grid as step 1 — same modeGrid/
                  modeCardWrap and entryModeCard* card styles step 1 uses.
                  Each card gets its own distinct fill from
                  constants/design.ts's CategoryColors (keyed by Arena id),
                  not step 1's selected-mode color — the player just saw
                  that color one screen ago, so reusing it here would read
                  as "everything is still purple/blue/whatever" instead of
                  helping tell categories apart. (a.colors, Arena's own
                  gradient field, is still unused — CategoryColors is the
                  real source of truth for this screen.) No bottom pill
                  badge here (not asked for); the busy-state spinner sits in
                  that same bottom slot instead when this exact card is
                  creating the room. */}
              <View style={[styles.modeGrid, flexRow(isRtl)]}>
                {arenas.map((a) => {
                  const isMixed = a.id === "mixed";
                  const title = isMixed ? t.party.freePlayTitle : arenaTitlePrefix(a) + a.names[langKey];
                  const subtitle = isMixed ? t.party.freePlaySubtitle : t.party.arenaCardSubtitle(a.names[langKey]);
                  const hue = CategoryColors[a.id] ?? CategoryColors.plusdeck;
                  return (
                    <TouchableOpacity
                      key={a.id}
                      onPress={() => pressArena(a, handleCreate)}
                      activeOpacity={0.85}
                      disabled={busy}
                      style={styles.modeCardWrap}
                    >
                      <View style={[styles.entryModeCardShadow, { backgroundColor: hue.shadow }]}>
                        <View style={[styles.entryModeCard, { backgroundColor: hue.fill }]}>
                          <Text
                            style={[styles.entryModeCardEmojiBg, isRtl ? { left: -10 } : { right: -10 }]}
                            numberOfLines={1}
                          >
                            {a.icon}
                          </Text>
                          <View>
                            <Text style={styles.entryModeCardEmoji}>{a.icon}</Text>
                            <Text style={[styles.entryModeCardTitle, { color: hue.text }, isRtl && styles.rtl]} numberOfLines={1}>{title}</Text>
                            <Text style={[styles.entryModeCardSub, { color: hue.text }, isRtl && styles.rtl]} numberOfLines={2}>{subtitle}</Text>
                          </View>
                          {pendingArenaId === a.id && <ActivityIndicator color={hue.text} />}
                        </View>
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          )}

          {/* ════════════════════════════════════════════════
              PHASE: LOBBY
          ════════════════════════════════════════════════ */}
          {phase === "lobby" && room && <RoomStyleBanner code={room.code} />}
          {phase === "lobby" && room && (
            // Fade-in on entering the lobby (see lobbyBgFadeAnim's effect
            // above) — opacity only, native driver, on its own wrapping
            // Animated.View so the ImageBackground/overlay/content below
            // never touch an animated style themselves.
            <Animated.View style={{ opacity: lobbyBgFadeAnim }}>
              <ImageBackground
                source={require("../../../assets/companions/efred_universe.png")}
                style={styles.lobbyBg}
                imageStyle={styles.lobbyBgImage}
                resizeMode="cover"
              >
                {/* Dark overlay so the code/players/button — every one of
                    them already an opaque card of its own — read cleanly
                    against the artwork rather than fighting it for
                    contrast in the gaps between them. */}
                <View style={styles.lobbyBgOverlay} />
                <View>
                  {/* Room code card */}
                  <View style={styles.codeCard}>
                    <Text style={styles.codeCardLabel}>{t.party.roomCodeLabel}</Text>
                    <Text style={styles.codeCardCode}>{room.code}</Text>
                    <Text style={styles.codeCardHint}>{t.party.shareCode}</Text>
                    <View style={[styles.codeActionsRow, flexRow(isRtl)]}>
                      <TouchableOpacity onPress={handleCopyCode} style={styles.codeActionBtn} activeOpacity={0.8}>
                        <Text style={styles.codeActionBtnTxt}>{codeCopied ? t.party.copiedConfirm : t.party.copyCode}</Text>
                      </TouchableOpacity>
                      <TouchableOpacity onPress={handleShareInvite} style={styles.codeActionBtn} activeOpacity={0.8}>
                        <Text style={styles.codeActionBtnTxt}>{t.party.shareInvite}</Text>
                      </TouchableOpacity>
                    </View>
                  </View>

                  {/* Players */}
                  <Text style={[styles.sectionLabel, isRtl && styles.rtl]}>
                    {t.party.playersReady(participants.length)}
                  </Text>
                  <View style={styles.playersGrid}>
                    {participants.map((p) => (
                      <View key={p.id} style={[styles.playerChip, flexRow(isRtl), p.user_id === currentUser?.id && styles.playerChipYou]}>
                        <Avatar uri={p.avatar_url} label={p.username ?? p.guest_name ?? (p.user_id === null ? t.party.deletedUserLabel : "?")} size={26} />
                        <Text style={styles.playerName}>{p.username ?? p.guest_name ?? (p.user_id === null ? t.party.deletedUserLabel : "?")}</Text>
                        {isRoomHostParticipant(room, p) && <Text style={styles.hostBadge}>👑</Text>}
                      </View>
                    ))}
                  </View>

                  <TimerToggle room={room} isHost={isHost} isRtl={isRtl} t={t.partyFlow} accentColor={Colors.gold} />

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
              </ImageBackground>
            </Animated.View>
          )}

          {/* ════════════════════════════════════════════════
              PHASE: ANSWERING — shared question card
          ════════════════════════════════════════════════ */}
          {(phase === "answering" || phase === "voting") && (
            <View style={styles.questionCard}>
              <View style={styles.accentBar} />
              <Text style={[styles.qLabel, isRtl && styles.rtl]}>{t.party.partyRound}</Text>
              <Text style={[styles.qText, isRtl && styles.rtl]}>{questionText}</Text>
              <QuestionAttribution
                lang={lang}
                submittedByUserId={questionCredit?.submittedByUserId}
                showAuthor={questionCredit?.showAuthor}
                submitterUsername={questionCredit?.submitterUsername}
              />
            </View>
          )}

          {/* Skip (host only) — answering only, hidden (not just
              disabled) once this round's one skip is used. */}
          {isHost && phase === "answering" && room?.question_skipped_round !== room?.round_number && (
            <TouchableOpacity
              style={styles.skipQuestionBtn}
              onPress={handleSkipQuestion}
              activeOpacity={0.7}
              disabled={busy}
            >
              <Text style={styles.skipQuestionTxt}>{t.party.skipQuestionBtn}</Text>
            </TouchableOpacity>
          )}

          {phase === "answering" && (
            <View>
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
              synced via realtime; registered players stay anonymous
              ("Spieler N"), guests are shown their own guest_name.
          ════════════════════════════════════════════════ */}
          {phase === "voting" && (
            <View>
              {votingOrderAnswers.filter((a) => !hiddenAnswerIds.has(a.id)).map((a, idx) => {
                const isOwn   = a.user_id === currentUser?.id || a.id === myAnswerId.current;
                const isVoted = votedAnswerId === a.id;
                // Guests have no persistent user_id, so unlike other real
                // players (who stay anonymous as "Spieler N" during
                // voting), a guest's own chosen guest_name is shown instead
                // — it's the only identity they have at all.
                const anonLabel = isOwn
                  ? t.common.ownTag
                  : a.user_id == null
                    ? (a.guest_name?.trim() || t.party.guestLabel)
                    : t.party.playerLabel(idx + 1);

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
                      {!isOwn && (
                        <ActionMenu
                          compact
                          isRtl={isRtl}
                          accessibilityLabel={t.safety.moreActionsLabel}
                          cancelLabel={t.safety.cancelAction}
                          items={answerMenuItems(a.id)}
                        />
                      )}
                    </View>
                  </TouchableOpacity>
                );
              })}

              {hasVoted && !canControlRound && !votingWait && (
                <Text style={[styles.waitingHint, isRtl && styles.rtl]}>{t.party.waitingForHost}</Text>
              )}
              {hasVoted && votingWait && (
                <WaitingOn isRtl={isRtl} t={t.partyFlow} players={waitingPlayers} result={votingWait} accentColor={Colors.accent} />
              )}
            </View>
          )}

          {/* ════════════════════════════════════════════════
              PHASE: SCOREBOARD
          ════════════════════════════════════════════════ */}
          {phase === "scoreboard" && (
            <View>
              {/* ── Ranking reveal: losers, last place first ────── */}
              {revealStage === "ranking" && (
                <View style={{ marginBottom: Spacing.lg, gap: Spacing.sm }}>
                  {revealList.map((r, i) => {
                    // Left in place as an empty slot (not filtered out of
                    // revealList itself) rather than re-indexed — cardAnim/
                    // barAnim above are matched to this array's original
                    // positions, and reporting mid-reveal is rare enough
                    // that a gap is preferable to renumbering every other
                    // card's animation.
                    if (hiddenAnswerIds.has(r.answerId)) return null;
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
                        </View>
                        <Text style={[styles.rankTxt, isRtl && styles.rtl]}>{r.text}</Text>
                        <View style={[styles.rankBarRow, flexRow(isRtl)]}>
                          <View style={[styles.rankBarTrack, isRtl && { transform: [{ scaleX: -1 }] }]}>
                            <Animated.View style={[styles.rankBarFill, {
                              width: barAnim.interpolate({ inputRange: [0, 1], outputRange: ["0%", `${pct}%`] }),
                            }]} />
                          </View>
                          <Text style={styles.rankVotesTxt}>❤️ {r.votes}</Text>
                          {!r.isMine && (
                            <ActionMenu
                              compact
                              isRtl={isRtl}
                              accessibilityLabel={t.safety.moreActionsLabel}
                              cancelLabel={t.safety.cancelAction}
                              items={answerMenuItems(r.answerId)}
                            />
                          )}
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

                  {roundResult.winners.map((w, i) => hiddenAnswerIds.has(w.answerId) ? null : (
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
                        {/* w.name is only ever a registered user's username
                            (answers has no guest identity to join back to a
                            guest_name) — for anyone else, incl. guests,
                            fall back to the same anonymous "Player N" label
                            voting already uses, never the "Du" own-tag. */}
                        <Text style={styles.winnerLabel}>
                          {roundResult.isTie ? "🤝" : "🏆"} {w.isMine ? t.common.ownTag : (w.name ?? t.party.playerLabel(i + 1))}
                        </Text>
                        <Text style={styles.winnerTxt}>{w.text}</Text>
                        <View style={[styles.winnerVotesRow, flexRow(isRtl)]}>
                          <Text style={styles.winnerVotes}>❤️ {w.votes}</Text>
                          {!w.isMine && (
                            <ActionMenu
                              compact
                              isRtl={isRtl}
                              accessibilityLabel={t.safety.moreActionsLabel}
                              cancelLabel={t.safety.cancelAction}
                              items={answerMenuItems(w.answerId)}
                            />
                          )}
                        </View>
                        {w.isMine && (
                          <TouchableOpacity
                            style={styles.shareWinBtn}
                            onPress={handleShareWin}
                            disabled={shareBusy}
                            activeOpacity={0.85}
                          >
                            {shareBusy
                              ? <ActivityIndicator size="small" color="#fff" />
                              : <Text style={styles.shareWinBtnTxt}>📤 {t.share.shareBtn}</Text>}
                          </TouchableOpacity>
                        )}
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
                            +{w.xp} XP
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

                  {/* ── Bug #6: your own result, if you didn't win ──── */}
                  {myLoserEntry && (
                    <View style={styles.winnerCardWrap}>
                      <View style={styles.yourResultCard}>
                        <Text style={styles.yourResultLabel}>{t.party.yourResultLabel}</Text>
                        <Text style={styles.winnerTxt}>{myLoserEntry.text}</Text>
                        <View style={[styles.winnerVotesRow, flexRow(isRtl)]}>
                          <Text style={styles.winnerVotes}>❤️ {myLoserEntry.votes}</Text>
                        </View>
                        <TouchableOpacity
                          style={styles.shareWinBtn}
                          onPress={handleShareWin}
                          disabled={shareBusy}
                          activeOpacity={0.85}
                        >
                          {shareBusy
                            ? <ActivityIndicator size="small" color="#fff" />
                            : <Text style={styles.shareWinBtnTxt}>📤 {t.share.shareBtn}</Text>}
                        </TouchableOpacity>
                      </View>
                    </View>
                  )}

                  {(() => {
                    const topVotes = roundResult.winners[0]?.votes;
                    const margin = myLoserEntry && topVotes !== undefined ? topVotes - myLoserEntry.votes : null;
                    if (margin === null || margin < 1 || margin > 3) return null;
                    return (
                      <View style={styles.nearMissBadge}>
                        <Text style={[styles.nearMissTxt, isRtl && styles.rtl]}>{t.common.nearMiss(margin)}</Text>
                      </View>
                    );
                  })()}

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
                    const name = p.username ?? p.guest_name ?? (p.user_id === null ? t.party.deletedUserLabel : "?");
                    return (
                      <View key={p.id} style={[styles.scoreRow, flexRow(isRtl), isYou && styles.scoreRowYou, i === 0 && styles.scoreRowFirst]}>
                        {i === 0 && <View style={styles.scoreRowGlow} />}
                        <Text style={styles.scoreMedal}>{medal}</Text>
                        <Avatar uri={p.avatar_url} label={name} size={30} />
                        <View style={styles.scoreBody}>
                          <View style={[styles.scoreNameRow, flexRow(isRtl)]}>
                            {p.user_id && !isYou ? (
                              <TouchableOpacity
                                onPress={() => {
                                  void trackEvent("profile_opened", { viewed_user_id: p.user_id, source: "party_scoreboard" });
                                  router.push(`/player/${p.user_id}`);
                                }}
                                activeOpacity={0.7}
                              >
                                <Text style={[styles.scoreName, styles.scoreNameLink]}>{name}</Text>
                              </TouchableOpacity>
                            ) : (
                              <Text style={styles.scoreName}>{name}</Text>
                            )}
                            {room && isRoomHostParticipant(room, p) && <Text style={styles.scoreHostBadge}>👑</Text>}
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

                  {/* Strategic realignment Block 1 — game over only (never
                      between rounds): hand the party back to EFRED Daily.
                      showFollow={false}: the rows above already have
                      follow buttons. */}
                  {room?.phase === "ended" && (
                    <PartyDailyHandoff
                      lang={lang}
                      mode="party"
                      roomId={room.id}
                      players={[]}
                      showFollow={false}
                      onLeaveRoom={leaveRoomLocally}
                    />
                  )}

                  {/* Actions */}
                  <View style={styles.scoreActions}>
                    {room?.phase === "ended" ? (
                      <TouchableOpacity style={styles.leaveRoomBtn} onPress={handleLeave} activeOpacity={0.85}>
                        <Text style={styles.leaveRoomTxt}>{t.party.leaveLobby}</Text>
                      </TouchableOpacity>
                    ) : isHost ? (
                      <Animated.View style={{ transform: [{ scale: newRoundBtnAnim }], opacity: newRoundBtnAnim, gap: Spacing.sm }}>
                        <TouchableOpacity style={styles.newRoundBtn} onPress={handleNewRound} disabled={busy} activeOpacity={0.85}>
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

      {/* ── Share-as-image: ShareCard rendered off-screen (far outside
          the viewport, not opacity:0 — some platforms skip rendering
          fully transparent views) so it's already painted by the time
          either card's "Teilen" button can be tapped. Mounted for
          whichever of the two is mine this round (mutually exclusive —
          winners are excluded from revealList, see startReveal), so both
          the winner and non-winner "Teilen" buttons share one ref/handler
          (handleShareWin) — it just captures whatever's mounted here. ── */}
      {myWin ? (
        <View style={styles.shareCardOffscreen} pointerEvents="none">
          <ViewShot ref={shareCardRef} options={{ format: "png", quality: 1, width: 1080, height: 1920 }}>
            <ShareCard
              variant="winner"
              lang={lang}
              questionText={questionText}
              answerText={myWin.text}
              style={myWin.style}
              username={myWin.name ?? t.party.guestLabel}
              level={level}
              companion={companion}
              companionStage={companionStage}
              votes={myWin.votes}
            />
          </ViewShot>
        </View>
      ) : myLoserEntry ? (
        <View style={styles.shareCardOffscreen} pointerEvents="none">
          <ViewShot ref={shareCardRef} options={{ format: "png", quality: 1, width: 1080, height: 1920 }}>
            <ShareCard
              variant="result"
              lang={lang}
              questionText={questionText}
              answerText={myLoserEntry.text}
              style={null}
              username={myLoserEntry.name ?? t.party.guestLabel}
              level={level}
              companion={companion}
              companionStage={companionStage}
              votes={myLoserEntry.votes}
              winnerText={roundResult?.winners[0]?.text}
              winnerVotes={roundResult?.winners[0]?.votes}
            />
          </ViewShot>
        </View>
      ) : null}

      <ReportModal
        visible={!!reportingId}
        answerId={reportingId}
        onClose={() => setReportingId(null)}
        onReported={(answerId) => setHiddenAnswerIds((prev) => new Set(prev).add(answerId))}
        // Block entry point in Party (App Store readiness): hides that
        // user's answers in this room right away; refetchAnswers filters
        // blocked users from then on (getBlockedIds).
        authorUserId={answers.find((a) => a.id === reportingId)?.user_id ?? null}
        authorUsername={answers.find((a) => a.id === reportingId)?.users?.username ?? null}
        onBlocked={(userId) => setHiddenAnswerIds((prev) => {
          const next = new Set(prev);
          answers.forEach((a) => { if (a.user_id === userId) next.add(a.id); });
          return next;
        })}
      />
    </KeyboardAvoidingView>
  );
}

// ── Styles ─────────────────────────────────────────────────────
const styles = StyleSheet.create({
  root:    { flex: 1, backgroundColor: Colors.bg },
  content: { paddingHorizontal: Spacing.md, paddingBottom: 120 },

  // Off-screen ShareCard mount point — see the render comment above for
  // why this is position:absolute far outside the viewport rather than
  // opacity:0.
  shareCardOffscreen: { position: "absolute", top: -100000, left: -100000 },

  topBar:   { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: Spacing.md },
  wordmark: { fontSize: 18, fontWeight: "800", color: Colors.text, letterSpacing: -0.3, flex: 1 },
  topRight: { flexDirection: "row", alignItems: "center", gap: Spacing.sm },
  langPill: { flexDirection: "row", backgroundColor: Colors.surface, borderRadius: BorderRadius.full, borderWidth: 1, borderColor: Colors.border, padding: 3, gap: 2 },
  langBtn:  { paddingHorizontal: 10, paddingVertical: 4, borderRadius: BorderRadius.full },
  langBtnOn:{ backgroundColor: Colors.accent },
  langTxt:  { ...Typography.label, color: Colors.muted, fontWeight: "700" },
  langTxtOn:{ color: "#fff" },

  hostNextBtn: { alignSelf: "flex-end", flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: Colors.accentDim, borderWidth: 1, borderColor: Colors.accent + "55", borderRadius: BorderRadius.full, paddingHorizontal: 14, paddingVertical: 8, marginBottom: Spacing.md },
  hostNextBtnTxt: { ...Typography.caption, fontWeight: "700", color: Colors.accent },

  // entryWrap/entryTitle/entrySub are shared with step 2 (category picker)
  // — kept exactly as they were so step 2 stays visually untouched. Step
  // 1's own hero banner/title/subtitle use the dedicated hero* styles below
  // instead of rendering entryTitle/entrySub directly.
  entryWrap:  { paddingTop: Spacing.lg },
  entryTitle: { fontSize: 28, fontWeight: "800", color: Colors.text, letterSpacing: -0.5, marginBottom: Spacing.xs },
  entrySub:   { ...Typography.body, color: Colors.muted, marginBottom: Spacing.xl },

  // Hero banner (step 1 only) — negative margins bleed it to the true
  // screen edges/top, canceling styles.content's paddingHorizontal and
  // entryWrap's own paddingTop rather than touching either (both shared
  // with step 2). See the JSX comment above for the artwork swap-in note.
  heroBanner:  { height: 172, marginTop: -Spacing.lg, marginHorizontal: -Spacing.md, overflow: "hidden", justifyContent: "flex-end" },
  heroContent: { padding: Spacing.md },
  heroTitle:   { fontSize: 26, fontWeight: "800", color: Colors.text, letterSpacing: -0.5 },
  heroSub:     { ...Typography.body, color: Colors.sub, marginTop: 2 },
  entryBelowHero: { marginTop: Spacing.lg },

  // 2-column grid — flexRow(isRtl) on this container (see the JSX above)
  // mirrors column order in RTL; wrap+gap lays cards out in pairs. Each
  // card is ~47.5% wide so two plus the gap fit one row.
  // Shared by both step 1 and step 2 — purely structural (just sizes the
  // wrap), no visual styling tied to either step's card redesign.
  modeGrid:         { flexWrap: "wrap", gap: Spacing.sm, marginBottom: Spacing.md },
  modeCardWrap:     { width: "47.5%" },

  // Step 1 + step 2 mode/category cards — card-game "hard bottom shadow"
  // treatment: entryModeCardShadow is the outer wrapper, painted in a
  // darker shade of the card's own hue (PartyModeColors/CategoryColors,
  // see constants/design.ts); entryModeCard sits inside it with a 3px
  // marginBottom, so a flat 3px strip of the shadow color always peeks out
  // underneath — a solid offset edge, not a blurred shadowRadius, and it
  // reads correctly on both iOS and Android since it's just two stacked
  // Views, not native shadow/elevation. entryModeCard itself is now a
  // flat, fully saturated fill (no gradient, no border — "a full colored
  // surface, not just a border" per the redesign) with a large low-opacity
  // flourish emoji in the top corner, and (step 1 only) a badge pinned to
  // the bottom via justify:space-between on the card itself; step 2 leaves
  // that slot empty except for its own busy-state spinner. Title/sub/badge
  // text color is passed inline per-card (hue.text) since it flips between
  // white and dark depending on how light the specific fill is. (Step 1 is
  // the GameCard hand now — components/GameCard.tsx.)
  entryModeCardShadow: { borderRadius: BorderRadius.xl },
  entryModeCard:        { borderRadius: BorderRadius.xl, padding: Spacing.md, minHeight: 156, marginBottom: 3, justifyContent: "space-between", overflow: "hidden" },
  entryModeCardEmojiBg: { position: "absolute", top: -10, fontSize: 72, opacity: 0.18 },
  entryModeCardEmoji:   { fontSize: 22, marginBottom: 4 },
  entryModeCardTitle:   { ...Typography.h3 },
  entryModeCardSub:     { ...Typography.caption, opacity: 0.85, marginTop: 2 },
  dividerRow:  { flexDirection: "row", alignItems: "center", gap: Spacing.sm, marginBottom: Spacing.lg },
  dividerLine: { flex: 1, height: 1, backgroundColor: Colors.border },
  dividerTxt:  { ...Typography.caption, color: Colors.muted },
  guestNameInput: { backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, borderWidth: 1, borderColor: Colors.border, paddingHorizontal: Spacing.md, paddingVertical: 14, ...Typography.body, color: Colors.text, marginBottom: Spacing.sm },

  // ── Solo-Abenteuer section (Zeitkapsel/Reisen, moved from Heute) —
  // dividerLine is reused bare (no wrapping row/text) since this is a
  // plain visual break, not the "oder" connector between two alternatives.
  soloDivider:  { marginTop: Spacing.lg, marginBottom: Spacing.lg },
  soloSection:  {},
  soloTileRow:  { gap: Spacing.sm },

  // Join-by-code — dashed-border card, visually separated from the mode
  // grid above by the divider.
  inviteCard:  { borderWidth: 1.5, borderStyle: "dashed", borderColor: Colors.border, borderRadius: BorderRadius.lg, backgroundColor: Colors.surface, padding: Spacing.md },
  inviteLabel: { ...Typography.caption, color: Colors.muted, fontWeight: "700", marginBottom: Spacing.sm },
  joinRow:     { flexDirection: "row", gap: Spacing.sm },
  codeInput:   { flex: 1, backgroundColor: Colors.surfaceHigh, borderRadius: BorderRadius.lg, borderWidth: 1, borderColor: Colors.border, paddingHorizontal: Spacing.md, paddingVertical: 14, ...Typography.h2, color: Colors.text, letterSpacing: 4 },
  joinBtn:     { backgroundColor: Colors.accent, borderRadius: BorderRadius.lg, paddingHorizontal: Spacing.lg, justifyContent: "center", alignItems: "center" },
  joinBtnOff:  { opacity: 0.4 },
  joinBtnTxt:  { ...Typography.button, color: "#fff", fontWeight: "800" },

  // Step 2 (category picker) back-to-modes row — same circular
  // backBtn/backIcon convention used by leaderboard.tsx/search.tsx/
  // player/[id].tsx, kept local here since this screen builds its own
  // stylesheet rather than sharing a common one.
  categoryBackRow: { alignItems: "center", gap: Spacing.sm, marginBottom: Spacing.md },
  backBtn:         { width: 36, height: 36, borderRadius: 18, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border, justifyContent: "center", alignItems: "center" },
  backIcon:        { fontSize: 18, color: Colors.text },
  categoryBackTxt: { ...Typography.button, color: Colors.text },

  // Selected-mode accent badge at the top of step 2 ("Crew 👥" etc.) —
  // carries step 1's per-mode color identity into the category picker.
  categoryModePill:    { borderWidth: 1, borderRadius: BorderRadius.full, paddingHorizontal: Spacing.sm, paddingVertical: 4, marginBottom: Spacing.sm },
  categoryModePillTxt: { ...Typography.label, fontWeight: "800" },

  // Lobby background artwork — see the phase==='lobby' render above.
  // padding (not the code/players/button's own margins) is what actually
  // leaves the image visible around them; overflow hidden on both so the
  // image never bleeds past its own rounded corners.
  lobbyBg:        { borderRadius: BorderRadius.xl, overflow: "hidden", padding: Spacing.md, paddingTop: Spacing.lg, paddingBottom: Spacing.lg },
  lobbyBgImage:   { borderRadius: BorderRadius.xl },
  lobbyBgOverlay: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.55)" },

  codeCard:       { backgroundColor: Colors.surface, borderRadius: BorderRadius.xl, padding: Spacing.xl, alignItems: "center", borderWidth: 1, borderColor: Colors.border, marginBottom: Spacing.lg, gap: Spacing.sm },
  codeCardLabel:  { ...Typography.label, color: Colors.muted, textTransform: "uppercase", letterSpacing: 1.5 },
  codeCardCode:   { fontSize: 40, fontWeight: "900", color: Colors.text, letterSpacing: 8 },
  codeCardHint:   { ...Typography.caption, color: Colors.muted, textAlign: "center" },
  codeActionsRow: { justifyContent: "center", gap: Spacing.sm, marginTop: Spacing.xs },
  codeActionBtn: {
    flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: Colors.bg,
    borderRadius: BorderRadius.full, borderWidth: 1, borderColor: Colors.border,
    paddingVertical: 8, paddingHorizontal: Spacing.md,
  },
  codeActionBtnTxt: { ...Typography.caption, color: Colors.text, fontWeight: "700" },
  sectionLabel:   { ...Typography.label, color: Colors.muted, textTransform: "uppercase", letterSpacing: 1.2, marginBottom: Spacing.sm },
  playersGrid:    { flexDirection: "row", flexWrap: "wrap", gap: Spacing.sm, marginBottom: Spacing.lg },
  playerChip:     { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: Colors.surface, borderRadius: BorderRadius.full, paddingHorizontal: 12, paddingVertical: 8, borderWidth: 1, borderColor: Colors.border },
  playerChipYou:  { borderColor: Colors.accent, backgroundColor: Colors.accentDim },
  playerName:     { ...Typography.body, color: Colors.text, fontWeight: "600" },
  hostBadge:      { fontSize: 14 },
  startBtn:       { backgroundColor: Colors.accent, borderRadius: BorderRadius.lg, paddingVertical: 16, alignItems: "center", marginBottom: Spacing.sm, ...Shadow.md },
  startBtnTxt:    { ...Typography.button, color: "#fff", fontSize: 17 },
  hint:           { ...Typography.caption, color: Colors.muted, textAlign: "center" },

  // Deliberately small/quiet — a secondary host control, never as
  // prominent as the style picker or submit button it sits above.
  skipQuestionBtn: {
    alignSelf: "center",
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: Spacing.md,
    paddingVertical: 7,
    marginBottom: Spacing.sm,
  },
  skipQuestionTxt: { ...Typography.caption, color: Colors.muted, fontWeight: "600" },

  questionCard: { backgroundColor: Colors.surface, borderRadius: BorderRadius.xl, padding: Spacing.lg, marginBottom: Spacing.lg, borderWidth: 1, borderColor: Colors.border, overflow: "hidden" },
  accentBar:    { position: "absolute", top: 0, left: 0, right: 0, height: 3, backgroundColor: Colors.accent },
  qLabel:       { ...Typography.label, color: Colors.accent, textTransform: "uppercase", letterSpacing: 1.5, marginBottom: Spacing.sm, marginTop: 2 },
  qText:        { fontSize: 20, fontWeight: "700", color: Colors.text, lineHeight: 28 },

  inputWrap:    { backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, borderWidth: 1.5, borderColor: Colors.accent + "40", padding: Spacing.md, marginBottom: Spacing.sm },
  input:        { ...Typography.body, color: Colors.text, minHeight: 80, textAlignVertical: "top" },
  charCount:    { ...Typography.caption, color: Colors.muted, textAlign: "right", marginTop: 6 },
  submitBtn:    { backgroundColor: Colors.accent, borderRadius: BorderRadius.lg, paddingVertical: 15, alignItems: "center", marginBottom: Spacing.lg, ...Shadow.md },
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
  reportBtn:       { padding: 2 },
  reportBtnTxt:    { fontSize: 13, opacity: 0.6 },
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
  winnerVotesRow: { alignItems: "center", gap: Spacing.sm },
  winnerVotes:  { ...Typography.caption, color: Colors.amber, fontWeight: "700" },
  // Bug #6: every non-winning player's own persistent result card,
  // rendered alongside winnerCard(s) — same shape, neutral (not gold)
  // border so it doesn't read as a second winner.
  yourResultCard: { backgroundColor: Colors.surface, borderRadius: BorderRadius.xl, padding: Spacing.lg, borderWidth: 1, borderColor: Colors.border, gap: 6 },
  yourResultLabel: { ...Typography.label, color: Colors.sub, textTransform: "uppercase", letterSpacing: 1 },
  shareWinBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Colors.surfaceHigh,
    borderRadius: BorderRadius.full,
    borderWidth: 1.5,
    borderColor: Colors.amber,
    paddingVertical: 10,
    marginTop: Spacing.sm,
  },
  shareWinBtnTxt: { ...Typography.button, color: Colors.text, fontWeight: "800" },
  trophyEmoji:  { fontSize: 40, alignSelf: "center", marginBottom: 2 },
  xpFlyTxt:     { position: "absolute", top: -8, right: Spacing.lg, fontSize: 18, fontWeight: "900", color: Colors.amber },
  shimmerSweep: {
    position: "absolute", top: 0, bottom: 0, width: 90,
    backgroundColor: "rgba(255,255,255,0.35)", transform: [{ skewX: "-20deg" }],
  },

  nearMissBadge: { backgroundColor: Colors.amberDim, borderRadius: BorderRadius.lg, borderWidth: 1, borderColor: Colors.amber + "66", paddingVertical: 10, paddingHorizontal: Spacing.md },
  nearMissTxt:   { ...Typography.body, color: Colors.amber, fontWeight: "700", textAlign: "center" },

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
  newRoundBtn:   { backgroundColor: Colors.accent, borderRadius: BorderRadius.lg, paddingVertical: 16, alignItems: "center", ...Shadow.md },
  newRoundTxt:   { ...Typography.button, color: "#fff", fontSize: 17 },
  leaveRoomBtn:  { backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, paddingVertical: 14, alignItems: "center", borderWidth: 1, borderColor: Colors.border },
  leaveRoomTxt:  { ...Typography.button, color: Colors.muted },

  rtl: { textAlign: "right", writingDirection: "rtl" },
  // ── Party tab game picker (resume card, player count, card hand) ──
  resumeCard: {
    backgroundColor: Colors.goldDim, borderWidth: 1.5, borderColor: Colors.gold + "99",
    borderRadius: BorderRadius.lg, padding: Spacing.md, marginBottom: Spacing.lg, gap: Spacing.sm,
  },
  resumeRow: { alignItems: "flex-start", gap: Spacing.sm },
  resumeTextCol: { flex: 1 },
  resumeTitle: { ...Typography.h3, color: Colors.gold },
  resumeSub: { ...Typography.caption, color: Colors.sub, marginTop: 2 },
  resumeDismiss: { ...Typography.body, color: Colors.muted, fontWeight: "700" },
  resumeBtn: {
    backgroundColor: Colors.gold, borderRadius: BorderRadius.full, paddingVertical: 10,
    alignItems: "center", justifyContent: "center",
  },
  resumeBtnTxt: { ...Typography.button, color: TextOnGold, fontWeight: "800" },
  hubLabel: {
    ...Typography.label, color: Colors.muted, textTransform: "uppercase", letterSpacing: 0.8,
    marginBottom: Spacing.sm, alignSelf: "stretch",
  },
  countRow: { gap: Spacing.xs, marginBottom: Spacing.lg, flexWrap: "wrap" },
  countChip: {
    minWidth: 52, paddingVertical: 8, paddingHorizontal: Spacing.md, borderRadius: BorderRadius.full,
    backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border, alignItems: "center",
  },
  countChipOn: { backgroundColor: Colors.gold, borderColor: Colors.gold },
  countChipTxt: { ...Typography.button, color: Colors.text },
  countChipTxtOn: { color: TextOnGold, fontWeight: "800" },
  cardGrid: { flexWrap: "wrap", justifyContent: "space-between", alignSelf: "stretch" },
  cardPills: { flexWrap: "wrap", gap: 6, paddingHorizontal: 10, marginTop: Spacing.sm },
  cardPill: {
    borderWidth: 1.5, borderRadius: BorderRadius.full, paddingVertical: 4, paddingHorizontal: 8,
    backgroundColor: "rgba(255,255,255,0.7)",
  },
  cardPillTxt: { fontSize: 11, fontWeight: "800", color: "#2A1450" },
  relaxedNote: { ...Typography.caption, color: Colors.sub, textAlign: "center", marginTop: Spacing.xs, marginBottom: Spacing.sm },
});
