# REVIEW_A_core.md

## File tree (project root, excluding node_modules/.git/.expo/android/ios)

```
.
├── .claude/
│   ├── scheduled_tasks.lock
│   └── settings.local.json
├── .env.local
├── .gitignore
├── app/
│   ├── (tabs)/
│   │   ├── _layout.tsx
│   │   ├── feed.tsx
│   │   ├── index.tsx
│   │   ├── play/
│   │   │   ├── fanstage.tsx
│   │   │   ├── party.tsx
│   │   │   ├── solo.tsx
│   │   │   └── starduell.tsx
│   │   └── profile.tsx
│   ├── _layout.tsx
│   ├── onboarding.tsx
│   ├── player/
│   │   └── [id].tsx
│   └── search.tsx
├── app.json
├── ARCHITECTURE.md
├── assets/
│   ├── icon.png
│   └── splash.png
├── components/
│   └── Avatar.tsx
├── constants/
│   └── design.ts
├── database/
│   ├── migrations/
│   │   └── 002_fix_signup_406_and_missing_policies.sql
│   └── schema.sql
├── DB_STATUS.md
├── eas.json
├── lib/
│   ├── database.types.ts
│   ├── i18n.ts
│   ├── leveling.ts
│   ├── rtl.ts
│   ├── supabase.ts
│   └── useAccentColor.ts
├── package.json
├── package-lock.json
├── README.md
├── REVIEW_1_tree_and_lib.md          (stale — superseded by this review batch)
├── REVIEW_2_screens_home_solo.md     (stale — superseded by this review batch)
├── REVIEW_3_screens_rest.md          (stale — superseded by this review batch)
├── REVIEW_4_components.md            (stale — superseded by this review batch)
├── store/
│   └── index.ts
├── supabase/
│   ├── .temp/                        (Supabase CLI local cache — gotrue-version, linked-project.json, pooler-url, postgres-version, project-ref, rest-version, storage-migration, storage-version)
│   ├── functions/
│   │   ├── delete-account/
│   │   │   └── index.ts
│   │   ├── generate-questions/
│   │   │   └── index.ts
│   │   ├── moderate-answer/
│   │   │   └── index.ts
│   │   └── room-actions/
│   │       └── index.ts
│   └── sql/
│       ├── avatars_storage.sql
│       ├── debate_questions_seed.sql
│       ├── feed_fix.sql
│       ├── follows_table.sql
│       ├── hardcoded_questions_seed.sql
│       ├── party_rooms.sql
│       ├── random_question_rpc.sql
│       ├── record_answer_stats_rpc.sql
│       ├── users_public_read_policy.sql
│       └── vote_count_fix.sql
└── tsconfig.json
```

---

## lib/supabase.ts

```typescript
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

  awardXP: async (userId: string, amount: number) => {
    const { error } = await supabase.rpc("award_xp", { p_user_id: userId, p_xp: amount });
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

  // Every style a user has ever answered with — aggregated client-side into
  // the style-identity percentage bar on their public profile.
  getStyleCounts: async (userId: string) => {
    const { data, error } = await supabase
      .from("answers")
      .select("style")
      .eq("user_id", userId)
      .eq("is_flagged", false);
    if (error) throw error;
    return data;
  },

  // Guests (no session) vote with voter_id null — same anonymous allowance
  // as submit(). No server-side duplicate guard for anonymous voters; the
  // UI already disables re-voting client-side for the current session.
  vote: async (answer_id: string, room_id?: string) => {
    const { data: { user } } = await supabase.auth.getUser();
    console.log("[answers.vote] voting", { answer_id, room_id, voterId: user?.id ?? null });

    const { error: insertError } = await supabase.from("votes").insert({
      answer_id,
      voter_id: user?.id ?? null,
      room_id: room_id ?? null,
    });
    if (insertError) {
      console.error("[answers.vote] votes insert failed:", insertError);
      throw insertError;
    }

    // This was the actual bug: the RPC's error was never checked, so when
    // increment_votes didn't exist on the live DB (confirmed via a direct
    // REST call — PGRST202 "Could not find the function
    // public.increment_votes(answer_id)"), the vote row got inserted fine
    // but vote_count silently never moved, for every voter, forever.
    const { error: rpcError } = await supabase.rpc("increment_votes", { answer_id });
    if (rpcError) {
      console.error("[answers.vote] increment_votes RPC failed:", rpcError);
      throw rpcError;
    }
    console.log("[answers.vote] vote_count incremented for", answer_id);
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
    const token = session.data.session?.access_token;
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
  // powers app/(tabs)/feed.tsx. Two round trips (PostgREST has no clean
  // way to filter `answers.user_id in (select following_id from follows
  // where follower_id = ...)` in a single request via the JS client).
  getFeed: async (userId: string, limit = 20) => {
    const { data: followingRows, error: followErr } = await supabase
      .from("follows")
      .select("following_id")
      .eq("follower_id", userId);
    if (followErr) throw followErr;

    const followingIds = (followingRows ?? []).map((r) => r.following_id);
    if (followingIds.length === 0) return [];

    const { data, error } = await supabase
      .from("answers")
      .select(`
        id, text, style, vote_count, is_winner, created_at, user_id,
        questions ( text_de, text_ar ),
        users:user_id ( username, avatar_url, level )
      `)
      .in("user_id", followingIds)
      .eq("is_flagged", false)
      .order("created_at", { ascending: false })
      .limit(limit);
    if (error) throw error;
    return data;
  },
};
```

---

## lib/i18n.ts (structure + keys only — translation strings omitted)

```typescript
export type Lang = "DE" | "AR" | "EN";
export const LANGS: Lang[] = ["EN", "DE", "AR"];

type StyleKey = "funny" | "honest" | "brave" | "empathy";

interface Translations {
  common: {
    styles: Record<StyleKey, string>;
    ownTag: string;
    yourPick: string;
    voteHint: string;
    noAnswer: string;
    newRound: string;
    chooseStyle: string;
    voteForBest: string;
    followers: string;
    submitAnswer: string;
  };
  tabs: {
    heute: string;
    feed: string;
    party: string;
    profil: string;
  };
  onboarding: {
    skip: string;
    card1Title: string;
    card1Subtitle: string;
    card2Title: string;
    card2Subtitle: string;
    card3Title: string;
    card3Subtitle: string;
    chooseLanguage: string;
  };
  home: {
    question: string;
    questionLabel: string;
    placeholder: string;
    worldMood: string;
    allAnswers: string;
    editAnswer: string;
    profileMsg: string;
    profileCta: string;
    liveBannerMsg: string;
    liveBannerCta: string;
  };
  progress: {
    xpGained: (n: number) => string;
    levelUp: (n: number) => string;
    streakBrokenTitle: string;
    streakBrokenMsg: string;
    streakBrokenCta: string;
    cliffhangerTitle: string;
    cliffhangerLockedHint: string;
    cliffhangerCountdownSuffix: string;
    remindMe: string;
    reminderOn: string;
  };
  solo: {
    question: string;
    roundLabel: string;
    timer45: string;
    changeStyle: string;
    placeholder: string;
    submit: string;
    bestAnswer: string;
    votes: string;
    allResults: string;
    playAgain: string;
  };
  party: {
    question: string;
    playWithFriends: string;
    playerCount: string;
    createRoom: string;
    youBecomeHost: string;
    orJoin: string;
    codePlaceholder: string;
    join: string;
    invalidCodeTitle: string;
    invalidCodeMsg: string;
    roomCodeLabel: string;
    shareCode: string;
    playersReady: (n: number) => string;
    startGame: string;
    hostHint: string;
    partyRound: string;
    placeholder: string;
    submit: string;
    playerLabel: (n: number) => string;
    scoreboard: string;
    leaveLobby: string;
    notLoggedInTitle: string;
    notLoggedInMsg: string;
    createNotLoggedInMsg: string;
    createFailedTitle: string;
    createFailedMsg: string;
    nextRoundBtn: string;
    endVotingBtn: string;
    continueBtn: string;
    gameOverTitle: string;
    waitingForHost: string;
    tieTitle: string;
    tieMsg: string;
    tieXpToast: string;
  };
  fanstage: {
    subLabel: string;
    placeholder: string;
    submit: string;
    pickedLabel: string;
    answersToday: string;
    fanAnswers: string;
    nextQuestion: string;
    hostLabel: string;
    submitted: string;
    yourAnswer: string;
    emptyFeed: string;
    hostOnly: string;
    questionCounter: (n: number) => string;
    fanLabel: (n: number) => string;
  };
  starduell: {
    duelLabel: string;
    leading: string;
  };
  profile: {
    confirmTitle: string;
    confirmMsg: (email: string) => string;
    backToLogin: string;
    spamHint: string;
    logoSubSignup: string;
    logoSubLogin: string;
    loginTab: string;
    signupTab: string;
    usernameLabel: string;
    usernamePlaceholder: string;
    emailLabel: string;
    emailPlaceholder: string;
    passwordLabel: string;
    submitLogin: string;
    submitSignup: string;
    legalText: string;
    xpHint: (rem: number, lvl: number) => string;
    streakSingular: string;
    streakPlural: string;
    answersLabel: string;
    winsLabel: string;
    logout: string;
    totalScore: string;
    historyTitle: string;
    historyEmpty: string;
    wonBadge: string;
    avatarUploadFailedMsg: string;
    deleteAccountBtn: string;
    deleteAccountConfirmTitle: string;
    deleteAccountConfirmMsg: string;
    deleteAccountConfirmBtn: string;
    deleteAccountCancelBtn: string;
    deleteAccountFailedMsg: string;
  };
  player: {
    levelLabel: string;
    streakSingular: string;
    streakPlural: string;
    xpLabel: string;
    identityTitle: string;
    identityEmpty: string;
    historyTitle: string;
    historyEmpty: string;
    wonBadge: string;
    notFoundTitle: string;
    notFoundMsg: string;
    followersLabel: string;
    followingLabel: string;
    followBtn: string;
    followingBtn: string;
  };
  feed: {
    empty: string;
    giftToast: string;
  };
  search: {
    placeholder: string;
    prompt: string;
    noResults: string;
  };
}

export const translations: Record<Lang, Translations> = {
  DE: { /* ... full German translation object, see lib/i18n.ts lines 191-373 ... */ },
  AR: { /* ... full Arabic translation object, see lib/i18n.ts lines 375-557 ... */ },
  EN: { /* ... full English translation object, see lib/i18n.ts lines 559-741 ... */ },
};
```

Notes:
- Three languages are fully parallel — every key in `Translations` is implemented for DE, AR, and EN with no gaps observed.
- `LANGS` order is `["EN", "DE", "AR"]`, which drives the order of the language-toggle pills throughout the app.
- Several keys are functions (`xpGained`, `levelUp`, `playersReady`, `playerLabel`, `xpHint`, `streakBrokenMsg`... etc. — actually `streakBrokenMsg` is a plain string; functions are: `xpGained`, `levelUp`, `playersReady`, `playerLabel`, `questionCounter`, `fanLabel`, `confirmMsg`, `xpHint`) taking numeric or string args for interpolation.

---

## lib/leveling.ts

```typescript
// Level ↔ XP curve. Only a handful of levels are pinned by design; the
// rest are derived so the curve stays smooth and leveling never stalls.
const LEVEL_ANCHORS: [level: number, xp: number][] = [
  [1, 0],
  [2, 100],
  [3, 300],
  [5, 800],
  [10, 2500],
];

export function xpForLevel(level: number): number {
  const exact = LEVEL_ANCHORS.find(([l]) => l === level);
  if (exact) return exact[1];

  for (let i = 0; i < LEVEL_ANCHORS.length - 1; i++) {
    const [l1, x1] = LEVEL_ANCHORS[i];
    const [l2, x2] = LEVEL_ANCHORS[i + 1];
    if (level > l1 && level < l2) {
      const t = (level - l1) / (l2 - l1);
      return Math.round(x1 + t * (x2 - x1));
    }
  }

  // Beyond the last anchor: keep extrapolating at the last segment's slope.
  const [lLast, xLast] = LEVEL_ANCHORS[LEVEL_ANCHORS.length - 1];
  const [lPrev, xPrev] = LEVEL_ANCHORS[LEVEL_ANCHORS.length - 2];
  const slope = (xLast - xPrev) / (lLast - lPrev);
  return Math.round(xLast + slope * (level - lLast));
}

export function levelForXP(xp: number): number {
  let level = 1;
  while (xpForLevel(level + 1) <= xp) level++;
  return level;
}
```

---

## store/index.ts

```typescript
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
  // 'lobby' before the host starts the game, 'playing' for the duration of
  // the match, 'ended' once the final round's close_round has run. Host-
  // driven only (see rooms.startGame / rooms.closeRound in lib/supabase.ts).
  phase: "lobby" | "playing" | "ended";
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
  style: string;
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
  setUser: (user: User | null) => void;
  setLoading: (loading: boolean) => void;
  updateXP: (xp: number, level: number) => void;
  setHasHydrated: (hasHydrated: boolean) => void;
  addAnswerToHistory: (entry: AnswerHistoryEntry) => void;
  // Patches the most recently added entry once a round's vote outcome is
  // known — entries are saved at submit time, before that's decided.
  updateLatestAnswer: (patch: { xpDelta?: number; won?: boolean }) => void;
  addAnsweredQuestionId: (questionId: string) => void;
  // Account deletion: wipes local auth state so no stale user/history
  // survives the account being gone server-side.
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
      addAnsweredQuestionId: (questionId) =>
        set((state) =>
          state.answeredQuestionIds.includes(questionId)
            ? state
            : { answeredQuestionIds: [...state.answeredQuestionIds, questionId] }
        ),
      resetAuth: () => set({ user: null, answerHistory: [], answeredQuestionIds: [] }),
    }),
    {
      name: "efred-auth",
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (state) => ({
        user: state.user,
        answerHistory: state.answerHistory,
        answeredQuestionIds: state.answeredQuestionIds,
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

  addXP: (amount: number) => AddXPResult;
  recordAnswerSubmitted: () => { days: number; changed: boolean };
  checkStreakOnOpen: () => { broken: boolean };
  // Account deletion: this device's local XP/level/streak belong to the
  // account that's gone now — don't leave them dangling for whatever
  // account signs in next.
  reset: () => void;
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

      reset: () => set({ xp: 0, level: 1, streakDays: 0, streakLastDate: null }),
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
```

---

## constants/design.ts

```typescript
// constants/design.ts
// Single source of truth for all design decisions

export type StyleKey = "funny" | "honest" | "brave" | "empathy";

export const StyleColors: Record<StyleKey, string> = {
  funny:   "#D97706",
  honest:  "#0F766E",
  brave:   "#DC2626",
  empathy: "#6D28D9",
} as const;

export const Colors = {
  bg:          "#0A0A0F",
  surface:     "#13131F",
  surfaceHigh: "#1A1A2E",
  border:      "#1E1E2E",
  text:        "#FFFFFF",
  muted:       "rgba(255,255,255,0.4)",
  sub:         "rgba(255,255,255,0.65)",
  accent:      "#6D28D9",
  accentDim:   "rgba(109,40,217,0.18)",
  accentGlow:  "rgba(109,40,217,0.35)",
  red:         "#DC2626",
  redDim:      "rgba(239,68,68,0.12)",
  amber:       "#D97706",
  amberDim:    "rgba(217,119,6,0.12)",
  green:       "#059669",
  teal:        "#0F766E",
  pink:        "#BE185D",
  purple:      "#6D28D9",
  purpleMid:   "#8B5CF6",
  purpleLight: "#EDE9FE",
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
