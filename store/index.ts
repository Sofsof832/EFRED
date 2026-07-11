// store/index.ts
// Zustand global state — minimal but complete

import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { levelForXP } from "../lib/leveling";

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
  text: string;
  style: string | null;
  vote_count: number;
  is_winner: boolean;
  users?: { username: string; avatar_url: string | null; level: number };
}

export interface Room {
  id: string;
  code: string;
  host_id: string;
  question_id: string | null;
  mode: string;
  tier: string;
  round_number: number;
  total_rounds: number;
  is_active: boolean;
  is_live_event: boolean;
  creator_handle: string | null;
}

export interface Participant {
  id: string;
  room_id: string;
  user_id: string | null;
  guest_name: string | null;
  score: number;
  is_ready: boolean;
}

// ── Auth Store ───────────────────────────────────────────────

interface AuthState {
  user: User | null;
  isLoading: boolean;
  setUser: (user: User | null) => void;
  setLoading: (loading: boolean) => void;
  updateXP: (xp: number, level: number) => void;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      user: null,
      isLoading: true,
      setUser: (user) => set({ user }),
      setLoading: (isLoading) => set({ isLoading }),
      updateXP: (xp, level) =>
        set((state) => ({
          user: state.user ? { ...state.user, xp, level } : null,
        })),
    }),
    {
      name: "efred-auth",
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (state) => ({ user: state.user }),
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
      lang: "DE",
      setLang: (lang) => set({ lang }),
    }),
    {
      name: "efred-lang",
      storage: createJSONStorage(() => AsyncStorage),
    }
  )
);

// ── Progress Store (XP, level, streak) ────────────────────────
// Date helpers use calendar days in local time, not raw ms/86400000,
// so DST transitions can't shift a streak by a day.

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

  addXP: (amount: number) => AddXPResult;
  recordAnswerSubmitted: () => { days: number; changed: boolean };
  checkStreakOnOpen: () => { broken: boolean };
}

export const useProgressStore = create<ProgressState>()(
  persist(
    (set, get) => ({
      xp: 0,
      level: 1,
      streakDays: 0,
      streakLastDate: null,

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

        const newDays = streakLastDate && daysBetween(streakLastDate, today) === 1
          ? streakDays + 1
          : 1;
        set({ streakDays: newDays, streakLastDate: today });
        return { days: newDays, changed: true };
      },

      checkStreakOnOpen: () => {
        const today = todayStr();
        const { streakLastDate, streakDays } = get();
        if (!streakLastDate || streakDays === 0) return { broken: false };
        if (daysBetween(streakLastDate, today) >= 2) {
          set({ streakDays: 0 });
          return { broken: true };
        }
        return { broken: false };
      },
    }),
    {
      name: "efred-progress",
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (state) => ({
        xp: state.xp,
        level: state.level,
        streakDays: state.streakDays,
        streakLastDate: state.streakLastDate,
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

  setRoom: (room: Room | null) => void;
  setParticipants: (participants: Participant[]) => void;
  addParticipant: (p: Participant) => void;
  updateScore: (user_id: string, score: number) => void;
  setChannel: (channel: RealtimeChannel | null) => void;
  setIsHost: (isHost: boolean) => void;
  leaveRoom: () => void;
}

export const useRoomStore = create<RoomState>()((set, get) => ({
  room: null,
  participants: [],
  channel: null,
  isHost: false,

  setRoom: (room) => set({ room }),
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
  leaveRoom: () => {
    const { channel } = get();
    if (channel) channel.unsubscribe();
    set({ room: null, participants: [], channel: null, isHost: false });
  },
}));
