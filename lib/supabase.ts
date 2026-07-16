// lib/supabase.ts
// Single source of truth for all Supabase interactions

import AsyncStorage from "@react-native-async-storage/async-storage";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { decode } from "base64-arraybuffer";
import type { Database } from "./database.types";

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL!;
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY!;

if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
  console.error(
    "[supabase] EXPO_PUBLIC_SUPABASE_URL or EXPO_PUBLIC_SUPABASE_ANON_KEY is missing — " +
    "every Edge Function call (e.g. room-actions) will silently hit an invalid URL like " +
    "'undefined/functions/v1/...'. Check your .env.local / EAS env config."
  );
}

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

  // Fixed-amount XP events, resolved and credited entirely server-side
  // (auth.uid() — never a client-supplied user id or amount; see
  // supabase/sql/security_fix_xp_votes.sql for award_xp_event).
  awardXP: async (eventType: "answer" | "vote" | "win") => {
    const { error } = await supabase.rpc("award_xp_event", { event_type: eventType });
    if (error) throw error;
  },

  // Increments total_answers and updates streak_days/streak_last for the
  // signed-in user (auth.uid() server-side — see
  // supabase/sql/record_answer_stats_rpc.sql). Call once per submitted
  // answer, independent of awardXP.
  recordAnswerStats: async () => {
    const { error } = await supabase.rpc("record_answer_stats");
    if (error) throw error;
  },

  // Public profile fields only — no email/subscription/tier. Relies on the
  // "users_select_public" RLS policy (see supabase/sql/users_public_read_policy.sql).
  getPublicProfile: async (userId: string) => {
    const { data, error } = await supabase
      .from("users")
      .select("id, username, display_name, avatar_url, level, xp, streak_days")
      .eq("id", userId)
      .maybeSingle();
    if (error) throw error;
    return data;
  },

  // Uploads a profile photo to the fixed path "<userId>/avatar.jpg" in the
  // "avatars" bucket (see supabase/sql/avatars_storage.sql) and saves the
  // public URL to users.avatar_url. `base64` must come from
  // ImagePicker.launchImageLibraryAsync({ base64: true }) — building a
  // Blob from the picker's file:// uri and uploading that silently
  // produces a 0-byte file on React Native, so this always goes through
  // base64 -> ArrayBuffer instead. upsert:true because the path is fixed,
  // so re-uploading must overwrite rather than error. The returned URL is
  // cache-busted with a query param since the path (and therefore the
  // public URL) never changes between uploads.
  uploadAvatar: async (userId: string, base64: string): Promise<string> => {
    const path = `${userId}/avatar.jpg`;
    const { error: uploadError } = await supabase.storage
      .from("avatars")
      .upload(path, decode(base64), { contentType: "image/jpeg", upsert: true });
    if (uploadError) throw uploadError;

    const { data } = supabase.storage.from("avatars").getPublicUrl(path);
    const url = `${data.publicUrl}?t=${Date.now()}`;

    const { error: updateError } = await supabase.from("users").update({ avatar_url: url }).eq("id", userId);
    if (updateError) throw updateError;

    return url;
  },

  // Permanently deletes the signed-in user's account and all their data.
  // Goes through the delete-account Edge Function (service-role only —
  // supabase.auth.admin.* must never run in client code) rather than
  // deleting rows here: see supabase/functions/delete-account/index.ts for
  // the full list of tables cleaned up before the auth user is removed.
  deleteAccount: async () => {
    const { data: { session } } = await supabase.auth.getSession();
    const token = session?.access_token;
    if (!token) throw new Error("Not authenticated");

    const res = await fetch(`${SUPABASE_URL}/functions/v1/delete-account`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error ?? "Failed to delete account");
    }
  },
};

// ── QUESTIONS ────────────────────────────────────────────────

export const questions = {
  // Party rooms only store question_id on the room row — this resolves
  // the actual text once a room's current question changes.
  getById: async (id: string) => {
    const { data, error } = await supabase.from("questions").select("*").eq("id", id).maybeSingle();
    if (error) throw error;
    return data;
  },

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

  // True random pick (category='debate' OR tier='standard', is_active),
  // optionally excluding ids already shown this session/round. postgrest-js
  // .order() only takes column names, not `random()`, so the actual random
  // ordering happens server-side in get_random_question() (see
  // supabase/sql/random_question_rpc.sql). Returns at most one row.
  getRandom: async (excludeIds: string[] = []) => {
    const { data, error } = await supabase.rpc("get_random_question", { exclude_ids: excludeIds });
    if (error) throw error;
    return data as { id: string; text_de: string; text_ar: string; text_en: string | null }[] | null;
  },
};

// ── ANSWERS ──────────────────────────────────────────────────

export const answers = {
  // Guests (no session) submit with user_id null — the RLS policy
  // explicitly allows that; only a mismatched non-null user_id is blocked
  // (see supabase/sql/guest_answers_fix.sql — the live policy had drifted
  // from this and silently rejected every guest insert until that ran).
  submit: async (params: {
    question_id: string;
    text: string;
    style: string;
    language: string;
    room_id?: string;
    guest_name?: string;
  }) => {
    const { data: { user } } = await supabase.auth.getUser();

    const { data: answer, error } = await supabase
      .from("answers")
      .insert({
        ...params,
        user_id: user?.id ?? null,
        guest_name: user ? null : params.guest_name ?? null,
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

  getForQuestion: async (question_id: string, room_id?: string, limit?: number) => {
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
    if (limit) query = query.limit(limit);

    const { data, error } = await query;
    if (error) throw error;
    return data;
  },

  // 5 most recent answers for the daily question, excluding the answer the
  // player just submitted (by id, not user — works for guests too). Joins
  // the submitter's public username/avatar so results can reveal who
  // answered once voting is over (see app/player/[id].tsx).
  getRecent: async (question_id: string, excludeAnswerId?: string, limit = 5) => {
    let query = supabase
      .from("answers")
      .select(`
        *,
        users:user_id (username, avatar_url, level)
      `)
      .eq("question_id", question_id)
      .eq("is_flagged", false)
      .order("created_at", { ascending: false })
      .limit(limit);

    if (excludeAnswerId) query = query.neq("id", excludeAnswerId);

    const { data, error } = await query;
    if (error) throw error;
    return data;
  },

  // Last N public answers by a user, newest first, with the question text
  // for context — powers the answer cards on a public profile.
  getPublicForUser: async (userId: string, limit = 10) => {
    const { data, error } = await supabase
      .from("answers")
      .select(`
        id, text, style, vote_count, is_winner, created_at,
        questions ( text_de, text_ar )
      `)
      .eq("user_id", userId)
      .eq("is_flagged", false)
      .order("created_at", { ascending: false })
      .limit(limit);
    if (error) throw error;
    return data;
  },

  // Style breakdown for the style-identity percentage bar on a user's
  // public profile — aggregated server-side (see get_style_counts in
  // supabase/sql/feed_optimization.sql) instead of shipping every one of a
  // user's answer rows to the client just to count four buckets.
  getStyleCounts: async (userId: string) => {
    const { data, error } = await supabase.rpc("get_style_counts", { p_user_id: userId });
    if (error) throw error;
    return data as { style: string | null; count: number }[] | null;
  },

  // Guests (no session) vote with voter_id null — same anonymous allowance
  // as submit(). Signed-in voters are deduped server-side by the unique
  // index on votes(voter_id, answer_id) (see
  // supabase/sql/security_fix_xp_votes.sql); anonymous voting is still
  // only guarded client-side for the current session.
  vote: async (answer_id: string, room_id?: string) => {
    const { data: { user } } = await supabase.auth.getUser();

    const { error: insertError } = await supabase.from("votes").insert({
      answer_id,
      voter_id: user?.id ?? null,
      room_id: room_id ?? null,
    });
    if (insertError) {
      if (insertError.code === "23505") return; // already voted — nothing more to do
      throw insertError;
    }
    // vote_count is maintained by the on_vote_insert trigger — no RPC needed.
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
    const url = `${SUPABASE_URL}/functions/v1/room-actions`;
    console.log("[rooms.create] calling", url, { hasToken: !!token, params });

    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action: "create_room", payload: params }),
      });
    } catch (networkError) {
      console.error("[rooms.create] network error calling room-actions:", networkError);
      throw networkError;
    }

    if (!res.ok) {
      const body = await res.text();
      console.error("[rooms.create] room-actions returned", res.status, body);
      throw new Error(`room-actions ${res.status}: ${body}`);
    }
    return (await res.json()).room;
  },

  join: async (code: string, guest_name?: string) => {
    const session = await supabase.auth.getSession();
    // Guests have no session — send the anon key so the Edge Function
    // still gets a well-formed (if unprivileged) bearer token instead of
    // "Bearer undefined". join_room is the only action that accepts this
    // (see supabase/functions/room-actions/index.ts); every other action
    // still requires a real user JWT.
    const token = session.data.session?.access_token ?? SUPABASE_ANON_KEY;
    const url = `${SUPABASE_URL}/functions/v1/room-actions`;
    console.log("[rooms.join] calling", url, { code, hasToken: !!token });

    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action: "join_room", payload: { code, guest_name } }),
      });
    } catch (networkError) {
      console.error("[rooms.join] network error calling room-actions:", networkError);
      throw networkError;
    }

    const bodyText = await res.text();
    console.log("[rooms.join] room-actions responded", res.status, bodyText);

    if (!res.ok) {
      let message = bodyText;
      try {
        message = JSON.parse(bodyText)?.error ?? bodyText;
      } catch {
        // Body wasn't JSON (e.g. plain-text "Unauthorized") — use it as-is.
      }
      throw new Error(`room-actions ${res.status}: ${message}`);
    }
    return JSON.parse(bodyText).room;
  },

  // Re-fetch a room's current row directly — used on mount/resume so a
  // client always starts from ground truth rather than trusting only
  // whatever create()/join() returned earlier in the session.
  getRoom: async (room_id: string) => {
    const { data, error } = await supabase.from("rooms").select("*").eq("id", room_id).maybeSingle();
    if (error) throw error;
    return data;
  },

  // Current participant list, joined with username/avatar for display —
  // the initial snapshot; subscribeToRoom's onParticipantJoin/Update
  // callbacks are for what changes *after* this.
  getParticipants: async (room_id: string) => {
    const { data, error } = await supabase
      .from("room_participants")
      .select(`
        id, room_id, user_id, guest_name, score, is_ready,
        users:user_id ( username, avatar_url )
      `)
      .eq("room_id", room_id)
      .order("joined_at", { ascending: true });
    if (error) throw error;
    return data;
  },

  // Host-only: lobby -> playing. Verified server-side in room-actions
  // (only the room's host_id may call this).
  startGame: async (room_id: string) => {
    const session = await supabase.auth.getSession();
    const token = session.data.session?.access_token;

    const res = await fetch(`${SUPABASE_URL}/functions/v1/room-actions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ action: "start_game", payload: { room_id } }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error ?? "Failed to start game");
    }
    return (await res.json()).room;
  },

  subscribeToRoom: (
    room_id: string,
    callbacks: {
      onParticipantJoin?: (payload: any) => void;
      onParticipantUpdate?: (payload: any) => void;
      onAnswerNew?: (payload: any) => void;
      onVoteUpdate?: (payload: any) => void;
      onRoomUpdate?: (payload: any) => void;
      // Ephemeral broadcast (not a DB row) the host sends when starting the
      // next round from the results screen — there's no `rooms` column for
      // "which local phase should clients show", so this is signalled
      // directly over the realtime channel instead of postgres_changes.
      onAdvanceRound?: () => void;
    }
  ) => {
    return supabase
      .channel(`room:${room_id}`)
      .on("broadcast", { event: "advance_round" }, () => callbacks.onAdvanceRound?.())
      .on("postgres_changes", {
        event: "INSERT",
        schema: "public",
        table: "room_participants",
        filter: `room_id=eq.${room_id}`,
      }, callbacks.onParticipantJoin ?? (() => {}))
      .on("postgres_changes", {
        event: "UPDATE",
        schema: "public",
        table: "room_participants",
        filter: `room_id=eq.${room_id}`,
      }, callbacks.onParticipantUpdate ?? (() => {}))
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

  // Host-only: ends voting for the current round — picks the winner,
  // awards XP/score, then either advances to the next round's question or
  // (on the last round) ends the game. Doubles as "Next Round".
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
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error ?? "Failed to advance round");
    }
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

  // Fallback path for daily_stats (see supabase/sql/daily_stats_fix.sql):
  // rounds that insert a real `answers` row get counted by the
  // on_answer_inserted trigger; call this instead, never in addition,
  // when that insert didn't happen — otherwise the answer double-counts.
  recordStyle: async (style: string) => {
    const { error } = await supabase.rpc("record_answer_with_style", { p_style: style });
    if (error) throw error;
  },
};

// ── SOCIAL (follows) ────────────────────────────────────────────
// See supabase/sql/follows_table.sql for the table + RLS policies.

export const social = {
  followUser: async (userId: string) => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error("Must be signed in to follow");
    const { error } = await supabase
      .from("follows")
      .insert({ follower_id: user.id, following_id: userId });
    if (error) throw error;
  },

  unfollowUser: async (userId: string) => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error("Must be signed in to unfollow");
    const { error } = await supabase
      .from("follows")
      .delete()
      .eq("follower_id", user.id)
      .eq("following_id", userId);
    if (error) throw error;
  },

  isFollowing: async (userId: string): Promise<boolean> => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return false;
    const { data, error } = await supabase
      .from("follows")
      .select("id")
      .eq("follower_id", user.id)
      .eq("following_id", userId)
      .maybeSingle();
    if (error) throw error;
    return !!data;
  },

  getFollowers: async (userId: string): Promise<number> => {
    const { count, error } = await supabase
      .from("follows")
      .select("id", { count: "exact", head: true })
      .eq("following_id", userId);
    if (error) throw error;
    return count ?? 0;
  },

  getFollowing: async (userId: string): Promise<number> => {
    const { count, error } = await supabase
      .from("follows")
      .select("id", { count: "exact", head: true })
      .eq("follower_id", userId);
    if (error) throw error;
    return count ?? 0;
  },

  // Which of `ids` the given user already follows, as a single query —
  // used to pre-check Follow/Unfollow state for a batch (search results)
  // instead of one isFollowing() round trip per row.
  getFollowingAmong: async (followerId: string, ids: string[]): Promise<Set<string>> => {
    if (ids.length === 0) return new Set();
    const { data, error } = await supabase
      .from("follows")
      .select("following_id")
      .eq("follower_id", followerId)
      .in("following_id", ids);
    if (error) throw error;
    return new Set((data ?? []).map((r) => r.following_id));
  },

  // Username search (case-insensitive substring), excluding the searching
  // user themselves — powers app/search.tsx.
  searchUsers: async (query: string, excludeUserId?: string | null, limit = 20) => {
    let q = supabase
      .from("users")
      .select("id, username, display_name, avatar_url, level")
      .ilike("username", `%${query}%`)
      .limit(limit);
    if (excludeUserId) q = q.neq("id", excludeUserId);

    const { data, error } = await q;
    if (error) throw error;
    return data;
  },

  // Last 20 answers from users that `userId` follows, newest first —
  // powers app/(tabs)/feed.tsx. Previously two round trips (fetch
  // follows.following_id, then answers where user_id in that list) because
  // postgrest-js's query builder can't express a correlated subquery in one
  // request — now a single get_feed() RPC call (see
  // supabase/sql/feed_optimization.sql). Reshaped back into the nested
  // `questions`/`users` embed shape the RPC's flat columns don't have, so
  // feed.tsx's row.questions/row.users consumption is unchanged.
  getFeed: async (userId: string, limit = 20) => {
    const { data, error } = await supabase.rpc("get_feed", { p_user_id: userId, p_limit: limit });
    if (error) throw error;
    return (data ?? []).map((row: any) => ({
      id: row.id,
      text: row.text,
      style: row.style,
      vote_count: row.vote_count,
      is_winner: row.is_winner,
      created_at: row.created_at,
      user_id: row.user_id,
      questions: { text_de: row.question_text_de, text_ar: row.question_text_ar },
      users: { username: row.username, avatar_url: row.avatar_url, level: row.level },
    }));
  },
};
