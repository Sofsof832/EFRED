// store/index.ts
// Zustand global state — minimal but complete

import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { levelForXP } from "../lib/leveling";
import { nextStreakOnAnswer, setStreakSaveAvailable, streakBrokenOnOpen, streakSaveAvailable } from "../lib/streakSave";
import { removeKeysForQuestions } from "../lib/dailyAnswerGuard";

// ── Types ─────────────────────────────────────────────────────

export interface User {
  id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  language: "de" | "ar" | "en";
  tier: "junior" | "standard" | "adult";
  subscription: "free" | "premium";
  xp: number;
  level: number;
  streak_days: number;
  total_answers: number;
  total_wins: number;
  // Loaded via the is_admin() RPC on login/sync (see app/_layout.tsx) —
  // never a column read directly off users, and never trusted for
  // destructive actions, which are re-checked server-side by the admin
  // RPCs themselves (see supabase/sql/admin_setup.sql). This flag only
  // ever gates local UI (the hidden Admin tab).
  isAdmin: boolean;
}

export interface Question {
  id: string;
  text_de: string;
  text_ar: string;
  tier: string;
  category: string;
}

export interface Answer {
  id: string;
  user_id: string | null;
  guest_name?: string | null;
  text: string;
  style: string | null;
  vote_count: number;
  is_winner: boolean;
  // Set by close_round (room-actions) on a Party winner: the XP actually
  // credited, combo bonus included. Undefined until then / elsewhere.
  xp_earned?: number;
  users?: { username: string; avatar_url: string | null; level: number };
}

export interface Room {
  id: string;
  code: string;
  // null only for a guest-created duel (2er, max_players=2) room — see
  // room-actions/index.ts's create_room and isRoomHost. Every other mode/
  // size still always has a real host_id, unchanged.
  host_id: string | null;
  // Set only alongside a null host_id above — the guest host's nickname
  // (same free-text convention as room_participants.guest_name).
  host_guest_name?: string | null;
  question_id: string | null;
  mode: string;
  tier: string;
  round_number: number;
  total_rounds: number;
  // Room capacity (8 for Crew/whosaidit/impostor/guessme, 100 for Big
  // Party, 2 for Couple) — a column every room row already carries.
  max_players?: number;
  is_active: boolean;
  is_live_event: boolean;
  creator_handle: string | null;
  // Arena (see lib/arenas.ts) the host picked at create_room time — null
  // means "Gemischt" (no category filter). Couple rooms never set this;
  // they derive their category from round_number instead (see
  // coupleCategoryForRound in supabase/functions/room-actions/index.ts).
  category?: string | null;
  // 'lobby' before the host starts the game, 'playing' for the duration of
  // the match, 'scoring' for the brief window close_round holds an
  // exclusive claim on a round while it marks winners/awards XP (see
  // room-actions/index.ts — this is what makes it idempotent under
  // concurrent calls; a tie is resolved in the same call, no separate
  // hold), 'guessing' ("Wer hat das gesagt?" only — every player is
  // assigning authors to anonymous answers; see
  // rooms.closeAnswering/submitGuesses/closeGuessingRound in
  // lib/supabase.ts), 'accusing' ("Der Hochstapler" only — every player
  // has answered their own assigned question variant and is now voting on
  // who they think got the odd one out; see
  // rooms.closeImpostorAnswering/submitImpostorVote/closeImpostorRound in
  // lib/supabase.ts), 'ended' once the final round's close_round (or
  // whosaidit's/impostor's advance_round) has run. Host-driven only (see
  // rooms.startGame / rooms.closeRound in lib/supabase.ts).
  // 'closed' — new, host force-ended the room early via room-actions'
  // end_room (supabase/sql/room_force_end.sql), distinct from a
  // genuinely completed round's 'ended' — see party.tsx's room.phase ===
  // 'closed' effect for why those two need different client handling.
  phase: "lobby" | "playing" | "scoring" | "guessing" | "accusing" | "predicting" | "judging" | "ended" | "closed";
  // Bumped to now() by the host's "Continue" tap leaving the scoreboard
  // (room-actions/index.ts's advance_round, called from party.tsx's
  // handleNewRound) — a real column, not a bare Realtime broadcast, so a
  // client whose socket briefly dropped still catches up via the same
  // `rooms` UPDATE subscription round-end (round_number/phase) already
  // relies on, instead of being stuck on the scoreboard forever.
  round_advanced_at?: string | null;
  // Round number the host last used their "⏭️ Frage überspringen" skip on
  // (see room-actions/index.ts's skip_question) — capped at 1/round by
  // comparing this to round_number: still equal means this round's skip
  // is used, a mismatch (new round) means a fresh skip is available again.
  // null/undefined means never skipped at all this game.
  question_skipped_round?: number | null;
  // Answering countdown per room (supabase/sql/party_rescue.sql): null/
  // absent = "entspannt", no countdown — the default for every new room;
  // a number = "mit Zeitdruck", seconds per answer. The host sets it in
  // the lobby (rooms.setRoomTimer). Read via lib/partyFlow.ts
  // roomTimerSeconds, never directly.
  timer_seconds?: number | null;
}

export interface Participant {
  id: string;
  room_id: string;
  user_id: string | null;
  guest_name: string | null;
  score: number;
  is_ready: boolean;
  // Joined from users — not columns on room_participants itself.
  username?: string | null;
  avatar_url?: string | null;
}

// ── Date helpers ────────────────────────────────────────────
// Calendar days in local time, not raw ms/86400000, so DST transitions
// can't shift a streak by a day. Shared by the Auth Store's answerHistory
// streak calc below and the Progress Store's streak calc further down.

function todayStr(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function daysBetween(a: string, b: string): number {
  const [ay, am, ad] = a.split("-").map(Number);
  const [by, bm, bd] = b.split("-").map(Number);
  const da = new Date(ay, am - 1, ad).getTime();
  const db = new Date(by, bm - 1, bd).getTime();
  return Math.round((db - da) / 86400000);
}

// ── Auth Store ───────────────────────────────────────────────

export interface AnswerHistoryEntry {
  question: string;
  answer: string;
  // Null for daily/Heute answers since Phase 2 (no more self-picked
  // style) — still a real value for Solo/Party/Whosaidit/Impostor/
  // Guessme, which keep their own style mechanics untouched.
  style: string | null;
  xp: number;
  date: string;
  won: boolean;
}

// Current streak computed from answerHistory alone (not Supabase) — the
// count of consecutive local calendar days, ending at the most recent
// entry, that have at least one answer. Gated to today/yesterday: if the
// most recent entry is older than that, the streak has lapsed and this
// returns 0 (matches the flame-icon semantics used elsewhere).
export function computeStreakDays(history: AnswerHistoryEntry[]): number {
  const days = Array.from(new Set(history.map((e) => todayStr(new Date(e.date))))).sort().reverse();
  if (days.length === 0) return 0;
  if (daysBetween(days[0], todayStr()) > 1) return 0;

  let streak = 1;
  for (let i = 1; i < days.length; i++) {
    if (daysBetween(days[i], days[i - 1]) === 1) streak++;
    else break;
  }
  return streak;
}

interface AuthState {
  user: User | null;
  isLoading: boolean;
  hasHydrated: boolean;
  answerHistory: AnswerHistoryEntry[];
  // Ids of questions this user has already submitted an answer to
  // (Today screen) — persisted so the same question can't be answered
  // twice, even across app restarts / different sessions.
  answeredQuestionIds: string[];
  // A guest's typed-but-unsent daily/catch-up answer, held across the
  // "create a profile to answer" prompt (see app/(tabs)/index.tsx's
  // submitAnswer and components/WeeklyArchive.tsx's handleCatchUpSubmit —
  // daily_answers_require_account.sql requires an account for room_id IS
  // NULL answers now). Persisted (not just component state) so it
  // survives the navigation to Profile and, on native, the app being
  // backgrounded while they check email for a confirmation link. Keyed by
  // questionId so the consuming screen only restores it into the matching
  // question, never a stale draft for a different day. One slot only —
  // starting a second draft (e.g. abandoning this prompt and opening a
  // different catch-up question) silently replaces it, matching "you can
  // only be composing one held answer at a time."
  // dailyDate: the publication the draft was written for (Heute: today's
  // questions.daily_date, Weekly Archive: the archived day) — a question can
  // be published again later. Absent on drafts saved by older app versions.
  pendingAnswerDraft: { questionId: string; dailyDate?: string | null; text: string; style: string | null } | null;
  setPendingAnswerDraft: (draft: { questionId: string; dailyDate?: string | null; text: string; style: string | null } | null) => void;
  // Gates the sell-focused "create an account" nudge (lib/signupNudge.ts)
  // to once per app session, across every trigger — answering, reacting,
  // commenting, following, reporting/blocking. Whichever a guest touches
  // first shows the (action-specific) prompt; every other trigger for the
  // rest of the session is a no-op, so browsing and tapping around never
  // stacks up repeat prompts. Deliberately left out of partialize below so
  // it resets on cold launch instead of persisting forever; a returning
  // guest who dismissed it yesterday should see it again today, just not
  // on every tap within the same session.
  hasShownSignupNudge: boolean;
  setHasShownSignupNudge: (v: boolean) => void;
  setUser: (user: User | null) => void;
  setLoading: (loading: boolean) => void;
  updateXP: (xp: number, level: number) => void;
  setHasHydrated: (hasHydrated: boolean) => void;
  addAnswerToHistory: (entry: AnswerHistoryEntry) => void;
  // Patches the most recently added entry once a round's vote outcome is
  // known — entries are saved at submit time, before that's decided.
  updateLatestAnswer: (patch: { xpDelta?: number; won?: boolean }) => void;
  // Takes back the optimistic history entry of an answer the server then
  // rejected as a duplicate (one answer per publication — app/(tabs)/
  // index.tsx syncAnswerToBackend). Matched by the entry's own ISO date.
  removeAnswerFromHistory: (date: string) => void;
  addAnsweredQuestionId: (questionId: string) => void;
  // Admin screen "clear answers" actions (app/(tabs)/admin/index.tsx) —
  // wipes this device's local answered-question cache only. Distinct from
  // resetAuth: this doesn't touch `user`/answerHistory, and is meant to be
  // callable while still signed in. Also flips pendingAnswersReset (below)
  // so an already-mounted Home/Heute screen actually notices — Expo
  // Router tabs stay mounted across tab switches, so without this signal
  // Home would keep showing its stale "already answered" phase/dailyIndex
  // for today's questions even though answeredQuestionIds is now empty.
  clearAnsweredQuestionIds: () => void;
  // answeredQuestionIds holds "<questionId>@<daily_date>" keys (one per
  // publication answered on this device — lib/dailyAnswerGuard.ts
  // publicationKey); older app versions stored bare question ids.
  // Admin screen "🔄 Neue Runde starten" (app/(tabs)/admin/index.tsx) —
  // narrower than clearAnsweredQuestionIds: removes only today's 3 daily
  // questions' entries, matched by question id in either format (after
  // their DB answer rows are deleted too) instead of
  // wiping this device's entire answered-question cache, so other test
  // data (bonus-round answers, older daily questions) isn't disturbed.
  // Also flips pendingAnswersReset, same as clearAnsweredQuestionIds, so
  // an already-mounted Home/Heute screen notices.
  removeAnsweredQuestionIds: (questionIds: string[]) => void;
  // One-shot signal consumed by Home/Heute (app/(tabs)/index.tsx): reset
  // local round/daily-question state (phase, dailyIndex, supaQuestion)
  // back to a fresh, re-answerable one. Same pattern as useProgressStore's
  // pendingWin/pendingEvolution — set by the producer (here), cleared by
  // the consumer once acted on. Deliberately left out of partialize below:
  // it's a one-shot signal, not state to persist.
  pendingAnswersReset: boolean;
  setPendingAnswersReset: (v: boolean) => void;
  // Logout and account deletion: wipes local auth state (and, via
  // useProgressStore.reset(), local XP/level/streak) so no stale
  // user/history/progress survives into whichever account signs in next
  // on this device.
  resetAuth: () => void;
}

// AsyncStorage reads are async even on web, so `user` briefly reads as null
// on load before a persisted session rehydrates. `hasHydrated` lets UI that
// must never flash a logged-out state (e.g. ProfileBanner) wait for the
// real answer instead of the default one.
export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      user: null,
      isLoading: true,
      hasHydrated: false,
      answerHistory: [],
      answeredQuestionIds: [],
      pendingAnswersReset: false,
      pendingAnswerDraft: null,
      setPendingAnswerDraft: (pendingAnswerDraft) => set({ pendingAnswerDraft }),
      hasShownSignupNudge: false,
      setHasShownSignupNudge: (hasShownSignupNudge) => set({ hasShownSignupNudge }),
      setUser: (user) => set({ user }),
      setLoading: (isLoading) => set({ isLoading }),
      updateXP: (xp, level) =>
        set((state) => ({
          user: state.user ? { ...state.user, xp, level } : null,
        })),
      setHasHydrated: (hasHydrated) => set({ hasHydrated }),
      addAnswerToHistory: (entry) =>
        set((state) => ({ answerHistory: [entry, ...state.answerHistory] })),
      updateLatestAnswer: (patch) =>
        set((state) => {
          if (state.answerHistory.length === 0) return state;
          const [latest, ...rest] = state.answerHistory;
          return {
            answerHistory: [
              { ...latest, xp: latest.xp + (patch.xpDelta ?? 0), won: patch.won ?? latest.won },
              ...rest,
            ],
          };
        }),
      removeAnswerFromHistory: (date) =>
        set((state) => ({ answerHistory: state.answerHistory.filter((e) => e.date !== date) })),
      addAnsweredQuestionId: (questionId) =>
        set((state) =>
          state.answeredQuestionIds.includes(questionId)
            ? state
            : { answeredQuestionIds: [...state.answeredQuestionIds, questionId] }
        ),
      clearAnsweredQuestionIds: () => set({ answeredQuestionIds: [], pendingAnswersReset: true }),
      removeAnsweredQuestionIds: (questionIds) =>
        set((state) => ({
          answeredQuestionIds: removeKeysForQuestions(state.answeredQuestionIds, questionIds),
          pendingAnswersReset: true,
        })),
      setPendingAnswersReset: (pendingAnswersReset) => set({ pendingAnswersReset }),
      resetAuth: () => {
        set({ user: null, answerHistory: [], answeredQuestionIds: [], pendingAnswerDraft: null });
        useProgressStore.getState().reset();
      },
    }),
    {
      name: "efred-auth",
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (state) => ({
        user: state.user,
        answerHistory: state.answerHistory,
        answeredQuestionIds: state.answeredQuestionIds,
        pendingAnswerDraft: state.pendingAnswerDraft,
      }),
      onRehydrateStorage: () => (state) => {
        state?.setHasHydrated(true);
      },
    }
  )
);

// ── Game Store ───────────────────────────────────────────────

interface GameState {
  currentQuestion: Question | null;
  myAnswer: Answer | null;
  answers: Answer[];
  hasVoted: boolean;
  votedAnswerId: string | null;
  phase: "question" | "answering" | "voting" | "results";
  timeLeft: number;

  setQuestion: (q: Question | null) => void;
  setMyAnswer: (a: Answer | null) => void;
  setAnswers: (answers: Answer[]) => void;
  addAnswer: (answer: Answer) => void;
  updateVotes: (answer_id: string, vote_count: number) => void;
  setHasVoted: (voted: boolean, answerId?: string) => void;
  setPhase: (phase: GameState["phase"]) => void;
  setTimeLeft: (t: number) => void;
  resetRound: () => void;
}

export const useGameStore = create<GameState>()((set) => ({
  currentQuestion: null,
  myAnswer: null,
  answers: [],
  hasVoted: false,
  votedAnswerId: null,
  phase: "question",
  timeLeft: 45,

  setQuestion: (currentQuestion) => set({ currentQuestion }),
  setMyAnswer: (myAnswer) => set({ myAnswer }),
  setAnswers: (answers) => set({ answers }),
  addAnswer: (answer) =>
    set((state) => ({
      answers: state.answers.find((a) => a.id === answer.id)
        ? state.answers
        : [...state.answers, answer],
    })),
  updateVotes: (answer_id, vote_count) =>
    set((state) => ({
      answers: state.answers.map((a) =>
        a.id === answer_id ? { ...a, vote_count } : a
      ),
    })),
  setHasVoted: (hasVoted, votedAnswerId) =>
    set({ hasVoted, votedAnswerId: votedAnswerId ?? null }),
  setPhase: (phase) => set({ phase }),
  setTimeLeft: (timeLeft) => set({ timeLeft }),
  resetRound: () =>
    set({
      myAnswer: null,
      answers: [],
      hasVoted: false,
      votedAnswerId: null,
      phase: "question",
      timeLeft: 45,
    }),
}));

// ── Language Store ───────────────────────────────────────────

type LangCode = "DE" | "AR" | "EN";

interface LangState {
  lang: LangCode;
  setLang: (lang: LangCode) => void;
}

export const useLangStore = create<LangState>()(
  persist(
    (set) => ({
      lang: "EN",
      setLang: (lang) => set({ lang }),
    }),
    {
      name: "efred-lang",
      storage: createJSONStorage(() => AsyncStorage),
    }
  )
);

// ── Progress Store (XP, level, streak) ────────────────────────
// todayStr/daysBetween are defined above, shared with the Auth Store's
// computeStreakDays.

interface AddXPResult {
  xpGained: number;
  newXp: number;
  newLevel: number;
  leveledUp: boolean;
}

interface ProgressState {
  xp: number;
  level: number;
  streakDays: number;
  streakLastDate: string | null;
  totalAnswers: number;
  // Set by setFromDB when a fresh DB sync finds the level higher than this
  // device's last-known (persisted) level — i.e. the player leveled up
  // somewhere this device didn't celebrate (Party win, daily win, reaction
  // XP, another device). Heute (app/(tabs)/index.tsx) watches this to play
  // its "Level N!" celebration, then clears it. Deliberately
  // left out of partialize below: it's a one-shot signal, not state to persist.
  pendingEvolution: boolean;
  // Set by Home/Solo/Party the instant the local player's own answer is
  // revealed as a round's winner — profile.tsx may not even be mounted at
  // that moment (the player is on the play screen), so this durable flag
  // (same pattern as pendingEvolution) is what lets the companion's 'win'
  // reaction still fire the next time Profile is opened, instead of a
  // screen-lifetime watcher that only fires if Profile happens to already
  // be mounted in the background.
  pendingWin: boolean;
  // Consecutive round wins (Home/Solo/Party alike), reset by any loss or
  // tie. Drives both the combo badge and the XP multiplier (see
  // comboMultiplierForStreak below). For guests this is the only copy that
  // exists; for signed-in players, setFromDB's winStreak param keeps it in
  // lockstep with users.win_streak (the server is authoritative there,
  // same reasoning as xp/level/streakDays elsewhere in this store).
  winStreak: number;
  // Local calendar date (todayStr()) of the last daily-question skip, or
  // null — caps skipping daily questions per day (see Heute's "Karte
  // abwerfen" in app/(tabs)/index.tsx). Device-local only, same as
  // streakLastDate: there's no server-side skip record, a skip never
  // touches the `answers` table at all.
  lastSkipDate: string | null;
  // How many skips were used on lastSkipDate (5-card day: 2 allowed, see
  // lib/dailyFive.ts skipsPerDay). Missing in state persisted before the
  // 5-card day -> a skip on lastSkipDate counts as 1.
  skipsOnLastSkipDate?: number;

  addXP: (amount: number) => AddXPResult;
  // saved: the Plus Streak-Schutz forgave one missed day (lib/streakSave.ts).
  recordAnswerSubmitted: () => { days: number; changed: boolean; saved?: boolean };
  checkStreakOnOpen: () => { broken: boolean };
  // Call once per concluded round (Home/Solo/Party), win or not — increments
  // winStreak on a win, resets it to 0 otherwise. Returns the new streak so
  // callers can immediately compute this round's XP multiplier without a
  // second read (state updates aren't visible synchronously via get()).
  recordRoundResult: (won: boolean) => { streak: number };
  // True while today's skips (default 1, 2 on a 5-card day) aren't used up.
  canSkipToday: (maxPerDay?: number) => boolean;
  // Counts one of today's skips — call once, when the player actually
  // taps "Karte abwerfen", not just when the button renders.
  recordSkip: () => void;
  // Supabase is the single source of truth for xp/level/streak/total
  // answers — called on login and after every XP-awarding action so this
  // device's copy can never drift from users.xp / users.streak_days /
  // users.total_answers. streakLastDate and winStreak are optional: pass
  // them (from users.streak_last / users.win_streak) whenever known, since
  // leaving them stale would make the next recordAnswerSubmitted()/combo
  // badge miscompute instead of just extending what was just seeded from
  // the DB.
  setFromDB: (
    xp: number,
    level: number,
    streakDays: number,
    totalAnswers: number,
    streakLastDate?: string | null,
    winStreak?: number
  ) => void;
  // Account deletion: this device's local XP/level/streak belong to the
  // account that's gone now — don't leave them dangling for whatever
  // account signs in next.
  reset: () => void;
  setPendingEvolution: (v: boolean) => void;
  setPendingWin: (v: boolean) => void;
}

// 2 consecutive wins -> 1.5x XP, 3+ -> 2x. Below 2, no bonus.
export function comboMultiplierForStreak(streak: number): number {
  if (streak >= 3) return 2;
  if (streak >= 2) return 1.5;
  return 1;
}

export const useProgressStore = create<ProgressState>()(
  persist(
    (set, get) => ({
      xp: 0,
      level: 1,
      streakDays: 0,
      streakLastDate: null,
      totalAnswers: 0,
      pendingEvolution: false,
      pendingWin: false,
      winStreak: 0,
      lastSkipDate: null,
      skipsOnLastSkipDate: 0,

      addXP: (amount) => {
        const prevLevel = get().level;
        const newXp = get().xp + amount;
        const newLevel = levelForXP(newXp);
        set({ xp: newXp, level: newLevel });
        return { xpGained: amount, newXp, newLevel, leveledUp: newLevel > prevLevel };
      },

      recordAnswerSubmitted: () => {
        const today = todayStr();
        const { streakLastDate, streakDays } = get();
        if (streakLastDate === today) return { days: streakDays, changed: false };

        const next = nextStreakOnAnswer(streakDays, streakLastDate ? daysBetween(streakLastDate, today) : null, streakSaveAvailable());
        if (next.saved) setStreakSaveAvailable(false); // one per month
        set({ streakDays: next.days, streakLastDate: today });
        return { days: next.days, changed: true, saved: next.saved };
      },

      checkStreakOnOpen: () => {
        const today = todayStr();
        const { streakLastDate, streakDays } = get();
        if (!streakLastDate || streakDays === 0) return { broken: false };
        if (streakBrokenOnOpen(streakDays, daysBetween(streakLastDate, today), streakSaveAvailable())) {
          set({ streakDays: 0 });
          return { broken: true };
        }
        return { broken: false };
      },

      recordRoundResult: (won) => {
        const streak = won ? get().winStreak + 1 : 0;
        set({ winStreak: streak });
        return { streak };
      },

      canSkipToday: (maxPerDay = 1) => {
        const { lastSkipDate, skipsOnLastSkipDate } = get();
        if (lastSkipDate !== todayStr()) return true;
        return (skipsOnLastSkipDate ?? 1) < Math.max(1, maxPerDay);
      },
      recordSkip: () => {
        const today = todayStr();
        const { lastSkipDate, skipsOnLastSkipDate } = get();
        set({
          lastSkipDate: today,
          skipsOnLastSkipDate: lastSkipDate === today ? (skipsOnLastSkipDate ?? 1) + 1 : 1,
        });
      },

      setFromDB: (xp, level, streakDays, totalAnswers, streakLastDate, winStreak) =>
        set((state) => ({
          xp,
          level,
          streakDays,
          totalAnswers,
          streakLastDate: streakLastDate !== undefined ? streakLastDate : state.streakLastDate,
          winStreak: winStreak !== undefined ? winStreak : state.winStreak,
          // Any server sync that finds a higher level than this device
          // knew is a level-up nobody celebrated yet (Party win, daily win,
          // reaction XP, another device) — flagged here so every caller
          // reports it the same way. Not from a pristine store (fresh
          // install, or right after logout — resetAuth resets progress):
          // that's just the first seed of an existing account, not a
          // level-up. Heute's own addXP already raised state.level before
          // its reconcile, so an answer's level-up isn't flagged twice.
          pendingEvolution:
            level > state.level && !(state.xp === 0 && state.level === 1)
              ? true
              : state.pendingEvolution,
        })),

      reset: () => set({ xp: 0, level: 1, streakDays: 0, streakLastDate: null, totalAnswers: 0, winStreak: 0, lastSkipDate: null, skipsOnLastSkipDate: 0 }),
      setPendingEvolution: (pendingEvolution) => set({ pendingEvolution }),
      setPendingWin: (pendingWin) => set({ pendingWin }),
    }),
    {
      name: "efred-progress",
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (state) => ({
        xp: state.xp,
        level: state.level,
        streakDays: state.streakDays,
        streakLastDate: state.streakLastDate,
        totalAnswers: state.totalAnswers,
        winStreak: state.winStreak,
        lastSkipDate: state.lastSkipDate,
        skipsOnLastSkipDate: state.skipsOnLastSkipDate,
      }),
    }
  )
);

// ── Room Store ───────────────────────────────────────────────

interface RoomState {
  room: Room | null;
  participants: Participant[];
  channel: RealtimeChannel | null;
  isHost: boolean;
  // Guest duel host only (see Room.host_id/host_guest_name and
  // room-actions/index.ts's isRoomHost) — this session's own
  // client-generated credential for this room's host-only actions
  // (start_game/close_round). null for every
  // logged-in host; never persisted (this store isn't wrapped in
  // persist(), same as isHost — guest host status, like real host
  // status, doesn't survive an app restart).
  hostToken: string | null;

  setRoom: (room: Room | null) => void;
  setParticipants: (participants: Participant[]) => void;
  addParticipant: (p: Participant) => void;
  updateScore: (user_id: string, score: number) => void;
  setChannel: (channel: RealtimeChannel | null) => void;
  setIsHost: (isHost: boolean) => void;
  setHostToken: (hostToken: string | null) => void;
  leaveRoom: () => void;
}

export const useRoomStore = create<RoomState>()((set, get) => ({
  room: null,
  participants: [],
  channel: null,
  isHost: false,
  hostToken: null,

  // isHost follows the room row: once someone takes the game over
  // ("Spielleitung übernehmen", room-actions' claim_host), every client
  // gets the rooms UPDATE with the new host_id and its host controls
  // appear/disappear by themselves. Rooms without a host_id (historical
  // guest-hosted duels) keep whatever enterRoom set.
  setRoom: (room) => set((state) => {
    if (!room?.host_id) return { room };
    const me = useAuthStore.getState().user?.id ?? null;
    return { room, isHost: me ? room.host_id === me : state.isHost };
  }),
  setParticipants: (participants) => set({ participants }),
  addParticipant: (p) =>
    set((state) => ({
      participants: state.participants.find((x) => x.id === p.id)
        ? state.participants
        : [...state.participants, p],
    })),
  updateScore: (user_id, score) =>
    set((state) => ({
      participants: state.participants.map((p) =>
        p.user_id === user_id ? { ...p, score } : p
      ),
    })),
  setChannel: (channel) => set({ channel }),
  setIsHost: (isHost) => set({ isHost }),
  setHostToken: (hostToken) => set({ hostToken }),
  leaveRoom: () => {
    const { channel } = get();
    if (channel) channel.unsubscribe();
    set({ room: null, participants: [], channel: null, isHost: false, hostToken: null });
  },
}));

// ── Last room ("Zurück ins Spiel") ──────────────────────────
// The one room this device was last playing in, persisted so an app
// restart, a crash or a closed tab doesn't throw the player out of a
// running game: the Party tab offers to go straight back in (checked
// against the server first — see party.tsx's resume card). Kept up to date
// centrally by lib/useRoomHeartbeat.ts (set while in a running room,
// cleared when the room ends/closes or the player leaves); guestName is
// only for guests, who rejoin under their nickname.
export interface LastRoom {
  code: string;
  mode: string;
  roomId: string;
  savedAt: number;
  guestName?: string | null;
}

interface LastRoomState {
  last: LastRoom | null;
  remember: (r: Omit<LastRoom, "savedAt" | "guestName"> & { guestName?: string | null }) => void;
  setGuestName: (roomId: string, guestName: string | null) => void;
  forget: (roomId?: string) => void;
}

export const useLastRoomStore = create<LastRoomState>()(
  persist(
    (set) => ({
      last: null,
      remember: (r) => set((state) => ({
        last: {
          code: r.code,
          mode: r.mode,
          roomId: r.roomId,
          savedAt: Date.now(),
          // keep a guest name already known for this same room
          guestName: r.guestName !== undefined ? r.guestName : (state.last?.roomId === r.roomId ? state.last.guestName ?? null : null),
        },
      })),
      setGuestName: (roomId, guestName) => set((state) => (
        state.last?.roomId === roomId ? { last: { ...state.last, guestName } } : state
      )),
      forget: (roomId) => set((state) => (
        !roomId || state.last?.roomId === roomId ? { last: null } : state
      )),
    }),
    {
      name: "efred-last-room",
      storage: createJSONStorage(() => AsyncStorage),
    }
  )
);

// ── Notifications Store (local daily reminder + one-time pre-prompt) ──
// See lib/notifications.ts for the actual expo-notifications scheduling
// logic this state drives.
interface NotificationState {
  // True once the "🌍 Willst du erinnert werden..." pre-prompt (see
  // app/(tabs)/index.tsx) has been shown — set the instant it's shown,
  // regardless of whether the player taps "Ja" or "Später", so it only
  // ever appears once per account/device.
  hasPromptedNotifications: boolean;
  // The Settings toggle's persisted on/off state — the actual OS-level
  // schedule/cancel happens in lib/notifications.ts; this is just what the
  // toggle reflects and what the app-open resync (Heute screen's daily-
  // question mount effect) reads to decide whether a reminder should
  // currently be active at all.
  dailyReminderEnabled: boolean;
  // The identifier scheduleNotificationAsync returned for our standing
  // reminder, so it can be targeted precisely by
  // cancelScheduledNotificationAsync — never
  // cancelAllScheduledNotificationsAsync, which would also wipe the
  // unrelated Cliffhanger "remind me at midnight" notification
  // (app/(tabs)/index.tsx's CliffhangerCard).
  scheduledReminderId: string | null;
  // Phase 12 — same stored-identifier dedup pattern as scheduledReminderId
  // above, for CliffhangerCard's separate "remind me at midnight"
  // notification (app/(tabs)/index.tsx). Kept as its own field rather
  // than reusing scheduledReminderId: cancelling/replacing the standing
  // 19:00 reminder must never touch this one, and vice versa (same
  // reasoning as scheduledReminderId's own comment on why
  // cancelAllScheduledNotificationsAsync is never used).
  scheduledCliffhangerReminderId: string | null;
  // Which app build (Constants.nativeBuildVersion) the "re-enable" nudge
  // (lib/notifications.ts's shouldShowReEnablePrompt) was last shown for —
  // null until shown once. Deliberately separate from
  // hasPromptedNotifications above: that flag (and the answer-history it's
  // paired with) is what made returning testers unreachable in the first
  // place, so the nudge re-checks real DB/OS state each build instead of
  // trusting a single lifetime flag.
  reEnablePromptShownForVersion: string | null;
  setHasPromptedNotifications: (v: boolean) => void;
  setDailyReminderEnabled: (v: boolean) => void;
  setScheduledReminderId: (id: string | null) => void;
  setScheduledCliffhangerReminderId: (id: string | null) => void;
  setReEnablePromptShownForVersion: (v: string | null) => void;
}

export const useNotificationStore = create<NotificationState>()(
  persist(
    (set) => ({
      hasPromptedNotifications: false,
      dailyReminderEnabled: false,
      scheduledReminderId: null,
      scheduledCliffhangerReminderId: null,
      reEnablePromptShownForVersion: null,
      setHasPromptedNotifications: (hasPromptedNotifications) => set({ hasPromptedNotifications }),
      setDailyReminderEnabled: (dailyReminderEnabled) => set({ dailyReminderEnabled }),
      setScheduledReminderId: (scheduledReminderId) => set({ scheduledReminderId }),
      setScheduledCliffhangerReminderId: (scheduledCliffhangerReminderId) => set({ scheduledCliffhangerReminderId }),
      setReEnablePromptShownForVersion: (reEnablePromptShownForVersion) => set({ reEnablePromptShownForVersion }),
    }),
    {
      name: "efred-notifications",
      storage: createJSONStorage(() => AsyncStorage),
    }
  )
);

// ── Sound Store (Soundeffekte on/off, default on) ──────────────
// See lib/sound.ts for the actual playback — this is just the persisted
// toggle it reads (useSoundStore.getState().soundEffectsEnabled) and what
// the Profile settings Switch reflects, same pattern as
// dailyReminderEnabled above.
interface SoundState {
  soundEffectsEnabled: boolean;
  setSoundEffectsEnabled: (v: boolean) => void;
}

export const useSoundStore = create<SoundState>()(
  persist(
    (set) => ({
      soundEffectsEnabled: true,
      setSoundEffectsEnabled: (soundEffectsEnabled) => set({ soundEffectsEnabled }),
    }),
    {
      name: "efred-sound",
      storage: createJSONStorage(() => AsyncStorage),
    }
  )
);
