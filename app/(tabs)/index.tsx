import React, { useState, useEffect, useRef } from "react";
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
  Share,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import { safeImpact, safeNotification } from "../../lib/haptics";
import { playSound } from "../../lib/sound";
import { Colors, Spacing, Typography, BorderRadius } from "../../constants/design";
import { useIsFocused } from "@react-navigation/native";
import { useLangStore, useProgressStore, useAuthStore, useNotificationStore } from "../../store";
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
import { captureAndShare, CAPTURE_TIMEOUT_MS_SUMMARY, answerDeepLink, profileDeepLink } from "../../lib/share";
import { trackEvent } from "../../lib/analytics";
import { recordAnswerPersisted, maybeReportFirstReaction, maybeReportPayoffViewed } from "../../lib/firstAnswer";
import { followUserTracked } from "../../lib/follow";
import { showAlert, confirmAlert } from "../../lib/alert";
import { ugcErrorMessage } from "../../lib/ugcErrors";
import { ANSWER_TIME, tickTimer, timerExpiryOutcome, canSubmitAnswer, draftOnReturn } from "../../lib/dailyTimer";
import { isSufficientlyVisible, REACTION_SEEN_MIN_VIEW_MS } from "../../lib/visibility";
import {
  decideDraftRestore, isDuplicateDailyAnswerError, isInvalidDailyDateError, publicationKey, hasAnsweredPublication,
} from "../../lib/dailyAnswerGuard";
import { answerPromptFor, applyStarter } from "../../lib/answerStarters";
import { requestPermissionAndEnable, syncDailyReminder, shouldShowReEnablePrompt, maybeRetryPushTokenRegistration, scheduleCliffhangerReminder, isCliffhangerReminderScheduled } from "../../lib/notifications";
import { ReactionBar } from "../../components/ReactionBar";
import { ReportModal } from "../../components/ReportModal";
import { CommentSection } from "../../components/CommentSection";
import { SubmitQuestionPrompt } from "../../components/SubmitQuestionPrompt";
import { SocialPayoffCard } from "../../components/SocialPayoffCard";
import { rankByReactions, selectDailyResultsList } from "../../lib/dailyResults";
import {
  newDailyFunnelRound, trackDailyAnswerStarted, trackDailyAnswerSubmitted, trackDailyAnswerTimerExpired,
  type DailyFunnelContext, type DailyFunnelRound,
} from "../../lib/dailyFunnel";
import { QuestionAttribution } from "../../components/QuestionAttribution";
import { WeeklyArchive } from "../../components/WeeklyArchive";
import { SectionHeaderLine } from "../../components/SectionHeaderLine";
import { NotificationBell } from "../../components/NotificationBell";
import { ActionMenu, type ActionMenuItem } from "../../components/ActionMenu";
import { useBlockStore, isUserBlocked, canBlockUser, confirmAndBlockUser } from "../../lib/blocking";
import { LinearGradient } from "expo-linear-gradient";

// Wrap once at module level
const AnimatedTouchable = Animated.createAnimatedComponent(TouchableOpacity);

// ── Types ──────────────────────────────────────────────────────
// Phase 2: style picker and voting removed — answering now starts
// immediately (no style gate) and lands straight on results (no vote
// gate). "style"/"voting" no longer exist as phases.
type Phase = "answering" | "results";
type Style = "funny" | "honest" | "brave" | "empathy";

interface Answer {
  id: string;
  text: string;
  // Null for every new daily answer (companions now read received
  // reactions, not self-selected style — see
  // supabase/sql/reaction_companion_migration.sql). Still non-null for
  // historical answers from before that migration, which keep their
  // style badge.
  style: Style | null;
  // Total reactions received (reactions(count) embed — see
  // answers.getForQuestion/getRecent in lib/supabase.ts) — the winner/
  // near-miss/results-list ranking signal now that voting is gone.
  reactionCount: number;
  isOwn?: boolean;
  // Only set for real backend answers (see syncAnswerToBackend) — userId
  // undefined means this is still the local optimistic copy of the
  // player's own answer, added to `answers` before the backend confirms
  // it (see submitAnswer); explicitly null means a real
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
  { key: "honest",  emoji: "💙", color: Colors.teal   },
  { key: "brave",   emoji: "🔥", color: Colors.red    },
  { key: "empathy", emoji: "🤝", color: Colors.accent },
];

// Daily question card — the app-wide questionCardGradient token (3-stop
// bold purple diagonal), not a locally-invented gradient. Text painted
// directly on this gradient is hardcoded white (see qText/typeBadgeTxt
// below) rather than Colors.text — same value today, but this gradient is
// always dark purple regardless of theme, so it shouldn't follow a token
// that could mean "dark text for a light card" elsewhere. One flourish
// emoji per questions.question_type (supabase/sql/question_types.sql).
// Emoji only; the label text is looked up per-render via t.home.typeX
// (see questionTypeLabel below) since it needs the active language.
const QUESTION_CARD_GRADIENT = Colors.questionCardGradient;
// "Antwort des Tages" card background — diagonal amber -> bg, same
// tinted-toward-surface idiom as WeeklyArchive.tsx's own ANSWERED_GRADIENT.
const AOTD_GRADIENT: [string, string] = [Colors.amber + "35", Colors.bg];
// Whole-screen background — deep purple diagonal (never neutral gray/
// black), painted behind everything as the root's first child (see the
// JSX below) instead of styles.root's flat backgroundColor fallback.
const SCREEN_BG_GRADIENT: [string, string, string] = [Colors.bgGradientStart, Colors.bgGradientMid, Colors.bgGradientEnd];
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

// ANSWER_TIME (90 s, Phase 9) lives in lib/dailyTimer.ts together with the
// Block 2B expiry rule: running out never sends anything, the draft stays.

// Daily Question answer cap — 150 (was 80). Single source of truth for
// the input's hard cap, its counter, and the shake-at-limit trigger below.
const ANSWER_MAX_LENGTH = 150;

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

// Maps a raw answers row (answers.getForQuestion/getRecent — both now
// embed reactions(count), see lib/supabase.ts) into the local Answer
// shape. isOwn differs per call site (current-user match, submitted-id
// match, or always false), so it's the one field callers pass in.
function mapAnswerRow(r: any, isOwn: boolean): Answer {
  return {
    id: r.id,
    text: r.text,
    style: r.style as Style | null,
    reactionCount: r.reactions?.[0]?.count ?? 0,
    isOwn,
    userId: r.user_id ?? null,
    username: r.users?.username ?? null,
    avatarUrl: r.users?.avatar_url ?? null,
    guestName: r.guest_name ?? null,
  };
}

// ── Component ──────────────────────────────────────────────────
export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { lang, setLang } = useLangStore();
  const t = translations[lang];

  const [phase,    setPhase]    = useState<Phase>("answering");
  const [input,    setInput]    = useState("");
  const [timeLeft, setTimeLeft] = useState(ANSWER_TIME);
  // Gates startTimer(): flips true on the input's first empty->non-empty
  // transition for the current question, never again after that (clearing
  // and retyping doesn't restart it). Reset to false alongside timeLeft
  // wherever a fresh answering round begins — see enterFreshRound,
  // handleAnswerNow, and the lang-reset effect.
  const [timerStarted, setTimerStarted] = useState(false);
  // Per-round dedupe for daily_answer_started / daily_answer_timer_expired
  // (lib/dailyFunnel.ts) — replaced with a fresh round everywhere the timer
  // is reset (setTimerStarted(false)).
  const funnelRoundRef = useRef(newDailyFunnelRound());
  // Block 2B — the 90 s ran out in this round. Nothing was sent: the draft
  // stays editable and the player sends it with an explicit tap. Reset with
  // every fresh round, right after funnelRoundRef (see the resets below).
  const [timerExpired, setTimerExpired] = useState(false);
  // Mirrors timerExpired for submitAnswer's analytics (after_timer_expired)
  // without depending on a render-time closure.
  const timerExpiredRef = useRef(false);
  // Source of truth for the countdown itself — the interval reads/writes
  // this, then mirrors it into timeLeft for rendering, so no side effect
  // ever runs inside a setState updater.
  const timeLeftRef = useRef(ANSWER_TIME);
  // Which question the text in the input was typed (or restored) for —
  // lets handleAnswerNow keep a draft only when returning to that same
  // question (lib/dailyTimer.ts draftOnReturn).
  const draftQuestionIdRef = useRef<string | null>(null);
  const resetTimerExpiry = () => {
    timeLeftRef.current = ANSWER_TIME;
    timerExpiredRef.current = false;
    setTimerExpired(false);
  };
  const [answers,  setAnswers]  = useState<Answer[]>([]);
  const [xpShown,  setXpShown]  = useState(false);
  const [xpGained, setXpGained] = useState(0);

  // ── Progress: XP / level / streak ──
  const { streakDays, winStreak, level, addXP, recordAnswerSubmitted, checkStreakOnOpen, setPendingWin, canSkipToday, recordSkip } = useProgressStore();
  const { addAnswerToHistory, answeredQuestionIds, addAnsweredQuestionId } = useAuthStore();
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
  // Bumped on every pull-to-refresh to force-remount SubmitQuestionPrompt
  // below (self-fetches via its own useFocusEffect keyed on user id, with
  // no refetch prop of its own) — see handleRefresh.
  const [refreshKey, setRefreshKey] = useState(0);

  // ── Post-answer reaction overlay: brief celebratory moment, ~2s total
  // (200ms in + 1500ms hold + 300ms out), then falls through to whatever
  // phase was already set (voting/results) underneath.
  const [reactionVisible, setReactionVisible] = useState(false);
  // Real id of the account's first non-room answer, set only when
  // lib/firstAnswer.ts classified THIS submission as the first (server-side
  // earliest-id check). Analytics + payoff-card visibility only — the UI
  // never claims "first answer" (see lib/firstAnswer.ts's DEFINITION).
  const [firstAnswerId, setFirstAnswerId] = useState<string | null>(null);
  const reactionOpacity = useRef(new Animated.Value(0)).current;
  const reactionCompanionRef = useRef<CompanionHandle>(null);

  // Strategic realignment Block 1 — no early return for !companion anymore:
  // a player whose companion is still forming (no received reactions yet,
  // e.g. their very first answer) now gets the "still forming" variant of
  // the toast (CompanionEgg + stillFormingToast) instead of nothing.
  const triggerAnswerReaction = () => {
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
    // Publication day (questions.daily_date = today for Heute) — the key for
    // "already answered" (one answer per publication, lib/dailyAnswerGuard.ts).
    daily_date?: string | null;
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
      daily_date?: string | null;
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
  const [dailyAnswers, setDailyAnswers] = useState<Record<string, { answerText: string; style: Style | null }>>({});
  // True only while there's a next daily slot left to advance to — once
  // false, the player has reached the 3rd (last) question's results and
  // the results-phase button becomes the end-of-day message instead.
  const hasMoreDaily = dailyQuestions.length > 0 && dailyIndex + 1 < dailyQuestions.length;
  // Same property names as daily_question_opened, so the funnel joins on
  // question_id / daily_slot_index (lib/dailyFunnel.ts). Only ever called
  // from event handlers/callbacks, never during render.
  const dailyFunnelContext = (): DailyFunnelContext => ({
    question_id: effectiveQuestionId,
    question_type: supaQuestion?.question_type ?? undefined,
    language: lang,
    daily_slot_index: dailyIndex,
  });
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

  // Feature #4 — "Kommentar des Tages": most recent comment on the SAME
  // answer answerOfTheDay features (see get_featured_comment_today in
  // supabase/sql/highlight_comment.sql). Null (no featured answer, or it
  // has no comments yet) simply hides the card.
  const [featuredComment, setFeaturedComment] = useState<{
    comment_text: string;
    commenter_username: string | null;
    commenter_avatar_url: string | null;
    question_text_de: string;
    question_text_ar: string;
    question_text_en: string | null;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    questionsApi.getFeaturedCommentToday()
      .then((row) => { if (!cancelled) setFeaturedComment(row); })
      .catch((err) => {
        console.error("[Home] featured comment fetch failed:", err);
        if (!cancelled) setFeaturedComment(null);
      });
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
  // Block 2B — type-specific placeholder + optional starters
  // (lib/answerStarters.ts, copy in t.home.answerPrompts).
  const answerPrompt = answerPromptFor(t.home.answerPrompts, supaQuestion?.question_type, t.home.placeholder);
  // The question flow (style/answering/voting/results) only ever renders
  // once supaQuestion is set (see the dailyNotConfigured render branch
  // below), so "" here is an unreachable-in-practice placeholder, not a
  // real fallback id.
  const effectiveQuestionId = supaQuestion?.id ?? "";
  // The publication on screen. A question can be published again on a later
  // day and is then answerable again, so "answered" is always per
  // (question, daily_date) — never per question id alone.
  const effectiveDailyDate = supaQuestion?.daily_date ?? null;

  // Phase 6 P0 — daily_question_opened, fired exactly once per distinct
  // question id shown this app session, not once per render. Keyed on
  // the effect's own dependency array rather than placed at each of the
  // several imperative call sites that can set supaQuestion (initial
  // load, advancing to the next of the 3 daily slots, re-entering an
  // already-answered question) — a single effect keyed on the question's
  // id gives exact-once-per-question semantics for free, regardless of
  // which of those paths set it, and fires after the question has
  // actually committed to state (so "opened" means "the content is on
  // screen," not "a fetch started"). Switching language afterward does
  // NOT re-fire this — the dependency array only tracks the id, so a
  // language toggle mid-question is correctly treated as the same
  // "open," not a new one.
  //
  // Phase 9 — must represent a genuine, still-open opportunity, not just
  // "the id changed": enterQuestion() loads an already-answered question
  // straight into "results" (initial resume, or a revisit later), and
  // that used to still fire this event every time, since it only tracked
  // supaQuestion.id. Gated on answeredQuestionIds directly (not the
  // hasAnsweredCurrent derived below, which is declared later in this
  // component) — same source of truth, same formula. A question that's
  // already in answeredQuestionIds when this runs is skipped WITHOUT
  // being added to the ref, so if it's later reset to unanswered (e.g.
  // the admin "Meine Antworten löschen" test flow), a genuinely fresh
  // opportunity can still fire once.
  const firedDailyQuestionOpenedRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const id = supaQuestion?.id;
    if (!id || firedDailyQuestionOpenedRef.current.has(id)) return;
    if (hasAnsweredPublication(answeredQuestionIds, id, supaQuestion?.daily_date)) return;
    firedDailyQuestionOpenedRef.current.add(id);
    void trackEvent("daily_question_opened", {
      question_id: id,
      question_type: supaQuestion?.question_type ?? undefined,
      language: lang,
      // Which of today's 3 admin-confirmed slots this is (0-indexed) —
      // see dailyIndex above; the closest "date/context" available here
      // without querying for daily_date, which isn't part of
      // supaQuestion's fetched shape.
      daily_slot_index: dailyIndex,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supaQuestion?.id, answeredQuestionIds]);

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
  // answeredQuestionIds (persisted across sessions), skip answering
  // entirely and land on results with the question's real answers loaded,
  // instead of letting the same question be answered again. Returns
  // whether it took over the phase, so the caller (mount fetch /
  // handleNextDaily / lang reset) knows whether it still needs to start a
  // fresh answering round itself.
  const enterQuestion = async (questionId: string, dailyDate: string | null | undefined): Promise<boolean> => {
    if (!hasAnsweredPublication(useAuthStore.getState().answeredQuestionIds, questionId, dailyDate)) return false;
    try {
      const rows = await answersApi.getDailyResults(questionId, dailyDate);
      console.log(`[Home] enterQuestion: question_id=${questionId} -> ${rows?.length ?? 0} answers`);
      // The player may have already moved on to a different question by
      // the time this resolves (e.g. tapped through a chain of
      // already-answered daily questions faster than this fetch) — never
      // let a stale fetch for a question that's no longer on screen apply
      // its answers to whatever IS on screen now.
      if (activeQuestionIdRef.current !== questionId) return false;
      const mapped: Answer[] = (rows ?? []).map((r: any) =>
        mapAnswerRow(r, r.user_id != null && r.user_id === useAuthStore.getState().user?.id)
      );
      // No rows found for a question we supposedly already answered —
      // data inconsistency (e.g. the answer was deleted server-side).
      // Fall through to the normal fresh-answering flow rather than
      // stranding the player on an empty results screen they can't get
      // out of.
      if (mapped.length === 0) return false;

      setAnswers(mapped);
      backendLiveRef.current = true;
      submittedAnswerId.current = mapped.find((a) => a.isOwn)?.id ?? null;
      setPhase("results");
      return true;
    } catch {
      return false;
    }
  };

  // "👀 See what others answered" — lets anyone, guest or signed-in, view
  // this question's real answers before writing their own, unlike
  // enterQuestion above which only ever loads them for someone who's
  // ALREADY answered. Lands on "results" — the existing "no other answers
  // yet" empty state (results-phase render) covers a zero-answer question
  // fine. Never touches answeredQuestionIds, XP, streak, or
  // answerHistory — those stay gated behind actually submitting
  // (submitAnswer) and, for the reaction-based win claim, behind actually
  // having answered (maybeClaimReactionWin only ever runs for an
  // ownAnswer, and there's none here).
  const peekAnswers = async (questionId: string, dailyDate: string | null | undefined) => {
    try {
      const rows = await answersApi.getDailyResults(questionId, dailyDate);
      if (activeQuestionIdRef.current !== questionId) return;
      const mapped: Answer[] = (rows ?? []).map((r: any) =>
        mapAnswerRow(r, r.user_id != null && r.user_id === useAuthStore.getState().user?.id)
      );
      setAnswers(mapped);
      backendLiveRef.current = true;
      stopTimer();
      setPhase("results");
    } catch {
      // Best-effort — the answering UI stays exactly as it was if this fails.
    }
  };

  // Block 2B fix — the signed-in account already has its one answer to
  // THIS publication of the question (server says so: draft restore,
  // pre-save check, or the DB index rejecting the insert). Nothing new is saved, no XP: any held
  // or typed draft is dropped and the saved answer + results are shown via
  // the same path as re-entering an answered question (enterQuestion).
  // `notify` explains why instead of a success moment.
  const showExistingDailyAnswer = async (questionId: string, dailyDate: string | null | undefined, notify: boolean) => {
    stopTimer();
    useAuthStore.getState().setPendingAnswerDraft(null);
    draftQuestionIdRef.current = null;
    setInput("");
    addAnsweredQuestionId(publicationKey(questionId, dailyDate));
    if (notify) showAlert("", t.home.alreadyAnsweredMsg);
    await enterQuestion(questionId, dailyDate);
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
  const lastCharLenRef = useRef(0);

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
  // Phase 2: always called with null now that the style picker is gone
  // (nothing ever selects a style to theme around anymore) — settles on
  // useAccentColor's own default (index 3 / empathy purple, tintOpacity
  // 0), matching Colors.accent below. Left in place rather than removed:
  // accentColor/tintBgColor/tintOpacity still drive the ambient tint
  // overlay and shadow-carrying wrappers throughout this screen.
  const { accentColor, tintBgColor, tintOpacity } = useAccentColor(null);
  // Plain (non-Animated) equivalent of accentColor's current target, for the
  // shadow-carrying wrapper Views below — needed because a shadow* prop can
  // never bind to accentColor directly: it's a shared AnimatedNode, and
  // cardBorderAnim's opacity animation elsewhere uses useNativeDriver:true,
  // which force-nativizes that *shared* node, and shadow properties aren't
  // on the native driver's whitelist, so ANY shadowColor: accentColor
  // binding anywhere crashes (RN's "Style property 'shadowColor' is not
  // supported by native animated module"). Constant now that there's no
  // style selection left to theme around.
  const accentColorHex = Colors.accent;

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

  // ── Phase 12 — positive streak toast: the counterpart to the
  // streakBroken modal below, but deliberately a brief toast (same shape
  // as the skip toast above) rather than a second modal — "lightweight"
  // per spec, not competing with streakBroken's full-screen interrupt.
  // Triggered only from submitAnswer's own
  // recordAnswerSubmitted() result (see triggerStreakCelebration) —
  // never from a render/effect, so it can't fire on a re-render.
  const [streakCelebrationVisible, setStreakCelebrationVisible] = useState(false);
  const [streakCelebrationDays, setStreakCelebrationDays] = useState(0);
  const streakCelebrationAnim = useRef(new Animated.Value(0)).current;

  // ── Report (🚩): voting-phase and results answer cards ──────────
  const [reportingId, setReportingId] = useState<string | null>(null);
  const [hiddenAnswerIds, setHiddenAnswerIds] = useState<Set<string>>(new Set());
  // Blocking a commenter (CommentSection's onBlocked) drops every answer
  // by that user from this screen immediately, not just their comments —
  // answers.getForQuestion/getRecent already exclude them on the NEXT
  // fetch (lib/supabase.ts), this is only for what's already rendered.
  const [blockedUserIds, setBlockedUserIds] = useState<Set<string>>(new Set());
  // Blocks/unblocks made anywhere this session apply immediately (lib/blocking.ts).
  const sessionBlockedIds = useBlockStore((s) => s.blockedIds);
  const sessionUnblockedIds = useBlockStore((s) => s.unblockedIds);
  const blockSession = { blockedIds: sessionBlockedIds, unblockedIds: sessionUnblockedIds };
  // ⋯ menu on an answer card: Report, plus Block user for an account author.
  const answerMenuItems = (ans: Answer): ActionMenuItem[] => [
    { key: "report", label: `🚩 ${t.safety.reportAction}`, onPress: () => setReportingId(ans.id) },
    ...(canBlockUser(currentUser?.id, ans.userId)
      ? [{
          key: "block",
          label: `🚫 ${t.safety.blockUserBtn}`,
          destructive: true,
          onPress: () => confirmAndBlockUser({
            userId: ans.userId!,
            username: ans.username,
            t,
            onBlocked: (uid) => setBlockedUserIds((prev) => new Set(prev).add(uid)),
          }),
        }]
      : []),
  ];

  // ── Notification pre-prompt: shown once, right after the player's
  // first-ever answer (see maybeShowNotificationPrompt below).
  const [showNotificationPrompt, setShowNotificationPrompt] = useState(false);
  const [notifBusy, setNotifBusy] = useState(false);
  // P1.10 — streak-broken and the notification pre-prompt are both
  // full-screen modalScrim overlays with no priority relationship: the
  // streak-broken effect below can flip its state true up to 1200ms after
  // mount, while maybeShowReEnablePrompt (also mount-time, network-timed)
  // can flip this one true at any point — either order is possible, and
  // with no gate they can render stacked. streakBrokenGateRef goes true as
  // soon as we know the streak-broken modal WILL show (not just once it's
  // actually visible, closing the 1200ms gap too) and stays true until its
  // CTA is dismissed. requestNotificationPrompt below is the only path
  // allowed to set showNotificationPrompt true — while the gate is up it
  // queues instead, and the streak-broken CTA drains the queue on dismiss.
  const streakBrokenGateRef = useRef(false);
  const notificationPromptQueuedRef = useRef(false);
  const requestNotificationPrompt = () => {
    if (streakBrokenGateRef.current) { notificationPromptQueuedRef.current = true; return; }
    setShowNotificationPrompt(true);
  };

  const isRtl    = lang === "AR";
  // Block 2B — today's flow is finished (last question's results, or the
  // last question skipped): drives the single next action + where the
  // end-of-day extras render.
  const isDayDone = !dailyNotConfigured && (dailySkippedDone || (phase === "results" && !hasMoreDaily));
  // Secondary zone fold: null = automatic (folded while answering, open
  // otherwise); a tap on the toggle pins it until the app restarts.
  const [communityExpanded, setCommunityExpanded] = useState<boolean | null>(null);
  // isDayDone: skipping the last question leaves phase on "answering".
  const showCommunity = communityExpanded ?? (phase !== "answering" || dailyNotConfigured || isDayDone);
  // Most-reacted answer over the whole fetched window (getDailyResults —
  // newest DAILY_RESULTS_WINDOW daily answers), ties to the newest. See
  // lib/dailyResults.ts.
  const winner   = rankByReactions(answers)[0];
  // Results-list bar scale (Block 2B): the most-reacted answer fills it.
  const maxReactionCount = winner?.reactionCount ?? 0;
  const isUrgent = timeLeft <= 10 && timeLeft > 0;
  // Near-miss: how many reactions the player's own (non-winning) answer
  // fell short by — null when there's no own answer yet, or it won
  // outright. Purely a display number now (maybeClaimReactionWin, not
  // this, decides the actual XP-earning "win").
  const ownAnswer = answers.find((a) => a.isOwn);
  const nearMissMargin = ownAnswer && winner && winner.id !== ownAnswer.id
    ? winner.reactionCount - ownAnswer.reactionCount
    : null;

  const ownAnswerId = ownAnswer?.id;

  // first_answer_payoff_viewed — fires while SocialPayoffCard is on screen
  // for the persisted first answer (results phase; firstAnswerId is only set
  // once the row exists). It means "the author saw the payoff", not "others
  // saw the answer" — see lib/firstAnswer.ts. Deduped there.
  const otherRealAnswersCount = answers.filter((a) => !a.isOwn && isRealAnswerId(a.id)).length;
  useEffect(() => {
    const uid = currentUser?.id;
    if (phase !== "results" || !uid || !firstAnswerId || ownAnswerId !== firstAnswerId) return;
    void maybeReportPayoffViewed(uid, firstAnswerId, otherRealAnswersCount);
    // otherRealAnswersCount deliberately not a dependency: the event is
    // once-only, the count is just context at the moment it fires.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, currentUser?.id, firstAnswerId, ownAnswerId]);

  // True once THIS exact question has a real submitted answer by the
  // current user (device-local, mirrors the server truth enforced by
  // daily_answers_require_account.sql / vote_requires_answer.sql). The
  // ONLY thing that gates voting — reading, reacting, and commenting on
  // the voting/results phases stay open regardless of this. See
  // peekAnswers (lets anyone reach voting/results without answering) and
  // handleVote's guard below.
  const hasAnsweredCurrent = hasAnsweredPublication(answeredQuestionIds, effectiveQuestionId, effectiveDailyDate);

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

  // Single source of truth for "the end-of-day share-all flow is ready" —
  // used to gate both the "📤 Alle teilen" button (below) and the
  // DailySummaryShareCard/ViewShot mount further down. QA fix
  // (2026-09-22): these two used to be checked separately and had drifted
  // — the button's own condition was missing the `dailyQuestions.length >
  // 0` guard the card mount already had. dailyQuestions is `[]` while
  // still loading and on a failed fetch (see fetchDailyQuestions' catch
  // block and its "not confirmed today" branch), and `[].length ===
  // [].length` is vacuously true, so the button could render with no
  // offscreen card mounted to capture. Tapping it then hit `ref.current?.
  // capture?.()` -> `undefined`, which `Promise.race` resolves to
  // immediately (not a rejection), so captureAndShare's own `if (!uri)
  // throw` fired right away — from the user's side, the button just did
  // nothing (or shared a near-empty text fallback, since
  // dailySummaryItems was also empty in that same state).
  const canShareAll = !hasMoreDaily && dailyQuestions.length > 0
    && dailySummaryItems.length === dailyQuestions.length;

  // ── Sync refs to avoid stale closures in timer callback ───────
  useEffect(() => { inputRef.current = input; }, [input]);

  // ── Streak check: once per app open, not per lang switch ──────
  // P1.8 — checkStreakOnOpen() itself is untouched; only WHEN the already-
  // computed result gets shown changed. Previously this flipped the modal
  // visible synchronously on mount, before the hero staging sequence below
  // had drawn anything — a returning player's very first paint was a
  // full-screen "you broke your streak" interrupt, ahead of the Daily
  // Question it's supposed to lead back to. Deferred past that sequence's
  // own ~1050ms settle time (see its comment) so the question card gets
  // its moment first; the streak result is unchanged; a player who broke
  // their streak still sees it, just after the product's actual first
  // goal has had a chance to register.
  useEffect(() => {
    if (!checkStreakOnOpen().broken) return;
    streakBrokenGateRef.current = true;
    const timeout = setTimeout(() => setStreakBrokenVisible(true), 1200);
    return () => clearTimeout(timeout);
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
          const firstUnanswered = dailyRows.findIndex((r) => !hasAnsweredPublication(answeredIds, r.id, r.daily_date));
          const startIndex = firstUnanswered === -1 ? dailyRows.length - 1 : firstUnanswered;
          setDailyQuestions(dailyRows);
          setDailyIndex(startIndex);
          setSupaQuestion(dailyRows[startIndex]);
          await enterQuestion(dailyRows[startIndex].id, dailyRows[startIndex].daily_date);
          // enterQuestion only takes over the phase for an
          // already-answered question (lands on "results"); for a fresh
          // one it returns false and leaves phase at its "answering"
          // default, timer not yet started — startTimer() now fires from
          // the input's onChangeText, on the player's first keystroke.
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
              if (i === startIndex || !hasAnsweredPublication(answeredIds, r.id, r.daily_date) || !r.daily_date) return;
              // This publication only (a re-published question has one answer
              // per day; party answers to the same question are excluded).
              answersApi.getOwnDailyAnswer(r.id, userId, r.daily_date)
                .then((row) => {
                  if (isCancelled() || !row) return;
                  setDailyAnswers((prev) => (
                    prev[r.id] ? prev : { ...prev, [r.id]: { answerText: row.text, style: row.style as Style | null } }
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

  // ── Load today's reaction mix for the world-mood bar ──────────
  // Phase 2: reads received reactions on today's answers instead of
  // self-selected style (get_today_reaction_stats — see
  // supabase/sql/reaction_worldmood_and_winner.sql) — daily_stats'
  // per-style buckets stopped growing once new answers save style = null
  // (reaction_companion_migration.sql). Null on failure or no reactions
  // yet hides the bar entirely (see the {worldStats && <WorldEmotionBar>}
  // render below) rather than showing a hollow all-zero one.
  useEffect(() => {
    if (phase !== "results") return;
    let cancelled = false;
    (async () => {
      let derived: Record<Style, number> | null = null;
      try {
        const row = supaQuestion ? await statsApi.getTodayReactionStats() : null;
        if (row && row.total_reactions > 0) {
          const total = row.total_reactions;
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
      setWorldStats(derived);
    })();
    return () => { cancelled = true; };
  }, [phase]);

  // ── Refresh real answers/reactions on entering results ─────────
  // The right-after-submit fetch in syncAnswerToBackend only sees the
  // answers/reactions that existed at that instant — other real players
  // may have answered or reacted since. Re-fetch the daily window once results
  // is reached (and on every later revisit — see the bug-fix note below)
  // so results reflect everyone, not a stale snapshot. Guarded to
  // backendLiveRef so this never touches the local mock/seed flow, and
  // only replaces state on a non-empty result. Also where the
  // reaction-based win claim is checked (maybeClaimReactionWin) — this is
  // "results load," in exactly the sense that decision needed: fires
  // once right after answering (reactions are ~0 for everyone, so it
  // never wins yet) and again on every subsequent revisit, whenever that
  // happens to be.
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
    const dailyDate = effectiveDailyDate;
    let cancelled = false;
    (async () => {
      try {
        const rows = await answersApi.getDailyResults(questionId, dailyDate);
        console.log(`[Home] results refetch: question_id=${questionId} -> ${rows?.length ?? 0} answers`);
        if (cancelled || activeQuestionIdRef.current !== questionId || !rows || rows.length === 0) return;
        const mapped: Answer[] = rows.map((r: any) => mapAnswerRow(r, r.id === submittedAnswerId.current));
        // Own answer may have fallen outside the fetched window (newest N) —
        // keep it visible rather than letting the player lose sight of
        // their own submission, same merge shape as syncAnswerToBackend.
        if (mapped.some((a) => a.isOwn)) {
          setAnswers(mapped);
        } else {
          setAnswers((prev) => {
            const own = prev.find((a) => a.isOwn);
            return own ? [own, ...mapped] : mapped;
          });
        }
        maybeClaimReactionWin(mapped);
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
      if (isFollowing) {
        await social.unfollowUser(userId);
      } else {
        await followUserTracked(userId, "daily_results");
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

  // ── Pull-to-refresh: re-fetches "Antwort des Tages", the world-pulse
  // teaser count, and this screen's companion — always safe regardless of
  // phase. The daily-questions resume flow (fetchDailyQuestions) is only
  // re-run outside style/answering: re-deriving it mid-answer could yank
  // the question out from under a typed-but-unsubmitted answer and reset
  // the timer. SubmitQuestionPrompt self-fetches on focus and exposes no
  // refetch of its own, so refreshKey force-remounts it instead.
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

  // Re-fetches the user's row and reconciles useProgressStore with it —
  // shared by syncXPToBackend below (after award_xp_event('answer')) and
  // maybeClaimReactionWin (after claim_reaction_win's internal
  // award_xp_event('win')), both of which need the same "pull the
  // server's authoritative xp/level/streak back down" step once an XP
  // event has landed server-side.
  const reconcileProgressFromServer = async () => {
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
    return fresh;
  };

  // ── Best-effort sync to Supabase — local UI never waits on this ──
  // The RPC's own award_xp_event (see
  // supabase/sql/award_xp_event_consolidated.sql) is the actual source of
  // truth for the amount awarded, and can round/cap differently than the
  // local addXP(10) optimistic update, so reconcileProgressFromServer is
  // what keeps the device store from drifting out of sync with
  // users.xp/level/streak_days. Only "answer" left once voting (and its
  // 'vote'/'win' events) was removed from the daily flow — 'win' now goes
  // through maybeClaimReactionWin instead, which awards server-side as
  // part of the same claim_reaction_win call rather than a separate RPC.
  //
  // Takes the real, persisted answers.id — award_xp_event('answer', ...)
  // now requires it server-side and verifies a matching row exists for
  // this caller (C-2 fix, supabase/sql/award_xp_event_consolidated.sql),
  // closing the gap where XP could be awarded even when the answer
  // insert had failed. Only ever called from syncAnswerToBackend's own
  // success path below (never independently), so this ordering is
  // guaranteed, not just conventional — but the server check is what
  // actually enforces it either way.
  const syncXPToBackend = async (answerId: string) => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      await auth.awardXP("answer", answerId);
      await reconcileProgressFromServer();
    } catch {
      // Local useProgressStore already reflects the XP; server sync is best-effort.
    }
  };

  // Reaction-based winner claim (Phase 2 — see
  // supabase/sql/reaction_worldmood_and_winner.sql) — the replacement for
  // handleVote's old +100 XP "you won this round" bonus, now that nothing
  // sets votes for daily answers anymore. Called from the results-refetch
  // effect above every time results loads/reloads for a question the
  // player has answered. Cheap client-side pre-check (own reaction count
  // strictly beats every other fetched answer's) before ever calling the
  // server — claim_reaction_win is itself idempotent and authoritative
  // (answers.is_winner), so this pre-check only avoids a pointless round
  // trip on the vastly more common "not winning (yet)" case, it's not
  // what makes this safe to call repeatedly.
  const maybeClaimReactionWin = async (list: Answer[]) => {
    const own = list.find((a) => a.isOwn);
    if (!own || !isRealAnswerId(own.id)) return;
    const others = list.filter((a) => a.id !== own.id);
    if (others.length === 0) return;
    const maxOtherReactions = Math.max(...others.map((a) => a.reactionCount));
    if (own.reactionCount <= maxOtherReactions) return;
    try {
      const won = await answersApi.claimReactionWin(own.id);
      if (!won) return;
      await reconcileProgressFromServer();
      safeNotification(Haptics.NotificationFeedbackType.Success);
      playSound("win");
      // Profile (where the companion lives) may not be mounted right now
      // — this durable flag is what lets the 'win' reaction still fire
      // next time the player opens it, same as handleVote used to do.
      setPendingWin(true);
    } catch {
      // Best-effort — server is authoritative and idempotent; a later
      // results view retries this on its own.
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

  // Submits the just-created local answer to the real `answers` table —
  // always, regardless of whether the on-screen question is today's real
  // daily question or a hardcoded/local one (see effectiveQuestionId above)
  // — so real users' answers always land in Supabase and show up in
  // results/feed. On success, swaps in the 5 most recent real answers for
  // this question excluding this one. Any failure at any step leaves the
  // local mock answers/flow completely untouched.
  const submittedAnswerId = useRef<string | null>(null);
  // P1.10 — synchronous re-entrancy guard for submitAnswer, the only path
  // that publishes an answer (since Block 2B the timer no longer submits —
  // handleTimeUp also reads this lock to stay quiet once a send started).
  // Without it, a fast double-tap on Submit (two onPress calls landing
  // before React commits the re-render that disables/hides the button)
  // runs the full submit body twice for one answer. A ref is checked/set
  // synchronously in the same tick, unlike state — closures from either
  // call still see the same pre-render values, so only a ref actually
  // blocks the second call. Reset alongside submittedAnswerId.current at
  // every point a fresh round starts.
  const submitLockRef = useRef(false);
  // Phase 9 — split into a real persistence step (the insert itself) and a
  // best-effort follow-up (refreshing "recent others"), where only the
  // first is a genuine save failure. The two used to share one try/catch,
  // which meant a failure in the follow-up fetch alone (the insert had
  // already succeeded) was indistinguishable from the insert itself
  // failing — it reset backendLiveRef to false and ran the recordStyle
  // fallback meant only for "the row never landed," double-counting
  // daily_stats for an answer that actually did save. Guests can no
  // longer reach this call at all (submitAnswer blocks
  // them before this fires), so a failure here is a genuine authenticated-
  // user save failure (network/server), not the account-required case.
  const syncAnswerToBackend = async (localAnswer: Answer, afterTimerExpired: boolean, historyDate: string) => {
    const questionId = effectiveQuestionId;
    // The publication this answer belongs to — sent along and validated by
    // the server (daily_answer_publication.sql).
    const dailyDate = effectiveDailyDate;
    // Captured now, with the round's own question — the save below can
    // resolve after the player already moved on.
    const funnelCtx = dailyFunnelContext();
    let real: { id: string } | null = null;
    try {
      real = await answersApi.submit({
        question_id: questionId,
        text: localAnswer.text,
        // Always null now — there's no style picker left to have chosen
        // one (companions read received reactions instead, see
        // supabase/sql/reaction_companion_migration.sql). localAnswer.style
        // is null too (see submitAnswer), so this is really
        // just localAnswer.style spelled out explicitly.
        style: null,
        language: lang.toLowerCase() as Enums<"language_code">,
        daily_date: dailyDate,
      });
    } catch (err) {
      console.error("[Home] answer persistence failed:", err);
      backendLiveRef.current = false;
      // Block 2B fix — the one-answer-per-publication index rejected this
      // insert: the account already answered this publication (another
      // device, or a race past the pre-save check). Nothing was saved and
      // the server paid no XP (award_xp_event('answer') needs a persisted
      // row) and recorded no stats (record_answer_stats only runs after a
      // successful save, below). Undo the optimistic local round: XP/level/
      // streak back to server truth, drop the local copy and its history
      // entry, show the saved answer. No daily_stats fallback either — the
      // existing answer already counted.
      if (isDuplicateDailyAnswerError(err)) {
        setXpShown(false);
        useAuthStore.getState().removeAnswerFromHistory(historyDate);
        void reconcileProgressFromServer().catch(() => {});
        if (activeQuestionIdRef.current === questionId) {
          setAnswers((prev) => prev.filter((a) => a.id !== localAnswer.id));
          void enterQuestion(questionId, dailyDate);
        }
        showAlert("", t.home.alreadyAnsweredMsg);
        return;
      }
      // The server rejected the publication day (not a publication of this
      // question inside the answer window — e.g. the screen stayed open for
      // over a week). Certainly nothing saved: no stats, no fallback.
      if (isInvalidDailyDateError(err)) {
        useAuthStore.getState().removeAnswerFromHistory(historyDate);
        void reconcileProgressFromServer().catch(() => {});
        showAlert("", t.home.answerSaveFailedMsg);
        return;
      }
      // Rejected by a UGC safety rule (content filter / suspended account —
      // lib/ugcErrors.ts): say why, and don't count it in daily_stats below.
      const safetyMsg = ugcErrorMessage(err, t.safety);
      if (safetyMsg) {
        showAlert("", safetyMsg);
        return;
      }
      // Never surface the raw error — the player only needs to know their
      // answer didn't save, not why. The local "results" round they're
      // already looking at stays as-is (see the known-limitations note in
      // this task's report); this alert is the failure signal that used
      // to not exist at all.
      showAlert("", t.home.answerSaveFailedMsg);
      // Unknown failure (network/server): keep the earlier behaviour of
      // still recording the round's streak/total server-side (local
      // progress already reflects it).
      syncStatsToBackend();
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
      return;
    }

    submittedAnswerId.current = real.id;
    backendLiveRef.current = true;
    // users.streak_days/total_answers (record_answer_stats) — only now that
    // the row exists, so a rejected duplicate never counts (moved here from
    // submitAnswer, which used to call it before the insert result).
    // Kept as a promise: the XP sync below ends in reconcileProgressFromServer
    // (setFromDB overwrites local streak/total), so it must only start once
    // these stats are written, or it could read the pre-answer streak back.
    const statsDone = syncStatsToBackend();
    // daily_answer_submitted — only once the row really exists (see
    // lib/dailyFunnel.ts). One persist per round (submitLockRef), so no
    // extra dedupe needed.
    trackDailyAnswerSubmitted(funnelCtx, { answerId: real.id, length: localAnswer.text.length, afterTimerExpired });
    // First-answer milestone (analytics + payoff card visibility). Before the
    // stale-question guard below on purpose: the milestone is about the
    // persisted row, not about what's on screen. Never throws.
    const persistedUserId = useAuthStore.getState().user?.id;
    if (persistedUserId) {
      const persistedId = real.id;
      void recordAnswerPersisted(persistedUserId, persistedId, "heute", {
        question_id: questionId,
        language: lang,
      }).then((first) => { if (first) setFirstAnswerId(persistedId); });
    }
    // Only fired once the answers row above is confirmed persisted — see
    // syncXPToBackend's own comment and the C-2 fix in
    // supabase/sql/award_xp_event_consolidated.sql. Not awaited, same
    // best-effort fire-and-forget style as everything else in this
    // function; award_xp_event verifies the row server-side regardless.
    // Chained after the stats write (see statsDone above).
    const persistedAnswerId = real.id;
    void statsDone.then(() => syncXPToBackend(persistedAnswerId));
    // This whole function is fire-and-forget from submitAnswer
    // (not awaited by the phase-transition code), so by the time either
    // network round-trip below resolves, a fast player may have already
    // voted, reached results, and advanced to the NEXT daily question —
    // never let that stale data land on top of the new question's answers.
    if (activeQuestionIdRef.current !== questionId) return;
    setAnswers((prev) => prev.map((a) => (a.id === localAnswer.id ? { ...a, id: real!.id } : a)));

    try {
      const recent = await answersApi.getRecent(questionId, real.id, 5, dailyDate);
      console.log(`[Home] syncAnswerToBackend: question_id=${questionId} -> ${recent?.length ?? 0} recent answers`);
      if (activeQuestionIdRef.current !== questionId) return;
      const others: Answer[] = (recent ?? []).map((r: any) => mapAnswerRow(r, false));
      // Only swap in the real list once there's at least one other real
      // answer alongside the player's own — being first to answer a
      // freshly-published daily question otherwise leaves just the
      // disabled "own" card on screen, with the results-phase "no other
      // answers yet" empty state covering that case. The results-phase
      // refetch still picks up real data afterward regardless.
      if (others.length > 0) {
        setAnswers((prev) => {
          const own = prev.find((a) => a.id === real!.id);
          return own ? [own, ...others] : others;
        });
      }
    } catch {
      // Best-effort — the answer itself already saved (submittedAnswerId/
      // backendLiveRef above are already set); only this "recent others"
      // refresh failed. The results-phase refetch effect picks up real
      // data on its own regardless.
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

  // Catch-up level-up: pendingEvolution is set by the store's setFromDB
  // whenever a server sync finds a higher level than this device knew — a
  // level gained outside this screen's own addXP path (Party win, daily
  // win, reaction XP, another device), which used to go uncelebrated.
  // Plays the same "Level N!" moment once Heute is actually on screen.
  // Short delay so it doesn't fire into the first frames of a cold start,
  // and held back while the streak-broken modal is pending/showing — its
  // dismiss flips streakBrokenVisible, which re-runs this effect.
  const isFocused = useIsFocused();
  const pendingLevelUp = useProgressStore((s) => s.pendingEvolution);
  useEffect(() => {
    if (!pendingLevelUp || !isFocused || streakBrokenVisible) return;
    const timer = setTimeout(() => {
      if (streakBrokenGateRef.current) return;
      const { level: currentLevel, setPendingEvolution } = useProgressStore.getState();
      setPendingEvolution(false);
      triggerLevelUp(currentLevel);
    }, 800);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingLevelUp, isFocused, streakBrokenVisible]);

  // first_answer_reaction_seen (lib/firstAnswer.ts) — only when the author
  // actually SEES a reaction count: the "Deine Antwort" card (which shows
  // the own count in words, "❤️ N Reaktionen" — their own ReactionBar
  // renders nothing) must be at least half inside the ScrollView's visible
  // area for at least 500 ms, while Heute is focused, results are showing
  // and the own answer is persisted and has reactions. Rendering the card
  // is NOT enough (it can sit below the fold). Same thresholds as the
  // Notifications FlatList (lib/visibility.ts). A plain ScrollView has no
  // viewabilityConfig, so the card and the ScrollView are both measured
  // with measureInWindow (same coordinate space) on scroll, on layout and
  // whenever the eligibility below changes. A failed/zero measurement
  // counts as not visible. Once-only + first-answer-only dedupe stays in
  // maybeReportFirstReaction.
  const ownIsShownWithReactions = !!ownAnswer && ownAnswer.reactionCount > 0;
  const seenOwnId = ownIsShownWithReactions ? ownAnswer.id : null;
  const seenOwnCount = ownIsShownWithReactions ? ownAnswer.reactionCount : 0;
  const scrollViewportRef = useRef<View>(null);
  const ownAnswerCardRef = useRef<View>(null);
  const reactionSeenTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Latest eligibility, read from measurement callbacks (which outlive the
  // render that scheduled them).
  const reactionSeenTargetRef = useRef<{ uid: string; answerId: string; count: number } | null>(null);
  reactionSeenTargetRef.current =
    isFocused && phase === "results" && currentUser?.id && seenOwnId && isRealAnswerId(seenOwnId)
      ? { uid: currentUser.id, answerId: seenOwnId, count: seenOwnCount }
      : null;

  const measureOwnCardVisible = (onResult: (visible: boolean) => void) => {
    const card = ownAnswerCardRef.current;
    const scroll = scrollViewportRef.current;
    if (!card || !scroll) { onResult(false); return; }
    scroll.measureInWindow((_sx, sy, _sw, sh) => {
      card.measureInWindow((_cx, cy, _cw, ch) => {
        onResult(isSufficientlyVisible({ y: cy, height: ch }, { y: sy, height: sh }));
      });
    });
  };

  const clearReactionSeenTimer = () => {
    if (reactionSeenTimerRef.current) clearTimeout(reactionSeenTimerRef.current);
    reactionSeenTimerRef.current = null;
  };

  // Visible now -> start the 500 ms dwell; at its end, measure again and
  // report only if still eligible AND still visible. Not visible -> cancel.
  const checkOwnCardReactionSeen = () => {
    if (!reactionSeenTargetRef.current) { clearReactionSeenTimer(); return; }
    measureOwnCardVisible((visible) => {
      if (!visible || !reactionSeenTargetRef.current) { clearReactionSeenTimer(); return; }
      if (reactionSeenTimerRef.current) return; // dwell already running
      reactionSeenTimerRef.current = setTimeout(() => {
        reactionSeenTimerRef.current = null;
        measureOwnCardVisible((stillVisible) => {
          const target = reactionSeenTargetRef.current;
          if (!stillVisible || !target) return;
          void maybeReportFirstReaction(target.uid, target.answerId, target.count, "heute_own_answer_card");
        });
      }, REACTION_SEEN_MIN_VIEW_MS);
    });
  };

  useEffect(() => {
    checkOwnCardReactionSeen();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFocused, phase, currentUser?.id, seenOwnId, seenOwnCount]);
  useEffect(() => () => clearReactionSeenTimer(), []);

  // Phase 12 — positive streak toast. Same in/hold/out shape as
  // triggerAnswerReaction's win-reaction overlay above (200ms in, 1500ms
  // hold, 300ms out — "brief celebratory moment, ~2s total"), reused here
  // rather than inventing new timing. submitAnswer
  // is the only caller, and only when
  // recordAnswerSubmitted()'s own return value confirms a genuine
  // extension — see that call site for the exact condition.
  const triggerStreakCelebration = (days: number) => {
    safeImpact(Haptics.ImpactFeedbackStyle.Light);
    setStreakCelebrationDays(days);
    setStreakCelebrationVisible(true);
    streakCelebrationAnim.setValue(0);
    Animated.sequence([
      Animated.timing(streakCelebrationAnim, { toValue: 1, duration: 200, useNativeDriver: true }),
      Animated.delay(1500),
      Animated.timing(streakCelebrationAnim, { toValue: 0, duration: 300, useNativeDriver: true }),
    ]).start(() => setStreakCelebrationVisible(false));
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
    if (input.length === ANSWER_MAX_LENGTH && lastCharLenRef.current < ANSWER_MAX_LENGTH) {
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

  // Same proportions as the old 80-char cap (amber at 75%, red at 93.75%),
  // rescaled to 150.
  const charCountColor =
    input.length >= 140 ? Colors.red :
    input.length >= 110 ? Colors.amber :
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
    if (timerRef.current) clearInterval(timerRef.current);
    timeLeftRef.current = ANSWER_TIME;
    setTimeLeft(ANSWER_TIME);
    progressAnim.setValue(1);
    urgencyAnim.setValue(0);
    Animated.timing(progressAnim, {
      toValue: 0,
      duration: ANSWER_TIME * 1000,
      useNativeDriver: false,
    }).start();
    // The round this interval belongs to — handleTimeUp ignores itself if a
    // fresh round (next question, lang switch, answer-now) started since.
    const round = funnelRoundRef.current;
    timerRef.current = setInterval(() => {
      const tick = tickTimer(timeLeftRef.current);
      timeLeftRef.current = tick.next;
      setTimeLeft(tick.next);
      if (tick.warn) { safeImpact(Haptics.ImpactFeedbackStyle.Light); playSound("tick"); }
      if (tick.expired) {
        if (timerRef.current) clearInterval(timerRef.current);
        timerRef.current = null;
        handleTimeUp(round);
      }
    }, 1000);
  };

  const stopTimer = () => {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
    progressAnim.stopAnimation();
    stopLoops();
    Animated.timing(edgeGlowOpacity, { toValue: 0, duration: 300, useNativeDriver: true }).start();
  };

  // ── Input: keystrokes and starter chips share this path ───────
  // First non-empty input for this question starts the clock —
  // timerStarted latches true and never fires again, so clearing back to
  // empty and retyping doesn't restart it (and after expiry the draft can
  // be edited freely without a new countdown).
  const handleInputChange = (text: string) => {
    const next = text.slice(0, ANSWER_MAX_LENGTH);
    draftQuestionIdRef.current = effectiveQuestionId;
    if (!timerStarted && next.length > 0) {
      setTimerStarted(true);
      startTimer();
    }
    if (next.length > 0) {
      // Once per round — guarded inside (lib/dailyFunnel.ts).
      trackDailyAnswerStarted(funnelRoundRef.current, dailyFunnelContext(), !currentUser);
    }
    setInput(next);
  };

  // ── TIME UP: flash, then keep the draft ───────────────────────
  // Block 2B fairness rule (lib/dailyTimer.ts): expiry NEVER publishes —
  // not an empty answer, not a half-written one, not for guests and not
  // for accounts. The typed text stays in the input, the phase stays
  // "answering", and the player sends it with an explicit tap
  // (submitAnswer — the only publish path, which also holds the signup
  // gate + draft preservation and the submitLockRef). That also removes the
  // old timer-vs-tap double-submit race at its root: the timer no longer
  // submits at all.
  //
  // `round` is the funnel round the interval was started in. The flash
  // below runs ~400 ms; if a fresh round started meanwhile (next question,
  // language switch, "answer now") or the answer was already sent, this
  // callback is stale and does nothing.
  const handleTimeUp = (round: DailyFunnelRound) => {
    stopLoops();
    progressAnim.stopAnimation();
    Animated.timing(edgeGlowOpacity, { toValue: 0, duration: 300, useNativeDriver: true }).start();
    Animated.sequence([
      Animated.timing(flashAnim, { toValue: 0.15, duration: 200, useNativeDriver: true }),
      Animated.timing(flashAnim, { toValue: 0,    duration: 200, useNativeDriver: true }),
    ]).start(() => {
      if (funnelRoundRef.current !== round || submitLockRef.current) return;
      const outcome = timerExpiryOutcome(inputRef.current, !useAuthStore.getState().user);
      // Once per round — guarded inside (lib/dailyFunnel.ts).
      trackDailyAnswerTimerExpired(round, dailyFunnelContext(), {
        empty: outcome.empty,
        isGuest: outcome.isGuest,
      });
      timerExpiredRef.current = true;
      setTimerExpired(true);
    });
  };

  useEffect(() => () => stopTimer(), []);

  // ── Reset when global lang changes ────────────────────────────
  useEffect(() => {
    stopTimer();
    setPhase("answering");
    setInput("");
    setTimeLeft(ANSWER_TIME);
    setTimerStarted(false);
    funnelRoundRef.current = newDailyFunnelRound();
    resetTimerExpiry();
    setXpShown(false);
    setXpGained(0);
    setAnswers([]);
    backendLiveRef.current = false;
    submittedAnswerId.current = null;
    submitLockRef.current = false;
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
    // The default reset above always lands on a fresh "answering" — if
    // this question was already answered, enterQuestion takes over the
    // phase itself (lands on "results" with real answers loaded) instead
    // (otherwise a lang toggle would let the same question be answered
    // again, undoing the whole point of answeredQuestionIds). Timer no
    // longer starts here either way — it waits for the player's first
    // keystroke (see the input's onChangeText).
    enterQuestion(effectiveQuestionId, effectiveDailyDate);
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

  // Shows the "🌍 Willst du erinnert werden..." pre-prompt exactly once
  // per account/device, right after the player's first-ever answer (not
  // first-of-the-day) — "they've experienced the value" before being
  // asked. Marks hasPromptedNotifications the instant it's shown, not on
  // whichever button they eventually tap, so it can never show twice.
  const maybeShowNotificationPrompt = (wasFirstEverAnswer: boolean) => {
    if (!wasFirstEverAnswer) return;
    if (useNotificationStore.getState().hasPromptedNotifications) return;
    useNotificationStore.getState().setHasPromptedNotifications(true);
    requestNotificationPrompt();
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
    if (await shouldShowReEnablePrompt(totalAnswers)) requestNotificationPrompt();
  };

  // ── Submit ────────────────────────────────────────────────────
  // Requires an account for daily/solo answers (room_id IS NULL — see
  // daily_answers_require_account.sql; party-room answers still allow
  // guests, untouched). The question stays visible to anyone — this is
  // only enforced at the moment of tapping send, not a wall in front of
  // the screen. Typed text survives the trip to sign-up via
  // useAuthStore.pendingAnswerDraft, restored by the effect below once
  // currentUser is set and matches this same question. Normally a guest
  // already saw maybeShowSignupNudge's earlier, friendlier prompt at
  // input-focus time; this is the unauthenticated safety net for the
  // rare case they reach send without ever triggering it.
  const submitAnswer = async () => {
    if (!input.trim()) return;
    if (!currentUser) {
      useAuthStore.getState().setPendingAnswerDraft({
        questionId: effectiveQuestionId,
        dailyDate: effectiveDailyDate,
        text: input,
        style: null,
      });
      void trackEvent("daily_answer_blocked_signup", {
        question_id: effectiveQuestionId,
        question_type: supaQuestion?.question_type ?? undefined,
        language: lang,
        block_reason: "explicit_submit",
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
    if (!canSubmitAnswer(input, submitLockRef.current)) return;
    submitLockRef.current = true;
    stopTimer();
    // Content filter BEFORE the local commit below (XP/streak/history are
    // applied locally ahead of the fire-and-forget insert) — a rejected
    // answer must never count. The player stays on the question with their
    // text to edit; the timer stays stopped. The server trigger stays the
    // actual enforcement (answer_content_filter.sql).
    if (!(await answersApi.isTextAllowed(input.trim()))) {
      submitLockRef.current = false;
      showAlert("", t.safety.disallowedContentMsg);
      return;
    }
    // Block 2B fix — one daily answer per account (lib/dailyAnswerGuard.ts):
    // ask the server right before the local commit below (XP/streak/history
    // are applied optimistically). Already answered -> no second save, no
    // XP, show the saved answer instead; the lock stays set for this round.
    // Checked per publication: the same question published again on a
    // later day is a new question to answer. A failed check (or no known
    // publication day) doesn't block sending — the DB index
    // (daily_answer_publication.sql) still rejects a real duplicate,
    // handled in syncAnswerToBackend.
    const questionIdAtSend = effectiveQuestionId;
    const dailyDateAtSend = effectiveDailyDate;
    let alreadyAnswered = false;
    if (dailyDateAtSend) {
      try {
        alreadyAnswered = !!(await answersApi.getOwnDailyAnswer(questionIdAtSend, currentUser.id, dailyDateAtSend));
      } catch {
        alreadyAnswered = false;
      }
    }
    if (activeQuestionIdRef.current !== questionIdAtSend) { submitLockRef.current = false; return; }
    if (alreadyAnswered) {
      await showExistingDailyAnswer(questionIdAtSend, dailyDateAtSend, true);
      return;
    }
    safeImpact(Haptics.ImpactFeedbackStyle.Medium);
    playSound("submit");
    const wasFirstEverAnswer = useAuthStore.getState().answerHistory.length === 0;
    const newAnswer: Answer = {
      id: `local-${Date.now()}`,
      text: input.trim(),
      style: null,
      reactionCount: 0,
      isOwn: true,
    };
    setAnswers((prev) => [newAnswer, ...prev]);
    setInput("");
    setPhase("results");
    const xpResult = addXP(10);
    const streakResult = recordAnswerSubmitted();
    // Kept so a server-side duplicate rejection can take this entry back.
    const historyDate = new Date().toISOString();
    addAnswerToHistory({
      question: questionText,
      answer: newAnswer.text,
      style: newAnswer.style,
      xp: 10,
      date: historyDate,
      won: false,
    });
    addAnsweredQuestionId(publicationKey(effectiveQuestionId, effectiveDailyDate));
    animateXP(xpResult.xpGained);
    if (xpResult.leveledUp) triggerLevelUp(xpResult.newLevel);
    // Phase 12 — changed:true means this genuinely moved streakDays today
    // (not a 2nd/3rd daily question already accounted for); days>=2 is what
    // actually confirms an extension rather than a fresh day-1 restart
    // (see recordAnswerSubmitted, store/index.ts).
    if (streakResult.changed && streakResult.days >= 2) triggerStreakCelebration(streakResult.days);
    // syncXPToBackend and syncStatsToBackend are not called from here — both
    // fire from inside syncAnswerToBackend, only once the answer row is
    // confirmed persisted (C-2 fix, award_xp_event_consolidated.sql; Block
    // 2B: a rejected duplicate must not count).
    // timerExpiredRef: whether this explicit send came after the 90 s ran
    // out (draft kept) — analytics only (daily_answer_submitted).
    syncAnswerToBackend(newAnswer, timerExpiredRef.current, historyDate);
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
  //
  // Block 2B fix — one daily answer per account: answeredQuestionIds is
  // device-local and not reloaded on login, so it can't tell whether the
  // account that just logged in already answered this question (e.g. on
  // another device, or before logging out and answering as a guest). The
  // server is asked first (answers.getOwnDailyAnswer): already answered ->
  // the guest draft is dropped (also any guest text still in the input)
  // and the account's saved answer/results are shown; not answered -> the
  // draft is restored exactly as before. Runs whenever the signed-in
  // account or the question changes, and waits until the question is
  // loaded (an empty id used to drop the draft on a cold start). A check
  // that resolves after this round's own send started is ignored.
  useEffect(() => {
    const uid = currentUser?.id;
    const qid = effectiveQuestionId;
    const dailyDate = effectiveDailyDate;
    if (!uid || !qid) return;
    let cancelled = false;
    const draft = useAuthStore.getState().pendingAnswerDraft;
    const locallyAnswered = hasAnsweredPublication(useAuthStore.getState().answeredQuestionIds, qid, dailyDate);
    const apply = (alreadyAnswered: boolean | null) => {
      if (cancelled || activeQuestionIdRef.current !== qid || useAuthStore.getState().user?.id !== uid) return;
      if (submitLockRef.current) return; // this round's own send is in flight / done
      const decision = draft ? decideDraftRestore(draft, { questionId: qid, dailyDate }, alreadyAnswered) : null;
      if (draft) useAuthStore.getState().setPendingAnswerDraft(null);
      if (decision === "restore") {
        draftQuestionIdRef.current = qid;
        setInput(draft!.text);
      } else if (alreadyAnswered === true && !locallyAnswered) {
        // Notice only if something was about to be (re)sent.
        void showExistingDailyAnswer(qid, dailyDate, !!draft || !!inputRef.current.trim());
      }
    };
    // Already answered on this device: enterQuestion has (or will) put
    // results on screen; only a draft for this question needs dropping.
    if (locallyAnswered) { apply(true); return () => { cancelled = true; }; }
    // No known publication day -> unknown (restore as before).
    if (!dailyDate) { apply(null); return () => { cancelled = true; }; }
    answersApi.getOwnDailyAnswer(qid, uid, dailyDate)
      .then((row) => apply(!!row))
      // Unknown -> behave as before (restore); submitAnswer re-checks and
      // the DB index (daily_answer_publication.sql) is the hard guarantee.
      .catch(() => apply(null));
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser?.id, effectiveQuestionId, effectiveDailyDate]);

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
  // even be tapped) and opens the native share sheet. Falls back to a
  // plain-text share (question + answer) if the image capture fails for
  // any reason — a slow/timed-out native capture on a weaker device would
  // otherwise leave the player with no way to share at all.
  const handleShare = async () => {
    setShareBusy(true);
    try {
      await captureAndShare(shareCardRef, t.share.dialogTitle, undefined, {
        answerId: ownAnswer?.id,
        source: "daily_answer",
      });
    } catch (err) {
      console.error("[Home] image share failed, falling back to text:", err);
      try {
        // Same real answer-id guard as the ShareCard's shareLink prop
        // below — never link a still-local (unsynced) optimistic id.
        const link = ownAnswer && isRealAnswerId(ownAnswer.id) ? answerDeepLink(ownAnswer.id) : null;
        await Share.share({
          message: `${questionText}\n\n"${ownAnswer?.text ?? ""}"\n\n${t.share.hookLine}${link ? `\n${link}` : ""}`,
        });
      } catch (textErr) {
        console.error("[Home] text share fallback also failed:", textErr);
        showAlert("", t.share.shareFailed);
      }
    } finally {
      setShareBusy(false);
    }
  };

  // Same flow as handleShare, but for the end-of-day combined summary
  // card (see the DailySummaryShareCard mount further below, gated on
  // dailySummaryItems being complete). CAPTURE_TIMEOUT_MS_SUMMARY, not the
  // default — this off-screen view is visibly heavier (3 stacked quote
  // blocks + gradient + companion image at a taller resolution) than a
  // single ShareCard, so it needs more room before captureAndShare gives
  // up and this falls back to text. The text fallback lists all three
  // Q&A pairs, not just one.
  const handleShareAll = async () => {
    setShareAllBusy(true);
    try {
      await captureAndShare(shareAllCardRef, t.share.shareAllDialogTitle, CAPTURE_TIMEOUT_MS_SUMMARY, {
        source: "daily_summary",
      });
    } catch (err) {
      console.error("[Home] image share-all failed, falling back to text:", err);
      try {
        const bodyLines = dailySummaryItems
          .map((item, i) => `${i + 1}. ${item.questionText}\n"${item.answerText}"`)
          .join("\n\n");
        const link = currentUser ? profileDeepLink(currentUser.id) : null;
        await Share.share({
          message: `${t.share.shareAllSubhead}\n\n${bodyLines}\n\n${t.share.hookLine}${link ? `\n${link}` : ""}`,
        });
      } catch (textErr) {
        console.error("[Home] text share-all fallback also failed:", textErr);
        showAlert("", t.share.shareFailed);
      }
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
  // freshly loaded question's results phase if it's already been
  // answered, otherwise resets every per-round animation/input value back
  // to a fresh "answering" phase with a fresh, not-yet-running timer
  // budget — startTimer() itself only fires on the player's first
  // keystroke (see the input's onChangeText), not here.
  const enterFreshRound = async (questionId: string, dailyDate: string | null | undefined) => {
    setFollowingIds(new Set());
    const alreadyAnswered = await enterQuestion(questionId, dailyDate);
    if (!alreadyAnswered) {
      setPhase("answering");
      setInput("");
      setXpShown(false);
      setXpGained(0);
      setAnswers([]);
      backendLiveRef.current = false;
      submittedAnswerId.current = null;
      submitLockRef.current = false;
    }
    setTimeLeft(ANSWER_TIME);
    setTimerStarted(false);
    funnelRoundRef.current = newDailyFunnelRound();
    resetTimerExpiry();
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
  // fresh-answering branch, duplicated rather than shared: enterFreshRound's
  // reset also runs unconditionally for the already-answered path, which
  // this must never touch — this only ever fires for THIS still-unanswered
  // question, never as part of loading a different one.
  const handleAnswerNow = () => {
    stopTimer();
    setPhase("answering");
    // Block 2B stabilization — peeking (peekAnswers) never touches the
    // input, so text typed for THIS question is still there; keep it
    // instead of wiping it (e.g. a draft kept after the timer ran out).
    // draftOnReturn only keeps text recorded for this exact question id,
    // so anything else still resets to "". The round itself is fresh
    // (new timer budget, funnel round) as before.
    setInput(draftOnReturn(draftQuestionIdRef.current, effectiveQuestionId, inputRef.current));
    setXpShown(false);
    setXpGained(0);
    setAnswers([]);
    backendLiveRef.current = false;
    submittedAnswerId.current = null;
    submitLockRef.current = false;
    setTimeLeft(ANSWER_TIME);
    setTimerStarted(false);
    funnelRoundRef.current = newDailyFunnelRound();
    resetTimerExpiry();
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
    // without answering — peek -> results -> Nächste Frage — on top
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
    // Same day for all of today's questions; read from the list so a
    // delayed call (skip toast) can't pick up another question's day.
    const currentDailyDate = dailyQuestions.find((q) => q.id === currentQid)?.daily_date ?? effectiveDailyDate;
    const alreadyAnswered = hasAnsweredPublication(useAuthStore.getState().answeredQuestionIds, currentQid, currentDailyDate);
    if (!alreadyAnswered) {
      if (!canSkipToday()) {
        showAlert("", t.home.skipLimitReachedMsg);
        return;
      }
      recordSkip();
      if (currentQid) addAnsweredQuestionId(publicationKey(currentQid, currentDailyDate));
      if (currentQid) {
        void trackEvent("daily_question_skipped", {
          question_id: currentQid,
          question_type: supaQuestion?.question_type ?? undefined,
          language: lang,
        });
      }
    }

    stopTimer();
    setDailyIndex(nextIndex);
    setSupaQuestion(nextQ);
    await enterFreshRound(nextQ.id, nextQ.daily_date);
  };

  // "Überspringen" — answering phase only, max 1/day (canSkipToday/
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
    // P1.10 — both toasts share the same bottom position (styles.
    // skipToastPosition); if a streak celebration from the previous
    // question is still in its ~2s run when Skip is tapped, force it off
    // now so the two never render stacked.
    setStreakCelebrationVisible(false);
    recordSkip();
    addAnsweredQuestionId(publicationKey(effectiveQuestionId, effectiveDailyDate));
    void trackEvent("daily_question_skipped", {
      question_id: effectiveQuestionId,
      question_type: supaQuestion?.question_type ?? undefined,
      language: lang,
    });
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
    enterFreshRound(dailyQuestions[0].id, dailyQuestions[0].daily_date);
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
      {/* ── Whole-screen background (light-theme pilot) ── plain,
          non-Animated LinearGradient — no native/JS-driver risk, nothing
          here ever animates. Sits below the atmosphere tint and
          everything else, painted once. */}
      <LinearGradient
        colors={SCREEN_BG_GRADIENT}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFillObject}
      />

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
        {/* Plain View exactly framing the ScrollView — measured as the
            visible viewport for first_answer_reaction_seen (ScrollView's
            own ref type has no measureInWindow). */}
        <View ref={scrollViewportRef} style={{ flex: 1 }} collapsable={false}>
        <ScrollView
          // first_answer_reaction_seen visibility check (see
          // checkOwnCardReactionSeen) — a no-op unless the own-answer card
          // is eligible, so ordinary scrolling does no measuring.
          onScroll={() => { if (reactionSeenTargetRef.current) checkOwnCardReactionSeen(); }}
          scrollEventThrottle={100}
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
            <View style={[styles.topBarRight, flexRow(isRtl)]}>
              {/* Feed is a bottom tab again (UX revision, 2026-09-23) — the
                  top-right shortcut here is now the global notification
                  entry point every main tab's header shares, not a
                  "go to feed" link. See components/NotificationBell.tsx. */}
              <NotificationBell lang={lang} />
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
                <DayDoneNextAction lang={lang} />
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
            {phase === "answering" && !!todayAnswerCount && (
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
            {/* !!supaQuestion guards the same cold-start window as the
                peek/skip buttons below: phase defaults to "answering"
                before the daily question has resolved. timerStarted keeps
                this hidden until the player's first keystroke (see the
                input's onChangeText) — showing "90s" ticking before
                they've touched the input is confusing, and the countdown
                itself doesn't actually start until then either. */}
            {/* Block 2B — after expiry the bar is replaced by a calm note:
                nothing was sent, the draft is still there. */}
            {phase === "answering" && !!supaQuestion && timerExpired && (
              <View style={styles.timeUpNote}>
                <Text style={[styles.timeUpNoteTxt, isRtl && styles.rtl]}>
                  {input.trim() ? t.home.timeUpDraftKept(ANSWER_TIME) : t.home.timeUpEmpty(ANSWER_TIME)}
                </Text>
              </View>
            )}
            {phase === "answering" && !!supaQuestion && timerStarted && !timerExpired && (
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
                PHASE: ANSWERING — starts immediately, no style picker
                gate (Phase 2 — style is no longer self-selected).
                !!supaQuestion — same cold-start guard as the timer bar
                above (see its comment).
            ═══════════════════════════════════════════════ */}
            {phase === "answering" && !!supaQuestion && (
              <View>
                <View style={styles.inputWrap}>
                  <TextInput
                    style={[styles.input, isRtl && styles.rtl]}
                    placeholder={answerPrompt.placeholder}
                    placeholderTextColor={Colors.muted}
                    value={input}
                    onChangeText={handleInputChange}
                    // Block 2B — no signup nudge on focus anymore: it showed
                    // the exact same copy as the send-time gate below
                    // (submitAnswer), so guests saw it twice. Guests can
                    // now write first; the one prompt comes on send, with
                    // the draft saved (pendingAnswerDraft).
                    multiline
                    maxLength={ANSWER_MAX_LENGTH}
                    textAlignVertical="top"
                  />
                  {/* CHAR COUNTER: color + shake animation */}
                  <Animated.View style={{ transform: [{ translateX: charShakeAnim }] }}>
                    <Text style={[styles.charCount, { color: charCountColor }]}>
                      {input.length}/{ANSWER_MAX_LENGTH}
                    </Text>
                  </Animated.View>
                </View>

                {/* Block 2B — optional sentence starters for this question
                    type, only while the input is empty (so a tap never
                    overwrites typed text). Purely a shortcut into typing:
                    same handler as a keystroke, so the timer/funnel start
                    exactly as if the player had typed it. */}
                {!input && answerPrompt.starters.length > 0 && (
                  <View style={[styles.starterRow, flexRow(isRtl)]}>
                    {answerPrompt.starters.map((s) => (
                      <TouchableOpacity
                        key={s}
                        style={styles.starterChip}
                        onPress={() => handleInputChange(applyStarter(input, s, ANSWER_MAX_LENGTH))}
                        activeOpacity={0.7}
                        accessibilityRole="button"
                        accessibilityLabel={t.home.starterChipA11y(s)}
                      >
                        <Text style={[styles.starterChipTxt, isRtl && styles.centerRtl]}>{s} …</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                )}

                {/* Submit — animated background; shadow on a plain wrapper
                    (see accentColorHex comment above) */}
                <View style={[
                  styles.submitBtnShadow,
                  { backgroundColor: accentColorHex, shadowColor: accentColorHex },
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

                {/* Redesign — Skip and Peek merged into one quiet row
                    (styles.secondaryActionsRow) instead of two separately-
                    centered stacked pills, so both read as clearly
                    secondary to the submit button above rather than each
                    getting its own line of visual weight. Both buttons,
                    both guards, and both handlers are unchanged — only the
                    wrapper changed. Skip's own comment (why it stays
                    visible-but-disabled once used, why !!supaQuestion
                    guards the cold-start window) still applies unchanged,
                    just no longer needs repeating at its own top-level
                    conditional since it now shares this block's. */}
                <View style={[styles.secondaryActionsRow, flexRow(isRtl)]}>
                  {!!supaQuestion && (
                    <TouchableOpacity
                      style={styles.peekAnswersBtn}
                      onPress={() => peekAnswers(effectiveQuestionId, effectiveDailyDate)}
                      activeOpacity={0.7}
                    >
                      <Text style={styles.peekAnswersTxt}>👀 {t.home.peekAnswersBtn}</Text>
                    </TouchableOpacity>
                  )}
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
                </View>
              </View>
            )}

            {/* ═══════════════════════════════════════════════
                PHASE: RESULTS — reached directly after answering, or via
                peekAnswers without having answered at all (no voting gate
                in between anymore).
            ═══════════════════════════════════════════════ */}
            {phase === "results" && (
              <View>
                {/* Reachable while peeking too — the way back for a viewer
                    who hasn't answered this question. */}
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

                {/* Strategic realignment Block 1 — social payoff right after
                    answering: who sees it, that they can react now, which
                    reaction shapes which companion. Only while the
                    companion is still forming or for the first answer —
                    established players already know the loop. */}
                {/* Block 2B — the player's own answer, pinned at the top of
                    results with its reaction count in plain words (the
                    author's own ReactionBar renders nothing, so this is
                    where they see how others responded). Share moved in
                    here as a quiet link instead of a separate button. */}
                {ownAnswer && (
                  <View
                    ref={ownAnswerCardRef}
                    style={styles.ownAnswerCard}
                    // Never flattened away on Android — measureInWindow
                    // needs a real native view.
                    collapsable={false}
                    onLayout={() => checkOwnCardReactionSeen()}
                  >
                    <Text style={[styles.ownAnswerTitle, isRtl && styles.rtl]}>{t.home.yourAnswerTitle}</Text>
                    <Text style={[styles.ownAnswerTxt, isRtl && styles.rtl]}>{ownAnswer.text}</Text>
                    <View style={[styles.ownAnswerFooter, flexRow(isRtl)]}>
                      <Text style={[styles.ownAnswerReactions, isRtl && styles.rtl]}>
                        {ownAnswer.reactionCount > 0
                          ? `❤️ ${t.home.reactionsCount(ownAnswer.reactionCount)}`
                          : t.home.ownNoReactionsYet}
                      </Text>
                      <TouchableOpacity
                        style={styles.shareBtn}
                        onPress={handleShare}
                        disabled={shareBusy}
                        activeOpacity={0.85}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        {shareBusy
                          ? <ActivityIndicator size="small" color={Colors.sub} />
                          : <Text style={styles.shareBtnTxtCompact}>📤 {t.share.shareBtn}</Text>}
                      </TouchableOpacity>
                    </View>
                  </View>
                )}

                {ownAnswer && hasAnsweredCurrent && (!companion || ownAnswer.id === firstAnswerId) && (
                  <SocialPayoffCard
                    lang={lang}
                    answerId={isRealAnswerId(ownAnswer.id) ? ownAnswer.id : null}
                  />
                )}

                <Text style={[styles.sectionLabel, isRtl && styles.rtl]}>{t.solo.bestAnswer}</Text>
                {winner && !hiddenAnswerIds.has(winner.id) && !isUserBlocked(winner.userId, blockedUserIds, blockSession) && (
                  <View style={styles.winnerCard}>
                    <View style={styles.winnerGlow} />
                    {(() => {
                      // Null for every new answer (no self-picked style
                      // anymore) — only historical pre-migration answers
                      // still have one, so the badge is conditional.
                      const m = winner.style ? STYLE_META.find((s) => s.key === winner.style) : null;
                      return (
                        <>
                          {m && (
                            <View style={[styles.styleBadge, { backgroundColor: m.color + "22", borderColor: m.color + "55", marginBottom: Spacing.sm }]}>
                              <Text style={styles.styleBadgeEmoji}>{m.emoji}</Text>
                              <Text style={[styles.styleBadgeTxt, { color: m.color }]}>{t.common.styles[m.key]}</Text>
                            </View>
                          )}
                          {renderAuthorLabel(winner)}
                          <Text style={[styles.winnerTxt, isRtl && styles.rtl]}>{winner.text}</Text>
                          <Text style={styles.winnerVotes}>❤️ {t.home.reactionsCount(winner.reactionCount)}</Text>
                          <View style={[styles.answerCardFooterRow, flexRow(isRtl)]}>
                            {isRealAnswerId(winner.id) && <ReactionBar answerId={winner.id} isRtl={isRtl} isOwn={winner.isOwn} />}
                            {!winner.isOwn && isRealAnswerId(winner.id) && (
                              <ActionMenu
                                compact
                                isRtl={isRtl}
                                accessibilityLabel={t.safety.moreActionsLabel}
                                cancelLabel={t.safety.cancelAction}
                                items={answerMenuItems(winner)}
                              />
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
                    <Text style={[styles.nearMissTxt, isRtl && styles.centerRtl]}>{t.home.nearMissReactions(nearMissMargin)}</Text>
                  </View>
                )}

                <Text style={[styles.sectionLabel, { marginTop: Spacing.lg }, isRtl && styles.rtl]}>
                  {t.solo.allResults}
                </Text>
                <Text style={[styles.sectionHint, isRtl && styles.rtl]}>{t.home.resultsSortedHint}</Text>
                {/* Top DAILY_RESULTS_LIST_MAX by reactions out of the fetched
                    window, own answer always kept (lib/dailyResults.ts) —
                    the window is larger than what's rendered so the winner
                    and ranking aren't limited to an arbitrary 10. */}
                {selectDailyResultsList(answers.filter((a) => !hiddenAnswerIds.has(a.id) && !isUserBlocked(a.userId, blockedUserIds, blockSession))).map(({ item: a, rank }) => {
                  const m = a.style ? STYLE_META.find((s) => s.key === a.style) : null;
                  const barColor = m?.color ?? Colors.accent;
                  // Block 2B — no unexplained percentages: the row says the
                  // reaction count in words, the bar is only a visual
                  // relative to the most-reacted answer (winner = full).
                  const barWidth = maxReactionCount > 0 ? Math.round((a.reactionCount / maxReactionCount) * 100) : 0;
                  return (
                    <View key={a.id} style={[styles.resultRow, flexRow(isRtl), a.isOwn && styles.answerCardOwn]}>
                      <Text style={styles.rank}>#{rank}</Text>
                      <View style={styles.resultBody}>
                        {m && (
                          <View style={[styles.answerTop, flexRow(isRtl), { marginBottom: 4 }]}>
                            <View style={[styles.styleBadge, { backgroundColor: m.color + "22", borderColor: m.color + "55" }]}>
                              <Text style={styles.styleBadgeEmoji}>{m.emoji}</Text>
                              <Text style={[styles.styleBadgeTxt, { color: m.color }]}>{t.common.styles[m.key]}</Text>
                            </View>
                          </View>
                        )}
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
                            <View style={[styles.resultFill, { width: `${barWidth}%`, backgroundColor: barColor }]} />
                          </View>
                          <Text style={[styles.resultPct, { color: barColor }]}>❤️ {t.home.reactionsCount(a.reactionCount)}</Text>
                        </View>
                        <View style={[styles.answerCardFooterRow, flexRow(isRtl)]}>
                          {isRealAnswerId(a.id) && <ReactionBar answerId={a.id} isRtl={isRtl} isOwn={a.isOwn} />}
                          {!a.isOwn && isRealAnswerId(a.id) && (
                            <ActionMenu
                              compact
                              isRtl={isRtl}
                              accessibilityLabel={t.safety.moreActionsLabel}
                              cancelLabel={t.safety.cancelAction}
                              items={answerMenuItems(a)}
                            />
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
                    <View style={[styles.playAgainBtnShadow, { backgroundColor: accentColorHex, shadowColor: accentColorHex }]}>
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

                      {/* Block 2B — exactly one primary next action here;
                          share-all is a quiet secondary link under it, and
                          the reminder (CliffhangerCard) / submit-a-question
                          prompt moved down into the secondary zone. */}
                      <DayDoneNextAction lang={lang} />

                      {canShareAll && (
                        <TouchableOpacity
                          style={styles.shareAllLink}
                          onPress={handleShareAll}
                          disabled={shareAllBusy}
                          activeOpacity={0.7}
                        >
                          {shareAllBusy
                            ? <ActivityIndicator size="small" color={Colors.sub} />
                            : <Text style={styles.shareBtnTxtCompact}>📤 {t.share.shareAllBtn}</Text>}
                        </TouchableOpacity>
                      )}
                    </>
                  )}
                </View>
              </View>
            )}
              </>
            )}

            {/* Redesign — one quiet hairline marking "everything below
                this is secondary/discovery content, not the core loop"
                (Weekly Archive, Time Capsule/Category Journeys already
                live on Party, not here — see this pass's report). Placed
                outside the dailyNotConfigured/dailySkippedDone/normal
                three-way branch above so it renders in every state,
                including "coming soon" — not a new card, just spacing +
                one hairline, per "keine unnötigen neuen Cards." */}
            <View style={styles.secondaryZoneDivider} />

            {/* Block 2B — end-of-day extras, moved out of the done block so
                that block keeps a single next action. */}
            {isDayDone && (
              <>
                <CliffhangerCard lang={lang} />
                <SubmitQuestionPrompt lang={lang} key={`sqp-${refreshKey}`} />
              </>
            )}

            {/* Block 2B — Antwort/Kommentar des Tages + Wochenarchiv stay,
                but fold away while the player is answering (collapsed by
                default then, open otherwise); the toggle overrides. Folded
                = display:none, not unmounted — no refetch on toggle and no
                lost WeeklyArchive catch-up draft. */}
            <TouchableOpacity
              style={[styles.moreCommunityToggle, flexRow(isRtl)]}
              onPress={() => setCommunityExpanded(!showCommunity)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityState={{ expanded: showCommunity }}
            >
              <Text style={[styles.moreCommunityToggleTxt, isRtl && styles.rtl]}>
                {showCommunity ? t.home.moreCommunityHide : t.home.moreCommunityShow}
              </Text>
              <Text style={styles.moreCommunityChevron}>{showCommunity ? "▴" : "▾"}</Text>
            </TouchableOpacity>

            {/* ── Community: yesterday's top-voted answer ──────────── */}
            <View style={!showCommunity && styles.collapsed}>
            {answerOfTheDay && (() => {
              const aotdQuestionText = lang === "AR"
                ? answerOfTheDay.question_text_ar
                : lang === "EN"
                ? (answerOfTheDay.question_text_en ?? answerOfTheDay.question_text_de)
                : answerOfTheDay.question_text_de;
              const m = STYLE_META.find((s) => s.key === answerOfTheDay.style);
              return (
                <View style={styles.communitySection}>
                  <SectionHeaderLine emoji="🎙️" label={t.home.communitySectionTitle} isRtl={isRtl} />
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

                  {/* Feature #4 — "Kommentar des Tages": most recent
                      comment on the answer above. Shown only if one
                      exists (get_featured_comment_today returns null
                      otherwise) — same section, no separate header. */}
                  {featuredComment && (() => {
                    const cotdQuestionText = lang === "AR"
                      ? featuredComment.question_text_ar
                      : lang === "EN"
                      ? (featuredComment.question_text_en ?? featuredComment.question_text_de)
                      : featuredComment.question_text_de;
                    return (
                      <View style={styles.cotdCard}>
                        <Text style={[styles.cotdTitle, isRtl && styles.centerRtl]}>💬 {t.commentOfTheDay.title}</Text>
                        <Text style={[styles.cotdQuestion, isRtl && styles.rtl]} numberOfLines={2}>{cotdQuestionText}</Text>
                        <Text style={[styles.cotdTxt, isRtl && styles.rtl]}>“{featuredComment.comment_text}”</Text>
                        <View style={[styles.cotdAuthorRow, flexRow(isRtl)]}>
                          <Avatar uri={featuredComment.commenter_avatar_url} label={featuredComment.commenter_username ?? t.party.guestLabel} size={20} />
                          <Text style={styles.cotdAuthor} numberOfLines={1}>@{featuredComment.commenter_username ?? t.party.guestLabel}</Text>
                        </View>
                      </View>
                    );
                  })()}
                </View>
              );
            })()}

            <WeeklyArchive lang={lang} />
            </View>

            {/* At the end of the day a guest's one primary action already is
                "create a profile" (DayDoneNextAction) — no second banner. */}
            {!isDayDone && <ProfileBanner lang={lang} />}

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
        </View>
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

      {/* ── ANSWER REACTION: brief companion celebration ─────────────────
          Redesign (Companion UX pass) — was a full-screen 88%-opaque scrim
          that briefly covered the just-revealed results/answer entirely;
          this pass's brief is explicit that the companion "soll die
          Antwort nicht überdecken und darf die Daily Question UX nicht
          dominieren." Same trigger, same timing, same Companion instance/
          ref/triggerReaction("win") call (untouched, in the effect above)
          — only the container changed, from a full-screen View to a
          small bottom-anchored card (same positioning idiom as
          skipToastPosition/skipToast elsewhere in this file), so the
          answer/XP badge stay visible underneath it the whole time.
          Reward Step 0: the text used to praise the companion's own style
          ("Mutige Wahl! 🔥"), implying the answer itself shaped it. It
          doesn't — only other people's reactions do — so it now says that. */}
      {reactionVisible && (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.reactionToastPosition,
            // A higher offset than skipToast/streakToast (insets.bottom +
            // 24) — triggerStreakCelebration can fire from the same
            // submitAnswer call as this, and both are brief,
            // independently-timed toasts; stacking them here instead of
            // sharing one slot keeps them from rendering on top of each
            // other if both happen to be visible at once.
            { bottom: insets.bottom + 90, opacity: reactionOpacity },
          ]}
        >
          <View style={styles.reactionToast}>
            {companion ? (
              <Companion ref={reactionCompanionRef} type={companion.id} stage={companionStage} size={56} />
            ) : (
              <CompanionEgg size={56} />
            )}
            <Text style={[styles.reactionToastTxt, isRtl && styles.centerRtl]}>
              {companion
                ? t.companion.answerToast(companion.names[lang.toLowerCase() as "de" | "ar" | "en"])
                : t.companion.stillFormingToast}
            </Text>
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

      {/* ── Phase 12 — positive streak toast: same shape as the skip
          toast above, amber-accented to tie it visually to the flame
          icon (StreakFlame) rather than the plain skip toast's neutral
          styling. Deliberately not the streakBroken modal's shape — a
          brief toast is the "lightweight" counterpart the spec asked
          for, not a second interrupt to click through. ── */}
      {streakCelebrationVisible && (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.skipToastPosition,
            {
              bottom: insets.bottom + 24,
              opacity: streakCelebrationAnim,
              transform: [{ translateY: streakCelebrationAnim.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }],
            },
          ]}
        >
          <View style={[styles.skipToast, styles.streakToast]}>
            <Text style={styles.skipToastTxt}>{t.progress.streakExtended(streakCelebrationDays)}</Text>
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
              shareLink={isRealAnswerId(ownAnswer.id) ? answerDeepLink(ownAnswer.id) : undefined}
            />
          </ViewShot>
        </View>
      )}

      {/* ── Share-all-3-as-image: DailySummaryShareCard rendered
          off-screen, same rationale as the single ShareCard above. Gated
          on the same `canShareAll` the "Alle teilen" button uses, so the
          two can never drift out of sync again. ── */}
      {canShareAll && (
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
              shareLink={currentUser ? profileDeepLink(currentUser.id) : undefined}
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
              onPress={() => {
                setStreakBrokenVisible(false);
                streakBrokenGateRef.current = false;
                if (notificationPromptQueuedRef.current) {
                  notificationPromptQueuedRef.current = false;
                  setShowNotificationPrompt(true);
                }
              }}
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
        // Block entry point on answer cards (App Store readiness): hides
        // that user's loaded answers right away; answer lists filter
        // blocked users on every later fetch (getBlockedIds).
        authorUserId={answers.find((a) => a.id === reportingId)?.userId ?? null}
        authorUsername={answers.find((a) => a.id === reportingId)?.username ?? null}
        onBlocked={(userId) => setHiddenAnswerIds((prev) => {
          const next = new Set(prev);
          answers.forEach((a) => { if (a.userId === userId) next.add(a.id); });
          return next;
        })}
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
  // Phase 12 — reflects real persisted state (lib/notifications.ts's
  // isCliffhangerReminderScheduled, backed by useNotificationStore's
  // scheduledCliffhangerReminderId) on mount, instead of always starting
  // at false. That was the actual bug: this used to be plain local state
  // that reset every remount (new day, app restart), so a returning
  // player who'd already enabled the reminder saw the button back at
  // "off" and could tap it again — scheduleCliffhangerReminder's own
  // early-return is what actually stops that from stacking a duplicate
  // notification, this just keeps the button honest about it too.
  const [reminderOn, setReminderOn] = useState(isCliffhangerReminderScheduled);

  const handleRemindMe = async () => {
    if (reminderOn) return;
    const active = await scheduleCliffhangerReminder(t.progress.cliffhangerTitle);
    if (active) setReminderOn(true);
  };

  return (
    // Shadow lives on this outer wrapper (no overflow:hidden, or the
    // shadow itself gets clipped) — the inner View below keeps
    // overflow:hidden for the scrim, which does need clipping to the
    // rounded corners. Same split as questionCardShadow/questionCard
    // elsewhere on this screen.
    <View style={cliffStyles.cardShadow}>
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
    </View>
  );
}

const cliffStyles = StyleSheet.create({
  // Redesign — softer shadow; this card lives in the secondary/discovery
  // zone now (below the core-loop hairline), not competing with the
  // question/winner cards above it.
  cardShadow: {
    marginTop: Spacing.lg,
    borderRadius: BorderRadius.xl,
    shadowColor: Colors.accent,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 1,
  },
  card: {
    borderRadius: BorderRadius.xl,
    borderWidth: 2,
    borderColor: Colors.accent + "40",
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

// ── End-of-day next action (Block 2B): the ONE primary next action once today's
// questions are done (was: done card + "Alle teilen" button + reminder card
// + feed row + submit-a-question prompt, all at similar weight). Signed in
// -> discover the community Feed ("andere Antworten entdecken"); guest ->
// create a profile (Feed is account-gated, so that's a guest's real next
// step — the ProfileBanner further down is hidden in this state so the
// signup hint doesn't appear twice). Waits for auth rehydration, same as
// ProfileBanner, so a signed-in user never flashes the guest variant.
function DayDoneNextAction({ lang }: { lang: Lang }) {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const hasHydrated = useAuthStore((s) => s.hasHydrated);
  const t = translations[lang];
  const isRtl = lang === "AR";
  if (!hasHydrated) return null;
  if (!user) {
    return (
      <View style={nextActionStyles.wrap}>
        <Text style={[nextActionStyles.hint, isRtl && bannerStyles.centerRtl]}>{t.home.profileMsg}</Text>
        <TouchableOpacity
          style={nextActionStyles.btn}
          onPress={() => router.push("/(tabs)/profile")}
          activeOpacity={0.85}
        >
          <Text style={nextActionStyles.btnTxt}>{t.home.profileCta}</Text>
        </TouchableOpacity>
      </View>
    );
  }
  return (
    <View style={nextActionStyles.wrap}>
      <TouchableOpacity
        style={[nextActionStyles.btn, flexRow(isRtl)]}
        onPress={() => router.push("/(tabs)/feed")}
        activeOpacity={0.85}
      >
        <Text style={nextActionStyles.btnTxt}>🧭 {t.home.discoverFeedCta}</Text>
      </TouchableOpacity>
    </View>
  );
}

const nextActionStyles = StyleSheet.create({
  wrap: { marginTop: Spacing.md, gap: Spacing.sm },
  hint: { ...Typography.body, color: Colors.sub, textAlign: "center", lineHeight: 22 },
  btn: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Colors.accent,
    borderRadius: BorderRadius.lg,
    paddingVertical: 14,
    paddingHorizontal: Spacing.lg,
    shadowColor: Colors.accent,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35,
    shadowRadius: 14,
    elevation: 6,
  },
  btnTxt: { ...Typography.button, color: "#fff", textAlign: "center" },
});

// ── World Emotion Bar — % of today's RECEIVED reactions per companion
// style (get_today_reaction_stats), not self-selected answer style
// anymore (Phase 2) — caller (the effect above) hides this entirely
// (worldStats null) rather than passing an all-zero stats object.
// Nothing below needed to change: it was always just a generic
// percentage-bars renderer over STYLE_META. ─────────────────────
function WorldEmotionBar({ lang, stats }: { lang: Lang; stats: Record<Style, number> }) {
  const t = translations[lang];
  const isRtl = lang === "AR";
  return (
    <View style={emotionStyles.card}>
      <Text style={[emotionStyles.title, isRtl && styles.rtl]}>{t.home.worldMood}</Text>
      {/* Block 2B — the percentages need their basis spelled out. */}
      <Text style={[emotionStyles.hint, isRtl && styles.rtl]}>{t.home.worldMoodHint}</Text>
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
    borderWidth: 2,
    borderColor: Colors.accent + "40",
    marginTop: Spacing.md,
    shadowColor: Colors.accent,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 3,
  },
  title: { ...Typography.label, color: Colors.muted, textTransform: "uppercase", letterSpacing: 1.2, marginBottom: 4 },
  hint:  { ...Typography.caption, color: Colors.muted, marginBottom: Spacing.md },
  row:   { flexDirection: "row", alignItems: "center", gap: Spacing.sm, marginBottom: 12 },
  emoji: { fontSize: 18, width: 26 },
  mid:   { flex: 1 },
  labelRow: { flexDirection: "row", justifyContent: "space-between", marginBottom: 5 },
  label: { ...Typography.caption, color: Colors.sub },
  pct:   { ...Typography.caption, fontWeight: "700" },
  track: { height: 5, backgroundColor: Colors.border, borderRadius: BorderRadius.full, overflow: "hidden" },
  fill:  { height: "100%", borderRadius: BorderRadius.full },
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
  // Was hardcoded dark literals throughout (bypassing the Colors token
  // system entirely, so the light-theme alias at the top of this file
  // couldn't reach them) — now built from Colors.* like everything else
  // on this screen, so it follows the same light/playful palette.
  outer: {
    marginTop: Spacing.sm,
    marginBottom: Spacing.md,
    borderRadius: BorderRadius.xl,
    padding: 1.5,
    backgroundColor: Colors.accent,
  },
  card: {
    backgroundColor: Colors.surface,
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
    backgroundColor: Colors.accentDim,
  },
  icon:   { fontSize: 22, color: Colors.accent },
  msg:    { ...Typography.body, color: Colors.sub, textAlign: "center", lineHeight: 22 },
  btn: {
    marginTop: Spacing.xs,
    backgroundColor: Colors.accent,
    borderRadius: BorderRadius.lg,
    paddingVertical: 13,
    paddingHorizontal: Spacing.xl,
    shadowColor: Colors.accent,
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

  // Redesign (Heute = game screen, not homepage): topBar + dailyProgressWrap
  // now read as one tight header block (small gap) instead of two rows
  // separated by a big Spacing.xl gap — see HEADER in this pass's report.
  topBar:     { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: Spacing.sm },
  topBarLeft: { flexDirection: "row", alignItems: "center", gap: 8 },
  topBarRight: { flexDirection: "row", alignItems: "center", gap: 8 },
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
    borderWidth: 2,
    borderColor: Colors.accent + "40",
    padding: Spacing.xl,
    alignItems: "center",
    marginBottom: Spacing.lg,
    shadowColor: Colors.accent,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 3,
  },
  comingSoonEmoji: { fontSize: 40, marginBottom: Spacing.sm },
  comingSoonTxt: { ...Typography.body, color: Colors.muted, textAlign: "center", fontWeight: "600" },

  // End-of-day state — all 3 daily questions answered, replaces the
  // playAgainBtn in playAgainWrap. EFRED universe artwork as a celebratory
  // card background — dark overlay underneath the text keeps it readable
  // over the busy image. The artwork itself has a baked-in dark scene
  // (checked in the Step 0 asset audit) that isn't being repainted, so it's
  // framed as an intentional "window into the world" instead — a 2px gold
  // border (celebratory/completion moment, matches the visual-language
  // gold-for-achieved-state rule) plus a black drop shadow to lift it off
  // the purple background, same idiom as the other feature cards on this
  // screen. The black scrim overlay stays black: it's legibility contrast
  // over the image, not a surface color.
  dailyDoneCard: {
    backgroundColor: Colors.well,
    borderRadius: BorderRadius.xl,
    borderWidth: 2,
    borderColor: Colors.gold,
    padding: Spacing.lg,
    alignItems: "center",
    overflow: "hidden",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35,
    shadowRadius: 12,
    elevation: 4,
  },
  dailyDoneImage: { borderRadius: BorderRadius.xl },
  dailyDoneOverlay: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.55)" },
  dailyDoneTxt: { ...Typography.body, color: Colors.text, textAlign: "center", fontWeight: "700", lineHeight: 22 },

  // Redesign — was a 28px "dramatic opener" with a glow, competing with
  // the question card for the dominant-element role ("Frage > Decoration"
  // in this pass's brief). Demoted to a small quiet eyebrow line: same
  // Animated.Text element, same sloganOpacity/sloganTranslateY entrance
  // (untouched — only these static style values changed), just no longer
  // trying to be the visual star. textShadow* removed (no more glow to
  // carry); fontSize/letterSpacing now match this file's other quiet
  // uppercase labels (styles.sectionLabel, companionRowTxt) rather than a
  // headline.
  slogan: {
    fontSize: 12,
    fontWeight: "700",
    color: Colors.muted,
    textAlign: "center",
    letterSpacing: 1,
    textTransform: "uppercase",
    marginBottom: Spacing.sm,
  },
  // Draws in on mount via scaleX 0→1 (native, transform-only) — RN scales
  // from the element's center by default, which reads as the divider
  // "opening outward." Shrunk alongside slogan above — still the same
  // Animated.View/dividerScale entrance, smaller resting size only.
  sloganDivider: { alignSelf: "center", width: 36, height: 2, borderRadius: 1, marginBottom: Spacing.md, opacity: 0.5 },


  // Redesign — marks the start of the secondary/discovery zone (see the
  // render comment above where this is used).
  secondaryZoneDivider: { height: 1, backgroundColor: Colors.border, marginTop: Spacing.lg, marginBottom: Spacing.lg },

  // "Community" — wraps the "Antwort des Tages" card (moved here from
  // just under the slogan, see the restructure note above).
  communitySection: { marginBottom: Spacing.lg },

  // Companion progress — compact single-line summary row at the very
  // bottom of Heute, tappable to open the full CompanionShowcase.
  // Redesign — quieted (thinner border, softer shadow) now that this sits
  // in the secondary/discovery zone, below the core-loop hairline — it
  // shouldn't visually compete with the question card or winner card
  // above it anymore. Same row, same tap target, same content.
  companionRow: {
    alignItems: "center",
    gap: Spacing.sm,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: Colors.accent + "30",
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.md,
    marginBottom: Spacing.lg,
    shadowColor: Colors.accent,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 6,
    elevation: 1,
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
  // Redesign — softer border/shadow now that this lives in the secondary
  // zone (below the core-loop hairline); same card, same content.
  aotdCard: {
    backgroundColor: Colors.amberDim,
    borderRadius: BorderRadius.xl,
    borderWidth: 1.5,
    borderColor: Colors.amber + "50",
    padding: Spacing.lg,
    marginBottom: Spacing.lg,
    gap: Spacing.xs,
    shadowColor: Colors.amber,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.12,
    shadowRadius: 8,
    elevation: 2,
  },
  aotdTitle: { fontSize: 16, fontWeight: "800", color: Colors.amber, textAlign: "center" },
  aotdSubtitle: { ...Typography.caption, color: Colors.muted, textAlign: "center", marginBottom: Spacing.xs },
  aotdQuestion: { ...Typography.body, color: Colors.sub, fontWeight: "600", marginBottom: 2 },
  aotdQuestionCredit: { marginTop: 0, marginBottom: 4 },
  aotdAnswerTxt: { ...Typography.body, color: Colors.text, fontStyle: "italic", fontWeight: "400", lineHeight: 21, marginTop: 4 },
  aotdAuthorRow: { alignItems: "center", gap: Spacing.xs, marginTop: Spacing.xs },
  aotdAuthor: { ...Typography.caption, color: Colors.amber + "99", fontWeight: "700", flex: 1 },
  aotdVotes: { ...Typography.caption, color: Colors.amber, fontWeight: "700" },

  // Feature #4 — "Kommentar des Tages", compact, purple-accented (vs.
  // aotdCard's gold) so the two cards read as siblings in the same
  // section without looking identical.
  cotdCard: {
    backgroundColor: Colors.accentDim,
    borderRadius: BorderRadius.lg,
    borderWidth: 1.5,
    borderColor: Colors.accent + "55",
    padding: Spacing.md,
    marginTop: Spacing.sm,
    gap: 4,
  },
  cotdTitle: { fontSize: 14, fontWeight: "800", color: Colors.accent, textAlign: "center" },
  cotdQuestion: { ...Typography.caption, color: Colors.sub, fontWeight: "600", textAlign: "center", marginTop: 2 },
  cotdTxt: { ...Typography.caption, color: Colors.text, fontStyle: "italic", lineHeight: 19, marginTop: 2 },
  cotdAuthorRow: { alignItems: "center", gap: Spacing.xs, marginTop: Spacing.xs },
  cotdAuthor: { ...Typography.caption, color: Colors.accent + "99", fontWeight: "700" },

  questionCard: { backgroundColor: Colors.surface, borderRadius: BorderRadius.xl, padding: Spacing.lg, marginBottom: Spacing.lg, borderWidth: 1, borderColor: Colors.border, overflow: "hidden" },
  // Shadow wrapper for questionCard — kept separate (see the Animated.View
  // usage above) and deliberately has NO overflow:hidden, unlike
  // questionCard itself.
  // borderWidth/borderColor here are a fixed, always-on violet ring (~35%
  // opacity) — separate from questionCard's own INNER border below, which
  // stays fully dynamic (animates to the picked answer style's color).
  // This View is plain (not Animated), so adding a static border carries
  // none of the native/JS-driver risk documented throughout this file.
  questionCardShadow: { position: "relative", borderRadius: BorderRadius.xl, borderWidth: 2, borderColor: Colors.accent + "59", shadowOffset: { width: 0, height: 0 }, shadowRadius: 20, shadowOpacity: 0.25, elevation: 8 },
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
  // White, not Colors.text — this sits directly on QUESTION_CARD_GRADIENT's
  // saturated purple/pink, not a white card; Colors.text (dark, for
  // white-card contexts) would be nearly unreadable here.
  qText:        { fontSize: 23, fontWeight: "700", color: "#fff", lineHeight: 31, letterSpacing: -0.2 },
  qLoadingWrap: { flexDirection: "row", alignItems: "center", gap: Spacing.sm, marginVertical: 6 },

  // Question-type pill + background flourish (2026-08 "bring color back").
  cardTypeFlourish: { position: "absolute", top: -14, fontSize: 92, opacity: 0.13 },
  typeBadge: {
    backgroundColor: Colors.accentDim, borderRadius: BorderRadius.full,
    paddingHorizontal: 10, paddingVertical: 3, marginBottom: Spacing.xs,
  },
  // White, same reasoning as qText above — this pill sits on a translucent
  // wash (accentDim) over the gradient card, not an opaque light surface.
  typeBadgeTxt: { ...Typography.caption, color: "#fff", fontWeight: "700" },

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

  // Accent-tinted border, thicker than the app's generic neutral 1px —
  // the answer input is the primary interactive element on this screen,
  // so it reads as "obviously tappable" like the buttons. P1.7 — this
  // exact shape (1.5 / Colors.accent+"40" / BorderRadius.lg) is now the
  // shared answer-input identity across Heute, ProfileQuestionSection's
  // composer, and every game screen's answerInput/inputWrap — keep them
  // in sync if this changes again.
  inputWrap: { backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, borderWidth: 1.5, borderColor: Colors.accent + "40", padding: Spacing.md, marginBottom: Spacing.sm },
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

  // Redesign — Skip and Peek now share one row (secondaryActionsRow
  // below) instead of each carrying its own marginTop as a separately-
  // centered stacked pill; the row supplies the top spacing once.
  secondaryActionsRow: { flexDirection: "row", justifyContent: "center", alignItems: "center", gap: Spacing.sm, marginTop: Spacing.sm },

  // Deliberately smaller/quieter than the submit button — a full-width
  // outlined card would compete with it, not defer to it.
  skipDailyBtn: {
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: Spacing.md,
    paddingVertical: 7,
  },
  skipDailyBtnDisabled: { opacity: 0.4 },
  skipDailyTxt: { ...Typography.caption, color: Colors.muted, fontWeight: "600" },

  // Same quiet pill treatment as skipDailyBtn above — a secondary,
  // low-emphasis affordance next to the submit button.
  peekAnswersBtn: {
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: Spacing.md,
    paddingVertical: 7,
  },
  peekAnswersTxt: { ...Typography.caption, color: Colors.muted, fontWeight: "600" },

  // The way back from peeking to actually answering — accent-outlined
  // since it's the primary action while viewing without having answered.
  answerNowBtn: {
    borderRadius: BorderRadius.lg,
    paddingVertical: 14,
    alignItems: "center",
    borderWidth: 1.5,
    borderColor: Colors.accent,
    marginBottom: Spacing.md,
  },
  answerNowTxt: { ...Typography.button, color: Colors.accent, fontSize: 15 },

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
  streakToast: { borderColor: Colors.amber, backgroundColor: Colors.amberDim },

  answerCardOwn:   { borderColor: Colors.accent, backgroundColor: "rgba(109,40,217,0.08)" },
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
  answerTxt:       { ...Typography.body, color: Colors.text, lineHeight: 22 },
  answerCardFooterRow: { alignItems: "center", justifyContent: "space-between" },
  reportBtn:       { padding: 2 },
  reportBtnTxt:    { fontSize: 13, opacity: 0.6 },

  xpBadge: { alignSelf: "center", backgroundColor: Colors.accent, borderRadius: BorderRadius.full, paddingHorizontal: 24, paddingVertical: 10, marginBottom: Spacing.lg, shadowColor: Colors.accent, shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.5, shadowRadius: 16, elevation: 8 },
  xpText:  { fontSize: 22, fontWeight: "900", color: "#fff", letterSpacing: -0.5 },

  // Per-answer share — a utility, never the primary action of the results
  // state. Block 2B: lives as a compact pill in the own-answer card's
  // footer row.
  shareBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Colors.surfaceHigh,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    borderColor: Colors.accent + "80",
    paddingVertical: 6,
    paddingHorizontal: Spacing.md,
  },
  shareBtnTxtCompact: { ...Typography.caption, color: Colors.sub, fontWeight: "700" },
  // Block 2B: end-of-day "Alle teilen" — demoted from a full-width button
  // to a quiet link under the single primary next action (DayDoneNextAction).
  shareAllLink: {
    alignSelf: "center",
    paddingVertical: 10,
    paddingHorizontal: Spacing.lg,
    marginTop: Spacing.xs,
  },

  // ── Block 2B ───────────────────────────────────────────────────
  timeUpNote: {
    backgroundColor: Colors.amber + "1F",
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: Colors.amber + "66",
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.md,
    marginBottom: Spacing.sm,
  },
  timeUpNoteTxt: { ...Typography.caption, color: Colors.text, lineHeight: 18 },
  starterRow: { flexWrap: "wrap", gap: Spacing.xs, marginBottom: Spacing.sm },
  starterChip: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    borderColor: Colors.accent + "55",
    paddingVertical: 6,
    paddingHorizontal: Spacing.md,
  },
  starterChipTxt: { ...Typography.caption, color: Colors.sub, fontWeight: "600" },
  ownAnswerCard: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.xl,
    borderWidth: 1.5,
    borderColor: Colors.accent + "55",
    padding: Spacing.md,
    marginBottom: Spacing.md,
  },
  ownAnswerTitle: { ...Typography.label, color: Colors.muted, textTransform: "uppercase", letterSpacing: 1.2, marginBottom: 4 },
  ownAnswerTxt: { ...Typography.body, color: Colors.text, fontWeight: "600" },
  ownAnswerFooter: { alignItems: "center", justifyContent: "space-between", gap: Spacing.sm, marginTop: Spacing.sm },
  ownAnswerReactions: { ...Typography.caption, color: Colors.sub, flex: 1 },
  sectionHint: { ...Typography.caption, color: Colors.muted, marginTop: -4, marginBottom: Spacing.sm },
  moreCommunityToggle: {
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: Spacing.sm,
    marginBottom: Spacing.sm,
  },
  moreCommunityToggleTxt: { ...Typography.caption, color: Colors.sub, fontWeight: "700", flex: 1 },
  moreCommunityChevron: { fontSize: 14, color: Colors.muted },
  collapsed: { display: "none" },

  winnerCard: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.xl,
    padding: Spacing.lg,
    borderWidth: 2,
    borderColor: Colors.amber,
    marginBottom: Spacing.lg,
    overflow: "hidden",
    shadowColor: Colors.amber,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.25,
    shadowRadius: 14,
    elevation: 5,
  },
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

  // Answer-reaction toast — a joyful beat (companion celebrating right
  // after answering), redesigned from a full-screen scrim (see this
  // pass's report) to a small bottom-anchored card, same positioning
  // idiom as skipToastPosition/skipToast below — the answer/XP badge stay
  // visible above it the whole time instead of being briefly covered.
  reactionToastPosition: { position: "absolute", alignSelf: "center" },
  reactionToast: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    backgroundColor: Colors.surfaceHigh,
    borderWidth: 1,
    borderColor: Colors.accent + "55",
    borderRadius: BorderRadius.full,
    paddingVertical: 8,
    paddingHorizontal: Spacing.md,
    maxWidth: 280,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 10,
    elevation: 6,
  },
  reactionToastTxt: { ...Typography.body, color: Colors.text, fontWeight: "700", flexShrink: 1 },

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
    borderWidth: 2,
    borderColor: Colors.accent + "40",
    padding: Spacing.xl,
    alignItems: "center",
    gap: Spacing.sm,
    shadowColor: Colors.accent,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.2,
    shadowRadius: 16,
    elevation: 6,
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
