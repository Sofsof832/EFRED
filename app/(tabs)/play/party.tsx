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
  Share,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import * as Haptics from "expo-haptics";
import * as Clipboard from "expo-clipboard";
import { safeImpact, safeNotification } from "../../../lib/haptics";
import { playSound } from "../../../lib/sound";
import { Colors, Spacing, Typography, BorderRadius, PartyModeColors, CategoryColors } from "../../../constants/design";
import { useLangStore, useAuthStore, useRoomStore, useGameStore, useProgressStore, type Room, type Participant, type Answer } from "../../../store";
import { ComboBadge } from "../../../components/ComboBadge";
import { rooms as roomsApi, answers as answersApi, questions as questionsApi, social } from "../../../lib/supabase";
import type { Enums } from "../../../lib/database.types";
import { translations, LANGS, type Lang } from "../../../lib/i18n";
import { flexRow } from "../../../lib/rtl";
import { Avatar } from "../../../components/Avatar";
import { QuestionAttribution } from "../../../components/QuestionAttribution";
import { ARENAS } from "../../../lib/arenas";
import { useOwnCompanion } from "../../../lib/useOwnCompanion";
import ViewShot from "react-native-view-shot";
import { ShareCard } from "../../../components/ShareCard";
import { captureAndShare } from "../../../lib/share";
import { showAlert } from "../../../lib/alert";
import { ReportModal } from "../../../components/ReportModal";
import { SectionHeaderLine } from "../../../components/SectionHeaderLine";
import { TimeCapsuleCard } from "../../../components/TimeCapsuleCard";
import { JourneyCard } from "../../../components/JourneyCard";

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
  { key: "honest",  emoji: "💙", color: Colors.teal   },
  { key: "brave",   emoji: "🔥", color: Colors.red     },
  { key: "empathy", emoji: "🤝", color: Colors.accent  },
];

const ANSWER_TIME = 45;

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
// Couple's own entry-phase card — an emoji pair distinct from
// PARTY_ROOM_MODES since couple mode isn't a room-size pick (it's a
// straight navigation to app/(tabs)/play/couple.tsx, see the card below).
// Its color (PartyModeColors.couple) is deliberately local to this
// screen's card grid rather than reusing constants/design.ts's
// CoupleColors, which couple.tsx's own screen still owns and uses
// unchanged for its own in-game gradient.
const COUPLE_EMOJI = "💜"; // matches the emoji already embedded in t.couple.cardTitle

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
  const [joinInput,  setJoinInput]  = useState("");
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
  // Which entry-phase mode card is currently creating a room — lets the
  // spinner show on the exact card that was tapped instead of always the
  // "Freies Spiel" one, while `busy` still gates every card as disabled.
  const [pendingArenaId, setPendingArenaId] = useState<string | null>(null);
  const [style,      setStyle]      = useState<Style | null>(null);
  const [input,      setInput]      = useState("");
  const [timeLeft,   setTimeLeft]   = useState(ANSWER_TIME);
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

  // ── Sudden Death ──────────────────────────────────────────────
  const [blitzInput, setBlitzInput] = useState("");
  const [suddenDeathBusy, setSuddenDeathBusy] = useState(false);
  const [suddenDeathSecondsLeft, setSuddenDeathSecondsLeft] = useState(0);
  // True once this round has passed through the 'sudden_death' phase —
  // used only to label the eventual winner card "⚡ SUDDEN DEATH" instead
  // of the plain trophy label. Reset when the next round starts.
  const [wasSuddenDeath, setWasSuddenDeath] = useState(false);
  const suddenDeathFlickerAnim = useRef(new Animated.Value(0.3)).current;

  // ── Share as image: "📤 Teilen" on a winning answer's own card ──
  const [shareBusy, setShareBusy] = useState(false);
  const shareCardRef = useRef<ViewShot>(null);

  // ── Report (🚩): voting-phase cards and results/winner cards alike.
  // Reported answers vanish from this client immediately — no refetch,
  // no wait for admin action (report_count >= 3 auto-hides server-side,
  // see supabase/sql/reports.sql, but that's independent of this).
  const [reportingId, setReportingId] = useState<string | null>(null);
  const [hiddenAnswerIds, setHiddenAnswerIds] = useState<Set<string>>(new Set());

  const myAnswerId = useRef<string | null>(null);
  const lastRoundNumberRef = useRef<number | null>(null);
  // Self-contained "did the question just get swapped mid-round" detector
  // for the skip-question effect below — deliberately its own ref pair,
  // not reusing lastRoundNumberRef (that one is mutated by the round-
  // advance effect further down; sharing it would make this depend on
  // effect declaration order for which value it sees mid-commit).
  const skipDetectRef = useRef<{ questionId: string | null; roundNumber: number } | null>(null);
  // Mirrors room.round_advanced_at — set on join (enterRoom) and updated
  // whenever the round-advance effect below reacts to a change, so a
  // client that reconnects mid-scoreboard (or whose socket briefly
  // dropped right when the host tapped "Continue") still catches up: this
  // is a real DB column, delivered over the same `rooms` UPDATE realtime
  // subscription round-end (round_number/phase) already relies on —
  // unlike the ephemeral broadcast this replaced, a missed update here
  // just means the NEXT `rooms` fetch (postgres_changes redelivers on
  // reconnect) still carries the current value. undefined means "not yet
  // initialized" (distinct from null, meaning "host hasn't advanced a
  // round in this room yet") so the effect's first run never misfires.
  const lastRoundAdvancedAtRef = useRef<string | null | undefined>(undefined);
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
  // Set right after the host applies a round-end result directly from
  // close_round's response (see handleNextRound/applyRoundEnd) — tells the
  // round-change effect below to skip re-deriving (and re-animating) a
  // result the host already has. Left false if that direct call never
  // completed, so the effect's fetch-based path (same one every non-host
  // client uses) is still the fallback.
  const hostAppliedRoundEndRef = useRef(false);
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

  const timerRef     = useRef<ReturnType<typeof setInterval> | null>(null);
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
  useEffect(() => () => {
    stopTimer();
    stopReveal();
    useRoomStore.getState().channel?.unsubscribe();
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
  // to unconditionally drop back to "style": skip_question is rejected
  // server-side the moment anyone has actually submitted an answer (see
  // room-actions/index.ts), so nobody in the room can be past "answering"
  // yet when this fires.
  useEffect(() => {
    if (!room) return;
    const prev = skipDetectRef.current;
    skipDetectRef.current = { questionId: room.question_id, roundNumber: room.round_number };
    if (!prev) return;
    const questionChanged = room.question_id !== prev.questionId;
    const sameRound = room.round_number === prev.roundNumber;
    if (!questionChanged || !sameRound) return;
    stopTimer();
    setStyle(null);
    setInput("");
    setPhase("style");
  }, [room?.question_id, room?.round_number]);

  // ── Lobby -> playing, driven by the room row (host and joiners alike) ──
  useEffect(() => {
    if (room?.phase === "playing" && phase === "lobby") {
      setPhase("style");
    }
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
    stopTimer();
    const currentRoom = useRoomStore.getState().room;
    // The room this client is playing hasn't changed, but its question_id
    // has already moved on to the *next* round by now (see
    // activeQuestionIdRef above) — use the ref, not room.question_id, or
    // this fetches the wrong round's answers entirely.
    const endedQuestionId = activeQuestionIdRef.current;
    if (!currentRoom || !endedQuestionId) return;

    let ending: Answer[] = useGameStore.getState().answers;
    try {
      const rows = await answersApi.getForQuestion(endedQuestionId, currentRoom.id);
      ending = (rows ?? []).map((r: any) => ({
        id: r.id,
        user_id: r.user_id,
        guest_name: r.guest_name ?? null,
        text: r.text,
        style: r.style,
        vote_count: r.vote_count ?? 0,
        is_winner: r.is_winner ?? false,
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

    // A held tie (room.phase 'tie_pending') never sets is_winner — nothing
    // is flagged yet, deliberately, so it can't be double-awarded once the
    // host picks Continue or Sudden Death (see close_round in
    // room-actions/index.ts). Non-host clients still need to *see* the tie
    // reveal at that point, so this falls back to a fresh vote_count
    // comparison only when literally nothing is flagged — safe here
    // (unlike the anti-pattern the comment above warns against) because
    // voting is already closed by the time phase leaves 'playing'; there's
    // no in-flight vote left to race against.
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

    setRoundResult({
      isTie,
      winners: topAnswers.map((w) => ({
        answerId: w.id,
        text: w.text,
        name: w.users?.username ?? (w.user_id == null ? (w.guest_name?.trim() || t.party.guestLabel) : null),
        votes: w.vote_count ?? 0,
        style: (w.style as Style) ?? "honest",
        isMine: w.id === myAnswerId.current,
      })),
    });
    // A sole winner earns the full 100 XP; a tie splits it to 50 XP each
    // (matches xpPerWinner in room-actions/index.ts close_round). Gated to
    // anyWinnerFlagged: an unresolved tie (room.phase 'tie_pending') has
    // nothing flagged yet — crediting a win here would be premature and,
    // if the host later picks Sudden Death and this player loses the
    // blitz, would leave a phantom "won" entry nothing ever corrects.
    if (anyWinnerFlagged && topAnswers.some((w) => w.id === myAnswerId.current)) {
      updateLatestAnswer({ won: true, xpDelta: isTie ? 50 : 100 });
    }
    refetchParticipants();
    setPhase("scoreboard");
    startReveal(topAnswers, ending);
  };

  // ── Round advanced or game ended — everyone reacts the same way,
  // regardless of whether they were still answering, still voting, or
  // already waiting.
  useEffect(() => {
    if (!room) return;
    if (lastRoundNumberRef.current === null) {
      lastRoundNumberRef.current = room.round_number;
      return;
    }
    const roundChanged = room.round_number !== lastRoundNumberRef.current;
    const justEnded = room.phase === "ended" && phase !== "scoreboard";
    // A tie holds the room at 'tie_pending' without changing round_number
    // (see close_round in room-actions/index.ts) — round_number alone
    // can't signal "show the tie reveal" here, so a phase transition into
    // 'tie_pending' is its own trigger, same idiom as justEnded above.
    const enteredTiePending = room.phase === "tie_pending" && phase !== "scoreboard";
    if (!roundChanged && !justEnded && !enteredTiePending) return;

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
  useEffect(() => {
    if (room?.phase !== "closed") return;
    showAlert(t.party.roomClosedTitle, t.party.roomClosedMsg);
    handleLeave();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room?.phase]);

  // ── Non-host: leave the scoreboard once the host's "Continue" tap lands
  // — see room.round_advanced_at (Room type) and signalRoundAdvance above
  // for why this is a real DB column, not a bare broadcast. The host
  // already applied this locally the instant it tapped (handleNewRound),
  // so it's excluded here — reacting to its own write would just replay
  // applyNewRound needlessly (harmless, since that's idempotent, but
  // pointless). Guarded to phase 'scoreboard' so a stray/duplicate update
  // (e.g. two realtime deliveries of the same value after a reconnect)
  // can never yank a player who has already moved on back into
  // applyNewRound's resets.
  useEffect(() => {
    if (!room) return;
    const value = room.round_advanced_at ?? null;
    if (lastRoundAdvancedAtRef.current === undefined) {
      lastRoundAdvancedAtRef.current = value;
      return;
    }
    if (value === lastRoundAdvancedAtRef.current) return;
    lastRoundAdvancedAtRef.current = value;
    if (isHost || phase !== "scoreboard") return;
    applyNewRound();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room?.round_advanced_at, phase, isHost]);

  // ── Host only: once every participant has voted, close the round
  // automatically instead of relying solely on a manual tap. Votes aren't
  // tracked per-voter on the client, so this approximates "everyone voted"
  // as total votes-cast >= participant count; the 👑 host button below is
  // now gated to phase 'voting' plus at least one cast vote (see
  // canControlRound), so it's just a fallback for a straggler who never
  // votes, not exposed for the whole round the way it used to be.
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

  // ── Sudden Death countdown — derived from the persisted deadline
  // (sudden_death_deadline, a real timestamp column), not a bare
  // broadcast, so a late-joining or reconnecting client computes the same
  // countdown as everyone else from the same `rooms` UPDATE. ────────────
  useEffect(() => {
    if (room?.phase === "sudden_death") setWasSuddenDeath(true);
  }, [room?.phase]);

  useEffect(() => {
    if (room?.phase !== "sudden_death" || !room.sudden_death_deadline) {
      setSuddenDeathSecondsLeft(0);
      return;
    }
    const deadline = new Date(room.sudden_death_deadline).getTime();
    const tick = () => setSuddenDeathSecondsLeft(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
    tick();
    const interval = setInterval(tick, 250);
    return () => clearInterval(interval);
  }, [room?.phase, room?.sudden_death_deadline]);

  // ── Sudden Death red pulse — continuous flicker while the blitz is live.
  useEffect(() => {
    if (room?.phase !== "sudden_death") {
      suddenDeathFlickerAnim.setValue(0.3);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(suddenDeathFlickerAnim, { toValue: 0.55, duration: 450, useNativeDriver: true }),
        Animated.timing(suddenDeathFlickerAnim, { toValue: 0.25, duration: 450, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [room?.phase, suddenDeathFlickerAnim]);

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

  // Captures the off-screen ShareCard (rendered further below, mounted
  // whenever there's a winning entry that's mine) and opens the native
  // share sheet — same helper Home/Heute's "Teilen" button uses.
  const handleShareWin = async () => {
    setShareBusy(true);
    try {
      await captureAndShare(shareCardRef, t.share.dialogTitle);
    } catch (err) {
      console.error("[Party] share failed:", err);
      showAlert("", t.share.shareFailed);
    } finally {
      setShareBusy(false);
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
        const next = tv - 1;
        if (next <= 5 && next > 0) { safeImpact(Haptics.ImpactFeedbackStyle.Light); playSound("tick"); }
        return next;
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
  const enterRoom = (roomRow: Room, host: boolean) => {
    setRoom(roomRow);
    setIsHost(host);
    lastRoundNumberRef.current = roomRow.round_number;
    lastRoundAdvancedAtRef.current = roomRow.round_advanced_at ?? null;
    activeQuestionIdRef.current = roomRow.question_id ?? null;
    refetchParticipants();

    const channel = roomsApi.subscribeToRoom(roomRow.id, {
      onParticipantJoin: refetchParticipants,
      onParticipantUpdate: refetchParticipants,
      onAnswerNew: refetchAnswers,
      onVoteUpdate: refetchAnswers,
      onRoomUpdate: (payload: any) => {
        useRoomStore.getState().setRoom(payload.new as Room);
      },
    });
    setChannel(channel);

    setPhase(roomRow.phase === "playing" ? "style" : roomRow.phase === "ended" ? "scoreboard" : "lobby");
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
      showAlert(t.party.createFailedTitle, t.party.createFailedMsg);
    } finally {
      setPendingArenaId(null);
      setBusy(false);
    }
  };

  const handleJoin = async () => {
    const code = joinInput.trim().toUpperCase();
    const trimmedGuestName = guestName.trim();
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
      const roomRow = await roomsApi.join(code, currentUser ? undefined : trimmedGuestName, "party");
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
    } catch (err) {
      // "Room mode mismatch" (see join_room's expected_mode check) means
      // this succeeded in identifying a couple-room code typed into this
      // generic field — same graceful redirect as the roomRow.mode branch
      // above, just reached via the rejection path instead of a successful
      // response, since the server now refuses the join outright rather
      // than letting it through and returning the room.
      if (err instanceof Error && err.message.includes("Room mode mismatch")) {
        showAlert("", t.party.wrongModeCoupleMsg);
        router.push({ pathname: "/(tabs)/play/couple", params: { prefillCode: code } });
        return;
      }
      console.error("[Party] handleJoin failed:", err instanceof Error ? err.message : err);
      showAlert(t.party.invalidCodeTitle, t.party.invalidCodeMsg);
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
      await Share.share({ message: t.party.shareMessage(room.code) });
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
    } catch {
      // Best-effort — host can just tap again.
    } finally {
      setBusy(false);
    }
  };

  // ── Style + answer ─────────────────────────────────────────────
  const handleStyleSelect = (s: Style) => {
    safeImpact(Haptics.ImpactFeedbackStyle.Light);
    setStyle(s);
    setPhase("answering");
    startTimer();
  };

  const submitAnswer = async (timedOut = false) => {
    if (!timedOut) { safeImpact(Haptics.ImpactFeedbackStyle.Medium); playSound("submit"); }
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
          language: lang.toLowerCase() as Enums<"language_code">,
          room_id: currentRoom.id,
          guest_name: currentUser ? undefined : guestName.trim() || undefined,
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
      } catch (err) {
        // Was previously a silent best-effort catch — logged now because a
        // swallowed insert failure here (RLS, network, etc.) is exactly
        // what would make this player's answer never exist server-side
        // while their own client still moves on to voting as if it had.
        console.error("[Party] submitAnswer: answers.submit() FAILED", err);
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
    safeImpact(Haptics.ImpactFeedbackStyle.Medium);
    playSound("vote");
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
      const result = await roomsApi.closeRound(room.id, hostToken ?? undefined);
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
      // let host and non-host clients disagree in the first place.
      //
      // A tie holds the room at the same round_number ('tie_pending'), so
      // there's no later round-number-change echo for this ref to
      // suppress — leave it false so the *actual* resolution (Continue or
      // a Sudden Death blitz winner), which does change round_number,
      // isn't mistaken for an echo of this tie detection and skipped.
      hostAppliedRoundEndRef.current = !result.is_tie;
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
  const applyNewRound = () => {
    stopReveal();
    setRevealStage("done");
    resetRound();
    myAnswerId.current = null;
    // room.question_id already advanced to this round back when
    // close_round ran — only now is it correct to start treating it as
    // "the question currently being played" (see activeQuestionIdRef).
    activeQuestionIdRef.current = useRoomStore.getState().room?.question_id ?? null;
    setRoundResult(null);
    setStyle(null);
    setInput("");
    setWasSuddenDeath(false);
    setPhase("style");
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
  // If the round is still an unresolved tie ('tie_pending' — the host
  // hasn't picked Sudden Death — or 'sudden_death' itself, if nobody
  // submitted in time and the host is falling back), tapping "Continue"
  // first has to resolve it server-side (award the flat tie XP, advance
  // round_number) before there's anything to locally move on to.
  const handleNewRound = async () => {
    if (!isHost || busy) return;
    const currentRoom = useRoomStore.getState().room;
    if (currentRoom && (currentRoom.phase === "tie_pending" || currentRoom.phase === "sudden_death")) {
      setBusy(true);
      try {
        // Suppress the round-change effect's own re-derivation once the
        // realtime echo of this resolution lands — this call already
        // moves the UI on directly below, same reasoning as
        // handleNextRound's use of the same ref for a normal round end.
        hostAppliedRoundEndRef.current = true;
        const result = await roomsApi.resolveTie(currentRoom.id, hostToken ?? undefined);
        if (result.room) useRoomStore.getState().setRoom(result.room);
      } catch {
        // Best-effort — leave the room at tie_pending/sudden_death; the
        // host can just tap "Continue" again.
        hostAppliedRoundEndRef.current = false;
        setBusy(false);
        return;
      }
      setBusy(false);
    }
    applyNewRound();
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
  // waiting on the realtime echo, same as handleNewRound's resolveTie call.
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

  // ── Host only: starts the 15s Sudden Death blitz on the same question ──
  const handleStartSuddenDeath = async () => {
    if (!isHost || !room || busy) return;
    setBusy(true);
    try {
      await roomsApi.startSuddenDeath(room.id);
      // Every client (host included) picks up phase='sudden_death' via the
      // realtime `rooms` UPDATE subscription — no local state to set here.
    } catch {
      // Best-effort — the room stays at tie_pending; host can retry.
    } finally {
      setBusy(false);
    }
  };

  // ── Tied player only: submits a blitz answer and races to claim it ──
  const handleSubmitSuddenDeath = async () => {
    if (!room || suddenDeathBusy) return;
    const iAmEligible = roundResult?.winners.some((w) => w.isMine) ?? false;
    if (!iAmEligible) return;
    setSuddenDeathBusy(true);
    try {
      const real = await answersApi.submit({
        question_id: room.question_id!,
        text: blitzInput.trim() || t.common.noAnswer,
        style: style ?? "honest",
        language: lang.toLowerCase() as Enums<"language_code">,
        room_id: room.id,
        guest_name: currentUser ? undefined : guestName.trim() || undefined,
      });
      await roomsApi.submitSuddenDeath(room.id, real.id);
      // Win or lose the race, the room's phase/round_number transition
      // (realtime `rooms` UPDATE) is what drives every client — including
      // this one — to the resolved reveal via the round-change effect
      // above. Nothing else to do here on success.
    } catch {
      // Lost the race (already_closed) or the window closed — best-effort;
      // the realtime transition away from 'sudden_death' resolves this
      // client the same way every non-winning client resolves it.
    } finally {
      setBlitzInput("");
      setSuddenDeathBusy(false);
    }
  };

  const handleLeave = () => {
    // Host leaving ends the room for everyone, not just this client — see
    // room-actions/index.ts's end_room. Every host-only action (advancing
    // a round, resolving a tie, sudden death's fallback, skipping a
    // question) already made the room unusable for whoever's left the
    // moment the host walked away; this just makes that visible to them
    // instead of leaving them waiting on a room nothing can ever move
    // again. Fire-and-forget: this client's own screen leaves immediately
    // either way (leaveRoom() below unsubscribes before any echo of this
    // could arrive), and if the call fails the room is simply abandoned
    // silently, same as the old fully-local-only behavior — never worse.
    const currentRoom = useRoomStore.getState().room;
    if (isHost && currentRoom) {
      roomsApi.endRoom(currentRoom.id, hostToken ?? undefined).catch(() => {});
    }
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
    setSelectedRoomMode(null);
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
  const langKey    = lang.toLowerCase() as "de" | "ar" | "en";
  const timerColor = timeLeft <= 10 ? Colors.red : Colors.accent;
  const sortedParticipants = [...participants].sort((a, b) => b.score - a.score);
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
  // Duel's guest-hosted rooms are gone (see PARTY_ROOM_MODES/
  // handleSelectRoomMode) — isHost now always implies a real, logged-in
  // user, so this is permanently false. Left in place rather than deleted:
  // a guest host's session token only ever covered start_game/close_round/
  // resolve_tie_continue (see room-actions/index.ts), never Sudden Death,
  // so this still correctly hides the button for the one case it could
  // ever apply to (a still-open historical Duel room from before this
  // change) instead of letting a stale client hit a silent 401 —
  // handleStartSuddenDeath fails best-effort/silent on error, which would
  // otherwise look exactly like the "nothing happens" Alert.alert bug this
  // same file already had.
  const isGuestHost = isHost && !currentUser;
  const maxRoundVotes = roundResult?.winners[0]?.votes || 1;
  // The player's own winning entry this round, if any — feeds both the
  // per-card "Teilen" button and the off-screen ShareCard below.
  const myWin = roundResult?.winners.find((w) => w.isMine) ?? null;

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <ComboBadge streak={winStreak} label={t.common.comboBadge(winStreak)} top={insets.top + 8} isRtl={isRtl} />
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

                {/* Step 1: room-size mode cards — 2-8er/Big Party each set
                    selectedRoomMode and advance to the category/arena
                    picker below (step 2, handleCreate(arenaId) actually
                    creates the room from there); both require login (see
                    handleSelectRoomMode) — there used to be a 3rd, "duel"
                    (2er), creatable without an account, removed as
                    redundant with 2-8er. Paar-Modus is a straight
                    navigation to its own screen, unchanged — couple.tsx owns
                    its whole room-creation flow independently, this is just
                    another card alongside the room-size ones, given its own
                    full-width row (modeCardWrapFull) so it doesn't share a
                    line with 2-8er/Big Party now that there are only 2 of
                    them instead of 3.
                    2-column grid — flexRow(isRtl) on the grid container
                    mirrors column order in RTL the same way every other
                    multi-column row in this screen does (see styleGrid).
                    Each card gets its own dedicated entryModeCard* styles
                    (distinct from step 2's shared modeCard* styles below) so
                    restyling this step never touches the category picker. */}
                <View style={[styles.modeGrid, flexRow(isRtl)]}>
                  {PARTY_ROOM_MODES.map((m) => {
                    const copy = t.party.roomModes[m.id];
                    const hue = PartyModeColors[m.id];
                    return (
                      <TouchableOpacity
                        key={m.id}
                        onPress={() => handleSelectRoomMode(m)}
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
                              {m.icon}
                            </Text>
                            <View>
                              <Text style={styles.entryModeCardEmoji}>{m.icon}</Text>
                              <Text style={[styles.entryModeCardTitle, { color: hue.text }, isRtl && styles.rtl]} numberOfLines={1}>{copy.title}</Text>
                              <Text style={[styles.entryModeCardSub, { color: hue.text }, isRtl && styles.rtl]} numberOfLines={2}>{copy.subtitle}</Text>
                            </View>
                            <View style={[styles.entryModeCardBadge, { alignSelf: isRtl ? "flex-end" : "flex-start" }]}>
                              <Text style={[styles.entryModeCardBadgeTxt, { color: hue.text }]}>{copy.badge}</Text>
                            </View>
                          </View>
                        </View>
                      </TouchableOpacity>
                    );
                  })}

                  {/* Couple mode — a private 2-person room, same
                      infrastructure as Party (mode='couple'), its own
                      screen. t.couple.cardTitle already carries its own
                      leading emoji (see lib/i18n.ts), unlike the room-size
                      cards above, so this card has no separate small icon —
                      only the decorative background flourish, using the
                      same emoji (COUPLE_EMOJI) for visual consistency.
                      Full-width (modeCardWrapFull) — with 2-8er/Big Party
                      exactly filling the row above it (2 cards x 47.5% +
                      gap), a half-width Paar card would sit alone in a row
                      shared with nothing, wasting half the width; full-width
                      reads as a clean single-card row instead and puts it
                      right below the room-size pair, ahead of whosaidit/
                      impostor/guessme further down. */}
                  <TouchableOpacity
                    onPress={() => router.push("/(tabs)/play/couple")}
                    activeOpacity={0.85}
                    style={[styles.modeCardWrap, styles.modeCardWrapFull]}
                  >
                    <View style={[styles.entryModeCardShadow, { backgroundColor: PartyModeColors.couple.shadow }]}>
                      <View style={[styles.entryModeCard, { backgroundColor: PartyModeColors.couple.fill }]}>
                        <Text
                          style={[styles.entryModeCardEmojiBg, isRtl ? { left: -10 } : { right: -10 }]}
                          numberOfLines={1}
                        >
                          {COUPLE_EMOJI}
                        </Text>
                        <View>
                          <Text style={[styles.entryModeCardTitle, { color: PartyModeColors.couple.text }, isRtl && styles.rtl]} numberOfLines={1}>{t.couple.cardTitle}</Text>
                          <Text style={[styles.entryModeCardSub, { color: PartyModeColors.couple.text }, isRtl && styles.rtl]} numberOfLines={2}>{t.couple.cardSubtitle}</Text>
                        </View>
                        <View style={[styles.entryModeCardBadge, { alignSelf: isRtl ? "flex-end" : "flex-start" }]}>
                          <Text style={[styles.entryModeCardBadgeTxt, { color: PartyModeColors.couple.text }]}>{t.couple.badgeLabel}</Text>
                        </View>
                      </View>
                    </View>
                  </TouchableOpacity>

                  {/* "Wer hat das gesagt?" — 5th card, same
                      straight-navigation pattern as Couple just above
                      (t.whosaidit.cardTitle already carries its own leading
                      emoji, same reasoning as Couple's cardTitle). */}
                  <TouchableOpacity
                    onPress={() => router.push("/(tabs)/play/whosaidit")}
                    activeOpacity={0.85}
                    style={styles.modeCardWrap}
                  >
                    <View style={[styles.entryModeCardShadow, { backgroundColor: PartyModeColors.whosaidit.shadow }]}>
                      <View style={[styles.entryModeCard, { backgroundColor: PartyModeColors.whosaidit.fill }]}>
                        <Text
                          style={[styles.entryModeCardEmojiBg, isRtl ? { left: -10 } : { right: -10 }]}
                          numberOfLines={1}
                        >
                          {WHOSAIDIT_EMOJI}
                        </Text>
                        <View>
                          <Text style={[styles.entryModeCardTitle, { color: PartyModeColors.whosaidit.text }, isRtl && styles.rtl]} numberOfLines={1}>{t.whosaidit.cardTitle}</Text>
                          <Text style={[styles.entryModeCardSub, { color: PartyModeColors.whosaidit.text }, isRtl && styles.rtl]} numberOfLines={2}>{t.whosaidit.cardSubtitle}</Text>
                        </View>
                        <View style={[styles.entryModeCardBadge, { alignSelf: isRtl ? "flex-end" : "flex-start" }]}>
                          <Text style={[styles.entryModeCardBadgeTxt, { color: PartyModeColors.whosaidit.text }]}>{t.whosaidit.badgeLabel}</Text>
                        </View>
                      </View>
                    </View>
                  </TouchableOpacity>

                  {/* "Der Hochstapler" — 6th card, same straight-navigation
                      pattern as Couple/whosaidit above (t.impostor.cardTitle
                      already carries its own leading emoji, same reasoning). */}
                  <TouchableOpacity
                    onPress={() => router.push("/(tabs)/play/impostor")}
                    activeOpacity={0.85}
                    style={styles.modeCardWrap}
                  >
                    <View style={[styles.entryModeCardShadow, { backgroundColor: PartyModeColors.impostor.shadow }]}>
                      <View style={[styles.entryModeCard, { backgroundColor: PartyModeColors.impostor.fill }]}>
                        <Text
                          style={[styles.entryModeCardEmojiBg, isRtl ? { left: -10 } : { right: -10 }]}
                          numberOfLines={1}
                        >
                          {IMPOSTOR_EMOJI}
                        </Text>
                        <View>
                          <Text style={[styles.entryModeCardTitle, { color: PartyModeColors.impostor.text }, isRtl && styles.rtl]} numberOfLines={1}>{t.impostor.cardTitle}</Text>
                          <Text style={[styles.entryModeCardSub, { color: PartyModeColors.impostor.text }, isRtl && styles.rtl]} numberOfLines={2}>{t.impostor.cardSubtitle}</Text>
                        </View>
                        <View style={[styles.entryModeCardBadge, { alignSelf: isRtl ? "flex-end" : "flex-start" }]}>
                          <Text style={[styles.entryModeCardBadgeTxt, { color: PartyModeColors.impostor.text }]}>{t.impostor.badgeLabel}</Text>
                        </View>
                      </View>
                    </View>
                  </TouchableOpacity>

                  {/* "Errate meine Antwort" — 7th card, same straight-
                      navigation pattern as whosaidit/impostor above
                      (t.guessme.cardTitle already carries its own leading
                      emoji, same reasoning). */}
                  <TouchableOpacity
                    onPress={() => router.push("/(tabs)/play/guessme")}
                    activeOpacity={0.85}
                    style={styles.modeCardWrap}
                  >
                    <View style={[styles.entryModeCardShadow, { backgroundColor: PartyModeColors.guessme.shadow }]}>
                      <View style={[styles.entryModeCard, { backgroundColor: PartyModeColors.guessme.fill }]}>
                        <Text
                          style={[styles.entryModeCardEmojiBg, isRtl ? { left: -10 } : { right: -10 }]}
                          numberOfLines={1}
                        >
                          {GUESSME_EMOJI}
                        </Text>
                        <View>
                          <Text style={[styles.entryModeCardTitle, { color: PartyModeColors.guessme.text }, isRtl && styles.rtl]} numberOfLines={1}>{t.guessme.cardTitle}</Text>
                          <Text style={[styles.entryModeCardSub, { color: PartyModeColors.guessme.text }, isRtl && styles.rtl]} numberOfLines={2}>{t.guessme.cardSubtitle}</Text>
                        </View>
                        <View style={[styles.entryModeCardBadge, { alignSelf: isRtl ? "flex-end" : "flex-start" }]}>
                          <Text style={[styles.entryModeCardBadgeTxt, { color: PartyModeColors.guessme.text }]}>{t.guessme.badgeLabel}</Text>
                        </View>
                      </View>
                    </View>
                  </TouchableOpacity>
                </View>

                {/* Divider */}
                <View style={[styles.dividerRow, flexRow(isRtl)]}>
                  <View style={styles.dividerLine} />
                  <Text style={styles.dividerTxt}>{t.party.orJoin}</Text>
                  <View style={styles.dividerLine} />
                </View>

                {/* Join by code — dashed-border card, separated from the
                    mode grid above by the divider. Nickname field for this
                    (if logged out) lives above the mode grid. */}
                <View style={styles.inviteCard}>
                  <Text style={[styles.inviteLabel, isRtl && styles.rtl]}>{t.party.inviteLabel}</Text>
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
                      style={[
                        styles.joinBtn,
                        (joinInput.trim().length < 6 || busy || (!currentUser && !guestName.trim())) && styles.joinBtnOff,
                      ]}
                      onPress={handleJoin}
                      disabled={joinInput.trim().length < 6 || busy || (!currentUser && !guestName.trim())}
                      activeOpacity={0.85}
                    >
                      <Text style={styles.joinBtnTxt}>{t.party.join}</Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {/* ── Solo-Abenteuer: Zeitkapsel / Reisen — moved here from
                    the Heute screen (were its "Mehr entdecken" section,
                    same label/tiles, just relocated). Below everything
                    else in step 1 (mode grid + join card), separated by a
                    thin plain divider since it's an unrelated, secondary
                    section rather than another alternative to "join by
                    code" above it (which is why this isn't the same
                    dividerRow/"oder" treatment). TimeCapsuleCard/
                    JourneyCard are fully self-contained tiles — gradient,
                    border, flourish emoji, own modals — reused exactly as
                    on Heute, nothing about them changed. */}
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
                {ARENAS.map((a) => {
                  const isMixed = a.id === "mixed";
                  const title = isMixed ? t.party.freePlayTitle : a.names[langKey];
                  const subtitle = isMixed ? t.party.freePlaySubtitle : t.party.arenaCardSubtitle(a.names[langKey]);
                  const hue = CategoryColors[a.id];
                  return (
                    <TouchableOpacity
                      key={a.id}
                      onPress={() => handleCreate(a.id)}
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
              PHASE: STYLE / ANSWERING — shared question card
          ════════════════════════════════════════════════ */}
          {(phase === "style" || phase === "answering" || phase === "voting") && (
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

          {/* Skip (host only) — style/answering only, hidden (not just
              disabled) once this round's one skip is used. */}
          {isHost && (phase === "style" || phase === "answering") && room?.question_skipped_round !== room?.round_number && (
            <TouchableOpacity
              style={styles.skipQuestionBtn}
              onPress={handleSkipQuestion}
              activeOpacity={0.7}
              disabled={busy}
            >
              <Text style={styles.skipQuestionTxt}>{t.party.skipQuestionBtn}</Text>
            </TouchableOpacity>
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
              synced via realtime; registered players stay anonymous
              ("Spieler N"), guests are shown their own guest_name.
          ════════════════════════════════════════════════ */}
          {phase === "voting" && (
            <View>
              <Text style={[styles.sectionLabel, isRtl && styles.rtl]}>{t.common.voteForBest}</Text>

              {votingOrderAnswers.filter((a) => !hiddenAnswerIds.has(a.id)).map((a, idx) => {
                const isOwn   = a.user_id === currentUser?.id || a.id === myAnswerId.current;
                const isVoted = votedAnswerId === a.id;
                const styleKey = ((a.style as Style) ?? "honest");
                const m = STYLE_META.find((s) => s.key === styleKey) ?? STYLE_META[1];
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
                      {!isOwn && (
                        <TouchableOpacity
                          onPress={() => setReportingId(a.id)}
                          activeOpacity={0.7}
                          accessibilityLabel={t.report.flagLabel}
                          style={styles.reportBtn}
                        >
                          <Text style={styles.reportBtnTxt}>🚩</Text>
                        </TouchableOpacity>
                      )}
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
                    // Left in place as an empty slot (not filtered out of
                    // revealList itself) rather than re-indexed — cardAnim/
                    // barAnim above are matched to this array's original
                    // positions, and reporting mid-reveal is rare enough
                    // that a gap is preferable to renumbering every other
                    // card's animation.
                    if (hiddenAnswerIds.has(r.answerId)) return null;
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
                          {!r.isMine && (
                            <TouchableOpacity
                              onPress={() => setReportingId(r.answerId)}
                              activeOpacity={0.7}
                              accessibilityLabel={t.report.flagLabel}
                              style={styles.reportBtn}
                            >
                              <Text style={styles.reportBtnTxt}>🚩</Text>
                            </TouchableOpacity>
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
                        {!roundResult.isTie && wasSuddenDeath && (
                          <Text style={styles.suddenDeathWinnerTag}>
                            {t.party.suddenDeathWinner(w.isMine ? t.common.ownTag : (w.name ?? t.party.playerLabel(i + 1)))}
                          </Text>
                        )}
                        <Text style={styles.winnerTxt}>{w.text}</Text>
                        <View style={[styles.winnerVotesRow, flexRow(isRtl)]}>
                          <Text style={styles.winnerVotes}>❤️ {w.votes}</Text>
                          {!w.isMine && (
                            <TouchableOpacity
                              onPress={() => setReportingId(w.answerId)}
                              activeOpacity={0.7}
                              accessibilityLabel={t.report.flagLabel}
                              style={styles.reportBtn}
                            >
                              <Text style={styles.reportBtnTxt}>🚩</Text>
                            </TouchableOpacity>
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

                  {(() => {
                    const myLoserEntry = revealList.find((c) => c.isMine);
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

                  {/* Actions */}
                  <View style={styles.scoreActions}>
                    {room?.phase === "ended" ? (
                      <TouchableOpacity style={styles.leaveRoomBtn} onPress={handleLeave} activeOpacity={0.85}>
                        <Text style={styles.leaveRoomTxt}>{t.party.leaveLobby}</Text>
                      </TouchableOpacity>
                    ) : isHost ? (
                      <Animated.View style={{ transform: [{ scale: newRoundBtnAnim }], opacity: newRoundBtnAnim, gap: Spacing.sm }}>
                        {roundResult?.isTie && room?.phase === "tie_pending" && !isGuestHost && (
                          <TouchableOpacity
                            style={styles.suddenDeathBtn}
                            onPress={handleStartSuddenDeath}
                            disabled={busy}
                            activeOpacity={0.85}
                          >
                            <Text style={styles.suddenDeathBtnTxt}>{t.party.suddenDeathBtn}</Text>
                          </TouchableOpacity>
                        )}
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

      {/* ── Sudden Death: full-screen red pulse + countdown + blitz input ── */}
      {room?.phase === "sudden_death" && (
        <View style={styles.suddenDeathOverlay} pointerEvents="box-none">
          <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFillObject, styles.suddenDeathPulse, { opacity: suddenDeathFlickerAnim }]} />

          {/* This overlay is position:absolute + zIndex:60 with a near-opaque
              background — it visually paints over the header's own "✕"
              (handleLeave), which is still technically underneath and still
              gets touches (the overlay's own pointerEvents is "box-none"),
              but nobody can SEE it's there. A tied player who isn't the
              host and doesn't want to type had no visible way out at all.
              This is a real, separate close button, always shown regardless
              of host/eligibility. */}
          <TouchableOpacity
            style={styles.suddenDeathCloseBtn}
            onPress={handleLeave}
            activeOpacity={0.7}
            accessibilityLabel={t.party.leaveLabel}
          >
            <Text style={styles.suddenDeathCloseTxt}>✕</Text>
          </TouchableOpacity>

          <View style={styles.suddenDeathContent} pointerEvents="box-none">
            <Text style={styles.suddenDeathTitle}>{t.party.suddenDeathTitle}</Text>
            {/* Sudden Death replays the SAME question as the tied round
                (see handleSubmitSuddenDeath's room.question_id!) — questionText
                is already correct here, just never rendered before. */}
            <Text style={[styles.suddenDeathQuestion, isRtl && styles.rtl]}>{questionText}</Text>
            <Text style={styles.suddenDeathCountdown}>{suddenDeathSecondsLeft}</Text>
            <Text style={[styles.suddenDeathHint, isRtl && styles.rtl]}>{t.party.suddenDeathHint}</Text>

            {/* sudden_death is one of the actions the room-actions auth gate
                requires a real account for (see index.ts) — a guest's
                submitSuddenDeath call 401s regardless of eligibility, so
                don't show an input that can never actually win. */}
            {roundResult?.winners.some((w) => w.isMine) && !!currentUser && (
              <View style={styles.suddenDeathInputWrap}>
                <TextInput
                  style={[styles.suddenDeathInput, isRtl && styles.rtl]}
                  placeholder={t.party.placeholder}
                  placeholderTextColor="rgba(255,255,255,0.55)"
                  value={blitzInput}
                  onChangeText={(text) => setBlitzInput(text.slice(0, 80))}
                  maxLength={80}
                  editable={!suddenDeathBusy}
                  autoFocus
                />
                <TouchableOpacity
                  style={[styles.suddenDeathSubmitBtn, suddenDeathBusy && styles.suddenDeathSubmitBtnOff]}
                  onPress={handleSubmitSuddenDeath}
                  disabled={suddenDeathBusy}
                  activeOpacity={0.85}
                >
                  {suddenDeathBusy
                    ? <ActivityIndicator size="small" color="#fff" />
                    : <Text style={styles.suddenDeathSubmitTxt}>{t.party.submit}</Text>}
                </TouchableOpacity>
              </View>
            )}

            {isHost && (
              <TouchableOpacity style={styles.suddenDeathFallbackBtn} onPress={handleNewRound} disabled={busy} activeOpacity={0.8}>
                <Text style={styles.suddenDeathFallbackTxt}>{t.party.continueBtn}</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      )}

      {/* ── Share-as-image: ShareCard rendered off-screen (far outside
          the viewport, not opacity:0 — some platforms skip rendering
          fully transparent views) so it's already painted by the time
          the winner card's "Teilen" button can be tapped. Mounted only
          while there's a winning entry that's mine. ── */}
      {myWin && (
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
      )}

      <ReportModal
        visible={!!reportingId}
        answerId={reportingId}
        onClose={() => setReportingId(null)}
        onReported={(answerId) => setHiddenAnswerIds((prev) => new Set(prev).add(answerId))}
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
  leaveBtn: { backgroundColor: Colors.surface, borderRadius: BorderRadius.full, width: 32, height: 32, justifyContent: "center", alignItems: "center", borderWidth: 1, borderColor: Colors.border },
  leaveTxt: { ...Typography.label, color: Colors.muted, fontWeight: "700" },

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
  // mirrors column order in RTL; wrap+gap lays cards out in pairs same as
  // styleGrid below. Each card is ~47.5% wide so two plus the gap fit one row.
  // Shared by both step 1 and step 2 — purely structural (just sizes the
  // wrap), no visual styling tied to either step's card redesign.
  modeGrid:         { flexWrap: "wrap", gap: Spacing.sm, marginBottom: Spacing.md },
  modeCardWrap:     { width: "47.5%" },
  // Breaks a card out of the 2-per-row flow onto its own full-width row —
  // used by the Paar card below the 2-8er/Big Party pair (see its comment).
  modeCardWrapFull: { width: "100%" },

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
  // white and dark depending on how light the specific fill is.
  entryModeCardShadow: { borderRadius: BorderRadius.xl },
  entryModeCard:        { borderRadius: BorderRadius.xl, padding: Spacing.md, minHeight: 156, marginBottom: 3, justifyContent: "space-between", overflow: "hidden" },
  entryModeCardEmojiBg: { position: "absolute", top: -10, fontSize: 72, opacity: 0.18 },
  entryModeCardEmoji:   { fontSize: 22, marginBottom: 4 },
  entryModeCardTitle:   { ...Typography.h3 },
  entryModeCardSub:     { ...Typography.caption, opacity: 0.85, marginTop: 2 },
  entryModeCardBadge:   { backgroundColor: "rgba(0,0,0,0.15)", borderRadius: BorderRadius.full, paddingHorizontal: Spacing.sm, paddingVertical: 3, marginTop: Spacing.xs },
  entryModeCardBadgeTxt: { ...Typography.label, fontWeight: "800" },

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
  startBtn:       { backgroundColor: Colors.accent, borderRadius: BorderRadius.lg, paddingVertical: 16, alignItems: "center", marginBottom: Spacing.sm, shadowColor: Colors.accent, shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.4, shadowRadius: 16, elevation: 8 },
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
  suddenDeathWinnerTag: { ...Typography.caption, color: Colors.red, fontWeight: "800", marginTop: 2 },
  winnerTxt:    { fontSize: 17, fontWeight: "700", color: Colors.text, lineHeight: 24 },
  winnerVotesRow: { alignItems: "center", gap: Spacing.sm },
  winnerVotes:  { ...Typography.caption, color: Colors.amber, fontWeight: "700" },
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

  suddenDeathOverlay: {
    ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(10,0,0,0.9)",
    justifyContent: "center", alignItems: "center", zIndex: 60,
  },
  suddenDeathPulse: { backgroundColor: Colors.red },
  // Always visible regardless of RTL — a corner close button, same
  // physical position either way, same idiom as most modal ✕ buttons.
  suddenDeathCloseBtn: {
    position: "absolute", top: 16, right: 16, zIndex: 61,
    backgroundColor: "rgba(255,255,255,0.15)",
    borderRadius: BorderRadius.full,
    width: 36, height: 36,
    justifyContent: "center", alignItems: "center",
    borderWidth: 1, borderColor: "rgba(255,255,255,0.3)",
  },
  suddenDeathCloseTxt: { fontSize: 18, fontWeight: "800", color: "#fff" },
  suddenDeathContent: { alignItems: "center", paddingHorizontal: Spacing.xl, gap: Spacing.sm, width: "100%" },
  suddenDeathTitle: { fontSize: 26, fontWeight: "900", color: "#fff", letterSpacing: 2 },
  suddenDeathQuestion: { ...Typography.body, color: "#fff", fontWeight: "600", textAlign: "center" },
  suddenDeathCountdown: { fontSize: 110, fontWeight: "900", color: "#fff", lineHeight: 118 },
  suddenDeathHint: { ...Typography.body, color: "rgba(255,255,255,0.85)", fontWeight: "700", marginBottom: Spacing.md },
  suddenDeathInputWrap: { width: "100%", gap: Spacing.sm },
  suddenDeathInput: {
    ...Typography.body, color: "#fff", backgroundColor: "rgba(255,255,255,0.12)",
    borderRadius: BorderRadius.lg, borderWidth: 1, borderColor: "rgba(255,255,255,0.35)",
    paddingHorizontal: Spacing.md, paddingVertical: 14,
  },
  suddenDeathSubmitBtn: { backgroundColor: "#fff", borderRadius: BorderRadius.lg, paddingVertical: 15, alignItems: "center" },
  suddenDeathSubmitBtnOff: { opacity: 0.5 },
  suddenDeathSubmitTxt: { ...Typography.button, color: Colors.red, fontSize: 16 },
  suddenDeathFallbackBtn: { marginTop: Spacing.lg, paddingVertical: 8, paddingHorizontal: Spacing.md },
  suddenDeathFallbackTxt: { ...Typography.caption, color: "rgba(255,255,255,0.6)", fontWeight: "600", textDecorationLine: "underline" },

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
  suddenDeathBtn:   { backgroundColor: Colors.red, borderRadius: BorderRadius.lg, paddingVertical: 14, alignItems: "center", shadowColor: Colors.red, shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.4, shadowRadius: 14, elevation: 6 },
  suddenDeathBtnTxt:{ ...Typography.button, color: "#fff", fontSize: 16 },
  leaveRoomBtn:  { backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, paddingVertical: 14, alignItems: "center", borderWidth: 1, borderColor: Colors.border },
  leaveRoomTxt:  { ...Typography.button, color: Colors.muted },

  rtl: { textAlign: "right", writingDirection: "rtl" },
});
