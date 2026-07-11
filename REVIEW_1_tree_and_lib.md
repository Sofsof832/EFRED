# REVIEW 1 — File Tree + lib/ + store/ + constants/

---

## File Tree

```
app/
├── (tabs)/
│   ├── _layout.tsx
│   ├── index.tsx
│   ├── play/
│   │   ├── fanstage.tsx
│   │   ├── party.tsx
│   │   └── solo.tsx
│   └── profile.tsx
└── _layout.tsx

components/
├── AnswerCard.tsx
├── EmotionBar.tsx
├── PlayerAvatar.tsx
├── RoundProgress.tsx
├── ShareCard.tsx
└── XPToast.tsx

constants/
└── design.ts

lib/
└── supabase.ts

store/
└── index.ts
```

---

## constants/design.ts

```ts
// constants/design.ts
// Single source of truth for all design decisions

export const Colors = {
  // Brand
  purple:      "#6D28D9",
  purpleLight: "#EDE9FE",
  purpleMid:   "#8B5CF6",
  pink:        "#BE185D",
  pinkLight:   "#FCE7F3",
  amber:       "#D97706",
  green:       "#059669",
  red:         "#DC2626",
  teal:        "#0F766E",

  // Neutrals
  bg:      "#FFFFFF",
  surface: "#F8F7FD",
  border:  "#E2DCF5",
  text:    "#111827",
  mid:     "#4B5563",
  muted:   "#9CA3AF",
} as const;

export const Spacing = {
  xs:  4,
  sm:  8,
  md:  16,
  lg:  24,
  xl:  32,
  xxl: 48,
} as const;

export const Typography = {
  h1: {
    fontSize: 28,
    fontWeight: "700" as const,
    lineHeight: 34,
    letterSpacing: -0.5,
  },
  h2: {
    fontSize: 18,
    fontWeight: "600" as const,
    lineHeight: 24,
  },
  h3: {
    fontSize: 15,
    fontWeight: "600" as const,
    lineHeight: 20,
  },
  body: {
    fontSize: 14,
    fontWeight: "400" as const,
    lineHeight: 20,
  },
  caption: {
    fontSize: 12,
    fontWeight: "400" as const,
    lineHeight: 16,
  },
  label: {
    fontSize: 11,
    fontWeight: "500" as const,
    lineHeight: 14,
  },
  button: {
    fontSize: 15,
    fontWeight: "600" as const,
    lineHeight: 20,
  },
} as const;

export const BorderRadius = {
  sm:  8,
  md:  12,
  lg:  16,
  xl:  24,
  full: 9999,
} as const;

export const Shadow = {
  sm: {
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  md: {
    shadowColor: "#6D28D9",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 4,
  },
} as const;
```

---

## lib/supabase.ts

```ts
// lib/supabase.ts
// Single source of truth for all Supabase interactions

import AsyncStorage from "@react-native-async-storage/async-storage";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL!;
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY!;

export const supabase = createClient<Database>(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    storage: AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
  realtime: {
    params: { eventsPerSecond: 10 },
  },
});

// ── AUTH ──────────────────────────────────────────────────────

export const auth = {
  signUp: async (email: string, password: string, username: string) => {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { username } },
    });
    if (error) throw error;

    if (data.user) {
      await supabase.from("users").insert({
        id: data.user.id,
        username,
        display_name: username,
      });
    }
    return data;
  },

  signIn: async (email: string, password: string) => {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      console.log("supabase.auth.signInWithPassword error:", error);
      throw error;
    }
    return data;
  },

  signOut: () => supabase.auth.signOut(),

  getUser: async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return null;
    const { data } = await supabase.from("users").select("*").eq("id", user.id).single();
    return data;
  },
};

// ── QUESTIONS ────────────────────────────────────────────────

export const questions = {
  getDaily: async () => {
    const today = new Date().toISOString().split("T")[0];
    const { data, error } = await supabase
      .from("questions")
      .select("*")
      .eq("is_daily", true)
      .eq("daily_date", today)
      .single();
    if (error) throw error;
    return data;
  },

  getByTier: async (tier: string, limit = 5) => {
    const { data, error } = await supabase
      .from("questions")
      .select("*")
      .eq("tier", tier)
      .eq("is_active", true)
      .order("play_count", { ascending: true })
      .limit(limit);
    if (error) throw error;
    return data;
  },
};

// ── ANSWERS ──────────────────────────────────────────────────

export const answers = {
  submit: async (params: {
    question_id: string;
    text: string;
    style: string;
    language: string;
    room_id?: string;
  }) => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error("Not authenticated");

    // Insert draft answer
    const { data: answer, error } = await supabase
      .from("answers")
      .insert({
        ...params,
        user_id: user.id,
        moderated: false,
      })
      .select()
      .single();

    if (error) throw error;

    // Trigger moderation (non-blocking)
    fetch(`${SUPABASE_URL}/functions/v1/moderate-answer`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      },
      body: JSON.stringify({
        answer_id: answer.id,
        text: params.text,
        tier: "standard",
        language: params.language,
      }),
    }).catch(console.error);

    return answer;
  },

  getForQuestion: async (question_id: string, room_id?: string) => {
    let query = supabase
      .from("answers")
      .select(`
        *,
        users:user_id (username, avatar_url, level)
      `)
      .eq("question_id", question_id)
      .eq("is_flagged", false)
      .order("vote_count", { ascending: false });

    if (room_id) query = query.eq("room_id", room_id);

    const { data, error } = await query;
    if (error) throw error;
    return data;
  },

  vote: async (answer_id: string, room_id?: string) => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error("Not authenticated");

    const { error } = await supabase.from("votes").insert({
      answer_id,
      voter_id: user.id,
      room_id: room_id ?? null,
    });

    if (error) throw error;

    // Increment vote count
    await supabase.rpc("increment_votes", { answer_id });
  },
};

// ── ROOMS ────────────────────────────────────────────────────

export const rooms = {
  create: async (params: {
    tier: string;
    mode: string;
    total_rounds?: number;
    is_live_event?: boolean;
    creator_handle?: string;
  }) => {
    const session = await supabase.auth.getSession();
    const token = session.data.session?.access_token;

    const res = await fetch(`${SUPABASE_URL}/functions/v1/room-actions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ action: "create_room", payload: params }),
    });
    if (!res.ok) throw new Error(await res.text());
    return (await res.json()).room;
  },

  join: async (code: string, guest_name?: string) => {
    const session = await supabase.auth.getSession();
    const token = session.data.session?.access_token;

    const res = await fetch(`${SUPABASE_URL}/functions/v1/room-actions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ action: "join_room", payload: { code, guest_name } }),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error);
    }
    return (await res.json()).room;
  },

  subscribeToRoom: (
    room_id: string,
    callbacks: {
      onParticipantJoin?: (payload: any) => void;
      onAnswerNew?: (payload: any) => void;
      onVoteUpdate?: (payload: any) => void;
      onRoomUpdate?: (payload: any) => void;
    }
  ) => {
    return supabase
      .channel(`room:${room_id}`)
      .on("postgres_changes", {
        event: "INSERT",
        schema: "public",
        table: "room_participants",
        filter: `room_id=eq.${room_id}`,
      }, callbacks.onParticipantJoin ?? (() => {}))
      .on("postgres_changes", {
        event: "INSERT",
        schema: "public",
        table: "answers",
        filter: `room_id=eq.${room_id}`,
      }, callbacks.onAnswerNew ?? (() => {}))
      .on("postgres_changes", {
        event: "UPDATE",
        schema: "public",
        table: "answers",
        filter: `room_id=eq.${room_id}`,
      }, callbacks.onVoteUpdate ?? (() => {}))
      .on("postgres_changes", {
        event: "UPDATE",
        schema: "public",
        table: "rooms",
        filter: `id=eq.${room_id}`,
      }, callbacks.onRoomUpdate ?? (() => {}))
      .subscribe();
  },

  closeRound: async (room_id: string) => {
    const session = await supabase.auth.getSession();
    const token = session.data.session?.access_token;

    const res = await fetch(`${SUPABASE_URL}/functions/v1/room-actions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ action: "close_round", payload: { room_id } }),
    });
    return res.json();
  },
};

// ── DAILY STATS ──────────────────────────────────────────────

export const stats = {
  getToday: async () => {
    const today = new Date().toISOString().split("T")[0];
    const { data } = await supabase
      .from("daily_stats")
      .select("*")
      .eq("date", today)
      .single();
    return data;
  },
};
```

---

## store/index.ts

```ts
// store/index.ts
// Zustand global state — minimal but complete

import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { RealtimeChannel } from "@supabase/supabase-js";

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
```
