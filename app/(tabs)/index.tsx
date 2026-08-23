import React, { useState, useEffect, useLayoutEffect, useRef } from "react";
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
  RefreshControl,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import * as Notifications from "expo-notifications";
import * as Haptics from "expo-haptics";
import { safeImpact, safeNotification } from "../../lib/haptics";
import { playSound } from "../../lib/sound";
import { Colors, Spacing, Typography, BorderRadius } from "../../constants/design";
import { useLangStore, useProgressStore, useAuthStore, useNotificationStore, comboMultiplierForStreak } from "../../store";
import { translations, LANGS, type Lang } from "../../lib/i18n";
import { flexRow } from "../../lib/rtl";
import { useAccentColor } from "../../lib/useAccentColor";
import { supabase, auth, questions as questionsApi, answers as answersApi, stats as statsApi, social } from "../../lib/supabase";
import type { Enums } from "../../lib/database.types";
import { Avatar } from "../../components/Avatar";
import { ComboBadge } from "../../components/ComboBadge";
import { Companion, CompanionEgg, type CompanionHandle } from "../../components/Companion";
import { CompanionShowcase } from "../../components/CompanionShowcase";
import { useOwnCompanion } from "../../lib/useOwnCompanion";
import { nextStyleCountThreshold, STYLE_COUNT_THRESHOLDS } from "../../lib/companions";
import ViewShot from "react-native-view-shot";
import { ShareCard } from "../../components/ShareCard";
import {
  DailySummaryShareCard,
  CARD_WIDTH as SUMMARY_CARD_WIDTH,
  CARD_HEIGHT as SUMMARY_CARD_HEIGHT,
  type DailyQA,
} from "../../components/DailySummaryShareCard";
import { captureAndShare } from "../../lib/share";
import { showAlert, confirmAlert } from "../../lib/alert";
import { maybeShowSignupNudge } from "../../lib/signupNudge";
import { requestPermissionAndEnable, syncDailyReminder, shouldShowReEnablePrompt, maybeRetryPushTokenRegistration } from "../../lib/notifications";
import { ReactionBar } from "../../components/ReactionBar";
import { ReportModal } from "../../components/ReportModal";
import { CommentSection } from "../../components/CommentSection";
import { TimeCapsuleCard } from "../../components/TimeCapsuleCard";
import { JourneyCard } from "../../components/JourneyCard";
import { SubmitQuestionTile } from "../../components/SubmitQuestionTile";
import { SubmitQuestionPrompt } from "../../components/SubmitQuestionPrompt";
import { QuestionAttribution } from "../../components/QuestionAttribution";
import { WeeklyArchive } from "../../components/WeeklyArchive";
import { SectionHeaderLine } from "../../components/SectionHeaderLine";
import { LinearGradient } from "expo-linear-gradient";

// Wrap once at module level
const AnimatedTouchable = Animated.createAnimatedComponent(TouchableOpacity);

// ── Types ──────────────────────────────────────────────────────
type Phase = "style" | "answering" | "voting" | "results";
type Style = "funny" | "honest" | "brave" | "empathy";

interface Answer {
  id: string;
  text: string;
  style: Style;
  votes: number;
  isOwn?: boolean;
  // Only set for real backend answers (see syncAnswerToBackend) — userId
  // undefined means this is still the local optimistic copy of the
  // player's own answer, added to `answers` before the backend confirms
  // it (see submitAnswer/handleTimeUp); explicitly null means a real
  // guest answer.
  userId?: string | null;
  username?: string | null;
  avatarUrl?: string | null;
  // Guest's own display name (answers.guest_name) — null/undefined for a
  // registered user's answer.
  guestName?: string | null;
}

// ── Static content ─────────────────────────────────────────────
const STYLE_META: { key: Style; emoji: string; color: string }[] = [
  { key: "funny",   emoji: "😂", color: Colors.amber  },
  { key: "honest",  emoji: "💙", color: "#0F766E" },
  { key: "brave",   emoji: "🔥", color: Colors.red    },
  { key: "empathy", emoji: "🤝", color: Colors.accent },
];

// Daily question card restyle (2026-08 "bring color back" pass) — deep
// violet -> Colors.bg diagonal, and one flourish emoji per
// questions.question_type (supabase/sql/question_types.sql). Emoji only;
// the label text is looked up per-render via t.home.typeX (see
// questionTypeLabel below) since it needs the active language.
const QUESTION_CARD_GRADIENT: [string, string] = ["#2B1854", Colors.bg];
// "Antwort des Tages" card background — diagonal amber -> dark, same
// tinted-toward-surface idiom as WeeklyArchive.tsx's own ANSWERED_GRADIENT.
const AOTD_GRADIENT: [string, string] = [Colors.amber + "35", Colors.bg];
const QUESTION_TYPE_EMOJI: Record<string, string> = {
  hypothetical: "💭",
  confession:   "🤫",
  memory:       "📸",
  dilemma:      "⚖️",
  hot_take:     "🔥",
  prediction:   "🔮",
  persuade:     "🗣️",
  superlative:  "🏆",
  // ⚖️ is already dilemma's — judgment gets 🧭 (moral compass) instead of
  // the user-suggested ⚖️ to avoid a duplicate icon on the type pill.
  judgment:     "🧭",
  perspective:  "🫂",
};

const ANSWER_TIME = 55;

// Mock fallback for the world-mood bar: derive a style breakdown from
// whatever answers are already on screen instead of a separate random generator.
function deriveStatsFromAnswers(list: { style: Style }[]): Record<Style, number> {
  const counts: Record<Style, number> = { funny: 0, honest: 0, brave: 0, empathy: 0 };
  list.forEach((a) => { counts[a.style] += 1; });
  const total = list.length || 1;
  return {
    funny:   Math.round((counts.funny   / total) * 100),
    honest:  Math.round((counts.honest  / total) * 100),
    brave:   Math.round((counts.brave   / total) * 100),
    empathy: Math.round((counts.empathy / total) * 100),
  };
}

// World Pulse Teaser count formatting — "23.4k" above 1000, plain digits
// below (no point abbreviating "340").
function formatCount(n: number): string {
  return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);
}

// ReactionBar needs a real answers.id (FK-constrained) — the player's own
// answer before syncAnswerToBackend swaps in the real DB id is never a
// valid target for it.
function isRealAnswerId(id: string): boolean {
  return !id.startsWith("local-");
}

// ── Component ──────────────────────────────────────────────────
export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { lang, setLang } = useLangStore();
  const t = translations[lang];

  // Live event slot — currently off; flip to true once a real live event
  // is scheduled server-side to surface the banner and route into Fan Stage.
  const isLiveEventActive = false;

  const [phase,    setPhase]    = useState<Phase>("style");
  const [style,    setStyle]    = useState<Style | null>(null);
  const [input,    setInput]    = useState("");
  const [timeLeft, setTimeLeft] = useState(ANSWER_TIME);
  const [answers,  setAnswers]  = useState<Answer[]>([]);
  const [voted,    setVoted]    = useState<string | null>(null);
  const [xpShown,  setXpShown]  = useState(false);
  const [xpGained, setXpGained] = useState(0);
  // Which question's "answer first" hint (voting-phase render below) the
  // player has manually dismissed with the ✕ — a question id, not a
  // boolean, so dismissing is scoped to that one question and the hint
  // naturally reappears on the next unanswered one. Not persisted: a
  // fresh app session sees it again too.
  const [dismissedHintFor, setDismissedHintFor] = useState<string | null>(null);

  // ── Progress: XP / level / streak ──
  const { streakDays, winStreak, level, addXP, recordAnswerSubmitted, checkStreakOnOpen, recordRoundResult, setPendingWin, canSkipToday, recordSkip } = useProgressStore();
  const { addAnswerToHistory, updateLatestAnswer, answeredQuestionIds, addAnsweredQuestionId } = useAuthStore();
  const currentUser = useAuthStore((s) => s.user);
  // Admin-test-reset signal — see the effect near handleNextDaily below
  // for what consuming it actually does.
  const pendingAnswersReset = useAuthStore((s) => s.pendingAnswersReset);
  const setPendingAnswersReset = useAuthStore((s) => s.setPendingAnswersReset);

  // ── Soul companion: mounted directly on this screen (unlike profile's
  // pendingWin/pendingEvolution flags) since the reaction moment below
  // needs its ref the instant the player submits, not on some later
  // profile visit. Also reused as the share card's corner mascot.
  const { companion, companionStage, styleCounts, refetch: refetchCompanion } = useOwnCompanion();
  // For the bottom companion-progress row's summary line — same
  // count/threshold pair components/CompanionShowcase.tsx uses for its own
  // per-companion progress label.
  const companionCount = companion ? styleCounts[companion.style] ?? 0 : 0;
  const companionNextThreshold = nextStyleCountThreshold(companionCount);
  // Fraction toward the next stage, for the companion row's progress bar
  // (2026-08 "bring color back" pass) — companionNextThreshold alone is
  // only the band's END, so the band's START comes from the previous
  // threshold (0 for the first band). null threshold means stage 5/maxed.
  const companionBandStart = companionNextThreshold == null
    ? 0
    : STYLE_COUNT_THRESHOLDS[STYLE_COUNT_THRESHOLDS.indexOf(companionNextThreshold as typeof STYLE_COUNT_THRESHOLDS[number]) - 1] ?? 0;
  const companionProgressFraction = companionNextThreshold == null
    ? 1
    : Math.max(0, Math.min(1, (companionCount - companionBandStart) / (companionNextThreshold - companionBandStart)));
  const [showcaseVisible, setShowcaseVisible] = useState(false);

  // ── Pull-to-refresh ──
  const [refreshing, setRefreshing] = useState(false);
  // Bumped on every pull-to-refresh to force-remount TimeCapsuleCard/
  // JourneyCard below (each self-fetches via its own useFocusEffect keyed
  // on user id, with no refetch prop of its own) — see handleRefresh.
  const [refreshKey, setRefreshKey] = useState(0);

  // ── Post-answer reaction overlay: brief celebratory moment, ~2s total
  // (200ms in + 1500ms hold + 300ms out), then falls through to whatever
  // phase was already set (voting/results) underneath.
  const [reactionVisible, setReactionVisible] = useState(false);
  const reactionOpacity = useRef(new Animated.Value(0)).current;
  const reactionCompanionRef = useRef<CompanionHandle>(null);

  const triggerAnswerReaction = () => {
    if (!companion) return; // no dominant style yet (very first answer) — nothing to react with
    reactionOpacity.setValue(0);
    setReactionVisible(true);
    Animated.sequence([
      Animated.timing(reactionOpacity, { toValue: 1, duration: 200, useNativeDriver: true }),
      Animated.delay(1500),
      Animated.timing(reactionOpacity, { toValue: 0, duration: 300, useNativeDriver: true }),
    ]).start(() => setReactionVisible(false));
  };

  // Fires the win/happy animation once the reaction Companion instance is
  // actually mounted (it only exists while reactionVisible is true).
  useEffect(() => {
    if (reactionVisible) reactionCompanionRef.current?.triggerReaction("win");
  }, [reactionVisible]);
  const [levelUpValue, setLevelUpValue] = useState<number | null>(null);
  const [streakBrokenVisible, setStreakBrokenVisible] = useState(false);
  const goldFlashAnim = useRef(new Animated.Value(0)).current;
  const goldTextOpacity = useRef(new Animated.Value(0)).current;
  const goldTextScale   = useRef(new Animated.Value(0.6)).current;

  // ── Supabase: random question + live answers/votes, mock fallback ──
  // backendLiveRef is true only once this round's OWN answer has actually
  // been persisted — from then on the displayed answers/votes for this
  // round are real DB rows; otherwise everything stays on the local mock
  // path (seeded answers, in-memory vote counts) with zero behavior change.
  //
  // supaQuestion holds the raw row (both languages) so switching lang just
  // re-derives questionText below — it never triggers a second fetch, so
  // toggling DE/AR/EN doesn't change which question is on screen.
  const [supaQuestion, setSupaQuestion] = useState<{
    id: string; text_de: string; text_ar: string; text_en: string | null;
    submitted_by_user_id?: string | null; show_author?: boolean; submitter?: { username: string } | null;
    question_type?: string;
  } | null>(null);
  const [questionLoading, setQuestionLoading] = useState(true);
  const backendLiveRef = useRef(false);

  // ── Daily questions: exactly 3 per day, admin-confirmed (see
  // supabase/sql/daily_confirm.sql) — the player steps through them in
  // sequence (dailyIndex 0→1→2), then lands on the end-of-day state.
  // Empty array means the admin hasn't confirmed today's 3 questions yet
  // — this screen then shows the "coming soon" state instead of a
  // question (see the dailyNotConfigured render branch and the
  // mount-fetch effect below). There is no other question source anymore
  // — no random/bonus fallback.
  const [dailyQuestions, setDailyQuestions] = useState<
    {
      id: string; text_de: string; text_ar: string; text_en: string | null;
      submitted_by_user_id?: string | null; show_author?: boolean; submitter?: { username: string } | null;
      question_type?: string;
    }[]
  >([]);
  const [dailyIndex, setDailyIndex] = useState(0);
  // Accumulates the player's own answer (text + style) for each daily
  // question they've reached results on, keyed by question id — filled by
  // the effect below as `ownAnswer` becomes available, regardless of
  // whether that happened via a fresh submit or an already-answered
  // question's results being loaded straight away (enterQuestion). Powers
  // the end-of-day "Alle teilen" combined summary card; question text
  // itself is re-derived from dailyQuestions/lang at render time rather
  // than stored here, so a language switch mid-day never shows stale text.
  const [dailyAnswers, setDailyAnswers] = useState<Record<string, { answerText: string; style: Style }>>({});
  // True only while there's a next daily slot left to advance to — once
  // false, the player has reached the 3rd (last) question's results and
  // the results-phase button becomes the end-of-day message instead.
  const hasMoreDaily = dailyQuestions.length > 0 && dailyIndex + 1 < dailyQuestions.length;
  // Derived once loading finishes: true means the admin hasn't confirmed
  // today's 3 questions (or the fetch failed) — drives the "coming soon"
  // render branch further down, replacing the entire question flow.
  const dailyNotConfigured = !questionLoading && dailyQuestions.length === 0;

  // ── "Antwort des Tages": yesterday's top-voted answer, featured above
  // today's question. Null (no answer, or no daily questions configured
  // yesterday) simply hides the card — see supabase/sql/reactions.sql's
  // get_answer_of_the_day.
  const [answerOfTheDay, setAnswerOfTheDay] = useState<{
    answer_id: string;
    answer_text: string;
    style: string | null;
    vote_count: number;
    user_id: string | null;
    username: string | null;
    avatar_url: string | null;
    question_text_de: string;
    question_text_ar: string;
    question_text_en: string | null;
    question_submitted_by_user_id: string | null;
    question_show_author: boolean;
    question_submitter_username: string | null;
  } | null>(null);

  const fetchAnswerOfTheDay = async (isCancelled: () => boolean = () => false) => {
    try {
      const row = await questionsApi.getAnswerOfTheDay();
      if (!isCancelled()) setAnswerOfTheDay(row);
    } catch (err) {
      console.error("[Home] answer of the day fetch failed:", err);
      if (!isCancelled()) setAnswerOfTheDay(null);
    }
  };

  useEffect(() => {
    let cancelled = false;
    fetchAnswerOfTheDay(() => cancelled);
    return () => { cancelled = true; };
  }, []);

  const [worldStats, setWorldStats] = useState<Record<Style, number> | null>(null);
  // World Pulse Teaser (pre-answer FOMO strip) — today's total_answers from
  // daily_stats, independent of worldStats above (which is the style-mix
  // bar and only loads once results are shown). Null/0 hides the teaser
  // entirely rather than showing a hollow "0 people answered."
  const [todayAnswerCount, setTodayAnswerCount] = useState<number | null>(null);

  const pickQuestionText = (
    row: { text_de: string; text_ar: string; text_en: string | null } | null,
    l: Lang
  ): string | null => {
    if (!row) return null;
    if (l === "DE") return row.text_de;
    if (l === "AR") return row.text_ar;
    // text_en is only populated on some rows (e.g. the debate seed) —
    // fall back to German rather than dropping to the hardcoded prompt.
    return row.text_en ?? row.text_de;
  };

  const questionText = pickQuestionText(supaQuestion, lang) ?? t.home.question;
  // Question-type pill badge on the card — see QUESTION_TYPE_EMOJI above
  // for the emoji half; this is the language-dependent label half, so it
  // has to live inside the component (needs `t`), not next to that const.
  const questionTypeLabel = (qt: string | null | undefined): string => {
    switch (qt) {
      case "hypothetical": return t.home.typeHypothetical;
      case "confession":   return t.home.typeConfession;
      case "memory":        return t.home.typeMemory;
      case "dilemma":        return t.home.typeDilemma;
      case "hot_take":        return t.home.typeHotTake;
      case "prediction":       return t.home.typePrediction;
      case "persuade":          return t.home.typePersuade;
      case "superlative":        return t.home.typeSuperlative;
      case "judgment":            return t.home.typeJudgment;
      case "perspective":          return t.home.typePerspective;
      default:                    return t.home.typeHypothetical;
    }
  };
  // The question flow (style/answering/voting/results) only ever renders
  // once supaQuestion is set (see the dailyNotConfigured render branch
  // below), so "" here is an unreachable-in-practice placeholder, not a
  // real fallback id.
  const effectiveQuestionId = supaQuestion?.id ?? "";

  // Bug fix (2026-07-21): "answers from other questions appear under the
  // current question" — every answers.getForQuestion()/getRecent() call
  // was already correctly scoped by question_id in the query itself, but
  // several async fetches (the results-phase refetch effect,
  // syncAnswerToBackend) weren't cancelled when the player advanced to
  // the next daily question before they resolved. Worse, the results
  // refetch effect only depended on `[phase]` — when advancing from one
  // already-answered daily question straight to another (both landing
  // directly on "results", e.g. after answeredQuestionIds already
  // contains both from a past session), `phase` never
  // actually changes value, so React never re-ran or cancelled it,
  // letting a slow, stale fetch for the OLD question overwrite the new
  // question's already-correct answers whenever it finally resolved.
  // This ref is the single source of truth for "which question is
  // actually on screen right now" — every async answer fetch below checks
  // it immediately before calling setAnswers, and discards its result if
  // the player has since moved to a different question.
  const activeQuestionIdRef = useRef(effectiveQuestionId);
  useEffect(() => {
    activeQuestionIdRef.current = effectiveQuestionId;
  }, [effectiveQuestionId]);

  // ── Follow buttons on results-phase answer cards ───────────────
  const [followingIds, setFollowingIds] = useState<Set<string>>(new Set());
  const [followBusyId, setFollowBusyId] = useState<string | null>(null);

  // One answer per question per user: if this question's id is already in
  // answeredQuestionIds (persisted across sessions), skip style/answering
  // entirely and land on the voting phase with the question's real
  // answers loaded, instead of letting the same question be answered
  // again. Returns whether it took over the phase, so the caller (mount
  // fetch / handleNextDaily / lang reset) can skip its own "style" reset.
  const enterQuestion = async (questionId: string): Promise<boolean> => {
    if (!useAuthStore.getState().answeredQuestionIds.includes(questionId)) return false;
    try {
      const rows = await answersApi.getForQuestion(questionId, undefined, 10);
      console.log(`[Home] enterQuestion: question_id=${questionId} -> ${rows?.length ?? 0} answers`);
      // The player may have already moved on to a different question by
      // the time this resolves (e.g. tapped through a chain of
      // already-answered daily questions faster than this fetch) — never
      // let a stale fetch for a question that's no longer on screen apply
      // its answers to whatever IS on screen now.
      if (activeQuestionIdRef.current !== questionId) return false;
      const mapped: Answer[] = (rows ?? []).map((r: any) => ({
        id: r.id,
        text: r.text,
        style: (r.style ?? "honest") as Style,
        votes: r.vote_count ?? 0,
        isOwn: r.user_id != null && r.user_id === useAuthStore.getState().user?.id,
        userId: r.user_id ?? null,
        username: r.users?.username ?? null,
        avatarUrl: r.users?.avatar_url ?? null,
        guestName: r.guest_name ?? null,
      }));
      // No rows found for a question we supposedly already answered —
      // data inconsistency (e.g. the answer was deleted server-side).
      // Fall through to the normal style-phase flow rather than stranding
      // the player on an empty voting screen they can't get out of.
      if (mapped.length === 0) return false;

      setAnswers(mapped);
      backendLiveRef.current = true;
      submittedAnswerId.current = mapped.find((a) => a.isOwn)?.id ?? null;
      // Voting only makes sense if there's at least one non-own answer to
      // vote on — otherwise every card is disabled (isOwn) and, unlike a
      // fresh voting phase, there's no timer/skip to move the player out.
      // Land on results instead, which always has a working exit (next
      // daily question, or the end-of-day message).
      const hasVotable = mapped.some((a) => !a.isOwn);
      setPhase(hasVotable ? "voting" : "results");
      return true;
    } catch {
      return false;
    }
  };

  // "👀 See what others answered" — lets anyone, guest or signed-in, view
  // this question's real answers before writing their own, unlike
  // enterQuestion above which only ever loads them for someone who's
  // ALREADY answered. Always lands on "voting" (never "results" — unlike
  // enterQuestion's hasVotable branch, there's no disabled "own" card here
  // to make an empty voting phase pointless; the existing "no other
  // answers yet" empty state covers a zero-answer question fine). Never
  // touches answeredQuestionIds, XP, streak, or answerHistory — those stay
  // gated behind actually submitting (submitAnswer) and, for voting,
  // behind hasAnsweredCurrent (handleVote's guard below).
  const peekAnswers = async (questionId: string) => {
    try {
      const rows = await answersApi.getForQuestion(questionId, undefined, 10);
      if (activeQuestionIdRef.current !== questionId) return;
      const mapped: Answer[] = (rows ?? []).map((r: any) => ({
        id: r.id,
        text: r.text,
        style: (r.style ?? "honest") as Style,
        votes: r.vote_count ?? 0,
        isOwn: r.user_id != null && r.user_id === useAuthStore.getState().user?.id,
        userId: r.user_id ?? null,
        username: r.users?.username ?? null,
        avatarUrl: r.users?.avatar_url ?? null,
        guestName: r.guest_name ?? null,
      }));
      setAnswers(mapped);
      backendLiveRef.current = true;
      stopTimer();
      setPhase("voting");
    } catch {
      // Best-effort — the style picker stays exactly as it was if this fails.
    }
  };

  const timerRef    = useRef<ReturnType<typeof setInterval> | null>(null);
  const progressAnim = useRef(new Animated.Value(1)).current;
  const xpAnim       = useRef(new Animated.Value(0)).current;
  const xpSlide      = useRef(new Animated.Value(30)).current;
  const fadeAnim     = useRef(new Animated.Value(1)).current;
  const urgencyAnim  = useRef(new Animated.Value(0)).current; // red overlay on timer bar

  // ── Urgency animation values ──
  // Native driver (borderWidth itself is not natively animatable, so we
  // fade the opacity of a static-border overlay instead)
  const cardBorderAnim  = useRef(new Animated.Value(0)).current;
  // native driver (transform, opacity)
  const cardScaleAnim   = useRef(new Animated.Value(1)).current;
  const edgeGlowOpacity = useRef(new Animated.Value(0)).current;
  const timerNumScale   = useRef(new Animated.Value(1)).current;
  const charShakeAnim   = useRef(new Animated.Value(0)).current;
  const flashAnim       = useRef(new Animated.Value(0)).current;

  // Loop refs so we can stop them
  const cardBorderLoopRef = useRef<Animated.CompositeAnimation | null>(null);
  const cardScaleLoopRef  = useRef<Animated.CompositeAnimation | null>(null);

  // Stale closure fixes for timer callback
  const inputRef       = useRef("");
  const styleRef       = useRef<Style | null>(null);
  const lastCharLenRef = useRef(0);

  // Per-chip scale refs for style selection pulse (native driver)
  const chipScales = useRef<Record<Style, Animated.Value>>({
    funny:   new Animated.Value(1),
    honest:  new Animated.Value(1),
    brave:   new Animated.Value(1),
    empathy: new Animated.Value(1),
  }).current;
  // Separate from chipScales above — this is press-in/press-out feedback
  // (0.97 while held), composed as a second `scale` transform entry
  // alongside chipScales' select-pulse so the two never fight over the
  // same Animated.Value.
  const chipPressScales = useRef<Record<Style, Animated.Value>>({
    funny:   new Animated.Value(1),
    honest:  new Animated.Value(1),
    brave:   new Animated.Value(1),
    empathy: new Animated.Value(1),
  }).current;
  // Style-picker stagger entrance (opacity + translateY), replayed every
  // time the style phase becomes visible again (mount, next daily
  // question, lang switch) — see the `[phase]` effect below.
  const chipEntranceAnims = useRef<Record<Style, { opacity: Animated.Value; translateY: Animated.Value }>>({
    funny:   { opacity: new Animated.Value(0), translateY: new Animated.Value(14) },
    honest:  { opacity: new Animated.Value(0), translateY: new Animated.Value(14) },
    brave:   { opacity: new Animated.Value(0), translateY: new Animated.Value(14) },
    empathy: { opacity: new Animated.Value(0), translateY: new Animated.Value(14) },
  }).current;

  // ── Hero staging: slogan → divider → question card → world pulse ──
  // All transform/opacity only, native driver — no shadow/border/color
  // animation (see the shadowColor crash comment above). Plays once on
  // mount; the ambient glow and live-dot pulse loops it also starts keep
  // running for the lifetime of the screen.
  const sloganOpacity      = useRef(new Animated.Value(0)).current;
  const sloganTranslateY   = useRef(new Animated.Value(10)).current;
  const dividerScale       = useRef(new Animated.Value(0)).current;
  const cardEntranceOpacity    = useRef(new Animated.Value(0)).current;
  const cardEntranceTranslateY = useRef(new Animated.Value(24)).current;
  const worldPulseOpacity  = useRef(new Animated.Value(0)).current;
  // Ambient "star of the show" glow — always-on gentle breathing, distinct
  // from cardBorderAnim above (that one only pulses when timeLeft≤10).
  const ambientGlowAnim = useRef(new Animated.Value(0.15)).current;
  // Broadcast-style pulsing dot next to the "🌍 HEUTE" badge.
  const liveDotAnim = useRef(new Animated.Value(0.4)).current;
  const ambientGlowLoopRef = useRef<Animated.CompositeAnimation | null>(null);
  const liveDotLoopRef     = useRef<Animated.CompositeAnimation | null>(null);

  // ── Emotional color theming (JS driver) ──
  const { accentColor, tintBgColor, tintOpacity } = useAccentColor(style);
  // Plain (non-Animated) equivalent of accentColor's current target, for the
  // shadow-carrying wrapper Views below. Two reasons a shadow* prop can never
  // bind to accentColor directly: (1) accentColor is a shared AnimatedNode —
  // cardBorderAnim's opacity animation elsewhere uses useNativeDriver:true,
  // which force-nativizes that *shared* node, and shadow properties aren't
  // on the native driver's whitelist, so ANY shadowColor: accentColor
  // binding anywhere crashes, not just the one next to cardBorderAnim
  // (RN's "Style property 'shadowColor' is not supported by native
  // animated module"); (2) plain Views can't hold an AnimatedNode as a
  // style value at all. STYLE_META's colors are the exact same hex values
  // as useAccentColor's COLOR_RANGE, so this matches accentColor's settled
  // value — it just snaps instead of smoothly interpolating.
  const accentColorHex = STYLE_META.find((s) => s.key === style)?.color ?? Colors.accent;

  // ── Share as image: viral loop — "📤 Teilen" button in results phase ──
  const [shareBusy, setShareBusy] = useState(false);
  const shareCardRef = useRef<ViewShot>(null);

  // ── Share all 3: end-of-day "📤 Alle teilen" combined summary card ──
  const [shareAllBusy, setShareAllBusy] = useState(false);
  const shareAllCardRef = useRef<ViewShot>(null);

  // ── Skip: "Überspringen ⏭️" during style/answering, max 1/day (tracked
  // in useProgressStore, not here — see canSkipToday/recordSkip). Skipping
  // the LAST daily question lands on dailySkippedDone instead of routing
  // through the normal next-question/results flow (see the render branch
  // above and handleSkipQuestion below).
  const [skipToastVisible, setSkipToastVisible] = useState(false);
  const skipToastAnim = useRef(new Animated.Value(0)).current;
  const [dailySkippedDone, setDailySkippedDone] = useState(false);

  // ── Report (🚩): voting-phase and results answer cards ──────────
  const [reportingId, setReportingId] = useState<string | null>(null);
  const [hiddenAnswerIds, setHiddenAnswerIds] = useState<Set<string>>(new Set());
  // Blocking a commenter (CommentSection's onBlocked) drops every answer
  // by that user from this screen immediately, not just their comments —
  // answers.getForQuestion/getRecent already exclude them on the NEXT
  // fetch (lib/supabase.ts), this is only for what's already rendered.
  const [blockedUserIds, setBlockedUserIds] = useState<Set<string>>(new Set());

  // ── Notification pre-prompt: shown once, right after the player's
  // first-ever answer (see maybeShowNotificationPrompt below).
  const [showNotificationPrompt, setShowNotificationPrompt] = useState(false);
  const [notifBusy, setNotifBusy] = useState(false);

  const isRtl    = lang === "AR";
  const winner   = [...answers].sort((a, b) => b.votes - a.votes)[0];
  const isUrgent = timeLeft <= 10 && timeLeft > 0;
  // Near-miss: how many votes the player's own (non-winning) answer fell
  // short by — null when there's no own answer yet, or it won outright.
  const ownAnswer = answers.find((a) => a.isOwn);
  const nearMissMargin = ownAnswer && winner && winner.id !== ownAnswer.id
    ? winner.votes - ownAnswer.votes
    : null;

  // True once THIS exact question has a real submitted answer by the
  // current user (device-local, mirrors the server truth enforced by
  // daily_answers_require_account.sql / vote_requires_answer.sql). The
  // ONLY thing that gates voting — reading, reacting, and commenting on
  // the voting/results phases stay open regardless of this. See
  // peekAnswers (lets anyone reach voting/results without answering) and
  // handleVote's guard below.
  const hasAnsweredCurrent = answeredQuestionIds.includes(effectiveQuestionId);

  // Records this question's own answer into dailyAnswers the moment it's
  // available — see the dailyAnswers declaration above for why.
  useEffect(() => {
    if (!ownAnswer || !effectiveQuestionId) return;
    setDailyAnswers((prev) => {
      const existing = prev[effectiveQuestionId];
      if (existing && existing.answerText === ownAnswer.text && existing.style === ownAnswer.style) return prev;
      return { ...prev, [effectiveQuestionId]: { answerText: ownAnswer.text, style: ownAnswer.style } };
    });
  }, [ownAnswer, effectiveQuestionId]);

  // All of today's daily questions the player has actually reached
  // results on, in order, paired with their own answer — undefined
  // entries (not yet answered) are dropped, so this only reaches full
  // length once every daily question has been answered.
  const dailySummaryItems: DailyQA[] = dailyQuestions
    .map((q): DailyQA | null => {
      const rec = dailyAnswers[q.id];
      if (!rec) return null;
      return { questionText: pickQuestionText(q, lang) ?? "", answerText: rec.answerText, style: rec.style };
    })
    .filter((item): item is DailyQA => item !== null);

  // ── Sync refs to avoid stale closures in timer callback ───────
  useEffect(() => { inputRef.current = input; }, [input]);
  useEffect(() => { styleRef.current = style; }, [style]);

  // ── Streak check: once per app open, not per lang switch ──────
  useEffect(() => {
    if (checkStreakOnOpen().broken) setStreakBrokenVisible(true);
  }, []);

  // ── Hero staging sequence: slogan → divider → question card → world
  // pulse — independent, overlapping tracks (each its own delay) rather
  // than one long Animated.sequence, so the card lands at the spec'd
  // ~400ms instead of only starting after the slogan+divider fully finish
  // (which would push it past ~950ms — dead air before "the star" appears
  // is exactly wrong for a staged game-event reveal). Plays once, on mount.
  useEffect(() => {
    Animated.parallel([
      // Slogan: immediate.
      Animated.parallel([
        Animated.timing(sloganOpacity, { toValue: 1, duration: 350, useNativeDriver: true }),
        Animated.spring(sloganTranslateY, { toValue: 0, useNativeDriver: true, bounciness: 6, speed: 12 }),
      ]),
      // Divider: draws in slightly after the slogan starts, not after it finishes.
      Animated.sequence([
        Animated.delay(150),
        Animated.timing(dividerScale, { toValue: 1, duration: 300, useNativeDriver: true }),
      ]),
      // Question card: the star — lands at ~400ms as specced.
      Animated.sequence([
        Animated.delay(400),
        Animated.parallel([
          Animated.timing(cardEntranceOpacity, { toValue: 1, duration: 400, useNativeDriver: true }),
          Animated.spring(cardEntranceTranslateY, { toValue: 0, useNativeDriver: true, bounciness: 8, speed: 10 }),
        ]),
      ]),
      // World pulse: right after the card settles.
      Animated.sequence([
        Animated.delay(700),
        Animated.timing(worldPulseOpacity, { toValue: 1, duration: 350, useNativeDriver: true }),
      ]),
    ]).start();

    // Safety net — the whole sequence above lands by ~1050ms (700ms delay +
    // 350ms duration on the last leg) in the normal case. If the native
    // animation driver never fires for any reason (e.g. unavailable on a
    // given device/build), every one of these values would otherwise stay
    // stuck at its hidden initial state (opacity/scale 0) forever — the
    // slogan, question card, and world-pulse teaser just never appear, with
    // no visible error. Content must never be permanently invisible because
    // an animation didn't run, so force-snap everything to its resting
    // value well after the sequence should have finished. A no-op when the
    // animation already got there on its own.
    const failSafe = setTimeout(() => {
      sloganOpacity.setValue(1);
      sloganTranslateY.setValue(0);
      dividerScale.setValue(1);
      cardEntranceOpacity.setValue(1);
      cardEntranceTranslateY.setValue(0);
      worldPulseOpacity.setValue(1);
    }, 1200);

    // Ambient card glow — gentle breathing loop, independent of urgency.
    ambientGlowLoopRef.current = Animated.loop(
      Animated.sequence([
        Animated.timing(ambientGlowAnim, { toValue: 0.5, duration: 1600, useNativeDriver: true }),
        Animated.timing(ambientGlowAnim, { toValue: 0.15, duration: 1600, useNativeDriver: true }),
      ])
    );
    ambientGlowLoopRef.current.start();

    // Broadcast-badge dot — quicker pulse, like a recording indicator.
    liveDotLoopRef.current = Animated.loop(
      Animated.sequence([
        Animated.timing(liveDotAnim, { toValue: 1, duration: 700, useNativeDriver: true }),
        Animated.timing(liveDotAnim, { toValue: 0.4, duration: 700, useNativeDriver: true }),
      ])
    );
    liveDotLoopRef.current.start();

    return () => {
      clearTimeout(failSafe);
      ambientGlowLoopRef.current?.stop();
      liveDotLoopRef.current?.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── World Pulse Teaser count — today's total_answers, best-effort ──
  const fetchTodayAnswerCount = async (isCancelled: () => boolean = () => false) => {
    try {
      const row = await statsApi.getToday();
      if (!isCancelled()) setTodayAnswerCount(row?.total_answers ?? null);
    } catch {
      if (!isCancelled()) setTodayAnswerCount(null);
    }
  };

  useEffect(() => {
    let cancelled = false;
    fetchTodayAnswerCount(() => cancelled);
    return () => { cancelled = true; };
  }, []);

  // ── Style-picker stagger entrance — replays every time the style phase
  // becomes visible again (mount, next daily question, lang switch reset).
  // useLayoutEffect, not useEffect: on re-entry the chips are still at
  // their previous entrance's rest values (opacity 1, translateY 0) until
  // this resets them — a plain useEffect runs after paint, so that reset
  // would flash a frame of fully-visible chips before snapping back to
  // hidden and animating in again.
  useLayoutEffect(() => {
    if (phase !== "style") return;
    STYLE_META.forEach(({ key }) => {
      chipEntranceAnims[key].opacity.setValue(0);
      chipEntranceAnims[key].translateY.setValue(14);
    });
    Animated.stagger(
      80,
      STYLE_META.map(({ key }) =>
        Animated.parallel([
          Animated.timing(chipEntranceAnims[key].opacity, { toValue: 1, duration: 250, useNativeDriver: true }),
          Animated.spring(chipEntranceAnims[key].translateY, { toValue: 0, useNativeDriver: true, bounciness: 8, speed: 14 }),
        ])
      )
    ).start();

    // Safety net — same reasoning as the hero staging sequence's fail-safe
    // above: these chips are how the player actually answers, so if the
    // native driver never fires and leaves them stuck at opacity 0, the
    // style picker becomes silently unusable, not just visually broken.
    // Last chip's stagger slot lands by ~(3*80)+250=490ms plus spring
    // settle in the normal case; 900ms leaves headroom without stepping on
    // a legitimately still-running animation.
    const failSafe = setTimeout(() => {
      STYLE_META.forEach(({ key }) => {
        chipEntranceAnims[key].opacity.setValue(1);
        chipEntranceAnims[key].translateY.setValue(0);
      });
    }, 900);
    return () => clearTimeout(failSafe);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  const handleChipPressIn = (key: Style) => {
    Animated.timing(chipPressScales[key], { toValue: 0.97, duration: 90, useNativeDriver: true }).start();
  };
  const handleChipPressOut = (key: Style) => {
    Animated.timing(chipPressScales[key], { toValue: 1, duration: 150, useNativeDriver: true }).start();
  };

  // ── Load today's 3 admin-confirmed daily questions on mount ──────
  // questions.getDaily() (lib/supabase.ts) returns either exactly 3 rows
  // (is_daily=true AND daily_date=today AND daily_slot set — admin-
  // confirmed via the admin panel's "Tagesfragen" card, see supabase/sql/
  // daily_confirm.sql) or none. No random/bonus fallback anymore — an
  // empty result means the admin hasn't confirmed today's questions yet,
  // which the render below turns into the "coming soon" state (see
  // dailyNotConfigured) instead of ever substituting a random question.
  // Fetches once per mount (not per lang switch — pickQuestionText
  // re-derives the display text from the same row instead of re-fetching).
  const fetchDailyQuestions = async (isCancelled: () => boolean = () => false) => {
      try {
        const dailyRows = await questionsApi.getDaily();
        if (isCancelled()) return;
        if (dailyRows.length === 3) {
          // Resume at the first not-yet-answered slot (e.g. the player
          // answered question 1 earlier today, closed the app, and is
          // back) instead of always restarting at slot 1 — falls back to
          // the last slot if all 3 are already answered, same as the old
          // single-question system landing on that question's results.
          const answeredIds = useAuthStore.getState().answeredQuestionIds;
          const firstUnanswered = dailyRows.findIndex((r) => !answeredIds.includes(r.id));
          const startIndex = firstUnanswered === -1 ? dailyRows.length - 1 : firstUnanswered;
          setDailyQuestions(dailyRows);
          setDailyIndex(startIndex);
          setSupaQuestion(dailyRows[startIndex]);
          const entered = await enterQuestion(dailyRows[startIndex].id);
          // Bug fix (2026-07-24): when resuming with all 3 already
          // answered, enterQuestion still picks "voting" vs "results" via
          // hasVotable (whether the last question has any other player's
          // answer to vote on) — so resuming after other players had
          // answered question 3 landed back on a voting screen instead of
          // the end-of-day results, silently hiding the !hasMoreDaily
          // CliffhangerCard behind an extra "skip voting" tap the player
          // had no reason to expect. Resuming with nothing left to answer
          // means the intent is the end-of-day state, full stop — force
          // it regardless of hasVotable. (Guarded on `entered`: if
          // enterQuestion returned false — e.g. the answer row was deleted
          // server-side — it already fell through to the normal
          // style-phase flow and phase must stay whatever that set.)
          if (firstUnanswered === -1 && entered) setPhase("results");
          // "On app open" reminder resync — not awaited (and given its own
          // catch, isolated from the surrounding try/catch) so a
          // notification-scheduling hiccup can never look like the daily
          // question itself failed to load.
          syncDailyReminder(lang, firstUnanswered === -1).catch(() => {});
          // Same "isolated, not awaited" treatment as syncDailyReminder
          // above — a failed ground-truth check must never affect the
          // daily question load it's piggybacking on.
          maybeShowReEnablePrompt().catch(() => {});
          // Silent counterpart to the modal above: covers accounts that
          // already granted OS permission but still have no push_tokens
          // row (a transient getExpoPushTokenAsync/DB-write failure at
          // opt-in time, previously permanent since nothing ever retried
          // it) — no modal needed since permission's already granted, so
          // this just quietly re-attempts registration on app open.
          maybeRetryPushTokenRegistration().catch(() => {});
          // Backfill dailyAnswers for any OTHER daily question already
          // answered in an earlier session (everything before startIndex,
          // or every slot but the last when all 3 are already done) — the
          // dailyAnswers-population effect only ever records the question
          // that's actually loaded into `answers` (via enterQuestion above
          // or a fresh submit), so questions the player skipped straight
          // past on resume would otherwise never make it into the
          // end-of-day "Alle teilen" card, and dailySummaryItems would
          // never reach dailyQuestions.length — permanently hiding the
          // share-all button. Registered users only: guest answers have no
          // user_id to filter by (see getOwnForQuestion).
          const userId = useAuthStore.getState().user?.id;
          if (userId) {
            dailyRows.forEach((r, i) => {
              if (i === startIndex || !answeredIds.includes(r.id)) return;
              answersApi.getOwnForQuestion(r.id, userId)
                .then((row) => {
                  if (isCancelled() || !row) return;
                  setDailyAnswers((prev) => (
                    prev[r.id] ? prev : { ...prev, [r.id]: { answerText: row.text, style: (row.style ?? "honest") as Style } }
                  ));
                })
                .catch(() => {
                  // Best-effort — that Q&A pair just won't be in the card.
                });
            });
          }
        } else {
          // Not (yet) confirmed for today — dailyNotConfigured below
          // shows the "coming soon" state; nothing to answer, so no
          // reminder to sync either.
          setDailyQuestions([]);
          setSupaQuestion(null);
        }
      } catch (err) {
        console.error("[Home] daily questions fetch failed:", err);
        if (!isCancelled()) { setDailyQuestions([]); setSupaQuestion(null); }
      }
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setQuestionLoading(true);
      await fetchDailyQuestions(() => cancelled);
      if (!cancelled) setQuestionLoading(false);
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Load daily_stats for the world-mood bar, mock fallback ────
  useEffect(() => {
    if (phase !== "results") return;
    let cancelled = false;
    (async () => {
      let derived: Record<Style, number> | null = null;
      try {
        const row = supaQuestion ? await statsApi.getToday() : null;
        if (row && row.total_answers > 0) {
          const total = row.total_answers;
          derived = {
            funny:   Math.round((row.funny_count   / total) * 100),
            honest:  Math.round((row.honest_count  / total) * 100),
            brave:   Math.round((row.brave_count   / total) * 100),
            empathy: Math.round((row.empathy_count / total) * 100),
          };
        }
      } catch {
        derived = null;
      }
      if (cancelled) return;
      setWorldStats(derived ?? deriveStatsFromAnswers(answers));
    })();
    return () => { cancelled = true; };
  }, [phase]);

  // ── Refresh real answers/votes on entering results ────────────
  // The right-after-submit fetch in syncAnswerToBackend only sees the
  // answers/votes that existed at that instant — other real players may
  // have answered or voted since. Re-fetch the top 10 by vote_count once
  // voting is done so results reflect everyone, not a stale snapshot.
  // Guarded to backendLiveRef so this never touches the local mock/seed
  // flow, and only replaces state on a non-empty result.
  //
  // Bug fix (2026-07-21): this used to depend on [phase] alone. Advancing
  // from one already-answered daily question straight to another (both
  // landing directly on "results" via enterQuestion, e.g. because
  // answeredQuestionIds already contained both from a past session) never
  // changes `phase`'s VALUE ("results" -> "results"), so React never
  // re-ran or tore down this effect for the new question — a slow fetch
  // for the OLD question could then resolve after the switch and overwrite
  // the new question's correct answers with the old one's. Depending on
  // effectiveQuestionId too forces a fresh (and properly cancelled)
  // instance per question regardless of whether `phase` itself changed;
  // the activeQuestionIdRef check below is the second, belt-and-suspenders
  // guard for the same race.
  useEffect(() => {
    if (phase !== "results" || !backendLiveRef.current) return;
    const questionId = effectiveQuestionId;
    let cancelled = false;
    (async () => {
      try {
        const rows = await answersApi.getForQuestion(questionId, undefined, 10);
        console.log(`[Home] results refetch: question_id=${questionId} -> ${rows?.length ?? 0} answers`);
        if (cancelled || activeQuestionIdRef.current !== questionId || !rows || rows.length === 0) return;
        const mapped: Answer[] = rows.map((r: any) => ({
          id: r.id,
          text: r.text,
          style: (r.style ?? "honest") as Style,
          votes: r.vote_count ?? 0,
          isOwn: r.id === submittedAnswerId.current,
          userId: r.user_id ?? null,
          username: r.users?.username ?? null,
          avatarUrl: r.users?.avatar_url ?? null,
          guestName: r.guest_name ?? null,
        }));
        // Own answer may have fallen outside the top 10 by votes — keep it
        // visible rather than letting the player lose sight of their own
        // submission, same merge shape as syncAnswerToBackend.
        if (mapped.some((a) => a.isOwn)) {
          setAnswers(mapped);
        } else {
          setAnswers((prev) => {
            const own = prev.find((a) => a.isOwn);
            return own ? [own, ...mapped] : mapped;
          });
        }
      } catch {
        // Best-effort; the snapshot from right after submit stays on screen.
      }
    })();
    return () => { cancelled = true; };
  }, [phase, effectiveQuestionId]);

  // ── Follow buttons: batch-check once per results view ──────────
  // One query for every other user on screen (social.getFollowingAmong)
  // instead of one social.isFollowing() round trip per answer card.
  useEffect(() => {
    if (phase !== "results" || !currentUser) { setFollowingIds(new Set()); return; }
    const otherIds = Array.from(new Set(
      answers.filter((a) => !a.isOwn && a.userId).map((a) => a.userId as string)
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
  }, [phase, answers, currentUser?.id]);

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

  // ── Pull-to-refresh: re-fetches "Antwort des Tages", the world-pulse
  // teaser count, and this screen's companion — always safe regardless of
  // phase. The daily-questions resume flow (fetchDailyQuestions) is only
  // re-run outside style/answering: re-deriving it mid-answer could yank
  // the question out from under a typed-but-unsubmitted answer and reset
  // the timer. TimeCapsuleCard/JourneyCard self-fetch on focus and expose
  // no refetch of their own, so refreshKey force-remounts them instead.
  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      const tasks: Promise<unknown>[] = [fetchAnswerOfTheDay(), fetchTodayAnswerCount()];
      // Today's 3 daily questions are fixed once the admin confirms them —
      // the only thing a refresh can legitimately change is "not confirmed
      // yet." Re-running fetchDailyQuestions once dailyQuestions is already
      // populated would re-run its resume-index logic (setDailyIndex/
      // setSupaQuestion/enterQuestion) and could teleport the player to a
      // different daily question out from under whatever phase they're in.
      if (dailyQuestions.length === 0) {
        tasks.push(fetchDailyQuestions());
      }
      await Promise.all(tasks);
      refetchCompanion();
      setRefreshKey((k) => k + 1);
    } finally {
      setRefreshing(false);
    }
  };

  // ── Best-effort sync to Supabase — local UI never waits on these ──
  // After the RPC commits, re-fetch the user's row and reconcile
  // useProgressStore with it — the RPC's own award_xp_event (see
  // supabase/sql/award_xp_event_consolidated.sql) is the actual source of
  // truth for the amount awarded, and can round/cap differently than the
  // local addXP(10/25/100) optimistic update, so this is what keeps the
  // device store from drifting out of sync with users.xp/level/streak_days.
  // answerId: required for eventType "vote" (the RPC verifies a matching
  // votes row exists before awarding) — see handleVote's call site, which
  // awaits the vote insert before this, not in parallel with it.
  const syncXPToBackend = async (eventType: "answer" | "vote" | "win", answerId?: string) => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      await auth.awardXP(eventType, answerId);
      const fresh = await auth.getUser();
      if (fresh) {
        useProgressStore.getState().setFromDB(
          fresh.xp,
          fresh.level,
          fresh.streak_days,
          fresh.total_answers,
          fresh.streak_last ?? null,
          fresh.win_streak ?? undefined
        );
      }
    } catch {
      // Local useProgressStore already reflects the XP; server sync is best-effort.
    }
  };

  // Called once per submitted answer, independent of whether this round
  // is backed by a real `answers` row (see syncAnswerToBackend) — total_answers
  // and streak should reflect all play, not just rounds tied to a live daily question.
  const syncStatsToBackend = async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (user) await auth.recordAnswerStats();
    } catch {
      // Local useProgressStore streak already reflects this; server sync is best-effort.
    }
  };

  // Called whenever this round resolves as a loss for the local player —
  // there's no "loss" XP event to piggyback the reset on (award_xp_event
  // only fires for answer/vote/win), so this is a dedicated RPC. Guests
  // (no session) never had a server-side streak to reset; local
  // recordRoundResult(false) already handles their combo badge.
  const syncStreakResetToBackend = async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (user) await auth.resetWinStreak();
    } catch {
      // Local useProgressStore.winStreak already reflects the reset; server sync is best-effort.
    }
  };

  // Submits the just-created local answer to the real `answers` table —
  // always, regardless of whether the on-screen question is today's real
  // daily question or a hardcoded/local one (see effectiveQuestionId above)
  // — so real users' answers always land in Supabase and show up in
  // results/feed. On success, swaps in the 5 most recent real answers for
  // this question excluding this one. Any failure at any step leaves the
  // local mock answers/flow completely untouched.
  const submittedAnswerId = useRef<string | null>(null);
  const syncAnswerToBackend = async (localAnswer: Answer) => {
    const questionId = effectiveQuestionId;
    try {
      const real = await answersApi.submit({
        question_id: questionId,
        text: localAnswer.text,
        // Saved as null going forward — companions are now driven by
        // received reactions (get_style_counts), not self-picked style.
        // localAnswer.style still drives the on-screen picker/badge; only
        // what's persisted on the answers row changes. Side effect:
        // on_answer_inserted now fires with new.style = null, so
        // daily_stats keeps incrementing total_answers but stops growing
        // its four per-style buckets — WorldEmotionBar (Phase 2) will
        // show an increasingly stale breakdown until it's repointed at
        // reactions. statsApi.recordStyle below is unaffected: it only
        // ever runs in the catch fallback, when this insert fails.
        style: null,
        language: lang.toLowerCase() as Enums<"language_code">,
      });
      submittedAnswerId.current = real.id;
      backendLiveRef.current = true;
      // This whole function is fire-and-forget from submitAnswer/handleTimeUp
      // (not awaited by the phase-transition code), so by the time either
      // network round-trip below resolves, a fast player may have already
      // voted, reached results, and advanced to the NEXT daily question —
      // never let that stale data land on top of the new question's answers.
      if (activeQuestionIdRef.current !== questionId) return;
      setAnswers((prev) => prev.map((a) => (a.id === localAnswer.id ? { ...a, id: real.id } : a)));

      const recent = await answersApi.getRecent(questionId, real.id, 5);
      console.log(`[Home] syncAnswerToBackend: question_id=${questionId} -> ${recent?.length ?? 0} recent answers`);
      if (activeQuestionIdRef.current !== questionId) return;
      const others: Answer[] = (recent ?? []).map((r: any) => ({
        id: r.id,
        text: r.text,
        style: (r.style ?? "honest") as Style,
        votes: r.vote_count ?? 0,
        isOwn: false,
        userId: r.user_id ?? null,
        username: r.users?.username ?? null,
        avatarUrl: r.users?.avatar_url ?? null,
        guestName: r.guest_name ?? null,
      }));
      // Only swap in the real list once there's at least one other real
      // answer to vote on — being first to answer a freshly-published
      // daily question otherwise leaves just the disabled "own" card on
      // screen, with the voting-phase empty state covering that case (see
      // the phase === "voting" render). The results-phase refetch still
      // picks up real data afterward regardless.
      if (others.length > 0) {
        setAnswers((prev) => {
          const own = prev.find((a) => a.id === real.id);
          return own ? [own, ...others] : others;
        });
      }
    } catch {
      backendLiveRef.current = false;
      // The answers-table insert above didn't happen, so the
      // on_answer_inserted trigger never fired for this round — fall back
      // to the direct RPC so it still lands in daily_stats (see
      // supabase/sql/daily_stats_fix.sql). Never call both for the same
      // answer, or it double-counts.
      try {
        await statsApi.recordStyle(localAnswer.style);
      } catch {
        // Best-effort — local progress already reflects this answer.
      }
    }
  };

  const syncVoteToBackend = async (answerId: string) => {
    if (!backendLiveRef.current) return;
    try {
      await answersApi.vote(answerId);
    } catch {
      // Local vote count already applied optimistically; nothing to roll back.
    }
  };

  // ── Level-up: full-screen gold flash + "Level X!" ─────────────
  const triggerLevelUp = (newLevel: number) => {
    safeNotification(Haptics.NotificationFeedbackType.Success);
    playSound("levelup");
    setTimeout(() => safeImpact(Haptics.ImpactFeedbackStyle.Heavy), 100);
    setLevelUpValue(newLevel);
    goldFlashAnim.setValue(0);
    goldTextOpacity.setValue(0);
    goldTextScale.setValue(0.6);
    Animated.sequence([
      Animated.timing(goldFlashAnim, { toValue: 0.85, duration: 150, useNativeDriver: true }),
      Animated.timing(goldFlashAnim, { toValue: 0,    duration: 700, useNativeDriver: true }),
    ]).start();
    Animated.sequence([
      Animated.parallel([
        Animated.timing(goldTextOpacity, { toValue: 1, duration: 250, useNativeDriver: true }),
        Animated.spring(goldTextScale,   { toValue: 1, useNativeDriver: true, bounciness: 12, speed: 10 }),
      ]),
      Animated.delay(900),
      Animated.timing(goldTextOpacity, { toValue: 0, duration: 300, useNativeDriver: true }),
    ]).start(() => setLevelUpValue(null));
  };

  // ── Chip pulse: instant scale-up then spring back ──
  const pulseChip = (key: Style) => {
    chipScales[key].setValue(1.08);
    Animated.spring(chipScales[key], {
      toValue: 1,
      useNativeDriver: true,
      bounciness: 10,
      speed: 14,
    }).start();
  };

  // ── Timer urgency bar overlay ──────────────────────────────────
  useEffect(() => {
    Animated.timing(urgencyAnim, {
      toValue: isUrgent ? 1 : 0,
      duration: 400,
      useNativeDriver: true,
    }).start();
  }, [isUrgent]);

  // ── PULSE: card border + scale loop when urgent ────────────────
  useEffect(() => {
    if (isUrgent) {
      cardBorderLoopRef.current = Animated.loop(Animated.sequence([
        Animated.timing(cardBorderAnim, { toValue: 1, duration: 300, useNativeDriver: true }),
        Animated.timing(cardBorderAnim, { toValue: 0, duration: 300, useNativeDriver: true }),
      ]));
      cardBorderLoopRef.current.start();
      cardScaleLoopRef.current = Animated.loop(Animated.sequence([
        Animated.timing(cardScaleAnim, { toValue: 1.015, duration: 300, useNativeDriver: true }),
        Animated.timing(cardScaleAnim, { toValue: 1.0,   duration: 300, useNativeDriver: true }),
      ]));
      cardScaleLoopRef.current.start();
    } else {
      cardBorderLoopRef.current?.stop();
      cardScaleLoopRef.current?.stop();
      cardBorderLoopRef.current = null;
      cardScaleLoopRef.current = null;
      cardBorderAnim.setValue(0);
      cardScaleAnim.setValue(1);
    }
  }, [isUrgent]);

  // ── EDGE GLOW: intensity based on timeLeft ────────────────────
  useEffect(() => {
    const target = timeLeft <= 5 && timeLeft > 0 ? 0.7
                 : timeLeft <= 10 && timeLeft > 0 ? 0.4
                 : 0;
    Animated.timing(edgeGlowOpacity, { toValue: target, duration: 400, useNativeDriver: true }).start();
  }, [timeLeft]);

  // ── HEARTBEAT: timer number pulse per second when urgent ───────
  useEffect(() => {
    if (!isUrgent) return;
    timerNumScale.setValue(1.2);
    Animated.spring(timerNumScale, {
      toValue: 1,
      useNativeDriver: true,
      bounciness: 4,
      speed: 24,
    }).start();
  }, [timeLeft]);

  // ── CHAR COUNTER: color change + shake at limit ────────────────
  useEffect(() => {
    if (input.length === 80 && lastCharLenRef.current < 80) {
      charShakeAnim.setValue(0);
      Animated.sequence([
        Animated.timing(charShakeAnim, { toValue: 3,  duration: 50, useNativeDriver: true }),
        Animated.timing(charShakeAnim, { toValue: -3, duration: 50, useNativeDriver: true }),
        Animated.timing(charShakeAnim, { toValue: 3,  duration: 50, useNativeDriver: true }),
        Animated.timing(charShakeAnim, { toValue: -3, duration: 50, useNativeDriver: true }),
        Animated.timing(charShakeAnim, { toValue: 3,  duration: 50, useNativeDriver: true }),
        Animated.timing(charShakeAnim, { toValue: -3, duration: 50, useNativeDriver: true }),
        Animated.timing(charShakeAnim, { toValue: 0,  duration: 50, useNativeDriver: true }),
      ]).start();
    }
    lastCharLenRef.current = input.length;
  }, [input]);

  const charCountColor =
    input.length >= 75 ? Colors.red :
    input.length >= 60 ? Colors.amber :
    Colors.muted;

  // ── Stop loops + fade edge glow ───────────────────────────────
  const stopLoops = () => {
    cardBorderLoopRef.current?.stop();
    cardScaleLoopRef.current?.stop();
    cardBorderLoopRef.current = null;
    cardScaleLoopRef.current = null;
    cardBorderAnim.setValue(0);
    cardScaleAnim.setValue(1);
  };

  // ── Timer ─────────────────────────────────────────────────────
  const startTimer = () => {
    setTimeLeft(ANSWER_TIME);
    progressAnim.setValue(1);
    urgencyAnim.setValue(0);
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
    stopLoops();
    Animated.timing(edgeGlowOpacity, { toValue: 0, duration: 300, useNativeDriver: true }).start();
  };

  // ── TIME UP: flash then transition ────────────────────────────
  const handleTimeUp = () => {
    stopLoops();
    progressAnim.stopAnimation();
    Animated.timing(edgeGlowOpacity, { toValue: 0, duration: 300, useNativeDriver: true }).start();
    Animated.sequence([
      Animated.timing(flashAnim, { toValue: 0.15, duration: 200, useNativeDriver: true }),
      Animated.timing(flashAnim, { toValue: 0,    duration: 200, useNativeDriver: true }),
    ]).start(() => {
      const currentInput = inputRef.current;
      const currentStyle = styleRef.current;
      if (currentInput.trim()) {
        const wasFirstEverAnswer = useAuthStore.getState().answerHistory.length === 0;
        const finalStyle = currentStyle ?? "honest";
        const newAnswer: Answer = {
          id: `local-${Date.now()}`,
          text: currentInput.trim(),
          style: finalStyle,
          votes: 0,
          isOwn: true,
        };
        setAnswers((prev) => [newAnswer, ...prev]);
        setInput("");
        const xpResult = addXP(10);
        recordAnswerSubmitted();
        addAnswerToHistory({
          question: questionText,
          answer: newAnswer.text,
          style: newAnswer.style,
          xp: 10,
          date: new Date().toISOString(),
          won: false,
        });
        addAnsweredQuestionId(effectiveQuestionId);
        if (xpResult.leveledUp) triggerLevelUp(xpResult.newLevel);
        syncXPToBackend("answer");
        syncStatsToBackend();
        syncAnswerToBackend(newAnswer);
        triggerAnswerReaction();
        maybeShowNotificationPrompt(wasFirstEverAnswer);
      }
      setPhase("voting");
    });
  };

  useEffect(() => () => stopTimer(), []);

  // ── Reset when global lang changes ────────────────────────────
  useEffect(() => {
    stopTimer();
    setPhase("style");
    setStyle(null);
    setInput("");
    setTimeLeft(ANSWER_TIME);
    setVoted(null);
    setXpShown(false);
    setXpGained(0);
    setAnswers([]);
    backendLiveRef.current = false;
    submittedAnswerId.current = null;
    setWorldStats(null);
    setFollowingIds(new Set());
    progressAnim.setValue(1);
    xpAnim.setValue(0);
    xpSlide.setValue(30);
    urgencyAnim.setValue(0);
    edgeGlowOpacity.setValue(0);
    timerNumScale.setValue(1);
    charShakeAnim.setValue(0);
    flashAnim.setValue(0);
    lastCharLenRef.current = 0;
    setReactionVisible(false);
    reactionOpacity.setValue(0);
    // The default reset above always lands on "style" — override back to
    // "voting" with real answers if this question was already answered
    // (otherwise a lang toggle would let the same question be answered
    // again, undoing the whole point of answeredQuestionIds). Same rule as
    // the mount effect's 2026-07-24 fix: if this is the LAST daily
    // question and there's nothing left to answer, land on "results" full
    // stop, regardless of hasVotable — otherwise a lang switch on the
    // end-of-day screen could re-enter "voting" and take the "Alle teilen"
    // button (only rendered in the results branch) with it.
    const wasEndOfDay = !hasMoreDaily;
    enterQuestion(effectiveQuestionId).then((entered) => {
      if (entered && wasEndOfDay) setPhase("results");
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang]);

  // ── Lang switch ───────────────────────────────────────────────
  const switchLang = (l: Lang) => {
    if (l === lang) return;
    stopTimer();
    Animated.sequence([
      Animated.timing(fadeAnim, { toValue: 0, duration: 100, useNativeDriver: true }),
      Animated.timing(fadeAnim, { toValue: 1, duration: 200, useNativeDriver: true }),
    ]).start();
    setLang(l);
  };

  // ── Style select → pulse → start timer ───────────────────────
  const handleStyleSelect = (s: Style) => {
    safeImpact(Haptics.ImpactFeedbackStyle.Light);
    pulseChip(s);
    setStyle(s);
    setPhase("answering");
    startTimer();
    maybeShowSignupNudge(t, "answer", () => router.push("/(tabs)/profile"));
  };

  // Shows the "🌍 Willst du erinnert werden..." pre-prompt exactly once
  // per account/device, right after the player's first-ever answer (not
  // first-of-the-day) — "they've experienced the value" before being
  // asked. Marks hasPromptedNotifications the instant it's shown, not on
  // whichever button they eventually tap, so it can never show twice.
  const maybeShowNotificationPrompt = (wasFirstEverAnswer: boolean) => {
    if (!wasFirstEverAnswer) return;
    if (useNotificationStore.getState().hasPromptedNotifications) return;
    useNotificationStore.getState().setHasPromptedNotifications(true);
    setShowNotificationPrompt(true);
  };

  // Re-enable nudge for RETURNING players — see shouldShowReEnablePrompt's
  // own comment (lib/notifications.ts) for why the trigger above alone
  // misses them: it keys on local AsyncStorage answer history, which never
  // resets on an app update, only on logout. Runs on every "on app open"
  // daily-questions load (same call site as syncDailyReminder just above
  // it) rather than waiting on another answer, since a returning player
  // may already be fully caught up on today's questions and never trigger
  // a fresh submitAnswer. Reuses the exact same modal/handlers as the
  // first-time prompt — same message, same "Ja"/"Später" buttons — so
  // there's nothing new to translate.
  const maybeShowReEnablePrompt = async () => {
    const totalAnswers = useAuthStore.getState().user?.total_answers ?? 0;
    if (await shouldShowReEnablePrompt(totalAnswers)) setShowNotificationPrompt(true);
  };

  // ── Submit ────────────────────────────────────────────────────
  // Requires an account for daily/solo answers (room_id IS NULL — see
  // daily_answers_require_account.sql; party-room answers still allow
  // guests, untouched). The question and styles stay visible to anyone —
  // this is only enforced at the moment of tapping send, not a wall in
  // front of the screen. Typed text/style survive the trip to sign-up via
  // useAuthStore.pendingAnswerDraft, restored by the effect below once
  // currentUser is set and matches this same question. Normally a guest
  // already saw maybeShowSignupNudge's earlier, friendlier prompt at
  // style-pick/focus time (handleStyleSelect above); this is the
  // unauthenticated safety net for the rare case they reach send without
  // ever triggering it.
  const submitAnswer = () => {
    if (!input.trim() && !style) return;
    if (!currentUser) {
      useAuthStore.getState().setPendingAnswerDraft({
        questionId: effectiveQuestionId,
        text: input,
        style: style ?? "honest",
      });
      confirmAlert({
        title: t.home.answerRequiresAccountTitle,
        message: t.home.answerRequiresAccountMsg,
        confirmLabel: t.home.createAccountCta,
        cancelLabel: t.notifications.prePromptLater,
        onConfirm: () => router.push("/(tabs)/profile"),
      });
      return;
    }
    safeImpact(Haptics.ImpactFeedbackStyle.Medium);
    playSound("submit");
    stopTimer();
    const wasFirstEverAnswer = useAuthStore.getState().answerHistory.length === 0;
    const newAnswer: Answer = {
      id: `local-${Date.now()}`,
      text: input.trim() || t.common.noAnswer,
      style: style ?? "honest",
      votes: 0,
      isOwn: true,
    };
    setAnswers((prev) => [newAnswer, ...prev]);
    setInput("");
    setPhase("voting");
    const xpResult = addXP(10);
    recordAnswerSubmitted();
    addAnswerToHistory({
      question: questionText,
      answer: newAnswer.text,
      style: newAnswer.style,
      xp: 10,
      date: new Date().toISOString(),
      won: false,
    });
    addAnsweredQuestionId(effectiveQuestionId);
    if (xpResult.leveledUp) triggerLevelUp(xpResult.newLevel);
    syncXPToBackend("answer");
    syncStatsToBackend();
    syncAnswerToBackend(newAnswer);
    triggerAnswerReaction();
    maybeShowNotificationPrompt(wasFirstEverAnswer);
  };

  // Restores a held daily-answer draft once the player has an account —
  // straight from signup, or from logging into an existing one. Matches
  // on questionId: a draft held for a different day's question (they
  // closed the app, came back tomorrow, never finished signing up) is
  // silently dropped rather than misapplied into whatever's on screen
  // now. Does not auto-submit — restores into the input so they can
  // review before tapping send again themselves.
  useEffect(() => {
    if (!currentUser) return;
    const draft = useAuthStore.getState().pendingAnswerDraft;
    if (!draft) return;
    if (draft.questionId === effectiveQuestionId) {
      setInput(draft.text);
      setStyle(draft.style as Style);
    }
    useAuthStore.getState().setPendingAnswerDraft(null);
  }, [currentUser, effectiveQuestionId]);

  // ── Vote ──────────────────────────────────────────────────────
  // Defense in depth: the card's onPress (voting-phase render below)
  // already routes an unanswered tap to the sign-up nudge or a short
  // explanation instead of ever calling this — this guard just makes it
  // impossible for this function's XP/streak/history side effects to run
  // for someone who hasn't answered THIS question, regardless of how it
  // gets called. See hasAnsweredCurrent's comment for why that matters:
  // iWon below would always be false for such a caller (none of the
  // answers are theirs), silently zeroing their win streak, and
  // updateLatestAnswer patches answerHistory[0] unconditionally — for a
  // question they never answered, that's someone else's (an older) entry.
  const handleVote = (id: string) => {
    if (voted !== null || !hasAnsweredCurrent) return;
    safeImpact(Haptics.ImpactFeedbackStyle.Medium);
    playSound("vote");
    setVoted(id);

    const updated = [...answers]
      .map((a) => (a.id === id ? { ...a, votes: a.votes + 1 } : a))
      .sort((a, b) => b.votes - a.votes);
    setAnswers(updated);

    // +25 XP for voting, +100 more (combo-multiplied) if the player's own
    // answer wins the round. recordRoundResult must run before the win-XP
    // award so the multiplier reflects the streak *including* this round.
    const winnerNow = updated[0];
    const iWon = !!winnerNow?.isOwn;
    const { streak } = recordRoundResult(iWon);
    const comboMult = comboMultiplierForStreak(streak);

    const voteXp = addXP(25);
    const winXp = iWon ? addXP(Math.round(100 * comboMult)) : null;
    const totalXp = voteXp.xpGained + (winXp?.xpGained ?? 0);
    const leveledUp = voteXp.leveledUp || winXp?.leveledUp || false;
    const finalLevel = winXp?.leveledUp ? winXp.newLevel : voteXp.newLevel;

    updateLatestAnswer({ xpDelta: totalXp, won: iWon });
    // award_xp_event('vote', id) now requires a matching votes row to
    // already exist server-side (award_xp_event_consolidated.sql) — this
    // has to wait for the insert below to actually land, not fire in
    // parallel with it, or the XP check would race ahead of the vote it's
    // checking for and reject a perfectly real vote.
    syncVoteToBackend(id).then(() => syncXPToBackend("vote", id));
    if (iWon) syncXPToBackend("win");
    else syncStreakResetToBackend();

    setTimeout(() => {
      if (winnerNow?.isOwn) {
        safeNotification(Haptics.NotificationFeedbackType.Success);
        playSound("win");
        // Profile (where the companion lives) may not be mounted right now
        // — this durable flag is what lets the 'win' reaction still fire
        // next time the player opens it, instead of being missed.
        setPendingWin(true);
      }
      setPhase("results");
      animateXP(totalXp);
      if (leveledUp) triggerLevelUp(finalLevel);
    }, 800);
  };

  // Voting is optional — a player who already submitted their own answer
  // can skip straight to results without picking a favorite. No vote XP
  // is awarded since no vote happened; the ReactionBar/vote cards stay
  // available in the voting phase for anyone who wants to engage with them.
  const handleSkipVoting = () => {
    safeImpact(Haptics.ImpactFeedbackStyle.Light);
    setPhase("results");
  };

  const animateXP = (amount: number) => {
    setXpGained(amount);
    setXpShown(true);
    Animated.parallel([
      Animated.timing(xpAnim,  { toValue: 1, duration: 500, useNativeDriver: true }),
      Animated.timing(xpSlide, { toValue: 0, duration: 400, useNativeDriver: true }),
    ]).start();
  };

  // Captures the off-screen ShareCard (rendered below, mounted whenever
  // phase === "results" so it's already had time to paint before this can
  // even be tapped) and opens the native share sheet.
  const handleShare = async () => {
    setShareBusy(true);
    try {
      await captureAndShare(shareCardRef, t.share.dialogTitle);
    } catch (err) {
      console.error("[Home] share failed:", err);
      showAlert("", t.share.shareFailed);
    } finally {
      setShareBusy(false);
    }
  };

  // Same flow as handleShare, but for the end-of-day combined summary
  // card (see the DailySummaryShareCard mount further below, gated on
  // dailySummaryItems being complete).
  const handleShareAll = async () => {
    setShareAllBusy(true);
    try {
      await captureAndShare(shareAllCardRef, t.share.shareAllDialogTitle);
    } catch (err) {
      console.error("[Home] share-all failed:", err);
      showAlert("", t.share.shareFailed);
    } finally {
      setShareAllBusy(false);
    }
  };

  // "Ja, erinnere mich" — only past this tap does the real OS permission
  // dialog ever appear (requestPermissionAndEnable), never on cold start.
  const handleNotificationPromptYes = async () => {
    setNotifBusy(true);
    try {
      const granted = await requestPermissionAndEnable(lang);
      if (!granted) showAlert("", t.notifications.permissionDeniedMsg);
    } catch (err) {
      console.error("[Home] notification permission request failed:", err);
    } finally {
      setNotifBusy(false);
      setShowNotificationPrompt(false);
    }
  };

  const handleNotificationPromptLater = () => {
    setShowNotificationPrompt(false);
  };

  // ── Enter a fresh round for a given question ──────────────────
  // Shared by the mount fetch and handleNextDaily below: lands on the
  // freshly loaded question's voting/results phase if it's already been
  // answered, otherwise resets every per-round animation/input value back
  // to a fresh "style" phase.
  const enterFreshRound = async (questionId: string) => {
    setFollowingIds(new Set());
    const alreadyAnswered = await enterQuestion(questionId);
    if (!alreadyAnswered) {
      setPhase("style");
      setStyle(null);
      setInput("");
      setVoted(null);
      setXpShown(false);
      setXpGained(0);
      setAnswers([]);
      backendLiveRef.current = false;
      submittedAnswerId.current = null;
    }
    setTimeLeft(ANSWER_TIME);
    progressAnim.setValue(1);
    xpAnim.setValue(0);
    xpSlide.setValue(30);
    urgencyAnim.setValue(0);
    edgeGlowOpacity.setValue(0);
    timerNumScale.setValue(1);
    charShakeAnim.setValue(0);
    flashAnim.setValue(0);
    lastCharLenRef.current = 0;
  };

  // "✍️ Antworten" — the way back from peeking (viewing this question's
  // answers via peekAnswers, above, without having submitted one) to
  // actually answering it. Same reset shape as enterFreshRound's
  // fresh-style branch, duplicated rather than shared: enterFreshRound's
  // reset also runs unconditionally for the already-answered path, which
  // this must never touch — this only ever fires for THIS still-unanswered
  // question, never as part of loading a different one.
  const handleAnswerNow = () => {
    stopTimer();
    setPhase("style");
    setStyle(null);
    setInput("");
    setVoted(null);
    setXpShown(false);
    setXpGained(0);
    setAnswers([]);
    backendLiveRef.current = false;
    submittedAnswerId.current = null;
    setTimeLeft(ANSWER_TIME);
    progressAnim.setValue(1);
    xpAnim.setValue(0);
    xpSlide.setValue(30);
    urgencyAnim.setValue(0);
    edgeGlowOpacity.setValue(0);
    timerNumScale.setValue(1);
    charShakeAnim.setValue(0);
    flashAnim.setValue(0);
    lastCharLenRef.current = 0;
  };

  // Advances to the next of today's 3 admin-confirmed daily questions
  // (dailyIndex+1) — used by the results-phase button while hasMoreDaily
  // is true; once the 3rd question's results are in, that button becomes
  // the end-of-day message instead (see the playAgainWrap render below).
  const handleNextDaily = async () => {
    const nextIndex = dailyIndex + 1;
    const nextQ = dailyQuestions[nextIndex];
    if (!nextQ) return;

    // Peeking (peekAnswers above) opened a second way to reach this button
    // without answering — Skip voting -> results -> Nächste Frage — on top
    // of the existing explicit "Überspringen" (handleSkipQuestion below),
    // which is capped at 1/day via canSkipToday/recordSkip. Route both
    // through the same cap: advancing while the CURRENT question is still
    // unanswered now consumes a skip, exactly as if "Überspringen" had
    // been tapped, and is refused once today's is already used.
    //
    // Reads live state (getState()/activeQuestionIdRef), not the
    // render-time hasAnsweredCurrent/effectiveQuestionId closures — this
    // is also called from handleSkipQuestion's own ~900ms-delayed toast
    // callback, whose closure predates that skip's own
    // addAnsweredQuestionId call. Using getState() (the store's real
    // current value, not a stale render's snapshot of it) is what stops
    // that already-recorded skip from being treated as a second, uncapped
    // one here.
    const currentQid = activeQuestionIdRef.current;
    const alreadyAnswered = useAuthStore.getState().answeredQuestionIds.includes(currentQid);
    if (!alreadyAnswered) {
      if (!canSkipToday()) {
        showAlert("", t.home.skipLimitReachedMsg);
        return;
      }
      recordSkip();
      if (currentQid) addAnsweredQuestionId(currentQid);
    }

    stopTimer();
    setDailyIndex(nextIndex);
    setSupaQuestion(nextQ);
    await enterFreshRound(nextQ.id);
  };

  // "Überspringen" — style/answering phase only, max 1/day (canSkipToday/
  // recordSkip, useProgressStore). Writes nothing to `answers`: no submit,
  // no syncAnswerToBackend, no XP, no streak — this question just gets
  // marked answered (skipped) locally so it never comes back this session,
  // then the flow moves straight to the next daily question, or the
  // end-of-day screen if this was the last one.
  //
  // Cross-session note: a skip is recorded in answeredQuestionIds but has
  // no corresponding `answers` row. If the app is killed and reopened
  // before the player finishes today's other questions, the mount
  // effect's enterQuestion() will find zero real answers for this
  // question id, fall through to its existing "data inconsistency, let
  // them answer it after all" path, and the skipped question can be
  // answered for real on that next session. Accepted tradeoff: the 1/day
  // cap (device-local, persisted) is what actually prevents abuse, not
  // this in-session id bookkeeping — nothing worse than "the skip didn't
  // survive a restart" comes from it.
  const handleSkipQuestion = () => {
    if (!canSkipToday() || !effectiveQuestionId) return;
    safeImpact(Haptics.ImpactFeedbackStyle.Light);
    stopTimer();
    recordSkip();
    addAnsweredQuestionId(effectiveQuestionId);
    const stillHasMore = hasMoreDaily; // capture now — dailyIndex hasn't advanced yet
    setSkipToastVisible(true);
    skipToastAnim.setValue(0);
    Animated.sequence([
      Animated.timing(skipToastAnim, { toValue: 1, duration: 200, useNativeDriver: true }),
      Animated.delay(700),
      Animated.timing(skipToastAnim, { toValue: 0, duration: 200, useNativeDriver: true }),
    ]).start(() => {
      setSkipToastVisible(false);
      if (stillHasMore) {
        handleNextDaily();
      } else {
        setDailySkippedDone(true);
      }
    });
  };

  // ── Admin test-reset: "Meine Antworten löschen" in the admin panel
  // clears answeredQuestionIds and flips pendingAnswersReset — this
  // screen usually stays mounted across tab switches (Expo Router keeps
  // tab screens alive), so without this effect it would keep showing its
  // stale "already answered" phase/dailyIndex for today's questions even
  // though the underlying answers were just deleted server-side. Resets
  // back to daily_slot 1; a no-op if today's questions aren't confirmed
  // (dailyQuestions empty — nothing to reset into).
  useEffect(() => {
    if (!pendingAnswersReset) return;
    setPendingAnswersReset(false);
    if (dailyQuestions.length === 0) return;
    stopTimer();
    setDailyIndex(0);
    setDailySkippedDone(false);
    setSupaQuestion(dailyQuestions[0]);
    enterFreshRound(dailyQuestions[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingAnswersReset]);

  // Author label shown on every answer (voting + results phase alike) —
  // never an avatar, just text (avatars stay profile-only). Own answer ->
  // "Du", tappable to your own profile only if you're actually signed in
  // (a guest playing has no profile to link to); a registered author's
  // answer -> "@username", tappable to their public profile; a guest's
  // answer -> their guest_name (or the generic fallback), never tappable.
  // Returns null only if neither isOwn nor userId identify an author —
  // in practice this never fires, since every row in `answers` is either
  // the player's own (isOwn true) or a real DB row (userId string or
  // null for a guest).
  const renderAuthorLabel = (a: Answer) => {
    const hasAuthorInfo = a.isOwn || a.userId !== undefined;
    if (!hasAuthorInfo) return null;

    let label: string;
    let onPress: (() => void) | undefined;
    if (a.isOwn) {
      label = t.common.ownTag;
      if (currentUser && a.userId === currentUser.id) {
        onPress = () => router.push(`/player/${currentUser.id}`);
      }
    } else if (a.userId && a.username) {
      label = `@${a.username}`;
      onPress = () => router.push(`/player/${a.userId}`);
    } else {
      label = a.guestName?.trim() || t.party.guestLabel;
    }

    return (
      <Text
        style={[styles.authorName, onPress && styles.authorNameLink, isRtl && styles.rtl]}
        onPress={onPress}
        numberOfLines={1}
      >
        {label}
      </Text>
    );
  };

  return (
    <View style={styles.root}>
      {/* ── Full-screen atmosphere tint (behind everything) ── */}
      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFillObject, { backgroundColor: tintBgColor, opacity: tintOpacity }]}
      />

      <ComboBadge streak={winStreak} label={t.common.comboBadge(winStreak)} top={insets.top + 8} isRtl={isRtl} />

      {/* ── Main content ─────────────────────────────────── */}
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <ScrollView
          contentContainerStyle={[styles.content, { paddingTop: insets.top + 12 }]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
              tintColor={Colors.accent}
              colors={[Colors.accent]}
              progressBackgroundColor={Colors.surface}
            />
          }
        >
          {/* ── Top bar ─────────────────────────────────────── */}
          <View style={[styles.topBar, flexRow(isRtl)]}>
            <View style={[styles.topBarLeft, flexRow(isRtl)]}>
              <Text style={styles.wordmark}>efred</Text>
              {streakDays > 0 && <StreakFlame days={streakDays} />}
            </View>
            <View style={styles.langPill}>
              {LANGS.map((l) => (
                <TouchableOpacity key={l} onPress={() => switchLang(l)} activeOpacity={0.7}>
                  <Animated.View style={[
                    styles.langBtn,
                    lang === l ? { backgroundColor: accentColor } : null,
                  ]}>
                    <Text style={[styles.langTxt, lang === l && styles.langTxtOn]}>{l}</Text>
                  </Animated.View>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          <Animated.View style={{ opacity: fadeAnim }}>

            {/* ── Daily progress: segmented bars, one per daily question —
                replaces the old "Frage 1 von 3" text pill (2026-08 "bring
                color back" pass). Static row, no Animated.Value at all. */}
            {dailyQuestions.length > 0 && (
              <View style={[styles.dailyProgressWrap, flexRow(isRtl)]}>
                {dailyQuestions.map((_, i) => (
                  <View
                    key={i}
                    style={[
                      styles.dailyProgressBar,
                      { backgroundColor: i === dailyIndex ? Colors.accent : Colors.border },
                    ]}
                  />
                ))}
              </View>
            )}

            {/* ── LIVE banner slot ──────────────────────────── */}
            {isLiveEventActive && (
              <LiveBanner lang={lang} onPress={() => router.push("/(tabs)/play/starduell")} />
            )}

            {/* ── Slogan — the stage curtain: dramatic opener, glow + entrance ── */}
            <Animated.Text
              style={[
                styles.slogan,
                isRtl && styles.centerRtl,
                {
                  textShadowColor: accentColorHex,
                  opacity: sloganOpacity,
                  transform: [{ translateY: sloganTranslateY }],
                },
              ]}
            >
              {t.home.slogan}
            </Animated.Text>
            <Animated.View style={[styles.sloganDivider, { backgroundColor: accentColorHex, transform: [{ scaleX: dividerScale }] }]} />

            {dailyNotConfigured ? (
              <View style={styles.comingSoonCard}>
                <Text style={styles.comingSoonEmoji}>🌍</Text>
                <Text style={[styles.comingSoonTxt, isRtl && styles.centerRtl]}>
                  {t.home.dailyNotConfiguredMsg}
                </Text>
              </View>
            ) : dailySkippedDone ? (
              // Skipped the LAST daily question — land directly on the
              // end-of-day message rather than routing through
              // phase==="results" (that branch renders a winner card /
              // answer list / world-mood bar for `answers`, which for a
              // skipped question is stale leftover state from a previous
              // question — genuinely misleading content for a question
              // the player never actually saw voting/results for). No
              // share-all button
              // here either: dailySummaryItems can never be complete on a
              // day with a skip (see handleSkipQuestion below), so that
              // gate already excludes it naturally.
              <>
                <ImageBackground
                  source={require("../../assets/companions/efred_universe.png")}
                  style={styles.dailyDoneCard}
                  imageStyle={styles.dailyDoneImage}
                  resizeMode="cover"
                >
                  <View style={styles.dailyDoneOverlay} />
                  <Text style={[styles.dailyDoneTxt, isRtl && styles.centerRtl]}>{t.home.dailyDoneMsg}</Text>
                </ImageBackground>
                <CliffhangerCard lang={lang} />
              </>
            ) : (
              <>
              {/* ── Question card — the star of the show ────────── */}
              {/* Outermost: mount entrance (opacity + translateY spring, native) */}
            <Animated.View style={{ opacity: cardEntranceOpacity, transform: [{ translateY: cardEntranceTranslateY }], marginBottom: Spacing.lg }}>
              {/* Middle: native scale (urgency pulse loop, unrelated to entrance) */}
              <Animated.View style={{ transform: [{ scale: cardScaleAnim }] }}>
                {/* Shadow lives on a plain View, never on an Animated.View —
                    see the accentColorHex comment above for why. Must NOT have
                    overflow:hidden (that clips the shadow) and needs a matching
                    backgroundColor + borderRadius so iOS still casts a proper
                    rounded shadow instead of a hard-edged square. */}
                <View style={[styles.questionCardShadow, { backgroundColor: Colors.surface, shadowColor: accentColorHex }]}>
                  {/* Soul companion "presenting" the question — peeks above the
                      card's top corner (questionCardShadow has no overflow:hidden,
                      unlike questionCard below it, so this isn't clipped). Egg
                      state until a dominant style exists. */}
                  <View pointerEvents="none" style={[styles.cardCompanionWrap, { [isRtl ? "left" : "right"]: 14 } as any]}>
                    {companion ? (
                      <Companion type={companion.id} stage={companionStage} size={70} />
                    ) : (
                      <CompanionEgg size={70} />
                    )}
                  </View>
                  {/* Inner: animated borderColor (color IS natively animatable; borderWidth is not) */}
                  <Animated.View style={[
                    styles.questionCard,
                    { marginBottom: 0, borderColor: accentColor },
                  ]}>
                    {/* Card background: fixed diagonal violet -> dark gradient,
                        deliberately NOT accentColor-driven (that stays reserved
                        for the border/glow/bar's style-reactive feedback below) —
                        a plain, non-Animated LinearGradient, so it carries no
                        native/JS-driver risk. Painted first so every sibling
                        below (bar, glow, badge, text) layers on top of it. */}
                    <LinearGradient
                      colors={QUESTION_CARD_GRADIENT}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 1 }}
                      style={StyleSheet.absoluteFillObject}
                    />
                    {/* Background flourish: this question's type, huge and
                        faint, in the corner reading direction naturally ends
                        toward (top-right LTR, top-left RTL) — purely
                        decorative, sits behind the type badge/question text
                        painted after it. No pointerEvents prop needed: a
                        bare Text with no onPress never enters the touch
                        responder chain, so it can't intercept anything
                        underneath regardless. */}
                    <Text
                      style={[styles.cardTypeFlourish, { [isRtl ? "left" : "right"]: -8 } as any]}
                    >
                      {QUESTION_TYPE_EMOJI[supaQuestion?.question_type ?? "hypothetical"] ?? "💭"}
                    </Text>
                    {/* Animated accent bar */}
                    <Animated.View style={[styles.accentBar, { backgroundColor: accentColor }]} />
                    {/* Ambient glow: always-on gentle breathing, opacity-only overlay
                        (fixed border, never animate shadow/borderColor/borderWidth).
                        borderColor uses accentColorHex, NOT accentColor: this view's
                        opacity is native-driven (ambientGlowAnim), and any JS-driven
                        Animated.Value (accentColor, via colorIndex) sharing a style
                        object with a native-driven one gets silently force-nativized
                        the moment the native side starts — the next JS-driven
                        Animated.timing on that shared node then crashes with
                        "Attempting to run JS driven animation on animated node that
                        has been moved to native earlier". See the accentColorHex
                        comment above for the same rule applied to shadowColor. */}
                    <Animated.View pointerEvents="none" style={[
                      styles.cardAmbientGlow,
                      { borderColor: accentColorHex, opacity: ambientGlowAnim },
                    ]} />
                    {/* Urgency pulse: fixed-width border overlay, opacity-animated —
                        accentColorHex, not accentColor, same native/JS conflict as above */}
                    <Animated.View pointerEvents="none" style={[
                      styles.cardBorderPulse,
                      { borderColor: accentColorHex, opacity: cardBorderAnim },
                    ]} />
                    <View style={[styles.qLabelRow, flexRow(isRtl)]}>
                      <View style={[styles.liveBadge, flexRow(isRtl)]}>
                        <Animated.View style={[styles.liveDot, { backgroundColor: accentColorHex, opacity: liveDotAnim }]} />
                        <Text style={styles.liveBadgeTxt}>{t.home.liveBadge}</Text>
                      </View>
                    </View>
                    {questionLoading ? (
                      <View style={styles.qLoadingWrap}>
                        {companion ? (
                          <Companion type={companion.id} stage={companionStage} size={56} />
                        ) : (
                          <CompanionEgg size={56} />
                        )}
                        <WaitingDots />
                      </View>
                    ) : (
                      <>
                        {!!supaQuestion?.question_type && (
                          <View style={[styles.typeBadge, { alignSelf: isRtl ? "flex-end" : "flex-start" }]}>
                            <Text style={styles.typeBadgeTxt}>
                              {QUESTION_TYPE_EMOJI[supaQuestion.question_type] ?? "💭"} {questionTypeLabel(supaQuestion.question_type)}
                            </Text>
                          </View>
                        )}
                        <Text style={[styles.qText, isRtl && styles.rtl]}>{questionText}</Text>
                        <QuestionAttribution
                          lang={lang}
                          submittedByUserId={supaQuestion?.submitted_by_user_id}
                          showAuthor={supaQuestion?.show_author}
                          submitterUsername={supaQuestion?.submitter?.username}
                        />
                      </>
                    )}
                  </Animated.View>
                </View>
              </Animated.View>
            </Animated.View>

            {/* ── World Pulse Teaser — FOMO strip, real count only ── */}
            {phase === "style" && !!todayAnswerCount && (
              <Animated.View style={[styles.worldPulse, flexRow(isRtl), { opacity: worldPulseOpacity }]}>
                <View style={[styles.worldPulseDots, flexRow(isRtl)]}>
                  {/* Overlap direction must follow reading direction, not a
                      fixed marginLeft — row-reverse (RTL) lays items out
                      the other way, so the "pull toward the previous dot"
                      margin has to flip to marginRight there too. */}
                  {[0, 1, 2, 3, 4].map((i) => (
                    <View
                      key={i}
                      style={[
                        styles.worldPulseDot,
                        {
                          backgroundColor: accentColorHex,
                          opacity: 1 - i * 0.15,
                          [isRtl ? "marginRight" : "marginLeft"]: i === 0 ? 0 : -8,
                        },
                      ]}
                    />
                  ))}
                </View>
                <Text style={[styles.worldPulseTxt, isRtl && styles.rtl]}>
                  {t.home.worldPulseTeaser(formatCount(todayAnswerCount))}
                </Text>
              </Animated.View>
            )}

            {/* ── Timer bar (answering phase) ───────────────── */}
            {phase === "answering" && (
              <View style={[styles.timerRow, flexRow(isRtl)]}>
                <View style={[styles.timerTrack, isRtl && { transform: [{ scaleX: -1 }] }]}>
                  {/* Base: accent-colored fill */}
                  <Animated.View style={[styles.timerFill, {
                    width: progressAnim.interpolate({ inputRange: [0, 1], outputRange: ["0%", "100%"] }),
                    backgroundColor: accentColor,
                  }]} />
                  {/* Urgency: red overlay fades in when time ≤ 10s. Width
                      (progressAnim, JS-driven — width isn't natively
                      animatable) and opacity (urgencyAnim, native-driven)
                      must never share one style object — same rule as the
                      accentColorHex/cardAmbientGlow comments above: any
                      native-driven sibling in a style object force-nativizes
                      the whole object, including progressAnim (shared with
                      the accent-colored fill above), which then crashes on
                      progressAnim's next JS-driven .start() — the very next
                      style chip tap, since useAccentColor's colorIndex gets
                      collaterally poisoned through that shared style node
                      too. Split into an outer JS-width wrapper (no other
                      animated prop) and an inner native-opacity fill. */}
                  <Animated.View style={[
                    styles.timerFill,
                    { width: progressAnim.interpolate({ inputRange: [0, 1], outputRange: ["0%", "100%"] }) },
                  ]}>
                    <Animated.View
                      pointerEvents="none"
                      style={[StyleSheet.absoluteFillObject, { backgroundColor: Colors.red, opacity: urgencyAnim }]}
                    />
                  </Animated.View>
                </View>
                {/* HEARTBEAT: timer number scales per second when urgent */}
                <Animated.Text style={[
                  styles.timerNum,
                  {
                    color: isUrgent ? Colors.red : Colors.text,
                    transform: [{ scale: timerNumScale }],
                  },
                ]}>
                  {timeLeft}s
                </Animated.Text>
              </View>
            )}

            {/* ═══════════════════════════════════════════════
                PHASE: STYLE PICKER (mandatory before answering)
            ═══════════════════════════════════════════════ */}
            {phase === "style" && (
              <View>
                <Text style={[styles.sectionLabel, isRtl && styles.rtl]}>
                  {t.common.chooseStyle}
                </Text>
                <View style={styles.styleGrid}>
                  {STYLE_META.map(({ key, emoji, color }) => (
                    <Animated.View
                      key={key}
                      style={[
                        styles.styleCardWrap,
                        {
                          opacity: chipEntranceAnims[key].opacity,
                          transform: [
                            { translateY: chipEntranceAnims[key].translateY },
                            { scale: chipScales[key] },
                            { scale: chipPressScales[key] },
                          ],
                        },
                      ]}
                    >
                      <TouchableOpacity
                        style={[styles.styleCard, { backgroundColor: color + "14", borderColor: color + "55" }]}
                        onPress={() => handleStyleSelect(key)}
                        onPressIn={() => handleChipPressIn(key)}
                        onPressOut={() => handleChipPressOut(key)}
                        activeOpacity={1}
                      >
                        <View style={[styles.styleIconWrap, { backgroundColor: color + "22" }]}>
                          <Text style={styles.styleIcon}>{emoji}</Text>
                        </View>
                        <Text style={[styles.styleCardLabel, { color }]}>{t.common.styles[key]}</Text>
                        <Text style={[styles.styleCardSub, { color: Colors.muted }]}>{t.home.timer55}</Text>
                      </TouchableOpacity>
                    </Animated.View>
                  ))}
                </View>

                {/* Viewing is open to anyone, before they've written a word
                    — only offered here (style phase, pre-timer), not once
                    answering has actually started. */}
                {!!supaQuestion && (
                  <TouchableOpacity
                    style={styles.peekAnswersBtn}
                    onPress={() => peekAnswers(effectiveQuestionId)}
                    activeOpacity={0.7}
                  >
                    <Text style={styles.peekAnswersTxt}>👀 {t.home.peekAnswersBtn}</Text>
                  </TouchableOpacity>
                )}
              </View>
            )}

            {/* ═══════════════════════════════════════════════
                PHASE: ANSWERING
            ═══════════════════════════════════════════════ */}
            {phase === "answering" && (
              <View>
                {style && (() => {
                  const m = STYLE_META.find((s) => s.key === style)!;
                  return (
                    <View style={[styles.activeBadge, { borderColor: m.color, backgroundColor: m.color + "18" }]}>
                      <Text style={styles.activeBadgeEmoji}>{m.emoji}</Text>
                      <Text style={[styles.activeBadgeTxt, { color: m.color }]}>{t.common.styles[style]}</Text>
                      <TouchableOpacity onPress={() => {
                        stopTimer();
                        setPhase("style");
                        setStyle(null);
                        setInput("");
                        progressAnim.setValue(1);
                        urgencyAnim.setValue(0);
                      }}>
                        <Text style={styles.changeTxt}>{t.solo.changeStyle}</Text>
                      </TouchableOpacity>
                    </View>
                  );
                })()}

                <View style={styles.inputWrap}>
                  <TextInput
                    style={[styles.input, isRtl && styles.rtl]}
                    placeholder={t.home.placeholder}
                    placeholderTextColor={Colors.muted}
                    value={input}
                    onChangeText={(text) => setInput(text.slice(0, 80))}
                    onFocus={() => maybeShowSignupNudge(t, "answer", () => router.push("/(tabs)/profile"))}
                    multiline
                    maxLength={80}
                    textAlignVertical="top"
                    autoFocus
                  />
                  {/* CHAR COUNTER: color + shake animation */}
                  <Animated.View style={{ transform: [{ translateX: charShakeAnim }] }}>
                    <Text style={[styles.charCount, { color: charCountColor }]}>
                      {input.length}/80
                    </Text>
                  </Animated.View>
                </View>

                {/* Submit — animated background; shadow on a plain wrapper
                    (see accentColorHex comment above) */}
                <View style={[
                  styles.submitBtnShadow,
                  { backgroundColor: accentColorHex },
                  !input.trim() && styles.submitBtnShadowOff,
                ]}>
                  <AnimatedTouchable
                    style={[
                      styles.submitBtn,
                      { backgroundColor: accentColor },
                      !input.trim() && styles.submitBtnOff,
                    ]}
                    onPress={submitAnswer}
                    activeOpacity={0.85}
                    disabled={!input.trim()}
                  >
                    <Text style={styles.submitTxt}>{t.common.submitAnswer}</Text>
                  </AnimatedTouchable>
                </View>
              </View>
            )}

            {/* ── Skip: style/answering only, subtle secondary style — not
                as prominent as the submit button. Stays visible (disabled,
                grayed) once today's one skip is used instead of
                disappearing — otherwise Q2/Q3 look like skipping was
                never an option at all, when it's really just a 1/day cap
                already spent on an earlier question. !!supaQuestion
                guards against the cold-start window where `phase` is
                already its initial "style" but the daily question hasn't
                resolved yet — without it, a tap there would record a skip
                against effectiveQuestionId === "" and burn the day's only
                skip on nothing. ── */}
            {(phase === "style" || phase === "answering") && !!supaQuestion && (
              <TouchableOpacity
                style={[styles.skipDailyBtn, !canSkipToday() && styles.skipDailyBtnDisabled]}
                onPress={handleSkipQuestion}
                activeOpacity={0.7}
                disabled={!canSkipToday()}
                accessibilityLabel={canSkipToday() ? t.home.skipQuestionBtn : t.home.skipUsedHint}
              >
                <Text style={styles.skipDailyTxt}>
                  {canSkipToday() ? t.home.skipQuestionBtn : t.home.skipUsedHint}
                </Text>
              </TouchableOpacity>
            )}

            {/* ═══════════════════════════════════════════════
                PHASE: VOTING — reachable either after the player has
                submitted their own answer (the normal flow), or via
                peekAnswers above without having answered at all. Viewing
                is open either way; hasAnsweredCurrent is what still gates
                actually casting a vote (see the card onPress below and
                handleVote's own guard).
            ═══════════════════════════════════════════════ */}
            {phase === "voting" && (
              <View>
                {!hasAnsweredCurrent && (
                  <TouchableOpacity style={styles.answerNowBtn} onPress={handleAnswerNow} activeOpacity={0.85}>
                    <Text style={styles.answerNowTxt}>✍️ {t.home.answerNowBtn}</Text>
                  </TouchableOpacity>
                )}
                {currentUser && !hasAnsweredCurrent && dismissedHintFor !== effectiveQuestionId && (
                  <View style={styles.answerFirstHint}>
                    <View style={[styles.answerFirstHintRow, flexRow(isRtl)]}>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.answerFirstHintTitle, isRtl && styles.rtl]}>
                          {t.home.answerFirstHintTitle}
                        </Text>
                        <Text style={[styles.answerFirstHintMsg, isRtl && styles.rtl]}>
                          {t.home.answerFirstHintMsg}
                        </Text>
                      </View>
                      <TouchableOpacity
                        onPress={() => setDismissedHintFor(effectiveQuestionId)}
                        activeOpacity={0.7}
                        style={styles.answerFirstHintClose}
                        accessibilityLabel={t.common.dismiss}
                      >
                        <Text style={styles.answerFirstHintCloseTxt}>✕</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                )}
                <Text style={[styles.sectionLabel, isRtl && styles.rtl]}>
                  {t.common.voteForBest}
                </Text>
                {(() => {
                  const visibleAnswers = answers.filter((a) => !hiddenAnswerIds.has(a.id) && (!a.userId || !blockedUserIds.has(a.userId)));
                  return (
                    <>
                      {visibleAnswers.map((a) => {
                        const m = STYLE_META.find((s) => s.key === a.style)!;
                        const isVoted = voted === a.id;
                        return (
                          <TouchableOpacity
                            key={a.id}
                            style={[
                              styles.answerCard,
                              a.isOwn && styles.answerCardOwn,
                              isVoted && styles.answerCardVoted,
                            ]}
                            onPress={() => {
                              if (a.isOwn) return;
                              if (!hasAnsweredCurrent) {
                                if (!currentUser) maybeShowSignupNudge(t, "vote", () => router.push("/(tabs)/profile"));
                                else showAlert("", t.home.voteRequiresAnswerMsg);
                                return;
                              }
                              handleVote(a.id);
                            }}
                            activeOpacity={a.isOwn || voted !== null ? 1 : 0.75}
                            disabled={!!a.isOwn || voted !== null}
                          >
                            <View style={[styles.answerTop, flexRow(isRtl)]}>
                              <View style={[styles.styleBadge, { backgroundColor: m.color + "22", borderColor: m.color + "55" }]}>
                                <Text style={styles.styleBadgeEmoji}>{m.emoji}</Text>
                                <Text style={[styles.styleBadgeTxt, { color: m.color }]}>{t.common.styles[a.style]}</Text>
                              </View>
                              {!a.isOwn && hasAnsweredCurrent && (
                                <Text style={[styles.voteHint, voted !== null && styles.voteHintHidden]}>
                                  {t.common.voteHint}
                                </Text>
                              )}
                            </View>
                            {renderAuthorLabel(a)}
                            <Text style={[styles.answerTxt, isRtl && styles.rtl]}>{a.text}</Text>
                            {isVoted && <Text style={styles.votedMark}>❤️ {t.common.yourPick}</Text>}
                            <View style={[styles.answerCardFooterRow, flexRow(isRtl)]}>
                              {isRealAnswerId(a.id) && <ReactionBar answerId={a.id} isRtl={isRtl} isOwn={a.isOwn} />}
                              {!a.isOwn && isRealAnswerId(a.id) && (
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
                      {/* No real answers besides the player's own (disabled)
                          card — an honest empty state instead of the old
                          SEED_ANSWERS mock filler that used to backfill this
                          list. */}
                      {!visibleAnswers.some((a) => !a.isOwn) && (
                        <View style={styles.noOtherAnswersCard}>
                          <Text style={[styles.noOtherAnswersTxt, isRtl && styles.rtl]}>
                            {t.common.noOtherAnswersYet}
                          </Text>
                        </View>
                      )}
                    </>
                  );
                })()}

                {/* Voting is optional — always visible/tappable regardless
                    of whether the player has voted, so it can't gate
                    progress the way a required vote used to. */}
                <TouchableOpacity
                  style={styles.skipVotingBtn}
                  onPress={handleSkipVoting}
                  activeOpacity={0.75}
                >
                  <Text style={styles.skipVotingTxt}>{t.common.skipVoting}</Text>
                </TouchableOpacity>
              </View>
            )}

            {/* ═══════════════════════════════════════════════
                PHASE: RESULTS
            ═══════════════════════════════════════════════ */}
            {phase === "results" && (
              <View>
                {/* Reachable while peeking too (voting phase's "Skip
                    voting" doubles as "see results" for a viewer who
                    hasn't answered) — same way back as the voting phase
                    above, so peeking never leaves anyone stranded here. */}
                {!hasAnsweredCurrent && (
                  <TouchableOpacity style={styles.answerNowBtn} onPress={handleAnswerNow} activeOpacity={0.85}>
                    <Text style={styles.answerNowTxt}>✍️ {t.home.answerNowBtn}</Text>
                  </TouchableOpacity>
                )}
                {xpShown && (
                  // Shadow on a plain wrapper; the Animated.View only carries
                  // opacity/transform (see accentColorHex comment above).
                  <Animated.View style={{ opacity: xpAnim, transform: [{ translateY: xpSlide }] }}>
                    <View style={styles.xpBadge}>
                      <Text style={styles.xpText}>{t.progress.xpGained(xpGained)}</Text>
                    </View>
                  </Animated.View>
                )}

                {ownAnswer && (
                  <TouchableOpacity
                    style={styles.shareBtn}
                    onPress={handleShare}
                    disabled={shareBusy}
                    activeOpacity={0.85}
                  >
                    {shareBusy
                      ? <ActivityIndicator size="small" color="#fff" />
                      : <Text style={styles.shareBtnTxt}>📤 {t.share.shareBtn}</Text>}
                  </TouchableOpacity>
                )}

                <Text style={[styles.sectionLabel, isRtl && styles.rtl]}>{t.solo.bestAnswer}</Text>
                {winner && !hiddenAnswerIds.has(winner.id) && (!winner.userId || !blockedUserIds.has(winner.userId)) && (
                  <View style={styles.winnerCard}>
                    <View style={styles.winnerGlow} />
                    {(() => {
                      const m = STYLE_META.find((s) => s.key === winner.style)!;
                      return (
                        <>
                          <View style={[styles.styleBadge, { backgroundColor: m.color + "22", borderColor: m.color + "55", marginBottom: Spacing.sm }]}>
                            <Text style={styles.styleBadgeEmoji}>{m.emoji}</Text>
                            <Text style={[styles.styleBadgeTxt, { color: m.color }]}>{t.common.styles[winner.style]}</Text>
                          </View>
                          {renderAuthorLabel(winner)}
                          <Text style={[styles.winnerTxt, isRtl && styles.rtl]}>{winner.text}</Text>
                          <Text style={styles.winnerVotes}>❤️ {winner.votes} {t.solo.votes}</Text>
                          <View style={[styles.answerCardFooterRow, flexRow(isRtl)]}>
                            {isRealAnswerId(winner.id) && <ReactionBar answerId={winner.id} isRtl={isRtl} isOwn={winner.isOwn} />}
                            {!winner.isOwn && isRealAnswerId(winner.id) && (
                              <TouchableOpacity
                                onPress={() => setReportingId(winner.id)}
                                activeOpacity={0.7}
                                accessibilityLabel={t.report.flagLabel}
                                style={styles.reportBtn}
                              >
                                <Text style={styles.reportBtnTxt}>🚩</Text>
                              </TouchableOpacity>
                            )}
                          </View>
                          {isRealAnswerId(winner.id) && (
                            <CommentSection
                              answerId={winner.id}
                              isRtl={isRtl}
                              onBlocked={(uid) => setBlockedUserIds((prev) => new Set(prev).add(uid))}
                            />
                          )}
                        </>
                      );
                    })()}
                  </View>
                )}

                {nearMissMargin !== null && nearMissMargin >= 1 && nearMissMargin <= 3 && (
                  <View style={styles.nearMissBadge}>
                    <Text style={[styles.nearMissTxt, isRtl && styles.centerRtl]}>{t.common.nearMiss(nearMissMargin)}</Text>
                  </View>
                )}

                <Text style={[styles.sectionLabel, { marginTop: Spacing.lg }, isRtl && styles.rtl]}>
                  {t.solo.allResults}
                </Text>
                {[...answers].sort((a, b) => b.votes - a.votes).filter((a) => !hiddenAnswerIds.has(a.id) && (!a.userId || !blockedUserIds.has(a.userId))).map((a, i) => {
                  const m = STYLE_META.find((s) => s.key === a.style)!;
                  const total = answers.reduce((sum, x) => sum + x.votes, 0);
                  const pct = total > 0 ? Math.round((a.votes / total) * 100) : 0;
                  return (
                    <View key={a.id} style={[styles.resultRow, flexRow(isRtl), a.isOwn && styles.answerCardOwn]}>
                      <Text style={styles.rank}>#{i + 1}</Text>
                      <View style={styles.resultBody}>
                        <View style={[styles.answerTop, flexRow(isRtl), { marginBottom: 4 }]}>
                          <View style={[styles.styleBadge, { backgroundColor: m.color + "22", borderColor: m.color + "55" }]}>
                            <Text style={styles.styleBadgeEmoji}>{m.emoji}</Text>
                            <Text style={[styles.styleBadgeTxt, { color: m.color }]}>{t.common.styles[a.style]}</Text>
                          </View>
                        </View>
                        <View style={[styles.authorRow, flexRow(isRtl)]}>
                          {renderAuthorLabel(a)}
                          {!a.isOwn && a.userId && currentUser && (() => {
                            const uid = a.userId as string;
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
                        <Text style={[styles.answerTxt, isRtl && styles.rtl]}>{a.text}</Text>
                        <View style={[styles.resultBarRow, flexRow(isRtl)]}>
                          <View style={[styles.resultTrack, isRtl && { transform: [{ scaleX: -1 }] }]}>
                            <View style={[styles.resultFill, { width: `${pct}%`, backgroundColor: m.color }]} />
                          </View>
                          <Text style={[styles.resultPct, { color: m.color }]}>{pct}%</Text>
                        </View>
                        <View style={[styles.answerCardFooterRow, flexRow(isRtl)]}>
                          {isRealAnswerId(a.id) && <ReactionBar answerId={a.id} isRtl={isRtl} isOwn={a.isOwn} />}
                          {!a.isOwn && isRealAnswerId(a.id) && (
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
                        {isRealAnswerId(a.id) && (
                          <CommentSection
                            answerId={a.id}
                            isRtl={isRtl}
                            onBlocked={(uid) => setBlockedUserIds((prev) => new Set(prev).add(uid))}
                          />
                        )}
                      </View>
                    </View>
                  );
                })}

                {worldStats && <WorldEmotionBar lang={lang} stats={worldStats} />}

                <View style={styles.playAgainWrap}>
                  {hasMoreDaily ? (
                    // Shadow on a plain wrapper — see accentColorHex comment above
                    <View style={[styles.playAgainBtnShadow, { backgroundColor: accentColorHex }]}>
                      <AnimatedTouchable
                        style={[styles.playAgainBtn, { backgroundColor: accentColor }]}
                        onPress={() => {
                          safeImpact(Haptics.ImpactFeedbackStyle.Light);
                          handleNextDaily();
                        }}
                        activeOpacity={0.85}
                      >
                        <Text style={styles.playAgainTxt}>{t.home.nextQuestionBtn}</Text>
                      </AnimatedTouchable>
                    </View>
                  ) : (
                    <>
                      <ImageBackground
                        source={require("../../assets/companions/efred_universe.png")}
                        style={styles.dailyDoneCard}
                        imageStyle={styles.dailyDoneImage}
                        resizeMode="cover"
                      >
                        <View style={styles.dailyDoneOverlay} />
                        <Text style={[styles.dailyDoneTxt, isRtl && styles.centerRtl]}>{t.home.dailyDoneMsg}</Text>
                      </ImageBackground>

                      {dailySummaryItems.length === dailyQuestions.length && (
                        <TouchableOpacity
                          style={styles.shareAllBtn}
                          onPress={handleShareAll}
                          disabled={shareAllBusy}
                          activeOpacity={0.85}
                        >
                          {shareAllBusy
                            ? <ActivityIndicator size="small" color="#fff" />
                            : <Text style={styles.shareBtnTxt}>📤 {t.share.shareAllBtn}</Text>}
                        </TouchableOpacity>
                      )}
                    </>
                  )}
                </View>

                {!hasMoreDaily && (
                  <>
                    <CliffhangerCard lang={lang} />
                    <SubmitQuestionPrompt lang={lang} key={`sqp-${refreshKey}`} />
                  </>
                )}
              </View>
            )}
              </>
            )}

            {/* ── Mehr entdecken: Zeitkapsel / Reisen / Frage vorschlagen ──
                Two tiles side by side plus a full-width third one below,
                not three across — "Frage vorschlagen" runs meaningfully
                longer than "Zeitkapsel"/"Reisen" (17 chars vs. 10/6), and a
                three-way split of a narrow-phone content width leaves each
                tile only ~100-110px, not enough room for that label plus a
                status line to both stay legible at this type scale. The two
                short-labeled tiles fit that width fine, which is why they
                keep the side-by-side row. */}
            <View style={styles.discoverSection}>
              <SectionHeaderLine emoji="🧭" label={t.home.discoverSectionTitle} color={Colors.accent} isRtl={isRtl} />
              <View style={[styles.discoverTileRow, flexRow(isRtl)]}>
                <TimeCapsuleCard lang={lang} key={`tc-${refreshKey}`} />
                <JourneyCard lang={lang} key={`jc-${refreshKey}`} />
              </View>
              <View style={styles.discoverTileFullRow}>
                <SubmitQuestionTile lang={lang} key={`sqt-${refreshKey}`} />
              </View>
            </View>

            {/* ── Community: yesterday's top-voted answer ──────────── */}
            {answerOfTheDay && (() => {
              const aotdQuestionText = lang === "AR"
                ? answerOfTheDay.question_text_ar
                : lang === "EN"
                ? (answerOfTheDay.question_text_en ?? answerOfTheDay.question_text_de)
                : answerOfTheDay.question_text_de;
              const m = STYLE_META.find((s) => s.key === answerOfTheDay.style);
              return (
                <View style={styles.communitySection}>
                  <SectionHeaderLine emoji="🎙️" label={t.home.communitySectionTitle} color={Colors.amber} isRtl={isRtl} />
                  <LinearGradient
                    colors={AOTD_GRADIENT}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={styles.aotdCard}
                  >
                    <Text style={[styles.aotdTitle, isRtl && styles.centerRtl]}>{t.answerOfTheDay.title}</Text>
                    <Text style={[styles.aotdSubtitle, isRtl && styles.centerRtl]}>{t.answerOfTheDay.subtitle}</Text>
                    <Text style={[styles.aotdQuestion, isRtl && styles.rtl]} numberOfLines={2}>{aotdQuestionText}</Text>
                    <QuestionAttribution
                      lang={lang}
                      submittedByUserId={answerOfTheDay.question_submitted_by_user_id}
                      showAuthor={answerOfTheDay.question_show_author}
                      submitterUsername={answerOfTheDay.question_submitter_username}
                      style={styles.aotdQuestionCredit}
                    />

                    {m && (
                      <View style={[styles.styleBadge, { backgroundColor: m.color + "22", borderColor: m.color + "55", alignSelf: isRtl ? "flex-end" : "flex-start" }]}>
                        <Text style={styles.styleBadgeEmoji}>{m.emoji}</Text>
                        <Text style={[styles.styleBadgeTxt, { color: m.color }]}>{t.common.styles[m.key]}</Text>
                      </View>
                    )}
                    <Text style={[styles.aotdAnswerTxt, isRtl && styles.rtl]}>{answerOfTheDay.answer_text}</Text>

                    <View style={[styles.aotdAuthorRow, flexRow(isRtl)]}>
                      <Avatar uri={answerOfTheDay.avatar_url} label={answerOfTheDay.username ?? t.party.guestLabel} size={22} />
                      <Text style={styles.aotdAuthor} numberOfLines={1}>@{answerOfTheDay.username ?? t.party.guestLabel}</Text>
                      <Text style={styles.aotdVotes}>❤️ {answerOfTheDay.vote_count}</Text>
                    </View>

                    <ReactionBar
                      answerId={answerOfTheDay.answer_id}
                      isRtl={isRtl}
                      isOwn={answerOfTheDay.user_id != null && answerOfTheDay.user_id === currentUser?.id}
                    />
                  </LinearGradient>
                </View>
              );
            })()}

            <WeeklyArchive lang={lang} />

            <ProfileBanner lang={lang} />

            {/* ── Companion progress: compact summary row ───────────── */}
            <TouchableOpacity
              style={[styles.companionRow, flexRow(isRtl)]}
              onPress={() => setShowcaseVisible(true)}
              activeOpacity={0.7}
            >
              <View style={[styles.companionIconWrap, { backgroundColor: (companion ? companion.colors[1] : Colors.muted) + "26" }]}>
                {companion ? (
                  <Companion type={companion.id} stage={companionStage} size={32} />
                ) : (
                  <CompanionEgg size={32} />
                )}
              </View>
              <View style={styles.companionRowBody}>
                <Text style={[styles.companionRowTxt, isRtl && styles.rtl]} numberOfLines={1}>
                  {companion
                    ? (companionNextThreshold != null
                      ? t.companion.progressLabel(companionCount, companionNextThreshold, companionStage + 1)
                      : t.companion.maxStageLabel)
                    : t.companion.eggHint}
                </Text>
                {/* Static width percentage, no Animated.Value — nothing to
                    keep off the native/JS-driver collision path here. */}
                <View style={[styles.companionProgressTrack, isRtl && { transform: [{ scaleX: -1 }] }]}>
                  <LinearGradient
                    colors={[Colors.accent, Colors.pink]}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 0 }}
                    style={[styles.companionProgressFill, { width: `${Math.round(companionProgressFraction * 100)}%` }]}
                  />
                </View>
              </View>
              <Text style={styles.companionRowChevron}>{isRtl ? "‹" : "›"}</Text>
            </TouchableOpacity>

            <CompanionShowcase
              visible={showcaseVisible}
              onClose={() => setShowcaseVisible(false)}
              lang={lang}
            />

          </Animated.View>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* ── EDGE GLOW: 3px screen-edge strips (on top of content) ──
          accentColorHex, not accentColor — opacity here is native-driven
          (edgeGlowOpacity), see the cardAmbientGlow comment above. */}
      <Animated.View pointerEvents="none" style={[styles.edgeTop,    { backgroundColor: accentColorHex, opacity: edgeGlowOpacity }]} />
      <Animated.View pointerEvents="none" style={[styles.edgeBottom, { backgroundColor: accentColorHex, opacity: edgeGlowOpacity }]} />
      <Animated.View pointerEvents="none" style={[styles.edgeLeft,   { backgroundColor: accentColorHex, opacity: edgeGlowOpacity }]} />
      <Animated.View pointerEvents="none" style={[styles.edgeRight,  { backgroundColor: accentColorHex, opacity: edgeGlowOpacity }]} />

      {/* ── TIME UP: white flash (topmost) ─────────────────── */}
      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFillObject, { backgroundColor: "#fff", opacity: flashAnim }]}
      />

      {/* ── LEVEL UP: full-screen gold flash + "Level X!" (topmost) ── */}
      {levelUpValue !== null && (
        <>
          <Animated.View
            pointerEvents="none"
            style={[StyleSheet.absoluteFillObject, { backgroundColor: Colors.amber, opacity: goldFlashAnim }]}
          />
          <Animated.View pointerEvents="none" style={[styles.levelUpWrap, { opacity: goldTextOpacity }]}>
            <Animated.Text style={[styles.levelUpText, { transform: [{ scale: goldTextScale }] }]}>
              {t.progress.levelUp(levelUpValue)}
            </Animated.Text>
          </Animated.View>
        </>
      )}

      {/* ── ANSWER REACTION: brief companion celebration overlay ──────── */}
      {reactionVisible && companion && (
        <Animated.View pointerEvents="none" style={[styles.reactionOverlay, { opacity: reactionOpacity }]}>
          <View style={styles.reactionCard}>
            <Companion ref={reactionCompanionRef} type={companion.id} stage={companionStage} size={120} />
            <Text style={[styles.reactionText, isRtl && styles.centerRtl]}>{t.companion.reactions[companion.id]}</Text>
          </View>
        </Animated.View>
      )}

      {/* ── SKIP: "Übersprungen" confirmation toast — same shape as
          feed.tsx's toast (shadow on a plain child View, never directly on
          the Animated.View — see that file's comment for why). ── */}
      {skipToastVisible && (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.skipToastPosition,
            {
              bottom: insets.bottom + 24,
              opacity: skipToastAnim,
              transform: [{ translateY: skipToastAnim.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }],
            },
          ]}
        >
          <View style={styles.skipToast}>
            <Text style={styles.skipToastTxt}>⏭️ {t.home.skippedToast}</Text>
          </View>
        </Animated.View>
      )}

      {/* ── Share-as-image: ShareCard rendered off-screen (far outside the
          viewport, not opacity:0 — some platforms skip rendering fully
          transparent views) so it's already painted by the time the
          "Teilen" button above can be tapped. Mounted only in the results
          phase, matching when the button itself is visible. ── */}
      {phase === "results" && ownAnswer && (
        <View style={styles.shareCardOffscreen} pointerEvents="none">
          <ViewShot ref={shareCardRef} options={{ format: "png", quality: 1, width: 1080, height: 1920 }}>
            <ShareCard
              variant="answer"
              lang={lang}
              questionText={questionText}
              answerText={ownAnswer.text}
              style={ownAnswer.style}
              username={currentUser?.username ?? t.party.guestLabel}
              level={level}
              companion={companion}
              companionStage={companionStage}
            />
          </ViewShot>
        </View>
      )}

      {/* ── Share-all-3-as-image: DailySummaryShareCard rendered
          off-screen, same rationale as the single ShareCard above.
          Mounted once the player has actually reached results on every
          daily question (dailySummaryItems is only complete then),
          matching when the "Alle teilen" button itself is visible. ── */}
      {!hasMoreDaily && dailySummaryItems.length === dailyQuestions.length && dailyQuestions.length > 0 && (
        <View style={styles.shareCardOffscreen} pointerEvents="none">
          <ViewShot
            ref={shareAllCardRef}
            options={{
              format: "png",
              quality: 1,
              width: 1080,
              height: Math.round((1080 * SUMMARY_CARD_HEIGHT) / SUMMARY_CARD_WIDTH),
            }}
          >
            <DailySummaryShareCard
              lang={lang}
              items={dailySummaryItems}
              username={currentUser?.username ?? t.party.guestLabel}
              level={level}
              companion={companion}
              companionStage={companionStage}
            />
          </ViewShot>
        </View>
      )}

      {/* ── STREAK BROKEN modal ──────────────────────────────── */}
      {streakBrokenVisible && (
        <View style={styles.modalScrim}>
          <View style={styles.modalCard}>
            <Text style={styles.modalIcon}>💔</Text>
            <Text style={[styles.modalTitle, isRtl && styles.centerRtl]}>{t.progress.streakBrokenTitle}</Text>
            <Text style={[styles.modalMsg, isRtl && styles.centerRtl]}>{t.progress.streakBrokenMsg}</Text>
            <TouchableOpacity
              style={styles.modalBtn}
              onPress={() => setStreakBrokenVisible(false)}
              activeOpacity={0.85}
            >
              <Text style={styles.modalBtnTxt}>{t.progress.streakBrokenCta}</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* ── NOTIFICATION PRE-PROMPT modal — shown once, right after the
          player's first-ever answer; real OS permission dialog only ever
          fires from the "Ja, erinnere mich" button below, never on its own. */}
      {showNotificationPrompt && (
        <View style={styles.modalScrim}>
          <View style={styles.modalCard}>
            <Text style={[styles.modalMsg, isRtl && styles.centerRtl]}>{t.notifications.prePromptMsg}</Text>
            <TouchableOpacity
              style={styles.modalBtn}
              onPress={handleNotificationPromptYes}
              disabled={notifBusy}
              activeOpacity={0.85}
            >
              {notifBusy
                ? <ActivityIndicator size="small" color="#fff" />
                : <Text style={styles.modalBtnTxt}>{t.notifications.prePromptYes}</Text>}
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.modalSecondaryBtn}
              onPress={handleNotificationPromptLater}
              disabled={notifBusy}
              activeOpacity={0.7}
            >
              <Text style={styles.modalSecondaryBtnTxt}>{t.notifications.prePromptLater}</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      <ReportModal
        visible={!!reportingId}
        answerId={reportingId}
        onClose={() => setReportingId(null)}
        onReported={(answerId) => setHiddenAnswerIds((prev) => new Set(prev).add(answerId))}
      />
    </View>
  );
}

// ── Waiting dots — pulsing "..." next to the companion while the daily
// question loads, so it reads as "the companion waits with you" rather
// than a generic spinner ──────────────────────────────────────────
function WaitingDots() {
  const anim = useRef(new Animated.Value(0.3)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(anim, { toValue: 1,   duration: 500, useNativeDriver: true }),
        Animated.timing(anim, { toValue: 0.3, duration: 500, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, []);

  return <Animated.Text style={[waitingDotsStyles.txt, { opacity: anim }]}>...</Animated.Text>;
}

const waitingDotsStyles = StyleSheet.create({
  txt: { fontSize: 22, fontWeight: "800", color: Colors.muted, letterSpacing: 2 },
});

// ── Streak flame ───────────────────────────────────────────────
function StreakFlame({ days }: { days: number }) {
  const pulseAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, { toValue: 1.18, duration: 500, useNativeDriver: true }),
        Animated.timing(pulseAnim, { toValue: 1,    duration: 500, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, []);

  return (
    <View style={streakStyles.pill}>
      <Animated.Text style={[streakStyles.icon, { transform: [{ scale: pulseAnim }] }]}>🔥</Animated.Text>
      <Text style={streakStyles.num}>{days}</Text>
    </View>
  );
}

const streakStyles = StyleSheet.create({
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: Colors.amberDim,
    borderRadius: BorderRadius.full,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: Colors.amber,
  },
  icon: { fontSize: 14 },
  num:  { fontSize: 13, fontWeight: "800", color: Colors.amber },
});

// ── Cliffhanger: tomorrow's teaser ──────────────────────────────
function useMidnightCountdown() {
  const [label, setLabel] = useState("00:00:00");

  useEffect(() => {
    const tick = () => {
      const now = new Date();
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0);
      const diff = Math.max(0, midnight.getTime() - now.getTime());
      const h = Math.floor(diff / 3_600_000);
      const m = Math.floor((diff % 3_600_000) / 60_000);
      const s = Math.floor((diff % 60_000) / 1000);
      setLabel(`${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);

  return label;
}

function CliffhangerCard({ lang }: { lang: Lang }) {
  const t = translations[lang];
  const isRtl = lang === "AR";
  const countdown = useMidnightCountdown();
  const [reminderOn, setReminderOn] = useState(false);

  const handleRemindMe = async () => {
    if (reminderOn) return;
    try {
      const existing = await Notifications.getPermissionsAsync();
      let granted = existing.status === "granted";
      if (!granted) {
        const requested = await Notifications.requestPermissionsAsync();
        granted = requested.status === "granted";
      }
      if (granted) {
        await Notifications.scheduleNotificationAsync({
          content: { title: "efred", body: t.progress.cliffhangerTitle },
          trigger: { hour: 0, minute: 5, repeats: true } as Notifications.NotificationTriggerInput,
        });
        setReminderOn(true);
      }
    } catch {
      // Scheduling isn't supported on every platform (e.g. web) — fail quietly.
    }
  };

  return (
    <View style={cliffStyles.card}>
      <Text style={[cliffStyles.blurredTitle, isRtl && styles.centerRtl]} numberOfLines={1}>
        {t.progress.cliffhangerTitle}
      </Text>
      <View style={cliffStyles.scrim} />

      <View style={cliffStyles.centerContent}>
        <View style={cliffStyles.lockWrap}>
          <Text style={cliffStyles.lockIcon}>🔒</Text>
        </View>
        <Text style={cliffStyles.countdown}>{countdown}</Text>
        <Text style={cliffStyles.countdownSuffix}>{t.progress.cliffhangerCountdownSuffix}</Text>
        <Text style={cliffStyles.lockedHint}>{t.progress.cliffhangerLockedHint}</Text>
      </View>

      <TouchableOpacity
        style={[cliffStyles.remindBtn, reminderOn && cliffStyles.remindBtnOn]}
        onPress={handleRemindMe}
        activeOpacity={0.85}
        disabled={reminderOn}
      >
        <Text style={[cliffStyles.remindTxt, reminderOn && cliffStyles.remindTxtOn]}>
          {reminderOn ? t.progress.reminderOn : t.progress.remindMe}
        </Text>
      </TouchableOpacity>
    </View>
  );
}

const cliffStyles = StyleSheet.create({
  card: {
    marginTop: Spacing.lg,
    borderRadius: BorderRadius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
    overflow: "hidden",
    paddingBottom: Spacing.md,
  },
  blurredTitle: {
    fontSize: 20,
    fontWeight: "700",
    color: "rgba(255,255,255,0.18)",
    textAlign: "center",
    letterSpacing: 3,
    textShadowColor: "rgba(255,255,255,0.35)",
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 8,
    paddingTop: Spacing.lg,
    paddingHorizontal: Spacing.lg,
  },
  scrim: {
    position: "absolute",
    top: 0, left: 0, right: 0,
    height: 90,
    backgroundColor: "rgba(10,10,15,0.45)",
  },
  centerContent: { alignItems: "center", gap: 4, paddingTop: Spacing.sm, paddingBottom: Spacing.md },
  lockWrap: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: Colors.accentDim,
    borderWidth: 1,
    borderColor: Colors.accent,
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 4,
  },
  lockIcon: { fontSize: 18 },
  countdown: { fontSize: 22, fontWeight: "900", color: Colors.text, letterSpacing: 1, fontVariant: ["tabular-nums"] },
  countdownSuffix: { ...Typography.caption, color: Colors.muted },
  lockedHint: { ...Typography.caption, color: Colors.muted, marginTop: 2 },
  remindBtn: {
    marginHorizontal: Spacing.lg,
    backgroundColor: Colors.accent,
    borderRadius: BorderRadius.lg,
    paddingVertical: 12,
    alignItems: "center",
    shadowColor: Colors.accent,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 5,
  },
  remindBtnOn: { backgroundColor: Colors.surfaceHigh, shadowOpacity: 0, borderWidth: 1, borderColor: Colors.green },
  remindTxt:   { ...Typography.button, color: "#fff" },
  remindTxtOn: { color: Colors.green },
});

// ── World Emotion Bar — daily_stats when available, else derived from
// the answers already on screen ─────────────────────────────────
function WorldEmotionBar({ lang, stats }: { lang: Lang; stats: Record<Style, number> }) {
  const t = translations[lang];
  const isRtl = lang === "AR";
  return (
    <View style={emotionStyles.card}>
      <Text style={[emotionStyles.title, isRtl && styles.rtl]}>{t.home.worldMood}</Text>
      {STYLE_META.map(({ key, emoji, color }) => (
        <View key={key} style={[emotionStyles.row, flexRow(isRtl)]}>
          <Text style={emotionStyles.emoji}>{emoji}</Text>
          <View style={emotionStyles.mid}>
            <View style={[emotionStyles.labelRow, flexRow(isRtl)]}>
              <Text style={emotionStyles.label}>{t.common.styles[key]}</Text>
              <Text style={[emotionStyles.pct, { color }]}>{stats[key]}%</Text>
            </View>
            <View style={[emotionStyles.track, isRtl && { transform: [{ scaleX: -1 }] }]}>
              <View style={[emotionStyles.fill, { width: `${stats[key]}%` as any, backgroundColor: color }]} />
            </View>
          </View>
        </View>
      ))}
    </View>
  );
}

const emotionStyles = StyleSheet.create({
  card: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.xl,
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    marginTop: Spacing.md,
  },
  title: { ...Typography.label, color: Colors.muted, textTransform: "uppercase", letterSpacing: 1.2, marginBottom: Spacing.md },
  row:   { flexDirection: "row", alignItems: "center", gap: Spacing.sm, marginBottom: 12 },
  emoji: { fontSize: 18, width: 26 },
  mid:   { flex: 1 },
  labelRow: { flexDirection: "row", justifyContent: "space-between", marginBottom: 5 },
  label: { ...Typography.caption, color: Colors.sub },
  pct:   { ...Typography.caption, fontWeight: "700" },
  track: { height: 5, backgroundColor: Colors.border, borderRadius: BorderRadius.full, overflow: "hidden" },
  fill:  { height: "100%", borderRadius: BorderRadius.full },
});

// ── LIVE banner ────────────────────────────────────────────────
function LiveBanner({ lang, onPress }: { lang: Lang; onPress: () => void }) {
  const t = translations[lang];
  const isRtl = lang === "AR";
  const glowAnim = useRef(new Animated.Value(0.3)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(glowAnim, { toValue: 0.75, duration: 900, useNativeDriver: false }),
        Animated.timing(glowAnim, { toValue: 0.3,  duration: 900, useNativeDriver: false }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, []);

  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.85}>
      {/* shadowOpacity can never be bound to an AnimatedNode on an
          Animated.View (see accentColorHex comment on the Today screen for
          why) — the pulse is reproduced instead with a translucent overlay
          layer whose plain `opacity` (a native-safe prop) pulses, sitting
          under the static-shadow card below. */}
      <View style={liveBannerStyles.cardShadow}>
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFillObject, liveBannerStyles.glowOverlay, { opacity: glowAnim }]}
        />
        <View style={[liveBannerStyles.card, flexRow(isRtl)]}>
          <View style={liveBannerStyles.badge}>
            <View style={liveBannerStyles.dot} />
            <Text style={liveBannerStyles.badgeTxt}>LIVE</Text>
          </View>
          <Text style={[liveBannerStyles.msg, isRtl && liveBannerStyles.rtl]} numberOfLines={1}>
            {t.home.liveBannerMsg}
          </Text>
          <Text style={liveBannerStyles.cta}>{t.home.liveBannerCta}</Text>
        </View>
      </View>
    </TouchableOpacity>
  );
}

const liveBannerStyles = StyleSheet.create({
  cardShadow: {
    borderRadius: BorderRadius.lg,
    marginBottom: Spacing.md,
    shadowColor: Colors.red,
    shadowOffset: { width: 0, height: 0 },
    shadowRadius: 14,
    shadowOpacity: 0.5,
    elevation: 6,
  },
  glowOverlay: { borderRadius: BorderRadius.lg, backgroundColor: "rgba(220,38,38,0.25)" },
  card: {
    alignItems: "center",
    gap: Spacing.sm,
    backgroundColor: "rgba(220,38,38,0.10)",
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: Colors.red,
    paddingVertical: 10,
    paddingHorizontal: Spacing.md,
  },
  badge: { flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: Colors.red, borderRadius: BorderRadius.full, paddingHorizontal: 8, paddingVertical: 3 },
  dot:      { width: 6, height: 6, borderRadius: 3, backgroundColor: "#fff" },
  badgeTxt: { fontSize: 10, fontWeight: "900", color: "#fff", letterSpacing: 0.5 },
  msg:      { flex: 1, ...Typography.caption, color: Colors.text, fontWeight: "600" },
  cta:      { ...Typography.caption, color: Colors.red, fontWeight: "700" },
  rtl:      { textAlign: "right", writingDirection: "rtl" },
});

// ── Profile Banner ─────────────────────────────────────────────
function ProfileBanner({ lang }: { lang: Lang }) {
  const router      = useRouter();
  const user        = useAuthStore((s) => s.user);
  const hasHydrated = useAuthStore((s) => s.hasHydrated);
  const isRtl  = lang === "AR";
  const t = translations[lang];

  // Wait for the persisted session to rehydrate before deciding — otherwise
  // a logged-in user briefly sees the banner while `user` still reads null.
  if (!hasHydrated || user) return null;

  return (
    <View style={bannerStyles.outer}>
      <View style={bannerStyles.card}>
        <View style={bannerStyles.topAccent} />
        <Text style={bannerStyles.icon}>✦</Text>
        <Text style={[bannerStyles.msg, isRtl && bannerStyles.centerRtl]}>{t.home.profileMsg}</Text>
        <TouchableOpacity
          style={bannerStyles.btn}
          onPress={() => router.push("/(tabs)/profile")}
          activeOpacity={0.85}
        >
          <Text style={bannerStyles.btnTxt}>{t.home.profileCta}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const bannerStyles = StyleSheet.create({
  outer: {
    marginTop: Spacing.sm,
    marginBottom: Spacing.md,
    borderRadius: BorderRadius.xl,
    padding: 1.5,
    backgroundColor: "#6D28D9",
  },
  card: {
    backgroundColor: "#0E0E1C",
    borderRadius: BorderRadius.xl - 1,
    padding: Spacing.lg,
    alignItems: "center",
    gap: Spacing.sm,
    overflow: "hidden",
  },
  topAccent: {
    position: "absolute",
    top: 0, left: 0, right: 0,
    height: 60,
    backgroundColor: "rgba(109,40,217,0.12)",
  },
  icon:   { fontSize: 22, color: "#A78BFA" },
  msg:    { ...Typography.body, color: "rgba(255,255,255,0.75)", textAlign: "center", lineHeight: 22 },
  btn: {
    marginTop: Spacing.xs,
    backgroundColor: "#6D28D9",
    borderRadius: BorderRadius.lg,
    paddingVertical: 13,
    paddingHorizontal: Spacing.xl,
    shadowColor: "#6D28D9",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.4,
    shadowRadius: 14,
    elevation: 6,
  },
  btnTxt: { ...Typography.button, color: "#fff" },
  rtl:    { textAlign: "right", writingDirection: "rtl" },
  // For text that's centered regardless of language (msg above) — RTL
  // still needs writingDirection for correct Arabic shaping, but must NOT
  // also flip textAlign to "right" the way `rtl` does, or a centered
  // element shifts to the reading-direction edge instead of staying centered.
  centerRtl: { writingDirection: "rtl" },
});

// ── Styles ─────────────────────────────────────────────────────
const styles = StyleSheet.create({
  root:    { flex: 1, backgroundColor: Colors.bg },
  content: { paddingHorizontal: Spacing.md, paddingBottom: 120 },

  topBar:     { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: Spacing.xl },
  topBarLeft: { flexDirection: "row", alignItems: "center", gap: 8 },
  wordmark:  { fontSize: 22, fontWeight: "800", color: Colors.text, letterSpacing: -0.5 },
  langPill:  { flexDirection: "row", backgroundColor: Colors.surface, borderRadius: BorderRadius.full, borderWidth: 1, borderColor: Colors.border, padding: 3, gap: 2 },
  langBtn:   { paddingHorizontal: 11, paddingVertical: 5, borderRadius: BorderRadius.full },
  langTxt:   { ...Typography.label, color: Colors.muted, fontWeight: "700" },
  langTxtOn: { color: "#fff" },

  // Daily progress — segmented bars, centered regardless of language (row
  // order itself flips via flexRow(isRtl) in the JSX; no further RTL
  // handling needed since a bar has no directional content of its own).
  dailyProgressWrap: { justifyContent: "center", alignItems: "center", gap: 6, marginBottom: Spacing.md },
  dailyProgressBar: { width: 28, height: 4, borderRadius: 2 },

  // "Coming soon" state — admin hasn't confirmed today's 3 questions yet.
  comingSoonCard: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.xl,
    alignItems: "center",
    marginBottom: Spacing.lg,
  },
  comingSoonEmoji: { fontSize: 40, marginBottom: Spacing.sm },
  comingSoonTxt: { ...Typography.body, color: Colors.muted, textAlign: "center", fontWeight: "600" },

  // End-of-day state — all 3 daily questions answered, replaces the
  // playAgainBtn in playAgainWrap. EFRED universe artwork as a celebratory
  // card background — dark overlay underneath the text keeps it readable
  // over the busy image.
  dailyDoneCard: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.lg,
    alignItems: "center",
    overflow: "hidden",
  },
  dailyDoneImage: { borderRadius: BorderRadius.xl },
  dailyDoneOverlay: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.55)" },
  dailyDoneTxt: { ...Typography.body, color: Colors.text, textAlign: "center", fontWeight: "700", lineHeight: 22 },

  // The dramatic opener — textShadow* here is a static style (not
  // animated), so it's always safe; only the entrance opacity/translateY
  // above are Animated props. fontSize 28 sits in the requested 26-30 range.
  slogan: {
    fontSize: 28,
    fontWeight: "800",
    color: Colors.text,
    textAlign: "center",
    letterSpacing: -0.3,
    marginBottom: Spacing.md,
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 14,
  },
  // Draws in on mount via scaleX 0→1 (native, transform-only) — RN scales
  // from the element's center by default, which reads as the divider
  // "opening outward," a fine stage-curtain substitute for a directional
  // wipe without needing transformOrigin.
  sloganDivider: { alignSelf: "center", width: 64, height: 2, borderRadius: 1, marginBottom: Spacing.lg },

  // "Mehr entdecken" — compact Zeitkapsel/Reisen tiles side by side.
  discoverSection: { marginBottom: Spacing.lg },
  discoverTileRow: { gap: Spacing.sm },
  discoverTileFullRow: { marginTop: Spacing.sm },

  // "Community" — wraps the "Antwort des Tages" card (moved here from
  // just under the slogan, see the restructure note above).
  communitySection: { marginBottom: Spacing.lg },

  // Companion progress — compact single-line summary row at the very
  // bottom of Heute, tappable to open the full CompanionShowcase.
  companionRow: {
    alignItems: "center",
    gap: Spacing.sm,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.md,
    marginBottom: Spacing.lg,
  },
  companionIconWrap: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  companionRowBody: { flex: 1, gap: 6 },
  companionRowTxt: { ...Typography.caption, color: Colors.sub, fontWeight: "600" },
  companionProgressTrack: { height: 4, borderRadius: 2, backgroundColor: Colors.border, overflow: "hidden" },
  companionProgressFill: { height: "100%", borderRadius: 2 },
  companionRowChevron: { fontSize: 18, color: Colors.muted },

  // "Antwort des Tages" — yesterday's featured top-voted answer.
  // backgroundColor here is just the pre-gradient fallback (LinearGradient
  // paints over it) — borderRadius/borderWidth/borderColor/padding/gap are
  // what the LinearGradient itself actually renders with (passed as its
  // own `style` in the JSX above).
  aotdCard: {
    backgroundColor: Colors.amberDim,
    borderRadius: BorderRadius.xl,
    borderWidth: 1,
    borderColor: Colors.amber + "66",
    padding: Spacing.lg,
    marginBottom: Spacing.lg,
    gap: Spacing.xs,
  },
  aotdTitle: { fontSize: 16, fontWeight: "800", color: Colors.amber, textAlign: "center" },
  aotdSubtitle: { ...Typography.caption, color: Colors.muted, textAlign: "center", marginBottom: Spacing.xs },
  aotdQuestion: { ...Typography.body, color: Colors.sub, fontWeight: "600", marginBottom: 2 },
  aotdQuestionCredit: { marginTop: 0, marginBottom: 4 },
  aotdAnswerTxt: { ...Typography.body, color: Colors.text, fontStyle: "italic", fontWeight: "400", lineHeight: 21, marginTop: 4 },
  aotdAuthorRow: { alignItems: "center", gap: Spacing.xs, marginTop: Spacing.xs },
  aotdAuthor: { ...Typography.caption, color: Colors.amber + "99", fontWeight: "700", flex: 1 },
  aotdVotes: { ...Typography.caption, color: Colors.amber, fontWeight: "700" },

  questionCard: { backgroundColor: Colors.surface, borderRadius: BorderRadius.xl, padding: Spacing.lg, marginBottom: Spacing.lg, borderWidth: 1, borderColor: Colors.border, overflow: "hidden" },
  // Shadow wrapper for questionCard — kept separate (see the Animated.View
  // usage above) and deliberately has NO overflow:hidden, unlike
  // questionCard itself.
  // borderWidth/borderColor here are a fixed, always-on violet ring (~35%
  // opacity) — separate from questionCard's own INNER border below, which
  // stays fully dynamic (animates to the picked answer style's color).
  // This View is plain (not Animated), so adding a static border carries
  // none of the native/JS-driver risk documented throughout this file.
  questionCardShadow: { position: "relative", borderRadius: BorderRadius.xl, borderWidth: 1, borderColor: Colors.accent + "59", shadowOffset: { width: 0, height: 0 }, shadowRadius: 20, shadowOpacity: 0.2, elevation: 8 },
  // Companion mascot "presenting" the question — peeks above the card's
  // top corner, on the questionCardShadow layer (no overflow:hidden there)
  // so it isn't clipped by questionCard's rounded corners below it.
  cardCompanionWrap: { position: "absolute", top: -22, zIndex: 5 },
  // Ambient "star of the show" glow — same fixed-border/opacity-only shape
  // as cardBorderPulse below (see the shadowColor crash comment above),
  // just a separate instance so its own always-on breathing loop never
  // fights with cardBorderPulse's urgency-only pulse.
  cardAmbientGlow: { ...StyleSheet.absoluteFillObject, borderRadius: BorderRadius.xl, borderWidth: 1.5 },
  cardBorderPulse: { ...StyleSheet.absoluteFillObject, borderRadius: BorderRadius.xl, borderWidth: 2.5 },
  accentBar:    { position: "absolute", top: 0, left: 0, right: 0, height: 3 },
  qLabelRow:    { alignItems: "center", justifyContent: "space-between", marginBottom: Spacing.sm, marginTop: 2 },
  // Broadcast-style badge shown above every daily question.
  liveBadge:    { alignItems: "center", gap: 6, backgroundColor: Colors.surfaceHigh, borderRadius: BorderRadius.full, paddingHorizontal: 10, paddingVertical: 4 },
  liveDot:      { width: 6, height: 6, borderRadius: 3 },
  liveBadgeTxt: { ...Typography.label, color: Colors.text, fontWeight: "700", letterSpacing: 1 },
  qText:        { fontSize: 23, fontWeight: "700", color: Colors.text, lineHeight: 31, letterSpacing: -0.2 },
  qLoadingWrap: { flexDirection: "row", alignItems: "center", gap: Spacing.sm, marginVertical: 6 },

  // Question-type pill + background flourish (2026-08 "bring color back").
  cardTypeFlourish: { position: "absolute", top: -14, fontSize: 92, opacity: 0.13 },
  typeBadge: {
    backgroundColor: Colors.accentDim, borderRadius: BorderRadius.full,
    paddingHorizontal: 10, paddingVertical: 3, marginBottom: Spacing.xs,
  },
  typeBadgeTxt: { ...Typography.caption, color: Colors.purpleLight, fontWeight: "700" },

  // World Pulse Teaser — pre-answer FOMO strip.
  worldPulse:     { alignItems: "center", gap: Spacing.sm, marginBottom: Spacing.lg, marginTop: -Spacing.xs },
  worldPulseDots: { alignItems: "center" },
  worldPulseDot:  { width: 16, height: 16, borderRadius: 8, borderWidth: 2, borderColor: Colors.bg },
  worldPulseTxt:  { ...Typography.caption, color: Colors.muted },

  timerRow:   { flexDirection: "row", alignItems: "center", gap: Spacing.sm, marginBottom: Spacing.md },
  timerTrack: { flex: 1, height: 10, backgroundColor: Colors.border, borderRadius: BorderRadius.full, overflow: "hidden", position: "relative" },
  timerFill:  { position: "absolute", top: 0, left: 0, bottom: 0, borderRadius: BorderRadius.full },
  timerNum:   { fontSize: 16, fontWeight: "900", minWidth: 36, textAlign: "right" },

  sectionLabel: { ...Typography.label, color: Colors.muted, textTransform: "uppercase", letterSpacing: 1.2, marginBottom: Spacing.sm },
  styleGrid:    { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: Spacing.md },
  styleCardWrap:{ width: "47.5%" },
  styleCard:    { backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, paddingVertical: 12, paddingHorizontal: 12, alignItems: "center", borderWidth: 1, borderColor: Colors.border, gap: 4 },
  styleIconWrap:{ width: 36, height: 36, borderRadius: BorderRadius.full, justifyContent: "center", alignItems: "center" },
  styleIcon:    { fontSize: 20 },
  styleCardLabel: { ...Typography.body, fontWeight: "700" },
  styleCardSub:   { ...Typography.caption },

  activeBadge:      { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: BorderRadius.full, paddingHorizontal: 14, paddingVertical: 6, borderWidth: 1, marginBottom: Spacing.md, alignSelf: "flex-start" },
  activeBadgeEmoji: { fontSize: 16 },
  activeBadgeTxt:   { ...Typography.body, fontWeight: "600" },
  changeTxt:        { ...Typography.caption, color: Colors.muted, marginLeft: 4 },

  inputWrap: { backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, borderWidth: 1, borderColor: Colors.border, padding: Spacing.md, marginBottom: Spacing.sm },
  input:     { ...Typography.body, color: Colors.text, minHeight: 80, textAlignVertical: "top" },
  charCount: { ...Typography.caption, textAlign: "right", marginTop: 6 },

  submitBtn: {
    borderRadius: BorderRadius.lg,
    paddingVertical: 15,
    alignItems: "center",
  },
  submitBtnOff: { opacity: 0.35 },
  // Shadow wrapper for submitBtn — see the Animated.View usage above for why
  // this can't live on the AnimatedTouchable itself.
  submitBtnShadow: { borderRadius: BorderRadius.lg, marginBottom: Spacing.lg, shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.35, shadowRadius: 14, elevation: 6 },
  submitBtnShadowOff: { shadowOpacity: 0 },
  submitTxt:    { ...Typography.button, color: "#fff", fontSize: 16 },

  skipVotingBtn: {
    borderRadius: BorderRadius.lg,
    paddingVertical: 14,
    alignItems: "center",
    borderWidth: 1,
    borderColor: Colors.border,
    marginTop: Spacing.xs,
    marginBottom: Spacing.lg,
  },
  skipVotingTxt: { ...Typography.button, color: Colors.muted, fontSize: 15 },

  // Deliberately smaller/quieter than skipVotingBtn above — a full-width
  // outlined card would compete with the submit button, not defer to it.
  skipDailyBtn: {
    alignSelf: "center",
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: Spacing.md,
    paddingVertical: 7,
    marginTop: Spacing.sm,
  },
  skipDailyBtnDisabled: { opacity: 0.4 },
  skipDailyTxt: { ...Typography.caption, color: Colors.muted, fontWeight: "600" },

  // Same quiet pill treatment as skipDailyBtn above — a secondary,
  // low-emphasis affordance next to the primary style-picker action.
  peekAnswersBtn: {
    alignSelf: "center",
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: Spacing.md,
    paddingVertical: 7,
    marginTop: Spacing.sm,
  },
  peekAnswersTxt: { ...Typography.caption, color: Colors.muted, fontWeight: "600" },

  // The way back from peeking to actually answering — accent-outlined
  // (not muted like skipVotingBtn) since it's the primary action while
  // viewing without having answered, not a secondary "never mind".
  answerNowBtn: {
    borderRadius: BorderRadius.lg,
    paddingVertical: 14,
    alignItems: "center",
    borderWidth: 1.5,
    borderColor: Colors.accent,
    marginBottom: Spacing.md,
  },
  answerNowTxt: { ...Typography.button, color: Colors.accent, fontSize: 15 },

  // Soft, dismissible — a hint, not a wall (see voting-phase render).
  answerFirstHint: {
    backgroundColor: Colors.accentDim,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: Colors.accent + "55",
    padding: Spacing.md,
    marginBottom: Spacing.md,
  },
  answerFirstHintRow: { alignItems: "flex-start", gap: Spacing.sm },
  answerFirstHintTitle: { ...Typography.body, color: Colors.accent, fontWeight: "700", marginBottom: 2 },
  answerFirstHintMsg: { ...Typography.caption, color: Colors.sub },
  answerFirstHintClose: { padding: 4 },
  answerFirstHintCloseTxt: { ...Typography.body, color: Colors.muted, fontWeight: "700" },

  skipToastPosition: { position: "absolute", alignSelf: "center" },
  skipToast: {
    backgroundColor: Colors.surfaceHigh,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: BorderRadius.full,
    paddingHorizontal: Spacing.lg,
    paddingVertical: 10,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 10,
    elevation: 6,
  },
  skipToastTxt: { ...Typography.body, color: Colors.text, fontWeight: "600" },

  answerCard:      { backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, padding: Spacing.md, marginBottom: Spacing.sm, borderWidth: 1, borderColor: Colors.border, gap: Spacing.sm },
  answerCardOwn:   { borderColor: Colors.accent, backgroundColor: "rgba(109,40,217,0.08)" },
  answerCardVoted: { borderColor: "#BE185D", backgroundColor: "rgba(190,24,93,0.07)" },
  answerTop:       { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  styleBadge:      { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: BorderRadius.full, paddingHorizontal: 10, paddingVertical: 4, borderWidth: 1 },
  styleBadgeEmoji: { fontSize: 13 },
  styleBadgeTxt:   { ...Typography.caption, fontWeight: "600" },
  // Author label shown on every answer (renderAuthorLabel) — plain text
  // only, never an avatar (avatars stay profile-only). authorNameLink is
  // layered on top when the label is tappable (registered author, or your
  // own answer while signed in).
  authorRow:       { alignItems: "center", justifyContent: "space-between", marginBottom: 4 },
  authorName:      { ...Typography.caption, color: Colors.sub, fontWeight: "700" },
  authorNameLink:  { color: Colors.accent, textDecorationLine: "underline" },
  miniFollowBtn: {
    minWidth: 74, alignItems: "center", justifyContent: "center",
    backgroundColor: Colors.accent, borderRadius: BorderRadius.full,
    paddingHorizontal: 10, paddingVertical: 4,
  },
  miniFollowBtnOn: { backgroundColor: Colors.surfaceHigh, borderWidth: 1, borderColor: Colors.accent + "55" },
  miniFollowBtnTxt: { fontSize: 11, fontWeight: "700", color: "#fff" },
  miniFollowBtnTxtOn: { color: Colors.accent },
  voteHint:        { ...Typography.caption, color: Colors.muted },
  voteHintHidden:  { opacity: 0 },
  answerTxt:       { ...Typography.body, color: Colors.text, lineHeight: 22 },
  votedMark:       { ...Typography.caption, color: "#BE185D", fontWeight: "600" },
  answerCardFooterRow: { alignItems: "center", justifyContent: "space-between" },
  reportBtn:       { padding: 2 },
  reportBtnTxt:    { fontSize: 13, opacity: 0.6 },

  // Voting phase, no real answers besides the player's own yet.
  noOtherAnswersCard: { backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, padding: Spacing.md, marginBottom: Spacing.sm, borderWidth: 1, borderColor: Colors.border, alignItems: "center" },
  noOtherAnswersTxt:  { ...Typography.body, color: Colors.muted, textAlign: "center" },

  xpBadge: { alignSelf: "center", backgroundColor: Colors.accent, borderRadius: BorderRadius.full, paddingHorizontal: 24, paddingVertical: 10, marginBottom: Spacing.lg, shadowColor: Colors.accent, shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.5, shadowRadius: 16, elevation: 8 },
  xpText:  { fontSize: 22, fontWeight: "900", color: "#fff", letterSpacing: -0.5 },

  shareBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Colors.surfaceHigh,
    borderRadius: BorderRadius.full,
    borderWidth: 1.5,
    borderColor: Colors.accent,
    paddingVertical: 13,
    marginBottom: Spacing.lg,
  },
  shareBtnTxt: { ...Typography.button, color: Colors.text, fontWeight: "800" },

  shareAllBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Colors.surfaceHigh,
    borderRadius: BorderRadius.full,
    borderWidth: 1.5,
    borderColor: Colors.accent,
    paddingVertical: 13,
    marginTop: Spacing.md,
  },

  winnerCard: { backgroundColor: Colors.surface, borderRadius: BorderRadius.xl, padding: Spacing.lg, borderWidth: 1, borderColor: Colors.amber, marginBottom: Spacing.lg, overflow: "hidden" },
  winnerGlow: { position: "absolute", top: 0, left: 0, right: 0, height: 3, backgroundColor: Colors.amber },
  winnerTxt:  { fontSize: 18, fontWeight: "700", color: Colors.text, lineHeight: 26, marginBottom: Spacing.sm },
  winnerVotes:{ ...Typography.caption, color: Colors.amber, fontWeight: "700" },

  nearMissBadge: { backgroundColor: Colors.amberDim, borderRadius: BorderRadius.lg, borderWidth: 1, borderColor: Colors.amber + "66", paddingVertical: 10, paddingHorizontal: Spacing.md, marginBottom: Spacing.sm },
  nearMissTxt:   { ...Typography.body, color: Colors.amber, fontWeight: "700", textAlign: "center" },

  resultRow:    { flexDirection: "row", alignItems: "flex-start", gap: Spacing.sm, backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, padding: Spacing.md, marginBottom: Spacing.sm, borderWidth: 1, borderColor: Colors.border },
  rank:         { ...Typography.h2, color: Colors.muted, width: 28 },
  resultBody:   { flex: 1 },
  resultBarRow: { flexDirection: "row", alignItems: "center", gap: Spacing.sm, marginTop: 6 },
  resultTrack:  { flex: 1, height: 4, backgroundColor: Colors.border, borderRadius: BorderRadius.full, overflow: "hidden" },
  resultFill:   { height: "100%", borderRadius: BorderRadius.full },
  resultPct:    { ...Typography.caption, fontWeight: "700", minWidth: 32, textAlign: "right" },

  playAgainWrap: { marginTop: Spacing.xl, borderTopWidth: 1, borderTopColor: Colors.border, paddingTop: Spacing.lg },
  playAgainBtn:  {
    borderRadius: BorderRadius.lg,
    paddingVertical: 16,
    alignItems: "center",
  },
  // Shadow wrapper for playAgainBtn — see the Animated.View usage above.
  playAgainBtnShadow: { borderRadius: BorderRadius.lg, shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.45, shadowRadius: 16, elevation: 8 },
  playAgainTxt: { ...Typography.button, color: "#fff", fontSize: 17, letterSpacing: 0.3 },

  // Edge glow strips
  edgeTop:    { position: "absolute", top: 0,    left: 0, right: 0,  height: 3 },
  edgeBottom: { position: "absolute", bottom: 0, left: 0, right: 0,  height: 3 },
  edgeLeft:   { position: "absolute", top: 0, bottom: 0, left: 0,    width: 3  },
  edgeRight:  { position: "absolute", top: 0, bottom: 0, right: 0,   width: 3  },

  // Level-up overlay
  levelUpWrap: {
    position: "absolute",
    top: 0, left: 0, right: 0, bottom: 0,
    justifyContent: "center",
    alignItems: "center",
  },
  levelUpText: {
    fontSize: 44,
    fontWeight: "900",
    color: "#fff",
    letterSpacing: -0.5,
    textShadowColor: "rgba(217,119,6,0.9)",
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 24,
  },

  // Answer-reaction overlay
  reactionOverlay: {
    position: "absolute",
    top: 0, left: 0, right: 0, bottom: 0,
    backgroundColor: "rgba(10,10,15,0.55)",
    justifyContent: "center",
    alignItems: "center",
  },
  reactionCard: { alignItems: "center", gap: Spacing.md },
  reactionText: { ...Typography.h2, color: "#fff", textAlign: "center" },

  // Off-screen ShareCard mount point — see the render comment above for
  // why this is position:absolute far outside the viewport rather than
  // opacity:0.
  shareCardOffscreen: { position: "absolute", top: -100000, left: -100000 },

  // Streak-broken modal
  modalScrim: {
    position: "absolute",
    top: 0, left: 0, right: 0, bottom: 0,
    backgroundColor: "rgba(0,0,0,0.65)",
    justifyContent: "center",
    alignItems: "center",
    padding: Spacing.xl,
  },
  modalCard: {
    width: "100%",
    maxWidth: 340,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.xl,
    alignItems: "center",
    gap: Spacing.sm,
  },
  modalIcon:  { fontSize: 40, marginBottom: 4 },
  modalTitle: { ...Typography.h1, fontSize: 20, color: Colors.text, textAlign: "center" },
  modalMsg:   { ...Typography.body, color: Colors.sub, textAlign: "center", lineHeight: 21 },
  modalBtn: {
    marginTop: Spacing.sm,
    backgroundColor: Colors.accent,
    borderRadius: BorderRadius.lg,
    paddingVertical: 12,
    paddingHorizontal: Spacing.xl,
    alignSelf: "stretch",
    alignItems: "center",
  },
  modalBtnTxt: { ...Typography.button, color: "#fff" },
  modalSecondaryBtn: { marginTop: Spacing.xs, paddingVertical: Spacing.sm, alignItems: "center" },
  modalSecondaryBtnTxt: { ...Typography.button, color: Colors.muted },

  rtl: { textAlign: "right", writingDirection: "rtl" },
  // For text that's centered regardless of language (slogan, nearMissTxt,
  // reactionText, modalTitle, modalMsg, cliffStyles.blurredTitle) — RTL
  // still needs writingDirection for correct Arabic shaping, but must NOT
  // also flip textAlign to "right" the way `rtl` does, or a centered
  // element shifts to the reading-direction edge instead of staying centered.
  centerRtl: { writingDirection: "rtl" },
});
