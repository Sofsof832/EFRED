// lib/supabase.ts
// Single source of truth for all Supabase interactions

import AsyncStorage from "@react-native-async-storage/async-storage";
import { createClient, type SupabaseClient, type RealtimeChannel } from "@supabase/supabase-js";
import { decode } from "base64-arraybuffer";
import type { Database, Enums } from "./database.types";
import type { CompanionStyleKey } from "../constants/design";
import { reportError } from "./sentry";
import { isExpectedSafetyRejection } from "./ugcErrors";
import { trackRoomChannel, breadcrumb, captureRealtimeProblem, type RoomResyncReason } from "./roomResync";
import { shouldApplyRoomSnapshot } from "./roomGuards";
import { DAILY_RESULTS_WINDOW, mergeOwnIntoWindow } from "./dailyResults";
import { isMissingDailyDateColumnError } from "./dailyAnswerGuard";
import { TWIN_CONSENT_VERSION, type TwinPortrait, type Trilingual } from "./twin";
import { useRoomStore } from "../store";

// Room resync (subscribeToRoom): does the freshly read row differ from the
// room in the store? Column by column over the fresh row, since the store's
// copy can come from a realtime payload or a room-actions response with a
// different key order.
function roomDiffers(fresh: Record<string, unknown>, current: Record<string, unknown> | null): boolean {
  if (!current) return true;
  return Object.keys(fresh).some((key) => JSON.stringify(fresh[key]) !== JSON.stringify(current[key]));
}

// Party create/join failures (Launch Readiness P0 #1) — the callers catch
// and alert, so these never reach Sentry's global handler on their own.
// Only failures that point at us rather than the player: network errors,
// 5xx, and 429 (rate limit hit). A wrong/expired code (4xx) is not
// reported. Message stays constant per action+status so Sentry groups a
// spike into one issue; the response body goes into `extra`.
function reportRoomActionFailure(action: string, status: number | "network", detail: unknown): void {
  if (status !== "network" && status !== 429 && status < 500) return;
  // A suspended account trying to create/join a room is an expected
  // rejection (user_suspension_extend.sql), shown to the user — not a bug.
  if (isExpectedSafetyRejection(detail)) return;
  reportError(new Error(`room-actions ${action} failed (${status})`), { action, status, detail });
}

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

// Thrown by auth.signUp for an email that already has an account.
export class SignupConflictError extends Error {
  constructor(public readonly reason: "email_taken" | "username_taken") {
    super(reason);
    this.name = "SignupConflictError";
  }
}

export const auth = {
  // termsVersion: the Terms/Privacy version the user explicitly accepted
  // (signup checkbox). Recorded with the acceptance time in the auth
  // user's metadata — auth.users.created_at is the server-side timestamp
  // of that same signup.
  // birthYear: the year the player entered in the signup age check
  // (lib/ageGate.ts) — stored next to the terms acceptance, no schema change.
  signUp: async (email: string, password: string, username: string, termsVersion?: string, birthYear?: number) => {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          username,
          ...(termsVersion ? { terms_version: termsVersion, terms_accepted_at: new Date().toISOString() } : {}),
          ...(birthYear ? { birth_year: birthYear } : {}),
        },
      },
    });
    if (error) throw error;
    // An email that is already registered comes back WITHOUT an error when
    // email confirmation is on (Supabase hides which emails exist) — only
    // the empty identities list tells it apart. Without this check the app
    // showed "check your email" and a second signup looked successful.
    if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      throw new SignupConflictError("email_taken");
    }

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

  // True when another account already uses this username (case-insensitive).
  // Checked before signUp so a taken name never creates a second auth
  // account whose profile row then fails to insert. Best-effort: a failed
  // lookup returns false and the signup goes ahead as before.
  isUsernameTaken: async (username: string): Promise<boolean> => {
    const { data, error } = await supabase
      .from("users")
      .select("id")
      .ilike("username", username.replace(/[\\%_]/g, (c) => `\\${c}`))
      .limit(1);
    if (error) return false;
    return (data ?? []).length > 0;
  },

  signIn: async (email: string, password: string) => {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    return data;
  },

  signOut: () => supabase.auth.signOut(),

  // Self-service "Passwort vergessen" — Supabase Auth sends the reset
  // email and handles the token itself, nothing custom here. redirectTo
  // must be the deep link the app registers for incoming recovery links
  // (see lib/deepLinks.ts / app/reset-password.tsx) and must also be
  // registered in Supabase Dashboard's Redirect URLs allow-list.
  requestPasswordReset: async (email: string, redirectTo: string) => {
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo });
    if (error) throw error;
  },

  // Sets a new password on the currently active session — used by
  // app/reset-password.tsx once it's established a recovery session from
  // the incoming deep link's tokens.
  updatePassword: async (password: string) => {
    const { error } = await supabase.auth.updateUser({ password });
    if (error) throw error;
  },

  getUser: async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return null;

    // is_admin lives in admin_flags, not a users column (see
    // supabase/sql/admin_setup.sql for why) — a separate, best-effort RPC
    // call rather than a join, so a hiccup here never blocks login.
    const isAdmin = await supabase.rpc("is_admin").then(
      ({ data }) => !!data,
      () => false
    );

    // maybeSingle (not single): zero rows is a valid outcome here, not an
    // error — single() would 406 instead of returning null.
    const { data, error } = await supabase.from("users").select("*").eq("id", user.id).maybeSingle();
    if (error) throw error;
    if (data) return { ...data, isAdmin };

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
    return { ...created, isAdmin };
  },

  // Fixed-amount XP events, resolved and credited entirely server-side
  // (auth.uid() — never a client-supplied user id or amount; see
  // supabase/sql/award_xp_event_consolidated.sql for award_xp_event).
  // answerId is required for "vote" — the RPC now verifies a matching
  // public.votes row exists for (caller, answerId) before awarding
  // anything, closing the gap where 'vote' XP could be claimed with no
  // vote ever cast. Unused for the other event types.
  awardXP: async (eventType: "answer" | "vote" | "win" | "archive_answer", answerId?: string) => {
    const { error } = await supabase.rpc("award_xp_event", { event_type: eventType, p_answer_id: answerId ?? null });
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

  // Resets users.win_streak to 0 server-side (see supabase/sql/combo_system.sql)
  // — call whenever the signed-in player's own round resolves as a loss or
  // tie, so the combo multiplier award_xp_event('win') applies next time
  // stays in sync with what the client displays.
  resetWinStreak: async () => {
    const { error } = await supabase.rpc("reset_win_streak");
    if (error) throw error;
  },

  // Public profile fields only — no email/subscription/tier. Relies on the
  // "users_select_public" RLS policy (see supabase/sql/users_public_read_policy.sql).
  getPublicProfile: async (userId: string) => {
    const { data, error } = await supabase
      .from("users")
      .select("id, username, display_name, avatar_url, level, xp, streak_days, bio")
      .eq("id", userId)
      .maybeSingle();
    if (error) throw error;
    return data;
  },

  // Updates the caller's own profile fields via update_profile (see
  // supabase/sql/profile_bio.sql) — omit a field (or leave it undefined)
  // to leave it unchanged server-side. Only `bio` is exposed through the
  // UI today (app/(tabs)/profile.tsx); username/avatar_url are accepted
  // by the RPC too but aren't wired to any editing UI yet (avatar_url
  // still goes through uploadAvatar above).
  updateProfile: async (fields: { bio?: string; username?: string; avatar_url?: string }): Promise<void> => {
    const { error } = await supabase.rpc("update_profile", {
      p_bio: fields.bio ?? null,
      p_username: fields.username ?? null,
      p_avatar_url: fields.avatar_url ?? null,
    });
    if (error) throw error;
  },

  // "Benachrichtigungen bei Kommentaren & Reaktionen" toggle (profile.tsx)
  // — a plain users table update under users_update_own (same RLS path as
  // avatar_url below), read server-side by supabase/functions/
  // notify-engagement/index.ts before sending a push. See
  // supabase/sql/notify_engagement.sql.
  setNotifyOnEngagement: async (enabled: boolean): Promise<void> => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error("Must be signed in");
    const { error } = await supabase.from("users").update({ notify_on_engagement: enabled }).eq("id", user.id);
    if (error) throw error;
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

// ── USERS (blocking) ────────────────────────────────────────────
// See supabase/sql/comments.sql section 3 — one-directional mute, RLS-
// scoped to the caller's own rows, so both of these are plain table
// reads/writes, no RPC needed (same shape as social.followUser/
// getFollowingAmong).
export interface FriendTodayAnswer {
  id: string;
  text: string;
  createdAt: string;
  userId: string;
  username: string | null;
  avatarUrl: string | null;
  questionText: { de: string; ar: string; en: string | null };
}

export const users = {
  block: async (userId: string): Promise<void> => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error("Must be signed in to block");
    const { error } = await supabase
      .from("blocked_users")
      .insert({ blocker_user_id: user.id, blocked_user_id: userId });
    if (error) {
      if (error.code === "23505") return; // already blocked — nothing more to do
      throw error;
    }
  },

  // Lifts a block (player profile's "Unblock") — blocked_users_delete_own
  // only ever matches the caller's own rows.
  unblock: async (userId: string): Promise<void> => {
    const { data: { session } } = await supabase.auth.getSession();
    const me = session?.user?.id;
    if (!me) throw new Error("Must be signed in to unblock");
    const { error } = await supabase
      .from("blocked_users")
      .delete()
      .eq("blocker_user_id", me)
      .eq("blocked_user_id", userId);
    if (error) throw error;
  },

  // Has the signed-in caller blocked this user? (RLS only exposes the
  // caller's own block rows — whether someone blocked YOU stays private.)
  isBlocked: async (userId: string): Promise<boolean> => {
    const { data: { session } } = await supabase.auth.getSession();
    const me = session?.user?.id;
    if (!me) return false;
    const { count, error } = await supabase
      .from("blocked_users")
      .select("blocked_user_id", { count: "exact", head: true })
      .eq("blocker_user_id", me)
      .eq("blocked_user_id", userId);
    if (error) return false;
    return (count ?? 0) > 0;
  },

  // Every user id the signed-in caller has blocked — empty set for guests.
  // Used client-side to filter blocked users' content out of
  // answers.getForQuestion/getRecent below, which are plain PostgREST
  // reads (not RPCs), so there's no server-side query to add the exclusion
  // to the way get_feed's redefinition in comments.sql does it for Feed.
  // Never throws — both callers are on the hot path for every answer list
  // in the app (including Party's per-poll refetch), so a failure here
  // (e.g. supabase/sql/comments.sql hasn't been run yet and blocked_users
  // doesn't exist) degrades to "no blocking applied" rather than breaking
  // answer loading entirely.
  getBlockedIds: async (): Promise<Set<string>> => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return new Set();
      const { data, error } = await supabase
        .from("blocked_users")
        .select("blocked_user_id")
        .eq("blocker_user_id", user.id);
      if (error) throw error;
      return new Set((data ?? []).map((r) => r.blocked_user_id));
    } catch {
      return new Set();
    }
  },
};

// ── QUESTIONS ────────────────────────────────────────────────

export const questions = {
  // Party rooms only store question_id on the room row — this resolves
  // the actual text once a room's current question changes. Embeds the
  // submitter's username (via the submitted_by_user_id FK — null for
  // every non-community question, which PostgREST embeds as a null
  // `submitter` rather than an error) so party.tsx can show the "💡 von
  // @username" credit line without a second round trip.
  getById: async (id: string) => {
    const { data, error } = await supabase
      .from("questions")
      .select("*, submitter:submitted_by_user_id(username)")
      .eq("id", id)
      .maybeSingle();
    if (error) throw error;
    return data;
  },

  // Today's daily questions — 3, or 5 once the 5-card switch is on
  // (supabase/sql/daily_five.sql); the screen works with whatever count
  // comes back. Since daily_five.sql each row may also carry its topic
  // (Welt / Sport & Stars / KI lanes), answer options, a "Worum geht's?"
  // context and a source.
  // Ordered so the Home/Heute screen always starts at slot 1 and steps
  // through in order. An empty array (not an error) is a valid, expected
  // outcome when the admin hasn't confirmed today's questions yet —
  // caller shows a "coming soon" state, never a random fallback.
  // submitter: same embedded-username join as getById above, for the
  // Heute screen's "💡 von @username" credit line.
  getDaily: async () => {
    // Best-effort: fills any of today's 3 slots the admin hasn't set (or
    // hasn't confirmed) yet — see ensure_daily_questions in supabase/sql/
    // daily_fallback.sql. Swallowed on failure so a transient RPC error
    // never blocks fetching whatever's already published; the select
    // below is still the source of truth either way.
    const { error: ensureError } = await supabase.rpc("ensure_daily_questions");
    if (ensureError) console.warn("[questions.getDaily] ensure_daily_questions failed:", ensureError);

    const today = new Date().toISOString().split("T")[0];
    const { data, error } = await supabase
      .from("questions")
      .select("*, submitter:submitted_by_user_id(username)")
      .eq("is_daily", true)
      .eq("daily_date", today)
      .not("daily_slot", "is", null)
      .order("daily_slot", { ascending: true });
    if (error) throw error;
    // `as unknown as` — question_type has existed on every questions row
    // since supabase/sql/question_types.sql, but lib/database.types.ts's
    // hand-maintained `questions` Row type was never regenerated to
    // include it (same gap admin/index.tsx already works around with its
    // own local QuestionType-typed interfaces instead of the generated
    // Row type), so a direct `as` here sees zero structural overlap.
    return (data ?? []) as unknown as {
      id: string; text_de: string; text_ar: string; text_en: string | null; daily_slot: number;
      // The publication day (= today here) — keys "already answered" and the
      // one-answer-per-publication rule (lib/dailyAnswerGuard.ts).
      daily_date: string;
      submitted_by_user_id: string | null; show_author: boolean;
      submitter: { username: string } | null;
      question_type: string;
      // supabase/sql/daily_five.sql — absent (undefined) before it runs.
      topic?: string | null;
      answer_options?: unknown;
      news_context_de?: string | null;
      news_context_ar?: string | null;
      news_context_en?: string | null;
      news_source_name?: string | null;
      news_source_url?: string | null;
      valid_until?: string | null;
    }[];
  },

  getByTier: async (tier: Enums<"question_tier">, limit = 5) => {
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
  //
  // `category` narrows the pool to a single Arena (see lib/arenas.ts) via
  // the RPC's p_category param (see supabase/sql/couple_mode.sql) — pass
  // undefined/omit for the default "Gemischt" (mixed) pool; the ARENAS
  // "mixed" entry is a client-only sentinel and must never be forwarded
  // here as a literal category value.
  getRandom: async (excludeIds: string[] = [], category?: string) => {
    const params: { exclude_ids: string[]; p_category?: string } = { exclude_ids: excludeIds };
    if (category) params.p_category = category;
    const { data, error } = await supabase.rpc("get_random_question", params);
    if (error) throw error;
    return data as { id: string; text_de: string; text_ar: string; text_en: string | null }[] | null;
  },

  // "Antwort des Tages" — the most-voted answer across ALL of yesterday's
  // 3 daily questions (see supabase/sql/reactions.sql's
  // get_answer_of_the_day). Null means nobody answered any of yesterday's
  // daily questions (or none were configured) — the Heute screen simply
  // doesn't show the featured card in that case.
  getAnswerOfTheDay: async () => {
    const { data, error } = await supabase.rpc("get_answer_of_the_day");
    if (error) throw error;
    const row = (data as any[] | null)?.[0] ?? null;
    return row as {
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
    } | null;
  },

  // Feature #4 — "Kommentar des Tages": the most recent non-flagged comment
  // on the SAME answer getAnswerOfTheDay features (see
  // get_featured_comment_today in supabase/sql/highlight_comment.sql, which
  // locates that answer identically). Null means either nobody answered
  // yesterday's daily questions, or that answer has no comments yet — the
  // Heute screen simply doesn't show the card in either case.
  getFeaturedCommentToday: async () => {
    const { data, error } = await supabase.rpc("get_featured_comment_today");
    if (error) throw error;
    const row = (data as any[] | null)?.[0] ?? null;
    return row as {
      comment_text: string;
      commenter_username: string | null;
      commenter_avatar_url: string | null;
      question_text_de: string;
      question_text_ar: string;
      question_text_en: string | null;
    } | null;
  },

  // "Letzte Woche" archive — one row per daily question from the last
  // p_days days (yesterday back through p_days ago, today excluded), each
  // with its answer count, top-voted answer, and the calling user's own
  // answer if they submitted one (see supabase/sql/weekly_archive.sql's
  // get_weekly_archive). my_answer_id/my_answer_text are null both for a
  // question the player hasn't answered yet AND for a guest (no auth.uid()
  // server-side) — both read as "show the catch-up prompt" client-side.
  getWeeklyArchive: async (days = 7) => {
    const { data, error } = await supabase.rpc("get_weekly_archive", { p_days: days });
    if (error) throw error;
    return (data ?? []) as {
      question_id: string;
      text_de: string;
      text_ar: string;
      text_en: string | null;
      daily_date: string;
      // Reconstructed 1/2/3 order within the day (row_number over
      // daily_question_log, not a real stored slot — see
      // weekly_archive.sql's header comment), never null.
      daily_slot: number;
      answer_count: number;
      comment_count: number;
      top_answer_text: string | null;
      top_answer_username: string | null;
      top_answer_style: string | null;
      top_answer_votes: number | null;
      my_answer_id: string | null;
      my_answer_text: string | null;
      submitted_by_user_id: string | null;
      show_author: boolean;
      submitter_username: string | null;
    }[];
  },
};

// ── PROFILE DAILY QUESTION ──────────────────────────────────────
// See supabase/sql/profile_daily_question.sql. `(supabase as any)` on
// every call here — none of these three RPCs exist in the generated
// Database type yet (no regeneration has run since this feature's SQL),
// same pattern used throughout this file for anything added after the
// last types regeneration (e.g. get_feed above, admin.getAdminStats).
export interface ProfileQuestion {
  id: string;
  text: string;
  profile_owner_id: string;
  profile_question_date: string;
  is_active: boolean;
}

export const profileQuestions = {
  // Today's active question for a user if one exists, else their most
  // recently closed one — never a list (no archive UI in V1). Null means
  // this user has never published one. Public (guests may view).
  get: async (userId: string): Promise<ProfileQuestion | null> => {
    const { data, error } = await (supabase as any).rpc("get_profile_question", { p_user_id: userId });
    if (error) throw error;
    return (data && data[0]) ?? null;
  },
  // Throws with a specific message on: already posted today, empty text,
  // too long, or disallowed language (see the RPC's own checks) — callers
  // should surface error.message directly, it's already user-facing.
  publish: async (text: string, language: Enums<"language_code">): Promise<void> => {
    const { data, error } = await (supabase as any).rpc("publish_profile_question", {
      p_text: text,
      p_language: language,
    });
    if (error) throw error;
    // Push to followers — the in-app rows come from the
    // on_profile_question_published_notify trigger
    // (profile_question_published_notify.sql). Fire-and-forget, never throws.
    if (data?.id) void engagement.notifyProfileQuestionPublished(data.id);
  },
  // Throws on: not found, self-answer, question closed, already
  // answered, empty/too-long text, or disallowed language.
  submitAnswer: async (questionId: string, text: string, language: Enums<"language_code">): Promise<void> => {
    const { data, error } = await (supabase as any).rpc("submit_profile_question_answer", {
      p_question_id: questionId,
      p_text: text,
      p_language: language,
    });
    if (error) throw error;
    // Push to the question owner — the in-app notifications row is
    // already handled server-side (on_profile_question_answer_insert_notify
    // trigger, profile_daily_question.sql); this is the separate,
    // client-invoked push half, same split every other engagement
    // notification (comment/reaction/follow) already uses. Fire-and-forget
    // (engagement.notify never throws) — a push hiccup must never make the
    // answer submission itself look like it failed.
    if (data?.id) void engagement.notify(data.id, "profile_question_answer");
  },
};

// ── ANSWERS ──────────────────────────────────────────────────

export const answers = {
  // Guests (no session) may still submit with user_id null, but ONLY when
  // room_id is set (party rooms) — see daily_answers_require_account.sql.
  // For room_id null (daily/solo, including WeeklyArchive's catch-up),
  // answers_insert_own now requires auth.uid() = user_id; an unauthenticated
  // call here fails at the RLS layer, and both call sites gate on
  // currentUser before ever reaching this function so that failure isn't
  // meant to be hit in practice (app/(tabs)/index.tsx's submitAnswer,
  // components/WeeklyArchive.tsx's handleCatchUpSubmit).
  //
  // Consequence for reading old rows: room_id IS NULL AND user_id IS NULL
  // used to be ambiguous between "guest played solo" and "the answering
  // account was later deleted" (see account_deletion_fk_hardening.sql's
  // SET NULL on answers.user_id) — a real gap, since answers has no
  // guest_name-equivalent enforced the way room_participants/rooms do.
  // Going forward, only "deleted account" is possible for a NEW row in
  // that shape — a guest can no longer produce it. This does NOT
  // retroactively disambiguate rows from before daily_answers_require_
  // account.sql shipped (4 confirmed guest rows at the time it landed);
  // any display site keying off this signal must account for that if it
  // ever needs to distinguish rows older than that migration.
  submit: async (params: {
    question_id: string;
    text: string;
    // Nullable so the daily flow (app/(tabs)/index.tsx) can save style =
    // null now that companions read from received reactions instead of
    // self-selected style (reaction_companion_migration.sql) — every
    // other caller (Party, Solo, Whosaidit, Impostor, Guessme) keeps
    // passing a real style value untouched.
    style: Enums<"answer_style"> | null;
    language: Enums<"language_code">;
    room_id?: string;
    guest_name?: string;
    // Publication day of a daily answer (Heute: the question's daily_date,
    // Weekly Archive: the archived day). The server validates it
    // (daily_answer_publication.sql) and derives it when absent; party
    // answers never send it.
    daily_date?: string | null;
    // Picked answer option of an opinion card (0-based, questions.
    // answer_options — supabase/sql/daily_five.sql); validated by the
    // enforce_answer_choice trigger. Never sent when null.
    choice?: number | null;
  }) => {
    const { data: { user } } = await supabase.auth.getUser();

    const { daily_date, choice, ...rest } = params;
    const row: Record<string, unknown> = {
      ...rest,
      user_id: user?.id ?? null,
      guest_name: user ? null : params.guest_name ?? null,
      moderated: false,
    };
    // Before daily_five.sql the column doesn't exist — the answer is then
    // saved without its option rather than failing (see the retry below).
    if (choice !== null && choice !== undefined) row.choice = choice;
    // `as any` — answers.daily_date isn't in the generated types yet.
    const insert = (withDate: boolean) => (supabase as any)
      .from("answers")
      .insert(withDate && daily_date ? { ...row, daily_date } : row)
      .select()
      .single();
    let { data: answer, error } = await insert(true);
    // App released before the migration (or rolled back with the column
    // dropped): save without the publication day rather than failing.
    if (error && daily_date && isMissingDailyDateColumnError(error)) {
      ({ data: answer, error } = await insert(false));
    }
    if (error && "choice" in row && isMissingColumnError(error, "choice")) {
      delete row.choice;
      ({ data: answer, error } = await insert(true));
      if (error && daily_date && isMissingDailyDateColumnError(error)) ({ data: answer, error } = await insert(false));
    }

    // Moderation happens server-side BEFORE this insert succeeds — the
    // answer_content_filter.sql trigger (shared banned-words filter) raises
    // "Answer contains disallowed language" and nothing is stored; callers
    // map that via lib/ugcErrors.ts. The old fire-and-forget call to the
    // moderate-answer edge function was removed: that function was never
    // deployed, and deploying it would have sent every answer to a third
    // party (Anthropic) without a privacy-policy basis.
    if (error) throw error;

    return answer;
  },

  // Single answer by id, joined with its question text and author info —
  // powers app/answer/[id].tsx, the destination for a comment/reaction
  // notification tap (app/notifications.tsx). answers_read_all
  // (database/schema.sql) is `using (true)`, so this works regardless of
  // whether the caller follows the answer's author.
  // questions' submitter fields, same embedded-username join as
  // questions.getById/getDaily above — resolved at read time, not
  // denormalized. Nested under the questions:question_id(...) embed
  // (PostgREST's syntax for "a join within a join"), not a second
  // top-level select.
  getById: async (id: string) => {
    const { data, error } = await supabase
      .from("answers")
      .select(`
        *,
        users:user_id (username, avatar_url, level),
        questions:question_id (
          text_de, text_ar, text_en, submitted_by_user_id, show_author,
          submitter:submitted_by_user_id (username)
        )
      `)
      .eq("id", id)
      .maybeSingle();
    if (error) throw error;
    return data;
  },

  // Always scoped to this exact question_id (and, in a room, that room_id
  // too) — never a broader "today's daily answers" or "is_daily" filter.
  // Logged so a mis-scoped call site (wrong/stale question_id passed in)
  // shows up immediately instead of silently rendering another question's
  // answers — see the 2026-07-21 fix in app/(tabs)/index.tsx for the bug
  // this was added to help diagnose (the query itself was always correctly
  // scoped; the bug was stale async fetches in the caller, not this filter).
  //
  // reactions(count) — a PostgREST aggregate embed via the reactions.
  // answer_id FK, not a query filter — gives each row a
  // `reactions: [{ count: N }]` array (empty array, not a null/0 count,
  // when an answer has zero reactions). Added for Heute's reaction-based
  // winner/near-miss/world-mood ranking (app/(tabs)/index.tsx) once voting
  // was removed; Party, which also calls this function, just ignores the
  // extra field.
  // Pre-check against the same banned-words filter the answers trigger
  // enforces (answer_content_filter.sql). For flows that commit local state
  // before their insert (Heute). Fails OPEN on a network/RPC error — the
  // server-side trigger still rejects disallowed text either way.
  isTextAllowed: async (text: string): Promise<boolean> => {
    try {
      const { data, error } = await (supabase as any).rpc("is_answer_text_allowed", { p_text: text });
      if (error) return true;
      return data !== false;
    } catch {
      return true;
    }
  },

  // Does the signed-in user already have an answer for this question in this
  // room? Party's timeout fallback asks this before sending "(no answer)",
  // so a timer that fires after the player's own (or a lost-response)
  // submit never writes a second answer. Uses the cached session (no auth
  // network round trip). Guests (no session) -> false: only the client-side
  // one-submit-per-question guard applies to them.
  hasOwnRoomAnswer: async (question_id: string, room_id: string): Promise<boolean> => {
    const { data: { session } } = await supabase.auth.getSession();
    const userId = session?.user?.id;
    if (!userId) return false;
    const { count, error } = await supabase
      .from("answers")
      .select("id", { count: "exact", head: true })
      .eq("question_id", question_id)
      .eq("room_id", room_id)
      .eq("user_id", userId);
    if (error) throw error;
    return (count ?? 0) > 0;
  },

  // Heute's results for one daily question (Block 2A) — replaces
  // getForQuestion(qid, undefined, 10) on that screen only. getForQuestion
  // stays as it was for its other callers (Party/Couple/Whosaidit need
  // their room's answers by vote_count; ProfileQuestionSection needs
  // is_profile_question rows; app/question/[id].tsx is untouched).
  //  - room_id IS NULL: no Party/Couple/Whosaidit room answers (RLS would
  //    otherwise let a participant's own rooms' answers leak in whenever a
  //    room happened to use today's question).
  //  - is_profile_question = false: no Profile Daily Question answers.
  //  - created_at DESC, id DESC: vote_count is always 0 for daily answers
  //    since voting was removed, so the old ORDER BY was effectively none
  //    and the 10 rows returned were arbitrary. id is the unique tie-breaker.
  // Ranking by reactions happens client-side over this window — see
  // lib/dailyResults.ts.
  // daily_date: the publication shown — a question published again on a
  // later day must not mix its two days' answers. null/absent, or the
  // column not existing yet, falls back to all daily answers to the question.
  getDailyResults: async (question_id: string, daily_date?: string | null, limit: number = DAILY_RESULTS_WINDOW) => {
    // `(supabase as any)` — is_profile_question isn't in the generated
    // Database type yet; same pattern as getOwnHistory below.
    let useDate = !!daily_date;
    const base = () => {
      const q = baseAll();
      return useDate ? q.eq("daily_date", daily_date) : q;
    };
    const baseAll = () => (supabase as any)
      .from("answers")
      .select(`
        *,
        users:user_id (username, avatar_url, level),
        reactions(count)
      `)
      .eq("question_id", question_id)
      .is("room_id", null)
      .eq("is_profile_question", false)
      .eq("is_flagged", false);
    // The signed-in player's own answer, fetched alongside: an early
    // answerer on a busy question is older than the newest-N window and
    // would otherwise vanish from their own results on re-entry (no own
    // card, no payoff card, no winner-card reaction_seen). Session is read
    // locally (getSession), no extra auth round trip.
    const { data: { session } } = await supabase.auth.getSession();
    const ownUserId = session?.user?.id ?? null;
    const fetchBoth = () => Promise.all([
      base().order("created_at", { ascending: false }).order("id", { ascending: false }).limit(limit),
      ownUserId ? base().eq("user_id", ownUserId).order("created_at", { ascending: false }).limit(1) : Promise.resolve({ data: [], error: null }),
    ]);
    let [windowRes, ownRes] = await fetchBoth();
    if (windowRes.error && useDate && isMissingDailyDateColumnError(windowRes.error)) {
      useDate = false;
      [windowRes, ownRes] = await fetchBoth();
    }
    if (windowRes.error) throw windowRes.error;
    const merged = mergeOwnIntoWindow(windowRes.data ?? [], ownRes.error ? null : ownRes.data?.[0]);
    const blockedIds = await users.getBlockedIds();
    return blockedIds.size === 0 ? merged : merged.filter((a: any) => !a.user_id || !blockedIds.has(a.user_id));
  },

  // "So sieht's die Welt" — votes per answer option for one publication
  // (get_daily_choice_split, supabase/sql/daily_five.sql). null when the
  // function doesn't exist yet or fails — the card then just shows no bar.
  getChoiceSplit: async (question_id: string, daily_date?: string | null): Promise<{ choice: number; votes: number }[] | null> => {
    try {
      const { data, error } = await (supabase as any).rpc("get_daily_choice_split", {
        p_question_id: question_id,
        p_daily_date: daily_date ?? null,
      });
      if (error) return null;
      return ((data ?? []) as { choice: number; votes: number }[]).map((r) => ({ choice: Number(r.choice), votes: Number(r.votes) }));
    } catch {
      return null;
    }
  },

  getForQuestion: async (question_id: string, room_id?: string, limit?: number) => {
    let query = supabase
      .from("answers")
      .select(`
        *,
        users:user_id (username, avatar_url, level),
        reactions(count)
      `)
      .eq("question_id", question_id)
      .eq("is_flagged", false)
      .order("vote_count", { ascending: false });

    if (room_id) query = query.eq("room_id", room_id);
    if (limit) query = query.limit(limit);

    const { data, error } = await query;
    if (error) throw error;
    console.log(`[answers.getForQuestion] question_id=${question_id}${room_id ? ` room_id=${room_id}` : ""} -> ${data?.length ?? 0} answers`);
    // Client-side exclusion (not a query filter — user_id is nullable for
    // guest answers, and PostgREST's `not user_id in (...)` treats a null
    // column as unknown/excluded rather than kept, which would wrongly
    // hide every guest answer) — same reasoning as getRecent below. Also
    // covers Party voting, which reuses this same function.
    const blockedIds = await users.getBlockedIds();
    return blockedIds.size === 0 ? data : (data ?? []).filter((a: any) => !a.user_id || !blockedIds.has(a.user_id));
  },

  // The signed-in player's own answer to a specific question, filtered
  // directly by user_id — unlike getForQuestion (vote-ranked, capped at
  // `limit`), this never misses a real answer just because it has few
  // votes. Used to backfill daily questions answered in an earlier app
  // session (see app/(tabs)/index.tsx's daily-questions mount effect and
  // the "Alle teilen" end-of-day summary card). Guests have no user_id to
  // filter on, so this is registered-users-only by design.
  getOwnForQuestion: async (question_id: string, user_id: string) => {
    const { data, error } = await supabase
      .from("answers")
      .select("id, text, style")
      .eq("question_id", question_id)
      .eq("user_id", user_id)
      .maybeSingle();
    if (error) throw error;
    return data;
  },
  // The signed-in account's answer to ONE publication of this daily
  // question, if any — same scope as the one-answer-per-publication index
  // (supabase/sql/daily_answer_publication.sql): not a room/party answer,
  // not a profile-question answer, this daily_date only (a later
  // re-publication is a new question to answer). Used by Heute before
  // restoring a guest draft and right before saving (lib/dailyAnswerGuard
  // .ts). Unlike getOwnForQuestion above, safe when the same question was
  // also played in a Party room.
  getOwnDailyAnswer: async (question_id: string, user_id: string, daily_date: string): Promise<{ id: string; text: string; style: string | null } | null> => {
    // `(supabase as any)` — is_profile_question / daily_date aren't in the
    // generated types yet (same cast as getDailyResults). Throws if the
    // column doesn't exist yet — callers treat that as "unknown".
    const { data, error } = await (supabase as any)
      .from("answers")
      .select("id, text, style")
      .eq("question_id", question_id)
      .eq("user_id", user_id)
      .is("room_id", null)
      .eq("is_profile_question", false)
      .eq("daily_date", daily_date)
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    return (data as { id: string; text: string; style: string | null } | null) ?? null;
  },


  // 5 most recent answers for the daily question, excluding the answer the
  // player just submitted (by id, not user — works for guests too). Joins
  // the submitter's public username/avatar so results can reveal who
  // answered once voting is over (see app/player/[id].tsx).
  getRecent: async (question_id: string, excludeAnswerId?: string, limit = 5, daily_date?: string | null) => {
    // `(supabase as any)` — see getDailyResults (is_profile_question).
    const build = (withDate: boolean) => {
    let query = (supabase as any)
      .from("answers")
      .select(`
        *,
        users:user_id (username, avatar_url, level),
        reactions(count)
      `)
      .eq("question_id", question_id)
      // Only caller is Heute's right-after-submit refresh (app/(tabs)/
      // index.tsx) — same daily-only scope and stable order as
      // getDailyResults above (Block 2A).
      .is("room_id", null)
      .eq("is_profile_question", false)
      .eq("is_flagged", false)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(limit);

    if (excludeAnswerId) query = query.neq("id", excludeAnswerId);
    // Same publication only (see getDailyResults).
    if (withDate && daily_date) query = query.eq("daily_date", daily_date);
    return query;
    };

    let { data, error } = await build(true);
    if (error && daily_date && isMissingDailyDateColumnError(error)) ({ data, error } = await build(false));
    if (error) throw error;
    // See the matching comment in getForQuestion above — client-side, not
    // a query filter, so guest (null user_id) answers are never dropped.
    const blockedIds = await users.getBlockedIds();
    return blockedIds.size === 0 ? data : (data ?? []).filter((a: any) => !a.user_id || !blockedIds.has(a.user_id));
  },

  // Last N public answers by a user, newest first, with the question text
  // for context — powers the answer cards on a public profile.
  // room_id is null excludes Party/Couple room answers — the only three
  // places that ever insert into `answers` are Heute (no room_id at
  // all), Party, and Couple (both always pass room_id: currentRoom.id),
  // so this is equivalent to "answered via the Heute screen" in this
  // schema, same reasoning as get_feed's own room_id filter (see
  // comments.sql). Journey answers live in the separate journey_answers
  // table entirely, never in `answers`, so nothing extra is needed to
  // keep those out of a public profile's history.
  getPublicForUser: async (userId: string, limit = 10) => {
    // `(supabase as any)` — is_profile_question (profile_daily_question.sql)
    // isn't in the generated Database type yet, same reason as every
    // other post-regeneration column/RPC cast in this file.
    const { data, error } = await (supabase as any)
      .from("answers")
      .select(`
        id, text, style, vote_count, is_winner, created_at,
        questions ( text_de, text_ar )
      `)
      .eq("user_id", userId)
      .eq("is_flagged", false)
      .is("room_id", null)
      // Profile Daily Question (profile_daily_question.sql): room_id is
      // null no longer means "Daily/Solo answer" alone — a
      // profile-question answer also has room_id null. This history list
      // is specifically the Daily/Solo one (Profile Question answers get
      // their own section, player/[id].tsx).
      .eq("is_profile_question", false)
      .order("created_at", { ascending: false })
      .limit(limit);
    if (error) throw error;
    return data;
  },

  // The signed-in caller's own answers, newest first — powers the answer
  // history list on app/(tabs)/profile.tsx (own profile), which needs real
  // answers.id rows (unlike the local answerHistory store — see
  // store/index.ts's AnswerHistoryEntry, which has no id at all) so
  // CommentSection/ReactionBar have something to attach to. Deliberately
  // NOT filtered by is_flagged like getPublicForUser above: moderation
  // hides an answer from OTHER people, it should never hide your own
  // answer from yourself. Also selects text_en (getPublicForUser doesn't),
  // so the question can be shown in whichever of the 3 langs the caller
  // is currently using rather than always falling back to German/Arabic.
  // room_id is null excludes Party/Couple room answers — see
  // getPublicForUser's comment above for why that's equivalent to
  // "answered via the Heute screen" in this schema.
  // `offset` added for app/my-answers.tsx's paginated full-history screen
  // (UX pass, 2026-09-23 — Profile itself now only shows a compact summary
  // card + a one-answer preview, see that screen and profile.tsx's own
  // history section). Backward compatible: every existing caller passes
  // just `limit`, offset defaults to 0, `.range(0, limit-1)` returns
  // exactly what `.limit(limit)` used to. Not a new backend structure —
  // same table, same columns, just PostgREST's own paging over a `range`
  // instead of a flat `limit`.
  getOwnHistory: async (limit = 20, offset = 0) => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return [];
    // `(supabase as any)` — see getPublicForUser's matching comment above.
    const { data, error } = await (supabase as any)
      .from("answers")
      .select(`
        id, text, style, vote_count, is_winner, created_at,
        questions ( text_de, text_ar, text_en )
      `)
      .eq("user_id", user.id)
      .is("room_id", null)
      // Profile Daily Question (profile_daily_question.sql): see
      // getPublicForUser's matching comment above.
      .eq("is_profile_question", false)
      .order("created_at", { ascending: false })
      .range(offset, offset + limit - 1);
    if (error) throw error;
    return data;
  },

  // Total count behind profile.tsx's compact "N Antworten" summary card —
  // same count-only header-request pattern already used elsewhere in this
  // file (e.g. admin's questions count), not a new RPC/table. Same
  // filters as getOwnHistory above (room_id null, not a profile question)
  // so the number matches exactly what paging through getOwnHistory would
  // eventually return.
  getOwnHistoryCount: async (): Promise<number> => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return 0;
    const { count, error } = await (supabase as any)
      .from("answers")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id)
      .is("room_id", null)
      .eq("is_profile_question", false);
    if (error) throw error;
    return count ?? 0;
  },

  // Id of the signed-in user's EARLIEST non-room answer (same filters as
  // getOwnHistoryCount: room_id null — Heute and WeeklyArchive catch-up —
  // and not a profile question). lib/firstAnswer.ts compares it with a
  // just-persisted answer id: equal means that answer is the account's
  // first. Unlike "count === 1" this stays correct when two answers are
  // persisted before the check runs, and it never depends on device-local
  // history. Read-only, existing table/columns/RLS — no SQL change.
  getOwnEarliestAnswerId: async (): Promise<string | null> => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return null;
    const { data, error } = await (supabase as any)
      .from("answers")
      .select("id")
      .eq("user_id", user.id)
      .is("room_id", null)
      .eq("is_profile_question", false)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .limit(1);
    if (error) throw error;
    return (data?.[0]?.id as string | undefined) ?? null;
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

  // Reaction-based winner claim (reaction_worldmood_and_winner.sql) — the
  // daily flow's replacement for the vote-triggered win/combo-streak
  // bonus, since nothing sets votes for daily answers anymore. Idempotent
  // and server-authoritative (reuses answers.is_winner): safe to call
  // speculatively every time results loads/reloads for a question the
  // caller has answered — returns true only the one time this exact
  // answer's reaction count actually overtakes every other answer to the
  // same question, false every other time (already claimed, not winning
  // yet, or not the author).
  claimReactionWin: async (answerId: string): Promise<boolean> => {
    const { data, error } = await supabase.rpc("claim_reaction_win", { p_answer_id: answerId });
    if (error) throw error;
    return !!data;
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
    max_players?: number;
    // Arena (see lib/arenas.ts) the host picked for this room — every
    // round's question comes from this category (see room-actions'
    // create_room/advanceRoomRound). Omit or "mixed" for the default
    // debate/standard pool; couple rooms ignore this entirely (they use
    // their own round-based level progression, see coupleCategoryForRound
    // in room-actions/index.ts).
    category?: string;
    // Couple mode only — lets the couple start at a level other than
    // Eisbrecher (round 1) by picking its first round number directly
    // (see coupleLevelIndexForRound/COUPLE_QUESTIONS_PER_LEVEL in
    // lib/couple.ts: level index i starts at round i*3 + 1). Ignored by
    // every other mode.
    start_round?: number;
    // Answering countdown in seconds ("Mit Zeitdruck"); omit for the
    // default "entspannt" room without any countdown (rooms.timer_seconds,
    // supabase/sql/party_rescue.sql).
    timer_seconds?: number;
    // Guest duel creation only (mode:"party", max_players:2, no signed-in
    // user) — see room-actions/index.ts's create_room. Both required
    // together in that case; ignored otherwise (a logged-in creator's
    // room uses their real host_id instead, same as before).
    host_guest_name?: string;
    host_token?: string;
  }) => {
    const session = await supabase.auth.getSession();
    // Falls back to the anon key when there's no session — same pattern
    // join_room already uses for guests (see below) — so a guest duel
    // creation call sends a well-formed bearer token instead of
    // "Bearer undefined". Every other caller (logged in) is unaffected,
    // since session.data.session?.access_token is already set for them.
    const token = session.data.session?.access_token ?? SUPABASE_ANON_KEY;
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
      reportRoomActionFailure("create_room", "network", String(networkError));
      throw networkError;
    }

    if (!res.ok) {
      const body = await res.text();
      console.error("[rooms.create] room-actions returned", res.status, body);
      reportRoomActionFailure("create_room", res.status, body);
      throw new Error(`room-actions ${res.status}: ${body}`);
    }
    return (await res.json()).room;
  },

  // expected_mode: which mode the calling screen is actually built for
  // ('party' from party.tsx, 'couple' from couple.tsx) — asserted so
  // join_room can reject a cross-mode code server-side, before it ever
  // inserts a room_participants row, rather than relying solely on the
  // client-side checks each screen's own handleJoin already does after the
  // fact (see supabase/functions/room-actions/index.ts's join_room).
  // rejoin: the app's own "Zurück ins Spiel" — lets a guest re-enter under
  // the nickname they already have in that room instead of being added a
  // second time (signed-in players are always matched by account).
  join: async (code: string, guest_name?: string, expected_mode?: "party" | "couple" | "whosaidit" | "impostor" | "guessme", rejoin?: boolean) => {
    const session = await supabase.auth.getSession();
    // Guests have no session — send the anon key so the Edge Function
    // still gets a well-formed (if unprivileged) bearer token instead of
    // "Bearer undefined". join_room is the only action that accepts this
    // (see supabase/functions/room-actions/index.ts); every other action
    // still requires a real user JWT.
    const token = session.data.session?.access_token ?? SUPABASE_ANON_KEY;
    const url = `${SUPABASE_URL}/functions/v1/room-actions`;
    console.log("[rooms.join] calling", url, { code, hasToken: !!token, expected_mode });

    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action: "join_room", payload: { code, guest_name, expected_mode, ...(rejoin ? { rejoin: true } : {}) } }),
      });
    } catch (networkError) {
      console.error("[rooms.join] network error calling room-actions:", networkError);
      reportRoomActionFailure("join_room", "network", String(networkError));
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
      reportRoomActionFailure("join_room", res.status, message);
      throw new Error(`room-actions ${res.status}: ${message}`);
    }
    return JSON.parse(bodyText).room;
  },

  // join()'s "Room mode mismatch" tells a caller its expected_mode didn't
  // match, but not what the room actually IS — this fills that gap so
  // party.tsx's handleJoin can route a rejected code to the right screen
  // instead of guessing. No session required (see
  // supabase/sql/room_join_routing.sql — room codes are already public
  // once shared for an invite); null covers both "no such code" and any
  // now-inactive/expired room.
  getModeByCode: async (code: string): Promise<string | null> => {
    const { data, error } = await supabase.rpc("get_room_mode_by_code", { p_code: code });
    if (error) throw error;
    return data ?? null;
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

  // Host-only: lobby -> playing. Verified server-side in room-actions —
  // either the room's real host_id, or (guest duel rooms only) a matching
  // room_host_tokens entry for hostToken. hostToken is undefined/ignored
  // for every logged-in host (couple.tsx never passes it), so this stays
  // a no-op change for every existing caller.
  startGame: async (room_id: string, hostToken?: string) => {
    const session = await supabase.auth.getSession();
    const token = session.data.session?.access_token ?? SUPABASE_ANON_KEY;

    const res = await fetch(`${SUPABASE_URL}/functions/v1/room-actions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ action: "start_game", payload: { room_id, host_token: hostToken } }),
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
      // Couple mode only — fires on INSERT of a couple_agreements row,
      // i.e. whenever either partner taps agree/disagree for the current
      // round (see supabase/sql/couple_agreements.sql).
      onCoupleAgreementUpdate?: (payload: any) => void;
    }
  ) => {
    // ── Reconnect / background recovery (Launch Readiness P0 #3) ──
    // lib/roomResync.ts decides WHEN (first SUBSCRIBED, rejoin after a
    // drop, app back in the foreground); this decides WHAT: re-read the
    // server's current room and push it through the very same callbacks
    // the realtime events use, so every mode screen reacts exactly as if
    // it had received the events it missed — no per-mode code. Read-only:
    // a resync never writes anything, so it can't damage a room whose
    // host is away.
    // ── Shared-store gate ──
    // Every game-mode screen writes into the same useRoomStore. A channel
    // whose room is no longer the store's room (the player moved on to
    // another room/mode without leaving this one) must never write into the
    // store again — e.g. its rooms UPDATE overwriting the active game's room.
    const gated = (cb?: (payload: any) => void) => (payload: any) => {
      if (useRoomStore.getState().room?.id !== room_id) return;
      cb?.(payload);
    };
    // The store's previous channel belongs to the room the player is moving
    // away from (screens set the new room before subscribing) — close it so
    // it doesn't keep a realtime connection/slot. A channel for THIS room's
    // topic is left alone (closing it would race the new one on the socket).
    const previousChannel = useRoomStore.getState().channel;
    if (previousChannel && previousChannel.topic !== `realtime:room:${room_id}`) {
      void previousChannel.unsubscribe();
    }

    let resyncing = false;
    let resyncAgain = false;
    // Count of realtime `rooms` UPDATEs delivered to the screen — lets a
    // resync tell whether its REST snapshot was overtaken while in flight.
    let realtimeRoomSeq = 0;
    const resyncRoom = async (reason: RoomResyncReason): Promise<void> => {
      if (tracker.isLeaving() || useRoomStore.getState().room?.id !== room_id) return;
      if (resyncing) { resyncAgain = true; return; }
      resyncing = true;
      breadcrumb("resync", { reason });
      // Realtime room updates delivered before this point are already in
      // the store; any that land while the fetch below is in flight are
      // NEWER than its snapshot.
      const realtimeSeqAtStart = realtimeRoomSeq;
      try {
        // Refreshes an access token that expired while the app sat in the
        // background (timers were frozen) before anything reads with it.
        await supabase.auth.getSession();
        const { data: fresh, error } = await supabase.from("rooms").select("*").eq("id", room_id).maybeSingle();
        if (error) throw error;
        const current = useRoomStore.getState().room;
        // Left the room meanwhile, or no row (RLS/deleted) — never replace
        // the local room with nothing.
        if (tracker.isLeaving() || !fresh || current?.id !== room_id) return;
        // Never roll the room back (e.g. round 4 -> 3): a snapshot older
        // than a realtime update that arrived meanwhile, or behind the
        // store's round, is discarded — the store already has newer state.
        const snapshotIsCurrent = shouldApplyRoomSnapshot({
          realtimeSeqAtStart,
          realtimeSeqNow: realtimeRoomSeq,
          snapshotRound: (fresh as { round_number?: number }).round_number,
          storeRound: current?.round_number,
        });
        if (!snapshotIsCurrent) breadcrumb("resync snapshot discarded (stale)", { reason });
        // Room first: refetchAnswers reads room.question_id from the store.
        // Only when something actually differs — the screens' effects key
        // on phase/round/question fields, so an identical room is a no-op.
        if (snapshotIsCurrent && roomDiffers(fresh as Record<string, unknown>, current as unknown as Record<string, unknown>)) {
          callbacks.onRoomUpdate?.({ eventType: "RESYNC", new: fresh });
        }
        // Participants, answers/votes, couple agreements: each screen's
        // existing idempotent refetchers (the same ones every realtime
        // event already triggers), each called once.
        const refetchers = new Set(
          [callbacks.onParticipantJoin, callbacks.onParticipantUpdate, callbacks.onAnswerNew, callbacks.onVoteUpdate, callbacks.onCoupleAgreementUpdate]
            .filter((cb): cb is (payload: any) => void => !!cb)
        );
        refetchers.forEach((cb) => cb({ eventType: "RESYNC" }));
      } catch (err: any) {
        // Offline is expected here (the next SUBSCRIBED retries) — only
        // anything else is worth an event.
        const message = String(err?.message ?? err);
        if (/network request failed|failed to fetch|network/i.test(message)) {
          breadcrumb("resync failed (network)", { reason }, "warning");
        } else {
          captureRealtimeProblem("Party room resync failed", { reason, code: err?.code ?? null });
        }
      } finally {
        resyncing = false;
        if (resyncAgain) {
          resyncAgain = false;
          void resyncRoom(reason);
        }
      }
    };
    // ── Channel generations ──
    // A channel that CLOSED unexpectedly never rejoins, so lib/roomResync.ts
    // has it replaced (limited retries with backoff). `current` is always the
    // live generation; the store's `channel` is kept pointing at it.
    let current: RealtimeChannel | null = null;
    // Each generation's original unsubscribe — closes a stale generation
    // without that counting as leaving the room.
    const rawUnsubscribe = new WeakMap<RealtimeChannel, (timeout?: number) => Promise<unknown>>();

    const stillInRoom = () => !tracker.isLeaving() && useRoomStore.getState().room?.id === room_id;
    const rebuild = async (): Promise<boolean> => {
      if (!stillInRoom()) return true; // nothing to do — not a failed attempt
      const old = current;
      // Detach first: statuses from anything closed below must not reach
      // the tracker (its CLOSED would schedule yet another rebuild).
      current = null;
      // supabase.channel() returns an existing channel with the same topic
      // instead of creating one, and the socket drops channels by TOPIC on
      // close — so the old generation must be fully off the socket before
      // the new one exists, or the new listeners would pile onto the old
      // object / the old one's late close would remove the new one.
      // Normally the closed channel is already gone; this is the guard.
      const topic = `realtime:room:${room_id}`;
      const stale = supabase.getChannels().filter((c) => c.topic === topic);
      await Promise.all(stale.map((c) => {
        const raw = rawUnsubscribe.get(c);
        return (raw ? raw() : supabase.removeChannel(c)).catch(() => null);
      }));
      // A close that came from an expired token would fail the join again —
      // refresh it first (no-op when still valid).
      await supabase.auth.getSession().catch(() => null);
      // Left the room while waiting: current is null, so the leave had
      // nothing to close — building now would resurrect a channel.
      if (!stillInRoom()) return true;
      if (supabase.getChannels().some((c) => c.topic === topic)) {
        // current stays null: the closing generation's statuses stay
        // detached; the tracker backs off and tries again.
        breadcrumb("rebuild deferred (old channel still on socket)", {}, "warning");
        return false;
      }
      const next = buildChannel();
      current = next;
      const store = useRoomStore.getState();
      if (!store.channel || store.channel === old) store.setChannel(next);
      breadcrumb("channel rebuilt");
      return true;
    };

    const tracker = trackRoomChannel({
      resync: (reason) => { void resyncRoom(reason); },
      isSocketConnected: () => supabase.realtime.isConnected(),
      rebuild,
    });

    const buildChannel = (): RealtimeChannel => {
      const channel: RealtimeChannel = supabase
        .channel(`room:${room_id}`)
        .on("postgres_changes", {
          event: "*",
          schema: "public",
          table: "couple_agreements",
          filter: `room_id=eq.${room_id}`,
        }, gated(callbacks.onCoupleAgreementUpdate))
        .on("postgres_changes", {
          event: "INSERT",
          schema: "public",
          table: "room_participants",
          filter: `room_id=eq.${room_id}`,
        }, gated(callbacks.onParticipantJoin))
        .on("postgres_changes", {
          event: "UPDATE",
          schema: "public",
          table: "room_participants",
          filter: `room_id=eq.${room_id}`,
        }, gated(callbacks.onParticipantUpdate))
        .on("postgres_changes", {
          event: "INSERT",
          schema: "public",
          table: "answers",
          filter: `room_id=eq.${room_id}`,
        }, gated(callbacks.onAnswerNew))
        .on("postgres_changes", {
          event: "UPDATE",
          schema: "public",
          table: "answers",
          filter: `room_id=eq.${room_id}`,
        }, gated(callbacks.onVoteUpdate))
        .on("postgres_changes", {
          event: "UPDATE",
          schema: "public",
          table: "rooms",
          filter: `id=eq.${room_id}`,
        }, gated((payload: any) => {
          realtimeRoomSeq += 1;
          callbacks.onRoomUpdate?.(payload);
        }));
      channel.subscribe((status, err) => {
        // A replaced generation's late statuses must not drive the tracker.
        if (channel !== current) return;
        tracker.onStatus(status, err);
      });

      // Every screen leaves via channel.unsubscribe() (directly or through
      // useRoomStore.leaveRoom) — mark that first, so the CLOSED it causes
      // isn't mistaken for a dead channel: resyncs and rebuilds stop for
      // good. Works through ANY generation's handle (a screen could still
      // hold an older one): the live generation is closed along with it, so
      // a rebuild can never leave a channel running after a leave.
      const unsubscribe = channel.unsubscribe.bind(channel);
      rawUnsubscribe.set(channel, unsubscribe);
      channel.unsubscribe = ((...args: Parameters<typeof unsubscribe>) => {
        tracker.markLeaving();
        const live = current;
        if (live && live !== channel) void rawUnsubscribe.get(live)?.();
        return unsubscribe(...args);
      }) as typeof channel.unsubscribe;

      return channel;
    };

    current = buildChannel();
    return current;
  },

  // Host-only: ends voting for the current round — picks the winner,
  // awards XP/score, then either advances to the next round's question or
  // (on the last round) ends the game. Doubles as "Next Round". hostToken —
  // see startGame above; same no-op-for-existing-callers reasoning.
  closeRound: async (room_id: string, hostToken?: string) => {
    const session = await supabase.auth.getSession();
    const token = session.data.session?.access_token ?? SUPABASE_ANON_KEY;

    const res = await fetch(`${SUPABASE_URL}/functions/v1/room-actions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ action: "close_round", payload: { room_id, host_token: hostToken } }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error ?? "Failed to advance round");
    }
    return res.json();
  },

  // Host-only: the "Continue" tap that leaves the scoreboard for the next
  // round already sitting in `rooms` (round_number/question_id/phase were
  // all advanced back in closeRound above — this doesn't touch any of
  // that). Writes round_advanced_at so every OTHER client's `rooms`
  // UPDATE subscription (see subscribeToRoom's onRoomUpdate) is what
  // actually moves them off the scoreboard — not a bare Realtime
  // broadcast, which only confirms the Realtime *server* received it, not
  // that a given client's socket was listening at that exact instant. See
  // party.tsx's handleNewRound/applyNewRound for the client side.
  advanceRound: async (room_id: string, hostToken?: string) => {
    const session = await supabase.auth.getSession();
    const token = session.data.session?.access_token ?? SUPABASE_ANON_KEY;

    const res = await fetch(`${SUPABASE_URL}/functions/v1/room-actions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ action: "advance_round", payload: { room_id, host_token: hostToken } }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error ?? "Failed to signal round advance");
    }
    return res.json();
  },

  // Host-only: swaps the current round's question for a different random
  // one from the same pool, without advancing round_number — see
  // supabase/functions/room-actions/index.ts's skip_question. Every other
  // client picks up the new question via the same `rooms` UPDATE Realtime
  // subscription any other question_id change already flows through (see
  // subscribeToRoom's onRoomUpdate); this call doesn't need to push
  // anything to them itself. Server-side capped at 1/round (409 if
  // already used this round) — see party.tsx's handleSkipQuestion for the
  // client-side mirror of that same check.
  skipQuestion: async (room_id: string, hostToken?: string) => {
    const session = await supabase.auth.getSession();
    const token = session.data.session?.access_token ?? SUPABASE_ANON_KEY;

    const res = await fetch(`${SUPABASE_URL}/functions/v1/room-actions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ action: "skip_question", payload: { room_id, host_token: hostToken } }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error ?? "Failed to skip question");
    }
    return (await res.json()).room;
  },

  // Host-only: marks the room phase='closed'/is_active=false server-side
  // (supabase/functions/room-actions/index.ts's end_room) so every other
  // participant's `rooms` UPDATE Realtime subscription actually notices
  // the host left — see party.tsx's handleLeave (the caller, fire-and-
  // forget) and its room.phase === 'closed' effect (every other client's
  // reaction).
  endRoom: async (room_id: string, hostToken?: string) => {
    const session = await supabase.auth.getSession();
    const token = session.data.session?.access_token ?? SUPABASE_ANON_KEY;

    const res = await fetch(`${SUPABASE_URL}/functions/v1/room-actions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ action: "end_room", payload: { room_id, host_token: hostToken } }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error ?? "Failed to end room");
    }
    return (await res.json()).room;
  },

  // Couple mode only — the current user's own agree/disagree tap for a
  // round. Direct table insert, not a room-actions call: RLS
  // (couple_agreements_insert in supabase/sql/couple_agreements.sql)
  // already enforces user_id = auth.uid() and room participancy, so there's
  // nothing left for a server-side action to check. Row-per-user, not an
  // array-append like the old couple_loves — each partner writes their own
  // row, so there's no concurrent-write race to guard against.
  submitCoupleAgreement: async (room_id: string, round_number: number, agreed: boolean) => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error("Not authenticated");
    const { error } = await supabase
      .from("couple_agreements")
      .insert({ room_id, round_number, user_id: user.id, agreed });
    if (error) throw error;
  },

  // Couple mode only — every agreement row for a room (both partners,
  // every round so far). Used to derive the current round's two choices
  // during the reveal screen, and to compute the end-of-game compatibility
  // score from every round at once. RLS already scopes this to the
  // caller's own room (couple_agreements_select).
  getCoupleAgreements: async (room_id: string) => {
    const { data, error } = await supabase
      .from("couple_agreements")
      .select("round_number, user_id, agreed")
      .eq("room_id", room_id);
    if (error) throw error;
    return (data ?? []) as { round_number: number; user_id: string; agreed: boolean }[];
  },

  // Couple mode only — the +5 XP mutual-agreement bonus (see
  // couple_agreement_bonus in supabase/sql/couple_agreements.sql). That RPC
  // re-verifies both partners actually agreed and guards against being
  // called twice for the same round — safe to call speculatively, errors
  // are expected/ignorable when this client loses a race to be first.
  awardCoupleAgreementBonus: async (room_id: string, round_number: number) => {
    const { error } = await supabase.rpc("couple_agreement_bonus", {
      p_room_id: room_id,
      p_round_number: round_number,
    });
    if (error) throw error;
  },

  // "Wer hat das gesagt?" only — host-only: atomically ends the answering
  // phase and moves the room to 'guessing' (see room-actions/index.ts's
  // close_answering). hostToken — see startGame above; same no-op-for-
  // every-other-mode reasoning (whosaidit never has a guest host, so this
  // is always undefined for it in practice, but the shape matches every
  // other host action for consistency).
  closeAnswering: async (room_id: string, hostToken?: string) => {
    const session = await supabase.auth.getSession();
    const token = session.data.session?.access_token ?? SUPABASE_ANON_KEY;

    const res = await fetch(`${SUPABASE_URL}/functions/v1/room-actions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ action: "close_answering", payload: { room_id, host_token: hostToken } }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error ?? "Failed to close answering");
    }
    return res.json();
  },

  // "Wer hat das gesagt?" only — every one of the signed-in player's
  // guesses for this round, in a single call (see submit_guesses in
  // supabase/sql/whosaidit_mode.sql). Silently drops anything invalid
  // (own answer, non-participant target, wrong room/round) server-side —
  // the guessing screen already excludes all three by construction.
  submitGuesses: async (
    room_id: string,
    round_number: number,
    guesses: { answer_id: string; guessed_user_id: string }[]
  ): Promise<void> => {
    const { error } = await supabase.rpc("submit_guesses", {
      p_room_id: room_id,
      p_round_number: round_number,
      p_guesses: guesses,
    });
    if (error) throw error;
  },

  // "Wer hat das gesagt?" only — host-only: atomically ends the guessing
  // phase, scores every player's round (+10 per correct attribution, +5 to
  // an answer's author per wrong guess against them), awards XP, and
  // returns each scored player's round totals (see close_guessing_round in
  // supabase/sql/whosaidit_mode.sql) for the reveal screen's scoreboard.
  closeGuessingRound: async (room_id: string, round_number: number) => {
    const { data, error } = await supabase.rpc("close_guessing_round", {
      p_room_id: room_id,
      p_round_number: round_number,
    });
    if (error) throw error;
    return data ?? [];
  },

  // "Wer hat das gesagt?" only — raw per-guess rows for a round (every
  // guesser's pick for every answer), for the reveal screen's per-answer
  // ✓/✗ breakdown. RLS (answer_guesses_select_participant, see
  // supabase/sql/whosaidit_mode.sql) already scopes this to rooms the
  // caller is a participant of — nothing further to filter client-side.
  getGuessesForRound: async (room_id: string, round_number: number) => {
    const { data, error } = await supabase
      .from("answer_guesses")
      .select(`
        answer_id, guesser_id, guessed_user_id,
        guesser:guesser_id ( username, avatar_url ),
        guessed:guessed_user_id ( username, avatar_url )
      `)
      .eq("room_id", room_id)
      .eq("round_number", round_number);
    if (error) throw error;
    return data ?? [];
  },

  // "Der Hochstapler" only — host-only: atomically ends the answering
  // phase and moves the room to 'accusing' (see room-actions/index.ts's
  // close_impostor_answering). Same shape/reasoning as closeAnswering
  // above, targeting the impostor-specific phase name.
  closeImpostorAnswering: async (room_id: string, hostToken?: string) => {
    const session = await supabase.auth.getSession();
    const token = session.data.session?.access_token ?? SUPABASE_ANON_KEY;

    const res = await fetch(`${SUPABASE_URL}/functions/v1/room-actions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ action: "close_impostor_answering", payload: { room_id, host_token: hostToken } }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error ?? "Failed to close answering");
    }
    return res.json();
  },

  // "Der Hochstapler" only — the calling player's own assigned question
  // variant for this round, nothing else (see get_my_question in
  // supabase/sql/impostor_mode.sql — whether this is variant A or B is
  // never exposed). Returns null if the round's impostor_rounds row
  // hasn't been written yet (a brief window right after the host taps
  // "Continue" — see advance_round's comment in room-actions/index.ts);
  // the screen retries rather than treating this as a hard error.
  getMyQuestion: async (room_id: string, round_number: number) => {
    const { data, error } = await supabase.rpc("get_my_question", {
      p_room_id: room_id,
      p_round_number: round_number,
    });
    if (error) throw error;
    return (data?.[0] as {
      question_id: string; text_de: string; text_ar: string; text_en: string;
      submitted_by_user_id: string | null; show_author: boolean; submitter_username: string | null;
    } | undefined) ?? null;
  },

  // "Der Hochstapler" only — every answer submitted to either of this
  // round's two question variants, joined with the author's username/
  // avatar (see get_round_answers in supabase/sql/impostor_mode.sql — the
  // question text/id is never revealed by this call, only which player
  // said what).
  getRoundAnswers: async (room_id: string, round_number: number) => {
    const { data, error } = await supabase.rpc("get_round_answers", {
      p_room_id: room_id,
      p_round_number: round_number,
    });
    if (error) throw error;
    return (data ?? []) as { answer_id: string; user_id: string; username: string; avatar_url: string | null; text: string }[];
  },

  // "Der Hochstapler" only — accuse one player of being this round's
  // impostor (see submit_impostor_vote in supabase/sql/impostor_mode.sql).
  // Re-calling with a different suspected_user_id overwrites the previous
  // vote, same "change your mind before the host closes it" convention as
  // submitGuesses.
  submitImpostorVote: async (room_id: string, round_number: number, suspected_user_id: string): Promise<void> => {
    const { error } = await supabase.rpc("submit_impostor_vote", {
      p_room_id: room_id,
      p_round_number: round_number,
      p_suspected_user_id: suspected_user_id,
    });
    if (error) throw error;
  },

  // "Der Hochstapler" only — host-only: atomically ends the accusing
  // phase, tallies votes, awards XP (+10 per correct accusation, +15 to
  // the impostor if fewer than half the room caught them), and returns
  // each scored player's round result (see close_impostor_round in
  // supabase/sql/impostor_mode.sql) for the reveal screen.
  closeImpostorRound: async (room_id: string, round_number: number) => {
    const { data, error } = await supabase.rpc("close_impostor_round", {
      p_room_id: room_id,
      p_round_number: round_number,
    });
    if (error) throw error;
    return (data ?? []) as {
      user_id: string; username: string; is_impostor: boolean; voted_for_user_id: string | null;
      correct: boolean | null; xp_awarded: number; pair_id: string; question_a_id: string;
      question_b_id: string; impostor_user_id: string; votes_against_impostor: number; total_players: number;
    }[];
  },

  // "Der Hochstapler" only — raw round row (pair_id + impostor_user_id),
  // for a client (host or not) to independently rebuild the reveal screen
  // once phase='scoring' — RLS (impostor_rounds_select_revealed, see
  // supabase/sql/impostor_mode.sql) only allows this once the room has
  // actually reached that phase, so a null result before then is expected,
  // not an error.
  getImpostorRound: async (room_id: string, round_number: number) => {
    const { data, error } = await supabase
      .from("impostor_rounds")
      .select("pair_id, impostor_user_id")
      .eq("room_id", room_id)
      .eq("round_number", round_number)
      .maybeSingle();
    if (error) throw error;
    return data as { pair_id: string; impostor_user_id: string } | null;
  },

  // "Der Hochstapler" only — both variants' question ids for a pair, once
  // revealed (question_pairs_select_revealed, same phase gate as above).
  getQuestionPair: async (pair_id: string) => {
    const { data, error } = await supabase
      .from("question_pairs")
      .select("question_a_id, question_b_id")
      .eq("id", pair_id)
      .maybeSingle();
    if (error) throw error;
    return data as { question_a_id: string; question_b_id: string } | null;
  },

  // "Der Hochstapler" only — every vote cast this round, joined with
  // voter/suspect username+avatar, for the reveal screen's per-player
  // breakdown (who accused whom, who was right). Participant-scoped, no
  // phase gate (impostor_votes_select_participant) — mirrors
  // getGuessesForRound above.
  getImpostorVotesForRound: async (room_id: string, round_number: number) => {
    const { data, error } = await supabase
      .from("impostor_votes")
      .select(`
        voter_id, suspected_user_id,
        voter:voter_id ( username, avatar_url ),
        suspected:suspected_user_id ( username, avatar_url )
      `)
      .eq("room_id", room_id)
      .eq("round_number", round_number);
    if (error) throw error;
    return data ?? [];
  },

  // "Errate meine Antwort" only — target-only: atomically ends the
  // answering phase and moves the room to 'predicting' (see
  // room-actions/index.ts's close_guessme_answering). No host_token — this
  // mode has no guest hosts (see join_room's account-required check), and
  // is authorized by the CALLER being this round's target
  // (isRoundTarget), not by being the room's host.
  closeGuessmeAnswering: async (room_id: string) => {
    const session = await supabase.auth.getSession();
    const token = session.data.session?.access_token ?? SUPABASE_ANON_KEY;

    const res = await fetch(`${SUPABASE_URL}/functions/v1/room-actions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ action: "close_guessme_answering", payload: { room_id } }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error ?? "Failed to close answering");
    }
    return res.json();
  },

  // "Errate meine Antwort" only — target-only: atomically ends the
  // predicting phase and moves the room to 'judging' (see
  // room-actions/index.ts's close_guessme_predicting). Same
  // target-authorized shape as closeGuessmeAnswering above.
  closeGuessmePredicting: async (room_id: string) => {
    const session = await supabase.auth.getSession();
    const token = session.data.session?.access_token ?? SUPABASE_ANON_KEY;

    const res = await fetch(`${SUPABASE_URL}/functions/v1/room-actions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ action: "close_guessme_predicting", payload: { room_id } }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error ?? "Failed to close predicting");
    }
    return res.json();
  },

  // "Errate meine Antwort" only — host-only escape hatch for a predicting
  // phase stuck because the target left after answering but before
  // starting judging (see room-actions/index.ts's
  // host_force_close_guessme_predicting, and MULTIPLAYER_EDGE_CASES.md §4
  // finding #2). Same atomic claim as closeGuessmePredicting above, just
  // host- instead of target-authorized — the UI only surfaces this after
  // a delay, framed as a deliberate override, not a first-resort button.
  hostForceCloseGuessmePredicting: async (room_id: string, hostToken?: string) => {
    const session = await supabase.auth.getSession();
    const token = session.data.session?.access_token ?? SUPABASE_ANON_KEY;

    const res = await fetch(`${SUPABASE_URL}/functions/v1/room-actions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ action: "host_force_close_guessme_predicting", payload: { room_id, host_token: hostToken } }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error ?? "Failed to force-close predicting");
    }
    return res.json();
  },

  // "Errate meine Antwort" only — host-only escape hatch for an answering
  // phase stuck because the target never answered at all (see
  // room-actions/index.ts's host_force_skip_guessme_round, and
  // MULTIPLAYER_EDGE_CASES.md §4 finding #3). Nothing to score — this
  // skips the round outright and starts the next one with a new target.
  hostForceSkipGuessmeRound: async (room_id: string, hostToken?: string) => {
    const session = await supabase.auth.getSession();
    const token = session.data.session?.access_token ?? SUPABASE_ANON_KEY;

    const res = await fetch(`${SUPABASE_URL}/functions/v1/room-actions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ action: "host_force_skip_guessme_round", payload: { room_id, host_token: hostToken } }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error ?? "Failed to skip round");
    }
    return res.json();
  },

  // "Errate meine Antwort" only — the calling player's own prediction for
  // this round (see submit_prediction in supabase/sql/guessme_mode.sql).
  // Re-calling overwrites the previous prediction, same "change your mind
  // before judging starts" convention as submitGuesses/submitImpostorVote.
  submitPrediction: async (room_id: string, round_number: number, text: string): Promise<void> => {
    const { error } = await supabase.rpc("submit_prediction", {
      p_room_id: room_id,
      p_round_number: round_number,
      p_text: text,
    });
    if (error) throw error;
  },

  // "Errate meine Antwort" only — target-only: atomically ends the judging
  // phase, applies every hit/miss mark, awards XP (+10 per correct
  // predictor, +3 per correct prediction to the target), and returns the
  // reveal data — one row per predictor (see judge_predictions in
  // supabase/sql/guessme_mode.sql).
  judgePredictions: async (
    room_id: string,
    round_number: number,
    results: { predictor_id: string; is_correct: boolean }[]
  ) => {
    const { data, error } = await supabase.rpc("judge_predictions", {
      p_room_id: room_id,
      p_round_number: round_number,
      p_results: results,
    });
    if (error) throw error;
    return (data ?? []) as {
      predictor_id: string; predictor_username: string; prediction_text: string; correct: boolean;
      xp_awarded: number; target_user_id: string; target_username: string; target_answer_id: string | null;
      target_xp_awarded: number; correct_count: number;
    }[];
  },

  // "Errate meine Antwort" only — host-only escape hatch for a judging
  // phase stuck because the target left (see
  // supabase/sql/multiplayer_stall_hardening.sql's
  // host_force_judge_predictions, and MULTIPLAYER_EDGE_CASES.md §4's
  // worst finding). Reuses judge_predictions' own scoring path with an
  // empty result set — every prediction resolves via the same
  // unmarked-defaults-to-miss rule judge_predictions already had, not a
  // second scoring mechanism.
  // `as any` — host_force_judge_predictions only exists on the generated
  // Database type once multiplayer_stall_hardening.sql has been run and
  // lib/database.types.ts regenerated (same transitional situation noted
  // on getQuestions above).
  hostForceJudgePredictions: async (room_id: string, round_number: number) => {
    const { data, error } = await (supabase as any).rpc("host_force_judge_predictions", {
      p_room_id: room_id,
      p_round_number: round_number,
    });
    if (error) throw error;
    return (data ?? []) as {
      predictor_id: string; predictor_username: string; prediction_text: string; correct: boolean;
      xp_awarded: number; target_user_id: string; target_username: string; target_answer_id: string | null;
      target_xp_awarded: number; correct_count: number;
    }[];
  },

  // "Errate meine Antwort" only — raw round row (target_user_id +, once
  // revealed, target_answer_id — see supabase/sql/guessme_mode.sql's RLS,
  // which keeps target_answer_id null until judge_predictions sets it at
  // reveal). Used for the waiting screen ("who's answering") at every
  // phase, and to resolve the target's answer text once phase='scoring'.
  getGuessmeRound: async (room_id: string, round_number: number) => {
    const { data, error } = await supabase
      .from("guessme_rounds")
      .select("target_user_id, target_answer_id")
      .eq("room_id", room_id)
      .eq("round_number", round_number)
      .maybeSingle();
    if (error) throw error;
    return data as { target_user_id: string; target_answer_id: string | null } | null;
  },

  // "Errate meine Antwort" only — every prediction for a round, joined
  // with the predictor's username/avatar. RLS
  // (guessme_predictions_select_own_or_revealed, see
  // supabase/sql/guessme_mode.sql) only returns the caller's own row
  // before phase='judging', and every row from 'judging' onward — the
  // judging screen (target, once phase is already 'judging') and the
  // reveal screen (everyone) both call this the same way.
  getGuessmePredictions: async (room_id: string, round_number: number) => {
    const { data, error } = await supabase
      .from("guessme_predictions")
      .select(`
        predictor_id, prediction_text, is_correct,
        predictor:predictor_id ( username, avatar_url )
      `)
      .eq("room_id", room_id)
      .eq("round_number", round_number);
    if (error) throw error;
    return data ?? [];
  },

  // ── "Party entspannt & stabil" (supabase/sql/party_rescue.sql) ──
  // All four RPCs answer "function not found" (PGRST202) on a database
  // that hasn't run that file yet — callers treat that as "feature not
  // available" (see isMissingFunctionError), never as a broken game.
  // `(supabase as any)`: not in the generated types yet.

  // "I'm still at the table" — every ~20 s while in a room
  // (lib/useRoomHeartbeat.ts). false for guests / non-participants.
  heartbeat: async (room_id: string): Promise<boolean> => {
    const { data, error } = await (supabase as any).rpc("room_heartbeat", { p_room_id: room_id });
    if (error) throw error;
    return !!data;
  },

  // "I'm leaving" — marks the caller's own check-in as gone so nobody
  // keeps waiting for them.
  presenceLeave: async (room_id: string): Promise<boolean> => {
    const { data, error } = await (supabase as any).rpc("room_presence_leave", { p_room_id: room_id });
    if (error) throw error;
    return !!data;
  },

  // Who checked in how many seconds ago (user ids + seconds only).
  getRoomPresence: async (room_id: string): Promise<{ user_id: string; seconds_ago: number }[]> => {
    const { data, error } = await (supabase as any).rpc("get_room_presence", { p_room_id: room_id });
    if (error) throw error;
    return (data ?? []) as { user_id: string; seconds_ago: number }[];
  },

  // Per player: answered the current question / did this phase's action.
  // Booleans only — never answers, guesses or who voted for whom.
  getRoundProgress: async (room_id: string): Promise<{ user_id: string; answered: boolean; acted: boolean }[]> => {
    const { data, error } = await (supabase as any).rpc("get_round_progress", { p_room_id: room_id });
    if (error) throw error;
    return (data ?? []) as { user_id: string; answered: boolean; acted: boolean }[];
  },

  // Host, lobby only: null = entspannt (no countdown), or seconds per
  // answer. Returns the updated room.
  setRoomTimer: async (room_id: string, timer_seconds: number | null) => {
    const body = await callRoomAction("set_room_timer", { room_id, timer_seconds });
    return body.room as Record<string, unknown>;
  },

  // "Spielleitung übernehmen" — only succeeds when the host's app has gone
  // quiet (room-actions' claim_host). Returns the room with the new host_id.
  claimHost: async (room_id: string) => {
    const body = await callRoomAction("claim_host", { room_id });
    return { room: body.room as Record<string, unknown>, alreadyHost: !!body.already_host };
  },
};

// PostgREST's "no such function" — the database hasn't run the SQL file
// that adds it yet. Lets callers degrade quietly instead of erroring.
// "column X does not exist" (Postgres 42703) or PostgREST's schema-cache
// miss (PGRST204) for that column — an app that's ahead of the database.
export function isMissingColumnError(err: unknown, column: string): boolean {
  const e = err as { code?: string; message?: string; details?: string } | null;
  if (!e) return false;
  const text = `${e.message ?? ""} ${e.details ?? ""}`;
  return (e.code === "42703" || e.code === "PGRST204") && text.includes(column);
}

export function isMissingFunctionError(err: unknown): boolean {
  const e = err as { code?: string; message?: string } | null;
  if (!e) return false;
  if (e.code === "PGRST202" || e.code === "42883") return true;
  return /could not find the function|function .* does not exist/i.test(String(e.message ?? ""));
}

// Shared POST to room-actions for the newer actions: throws
// "room-actions <status>: <error>" (same shape as rooms.join, so
// lib/roomErrors.ts reads every action the same way) and attaches the
// server's `reason` code when it sent one.
async function callRoomAction(action: string, payload: Record<string, unknown>): Promise<any> {
  const session = await supabase.auth.getSession();
  const token = session.data.session?.access_token ?? SUPABASE_ANON_KEY;
  let res: Response;
  try {
    res = await fetch(`${SUPABASE_URL}/functions/v1/room-actions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ action, payload }),
    });
  } catch (networkError) {
    reportRoomActionFailure(action, "network", String(networkError));
    throw networkError;
  }
  const text = await res.text();
  let body: any = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = null; }
  if (!res.ok) {
    const message = (body && typeof body.error === "string" ? body.error : text) || "request failed";
    reportRoomActionFailure(action, res.status, message);
    const err = new Error(`room-actions ${res.status}: ${message}`) as Error & { reason?: string; status?: number };
    err.status = res.status;
    if (body && typeof body.reason === "string") err.reason = body.reason;
    throw err;
  }
  return body ?? {};
}

// ── 5-CARD DAY + KI-VORSCHLÄGE (supabase/sql/daily_five.sql) ──────

export interface AppConfig {
  daily_slot_count: 3 | 5;
  // KI-Zwilling for THIS player (ai_character.sql: off / admins / all).
  twin_enabled: boolean;
}

export const appConfig = {
  // Switches the app reads up front. Defaults (3 cards, twin off) whenever
  // the function doesn't exist yet or the call fails.
  get: async (): Promise<AppConfig> => {
    try {
      const { data, error } = await (supabase as any).rpc("get_app_config");
      if (error || !data) return { daily_slot_count: 3, twin_enabled: false };
      return { daily_slot_count: data.daily_slot_count === 5 ? 5 : 3, twin_enabled: data.twin_enabled === true };
    } catch {
      return { daily_slot_count: 3, twin_enabled: false };
    }
  },
};

export interface WorldDraftOption { de: string; ar: string; en: string; emoji?: string }

export interface WorldDraft {
  id: string;
  created_at: string;
  status: "pending" | "approved" | "rejected" | "expired";
  topic: string;
  question_type: string;
  text_de: string;
  text_ar: string;
  text_en: string;
  context_de: string | null;
  context_ar: string | null;
  context_en: string | null;
  answer_options: WorldDraftOption[] | null;
  source_name: string | null;
  source_url: string | null;
  source_published_at: string | null;
  headline: string | null;
  sensitivity: "low" | "medium" | "high";
  rationale: string | null;
  valid_from: string | null;
  valid_until: string | null;
  question_id: string | null;
}

export interface WorldDraftEdits {
  text_de?: string;
  text_ar?: string;
  text_en?: string;
  context_de?: string;
  context_ar?: string;
  context_en?: string;
  answer_options?: WorldDraftOption[] | null;
  topic?: string;
  question_type?: string;
  valid_from?: string;
  valid_until?: string;
  note?: string;
}

export interface WorldQuestionInput extends WorldDraftEdits {
  topic: string;
  text_de: string;
  text_ar: string;
  text_en: string;
  source_name?: string;
  source_url?: string;
}

export interface WorldDraftsRunSummary {
  ok: boolean;
  skipped?: "cooldown" | "daily_cap" | "no_headlines";
  error?: string;
  feeds: number;
  failed_feeds: string[];
  headlines: number;
  created: number;
  rejected: { index: number; reason: string }[];
}

// ── "Dein Charakter" + KI-Zwilling ────────────────────────────
// Stats and consent are SQL (supabase/sql/ai_character.sql), the AI
// actions run in the twin Edge Function. Everything here is about the
// signed-in player only — the server never takes a user id from the app.
export interface TwinStatus {
  enabled: boolean;
  consent: { granted_at: string; policy_version: string; include_sensitive: boolean } | null;
  persona: { built_at: string; answers_used: number; include_sensitive: boolean } | null;
  eligible_answers: number;
  min_answers: number;
}

export interface CharacterStats {
  answers: number;
  days: number;
  stories: number;
  avg_length: number;
  longest: number;
  lanes: { world: number; sport: number; ai: number };
  top_types: { type: string; n: number }[];
  choices: number;
  with_majority: number;
  reactions_received: number;
  streak_days: number | null;
  member_since: string | null;
  twin_guesses: number;
  twin_hits: number;
}

export interface TwinPersonaRow {
  built_at: string;
  answers_used: number;
  portrait: TwinPortrait;
  twin_prompt: string;
  include_sensitive: boolean;
}

export interface TwinMessage { id: string; role: "user" | "twin"; content: string; created_at: string }

export interface TwinGuess { choice: number; reason: Trilingual | null; actual: number | null; existing?: boolean }

export interface TwinAdminOverview {
  mode: "off" | "admins" | "all";
  consents: number;
  revoked: number;
  personas: number;
  messages_7d: number;
  guesses: number;
  hits: number;
}

// ── EFRED Plus (supabase/sql/efred_plus.sql). Every call degrades to
// "no Plus" when the SQL isn't in the database yet.
export const plus = {
  status: async (): Promise<unknown> => {
    try {
      const { data, error } = await rpcAny("get_plus_status");
      return error ? null : data;
    } catch { return null; }
  },
  look: async (userId: string): Promise<unknown> => {
    try {
      const { data, error } = await rpcAny("get_companion_look", { p_user: userId });
      return error ? null : data;
    } catch { return null; }
  },
  // Throws with .reason "plus_required" | "failed".
  setLook: async (look: { skin: string | null; aura: string | null; emblem: string | null; frame: string | null }): Promise<void> => {
    const { error } = await rpcAny("set_companion_look", { p_skin: look.skin, p_aura: look.aura, p_emblem: look.emblem, p_frame: look.frame });
    if (error) {
      const reason = String(error.message ?? "").includes("plus_required") ? "plus_required" : "failed";
      throw Object.assign(new Error(`set_companion_look: ${error.message ?? ""}`), { reason });
    }
  },
  // After a rewarded ad. Returns the ISO end of the 24 h pass; throws with
  // .reason "too_soon" | "failed".
  claimLookTrial: async (): Promise<string> => {
    const { data, error } = await rpcAny("claim_look_trial");
    if (error || typeof data !== "string") {
      const reason = String(error?.message ?? "").includes("too_soon") ? "too_soon" : "failed";
      throw Object.assign(new Error(`claim_look_trial: ${error?.message ?? ""}`), { reason });
    }
    return data;
  },
  // Plus decks for the category step; [] when the SQL isn't run or offline.
  decks: async (): Promise<unknown> => {
    try {
      const { data, error } = await rpcAny("plus_decks_list");
      return error ? [] : data;
    } catch { return []; }
  },
  // Colour + greeting of the room behind a code; null unless the host has Plus.
  roomStyle: async (code: string): Promise<{ theme: string; greeting: string | null; host: string | null } | null> => {
    try {
      const { data, error } = await rpcAny("get_room_style", { p_code: code });
      return error || !data ? null : data;
    } catch { return null; }
  },
  myRoomStyle: async (): Promise<{ theme: string; greeting: string | null } | null> => {
    try {
      const { data, error } = await rpcAny("get_my_room_style");
      return error || !data ? null : data;
    } catch { return null; }
  },
  // Throws with .reason "plus_required" | "disallowed" | "failed".
  setRoomStyle: async (theme: string, greeting: string): Promise<void> => {
    const { error } = await rpcAny("set_room_style", { p_theme: theme, p_greeting: greeting });
    if (error) {
      const m = String(error.message ?? "");
      throw Object.assign(new Error(`set_room_style: ${m}`),
        { reason: m.includes("plus_required") ? "plus_required" : m.includes("disallowed") ? "disallowed" : "failed" });
    }
  },
  stats: async (tzMinutes: number): Promise<any> => {
    const { data, error } = await rpcAny("get_plus_stats", { p_tz_minutes: tzMinutes });
    if (error) throw Object.assign(new Error(`get_plus_stats: ${error.message ?? ""}`),
      { reason: String(error.message ?? "").includes("plus_required") ? "plus_required" : "failed" });
    return data;
  },
};

// Seasonal card decks currently on (e.g. ["ramadan"]) —
// supabase/sql/regional_cards.sql. [] when the SQL isn't run or offline.
export const seasons = {
  active: async (): Promise<string[]> => {
    try {
      const { data, error } = await rpcAny("active_seasonal_categories");
      if (error || !Array.isArray(data)) return [];
      return data.filter((x: unknown): x is string => typeof x === "string");
    } catch { return []; }
  },
};

// ── Creator-Bühne (supabase/sql/creator_stage.sql + Edge Function
// stage-answer). Host calls are RPCs as the signed-in creator; viewer
// answers go through the Edge Function (rate limits, no account needed).
// The stage tables are not in database.types.ts yet, hence the casts.
export interface StageEntry { id: string; viewer_name: string; text: string; status?: "pending" | "shown" | "hidden"; has_account?: boolean; created_at?: string }
export interface StageHostView {
  id: string; code: string; question: string; status: "open" | "closed"; winner_entry_id: string | null;
  counts: { total: number; pending: number; shown: number };
  entries: StageEntry[];
}
export interface StagePublicView {
  code: string; question: string; status: "open" | "closed"; host_username: string | null;
  answer_count: number; winner: StageEntry | null; shown: StageEntry[];
}

const rpcAny = (name: string, args?: Record<string, unknown>) =>
  (supabase.rpc as unknown as (n: string, a?: Record<string, unknown>) => Promise<{ data: any; error: any }>)(name, args);

export const stage = {
  // false when creator_stage.sql isn't in the database yet.
  isCreator: async (): Promise<boolean> => {
    try {
      const { data, error } = await rpcAny("is_stage_creator");
      return !error && data === true;
    } catch { return false; }
  },
  create: async (question: string): Promise<{ id: string; code: string }> => {
    const { data, error } = await rpcAny("create_stage", { p_question: question });
    if (error) throw Object.assign(new Error(error.message ?? "create_stage failed"), { reason: String(error.message ?? "failed") });
    const row = Array.isArray(data) ? data[0] : data;
    return { id: row.id, code: row.code };
  },
  myOpen: async (): Promise<{ id: string; code: string; question: string } | null> => {
    const { data, error } = await rpcAny("get_my_open_stage");
    if (error) return null;
    const row = Array.isArray(data) ? data[0] : data;
    return row ? { id: row.id, code: row.code, question: row.question } : null;
  },
  host: async (stageId: string): Promise<StageHostView> => {
    const { data, error } = await rpcAny("get_stage_host", { p_stage_id: stageId });
    if (error) throw error;
    return data as StageHostView;
  },
  moderate: async (entryId: string, action: "show" | "hide" | "winner"): Promise<void> => {
    const { error } = await rpcAny("moderate_stage_entry", { p_entry_id: entryId, p_action: action });
    if (error) throw error;
  },
  close: async (stageId: string): Promise<void> => {
    const { error } = await rpcAny("close_stage", { p_stage_id: stageId });
    if (error) throw error;
  },
  // null = no such stage (or creator_stage.sql missing).
  getPublic: async (code: string): Promise<StagePublicView | null> => {
    const { data, error } = await rpcAny("get_stage_public", { p_code: code });
    if (error) throw error;
    return (data ?? null) as StagePublicView | null;
  },
  // Throws with .reason: rate_limited, closed, not_found, disallowed, full,
  // duplicate, bad_request, not_set_up, offline, failed.
  submit: async (code: string, name: string, text: string, deviceKey: string): Promise<void> => {
    const session = await supabase.auth.getSession();
    const token = session.data.session?.access_token ?? SUPABASE_ANON_KEY;
    let res: Response;
    try {
      res = await fetch(`${SUPABASE_URL}/functions/v1/stage-answer`, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` },
        body: JSON.stringify({ code, name, text, device_key: deviceKey }),
      });
    } catch (networkError) {
      throw Object.assign(new Error(`stage: ${String(networkError)}`), { reason: "offline" });
    }
    let parsed: any = null;
    try { parsed = await res.json(); } catch { parsed = null; }
    if (!res.ok || parsed?.ok !== true) {
      const reason = typeof parsed?.error === "string" ? parsed.error : res.status === 404 ? "not_set_up" : "failed";
      throw Object.assign(new Error(`stage ${res.status}: ${reason}`), { reason, status: res.status });
    }
  },
};

// Thrown by the twin calls: .reason is the server's error code
// (rate_limited, model_failed, not_enough_answers, no_consent, …) or
// "offline".
async function callTwin(body: Record<string, unknown>): Promise<any> {
  const session = await supabase.auth.getSession();
  const token = session.data.session?.access_token;
  if (!token) throw Object.assign(new Error("twin: not signed in"), { reason: "no_consent" });
  let res: Response;
  try {
    res = await fetch(`${SUPABASE_URL}/functions/v1/twin`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
  } catch (networkError) {
    throw Object.assign(new Error(`twin: ${String(networkError)}`), { reason: "offline" });
  }
  const text = await res.text();
  let parsed: any = null;
  try { parsed = text ? JSON.parse(text) : null; } catch { parsed = null; }
  if (!res.ok) {
    const reason = typeof parsed?.error === "string" ? parsed.error : res.status === 404 ? "not_set_up" : "failed";
    throw Object.assign(new Error(`twin ${res.status}: ${reason}`), { reason, status: res.status, detail: parsed });
  }
  return parsed ?? {};
}

export const twin = {
  // null when ai_character.sql isn't in the database yet (or offline).
  status: async (): Promise<TwinStatus | null> => {
    const { data, error } = await (supabase as any).rpc("get_twin_status");
    if (error || !data) return null;
    return data as TwinStatus;
  },
  stats: async (): Promise<CharacterStats | null> => {
    const { data, error } = await (supabase as any).rpc("get_my_character_stats");
    if (error || !data) return null;
    return data as CharacterStats;
  },
  persona: async (): Promise<TwinPersonaRow | null> => {
    const { data, error } = await (supabase as any)
      .from("user_personas")
      .select("built_at, answers_used, portrait, twin_prompt, include_sensitive")
      .maybeSingle();
    if (error) return null;
    return (data as TwinPersonaRow | null) ?? null;
  },
  // Newest last, like a chat.
  messages: async (limit = 60): Promise<TwinMessage[]> => {
    const { data, error } = await (supabase as any)
      .from("twin_messages")
      .select("id, role, content, created_at")
      .order("created_at", { ascending: false })
      .limit(limit);
    if (error) return [];
    return ((data ?? []) as TwinMessage[]).slice().reverse();
  },
  guessFor: async (questionId: string): Promise<TwinGuess | null> => {
    const { data, error } = await (supabase as any)
      .from("twin_predictions")
      .select("predicted_choice, reason, actual_choice")
      .eq("question_id", questionId)
      .maybeSingle();
    if (error || !data) return null;
    return { choice: data.predicted_choice, reason: data.reason ?? null, actual: data.actual_choice ?? null, existing: true };
  },
  consent: async (includeSensitive: boolean): Promise<TwinStatus> => {
    const { data, error } = await (supabase as any).rpc("set_twin_consent", {
      p_grant: true,
      p_include_sensitive: includeSensitive,
      p_policy_version: TWIN_CONSENT_VERSION,
    });
    if (error) throw error;
    return data as TwinStatus;
  },
  // Revoke = delete portrait, chat and guesses right away (in SQL).
  revoke: async (): Promise<TwinStatus> => {
    const { data, error } = await (supabase as any).rpc("set_twin_consent", { p_grant: false });
    if (error) throw error;
    return data as TwinStatus;
  },
  clearChat: async (): Promise<number> => {
    const { data, error } = await (supabase as any).rpc("clear_twin_chat");
    if (error) throw error;
    return Number(data ?? 0);
  },
  build: async (): Promise<{ portrait: TwinPortrait; twin_prompt: string; answers_used: number }> => callTwin({ action: "build" }),
  ask: async (message: string): Promise<{ reply: string }> => callTwin({ action: "ask", message }),
  predict: async (questionId: string): Promise<TwinGuess> => {
    const r = await callTwin({ action: "predict", question_id: questionId });
    return { choice: Number(r.choice), reason: r.reason ?? null, actual: r.actual ?? null, existing: r.existing === true };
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

  // WorldEmotionBar's data source since voting was removed from the daily
  // flow (reaction_worldmood_and_winner.sql) — daily_stats (getToday
  // above) is still read by the old self-selected-style code path but
  // stopped growing its per-style buckets once new answers save style =
  // null; this counts RECEIVED reactions on today's answers instead, same
  // four-count-plus-total shape so the caller's percentage math is
  // unchanged.
  getTodayReactionStats: async () => {
    const { data, error } = await supabase.rpc("get_today_reaction_stats");
    if (error) throw error;
    const row = (data as any[])?.[0] ?? null;
    // cheeky_count only exists once supabase/sql/cheeky_reaction.sql is
    // live — undefined before that, which Heute treats as "no 😈 row yet".
    return row as {
      funny_count: number; honest_count: number; brave_count: number; empathy_count: number;
      cheeky_count?: number; total_reactions: number;
    } | null;
  },

  // Fallback path for daily_stats (see supabase/sql/daily_stats_fix.sql):
  // rounds that insert a real `answers` row get counted by the
  // on_answer_inserted trigger; call this instead, never in addition,
  // when that insert didn't happen — otherwise the answer double-counts.
  // style is nullable since Phase 2: the daily flow's local answer object
  // always has style null now (no more self-picked style), and
  // record_answer_with_style/update_daily_stats already treat a
  // non-matching (or null) style as "count toward total_answers only,
  // no per-style bucket" — no SQL change needed, just widening this to
  // accept what the caller actually has.
  recordStyle: async (style: string | null) => {
    const { error } = await supabase.rpc("record_answer_with_style", { p_style: style });
    if (error) throw error;
  },
};

// ── SOCIAL (follows) ────────────────────────────────────────────
// See supabase/sql/follows_table.sql for the table + RLS policies.

// Opaque page-boundary marker, shared by social.getFeed (Following) and
// social.getForYouFeed (For You) — each RPC only ever reads/writes the
// fields it defined, so both can live behind one cursor slot in
// app/(tabs)/feed.tsx without that screen needing to know which source
// it's paginating. Pass back exactly the value the matching fetch
// returned as `nextCursor`; there's no other valid way to construct one.
//
//   Following (get_feed):        { score, id }
//   For You   (get_for_you_feed): { sessionId, rankPosition, id }
//
// For You's score/position is no longer recomputed per page (see
// supabase/sql/feed_for_you.sql's "PAGINATION DESIGN") — sessionId
// identifies a one-time ranking snapshot written to
// public.for_you_feed_sessions, and rankPosition is that snapshot's
// stored, immutable position for the last item on the previous page.
// Passing session_id: null (i.e. cursor: null) on the RPC call is what
// tells the server to compute a brand-new snapshot — exactly what
// "start a new scroll session" / "refresh" already meant before this
// change, so no caller needs to treat this specially.
export interface FeedCursor {
  id: string;
  score?: number;        // Following only
  sessionId?: string;    // For You only
  rankPosition?: number; // For You only
}

export interface FeedRow {
  id: string;
  text: string;
  style: string | null;
  vote_count: number;
  is_winner: boolean;
  created_at: string;
  user_id: string;
  score: number;              // get_feed only
  sessionId: string | null;   // get_for_you_feed only
  rankPosition: number | null; // get_for_you_feed only
  questions: { text_de: string; text_ar: string };
  users: { username: string; avatar_url: string | null; level: number };
}

// Shared row-mapper for get_feed / get_for_you_feed — both RPCs return
// the same display columns (id, text, style, vote_count, is_winner,
// created_at, user_id, question_text_*, username, avatar_url, level);
// only their ranking/pagination columns differ (get_feed: `score`;
// get_for_you_feed: `session_id` + `rank_position`, added by the Phase 4
// pagination redesign — see feed_for_you.sql). Reading a column the
// other RPC doesn't return just yields undefined here, mapped to null —
// each caller (getFeed vs. getForYouFeed) only ever consults the fields
// its own RPC actually populates.
function mapFeedRows(data: any[] | null): FeedRow[] {
  return (data ?? []).map((row: any) => ({
    id: row.id,
    text: row.text,
    style: row.style,
    vote_count: row.vote_count,
    is_winner: row.is_winner,
    created_at: row.created_at,
    user_id: row.user_id,
    score: row.score,
    sessionId: row.session_id ?? null,
    rankPosition: row.rank_position ?? null,
    questions: { text_de: row.question_text_de, text_ar: row.question_text_ar },
    users: { username: row.username, avatar_url: row.avatar_url, level: row.level },
  }));
}

export const social = {
  followUser: async (userId: string) => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error("Must be signed in to follow");
    const { error } = await supabase
      .from("follows")
      .insert({ follower_id: user.id, following_id: userId });
    if (error) throw error;
    // Fire-and-forget push, same pattern as comments/reactions (see
    // engagement.notifyFollow below) — not awaited, and its own internal
    // try/catch means this never throws, so it can't block or fail the
    // follow itself if the push send has a problem.
    engagement.notifyFollow(userId);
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

  // Full follower/following lists (not just counts) — powers app/followers.tsx,
  // reached by tapping the follower/following count on profile.tsx or
  // player/[id].tsx. follower_id/following_id both FK to users.id, so the
  // embed's FK column name (not just the target table) disambiguates which
  // of the two relationships to follow — same shape as answers'
  // `users:user_id (...)` embed elsewhere in this file.
  getFollowersList: async (userId: string, limit = 100) => {
    const { data, error } = await supabase
      .from("follows")
      .select("created_at, follower:follower_id ( id, username, display_name, avatar_url, level )")
      .eq("following_id", userId)
      .order("created_at", { ascending: false })
      .limit(limit);
    if (error) throw error;
    return (data ?? [])
      .map((row: any) => row.follower)
      .filter((u: any) => !!u) as {
        id: string; username: string; display_name: string | null; avatar_url: string | null; level: number | null;
      }[];
  },

  getFollowingList: async (userId: string, limit = 100) => {
    const { data, error } = await supabase
      .from("follows")
      .select("created_at, following:following_id ( id, username, display_name, avatar_url, level )")
      .eq("follower_id", userId)
      .order("created_at", { ascending: false })
      .limit(limit);
    if (error) throw error;
    return (data ?? [])
      .map((row: any) => row.following)
      .filter((u: any) => !!u) as {
        id: string; username: string; display_name: string | null; avatar_url: string | null; level: number | null;
      }[];
  },

  // Which of `ids` the given user already follows, as a single query —
  // used to pre-check Follow/Unfollow state for a batch (search results)
  // instead of one isFollowing() round trip per row.
  // "Für dich" on the notifications screen: today's answers (the daily
  // cards, published today) of the people the signed-in player follows,
  // newest first. Public, unflagged, non-party rows only; blocked users
  // are left out. `following` = how many people the player follows, so the
  // screen can tell "nobody to show yet" from "follow someone first".
  getFriendsTodayAnswers: async (): Promise<{ following: number; rows: FriendTodayAnswer[] }> => {
    const { data: { session } } = await supabase.auth.getSession();
    const me = session?.user?.id;
    if (!me) return { following: 0, rows: [] };
    const { data: follows, error: followsError } = await supabase
      .from("follows")
      .select("following_id")
      .eq("follower_id", me);
    if (followsError) throw followsError;
    const ids = (follows ?? []).map((f: { following_id: string }) => f.following_id);
    if (ids.length === 0) return { following: 0, rows: [] };
    const today = new Date().toISOString().split("T")[0];
    const { data, error } = await (supabase as any)
      .from("answers")
      .select(`
        id, text, created_at, user_id, question_id,
        author:user_id (username, avatar_url),
        question:question_id (text_de, text_ar, text_en)
      `)
      .in("user_id", ids.slice(0, 300))
      .is("room_id", null)
      .eq("is_flagged", false)
      .eq("daily_date", today)
      .order("created_at", { ascending: false })
      .limit(60);
    if (error) throw error;
    const blockedIds = await users.getBlockedIds();
    const rows = ((data ?? []) as any[])
      .filter((r) => r.user_id && !blockedIds.has(r.user_id))
      .map((r): FriendTodayAnswer => ({
        id: r.id,
        text: r.text,
        createdAt: r.created_at,
        userId: r.user_id,
        username: r.author?.username ?? null,
        avatarUrl: r.author?.avatar_url ?? null,
        questionText: { de: r.question?.text_de ?? "", ar: r.question?.text_ar ?? "", en: r.question?.text_en ?? null },
      }));
    return { following: ids.length, rows };
  },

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

  // Cursor/keyset-paginated AND ranked (Phase 3 — see
  // supabase/sql/feed_ranking.sql for the scoring formula): the caller's
  // people-they-follow answers, ordered by a blend of recency + reaction
  // count + comment count + the caller's own past engagement with that
  // author, not pure newest-first. Powers app/(tabs)/feed.tsx.
  //
  // `rankingNow` must be frozen by the caller for one scroll session
  // (generate it once — e.g. `new Date().toISOString()` — reuse the
  // *returned* value for every subsequent page request in that session,
  // and only pass null again on a refresh) — see feed_ranking.sql's
  // header for why: it pins the recency component of the ranking formula
  // so paging further doesn't reorder items that already scrolled past.
  // Passing null lets the server pick "now" itself (page 1, or a
  // refresh's fresh ranking snapshot).
  //
  // `(supabase as any)` — get_feed's generated type still reflects the
  // pre-ranking signature (not regenerated since), same pattern as every
  // other signature-drifted RPC call in this file.
  getFeed: async (
    userId: string,
    limit = 20,
    cursor: FeedCursor | null = null,
    rankingNow: string | null = null
  ): Promise<{ items: FeedRow[]; nextCursor: FeedCursor | null; rankingNow: string }> => {
    const effectiveNow = rankingNow ?? new Date().toISOString();
    const { data, error } = await (supabase as any).rpc("get_feed", {
      p_user_id: userId,
      p_limit: limit,
      p_cursor_score: cursor?.score ?? null,
      p_cursor_id: cursor?.id ?? null,
      p_now: effectiveNow,
    });
    if (error) throw error;
    const items = mapFeedRows(data);
    // Fewer rows than requested means this was the last page — avoids an
    // extra round trip that would just come back empty to find that out.
    const last = items[items.length - 1];
    const nextCursor: FeedCursor | null =
      items.length < limit || !last ? null : { score: last.score, id: last.id };
    return { items, nextCursor, rankingNow: effectiveNow };
  },

  // Phase 4 — the algorithmic, non-follow-gated counterpart to getFeed
  // above. Same guest gating (feed.tsx never calls this without a real
  // user either), same public contract shape ({items, nextCursor,
  // rankingNow}) — but pagination itself works differently since the
  // "pagination redesign" bugfix (see supabase/sql/feed_for_you.sql's
  // "PAGINATION DESIGN"): the ranking is computed ONCE per scroll
  // session and persisted server-side, not recomputed on every page.
  //
  //   cursor === null (first call of a session, or a refresh): the RPC
  //   is told p_session_id = null, which makes it generate a brand-new
  //   session, rank the current candidate pool exactly once, persist
  //   that snapshot, and return page 1 of it.
  //
  //   cursor !== null (continuing a session): the RPC is told
  //   p_session_id = cursor.sessionId and
  //   p_cursor_rank_position = cursor.rankPosition — it does NOT
  //   recompute anything, just reads the next slice of the already-
  //   persisted snapshot. This is what makes duplicates structurally
  //   impossible now: rank_position is a fact written once per session,
  //   not a position re-derived from live, mutable data on every call.
  //
  // `rankingNow` keeps exactly the same freeze-per-session contract as
  // before (see getFeed above) — it's still required by the RPC
  // (p_now), still only actually consulted by the server when a NEW
  // session is created, and this method still always supplies it, so
  // nothing about how app/(tabs)/feed.tsx manages rankingNow needs to
  // change: resetting it to null already meant "start fresh," which is
  // now also exactly the trigger for a new ranking snapshot.
  getForYouFeed: async (
    userId: string,
    limit = 20,
    cursor: FeedCursor | null = null,
    rankingNow: string | null = null
  ): Promise<{ items: FeedRow[]; nextCursor: FeedCursor | null; rankingNow: string }> => {
    const effectiveNow = rankingNow ?? new Date().toISOString();
    const { data, error } = await (supabase as any).rpc("get_for_you_feed", {
      p_user_id: userId,
      p_now: effectiveNow,
      p_session_id: cursor?.sessionId ?? null,
      p_cursor_rank_position: cursor?.rankPosition ?? null,
      p_limit: limit,
    });
    if (error) throw error;
    const items = mapFeedRows(data);
    const last = items[items.length - 1];
    const nextCursor: FeedCursor | null =
      items.length < limit || !last || last.sessionId == null || last.rankPosition == null
        ? null
        : { id: last.id, sessionId: last.sessionId, rankPosition: last.rankPosition };
    return { items, nextCursor, rankingNow: effectiveNow };
  },

  // Records that the signed-in caller has meaningfully viewed this Feed
  // item — see supabase/sql/feed_impressions.sql. Upserts with
  // ignoreDuplicates so re-viewing something already seen (scrolling back
  // up, a later app open) is a silent no-op, not a second row or an
  // error. Fire-and-forget, same non-throwing contract as
  // engagement.notifyFollow above — a failed impression write must never
  // disrupt scrolling.
  recordFeedImpression: async (answerId: string): Promise<void> => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      // Feed itself already gates on a real session (feed.tsx returns
      // early for guests, so this is never reached for one) — defensive
      // only, mirrors the same guard in followUser/unfollowUser above.
      if (!user) return;
      const { error } = await (supabase as any)
        .from("feed_impressions")
        .upsert(
          { user_id: user.id, answer_id: answerId },
          { onConflict: "user_id,answer_id", ignoreDuplicates: true }
        );
      if (error) console.warn("[social.recordFeedImpression] failed (non-fatal):", error);
    } catch (err) {
      console.warn("[social.recordFeedImpression] threw (non-fatal):", err);
    }
  },

  // Friends leaderboard — the people userId follows, plus userId
  // themselves, ordered by total XP (users.xp) descending. See
  // supabase/sql/leaderboard.sql's get_friends_leaderboard; p_user_id must
  // equal the caller's own auth.uid() (enforced server-side), so this can
  // only ever be called for the signed-in user's own leaderboard.
  getFriendsLeaderboard: async (userId: string) => {
    const { data, error } = await supabase.rpc("get_friends_leaderboard", { p_user_id: userId });
    if (error) throw error;
    return (data ?? []) as {
      user_id: string;
      username: string;
      avatar_url: string | null;
      level: number;
      total_xp: number;
      dominant_style: string | null;
      dominant_style_count: number;
    }[];
  },

  // Top `limit` players worldwide by total XP, ranked/tie-broken the same
  // way as getFriendsLeaderboard (xp desc, username asc). See
  // supabase/sql/leaderboard.sql's get_global_leaderboard.
  getGlobalLeaderboard: async (limit = 100) => {
    const { data, error } = await supabase.rpc("get_global_leaderboard", { p_limit: limit });
    if (error) throw error;
    return (data ?? []) as {
      rank: number;
      user_id: string;
      username: string;
      avatar_url: string | null;
      level: number;
      total_xp: number;
      dominant_style: string | null;
      dominant_style_count: number;
    }[];
  },

  // The signed-in caller's own global rank (same ordering as
  // getGlobalLeaderboard, among ALL players, not just the top N) — for
  // showing "Dein Rang: #N" when they don't appear in the top-100 list.
  // Null means the caller has no users row to rank (shouldn't happen for
  // a signed-in user, but guards the empty-array case cleanly either way).
  getMyGlobalRank: async (): Promise<{ rank: number; total_xp: number } | null> => {
    const { data, error } = await supabase.rpc("get_my_global_rank");
    if (error) throw error;
    return (data as { rank: number; total_xp: number }[] | null)?.[0] ?? null;
  },
};

// ── ADMIN ────────────────────────────────────────────────────
// Every mutation here is re-checked server-side by its RPC (is_admin() —
// see supabase/sql/admin_setup.sql) regardless of what the client believes
// currentUser.isAdmin is; that flag only ever gates local UI.
export const admin = {
  // Active AND soft-deleted (is_active = false, see delete_question below)
  // questions alike — unlike get_random_question's pool, the admin list
  // needs deactivated questions visible too (marked with an "Inaktiv"
  // badge client-side) so admins can find and review them.
  //
  // Ordered by category then text_de (not created_at): questions are
  // imported in large single-timestamp batches (e.g. 100 "love" rows all
  // sharing one created_at), so ordering by created_at with any limit can
  // return an entire page of just one category — category+text_de gives a
  // stable, evenly-spread order regardless of import batching.
  //
  // `category` filters server-side so a filtered view (and its pagination)
  // stays fast against 700+ rows instead of fetching everything and
  // filtering client-side. "couple" is a sentinel for "any couple_*
  // category" (see coupleCategoryForRound in lib/couple.ts) — every other
  // value is matched exactly.
  //
  // offset/limit is simple range-based pagination for the admin screen's
  // "Mehr laden" button — callers treat a page shorter than `limit` as the
  // last page.
  //
  // `sort` picks the order: "category" (default, the category+text_de
  // spread described above), "updated_at" (most recently edited first —
  // see supabase/sql/questions_updated_at_and_display_number.sql), or
  // "created_at" (newest first).
  // `question_type` — see supabase/sql/question_types.sql — filters
  // server-side same as `category`; "all"/undefined means no filter, every
  // other value (a real question_type enum label) is matched exactly. Both
  // filters can be combined (e.g. "confession" questions in "science").
  // `onlyUnreviewed` — see supabase/sql/question_review_flag.sql's
  // is_reviewed column — backs the "Nur ungeprüfte" filter chip; combines
  // with every other filter above.
  listQuestions: async (opts: {
    search?: string;
    category?: string;
    question_type?: string;
    sort?: "category" | "updated_at" | "created_at";
    offset?: number;
    limit?: number;
    onlyUnreviewed?: boolean;
  } = {}) => {
    const { search, category, question_type, sort = "category", offset = 0, limit = 100, onlyUnreviewed } = opts;
    // `as any` — question_type only exists on the generated Database type
    // once supabase/sql/question_types.sql has been run and
    // lib/database.types.ts regenerated (same transitional situation as
    // the whosaidit RPCs before their migration ran). Same reasoning
    // applies to getQuestionByNumber/getDailyQuestions/updateQuestion below.
    let q = (supabase as any)
      .from("questions")
      .select("id, text_de, text_ar, text_en, category, tier, question_type, is_active, is_reviewed, updated_at, display_number");

    if (sort === "updated_at") q = q.order("updated_at", { ascending: false });
    else if (sort === "created_at") q = q.order("created_at", { ascending: false });
    else q = q.order("category", { ascending: true }).order("text_de", { ascending: true });

    q = q.range(offset, offset + limit - 1);

    if (search?.trim()) q = q.ilike("text_de", `%${search.trim()}%`);
    if (category === "couple") q = q.like("category", "couple_%");
    else if (category && category !== "all") q = q.eq("category", category);
    if (question_type && question_type !== "all") q = q.eq("question_type", question_type);
    if (onlyUnreviewed) q = q.eq("is_reviewed", false);

    const { data, error } = await q;
    if (error) throw error;
    return data;
  },

  // "Jump to #N" — the admin panel's number-search field, both on the main
  // "Alle Fragen" list and the daily-slot picker modal. display_number is
  // unique, so this is at most one row (see
  // supabase/sql/questions_updated_at_and_display_number.sql).
  getQuestionByNumber: async (n: number) => {
    const { data, error } = await (supabase as any)
      .from("questions")
      .select("id, text_de, text_ar, text_en, category, tier, question_type, is_active, is_reviewed, updated_at, display_number")
      .eq("display_number", n)
      .maybeSingle();
    if (error) throw error;
    return data;
  },

  // Catalog-wide overview for the "X von Y geprüft (Z%)" line at the top
  // of the questions section — deliberately unfiltered by search/category/
  // type (a stable "how much of the whole catalog is reviewed" figure,
  // not a count of whatever page is currently showing) and counts
  // inactive rows too, same as listQuestions above. Two head:true count
  // queries rather than fetching rows — public.questions has no row-count
  // limit that would make this expensive.
  getQuestionReviewStats: async (): Promise<{ total: number; reviewed: number }> => {
    const [{ count: total, error: totalErr }, { count: reviewed, error: reviewedErr }] = await Promise.all([
      (supabase as any).from("questions").select("*", { count: "exact", head: true }),
      (supabase as any).from("questions").select("*", { count: "exact", head: true }).eq("is_reviewed", true),
    ]);
    if (totalErr) throw totalErr;
    if (reviewedErr) throw reviewedErr;
    return { total: total ?? 0, reviewed: reviewed ?? 0 };
  },

  // Soft delete (flips is_active) — a real DELETE would hit the
  // answers.question_id foreign key for any already-answered question.
  // See supabase/sql/admin_setup.sql's delete_question.
  deleteQuestion: async (questionId: string) => {
    const { error } = await supabase.rpc("delete_question", { question_id: questionId });
    if (error) throw error;
  },

  // Manual "✅ Als geprüft markieren" — flips is_reviewed without touching
  // any text field. See supabase/sql/question_review_flag.sql's
  // admin_mark_reviewed. Editing a question's text also sets is_reviewed
  // (via updateQuestion below) — this is only for the no-edit-needed case.
  markReviewed: async (questionId: string) => {
    const { error } = await (supabase as any).rpc("admin_mark_reviewed", { p_question_id: questionId });
    if (error) throw error;
  },

  // Inline editor (app/(tabs)/admin/index.tsx) — updates all three
  // translations, category, tier, and question_type in one call. See
  // supabase/sql/question_types.sql's redefinition of
  // admin_update_question (7 args now — the type param is required, not
  // optional, so every save carries an explicit type rather than silently
  // defaulting one for existing callers). text_en is nullable (unlike
  // text_de/text_ar) — pass null, not "", for "no English translation yet".
  updateQuestion: async (
    questionId: string,
    fields: {
      text_de: string;
      text_ar: string;
      text_en: string | null;
      category: string;
      tier: Enums<"question_tier">;
      // Local string-literal union, not Enums<"question_type"> — the
      // generated Database type has no question_type enum until
      // supabase/sql/question_types.sql has run and
      // lib/database.types.ts is regenerated.
      question_type: "hypothetical" | "confession" | "memory" | "dilemma" | "hot_take" | "prediction" | "persuade" | "superlative" | "judgment" | "perspective";
    }
  ) => {
    // `as any` — admin_update_question only has this 7-arg shape
    // (p_question_type added) once question_types.sql has run.
    const { error } = await (supabase as any).rpc("admin_update_question", {
      question_id: questionId,
      p_text_de: fields.text_de,
      p_text_ar: fields.text_ar,
      p_text_en: fields.text_en,
      p_category: fields.category,
      p_tier: fields.tier,
      p_question_type: fields.question_type,
    });
    if (error) throw error;
  },

  // All 3 "Tagesfragen" slots for the admin panel's daily-question card —
  // whichever question currently occupies daily_slot 1/2/3, regardless of
  // daily_date (see admin_set_daily_slot in supabase/sql/daily_confirm.sql,
  // which only stages a slot — daily_date stays null until the admin taps
  // "Heutige Fragen bestätigen"). Includes daily_date so the admin panel
  // can tell "picked" apart from "actually published for today" per slot.
  // A slot the admin hasn't picked yet is simply absent from the returned
  // array — the caller indexes by each row's own daily_slot, not array
  // position.
  getDailyQuestions: async () => {
    const base = "id, text_de, text_ar, text_en, category, tier, question_type, daily_slot, daily_date, source, display_number";
    const run = (cols: string) => (supabase as any)
      .from("questions")
      .select(cols)
      .eq("is_daily", true)
      .not("daily_slot", "is", null)
      .order("daily_slot", { ascending: true });
    // topic/valid_until arrive with supabase/sql/daily_five.sql — a
    // database without it still gets the classic columns.
    let { data, error } = await run(`${base}, topic, valid_until`);
    if (error && (isMissingColumnError(error, "topic") || isMissingColumnError(error, "valid_until"))) {
      ({ data, error } = await run(base));
    }
    if (error) throw error;
    return data ?? [];
  },

  // Candidate pool for "🎲 Neue Frage wählen": any active, not-currently-daily
  // question, picked randomly on the client. Only ids are fetched (~700
  // rows of bare uuids is trivial payload) — get_random_question's RPC
  // isn't reused here since its pool is scoped to category='debate' OR
  // tier='standard' (see lib/supabase.ts's questions.getRandom), which
  // would silently exclude most of the catalog from ever becoming a daily
  // question. `is_daily = false` excludes all 3 current slots at once (not
  // just the one being replaced), so a random pick can never coincide with
  // whatever the other 2 slots are already showing.
  getRandomNonDailyQuestionId: async (): Promise<string | null> => {
    const { data, error } = await supabase
      .from("questions")
      .select("id")
      .eq("is_active", true)
      .eq("is_daily", false);
    if (error) throw error;
    if (!data || data.length === 0) return null;
    return data[Math.floor(Math.random() * data.length)].id;
  },

  // Stages questionId into daily_slot slot (1-3, or 1-5 on a 5-card day)
  // — see admin_set_daily_slot (supabase/sql/daily_five.sql). Not yet
  // visible to players; confirmDailyQuestions below (or the next
  // ensure_daily_questions run) publishes it.
  setDailySlot: async (slot: number, questionId: string) => {
    const { error } = await supabase.rpc("admin_set_daily_slot", { p_slot: slot, question_id: questionId });
    if (error) throw error;
  },

  // The admin 🎲 for one slot, with the same rule as the automatic fill
  // (lanes on cards 1-3). Falls back to "any active question" on a
  // database without daily_five.sql.
  pickDailyCandidate: async (slot: number): Promise<string | null> => {
    const { data, error } = await (supabase as any).rpc("admin_pick_daily_candidate", { p_slot: slot });
    if (error) {
      if (isMissingFunctionError(error)) return admin.getRandomNonDailyQuestionId();
      throw error;
    }
    return (data as string | null) ?? null;
  },

  // The 3 / 5 cards switch (admin_set_daily_slot_count): moves today's
  // questions with it and fills new slots right away.
  setDailySlotCount: async (count: 3 | 5): Promise<number> => {
    const { data, error } = await (supabase as any).rpc("admin_set_daily_slot_count", { p_count: count });
    if (error) throw error;
    return Number(data);
  },

  // ── KI-Vorschläge (world_question_drafts, daily_five.sql) ──
  listWorldDrafts: async (status: "pending" | "approved" | "rejected" | "expired" = "pending", limit = 50): Promise<WorldDraft[]> => {
    const { data, error } = await (supabase as any).rpc("admin_list_world_drafts", { p_status: status, p_limit: limit });
    if (error) throw error;
    return (data ?? []) as WorldDraft[];
  },

  // Pending drafts still inside their window — the admin panel's badge.
  // null when the function doesn't exist yet.
  countWorldDrafts: async (): Promise<number | null> => {
    const { data, error } = await (supabase as any).rpc("admin_count_world_drafts");
    if (error) return null;
    return Number(data ?? 0);
  },

  // approve -> the new question's id; reject -> null.
  reviewWorldDraft: async (draftId: string, action: "approve" | "reject", fields: WorldDraftEdits = {}): Promise<string | null> => {
    const { data, error } = await (supabase as any).rpc("admin_review_world_draft", {
      p_draft_id: draftId,
      p_action: action,
      p_fields: fields,
    });
    if (error) throw error;
    return (data as string | null) ?? null;
  },

  createWorldQuestion: async (fields: WorldQuestionInput): Promise<string> => {
    const { data, error } = await (supabase as any).rpc("admin_create_world_question", { p_fields: fields });
    if (error) throw error;
    return data as string;
  },

  // "🪄 Vorschläge holen": runs the world-drafts Edge Function now and waits
  // for its summary (~30-60 s). Throws Error with .reason = "no_api_key" |
  // "forbidden" | "failed".
  requestWorldDrafts: async (force = false): Promise<WorldDraftsRunSummary> => {
    const session = await supabase.auth.getSession();
    const token = session.data.session?.access_token;
    if (!token) throw Object.assign(new Error("world-drafts: not signed in"), { reason: "forbidden" });
    const res = await fetch(`${SUPABASE_URL}/functions/v1/world-drafts`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ force }),
    });
    const text = await res.text();
    let body: any = null;
    try { body = text ? JSON.parse(text) : null; } catch { body = null; }
    if (!res.ok) {
      const reason = body?.error === "no_api_key" ? "no_api_key" : res.status === 401 || res.status === 403 ? "forbidden" : "failed";
      throw Object.assign(new Error(`world-drafts ${res.status}: ${body?.detail ?? body?.error ?? text}`), { reason, status: res.status });
    }
    return body as WorldDraftsRunSummary;
  },

  // ── KI-Zwilling switch (ai_character.sql) ──
  setTwinMode: async (mode: "off" | "admins" | "all"): Promise<string> => {
    const { data, error } = await (supabase as any).rpc("admin_set_twin_mode", { p_mode: mode });
    if (error) throw error;
    return String(data);
  },
  // null when ai_character.sql isn't in the database yet.
  twinOverview: async (): Promise<TwinAdminOverview | null> => {
    const { data, error } = await (supabase as any).rpc("admin_twin_overview");
    if (error || !data) return null;
    return data as TwinAdminOverview;
  },

  // Publishes whichever 3 questions currently occupy daily_slot 1/2/3 —
  // stamps daily_date = today on all 3 at once (supabase/sql/
  // daily_confirm.sql's admin_confirm_daily_questions), which is what
  // questions.getDaily() actually requires to serve them on Home/Heute.
  // Throws if fewer than 3 slots are staged. Returns the published date
  // ("YYYY-MM-DD").
  confirmDailyQuestions: async (): Promise<string> => {
    const { data, error } = await supabase.rpc("admin_confirm_daily_questions");
    if (error) throw error;
    return data as string;
  },

  // Profile stats for the "Nutzer-Suche" result card — all public fields,
  // already readable by anyone via users_read_public; no admin check
  // needed for a read of data that's public elsewhere in the app too.
  getUserStats: async (userId: string) => {
    const { data, error } = await supabase
      .from("users")
      .select("id, username, display_name, avatar_url, xp, level, total_answers, total_wins")
      .eq("id", userId)
      .maybeSingle();
    if (error) throw error;
    return data;
  },

  // Hard-deletes every answer row for targetUserId (votes cascade with
  // them) — "Nutzer-Antworten löschen (DB)" on a searched user. Does NOT
  // touch that user's xp/level/streak_days/total_answers: those are
  // independently accumulated (vote/win XP too, not just answering) and
  // nothing recomputes them from the answers table, so wiping a real
  // user's history here deliberately leaves their aggregate stats as-is.
  // For the admin's own account, use deleteOwnAnswersDB below instead —
  // that one also resets stats, which would be wrong to do to someone
  // else's account. See admin_delete_user_answers in
  // supabase/sql/admin_setup.sql.
  deleteUserAnswersDB: async (targetUserId: string) => {
    const { error } = await supabase.rpc("admin_delete_user_answers", { target_user_id: targetUserId });
    if (error) throw error;
  },

  // Admin-triggered password reset — resends the same Supabase Auth
  // recovery email the self-service flow sends, but for a user the admin
  // picked. Can't be a plain RPC: auth.users.email is never exposed to the
  // public schema (see supabase/sql/admin_setup.sql), and only the
  // Admin API (service-role only) can resolve a user id to their email.
  // Goes through the admin-reset-password Edge Function, which
  // independently re-checks admin_flags server-side — never trust the
  // client for that. "lookup" only resolves the email (for the "An
  // {email} senden?" confirm dialog); "send" re-resolves it and actually
  // triggers the email — see supabase/functions/admin-reset-password/index.ts.
  resetPasswordLookup: async (userId: string): Promise<string> => {
    const { data: { session } } = await supabase.auth.getSession();
    const token = session?.access_token;
    if (!token) throw new Error("Not authenticated");
    const res = await fetch(`${SUPABASE_URL}/functions/v1/admin-reset-password`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ userId, action: "lookup" }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error ?? "Failed to look up email");
    return body.email as string;
  },

  // No redirectTo param here on purpose — the Edge Function owns that URL
  // itself (see lib/deepLinks.ts's header comment for why a client-supplied
  // value, computed on whatever device/platform the admin happens to be
  // using, can't be trusted to be the mobile deep link).
  resetPasswordSend: async (userId: string): Promise<string> => {
    const { data: { session } } = await supabase.auth.getSession();
    const token = session?.access_token;
    if (!token) throw new Error("Not authenticated");
    const res = await fetch(`${SUPABASE_URL}/functions/v1/admin-reset-password`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ userId, action: "send" }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error ?? "Failed to send reset email");
    return body.email as string;
  },

  // "Meine Antworten löschen" — always the CALLING admin's own account
  // (auth.uid() server-side, no target param, same pattern as
  // admin_reset_daily_answers below). Unlike deleteUserAnswersDB above,
  // this also zeros xp/level/streak_days/total_answers/win_streak: it's a
  // full test-data reset, so the caller's local store zeroing (reset() +
  // setFromDB(0,1,0,0)) and any later re-fetch from the DB agree, instead
  // of a re-fetch pulling the old numbers back. See
  // admin_delete_own_answers in supabase/sql/admin_delete_own_answers.sql.
  deleteOwnAnswersDB: async () => {
    const { error } = await supabase.rpc("admin_delete_own_answers");
    if (error) throw error;
  },

  // "🔄 Neue Runde starten" (app/(tabs)/admin/index.tsx) — hard-deletes
  // only the calling admin's own answer rows for the given question ids
  // (today's 3 confirmed daily questions), not their entire answer
  // history. Always scoped to auth.uid() server-side — see
  // admin_reset_daily_answers in supabase/sql/admin_setup.sql. Callers
  // must also clear those ids from this device's local
  // answeredQuestionIds cache (useAuthStore's removeAnsweredQuestionIds)
  // for the questions to actually become answerable again.
  resetDailyAnswers: async (questionIds: string[]) => {
    const { error } = await supabase.rpc("admin_reset_daily_answers", { question_ids: questionIds });
    if (error) throw error;
  },

  // ── Suspension management (admin UI, supabase/sql/user_suspension*.sql) ──
  // All three RPCs check is_admin() server-side; anon can't execute them.
  listSuspensions: async (): Promise<{ user_id: string; username: string; reason: string | null; created_at: string }[]> => {
    const { data, error } = await (supabase as any).rpc("admin_list_suspensions");
    if (error) throw error;
    return data ?? [];
  },
  suspendUser: async (userId: string, reason?: string): Promise<void> => {
    const { error } = await (supabase as any).rpc("admin_suspend_user", { p_user_id: userId, p_reason: reason ?? null });
    if (error) throw error;
  },
  unsuspendUser: async (userId: string): Promise<void> => {
    const { error } = await (supabase as any).rpc("admin_unsuspend_user", { p_user_id: userId });
    if (error) throw error;
  },
  // EFRED Plus as a gift (supabase/sql/efred_plus.sql, admin only).
  // days null = until revoked.
  grantPlus: async (userId: string, days: number | null, note?: string): Promise<void> => {
    const { error } = await (supabase as any).rpc("admin_grant_plus", { p_user: userId, p_days: days, p_note: note ?? null });
    if (error) throw error;
  },
  revokePlus: async (userId: string): Promise<void> => {
    const { error } = await (supabase as any).rpc("admin_revoke_plus", { p_user: userId });
    if (error) throw error;
  },
  listPlus: async (): Promise<{ paying: number; grants: { user_id: string; username: string; expires_at: string | null; note: string | null; active: boolean; granted_by: string | null }[] }> => {
    const { data, error } = await (supabase as any).rpc("admin_list_plus");
    if (error) throw error;
    return data;
  },
  plusOf: async (userId: string): Promise<{ plus: boolean; store: boolean; gift: boolean; admin: boolean } | null> => {
    const { data, error } = await (supabase as any).rpc("admin_plus_of", { p_user: userId });
    return error ? null : data;
  },
  // Username lookup for the suspend panel (public.users is publicly
  // readable — same data any profile screen shows).
  searchUsers: async (query: string): Promise<{ id: string; username: string; display_name: string | null }[]> => {
    const q = query.trim().replace(/[%_,()]/g, "");
    if (q.length < 2) return [];
    const { data, error } = await supabase
      .from("users")
      .select("id, username, display_name")
      .ilike("username", `%${q}%`)
      .order("username")
      .limit(10);
    if (error) throw error;
    return (data ?? []) as { id: string; username: string; display_name: string | null }[];
  },

  // Admin-only — suspends the author of a reported answer
  // (supabase/sql/user_suspension.sql). false = no account author (guest
  // answer or already deleted account).
  suspendReportAuthor: async (reportId: string, reason?: string): Promise<boolean> => {
    const { data, error } = await (supabase as any).rpc("admin_suspend_report_author", {
      p_report_id: reportId,
      p_reason: reason ?? null,
    });
    if (error) throw error;
    return data === true;
  },

  // Admin-only — see get_pending_reports in supabase/sql/reports.sql.
  getPendingReports: async (): Promise<PendingReport[]> => {
    const { data, error } = await supabase.rpc("get_pending_reports");
    if (error) throw error;
    return (data ?? []) as PendingReport[];
  },

  // action: 'dismiss' (Verwerfen — no change to the answer) or 'remove'
  // (Entfernen — sets the answer's is_flagged=true, hiding it everywhere).
  reviewReport: async (reportId: string, action: "dismiss" | "remove"): Promise<void> => {
    const { data, error } = await supabase.rpc("admin_review_report", { report_id: reportId, action });
    if (error) throw error;
    // true only when this "Entfernen" created the owner's 'answer_removed'
    // notification (content_removed_notifications.sql) — push it too.
    // Best-effort: a failed lookup never fails the moderation action.
    if ((data as unknown) === true) {
      const { data: report } = await supabase.from("reports").select("answer_id").eq("id", reportId).maybeSingle();
      if (report?.answer_id) void engagement.notify(report.answer_id, "answer_removed");
    }
  },

  // "📊 Übersicht" stat grid — see get_admin_stats in
  // supabase/sql/admin_stats.sql. `as any`/cast — get_admin_stats only
  // exists once that file has been run and lib/database.types.ts
  // regenerated (same transitional situation as listQuestions above).
  // RETURNS TABLE always comes back as an array even for a single row.
  getAdminStats: async (): Promise<AdminStats | null> => {
    const { data, error } = await (supabase as any).rpc("get_admin_stats");
    if (error) throw error;
    return (data?.[0] as AdminStats) ?? null;
  },

  // "Neue Registrierungen" list below the stat grid — see
  // get_recent_signups in supabase/sql/admin_stats.sql.
  getRecentSignups: async (limit = 20): Promise<RecentSignup[]> => {
    const { data, error } = await (supabase as any).rpc("get_recent_signups", { p_limit: limit });
    if (error) throw error;
    return (data ?? []) as RecentSignup[];
  },

  // "📡 Push-Registrierung" diagnostic list — see
  // get_recent_push_registration_log in supabase/sql/push_registration_log.sql.
  getRecentPushRegistrationLog: async (limit = 50): Promise<PushRegistrationLogRow[]> => {
    const { data, error } = await (supabase as any).rpc("get_recent_push_registration_log", { p_limit: limit });
    if (error) throw error;
    return (data ?? []) as PushRegistrationLogRow[];
  },
};

// "📊 Übersicht" — see get_admin_stats in supabase/sql/admin_stats.sql.
// answers_today_daily/answers_today_party are split (not one combined
// count) because a solo daily-question answer and a party-round answer
// measure very different kinds of engagement.
export interface AdminStats {
  total_users: number;
  new_users_24h: number;
  new_users_7d: number;
  active_rooms: number;
  players_in_rooms: number;
  answers_today_daily: number;
  answers_today_party: number;
  active_users_24h: number;
}

// See get_recent_signups in supabase/sql/admin_stats.sql.
export interface RecentSignup {
  id: string;
  username: string;
  avatar_url: string | null;
  level: number;
  xp: number;
  created_at: string;
  has_answered: boolean;
}

// See get_recent_push_registration_log in supabase/sql/push_registration_log.sql.
export interface PushRegistrationLogRow {
  id: string;
  user_id: string;
  username: string;
  platform: string;
  outcome: string;
  error_text: string | null;
  created_at: string;
}

// ── PUSH TOKENS ──────────────────────────────────────────────
// See supabase/sql/push_tokens.sql — no server-side sending logic lives
// in this client; a separate job (not part of this app) would query this
// table to actually push. lib/notifications.ts is the only caller.
export const pushTokens = {
  // Upserts this device's Expo push token for the signed-in user. Returns
  // whether a row was actually written — the caller (lib/notifications.ts's
  // attemptPushTokenRegistration) logs "granted_token_saved" only when this
  // is true, so a session-less/guest call (return false below) can't
  // produce a "saved" log row while push_tokens stays untouched — exactly
  // the kind of silent mismatch this instrumentation exists to catch.
  // Idempotent via the (user_id, expo_push_token) unique constraint, so
  // re-registering the same token on every app open (common — tokens
  // rarely change) is safe and cheap. Requires push_tokens_update_own
  // (supabase/sql/push_tokens.sql) — the upsert's ON CONFLICT DO UPDATE
  // path is checked against the UPDATE policy, not INSERT, so a
  // re-registration 42501's without it.
  register: async (expoPushToken: string, platform: string): Promise<boolean> => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return false;
    const { error } = await supabase
      .from("push_tokens")
      .upsert(
        { user_id: user.id, expo_push_token: expoPushToken, platform },
        { onConflict: "user_id,expo_push_token" }
      );
    if (error) throw error;
    return true;
  },

  // Ground truth for "does this account already have a registered push
  // token" — used by lib/notifications.ts's shouldShowReEnablePrompt
  // instead of any local/device-side counter, since the whole point of
  // that check is to catch accounts a local counter would miss (see its
  // own comment). Requires push_tokens_select_own (supabase/sql/
  // push_tokens.sql). Guests have no session to check against — treated
  // as "no token", same silently-skipped convention as register() above.
  hasRegisteredToken: async (): Promise<boolean> => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return false;
    const { data, error } = await supabase
      .from("push_tokens")
      .select("id")
      .eq("user_id", user.id)
      .limit(1);
    if (error) throw error;
    return (data?.length ?? 0) > 0;
  },

  // Deletes every push_tokens row for the signed-in user — called on
  // logout so a device switching accounts stops receiving pushes for the
  // account that just signed out. Requires push_tokens_delete_own
  // (supabase/sql/push_tokens.sql). Guests have no session/rows to
  // delete, same silently-skipped convention as register() above.
  unregister: async (): Promise<void> => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const { error } = await supabase
      .from("push_tokens")
      .delete()
      .eq("user_id", user.id);
    if (error) throw error;
  },
};

// ── PUSH REGISTRATION LOG ────────────────────────────────────
// See supabase/sql/push_registration_log.sql. Diagnostic-only: every
// branch of lib/notifications.ts's requestPermissionAndEnable() writes one
// row here, including the ones that used to just be a swallowed
// console.error — the empty-push_tokens investigation found that failure
// silent on a TestFlight build (no crash reporting configured anywhere in
// this app). Read back via admin.getRecentPushRegistrationLog() below, on
// the admin "📊 Übersicht" tab.
export type PushRegistrationOutcome =
  | "granted_token_saved"
  | "permission_denied"
  | "permission_dismissed"
  | "token_call_threw"
  | "db_write_failed"
  | "unsupported_platform";

export const pushRegistrationLog = {
  // Deliberately swallows its own failures — this is instrumentation
  // observing the registration flow, and a logging hiccup (e.g. a flaky
  // connection right as the app is mid-permission-flow) must never itself
  // break or mask the thing it's trying to record. Guests are skipped the
  // same way register()/hasRegisteredToken() are — push_registration_log's
  // user_id is not null, so there's no row to write for a session-less
  // caller anyway.
  record: async (outcome: PushRegistrationOutcome, platform: string, errorText: string | null): Promise<void> => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const { error } = await (supabase as any)
        .from("push_registration_log")
        .insert({ user_id: user.id, platform, outcome, error_text: errorText });
      if (error) throw error;
    } catch (err) {
      console.warn("[notifications] push_registration_log insert failed:", err);
    }
  },
};

// ── ENGAGEMENT NOTIFICATIONS ─────────────────────────────────────
// Fire-and-forget nudge to an answer's author, or to a freshly-followed
// user — see supabase/functions/notify-engagement/index.ts.
// components/CommentSection.tsx and components/ReactionBar.tsx call
// notify() right after their own action succeeds; users.followUser above
// calls notifyFollow() the same way. Neither must ever throw, or these
// would start failing/blocking the comment/reaction/follow itself over a
// push hiccup.
export const engagement = {
  notify: async (answerId: string, type: "comment" | "reaction" | "profile_question_answer" | "answer_removed"): Promise<void> => {
    try {
      const session = await supabase.auth.getSession();
      const token = session.data.session?.access_token;
      // Both callers require auth already (post_comment/toggle_reaction),
      // so this is never expected to be null — bail quietly if it somehow
      // is, rather than sending an unauthenticated request that'll 401.
      if (!token) return;
      const url = `${SUPABASE_URL}/functions/v1/notify-engagement`;
      await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        // user_id is informational only — the edge function derives the
        // real actor from this same bearer token server-side and ignores
        // this field for anything security-relevant (self-notification
        // check, username lookup).
        body: JSON.stringify({ answer_id: answerId, user_id: session.data.session?.user?.id ?? null, type }),
      });
    } catch (err) {
      console.error("[engagement.notify] failed (non-fatal):", err);
    }
  },

  // Same shape as notify() above, for a reaction on a COMMENT (not an
  // answer) — components/CommentReactionBar.tsx calls this right after a
  // fresh comment_reactions.toggle() add succeeds, mirroring how
  // ReactionBar calls notify(answerId, "reaction"). Posts comment_id
  // instead of answer_id — the edge function resolves the comment's
  // parent answer itself (see notify-engagement/index.ts's
  // "comment_reaction" branch), so no answerId plumbing is needed here.
  notifyCommentReaction: async (commentId: string): Promise<void> => {
    try {
      const session = await supabase.auth.getSession();
      const token = session.data.session?.access_token;
      if (!token) return;
      const url = `${SUPABASE_URL}/functions/v1/notify-engagement`;
      await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          comment_id: commentId,
          user_id: session.data.session?.user?.id ?? null,
          type: "comment_reaction",
        }),
      });
    } catch (err) {
      console.error("[engagement.notifyCommentReaction] failed (non-fatal):", err);
    }
  },

  // Same shape as notify() above, for a fresh follow (users.followUser) —
  // no answer involved, so this posts following_id instead of answer_id.
  // See notify-engagement/index.ts's "follow" branch.
  notifyFollow: async (followingId: string): Promise<void> => {
    try {
      const session = await supabase.auth.getSession();
      const token = session.data.session?.access_token;
      // followUser already requires auth before it ever calls this.
      if (!token) return;
      const url = `${SUPABASE_URL}/functions/v1/notify-engagement`;
      await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          following_id: followingId,
          user_id: session.data.session?.user?.id ?? null,
          type: "follow",
        }),
      });
    } catch (err) {
      console.error("[engagement.notifyFollow] failed (non-fatal):", err);
    }
  },

  // Push half of comment_removed / profile_question_published — the in-app
  // rows are created server-side (content_removed_notifications.sql,
  // profile_question_published_notify.sql); the edge function pushes to
  // exactly those rows' recipients. Same never-throw contract as above.
  notifyCommentRemoved: async (commentId: string): Promise<void> => {
    try {
      const session = await supabase.auth.getSession();
      const token = session.data.session?.access_token;
      if (!token) return;
      await fetch(`${SUPABASE_URL}/functions/v1/notify-engagement`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ comment_id: commentId, type: "comment_removed" }),
      });
    } catch (err) {
      console.error("[engagement.notifyCommentRemoved] failed (non-fatal):", err);
    }
  },

  // A daily answer was saved: tells the people who follow the author
  // (notify-engagement "friend_answered" — first card of the day only,
  // checked server-side). Same never-throw contract as above.
  notifyFriendAnswered: async (answerId: string): Promise<void> => {
    try {
      const session = await supabase.auth.getSession();
      const token = session.data.session?.access_token;
      if (!token) return;
      await fetch(`${SUPABASE_URL}/functions/v1/notify-engagement`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ answer_id: answerId, type: "friend_answered" }),
      });
    } catch (err) {
      console.error("[engagement.notifyFriendAnswered] failed (non-fatal):", err);
    }
  },

  notifyProfileQuestionPublished: async (questionId: string): Promise<void> => {
    try {
      const session = await supabase.auth.getSession();
      const token = session.data.session?.access_token;
      if (!token) return;
      await fetch(`${SUPABASE_URL}/functions/v1/notify-engagement`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ question_id: questionId, type: "profile_question_published" }),
      });
    } catch (err) {
      console.error("[engagement.notifyProfileQuestionPublished] failed (non-fatal):", err);
    }
  },
};

// ── REACTIONS ────────────────────────────────────────────────
// Fixed 4-emoji set, no free text — see supabase/sql/reactions.sql,
// tightened to this set (dropping 🥺/👏) by
// supabase/sql/reaction_companion_migration.sql. components/ReactionBar.tsx
// is the only UI that calls toggle/getForAnswer.
export const reactions = {
  // Adds the caller's reaction if it doesn't exist yet, removes it if it
  // does. Returns the new state (true = now reacted) so the caller can
  // reconcile its optimistic update if this ever disagrees with it.
  toggle: async (answerId: string, emoji: string): Promise<boolean> => {
    const { data, error } = await supabase.rpc("toggle_reaction", { p_answer_id: answerId, p_emoji: emoji });
    if (error) throw error;
    return !!data;
  },

  // One row per emoji that has at least one reaction — callers merge this
  // against their own fixed emoji list and treat anything missing as
  // count 0 / reacted_by_me false.
  getForAnswer: async (answerId: string) => {
    const { data, error } = await supabase.rpc("get_answer_reactions", { p_answer_id: answerId });
    if (error) throw error;
    return (data ?? []) as { emoji: string; count: number; reacted_by_me: boolean }[];
  },
};

// ── COMMENT REACTIONS ───────────────────────────────────────────
// Same fixed 4-emoji set and add/switch/remove shape as `reactions` above
// (supabase/sql/engagement_notifications_v2.sql's toggle_comment_reaction/
// get_comment_reactions), targeting a comment instead of an answer.
// Deliberately a separate table/RPC pair, not a comment_id parameter
// bolted onto toggle_reaction — see that SQL file's header for why this
// can never feed get_style_counts/the companion chain.
// components/CommentReactionBar.tsx is the only UI that calls these.
export const commentReactions = {
  // `(supabase as any)` — these two RPCs are new (engagement_notifications_
  // v2.sql), not yet in the generated database.types.ts RPC union, same
  // reason as every other new-RPC cast in this file (see e.g.
  // get_profile_question above).
  toggle: async (commentId: string, emoji: string): Promise<boolean> => {
    const { data, error } = await (supabase as any).rpc("toggle_comment_reaction", { p_comment_id: commentId, p_emoji: emoji });
    if (error) throw error;
    return !!data;
  },

  getForComment: async (commentId: string) => {
    const { data, error } = await (supabase as any).rpc("get_comment_reactions", { p_comment_id: commentId });
    if (error) throw error;
    return (data ?? []) as { emoji: string; count: number; reacted_by_me: boolean }[];
  },
};

// ── COMPANION EVOLUTION ─────────────────────────────────────────
// Durable evolution log (supabase/sql/engagement_notifications_v2.sql) —
// detection and recording happen entirely server-side (a trigger on
// public.reactions), this is just the read/acknowledge surface for the
// affected player's own client. getPending returns at most one row (the
// latest uncelebrated evolution, if any); markCelebrated clears the
// caller's whole backlog at once — see that SQL file's companion_
// evolutions comment for why a queue of popups was deliberately not built.
export interface PendingCompanionEvolution {
  id: string;
  // answer_style enum incl. 'cheeky' (😈 → Fanak, supabase/sql/cheeky_reaction_enum.sql)
  previous_style: CompanionStyleKey | null;
  new_style: CompanionStyleKey | null;
  previous_stage: number;
  new_stage: number;
  is_companion_change: boolean;
  created_at: string;
}

export const companionEvolution = {
  // `(supabase as any)` — same reason as commentReactions above.
  getPending: async (): Promise<PendingCompanionEvolution | null> => {
    const { data, error } = await (supabase as any).rpc("get_pending_companion_evolution");
    if (error) throw error;
    const row = (data as PendingCompanionEvolution[] | null)?.[0];
    return row ?? null;
  },

  markCelebrated: async (): Promise<void> => {
    const { error } = await (supabase as any).rpc("mark_companion_evolutions_celebrated");
    if (error) throw error;
  },
};

export type ReportReason = "spam" | "offensive" | "harassment" | "inappropriate" | "other";

// ── REPORTS (content moderation) ────────────────────────────────
// Answer flagging — components/ReportModal.tsx is the only UI that calls
// submit(). See supabase/sql/reports.sql.
export const reports = {
  // report_answer() treats a repeat report from the same user on the same
  // answer as a graceful no-op (ON CONFLICT DO NOTHING) — never throws for
  // that case, so the caller can always show the same "thanks, we're
  // reviewing" state on success.
  submit: async (answerId: string, reason: ReportReason, note?: string): Promise<void> => {
    const { error } = await supabase.rpc("report_answer", {
      p_answer_id: answerId,
      p_reason: reason,
      p_note: note?.trim() || null,
    });
    if (error) throw error;
  },
  // Profile Daily Question (profile_daily_question.sql) — reporting the
  // question itself, not one of its answers. Same graceful-no-op-on-
  // repeat shape as submit() above (report_question's own ON CONFLICT).
  submitQuestion: async (questionId: string, reason: ReportReason, note?: string): Promise<void> => {
    // `(supabase as any)` — report_question isn't in the generated RPC
    // type union yet, same reason as every other new-RPC cast in this file.
    const { error } = await (supabase as any).rpc("report_question", {
      p_question_id: questionId,
      p_reason: reason,
      p_note: note?.trim() || null,
    });
    if (error) throw error;
  },
};

// ── COMMENTS ─────────────────────────────────────────────────────
// Comment thread under an answer — components/CommentSection.tsx is the
// only UI that calls these. See supabase/sql/comments.sql.
export interface CommentRow {
  id: string;
  user_id: string | null;
  guest_name: string | null;
  username: string | null;
  avatar_url: string | null;
  text: string;
  created_at: string;
  is_own: boolean;
}

export const comments = {
  // post_comment enforces the 300-char limit, the profanity filter, and
  // rate limiting server-side (comments.sql) — this can throw for any of
  // those, not just a network failure; the caller shows the error message.
  post: async (answerId: string, text: string): Promise<{ id: string; created_at: string }> => {
    const { data, error } = await supabase.rpc("post_comment", { p_answer_id: answerId, p_text: text });
    if (error) throw error;
    const row = (data as { id: string; created_at: string }[] | null)?.[0];
    if (!row) throw new Error("post_comment returned no row");
    return row;
  },

  // Already excludes flagged comments and anyone the caller has blocked —
  // see get_comments_for_answer in comments.sql.
  getForAnswer: async (answerId: string): Promise<CommentRow[]> => {
    const { data, error } = await supabase.rpc("get_comments_for_answer", { p_answer_id: answerId });
    if (error) throw error;
    return (data ?? []) as CommentRow[];
  },

  // report_comment treats a repeat report from the same user on the same
  // comment as a graceful no-op, same as reports.submit above.
  reportComment: async (commentId: string, reason: ReportReason, note?: string): Promise<void> => {
    const { data, error } = await supabase.rpc("report_comment", {
      p_comment_id: commentId,
      p_reason: reason,
      p_note: note?.trim() || null,
    });
    if (error) throw error;
    // true only when THIS report removed the comment and created its
    // 'comment_removed' notification (content_removed_notifications.sql) —
    // push to the comment's owner, fire-and-forget.
    if ((data as unknown) === true) void engagement.notifyCommentRemoved(commentId);
  },
};

// ── NOTIFICATION CENTER ──────────────────────────────────────────
// In-app bell (app/(tabs)/feed.tsx) + list (app/notifications.tsx). See
// supabase/sql/notifications.sql — every row is created by a DB trigger
// on follows/comments/reactions insert (plus profile_daily_question.sql's
// own answer-insert trigger, and engagement_notifications_v2.sql's
// comment_reactions/reactions triggers); there is no insert policy at
// all, so this is read/mark-read only, never a write path for a
// notification itself.
//
// "profile_question_answer" was already live on the DB (profile_daily_
// question.sql) before it was added to this union — the fix here also
// closes that gap (the client previously mislabeled it via
// app/notifications.tsx's fallback branch). "comment_reaction" and
// "evolution" are new alongside it (engagement_notifications_v2.sql).
export interface NotificationRow {
  id: string;
  type:
    | "follow"
    | "comment"
    | "reaction"
    | "profile_question_answer"
    | "comment_reaction"
    | "evolution"
    // notifications_check_fix.sql — actor_user_id is the recipient
    // themself for the two *_removed types (never the admin/reporter).
    | "answer_removed"
    | "comment_removed"
    | "profile_question_published";
  actor_user_id: string;
  actor_username: string | null;
  actor_avatar_url: string | null;
  answer_id: string | null;
  answer_preview: string | null;
  comment_id: string | null;
  comment_preview: string | null;
  is_read: boolean;
  created_at: string;
}

export const notifications = {
  getAll: async (limit = 30): Promise<NotificationRow[]> => {
    const { data, error } = await supabase.rpc("get_notifications", { p_limit: limit });
    if (error) throw error;
    return (data ?? []) as NotificationRow[];
  },

  // Marks ALL of the caller's unread notifications read at once — no
  // per-item toggle in this v1 (see app/notifications.tsx, called once
  // right after the list mounts).
  markAllRead: async (): Promise<void> => {
    const { error } = await supabase.rpc("mark_notifications_read");
    if (error) throw error;
  },

  // Powers the Feed header's bell badge — polled on mount/focus
  // (app/(tabs)/feed.tsx), not realtime, per spec.
  getUnreadCount: async (): Promise<number> => {
    const { data, error } = await supabase.rpc("get_unread_notification_count");
    if (error) throw error;
    return (data as number | null) ?? 0;
  },
};

export interface PendingReport {
  id: string;
  answer_id: string;
  answer_text: string;
  report_count: number;
  question_text_de: string;
  question_text_ar: string;
  reason: ReportReason;
  note: string | null;
  reporter_username: string | null;
  created_at: string;
}

// ── QUESTION SUBMISSIONS ────────────────────────────────────────
// Community question submissions — app/submit-question.tsx (create),
// app/(tabs)/admin/index.tsx's "💡 Vorschläge" section (review). See
// supabase/sql/question_submissions.sql.
export interface PendingSubmission {
  id: string;
  user_id: string;
  text_de: string | null;
  text_ar: string | null;
  text_en: string | null;
  category: string;
  reason: string | null;
  show_author: boolean;
  created_at: string;
  username: string;
  avatar_url: string | null;
  level: number;
  dominant_style: string | null;
  dominant_style_count: number;
}

export interface ApprovedQuestion {
  id: string;
  text_de: string;
  text_ar: string;
  text_en: string | null;
  category: string;
  tier: string;
  is_active: boolean;
}

export const submissions = {
  submit: async (fields: {
    text_de: string;
    text_ar: string;
    text_en: string;
    category: string;
    reason: string;
    show_author: boolean;
  }): Promise<string> => {
    const { data, error } = await supabase.rpc("submit_question", {
      p_text_de: fields.text_de,
      p_text_ar: fields.text_ar,
      p_text_en: fields.text_en,
      p_category: fields.category,
      p_reason: fields.reason,
      p_show_author: fields.show_author,
    });
    if (error) throw error;
    return data as string;
  },

  // Client-side pre-check for the submit screen's "max 3 pending" gate —
  // a UX nicety, not the enforcement boundary; submit_question re-checks
  // this itself server-side regardless (see question_submissions.sql).
  // Plain filtered select under the "select own" RLS policy, no RPC needed.
  getMyPendingCount: async (): Promise<number> => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return 0;
    const { count, error } = await supabase
      .from("question_submissions")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id)
      .eq("status", "pending");
    if (error) throw error;
    return count ?? 0;
  },

  // Same idea as getMyPendingCount, different question — this is for the
  // two Heute entry points (components/SubmitQuestionTile.tsx,
  // components/SubmitQuestionPrompt.tsx) to acknowledge a submission
  // instead of inviting another one, not an enforcement boundary. Any
  // status counts (pending/approved/rejected all mean "they submitted
  // today"), unlike getMyPendingCount which only counts open ones.
  // "Today" is the device's local calendar day — same convention
  // TimeCapsuleCard's startOfMonth already uses.
  hasSubmittedToday: async (): Promise<boolean> => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return false;
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const { count, error } = await supabase
      .from("question_submissions")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id)
      .gte("created_at", startOfToday.toISOString());
    if (error) throw error;
    return (count ?? 0) > 0;
  },

  // Admin-only — see get_pending_submissions in question_submissions.sql.
  getPending: async (): Promise<PendingSubmission[]> => {
    const { data, error } = await supabase.rpc("get_pending_submissions");
    if (error) throw error;
    return (data ?? []) as PendingSubmission[];
  },

  // Returns the newly created questions row so the admin panel can
  // prepend it into the already-loaded "Alle Fragen" list immediately,
  // with no extra fetch.
  approve: async (submissionId: string, showAuthor: boolean): Promise<ApprovedQuestion> => {
    const { data, error } = await supabase.rpc("admin_approve_submission", {
      submission_id: submissionId,
      p_show_author: showAuthor,
    });
    if (error) throw error;
    const row = (data as ApprovedQuestion[] | null)?.[0];
    if (!row) throw new Error("admin_approve_submission returned no row");
    return row;
  },

  reject: async (submissionId: string, note: string): Promise<void> => {
    const { error } = await supabase.rpc("admin_reject_submission", { submission_id: submissionId, note });
    if (error) throw error;
  },

  // Best-effort nudge to every admin's device — see
  // supabase/functions/notify-admin-submission/index.ts. Never throws:
  // callers (app/submit-question.tsx) fire this right after a successful
  // submit and shouldn't have the submission itself fail just because a
  // push notification didn't go out.
  notifyAdmins: async (submissionId: string): Promise<void> => {
    try {
      const session = await supabase.auth.getSession();
      const token = session.data.session?.access_token;
      const url = `${SUPABASE_URL}/functions/v1/notify-admin-submission`;
      await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ submission_id: submissionId }),
      });
    } catch (err) {
      console.error("[submissions.notifyAdmins] failed (non-fatal):", err);
    }
  },
};

// ── TIME CAPSULE (Zeitkapsel) ───────────────────────────────────
// Solo mode: seal an introspective answer for 6 months, then compare it
// against a fresh answer once it unseals. See supabase/sql/time_capsule.sql.
export interface TimeCapsuleQuestion {
  id: string;
  text_de: string;
  text_ar: string;
  text_en: string | null;
}

export interface TimeCapsuleEntry {
  id: string;
  question_id: string;
  question_text_de: string;
  question_text_ar: string;
  question_text_en: string | null;
  // Redacted server-side (null) while is_sealed is true — see
  // get_my_time_capsule_entries in time_capsule.sql.
  answer_text: string | null;
  new_answer_text: string | null;
  is_sealed: boolean;
  sealed_until: string;
  revealed_at: string | null;
  created_at: string;
}

export const timeCapsule = {
  // Null means no active, not-yet-answered question is left for this
  // player (every seeded question already has an entry).
  getQuestion: async (): Promise<TimeCapsuleQuestion | null> => {
    const { data, error } = await supabase.rpc("get_time_capsule_question");
    if (error) throw error;
    return (data as TimeCapsuleQuestion[] | null)?.[0] ?? null;
  },

  submit: async (questionId: string, answerText: string): Promise<{ id: string; sealed_until: string }> => {
    const { data, error } = await supabase.rpc("submit_time_capsule_entry", {
      p_question_id: questionId,
      p_answer_text: answerText,
    });
    if (error) throw error;
    const row = (data as { id: string; sealed_until: string }[] | null)?.[0];
    if (!row) throw new Error("submit_time_capsule_entry returned no row");
    return row;
  },

  getMyEntries: async (): Promise<TimeCapsuleEntry[]> => {
    const { data, error } = await supabase.rpc("get_my_time_capsule_entries");
    if (error) throw error;
    return (data ?? []) as TimeCapsuleEntry[];
  },

  reveal: async (entryId: string): Promise<void> => {
    const { error } = await supabase.rpc("reveal_time_capsule_entry", { p_entry_id: entryId });
    if (error) throw error;
  },

  submitReflection: async (entryId: string, newAnswerText: string): Promise<void> => {
    const { error } = await supabase.rpc("submit_time_capsule_reflection", {
      p_entry_id: entryId,
      p_new_answer_text: newAnswerText,
    });
    if (error) throw error;
  },
};

// ── CATEGORY JOURNEYS (Kategorie-Reisen) ────────────────────────
// Thematic series of 8 curated, personal questions a player works
// through at their own pace. See supabase/sql/category_journeys.sql.
export interface Journey {
  id: string;
  title_de: string;
  title_ar: string;
  title_en: string | null;
  description_de: string;
  description_ar: string;
  description_en: string | null;
  icon: string;
  color: string;
  total_questions: number;
  order_index: number;
  current_question_index: number;
  is_completed: boolean;
}

export interface JourneyQuestion {
  id: string;
  question_de: string;
  question_ar: string;
  question_en: string | null;
  order_index: number;
}

export interface JourneyAnswer {
  question_index: number;
  answer_text: string;
  created_at: string;
}

export interface UserBadge {
  badge_type: string;
  journey_id: string;
  icon: string;
  title_de: string;
  title_ar: string;
  title_en: string | null;
  earned_at: string;
}

export const journeys = {
  getActive: async (): Promise<Journey[]> => {
    const { data, error } = await supabase.rpc("get_active_journeys");
    if (error) throw error;
    return (data ?? []) as Journey[];
  },

  getQuestions: async (journeyId: string): Promise<JourneyQuestion[]> => {
    const { data, error } = await supabase.rpc("get_journey_questions", { p_journey_id: journeyId });
    if (error) throw error;
    return (data ?? []) as JourneyQuestion[];
  },

  // Returns the RPC's own bookkeeping (new_index / is_completed / whether
  // THIS call is what tipped it into xp_awarded/badge_awarded — both are
  // only ever true here on the one call that actually completes the
  // journey, never on a later resubmit attempt) so the modal can show
  // the completion screen immediately, no extra fetch.
  submitAnswer: async (
    journeyId: string,
    questionIndex: number,
    answerText: string
  ): Promise<{ new_index: number; is_completed: boolean; xp_awarded: boolean; badge_awarded: boolean }> => {
    const { data, error } = await supabase.rpc("submit_journey_answer", {
      p_journey_id: journeyId,
      p_question_index: questionIndex,
      p_answer_text: answerText,
    });
    if (error) throw error;
    const row = (data as { new_index: number; is_completed: boolean; xp_awarded: boolean; badge_awarded: boolean }[] | null)?.[0];
    if (!row) throw new Error("submit_journey_answer returned no row");
    return row;
  },

  getAnswers: async (journeyId: string): Promise<JourneyAnswer[]> => {
    const { data, error } = await supabase.rpc("get_journey_answers", { p_journey_id: journeyId });
    if (error) throw error;
    return (data ?? []) as JourneyAnswer[];
  },

  getBadges: async (): Promise<UserBadge[]> => {
    const { data, error } = await supabase.rpc("get_user_badges");
    if (error) throw error;
    return (data ?? []) as UserBadge[];
  },
};

// ── SERVER CLOCK (Bug #7 fix) ─────────────────────────────────────
// Device clocks can drift from the Supabase server clock by several
// seconds. All game timers anchor to `round_advanced_at` (a server
// timestamp) but compute elapsed time with `Date.now()` (device time).
// On Android/iOS the gap is usually <1 s, but on devices with wrong
// system-time settings it can be large enough to show a visibly
// different countdown to every player.
//
// Fix: at startup we ping the Supabase REST endpoint once to read the
// HTTP `Date` response header, compute offset = serverMs − deviceMs,
// then expose serverNow() = Date.now() + offset so every timer uses the
// same effective clock. If the request fails (no network, proxy blocks
// headers, etc.) offset stays 0 and the behaviour is identical to
// before.
let _clockOffset = 0; // ms: how far ahead the server is vs. this device

/**
 * Calibrate the device clock against the Supabase server clock.
 * Call once at app startup (e.g. in _layout.tsx). Safe to call multiple
 * times — only the first call does any work.
 */
export async function calibrateServerClock(): Promise<void> {
  if (_clockOffset !== 0) return; // already calibrated
  const t1 = Date.now();
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/`, {
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      },
    });
    const t2 = Date.now();
    const dateHeader = r.headers.get("date");
    if (dateHeader) {
      const serverMs = new Date(dateHeader).getTime();
      const deviceMidpoint = Math.round((t1 + t2) / 2);
      _clockOffset = serverMs - deviceMidpoint;
    }
  } catch {
    // Network unavailable or CORS blocked the Date header — no-op.
    // Timers fall back to device time (same as before this fix).
  }
}

/**
 * Milliseconds since epoch, adjusted for the device–server clock skew
 * measured by calibrateServerClock(). Drop-in replacement for Date.now()
 * in timer logic that anchors to server timestamps.
 */
export function serverNow(): number {
  return Date.now() + _clockOffset;
}
