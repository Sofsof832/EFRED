// lib/supabase.ts
// Single source of truth for all Supabase interactions

import AsyncStorage from "@react-native-async-storage/async-storage";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL!;
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY!;

// Deliberately not rethrown: throwing here happens at module-eval time,
// before the root layout's ErrorBoundary has mounted, which would crash
// the app silently instead of showing the on-screen error. Leaving
// `client` undefined lets the failure surface later, inside the component
// tree, where the boundary can catch and display it.
let client: SupabaseClient<Database> | undefined;
try {
  client = createClient<Database>(SUPABASE_URL, SUPABASE_ANON_KEY, {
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
} catch (error) {
  console.error("Failed to initialize Supabase client:", error);
}

export const supabase = client as SupabaseClient<Database>;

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
      const { error: insertError } = await supabase.from("users").insert({
        id: data.user.id,
        username,
        display_name: username,
      });
      // Don't let a profile-row hiccup break the signup flow the user is
      // already mid-way through (confirmation email is already sent) —
      // getUser() self-heals this on first login if the row is missing.
      // 23505 = unique_violation, e.g. a retried signup; safe to ignore.
      if (insertError && insertError.code !== "23505") {
        console.warn("users insert failed during signUp:", insertError.message);
      }
    }
    return data;
  },

  signIn: async (email: string, password: string) => {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    return data;
  },

  signOut: () => supabase.auth.signOut(),

  getUser: async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return null;

    // maybeSingle (not single): zero rows is a valid outcome here, not an
    // error — single() would 406 instead of returning null.
    const { data, error } = await supabase.from("users").select("*").eq("id", user.id).maybeSingle();
    if (error) throw error;
    if (data) return data;

    // Self-heal: the profile row is missing (e.g. an insert failed before
    // the RLS fix, or a race at signup time). Create it now so the caller
    // never has to handle "authenticated but no profile" as a special case.
    const username = (user.user_metadata?.username as string | undefined)
      ?? user.email?.split("@")[0]
      ?? `user_${user.id.slice(0, 8)}`;
    const { data: created, error: createError } = await supabase
      .from("users")
      .insert({ id: user.id, username, display_name: username })
      .select()
      .single();
    if (createError) throw createError;
    return created;
  },

  awardXP: async (userId: string, amount: number) => {
    const { error } = await supabase.rpc("award_xp", { p_user_id: userId, p_xp: amount });
    if (error) throw error;
  },
};

// ── QUESTIONS ────────────────────────────────────────────────

export const questions = {
  getDaily: async () => {
    const today = new Date().toISOString().split("T")[0];
    // maybeSingle: no daily question configured for today is a valid,
    // expected outcome (caller falls back to the local mock question).
    const { data, error } = await supabase
      .from("questions")
      .select("*")
      .eq("is_daily", true)
      .eq("daily_date", today)
      .maybeSingle();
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
  // Guests (no session) submit with user_id null — the RLS policy
  // explicitly allows that; only a mismatched non-null user_id is blocked.
  submit: async (params: {
    question_id: string;
    text: string;
    style: string;
    language: string;
    room_id?: string;
  }) => {
    const { data: { user } } = await supabase.auth.getUser();

    const { data: answer, error } = await supabase
      .from("answers")
      .insert({
        ...params,
        user_id: user?.id ?? null,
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
    }).catch(() => {});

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

  // 5 most recent answers for the daily question, excluding the answer the
  // player just submitted (by id, not user — works for guests too).
  getRecent: async (question_id: string, excludeAnswerId?: string, limit = 5) => {
    let query = supabase
      .from("answers")
      .select("*")
      .eq("question_id", question_id)
      .eq("is_flagged", false)
      .order("created_at", { ascending: false })
      .limit(limit);

    if (excludeAnswerId) query = query.neq("id", excludeAnswerId);

    const { data, error } = await query;
    if (error) throw error;
    return data;
  },

  // Guests (no session) vote with voter_id null — same anonymous allowance
  // as submit(). No server-side duplicate guard for anonymous voters; the
  // UI already disables re-voting client-side for the current session.
  vote: async (answer_id: string, room_id?: string) => {
    const { data: { user } } = await supabase.auth.getUser();

    const { error } = await supabase.from("votes").insert({
      answer_id,
      voter_id: user?.id ?? null,
      room_id: room_id ?? null,
    });
    if (error) throw error;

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
    const { data, error } = await supabase
      .from("daily_stats")
      .select("*")
      .eq("date", today)
      .maybeSingle();
    if (error) throw error;
    return data;
  },
};
