import React, { useState, useEffect, useRef } from "react";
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
import { useRouter } from "expo-router";
import * as Notifications from "expo-notifications";
import { Colors, Spacing, Typography, BorderRadius } from "../../constants/design";
import { useLangStore, useProgressStore, useAuthStore } from "../../store";
import { translations, LANGS, type Lang } from "../../lib/i18n";
import { flexRow } from "../../lib/rtl";
import { useAccentColor } from "../../lib/useAccentColor";
import { supabase, auth, questions as questionsApi, answers as answersApi, stats as statsApi, social } from "../../lib/supabase";
import { Avatar } from "../../components/Avatar";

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
  // Only set for real backend answers (see syncAnswerToBackend) — used to
  // reveal a tappable public-profile link once voting is over.
  userId?: string | null;
  username?: string | null;
  avatarUrl?: string | null;
}

// ── Static content ─────────────────────────────────────────────
const STYLE_META: { key: Style; emoji: string; color: string }[] = [
  { key: "funny",   emoji: "😂", color: Colors.amber  },
  { key: "honest",  emoji: "💙", color: "#0F766E" },
  { key: "brave",   emoji: "🔥", color: Colors.red    },
  { key: "empathy", emoji: "🤝", color: Colors.accent },
];

const SEED_ANSWERS: Record<Lang, Omit<Answer, "id">[]> = {
  DE: [
    { text: "Ich würde endlich aufhören, Dinge zu bereuen, die ich nie gelernt habe 😂", style: "funny",   votes: 18 },
    { text: "Ich würde alles noch einmal mit frischen Augen sehen — das klingt befreiend.", style: "honest",  votes: 12 },
    { text: "Ich würde trotzdem weitermachen. Der Körper erinnert sich an alles.",         style: "brave",   votes: 9  },
    { text: "Ich würde meine Familie bitten, mir zu helfen, mich neu zu entdecken.",       style: "empathy", votes: 15 },
    { text: "Ich würde mir alle meine Notizen nochmal durchlesen und so tun als wär's neu.", style: "funny", votes: 7 },
  ],
  AR: [
    { text: "سأتوقف عن الندم على أشياء لم أتعلمها أصلاً 😂",          style: "funny",   votes: 18 },
    { text: "سأرى كل شيء من جديد بعيون نقية — هذا يبدو محرراً.",       style: "honest",  votes: 12 },
    { text: "سأكمل على أي حال. الجسم يتذكر كل شيء.",                   style: "brave",   votes: 9  },
    { text: "سأطلب من عائلتي مساعدتي في اكتشاف نفسي من جديد.",         style: "empathy", votes: 15 },
    { text: "سأقرأ كل ملاحظاتي مرة أخرى وأتظاهر أنها جديدة.",          style: "funny",   votes: 7  },
  ],
  EN: [
    { text: "I'd finally stop regretting things I never learned anyway 😂",              style: "funny",   votes: 18 },
    { text: "I'd see everything with fresh eyes again — that actually sounds freeing.",   style: "honest",  votes: 12 },
    { text: "I'd keep going. The body remembers what the mind forgets.",                 style: "brave",   votes: 9  },
    { text: "I'd ask my family to help me rediscover who I am.",                         style: "empathy", votes: 15 },
    { text: "I'd re-read all my notes and pretend they're brand new.",                   style: "funny",   votes: 7  },
  ],
};

const ANSWER_TIME = 45;

// Extra local "what if" prompts for bonus rounds after today's question —
// the backend only ever provides one question per day. usedQuestionIds
// tracks which of these have already been shown this session so "Neue
// Runde" never repeats one back-to-back.
const EXTRA_QUESTIONS: { id: string; text: Record<Lang, string> }[] = [
  {
    id: "extra-1",
    text: {
      DE: "Was wäre wenn du für einen Tag unsichtbar wärst?",
      AR: "ماذا لو كنت غير مرئي ليوم واحد؟",
      EN: "What if you were invisible for a day?",
    },
  },
  {
    id: "extra-2",
    text: {
      DE: "Was wäre wenn Tiere sprechen könnten?",
      AR: "ماذا لو استطاعت الحيوانات التحدث؟",
      EN: "What if animals could talk?",
    },
  },
  {
    id: "extra-3",
    text: {
      DE: "Was wäre wenn du in die Zukunft reisen könntest?",
      AR: "ماذا لو استطعت السفر إلى المستقبل؟",
      EN: "What if you could travel to the future?",
    },
  },
  {
    id: "extra-4",
    text: {
      DE: "Was wäre wenn es kein Geld mehr gäbe?",
      AR: "ماذا لو لم يعد هناك مال؟",
      EN: "What if money no longer existed?",
    },
  },
  {
    id: "extra-5",
    text: {
      DE: "Was wäre wenn du jede Sprache der Welt sprechen könntest?",
      AR: "ماذا لو استطعت التحدث بكل لغات العالم؟",
      EN: "What if you could speak every language in the world?",
    },
  },
];

// Fixed, stable UUIDs for every hardcoded/local prompt (the 5 bonus
// questions above, plus the static per-language fallback shown when no
// real daily question is configured — see `questionText` below). answers
// has a NOT NULL FK to questions.id, so these ids must exist as real rows
// — seeded once via supabase/sql/hardcoded_questions_seed.sql — before an
// answer against them can be inserted. Using a fixed id per prompt (instead
// of generating one per submission) is what lets everyone's answers to the
// same local prompt land on the same question_id, which is what makes them
// show up together in results/feed queries.
const HARDCODED_QUESTION_IDS: Record<string, string> = {
  fallback: "00000000-0000-4000-8000-000000000000",
  "extra-1": "00000000-0000-4000-8000-000000000001",
  "extra-2": "00000000-0000-4000-8000-000000000002",
  "extra-3": "00000000-0000-4000-8000-000000000003",
  "extra-4": "00000000-0000-4000-8000-000000000004",
  "extra-5": "00000000-0000-4000-8000-000000000005",
};

function pickNextExtraQuestion(usedIds: string[], excludeId: string | null) {
  let pool = EXTRA_QUESTIONS.filter((q) => !usedIds.includes(q.id));
  if (pool.length === 0) pool = EXTRA_QUESTIONS.filter((q) => q.id !== excludeId);
  if (pool.length === 0) pool = EXTRA_QUESTIONS;
  return pool[Math.floor(Math.random() * pool.length)];
}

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
  const [answers,  setAnswers]  = useState<Answer[]>(
    SEED_ANSWERS[lang].map((a, i) => ({ ...a, id: `seed-${i}` }))
  );
  const [voted,    setVoted]    = useState<string | null>(null);
  const [xpShown,  setXpShown]  = useState(false);
  const [xpGained, setXpGained] = useState(0);

  // ── Progress: XP / level / streak ──
  const { streakDays, addXP, recordAnswerSubmitted, checkStreakOnOpen } = useProgressStore();
  const { addAnswerToHistory, updateLatestAnswer, answeredQuestionIds, addAnsweredQuestionId } = useAuthStore();
  const currentUser = useAuthStore((s) => s.user);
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
  const [supaQuestion, setSupaQuestion] = useState<{ id: string; text_de: string; text_ar: string; text_en: string | null } | null>(null);
  const [questionLoading, setQuestionLoading] = useState(true);
  const backendLiveRef = useRef(false);
  const [worldStats, setWorldStats] = useState<Record<Style, number> | null>(null);
  // Real Supabase question ids already shown this session — passed to
  // questionsApi.getRandom() so "Neue Runde" never repeats one.
  const usedRealIdsRef = useRef<string[]>([]);

  // ── Local hardcoded pool: only used if Supabase fetch fails ────
  const [usedQuestionIds, setUsedQuestionIds] = useState<string[]>([]);
  const [extraQuestion, setExtraQuestion] = useState<{ id: string; text: Record<Lang, string> } | null>(null);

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

  const questionText = extraQuestion?.text[lang] ?? pickQuestionText(supaQuestion, lang) ?? t.home.question;
  // Same priority as questionText above — always the question_id for
  // whatever prompt is actually on screen, real or hardcoded.
  const effectiveQuestionId = extraQuestion
    ? HARDCODED_QUESTION_IDS[extraQuestion.id]
    : supaQuestion?.id ?? HARDCODED_QUESTION_IDS.fallback;

  // ── Follow buttons on results-phase answer cards ───────────────
  const [followingIds, setFollowingIds] = useState<Set<string>>(new Set());
  const [followBusyId, setFollowBusyId] = useState<string | null>(null);

  // One answer per question per user: if this question's id is already in
  // answeredQuestionIds (persisted across sessions), skip style/answering
  // entirely and land on the voting phase with the question's real
  // answers loaded, instead of letting the same question be answered
  // again. Returns whether it took over the phase, so the caller (mount
  // fetch / handleNewRound / lang reset) can skip its own "style" reset.
  const enterQuestion = async (questionId: string): Promise<boolean> => {
    if (!useAuthStore.getState().answeredQuestionIds.includes(questionId)) return false;
    try {
      const rows = await answersApi.getForQuestion(questionId, undefined, 10);
      const mapped: Answer[] = (rows ?? []).map((r: any) => ({
        id: r.id,
        text: r.text,
        style: (r.style ?? "honest") as Style,
        votes: r.vote_count ?? 0,
        isOwn: r.user_id != null && r.user_id === useAuthStore.getState().user?.id,
        userId: r.user_id ?? null,
        username: r.users?.username ?? null,
        avatarUrl: r.users?.avatar_url ?? null,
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
      // Land on results instead, which always has a working "Neue Runde" exit.
      const hasVotable = mapped.some((a) => !a.isOwn);
      setPhase(hasVotable ? "voting" : "results");
      return true;
    } catch {
      return false;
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

  const isRtl    = lang === "AR";
  const winner   = [...answers].sort((a, b) => b.votes - a.votes)[0];
  const isUrgent = timeLeft <= 10 && timeLeft > 0;

  // ── Sync refs to avoid stale closures in timer callback ───────
  useEffect(() => { inputRef.current = input; }, [input]);
  useEffect(() => { styleRef.current = style; }, [style]);

  // ── Streak check: once per app open, not per lang switch ──────
  useEffect(() => {
    if (checkStreakOnOpen().broken) setStreakBrokenVisible(true);
  }, []);

  // ── Load a random Supabase question on mount, mock fallback ────
  // Previously used questions.getDaily() (is_daily=true AND
  // daily_date=today) — with no row ever flagged that way, this always
  // returned null and silently fell back to the hardcoded prompt, which
  // is why the app "still showed hardcoded local questions." Fetches
  // once per mount (not per lang switch — pickQuestionText re-derives the
  // display text from the same row instead of re-fetching a new one).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      setQuestionLoading(true);
      try {
        const rows = await questionsApi.getRandom([]);
        const row = rows?.[0] ?? null;
        if (cancelled) return;
        setSupaQuestion(row);
        if (row) usedRealIdsRef.current = [row.id];
        await enterQuestion(row?.id ?? HARDCODED_QUESTION_IDS.fallback);
      } catch (err) {
        console.error("[Home] initial random question fetch failed, using hardcoded fallback:", err);
        if (!cancelled) setSupaQuestion(null);
      } finally {
        if (!cancelled) setQuestionLoading(false);
      }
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
  // Guarded to backendLiveRef so this never touches the local mock/bonus
  // round flow, and only replaces state on a non-empty result.
  useEffect(() => {
    if (phase !== "results" || !backendLiveRef.current) return;
    const questionId = effectiveQuestionId;
    let cancelled = false;
    (async () => {
      try {
        const rows = await answersApi.getForQuestion(questionId, undefined, 10);
        if (cancelled || !rows || rows.length === 0) return;
        const mapped: Answer[] = rows.map((r: any) => ({
          id: r.id,
          text: r.text,
          style: (r.style ?? "honest") as Style,
          votes: r.vote_count ?? 0,
          isOwn: r.id === submittedAnswerId.current,
          userId: r.user_id ?? null,
          username: r.users?.username ?? null,
          avatarUrl: r.users?.avatar_url ?? null,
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
  }, [phase]);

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

  // ── Best-effort sync to Supabase — local UI never waits on these ──
  // After the RPC commits, re-fetch the user's row and reconcile
  // useProgressStore with it — the RPC's own award_xp_event (see
  // supabase/sql/security_fix_xp_votes.sql) is the actual source of truth
  // for the amount awarded, and can round/cap differently than the local
  // addXP(10/25/100) optimistic update, so this is what keeps the device
  // store from drifting out of sync with users.xp/level/streak_days.
  const syncXPToBackend = async (eventType: "answer" | "vote" | "win") => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      await auth.awardXP(eventType);
      const fresh = await auth.getUser();
      if (fresh) {
        useProgressStore.getState().setFromDB(
          fresh.xp,
          fresh.level,
          fresh.streak_days,
          fresh.total_answers,
          fresh.streak_last ?? null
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
        style: localAnswer.style,
        language: lang.toLowerCase(),
      });
      submittedAnswerId.current = real.id;
      backendLiveRef.current = true;
      setAnswers((prev) => prev.map((a) => (a.id === localAnswer.id ? { ...a, id: real.id } : a)));

      const recent = await answersApi.getRecent(questionId, real.id, 5);
      const others: Answer[] = (recent ?? []).map((r: any) => ({
        id: r.id,
        text: r.text,
        style: (r.style ?? "honest") as Style,
        votes: r.vote_count ?? 0,
        isOwn: false,
        userId: r.user_id ?? null,
        username: r.users?.username ?? null,
        avatarUrl: r.users?.avatar_url ?? null,
      }));
      // Only swap in the real list once there's at least one other real
      // answer to vote on — being first to answer a hardcoded/bonus
      // question (very common right after seeding) would otherwise
      // collapse the voting screen down to a single disabled "own" card
      // with nothing left to tap, stranding the player mid-round. Keep
      // the local seed answers on screen until real ones exist; the
      // results-phase refetch still picks up real data afterward.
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
        return tv - 1;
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
    setAnswers(SEED_ANSWERS[lang].map((a, i) => ({ ...a, id: `seed-${i}` })));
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
    // The default reset above always lands on "style" — override back to
    // "voting" with real answers if this question was already answered
    // (otherwise a lang toggle would let the same question be answered
    // again, undoing the whole point of answeredQuestionIds).
    enterQuestion(effectiveQuestionId);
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
    pulseChip(s);
    setStyle(s);
    setPhase("answering");
    startTimer();
  };

  // ── Submit ────────────────────────────────────────────────────
  const submitAnswer = () => {
    if (!input.trim() && !style) return;
    stopTimer();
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
  };

  // ── Vote ──────────────────────────────────────────────────────
  const handleVote = (id: string) => {
    if (voted !== null) return;
    setVoted(id);

    const updated = [...answers]
      .map((a) => (a.id === id ? { ...a, votes: a.votes + 1 } : a))
      .sort((a, b) => b.votes - a.votes);
    setAnswers(updated);

    // +25 XP for voting, +100 more on top if the player's own answer wins the round
    const voteXp = addXP(25);
    const winnerNow = updated[0];
    const winXp = winnerNow?.isOwn ? addXP(100) : null;
    const totalXp = voteXp.xpGained + (winXp?.xpGained ?? 0);
    const leveledUp = voteXp.leveledUp || winXp?.leveledUp || false;
    const finalLevel = winXp?.leveledUp ? winXp.newLevel : voteXp.newLevel;

    updateLatestAnswer({ xpDelta: totalXp, won: !!winnerNow?.isOwn });
    syncXPToBackend("vote");
    if (winnerNow?.isOwn) syncXPToBackend("win");
    syncVoteToBackend(id);

    setTimeout(() => {
      setPhase("results");
      animateXP(totalXp);
      if (leveledUp) triggerLevelUp(finalLevel);
    }, 800);
  };

  const animateXP = (amount: number) => {
    setXpGained(amount);
    setXpShown(true);
    Animated.parallel([
      Animated.timing(xpAnim,  { toValue: 1, duration: 500, useNativeDriver: true }),
      Animated.timing(xpSlide, { toValue: 0, duration: 400, useNativeDriver: true }),
    ]).start();
  };

  // ── New round: load the next bonus question, never repeat the last one ──
  const handleNewRound = async () => {
    stopTimer();
    setQuestionLoading(true);
    let resolvedId: string;
    try {
      const rows = await questionsApi.getRandom(usedRealIdsRef.current);
      const row = rows?.[0] ?? null;
      if (!row) throw new Error("no more random questions available");
      usedRealIdsRef.current = [...usedRealIdsRef.current, row.id];
      setSupaQuestion(row);
      setExtraQuestion(null);
      resolvedId = row.id;
    } catch (err) {
      console.error("[Home] Neue Runde: random question fetch failed, using local pool:", err);
      const next = pickNextExtraQuestion(usedQuestionIds, extraQuestion?.id ?? null);
      setUsedQuestionIds((prev) => [...prev, next.id]);
      setExtraQuestion(next);
      setSupaQuestion(null);
      resolvedId = HARDCODED_QUESTION_IDS[next.id];
    } finally {
      setQuestionLoading(false);
    }

    setFollowingIds(new Set());
    // Land on "voting" with real answers instead of "style" if this
    // question (possibly a repeat from a previous session, though
    // usedRealIdsRef makes that unlikely within one session) was already
    // answered.
    const alreadyAnswered = await enterQuestion(resolvedId);
    if (!alreadyAnswered) {
      setPhase("style");
      setStyle(null);
      setInput("");
      setVoted(null);
      setXpShown(false);
      setXpGained(0);
      setAnswers(SEED_ANSWERS[lang].map((a, i) => ({ ...a, id: `seed-${i}` })));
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

  return (
    <View style={styles.root}>
      {/* ── Full-screen atmosphere tint (behind everything) ── */}
      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFillObject, { backgroundColor: tintBgColor, opacity: tintOpacity }]}
      />

      {/* ── Main content ─────────────────────────────────── */}
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <ScrollView
          contentContainerStyle={[styles.content, { paddingTop: insets.top + 12 }]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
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

            {/* ── LIVE banner slot ──────────────────────────── */}
            {isLiveEventActive && (
              <LiveBanner lang={lang} onPress={() => router.push("/(tabs)/play/starduell")} />
            )}

            {/* ── Question card ─────────────────────────────── */}
            {/* Outer: native scale (transform only) */}
            <Animated.View style={{ transform: [{ scale: cardScaleAnim }], marginBottom: Spacing.lg }}>
              {/* Shadow lives on a plain View, never on an Animated.View —
                  see the accentColorHex comment above for why. Must NOT have
                  overflow:hidden (that clips the shadow) and needs a matching
                  backgroundColor + borderRadius so iOS still casts a proper
                  rounded shadow instead of a hard-edged square. */}
              <View style={[styles.questionCardShadow, { backgroundColor: Colors.surface, shadowColor: accentColorHex }]}>
                {/* Inner: animated borderColor (color IS natively animatable; borderWidth is not) */}
                <Animated.View style={[
                  styles.questionCard,
                  { marginBottom: 0, borderColor: accentColor },
                ]}>
                  {/* Animated accent bar */}
                  <Animated.View style={[styles.accentBar, { backgroundColor: accentColor }]} />
                  {/* Urgency pulse: fixed-width border overlay, opacity-animated */}
                  <Animated.View pointerEvents="none" style={[
                    styles.cardBorderPulse,
                    { borderColor: accentColor, opacity: cardBorderAnim },
                  ]} />
                  <Text style={[styles.qLabel, isRtl && styles.rtl]}>{t.home.questionLabel}</Text>
                  {questionLoading ? (
                    <ActivityIndicator style={styles.qLoading} size="small" color={Colors.accent} />
                  ) : (
                    <Text style={[styles.qText, isRtl && styles.rtl]}>{questionText}</Text>
                  )}
                </Animated.View>
              </View>
            </Animated.View>

            {/* ── Timer bar (answering phase) ───────────────── */}
            {phase === "answering" && (
              <View style={[styles.timerRow, flexRow(isRtl)]}>
                <View style={[styles.timerTrack, isRtl && { transform: [{ scaleX: -1 }] }]}>
                  {/* Base: accent-colored fill */}
                  <Animated.View style={[styles.timerFill, {
                    width: progressAnim.interpolate({ inputRange: [0, 1], outputRange: ["0%", "100%"] }),
                    backgroundColor: accentColor,
                  }]} />
                  {/* Urgency: red overlay fades in when time ≤ 10s */}
                  <Animated.View style={[
                    styles.timerFill,
                    {
                      width: progressAnim.interpolate({ inputRange: [0, 1], outputRange: ["0%", "100%"] }),
                      backgroundColor: Colors.red,
                      opacity: urgencyAnim,
                    },
                  ]} />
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
                      style={[styles.styleCardWrap, { transform: [{ scale: chipScales[key] }] }]}
                    >
                      <TouchableOpacity
                        style={[styles.styleCard, { borderColor: color + "55" }]}
                        onPress={() => handleStyleSelect(key)}
                        activeOpacity={1}
                      >
                        <View style={[styles.styleIconWrap, { backgroundColor: color + "22" }]}>
                          <Text style={styles.styleIcon}>{emoji}</Text>
                        </View>
                        <Text style={[styles.styleCardLabel, { color: Colors.text }]}>{t.common.styles[key]}</Text>
                        <Text style={[styles.styleCardSub, { color: Colors.muted }]}>{t.solo.timer45}</Text>
                      </TouchableOpacity>
                    </Animated.View>
                  ))}
                </View>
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

            {/* ═══════════════════════════════════════════════
                PHASE: VOTING — answers only become visible here,
                i.e. only after the player has submitted their own.
            ═══════════════════════════════════════════════ */}
            {phase === "voting" && (
              <View>
                <Text style={[styles.sectionLabel, isRtl && styles.rtl]}>
                  {t.common.voteForBest}
                </Text>
                {answers.map((a) => {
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
                      onPress={() => !a.isOwn && handleVote(a.id)}
                      activeOpacity={a.isOwn || voted !== null ? 1 : 0.75}
                      disabled={!!a.isOwn || voted !== null}
                    >
                      <View style={[styles.answerTop, flexRow(isRtl)]}>
                        <View style={[styles.styleBadge, { backgroundColor: m.color + "22" }]}>
                          <Text style={styles.styleBadgeEmoji}>{m.emoji}</Text>
                          <Text style={[styles.styleBadgeTxt, { color: m.color }]}>{t.common.styles[a.style]}</Text>
                        </View>
                        {a.isOwn
                          ? <Text style={styles.ownTag}>{t.common.ownTag}</Text>
                          : <Text style={[styles.voteHint, voted !== null && styles.voteHintHidden]}>
                              {t.common.voteHint}
                            </Text>
                        }
                      </View>
                      <Text style={[styles.answerTxt, isRtl && styles.rtl]}>{a.text}</Text>
                      {isVoted && <Text style={styles.votedMark}>❤️ {t.common.yourPick}</Text>}
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}

            {/* ═══════════════════════════════════════════════
                PHASE: RESULTS
            ═══════════════════════════════════════════════ */}
            {phase === "results" && (
              <View>
                {xpShown && (
                  // Shadow on a plain wrapper; the Animated.View only carries
                  // opacity/transform (see accentColorHex comment above).
                  <Animated.View style={{ opacity: xpAnim, transform: [{ translateY: xpSlide }] }}>
                    <View style={styles.xpBadge}>
                      <Text style={styles.xpText}>{t.progress.xpGained(xpGained)}</Text>
                    </View>
                  </Animated.View>
                )}

                <Text style={[styles.sectionLabel, isRtl && styles.rtl]}>{t.solo.bestAnswer}</Text>
                {winner && (
                  <View style={styles.winnerCard}>
                    <View style={styles.winnerGlow} />
                    {(() => {
                      const m = STYLE_META.find((s) => s.key === winner.style)!;
                      return (
                        <>
                          <View style={[styles.styleBadge, { backgroundColor: m.color + "22", marginBottom: Spacing.sm }]}>
                            <Text style={styles.styleBadgeEmoji}>{m.emoji}</Text>
                            <Text style={[styles.styleBadgeTxt, { color: m.color }]}>{t.common.styles[winner.style]}</Text>
                          </View>
                          <Text style={[styles.winnerTxt, isRtl && styles.rtl]}>{winner.text}</Text>
                          <Text style={styles.winnerVotes}>❤️ {winner.votes} {t.solo.votes}</Text>
                        </>
                      );
                    })()}
                  </View>
                )}

                <Text style={[styles.sectionLabel, { marginTop: Spacing.lg }, isRtl && styles.rtl]}>
                  {t.solo.allResults}
                </Text>
                {[...answers].sort((a, b) => b.votes - a.votes).map((a, i) => {
                  const m = STYLE_META.find((s) => s.key === a.style)!;
                  const total = answers.reduce((sum, x) => sum + x.votes, 0);
                  const pct = total > 0 ? Math.round((a.votes / total) * 100) : 0;
                  return (
                    <View key={a.id} style={[styles.resultRow, flexRow(isRtl), a.isOwn && styles.answerCardOwn]}>
                      <Text style={styles.rank}>#{i + 1}</Text>
                      <View style={styles.resultBody}>
                        <View style={[styles.answerTop, flexRow(isRtl), { marginBottom: 4 }]}>
                          <View style={[styles.styleBadge, { backgroundColor: m.color + "22" }]}>
                            <Text style={styles.styleBadgeEmoji}>{m.emoji}</Text>
                            <Text style={[styles.styleBadgeTxt, { color: m.color }]}>{t.common.styles[a.style]}</Text>
                          </View>
                          {a.isOwn && <Text style={styles.ownTag}>{t.common.ownTag}</Text>}
                          {/* Names only ever appear here, in the post-vote results view —
                              never during "voting" phase, where answers stay anonymous. */}
                          {!a.isOwn && a.userId && a.username && (
                            <View style={[styles.playerFollowGroup, flexRow(isRtl)]}>
                              <TouchableOpacity
                                style={[styles.playerLinkRow, flexRow(isRtl)]}
                                onPress={() => router.push(`/player/${a.userId}`)}
                                activeOpacity={0.7}
                              >
                                <Avatar uri={a.avatarUrl} label={a.username} size={18} />
                                <Text style={styles.playerLink}>@{a.username}</Text>
                              </TouchableOpacity>
                              {currentUser && (() => {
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
                          )}
                        </View>
                        <Text style={[styles.answerTxt, isRtl && styles.rtl]}>{a.text}</Text>
                        <View style={[styles.resultBarRow, flexRow(isRtl)]}>
                          <View style={[styles.resultTrack, isRtl && { transform: [{ scaleX: -1 }] }]}>
                            <View style={[styles.resultFill, { width: `${pct}%`, backgroundColor: m.color }]} />
                          </View>
                          <Text style={[styles.resultPct, { color: m.color }]}>{pct}%</Text>
                        </View>
                      </View>
                    </View>
                  );
                })}

                {worldStats && <WorldEmotionBar lang={lang} stats={worldStats} />}

                <View style={styles.playAgainWrap}>
                  {/* Shadow on a plain wrapper — see accentColorHex comment above */}
                  <View style={[styles.playAgainBtnShadow, { backgroundColor: accentColorHex }]}>
                    <AnimatedTouchable
                      style={[styles.playAgainBtn, { backgroundColor: accentColor }]}
                      onPress={handleNewRound}
                      activeOpacity={0.85}
                    >
                      <Text style={styles.playAgainTxt}>{t.common.newRound}</Text>
                    </AnimatedTouchable>
                  </View>
                </View>

                <CliffhangerCard lang={lang} />
              </View>
            )}

            <ProfileBanner lang={lang} />

          </Animated.View>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* ── EDGE GLOW: 3px screen-edge strips (on top of content) ── */}
      <Animated.View pointerEvents="none" style={[styles.edgeTop,    { backgroundColor: accentColor, opacity: edgeGlowOpacity }]} />
      <Animated.View pointerEvents="none" style={[styles.edgeBottom, { backgroundColor: accentColor, opacity: edgeGlowOpacity }]} />
      <Animated.View pointerEvents="none" style={[styles.edgeLeft,   { backgroundColor: accentColor, opacity: edgeGlowOpacity }]} />
      <Animated.View pointerEvents="none" style={[styles.edgeRight,  { backgroundColor: accentColor, opacity: edgeGlowOpacity }]} />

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

      {/* ── STREAK BROKEN modal ──────────────────────────────── */}
      {streakBrokenVisible && (
        <View style={styles.modalScrim}>
          <View style={styles.modalCard}>
            <Text style={styles.modalIcon}>💔</Text>
            <Text style={[styles.modalTitle, isRtl && styles.rtl]}>{t.progress.streakBrokenTitle}</Text>
            <Text style={[styles.modalMsg, isRtl && styles.rtl]}>{t.progress.streakBrokenMsg}</Text>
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
    </View>
  );
}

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
      <Text style={[cliffStyles.blurredTitle, isRtl && styles.rtl]} numberOfLines={1}>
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
        <Text style={[bannerStyles.msg, isRtl && bannerStyles.rtl]}>{t.home.profileMsg}</Text>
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

  questionCard: { backgroundColor: Colors.surface, borderRadius: BorderRadius.xl, padding: Spacing.lg, marginBottom: Spacing.lg, borderWidth: 1, borderColor: Colors.border, overflow: "hidden" },
  // Shadow wrapper for questionCard — kept separate (see the Animated.View
  // usage above) and deliberately has NO overflow:hidden, unlike
  // questionCard itself.
  questionCardShadow: { borderRadius: BorderRadius.xl, shadowOffset: { width: 0, height: 0 }, shadowRadius: 20, shadowOpacity: 0.2, elevation: 8 },
  cardBorderPulse: { ...StyleSheet.absoluteFillObject, borderRadius: BorderRadius.xl, borderWidth: 2.5 },
  accentBar:    { position: "absolute", top: 0, left: 0, right: 0, height: 3 },
  qLabel:       { ...Typography.label, color: Colors.accent, textTransform: "uppercase", letterSpacing: 1.5, marginBottom: Spacing.sm, marginTop: 2 },
  qText:        { fontSize: 20, fontWeight: "700", color: Colors.text, lineHeight: 28, letterSpacing: -0.2 },
  qLoading:     { alignSelf: "flex-start", marginVertical: 6 },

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

  answerCard:      { backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, padding: Spacing.md, marginBottom: Spacing.sm, borderWidth: 1, borderColor: Colors.border, gap: Spacing.sm },
  answerCardOwn:   { borderColor: Colors.accent, backgroundColor: "rgba(109,40,217,0.08)" },
  answerCardVoted: { borderColor: "#BE185D", backgroundColor: "rgba(190,24,93,0.07)" },
  answerTop:       { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  styleBadge:      { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: BorderRadius.full, paddingHorizontal: 10, paddingVertical: 4 },
  styleBadgeEmoji: { fontSize: 13 },
  styleBadgeTxt:   { ...Typography.caption, fontWeight: "600" },
  ownTag:          { ...Typography.caption, color: Colors.accent, fontWeight: "700" },
  playerFollowGroup: { alignItems: "center", gap: 8 },
  playerLinkRow:   { alignItems: "center", gap: 4 },
  playerLink:      { ...Typography.caption, color: Colors.accent, fontWeight: "700", textDecorationLine: "underline" },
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

  xpBadge: { alignSelf: "center", backgroundColor: Colors.accent, borderRadius: BorderRadius.full, paddingHorizontal: 24, paddingVertical: 10, marginBottom: Spacing.lg, shadowColor: Colors.accent, shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.5, shadowRadius: 16, elevation: 8 },
  xpText:  { fontSize: 22, fontWeight: "900", color: "#fff", letterSpacing: -0.5 },

  winnerCard: { backgroundColor: Colors.surface, borderRadius: BorderRadius.xl, padding: Spacing.lg, borderWidth: 1, borderColor: Colors.amber, marginBottom: Spacing.lg, overflow: "hidden" },
  winnerGlow: { position: "absolute", top: 0, left: 0, right: 0, height: 3, backgroundColor: Colors.amber },
  winnerTxt:  { fontSize: 18, fontWeight: "700", color: Colors.text, lineHeight: 26, marginBottom: Spacing.sm },
  winnerVotes:{ ...Typography.caption, color: Colors.amber, fontWeight: "700" },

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

  rtl: { textAlign: "right", writingDirection: "rtl" },
});
