// supabase/functions/room-actions/index.ts
// Handles: create room, start game, join room, close round
//
// Fixed two bugs in this pass (see supabase/sql/party_rooms.sql for the
// schema side of this fix):
//   - `supabase.rpc(...)` was being passed directly as a column value in
//     `.update({ score: supabase.rpc("increment", {x:1}) })` — that's a
//     PostgrestFilterBuilder object, not a number, so it never incremented
//     anything; it just serialized garbage into the column. Replaced with
//     plain read-modify-write against the already-fetched values.
//   - No "start_game" action existed, so nothing ever moved a room out of
//     'lobby' — added below, host-only like close_round.
//   - close_round's winner query was `.order(vote_count desc).limit(1)
//     .single()` — on a tie this silently picked whichever tied row the
//     DB happened to return first and declared it the sole winner. Now
//     fetches every answer and treats all rows matching the max vote
//     count as winners; a sole winner gets 100 XP, a tie splits it to 50
//     XP each (matches the client's "+50 XP alle" tie-reveal toast).
//   - Question selection (create_room and close_round's next-question
//     pick) used `order by play_count asc limit 1` — deterministic
//     (always the least-played question), not random, and only filtered
//     by tier. Both now call get_random_question() (see
//     supabase/sql/random_question_rpc.sql), matching the same
//     category='debate' OR tier='standard' random pick the Home screen
//     uses, and excluding rooms.used_question_ids so a room never repeats
//     a question across its own rounds.
//   - close_round no longer calls the award_xp RPC (dropped — see
//     supabase/sql/security_fix_xp_votes.sql); xp/level are now written
//     directly here via the level_thresholds table, since this function
//     already runs under the service role.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { reportEdgeError, withSentry } from "../_shared/sentry.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

// JSON response shorthand — used by the code added in the "Party
// entspannt & stabil" pass (set_room_timer, claim_host, re-join,
// start_game's checks); the older paths keep their inline
// `new Response(...)` as they were.
function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

// Minimum players per mode (start_game) — mirrored by each screen's
// MIN_PLAYERS (app/(tabs)/play/*.tsx). Lowered for the small test rounds
// the game is actually played in: "Der Hochstapler" works with 3 (one
// impostor, two real answers to compare — the impostor still has to blend
// in) and "Errate meine Antwort" with 2 (one answers, one predicts, roles
// swap every round).
const MIN_PLAYERS_BY_MODE: Record<string, number> = { whosaidit: 3, impostor: 3, guessme: 2 };

// Answering countdown per room (rooms.timer_seconds, supabase/sql/
// party_rescue.sql): null = "entspannt", no countdown at all (the default
// for every new room); otherwise seconds per answer, within the column's
// own CHECK range.
function normalizeTimerSeconds(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isInteger(value)) return null;
  return value >= 15 && value <= 180 ? value : null;
}

// claim_host: how long the host's app may stay silent (no room_heartbeat
// check-in, every ~20 s while in a room) before another signed-in player
// may take the room over. Longer in the lobby — that's where a host
// typically switches apps for a minute to send the invite code around.
const HOST_GONE_AFTER_SECONDS = 45;
const HOST_GONE_IN_LOBBY_AFTER_SECONDS = 120;

// Couple mode's 4 categories x 2 sub-levels each = 8 question-pool levels,
// one every 3 rounds. This exact formula is duplicated in lib/couple.ts on
// the client (round_number is synced via realtime, so both sides always
// land on the same level for a given round without either needing to ask
// the other) — same duplication pattern as the combo-XP curve, which is
// intentionally kept in sync between combo_system.sql/award_xp_event and
// this file's inline copy rather than shared across the Deno/Expo boundary.
//
// Each category's 25 questions are split into sub_level 1/2 (~12-13 each)
// via a `sub_level` column on public.questions — see
// supabase/sql/couple_sublevels.sql — so p_category narrows to the
// category and p_sub_level narrows to the half within it.
const COUPLE_CATEGORIES = ["icebreaker", "flirt", "closer", "deep"];
const COUPLE_LEVELS = COUPLE_CATEGORIES.flatMap((c) => [`${c}_1`, `${c}_2`]);
const COUPLE_QUESTIONS_PER_LEVEL = 3;
function coupleLevelIndexForRound(roundNumber: number): number {
  return Math.min(COUPLE_LEVELS.length - 1, Math.floor((roundNumber - 1) / COUPLE_QUESTIONS_PER_LEVEL));
}
function coupleCategoryForRound(roundNumber: number): string {
  const categoryIndex = Math.floor(coupleLevelIndexForRound(roundNumber) / 2);
  return `couple_${COUPLE_CATEGORIES[categoryIndex]}`;
}
function coupleSubLevelForRound(roundNumber: number): number {
  return (coupleLevelIndexForRound(roundNumber) % 2) + 1;
}

// Wraps get_random_question with a fallback to the unfiltered "mixed" pool
// (no p_category) whenever the requested category comes back empty — e.g.
// a brand-new/thin Arena (like 'community' before it has real questions)
// with too few or zero questions. Without this, a room stuck on such a
// category gets question_id=null forever from create_room, or never
// advances past its current round from advanceRoomRound — the game breaks
// silently for every player in it, with no error surfaced anywhere.
// Couple categories are exempt: couple_* is a distinct, curated question
// pool by design (see coupleCategoryForRound), not a thin-Arena edge case,
// and falling back to the regular debate/standard pool mid-level would
// show a couple the wrong kind of question entirely rather than none.
async function fetchRandomQuestion(
  // deno-lint-ignore no-explicit-any
  supabase: any,
  params: { exclude_ids: string[]; p_category?: string; p_sub_level?: number }
  // deno-lint-ignore no-explicit-any
): Promise<any[]> {
  const { data, error } = await supabase.rpc("get_random_question", params);
  if (error) {
    console.error("get_random_question failed:", error);
    reportEdgeError("room-actions", error, { step: "get_random_question" });
  }
  if ((data?.length ?? 0) > 0) return data;

  if (params.p_category && !params.p_category.startsWith("couple_")) {
    console.warn("category exhausted, falling back to mixed:", params.p_category);
    const { data: fallbackData, error: fallbackError } = await supabase.rpc("get_random_question", {
      exclude_ids: params.exclude_ids,
    });
    if (fallbackError) {
      console.error("get_random_question fallback failed:", fallbackError);
      reportEdgeError("room-actions", fallbackError, { step: "get_random_question_fallback" });
    }
    return fallbackData ?? [];
  }

  return data ?? [];
}

// Shared by close_round's sole-winner/tie path and advance_round's
// whosaidit branch — every place a round's outcome is finally settled
// needs to move the room to its next question or end the game
// identically. Extracted so this logic — which determines
// round_number/question_id for every client — exists exactly once instead
// of drifting across call sites that are each hard to exercise in
// isolation.
// applied: whether this call's own UPDATE actually matched a row. Every
// existing caller (close_round) already holds an exclusive claim on the
// room at phase 'scoring' from its own atomic 'X'->'scoring' transition
// immediately before calling this — the added `.eq("phase", "scoring")` guard below is
// therefore always true for them (zero behavior change; they don't read
// `applied` at all). It exists so a NEW caller (advance_round's whosaidit
// branch, which calls this directly from the host's "Continue" tap with no
// earlier claim of its own) can use the same atomic idiom: a double-tap's
// second call simply finds phase already moved on and updates 0 rows.
async function advanceRoomRound(
  // deno-lint-ignore no-explicit-any
  supabase: any,
  room: { id: string; round_number: number; total_rounds: number; used_question_ids: string[] | null; mode?: string; category?: string | null },
  // Every existing caller advances out of 'scoring' (the default below).
  // host_force_skip_guessme_round is the one exception — it advances out
  // of 'playing' instead, since the round being skipped never reached
  // scoring at all (see that case's comment for the full reasoning).
  fromPhase: string = "scoring",
  // stampRoundStart: write round_advanced_at = now() in the SAME update
  // that starts the next round. Only for the modes whose clients anchor
  // the answering countdown on it the instant phase/round change
  // (whosaidit, guessme — see advance_round). Party and Couple must never
  // pass it: for them close_round moves to the next round while players
  // are still on the scoreboard, and a round_advanced_at change is their
  // "host tapped Continue" signal (lib/roomGuards.ts stepRoundAdvance).
  opts: { stampRoundStart?: boolean } = {}
): Promise<{ isLastRound: boolean; applied: boolean }> {
  const isLastRound = room.round_number >= room.total_rounds;

  if (isLastRound) {
    const { data: updated, error: endError } = await supabase
      .from("rooms")
      .update({ is_active: false, phase: "ended" })
      .eq("id", room.id)
      .eq("phase", fromPhase)
      .select("id")
      .maybeSingle();
    if (endError) {
      // Never silent again: a failed write here looks exactly like "someone
      // else already advanced" to every caller, i.e. a room that hangs.
      console.error("[advanceRoomRound] end update failed:", endError);
      reportEdgeError("room-actions", endError, { step: "advanceRoomRound:end", room_id: room.id });
    }
    return { isLastRound, applied: !!updated };
  } else {
    // Random next question, excluding everything already asked in this
    // room so far this game. Couple rooms pull from the level-appropriate
    // couple_* category instead of the default debate/standard pool —
    // round_number + 1 because this is picking the *next* round's question.
    // Every other mode uses whatever Arena (see lib/arenas.ts) the host
    // picked at create_room time, stored on rooms.category — null/absent
    // there means "Gemischt" (no filter), same as it always was.
    const usedIds: string[] = room.used_question_ids ?? [];
    const rpcParams: { exclude_ids: string[]; p_category?: string; p_sub_level?: number } = { exclude_ids: usedIds };
    if (room.mode === "couple") {
      rpcParams.p_category = coupleCategoryForRound(room.round_number + 1);
      rpcParams.p_sub_level = coupleSubLevelForRound(room.round_number + 1);
    } else if (room.category) rpcParams.p_category = room.category;
    const nextQuestions = await fetchRandomQuestion(supabase, rpcParams);
    const nextQ = nextQuestions?.[0] ?? null;

    const { data: updated, error: advanceError } = await supabase
      .from("rooms")
      .update({
        round_number: room.round_number + 1,
        question_id: nextQ?.id,
        used_question_ids: nextQ ? [...usedIds, nextQ.id] : usedIds,
        phase: "playing",
        ...(opts.stampRoundStart ? { round_advanced_at: new Date().toISOString() } : {}),
      })
      .eq("id", room.id)
      .eq("phase", fromPhase)
      .select("id")
      .maybeSingle();
    if (advanceError) {
      console.error("[advanceRoomRound] advance update failed:", advanceError);
      reportEdgeError("room-actions", advanceError, { step: "advanceRoomRound:advance", room_id: room.id });
    }
    return { isLastRound, applied: !!updated };
  }
}

// Authorizes a host-only action (start_game/close_round/etc.) — the
// caller's own resolved `user` must
// match room.host_id exactly. This used to also accept a guest-hosted
// 2-player Duel room (room.host_id null), verified via a client-generated
// token against the separate room_host_tokens table — removed along with
// Duel itself (Crew already covers 2-8 players, login required), which
// was the only code path that ever created a room with a null host_id.
// Existing Duel rooms from before this change stay in the DB as
// historical records; their host_id is still null, so a room like that
// simply can no longer be "hosted" via this check (no in-flight guest
// duel games were expected at the time of this change).
function isRoomHost(hostId: string | null, user: { id: string } | null): boolean {
  return !!hostId && user?.id === hostId;
}

// Authorizes guessme's mid-round transitions (close_guessme_answering,
// close_guessme_predicting) — driven by the CURRENT round's target, not
// the room's host (the target is functionally "the host of their own
// round"). guessme has no guest participants at all (see join_room's
// account-required check above), so unlike isRoomHost this only ever
// needs the real-user path — no token fallback.
async function isRoundTarget(
  // deno-lint-ignore no-explicit-any
  supabase: any,
  roomId: string,
  roundNumber: number,
  userId: string | null
): Promise<boolean> {
  if (!userId) return false;
  const { data } = await supabase
    .from("guessme_rounds")
    .select("target_user_id")
    .eq("room_id", roomId)
    .eq("round_number", roundNumber)
    .maybeSingle();
  return !!data && data.target_user_id === userId;
}

serve(withSentry("room-actions", async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return new Response("Method not allowed", { status: 405, headers: corsHeaders });
  }

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
  );

  const { action, payload } = await req.json();

  // Auth — resolves the caller's identity if a real user JWT was sent.
  // join_room is the only action a guest (no account — the client sends
  // the anon key as its bearer token, see lib/supabase.ts rooms.join) can
  // ever reach: create_room and every host-only action (start_game/
  // close_round/advance_round/skip_question/etc.)
  // require a resolved user. This used to also let a guest through for
  // create_room (mode:'party', max_players:2 — the 2-player Duel room)
  // and for the host-only actions on a room they'd guest-hosted that way,
  // authorizing via isRoomHost()'s room_host_tokens fallback instead of a
  // real user match. Removed along with Duel itself (see isRoomHost).
  const jwt = req.headers.get("Authorization")?.replace("Bearer ", "");
  const { data: { user } } = await supabase.auth.getUser(jwt!);
  if (!user && action !== "join_room") {
    return new Response("Unauthorized", { status: 401, headers: corsHeaders });
  }

  // Rate limiting (see supabase/sql/rate_limit.sql) — one fixed-window
  // counter per (user, action) via check_and_increment_rate_limit. Any
  // call with no resolved `user` (join_room, the only action reachable
  // without one) is skipped here entirely and goes unmetered; an IP-based
  // fallback for guests is a later TODO, not covered by this per-user
  // counter.
  // create_room/join_room/start_game were 5/20/10 per hour — low enough
  // that a single evening of test rounds (create, play, end, create
  // again …) ran into "Too many requests", which every screen showed as a
  // generic "couldn't create/join" error. Still a hard cap against
  // scripted abuse, just one a real game night never reaches.
  const RATE_LIMITS: Record<string, { max: number; windowSeconds: number }> = {
    create_room: { max: 30, windowSeconds: 3600 },
    join_room: { max: 60, windowSeconds: 3600 },
    start_game: { max: 30, windowSeconds: 3600 },
    set_room_timer: { max: 60, windowSeconds: 3600 },
    claim_host: { max: 20, windowSeconds: 3600 },
    close_round: { max: 50, windowSeconds: 3600 },
    advance_round: { max: 50, windowSeconds: 3600 },
    skip_question: { max: 30, windowSeconds: 3600 },
    close_answering: { max: 50, windowSeconds: 3600 },
    close_impostor_answering: { max: 50, windowSeconds: 3600 },
    close_guessme_answering: { max: 50, windowSeconds: 3600 },
    close_guessme_predicting: { max: 50, windowSeconds: 3600 },
  };
  const rateLimit = RATE_LIMITS[action];
  if (rateLimit && user) {
    // Admin bypass — while heavily testing (e.g. this Party restructure),
    // admins shouldn't have to wait out the 5/hour create_room cap like a
    // regular user. Checked via a direct admin_flags lookup, NOT the
    // public.is_admin() RPC: that function reads auth.uid() from the
    // *request's own* JWT claims as seen by PostgREST, which only
    // resolves to the real caller when the request is itself authenticated
    // as them. Every call this function makes authenticates as the
    // service role instead (see the createClient call above), so
    // `supabase.rpc("is_admin")` from here would see auth.uid() as null
    // and always return false, regardless of who actually called this
    // action — same class of mistake as trusting a client-sent user id.
    // Querying admin_flags directly with the already-verified `user.id`
    // (from supabase.auth.getUser(jwt) above) sidesteps that entirely.
    const { data: adminFlag } = await supabase
      .from("admin_flags")
      .select("is_admin")
      .eq("user_id", user.id)
      .maybeSingle();
    const isAdminCaller = !!adminFlag?.is_admin;

    if (!isAdminCaller) {
      const { data: allowed, error: rateLimitError } = await supabase.rpc("check_and_increment_rate_limit", {
        p_user_id: user.id,
        p_action: action,
        p_max: rateLimit.max,
        p_window_seconds: rateLimit.windowSeconds,
      });
      if (rateLimitError) {
        // Fail open — a broken rate-limit check shouldn't take down room
        // actions entirely; it just means this call goes unmetered.
        console.error("[room-actions] rate limit check failed:", rateLimitError);
        reportEdgeError("room-actions", rateLimitError, { step: "rate_limit", action });
      } else if (!allowed) {
        return new Response(JSON.stringify({ error: "Too many requests" }), {
          status: 429,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }
  }

  switch (action) {
    // ── CREATE ROOM ────────────────────────────────────────
    case "create_room": {
      const { tier, mode, total_rounds, is_live_event, creator_handle, max_players, category, start_round, timer_seconds } = payload;
      // null (the default) = no answering countdown. Only written when the
      // host actually asked for one, so this deploy keeps creating rooms on
      // a database that hasn't run party_rescue.sql yet (no such column).
      const timerSeconds = normalizeTimerSeconds(timer_seconds);
      const isCouple = mode === "couple";
      const isParty = mode === "party";
      // "Wer hat das gesagt?" — a distinct game_mode (see
      // supabase/sql/whosaidit_mode_enum.sql), not a party room size.
      // Reuses the same "mode -> category" two-step create flow as Party
      // (normalizedCategory/firstQuestions below are already generic
      // across every non-couple mode) — the only thing that needs its own
      // handling is max_players, forced to a fixed 8 below regardless of
      // whatever the client sends, since PARTY_MAX_PLAYERS' validation is
      // scoped to isParty and never runs for this mode.
      const isWhosaidit = mode === "whosaidit";
      // "Der Hochstapler" — same "mode -> category" flow as whosaidit
      // above; max_players is likewise forced to 8 below. Unlike every
      // other mode, this one never picks a shared rooms.question_id at
      // all (see the firstQuestions block below) — each round's two
      // question variants are resolved per-round via start_impostor_round/
      // get_my_question (see supabase/sql/impostor_mode.sql), not via the
      // single question_id column every other mode relies on.
      const isImpostor = mode === "impostor";
      // "Errate meine Antwort" — same "mode -> category" flow as
      // whosaidit/impostor above; max_players is likewise forced to 8
      // below. Unlike impostor, this mode DOES want the normal
      // firstQuestions pick at create time (one shared rooms.question_id
      // per round, same as Party/whosaidit) — round 1's target (not
      // question) is what needs separate setup, done by start_guessme_round
      // in the start_game handler below (see supabase/sql/guessme_mode.sql).
      const isGuessme = mode === "guessme";

      // create_room always requires a resolved user now (the auth gate
      // above already 401'd otherwise) — this used to also accept a
      // guest here, for the 2-player Duel room only, requiring a nickname
      // and a client-generated host_token to register as its host. See
      // isRoomHost for why that path was removed along with Duel.

      // Couple mode only — lets the couple jump straight to a later level
      // (Flirt/Näher kommen/Tiefe) instead of always starting at Eisbrecher.
      // Clamped into range so a bad/out-of-range client value can't produce
      // a round_number past total_rounds or land on a partial final level.
      const startRound = isCouple && Number.isInteger(start_round) && start_round >= 1
        ? Math.min(start_round, COUPLE_LEVELS.length * COUPLE_QUESTIONS_PER_LEVEL - COUPLE_QUESTIONS_PER_LEVEL + 1)
        : 1;

      // Couple mode only — "Erstes Kapitel"/"Tiefe Verbindung" (see
      // lib/couple.ts's coupleModeCreatePayload) each ask for one of only
      // two legitimate non-default totals: 12 (4 levels) or 24 (all 8,
      // also the unconditional default). Anything else from a bad/
      // malicious client falls back to 24 rather than being trusted
      // outright — an arbitrary total_rounds would let round_number run
      // past COUPLE_LEVELS' last index (harmless — coupleLevelIndexForRound
      // clamps — but would silently repeat deep_2 questions forever once
      // its pool of used_question_ids is exhausted).
      const COUPLE_VALID_TOTAL_ROUNDS = [
        (COUPLE_LEVELS.length / 2) * COUPLE_QUESTIONS_PER_LEVEL,
        COUPLE_LEVELS.length * COUPLE_QUESTIONS_PER_LEVEL,
      ];
      const coupleTotalRounds = COUPLE_VALID_TOTAL_ROUNDS.includes(total_rounds)
        ? total_rounds
        : COUPLE_LEVELS.length * COUPLE_QUESTIONS_PER_LEVEL;

      // Party mode's 2 fixed room sizes — see the mode cards on the Party
      // tab's entry screen (app/(tabs)/play/party.tsx: PARTY_ROOM_MODES).
      // (Used to also include 2, for the since-removed 2-player Duel room
      // — Crew already covers 2-8 players.) Rejected outright rather than
      // clamped: a bad max_players here becomes the room's join-capacity
      // check for its entire lifetime (see the `count >= room.max_players`
      // check in join_room below), so silently coercing a stray value to
      // the nearest valid size would hide a client bug behind a room that
      // quietly enforces a cap nobody asked for.
      const PARTY_MAX_PLAYERS = [8, 100];
      if (isParty && !PARTY_MAX_PLAYERS.includes(max_players)) {
        return new Response(
          JSON.stringify({ error: `Invalid max_players for party mode: must be one of ${PARTY_MAX_PLAYERS.join(", ")}` }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      // Couple mode always sends max_players:2 itself (see couple.tsx) and
      // is untouched by this change; any other future mode falls back to
      // the pre-existing implicit default of 8 rather than rejecting outright.
      // whosaidit, impostor, and guessme are all fixed at 8 regardless of
      // what the client sends — a bad/malicious max_players here would
      // otherwise become the room's join-capacity for its entire lifetime,
      // same reasoning as PARTY_MAX_PLAYERS above, which doesn't cover any
      // of them.
      const resolvedMaxPlayers = isParty ? max_players : (isWhosaidit || isImpostor || isGuessme) ? 8 : (max_players ?? 8);

      // voting_seconds: stored per room, not yet enforced by any client —
      // see the notes accompanying this change for why. null for 2-8er
      // keeps their voting phase exactly as untimed as it's always been
      // (host taps "Abstimmung beenden", or it auto-closes once every
      // participant has voted — see party.tsx's auto-close effect). Big
      // Party (100) is the one size where that auto-close heuristic
      // (total votes >= participant count) gets meaningfully less
      // reliable — a single straggler among 100 concurrent players (a
      // backgrounded app, a flaky connection, a guest who wandered off)
      // blocks it forever, and "the host notices and taps the button
      // manually" doesn't scale the same way it does in an 8-player room
      // where everyone's looking at the same small screen together. 45s
      // also just gives players more time to scroll a much longer list of
      // answers before voting. total_rounds deliberately stays 5 for every
      // party size (see below) rather than growing with max_players —
      // holding it constant bounds how many realtime broadcast bursts a
      // room generates over its lifetime instead of multiplying an
      // already-heavy per-round fan-out (every answer INSERT and vote
      // UPDATE is delivered to every connected client — already up to
      // ~10k vote-update deliveries in a single Big Party round; see the
      // scalability notes accompanying this change).
      const votingSeconds: number | null = isParty && resolvedMaxPlayers === 100 ? 45 : null;

      // Arena (see lib/arenas.ts) the host picked, or null for "Gemischt".
      // couple_* is never a legitimate Arena selection (those categories
      // belong only to Couple mode's own round-based leveling) — a
      // hand-crafted payload trying to sneak one in here is dropped rather
      // than trusted, same defensive posture as the rest of this function.
      let normalizedCategory: string | null = typeof category === "string" && category.trim() ? category.trim() : null;
      if (normalizedCategory?.startsWith("couple_")) normalizedCategory = null;
      // "mixed" is the client's sentinel for "no filter" (see lib/arenas.ts)
      // and must never be stored literally — a room with category='mixed'
      // would filter every round on a category no question has, silently
      // starving get_random_question for the room's whole lifetime.
      if (normalizedCategory === "mixed") normalizedCategory = null;
      // Plus decks (supabase/sql/efred_plus.sql): while a deck is still
      // Plus-first only a member may host it — the app already locks the
      // tile, this is the server-side check. Anything else (no Plus, SQL
      // not run yet, lookup failed) falls back to the mixed pool.
      if (normalizedCategory?.startsWith("plusdeck_")) {
        const { data: deckOk, error: deckErr } = await supabase.rpc("plus_deck_allowed", {
          p_category: normalizedCategory, p_user: user?.id ?? null,
        });
        if (deckErr || deckOk !== true) normalizedCategory = null;
      }

      // Generate unique code
      let code: string;
      let attempts = 0;
      do {
        const { data } = await supabase.rpc("generate_room_code");
        code = data;
        const { data: existing } = await supabase
          .from("rooms")
          .select("id")
          .eq("code", code)
          .eq("is_active", true)
          .single();
        if (!existing) break;
        attempts++;
      } while (attempts < 5);

      // Random starting question. Couple rooms start at whichever level
      // startRound falls in (level 1/Eisbrecher unless the couple picked a
      // later one — see start_round above); every other mode either uses
      // the host's chosen Arena (normalizedCategory) or falls back to the
      // existing category='debate' OR tier='standard' pick — the
      // room-level `tier` param no longer narrows that pick; it still gets
      // stored on the room row for other uses. Impostor rooms skip this
      // entirely — question_id stays null for the room's whole lifetime;
      // round 1's actual questions are picked once the roster is final, by
      // start_impostor_round in the start_game handler below (see
      // supabase/sql/impostor_mode.sql).
      const firstQuestions = isImpostor
        ? []
        : await fetchRandomQuestion(
            supabase,
            isCouple
              ? { exclude_ids: [], p_category: coupleCategoryForRound(startRound), p_sub_level: coupleSubLevelForRound(startRound) }
              : normalizedCategory
                ? { exclude_ids: [], p_category: normalizedCategory }
                : { exclude_ids: [] }
          );
      const question = firstQuestions?.[0] ?? null;

      const { data: room, error } = await supabase
        .from("rooms")
        .insert({
          code,
          host_id: user!.id,
          // Always null for a room created here now — only ever set for
          // the since-removed 2-player Duel room's guest host. Existing
          // Duel rooms from before this change keep whatever value they
          // already have.
          host_guest_name: null,
          question_id: question?.id,
          used_question_ids: question ? [question.id] : [],
          mode,
          tier,
          round_number: startRound,
          // Couple rooms derive their category from round_number instead
          // (see coupleCategoryForRound) — never store an Arena for them.
          category: isCouple ? null : normalizedCategory,
          // 8 couple sub-levels x 3 questions each (or 4, for a
          // "new"/"deep" sub-mode room — see coupleTotalRounds above); 5
          // for every party room size regardless of max_players — see the
          // votingSeconds/total_rounds comment above.
          total_rounds: isCouple ? coupleTotalRounds : (total_rounds ?? 5),
          max_players: resolvedMaxPlayers,
          voting_seconds: votingSeconds,
          is_live_event: is_live_event ?? false,
          creator_handle: creator_handle ?? null,
          ...(timerSeconds !== null && !isCouple ? { timer_seconds: timerSeconds } : {}),
        })
        .select()
        .single();

      if (error) {
        return new Response(JSON.stringify({ error }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Auto-join host
      await supabase.from("room_participants").insert({
        room_id: room.id,
        user_id: user!.id,
        guest_name: null,
        is_ready: true,
      });

      return new Response(JSON.stringify({ room }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ── JOIN ROOM ──────────────────────────────────────────
    // The only action a guest (no account, unresolved `user`) may reach —
    // see the auth gate above. A guest must provide guest_name; a signed-in
    // user joins under their real user_id as before.
    case "join_room": {
      const { code, guest_name, expected_mode, rejoin } = payload;

      if (!user && !guest_name?.trim()) {
        return new Response(JSON.stringify({ error: "guest_name is required to join without an account" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { data: room } = await supabase
        .from("rooms")
        .select("*")
        .eq("code", code.toUpperCase())
        .eq("is_active", true)
        .single();

      if (!room) {
        return new Response(JSON.stringify({ error: "Room not found or expired" }), {
          status: 404,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Defense-in-depth against the client-side mode mismatch this used
      // to allow entirely (see app/(tabs)/play/party.tsx and couple.tsx's
      // own handleJoin guards, added first) — a couple-room code typed
      // into Party's join field (or vice versa) would otherwise insert a
      // room_participants row here before either client-side check ever
      // ran, since this action has no concept of "which screen is calling
      // it". expected_mode is optional (older, not-yet-updated clients
      // omit it) so it only rejects when the caller actually asserted a
      // mode and it doesn't match — never a blanket requirement.
      if (expected_mode && room.mode !== expected_mode) {
        return new Response(JSON.stringify({ error: "Room mode mismatch" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // "Wer hat das gesagt?", "Der Hochstapler", and "Errate meine
      // Antwort" all require every player to have a real users.id — a
      // guest answer (user_id null) could never be correctly attributed,
      // and a guest has no auth.uid() for submit_guesses/get_my_question/
      // submit_impostor_vote/submit_prediction/judge_predictions to
      // identify (see supabase/sql/whosaidit_mode.sql's,
      // supabase/sql/impostor_mode.sql's, and
      // supabase/sql/guessme_mode.sql's header comments for the full
      // reasoning). Party is still unaffected — guests can join a Party
      // room of any size exactly as before.
      //
      // Couple joined this block for a different reason: not an
      // attribution/identity problem like the other three, but
      // supabase/sql/rls_answer_visibility.sql now scopes
      // answers/rooms/room_participants SELECT to real participants only,
      // and a Couple guest (user_id null) can never match auth.uid() —
      // see that file's is_room_participant() and its guest branch, which
      // deliberately does NOT cover Couple (0 guest participants across
      // 16 rooms in the snapshot checked before that decision). Before
      // this line, a Couple guest would still have been let in here and
      // then hit a silently blank room — no participant list, no
      // realtime updates, no error anywhere. Rejecting the join outright
      // is the honest version of the same outcome: create_room never lets
      // a guest create a Couple room either (it requires a resolved user
      // unconditionally — see the auth gate above), so this makes
      // join_room consistent with create_room instead of the one
      // remaining place a Couple guest could still get partway in.
      if ((room.mode === "whosaidit" || room.mode === "impostor" || room.mode === "guessme" || room.mode === "couple") && !user) {
        return new Response(JSON.stringify({ error: "This mode requires an account" }), {
          status: 403,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Coming back into a room this player is already in ("Zurück ins
      // Spiel" after an app restart, a dropped connection, the mode-screen
      // redirect): nothing to insert, and the capacity check below must
      // not apply — a full room (Couple is always 2/2) used to turn every
      // re-join into "Room is full". Signed-in players are matched by
      // user_id. A guest has no identity beyond their nickname, so only an
      // explicit rejoin (the app's own resume card, `rejoin: true`) reuses
      // an existing guest row with that exact name instead of adding a
      // second one.
      if (user) {
        const { data: existing } = await supabase
          .from("room_participants")
          .select("id")
          .eq("room_id", room.id)
          .eq("user_id", user.id)
          .limit(1)
          .maybeSingle();
        if (existing) return json({ room, rejoined: true });
      } else if (rejoin === true) {
        const { data: existingGuest } = await supabase
          .from("room_participants")
          .select("id")
          .eq("room_id", room.id)
          .is("user_id", null)
          .eq("guest_name", guest_name.trim())
          .limit(1)
          .maybeSingle();
        if (existingGuest) return json({ room, rejoined: true });
      }

      // Check capacity
      const { count } = await supabase
        .from("room_participants")
        .select("id", { count: "exact" })
        .eq("room_id", room.id);

      if ((count ?? 0) >= room.max_players) {
        return new Response(JSON.stringify({ error: "Room is full" }), {
          status: 409,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // onConflict must be explicit — without it this defaults to the
      // table's own primary key (id), which a fresh insert never
      // collides with, so this behaved as a plain INSERT regardless of
      // whether the caller had already joined this room. Every re-join
      // (app restart mid-session, the party.tsx<->couple.tsx mode-mismatch
      // redirect, retrying after a network hiccup) silently created a
      // second room_participants row for the same (room_id, user_id) —
      // see supabase/sql/room_participants_unique_fix.sql for the unique
      // index this targets (must be run once before this deploy actually
      // takes effect; onConflict against a nonexistent constraint errors).
      // Harmless no-op for guests (user_id null) — Postgres never treats
      // two NULLs as a conflict, so a guest join still always inserts,
      // same as before.
      const { error } = await supabase.from("room_participants").upsert({
        room_id: room.id,
        user_id: user?.id ?? null,
        guest_name: user ? null : guest_name.trim(),
      }, { onConflict: "room_id,user_id" });

      if (error) {
        return new Response(JSON.stringify({ error }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      return new Response(JSON.stringify({ room }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ── START GAME (host only) ─────────────────────────────
    case "start_game": {
      const { room_id } = payload;

      const { data: room } = await supabase
        .from("rooms")
        .select("host_id, phase, mode, round_number")
        .eq("id", room_id)
        .single();

      if (!room || !isRoomHost(room.host_id, user)) {
        return new Response("Forbidden", { status: 403, headers: corsHeaders });
      }
      if (room.phase !== "lobby") {
        return new Response(JSON.stringify({ error: "Game already started" }), {
          status: 409,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      // Minimum players — can't be enforced at join time (a room always
      // starts at 1 participant), so it lives here instead, mirrored
      // client-side by a disabled Start button + hint (each mode screen's
      // MIN_PLAYERS). See MIN_PLAYERS_BY_MODE for the numbers.
      const minPlayers = MIN_PLAYERS_BY_MODE[room.mode];
      if (minPlayers) {
        const { count: participantCount } = await supabase
          .from("room_participants")
          .select("id", { count: "exact", head: true })
          .eq("room_id", room_id);
        if ((participantCount ?? 0) < minPlayers) {
          return json({ error: `This mode needs at least ${minPlayers} players`, min_players: minPlayers }, 409);
        }
      }
      if (room.mode === "impostor") {
        // Round 1's pair + impostor pick, BEFORE the phase flip below —
        // so by the time any client observes phase='playing' via the
        // `rooms` realtime UPDATE, get_my_question already has a row to
        // serve them. See supabase/sql/impostor_mode.sql's
        // deliberate-scope-decision #3 for why this RPC is called from
        // here (service role) rather than by the host's own client.
        // Idempotent per (room, round), so a double-tapped Start is fine.
        const { error: startRoundError } = await supabase.rpc("start_impostor_round", {
          p_room_id: room_id,
          p_round_number: room.round_number,
        });
        if (startRoundError) {
          console.error("[start_game] start_impostor_round failed:", startRoundError);
          reportEdgeError("room-actions", startRoundError, { step: "start_game:start_impostor_round", room_id });
          return new Response(JSON.stringify({ error: "Failed to prepare the first round" }), {
            status: 500,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
      }
      if (room.mode === "guessme") {
        // Round 1's target (always the host — see
        // supabase/sql/guessme_mode.sql decision #6), BEFORE the phase
        // flip below — so by the time any client observes phase='playing'
        // via the `rooms` realtime UPDATE, guessme_rounds already has a
        // row for round 1.
        const { error: startRoundError } = await supabase.rpc("start_guessme_round", {
          p_room_id: room_id,
          p_round_number: room.round_number,
        });
        if (startRoundError) {
          console.error("[start_game] start_guessme_round failed:", startRoundError);
          reportEdgeError("room-actions", startRoundError, { step: "start_game:start_guessme_round", room_id });
          return new Response(JSON.stringify({ error: "Failed to prepare the first round" }), {
            status: 500,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
      }

      // Atomic lobby -> playing claim: a double-tapped Start (or two
      // devices of the same host) can no longer both "start" the game —
      // the second one finds phase already moved on and gets a clean 409.
      // whosaidit/impostor/guessme anchor round 1's countdown on
      // round_advanced_at, stamped in this same write; Party/Couple must
      // not get it here (for them a round_advanced_at change means "host
      // tapped Continue" — see advanceRoomRound's stampRoundStart).
      const stampsRoundStart = room.mode === "whosaidit" || room.mode === "impostor" || room.mode === "guessme";
      const { data: updated, error } = await supabase
        .from("rooms")
        .update({
          phase: "playing",
          ...(stampsRoundStart ? { round_advanced_at: new Date().toISOString() } : {}),
        })
        .eq("id", room_id)
        .eq("phase", "lobby")
        .select()
        .maybeSingle();

      if (error) {
        return new Response(JSON.stringify({ error }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (!updated) {
        return json({ error: "Game already started" }, 409);
      }

      return new Response(JSON.stringify({ room: updated }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ── ADVANCE ROUND (host only) — leave the scoreboard ───
    // round_number/question_id/phase already moved on to the next round
    // back when close_round ran; this doesn't touch any of that. It only
    // exists so every OTHER client has a real `rooms` UPDATE to react to
    // when the host taps "Continue" — see supabase/sql/
    // party_round_advance_sync.sql and party.tsx's handleNewRound for the
    // "stuck on the scoreboard" bug this replaces (an ephemeral Realtime
    // broadcast with no DB row behind it, so a client whose socket was
    // briefly disconnected at send time lost the signal permanently).
    case "advance_round": {
      const { room_id } = payload;

      const { data: room } = await supabase
        .from("rooms")
        // "id" is load-bearing: advanceRoomRound filters its update on
        // room.id. It was missing here (and in host_force_skip_guessme_round)
        // — the update then ran as id=eq.undefined, Postgres rejected it,
        // `applied` came back false, and "Wer hat das gesagt?" / "Errate
        // meine Antwort" could never leave round 1's reveal ("Weiter" did
        // nothing).
        .select("id, host_id, mode, phase, round_number, total_rounds, used_question_ids, category")
        .eq("id", room_id)
        .single();

      if (!room || !isRoomHost(room.host_id, user)) {
        return new Response("Forbidden", { status: 403, headers: corsHeaders });
      }

      // whosaidit defers picking the next round's question to THIS
      // "Continue" tap rather than to close_guessing_round (a plpgsql RPC,
      // which can't reach fetchRandomQuestion's thin-Arena fallback) — see
      // supabase/sql/whosaidit_mode.sql's header comment. Every other mode
      // already advanced round_number/question_id earlier (close_round), so
      // for them this stays exactly what it always was: a bare
      // round_advanced_at stamp.
      if (room.mode === "whosaidit" && room.phase === "scoring") {
        const { applied } = await advanceRoomRound(supabase, room, "scoring", { stampRoundStart: true });
        if (!applied) {
          // Another concurrent "Continue" tap already advanced this round.
          return new Response(JSON.stringify({ already_closed: true }), {
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
      }

      // impostor has no shared question_id to advance (see create_room's
      // isImpostor branch) — advanceRoomRound doesn't apply. Instead:
      // atomically claim 'scoring'->(next round's 'playing', or 'ended' on
      // the last round) FIRST, then only on a WON claim call
      // start_impostor_round for the new round. Claiming first (rather
      // than picking the round first, as start_game does above) means a
      // losing concurrent "Continue" tap never triggers a wasted/duplicate
      // pick — and the on-conflict-do-nothing insert in
      // start_impostor_round makes a same-round retry harmless either way.
      // This does leave a brief window between the claim committing and
      // the pick committing where a fast-reacting client could see
      // phase='playing' before its round's impostor_rounds row exists —
      // the client handles that with a short retry on get_my_question
      // (see app/(tabs)/play/impostor.tsx), not a new sync mechanism.
      if (room.mode === "impostor" && room.phase === "scoring") {
        const isLastRound = room.round_number >= room.total_rounds;
        if (isLastRound) {
          await supabase
            .from("rooms")
            .update({ is_active: false, phase: "ended" })
            .eq("id", room_id)
            .eq("phase", "scoring");
        } else {
          const nextRound = room.round_number + 1;
          // round_advanced_at rides along in the claim itself: the next
          // round's countdown anchor must arrive in the SAME rooms UPDATE
          // that tells every client the round started. It used to be a
          // separate write after this one, so clients started the new
          // round's countdown from the previous round's stamp — from round
          // 3 on, the question appeared with its time already run out.
          const { data: claimed } = await supabase
            .from("rooms")
            .update({ round_number: nextRound, phase: "playing", round_advanced_at: new Date().toISOString() })
            .eq("id", room_id)
            .eq("phase", "scoring")
            .select("id")
            .maybeSingle();
          if (claimed) {
            const { error: startRoundError } = await supabase.rpc("start_impostor_round", {
              p_room_id: room_id,
              p_round_number: nextRound,
            });
            if (startRoundError) {
              console.error("[advance_round] start_impostor_round failed:", startRoundError);
              reportEdgeError("room-actions", startRoundError, { step: "advance_round:start_impostor_round", room_id });
            }
          }
        }
      }

      // guessme DOES have a shared question_id to advance (unlike
      // impostor) — advanceRoomRound applies directly, same as whosaidit's
      // branch above. The one addition: start_guessme_round for the NEXT
      // round must run first, not after. Reasoning (see
      // supabase/sql/guessme_mode.sql decision #5): p_round_number is
      // computed from this handler's own single read of room.round_number,
      // so a losing concurrent "Continue" tap computes the exact same
      // value and its own start_guessme_round call is a harmless
      // on-conflict-do-nothing no-op — there is no "wrong round's target"
      // outcome to guard against here, unlike impostor's secret-pick case.
      // Calling it first means that by the time ANY client can observe
      // phase='playing' via the `rooms` UPDATE (which only
      // advanceRoomRound performs, strictly after this resolves),
      // guessme_rounds already has this round's row — no retry-on-read
      // needed client-side, unlike impostor.
      if (room.mode === "guessme" && room.phase === "scoring") {
        const isLastRound = room.round_number >= room.total_rounds;
        if (!isLastRound) {
          const { error: startRoundError } = await supabase.rpc("start_guessme_round", {
            p_room_id: room_id,
            p_round_number: room.round_number + 1,
          });
          if (startRoundError) {
            console.error("[advance_round] start_guessme_round failed:", startRoundError);
            reportEdgeError("room-actions", startRoundError, { step: "advance_round:start_guessme_round", room_id });
            return new Response(JSON.stringify({ error: "Failed to prepare the next round" }), {
              status: 500,
              headers: { ...corsHeaders, "Content-Type": "application/json" },
            });
          }
        }
        const { applied } = await advanceRoomRound(supabase, room, "scoring", { stampRoundStart: true });
        if (!applied) {
          // Another concurrent "Continue" tap already advanced this round.
          return new Response(JSON.stringify({ already_closed: true }), {
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
      }

      // whosaidit/impostor/guessme: done — their round start (and its
      // round_advanced_at) was written atomically above, or this tap found
      // the room no longer in 'scoring' (double tap, already advanced).
      // Stamping again here would restart the countdown of a round that is
      // already running for everyone.
      if (room.mode === "whosaidit" || room.mode === "impostor" || room.mode === "guessme") {
        return json({ ok: true });
      }

      // Party/Couple: the bare "host tapped Continue" stamp, as always.
      const { error } = await supabase
        .from("rooms")
        .update({ round_advanced_at: new Date().toISOString() })
        .eq("id", room_id);

      if (error) {
        return new Response(JSON.stringify({ error }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      return new Response(JSON.stringify({ ok: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ── CLOSE ANSWERING (host only) — whosaidit only ───────
    // Answer phase is identical to Party (same submit path, unchanged) —
    // this is the one whosaidit-specific transition needed to leave it:
    // an atomic 'playing'->'guessing' claim, same idiom as close_round's
    // 'playing'->'scoring' claim just below. Every client picks this up
    // via the same `rooms` UPDATE realtime subscription every other phase
    // change already relies on.
    case "close_answering": {
      const { room_id } = payload;

      const { data: room } = await supabase
        .from("rooms")
        .select("host_id, mode, phase")
        .eq("id", room_id)
        .single();

      if (!room || !isRoomHost(room.host_id, user)) {
        return new Response("Forbidden", { status: 403, headers: corsHeaders });
      }
      if (room.mode !== "whosaidit") {
        return new Response(JSON.stringify({ error: "Not a whosaidit room" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { data: claimed } = await supabase
        .from("rooms")
        .update({ phase: "guessing" })
        .eq("id", room_id)
        .eq("phase", "playing")
        .select()
        .single();

      if (!claimed) {
        return new Response(
          JSON.stringify({ already_closed: true }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      return new Response(JSON.stringify({ room: claimed }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ── CLOSE ANSWERING (host only) — impostor only ────────
    // Same shape as close_answering above ('playing' -> a voting-style
    // phase, atomic claim), targeting 'accusing' instead of 'guessing'.
    // A separate action rather than reusing close_answering's name because
    // the two modes' next phase differs (accusing vs guessing) and this
    // keeps each mode's transition self-contained and easy to grep for.
    case "close_impostor_answering": {
      const { room_id } = payload;

      const { data: room } = await supabase
        .from("rooms")
        .select("host_id, mode, phase")
        .eq("id", room_id)
        .single();

      if (!room || !isRoomHost(room.host_id, user)) {
        return new Response("Forbidden", { status: 403, headers: corsHeaders });
      }
      if (room.mode !== "impostor") {
        return new Response(JSON.stringify({ error: "Not an impostor room" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { data: claimed } = await supabase
        .from("rooms")
        .update({ phase: "accusing" })
        .eq("id", room_id)
        .eq("phase", "playing")
        .select()
        .single();

      if (!claimed) {
        return new Response(
          JSON.stringify({ already_closed: true }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      return new Response(JSON.stringify({ room: claimed }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ── CLOSE ANSWERING (target only) — guessme only ───────
    // Answer phase is identical to Party/whosaidit (same submit path,
    // unchanged) — this leaves it: an atomic 'playing'->'predicting'
    // claim, same idiom as close_answering/close_impostor_answering above,
    // but authorized by isRoundTarget (the target's own client calls this
    // right after their own answer submit succeeds), not isRoomHost. Also
    // verifies the target actually has an answers row for this round's
    // question first — same "don't let the phase move on without the
    // content it depends on" check as skip_question's answerCount guard.
    case "close_guessme_answering": {
      const { room_id } = payload;

      const { data: room } = await supabase
        .from("rooms")
        .select("mode, phase, round_number, question_id")
        .eq("id", room_id)
        .single();

      if (!room || room.mode !== "guessme") {
        return new Response(JSON.stringify({ error: "Not a guessme room" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (!(await isRoundTarget(supabase, room_id, room.round_number, user?.id ?? null))) {
        return new Response("Forbidden", { status: 403, headers: corsHeaders });
      }

      const { count: answerCount } = await supabase
        .from("answers")
        .select("id", { count: "exact", head: true })
        .eq("room_id", room_id)
        .eq("question_id", room.question_id)
        .eq("user_id", user!.id);
      if ((answerCount ?? 0) === 0) {
        return new Response(JSON.stringify({ error: "Submit your answer first" }), {
          status: 409,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { data: claimed } = await supabase
        .from("rooms")
        .update({ phase: "predicting" })
        .eq("id", room_id)
        .eq("phase", "playing")
        .select()
        .single();

      if (!claimed) {
        return new Response(
          JSON.stringify({ already_closed: true }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      return new Response(JSON.stringify({ room: claimed }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ── CLOSE PREDICTING (target only) — guessme only ──────
    // Same shape as close_guessme_answering above, atomic
    // 'predicting'->'judging' claim. The target taps this whenever they
    // feel enough predictions are in (no live submitted-count is exposed —
    // see supabase/sql/guessme_mode.sql's RLS, which deliberately keeps
    // predictions unreadable to the target until this very transition) —
    // same "host eyeballs it, no counter" UX as every other mode's
    // close_* action.
    case "close_guessme_predicting": {
      const { room_id } = payload;

      const { data: room } = await supabase
        .from("rooms")
        .select("mode, phase, round_number")
        .eq("id", room_id)
        .single();

      if (!room || room.mode !== "guessme") {
        return new Response(JSON.stringify({ error: "Not a guessme room" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (!(await isRoundTarget(supabase, room_id, room.round_number, user?.id ?? null))) {
        return new Response("Forbidden", { status: 403, headers: corsHeaders });
      }

      const { data: claimed } = await supabase
        .from("rooms")
        .update({ phase: "judging" })
        .eq("id", room_id)
        .eq("phase", "predicting")
        .select()
        .single();

      if (!claimed) {
        return new Response(
          JSON.stringify({ already_closed: true }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      return new Response(JSON.stringify({ room: claimed }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ── HOST FORCE CLOSE PREDICTING (host only) — guessme only ─
    // Escape hatch for a predicting phase stuck because the target left
    // after answering but before ever tapping "start judging" (see
    // MULTIPLAYER_EDGE_CASES.md §4, finding #2). Identical atomic
    // 'predicting'->'judging' claim to close_guessme_predicting above —
    // the only difference is isRoomHost instead of isRoundTarget. Every
    // prediction already submitted just proceeds into judging normally;
    // nothing here scores anything.
    case "host_force_close_guessme_predicting": {
      const { room_id } = payload;

      const { data: room } = await supabase
        .from("rooms")
        .select("host_id, mode, phase")
        .eq("id", room_id)
        .single();

      if (!room || !isRoomHost(room.host_id, user)) {
        return new Response("Forbidden", { status: 403, headers: corsHeaders });
      }
      if (room.mode !== "guessme") {
        return new Response(JSON.stringify({ error: "Not a guessme room" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { data: claimed } = await supabase
        .from("rooms")
        .update({ phase: "judging" })
        .eq("id", room_id)
        .eq("phase", "predicting")
        .select()
        .single();

      if (!claimed) {
        return new Response(
          JSON.stringify({ already_closed: true }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      return new Response(JSON.stringify({ room: claimed }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ── HOST FORCE SKIP ROUND (host only) — guessme only ───────
    // Escape hatch for the answering phase stuck because the target never
    // answered at all (MULTIPLAYER_EDGE_CASES.md §4, finding #3) — the
    // lowest-cost stall to fix, since nothing was ever submitted for this
    // round to score. Rather than routing through predicting/judging with
    // nothing in them, this skips straight to the next round: same
    // ordering as advance_round's guessme branch (start_guessme_round for
    // the NEXT round runs first, so no client ever observes the new
    // phase='playing' before that round's guessme_rounds row exists —
    // see that branch's comment for the full race reasoning, identical
    // here), then advanceRoomRound with its claim source parametrized to
    // 'playing' instead of the default 'scoring', since this round never
    // reached scoring. The skipped round's own guessme_rounds row is left
    // exactly as it is (target set, target_answer_id forever null) — that
    // null is also the signal start_guessme_round's rotation now checks
    // to avoid re-targeting this same absent player (see
    // multiplayer_stall_hardening.sql).
    case "host_force_skip_guessme_round": {
      const { room_id } = payload;

      const { data: room } = await supabase
        .from("rooms")
        .select("id, host_id, mode, phase, round_number, total_rounds, used_question_ids, category")
        .eq("id", room_id)
        .single();

      if (!room || !isRoomHost(room.host_id, user)) {
        return new Response("Forbidden", { status: 403, headers: corsHeaders });
      }
      if (room.mode !== "guessme") {
        return new Response(JSON.stringify({ error: "Not a guessme room" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (room.phase !== "playing") {
        return new Response(
          JSON.stringify({ already_closed: true }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const isLastRound = room.round_number >= room.total_rounds;
      if (!isLastRound) {
        const { error: startRoundError } = await supabase.rpc("start_guessme_round", {
          p_room_id: room_id,
          p_round_number: room.round_number + 1,
        });
        if (startRoundError) {
          console.error("[host_force_skip_guessme_round] start_guessme_round failed:", startRoundError);
          reportEdgeError("room-actions", startRoundError, { step: "host_force_skip_guessme_round:start_guessme_round", room_id });
          return new Response(JSON.stringify({ error: "Failed to prepare the next round" }), {
            status: 500,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
      }

      const { applied } = await advanceRoomRound(supabase, room, "playing", { stampRoundStart: true });
      if (!applied) {
        return new Response(
          JSON.stringify({ already_closed: true }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      return new Response(JSON.stringify({ skipped: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ── SKIP QUESTION (host only) — style/answering phase only ──
    // Swaps the current round's question for a different random one from
    // the same pool (same category/couple sub-level, still excluding
    // everything this room has already used) WITHOUT touching
    // round_number — unlike advanceRoomRound, this stays on the same
    // round. Capped at 1/round via question_skipped_round (see
    // supabase/sql/party_skip_question.sql): a room whose stored value
    // already equals its current round_number has used this round's skip.
    // Every client picks up the new question the same way they already
    // pick up any other question_id change — the `rooms` UPDATE Realtime
    // subscription in lib/supabase.ts's subscribeToRoom, which party.tsx's
    // [room?.question_id] effect re-fetches off of — no separate broadcast
    // needed.
    case "skip_question": {
      const { room_id } = payload;

      const { data: room } = await supabase
        .from("rooms")
        .select("host_id, question_id, round_number, phase, mode, category, used_question_ids, question_skipped_round")
        .eq("id", room_id)
        .single();

      if (!room || !isRoomHost(room.host_id, user)) {
        return new Response("Forbidden", { status: 403, headers: corsHeaders });
      }
      if (room.phase !== "playing") {
        return new Response(JSON.stringify({ error: "Round not in progress" }), {
          status: 409,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (room.question_skipped_round === room.round_number) {
        return new Response(JSON.stringify({ error: "Already skipped this round" }), {
          status: 409,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      // room.phase alone can't tell style/answering apart from voting —
      // it stays 'playing' for the whole round on the server; pacing
      // through style -> answering -> voting is purely client-local, each
      // player at their own speed. Whether ANYONE has already submitted
      // an answer for the current question is the real signal: if they
      // have, swapping question_id out from under them would orphan that
      // answer (voting fetches by room_id + question_id — see
      // answersApi.getForQuestion in lib/supabase.ts) and could silently
      // empty the voting screen for whoever already submitted.
      const { count: answerCount } = await supabase
        .from("answers")
        .select("id", { count: "exact", head: true })
        .eq("room_id", room_id)
        .eq("question_id", room.question_id);
      if ((answerCount ?? 0) > 0) {
        return new Response(JSON.stringify({ error: "Someone already answered this question" }), {
          status: 409,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const usedIds: string[] = room.used_question_ids ?? [];
      const rpcParams: { exclude_ids: string[]; p_category?: string; p_sub_level?: number } = { exclude_ids: usedIds };
      if (room.mode === "couple") {
        rpcParams.p_category = coupleCategoryForRound(room.round_number);
        rpcParams.p_sub_level = coupleSubLevelForRound(room.round_number);
      } else if (room.category) rpcParams.p_category = room.category;

      const altQuestions = await fetchRandomQuestion(supabase, rpcParams);
      const altQ = altQuestions?.[0] ?? null;
      if (!altQ) {
        return new Response(JSON.stringify({ error: "No alternate question available" }), {
          status: 409,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { data: updated, error } = await supabase
        .from("rooms")
        .update({
          question_id: altQ.id,
          used_question_ids: [...usedIds, altQ.id],
          question_skipped_round: room.round_number,
        })
        .eq("id", room_id)
        .select()
        .single();

      if (error) {
        return new Response(JSON.stringify({ error }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      return new Response(JSON.stringify({ room: updated }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ── END ROOM (host only) ────────────────────────────────
    // The host's own "leave" (party.tsx's handleLeave) fires this before
    // its local cleanup — previously that cleanup was 100% client-local
    // (unsubscribe + clear local state), so ending a room server-side
    // never happened at all: rooms.phase never changed, no Realtime event
    // fired, and every other participant was left in the room
    // indefinitely with no signal anything happened. phase='closed' is
    // distinct from the natural 'ended' (a genuinely completed round) so
    // the client can react with a plain "room closed" message instead of
    // trying to reveal a round result that may not exist (see the new
    // rooms_phase_check value in room_force_end.sql and party.tsx's
    // room.phase === 'closed' effect).
    case "end_room": {
      const { room_id } = payload;

      const { data: room } = await supabase
        .from("rooms")
        .select("host_id, phase, is_active")
        .eq("id", room_id)
        .single();

      if (!room || !isRoomHost(room.host_id, user)) {
        return new Response("Forbidden", { status: 403, headers: corsHeaders });
      }
      // Already terminal one way or another — nothing to do, and no error
      // worth surfacing (the host is leaving either way).
      if (!room.is_active || room.phase === "ended" || room.phase === "closed") {
        return new Response(JSON.stringify({ room: null }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { data: updated, error } = await supabase
        .from("rooms")
        .update({
          is_active: false,
          phase: "closed",
        })
        .eq("id", room_id)
        .select()
        .single();

      if (error) {
        return new Response(JSON.stringify({ error }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      return new Response(JSON.stringify({ room: updated }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ── CLOSE VOTING (host only) ───────────────────────────
    case "close_round": {
      const { room_id } = payload;

      // Verify host — a cheap, non-mutating check, done before the claim
      // below so a non-host caller never flips the room's phase at all
      // (an atomic claim scoped only to `id` with no host check would let
      // any authenticated caller grief someone else's room by winning the
      // claim and stranding it in 'scoring').
      const { data: hostCheck } = await supabase
        .from("rooms")
        .select("host_id, mode")
        .eq("id", room_id)
        .single();

      // Couple rooms have no real host hierarchy for "advance the round" —
      // either partner can call this once both have answered, so a
      // logged-in participant check stands in for the host-only gate every
      // other mode uses (isRoomHost — real host_id match).
      if (hostCheck?.mode === "couple") {
        if (!user) {
          return new Response("Forbidden", { status: 403, headers: corsHeaders });
        }
        const { data: participantCheck } = await supabase
          .from("room_participants")
          .select("id")
          .eq("room_id", room_id)
          .eq("user_id", user.id)
          .maybeSingle();
        if (!participantCheck) {
          return new Response("Forbidden", { status: 403, headers: corsHeaders });
        }
      } else if (!hostCheck || !isRoomHost(hostCheck.host_id, user)) {
        return new Response("Forbidden", { status: 403, headers: corsHeaders });
      }

      // ── Atomic claim — the very first write, before anything else ──
      // close_round previously had no re-entry guard: the client's
      // auto-close effect (fires once every participant has voted) and
      // the host's manual "end voting" tap could both invoke this
      // concurrently — React's `busy` state update is async and can't
      // reliably prevent that. A loser used to still run the full
      // vote-count/winner query before discovering it lost, occasionally
      // producing a *different* winners/isTie than the winning call (a
      // vote landing in between the two), so one client would see
      // "winner" and another "tie" for the same round. This claim is a
      // single atomic UPDATE...WHERE phase='playing' — only one caller
      // can ever flip it to 'scoring'; every other concurrent caller
      // (including the client-side auto-close effect, now removed in
      // party.tsx, and any leftover double-tap) gets 0 rows back and
      // bails out immediately, before touching answers/users/
      // room_participants at all.
      const { data: claimedRoom } = await supabase
        .from("rooms")
        .update({ phase: "scoring" })
        .eq("id", room_id)
        .eq("phase", "playing")
        .select("id, question_id, round_number, total_rounds, used_question_ids, mode, category")
        .single();

      if (!claimedRoom) {
        console.log("[close_round] already closed — no row claimed", { room_id });
        return new Response(
          JSON.stringify({ already_closed: true }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      const room = claimedRoom;

      // ── Couple mode: no voting, no winner — just advance ──────────
      // "Both answered, then compare" has nothing for this function to
      // decide; the reveal itself (side-by-side answers, each partner's
      // agree/disagree vote) is handled client-side against
      // public.couple_agreements directly, not through room-actions — see
      // supabase/sql/couple_agreements.sql. This is purely the "we're both
      // ready, move on" step.
      if (room.mode === "couple") {
        const { isLastRound } = await advanceRoomRound(supabase, room);
        const { data: freshRoom } = await supabase.from("rooms").select("*").eq("id", room_id).single();
        console.log("[close_round] couple mode — advanced without voting", {
          room_id, round_number: room.round_number, isLastRound,
        });
        return new Response(
          JSON.stringify({ is_couple: true, is_tie: false, game_over: isLastRound, room: freshRoom }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Find winner(s) — every answer tied for the most votes, not just
      // whichever row `.limit(1).single()` happened to return first. That
      // was the previous bug: a 2-way (or more) tie silently declared an
      // arbitrary "winner" instead of being recognized as a tie at all.
      const { data: initialAnswers } = await supabase
        .from("answers")
        .select("id, user_id, vote_count")
        .eq("room_id", room_id)
        .eq("question_id", room.question_id)
        .order("vote_count", { ascending: false });

      let roundAnswers = initialAnswers ?? [];
      let maxVotes = roundAnswers[0]?.vote_count ?? 0;

      // Debugging safeguard for "host ends voting the instant they
      // themselves vote": if literally nothing has a vote yet even though
      // answers exist, a vote this client (or the other player's) just
      // cast may still be in flight to the DB. Re-query once after a
      // short wait rather than declaring "no winner" on a snapshot that's
      // still settling. NOTE: this is unrelated to the tie-vs-winner
      // disagreement bug — that one was a double-execution issue, already
      // ruled out by this point by the 'scoring' claim above — but it's a
      // real, separate edge case worth guarding regardless.
      if (maxVotes === 0 && roundAnswers.length > 0) {
        console.log("[close_round] maxVotes=0 with answers present — re-querying after 500ms", {
          room_id, round_number: room.round_number, answerCount: roundAnswers.length,
        });
        await new Promise((resolve) => setTimeout(resolve, 500));
        const { data: recheck } = await supabase
          .from("answers")
          .select("id, user_id, vote_count")
          .eq("room_id", room_id)
          .eq("question_id", room.question_id)
          .order("vote_count", { ascending: false });
        roundAnswers = recheck ?? roundAnswers;
        maxVotes = roundAnswers[0]?.vote_count ?? 0;
      }

      const winners = maxVotes > 0 ? roundAnswers.filter((a) => a.vote_count === maxVotes) : [];
      const isTie = winners.length > 1;
      // Sole winner gets the full 100 XP (combo-multiplied — see below); a
      // tie splits a flat, non-multiplied 50 XP each (matches the "+50 XP
      // alle" tie toast in the client's results reveal) — each tied player
      // is still credited a full win on total_wins, but a tie never counts
      // as a combo win (see supabase/sql/combo_system.sql).
      const xpPerWinner = isTie ? 50 : 100;
      // Only a genuine sole winner extends the combo streak.
      const soleWinnerId = winners.length === 1 ? winners[0].id : null;

      console.log("[close_round] vote snapshot before deciding winner(s)", {
        room_id,
        round_number: room.round_number,
        voteCounts: roundAnswers.map((a) => ({ id: a.id, vote_count: a.vote_count })),
        maxVotes,
        winnerCount: winners.length,
        isTie,
      });

      // Combo streak: reset win_streak for every registered participant
      // who did NOT solely win this round — covers genuine losers and, on
      // a tie, the tied "winners" too (a tie is never a combo win). Done
      // as its own pass over roundAnswers (not just `winners`) so it also
      // covers the "nobody voted, maxVotes=0" case where winners is empty.
      for (const a of roundAnswers) {
        if (!a.user_id || a.id === soleWinnerId) continue;
        await supabase.from("users").update({ win_streak: 0 }).eq("id", a.user_id);
      }

      // A tie (winners.length > 1) is resolved right here, same as a sole
      // winner: xpPerWinner is already 50 (flat, non-combo, split evenly)
      // for that case, and the winner-award loop below is fully generic
      // over `winners` — no separate hold/accept step needed.

      // Advance round or end game. No extra WHERE guard needed here — the
      // 'scoring' claim above already guarantees this caller is the only
      // one that can be processing this room right now.
      const { isLastRound } = await advanceRoomRound(supabase, room);

      if (winners.length > 0) {
        for (const winner of winners) {
          const isSoleWinner = winner.id === soleWinnerId;
          let xpAward = xpPerWinner;

          if (!winner.user_id) {
            await supabase.from("answers").update({ is_winner: true, xp_earned: xpAward }).eq("id", winner.id);
            // A guest has no account to credit XP to, but they do have a
            // scoreboard row — without this a guest could win every round
            // and still finish with 0 points. Matched by the nickname
            // stored on the answer (answers.guest_name, guest_answers_fix.sql);
            // only when exactly one guest row carries it, so two guests who
            // picked the same name never get each other's points. Read
            // separately (not in the vote query above) so a database
            // without that column still closes rounds normally.
            const { data: guestAnswer } = await supabase
              .from("answers")
              .select("guest_name")
              .eq("id", winner.id)
              .maybeSingle();
            const guestName = typeof guestAnswer?.guest_name === "string" ? guestAnswer.guest_name.trim() : "";
            if (guestName) {
              const { data: guestRows } = await supabase
                .from("room_participants")
                .select("id, score")
                .eq("room_id", room_id)
                .is("user_id", null)
                .eq("guest_name", guestName)
                .limit(2);
              if (guestRows?.length === 1) {
                await supabase
                  .from("room_participants")
                  .update({ score: (guestRows[0].score ?? 0) + xpAward })
                  .eq("id", guestRows[0].id);
              }
            }
            continue;
          }

          // award_xp was dropped (see supabase/sql/security_fix_xp_votes.sql
          // — it let any client credit arbitrary XP to an arbitrary user).
          // This runs under the service role already, so xp/level are
          // updated directly here instead, using the same level_thresholds
          // lookup award_xp used to keep solo and party level math in sync.
          const { data: winnerUser } = await supabase
            .from("users")
            .select("xp, total_wins, win_streak")
            .eq("id", winner.user_id)
            .single();
          let newStreak = 0;
          if (winnerUser) {
            if (isSoleWinner) {
              // Same combo curve as award_xp_event in supabase/sql/combo_system.sql:
              // 2 wins in a row -> 1.5x, 3+ -> 2x.
              newStreak = (winnerUser.win_streak ?? 0) + 1;
              const comboMultiplier = newStreak >= 3 ? 2 : newStreak >= 2 ? 1.5 : 1;
              xpAward = Math.round(xpPerWinner * comboMultiplier);
            }

            const newXp = (winnerUser.xp ?? 0) + xpAward;
            const { data: levelRow } = await supabase
              .from("level_thresholds")
              .select("level")
              .lte("xp_required", newXp)
              .order("xp_required", { ascending: false })
              .limit(1)
              .maybeSingle();

            await supabase
              .from("users")
              .update({
                xp: newXp,
                level: levelRow?.level ?? 1,
                total_wins: (winnerUser.total_wins ?? 0) + 1,
                win_streak: isSoleWinner ? newStreak : 0,
              })
              .eq("id", winner.user_id);

            // Mirrors what award_xp_event (supabase/sql/leaderboard.sql)
            // logs for Home/Solo wins — without this, Party wins never
            // showed up in the friends leaderboard's weekly XP sum, since
            // this whole branch already bypasses award_xp_event entirely
            // and writes users.xp/level directly. Not error-checked, same
            // as every other write in this loop — best-effort, never
            // worth failing the round-close response over.
            await supabase.from("xp_events").insert({
              user_id: winner.user_id,
              amount: xpAward,
              created_at: new Date().toISOString(),
            });
          }

          await supabase.from("answers").update({ is_winner: true, xp_earned: xpAward }).eq("id", winner.id);

          const { data: winnerParticipant } = await supabase
            .from("room_participants")
            .select("score")
            .eq("room_id", room_id)
            .eq("user_id", winner.user_id)
            .single();
          if (winnerParticipant) {
            await supabase
              .from("room_participants")
              .update({ score: (winnerParticipant.score ?? 0) + xpAward })
              .eq("room_id", room_id)
              .eq("user_id", winner.user_id);
          }
        }
      }

      console.log("[close_round] claimed the round — returning decided result", {
        room_id, round_number: room.round_number, winnerCount: winners.length, isTie, isLastRound,
      });

      return new Response(
        JSON.stringify({ winners, is_tie: isTie, game_over: isLastRound }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // ── SET ROOM TIMER (host only, lobby only) ─────────────
    // The lobby's "Mit Zeitdruck" switch: null = entspannt (no answering
    // countdown — the default), or seconds per answer. Lobby only, so
    // nobody's running round ever changes pace mid-question. Needs
    // rooms.timer_seconds (supabase/sql/party_rescue.sql) — without it this
    // answers 409 timer_unavailable and the app keeps the room relaxed.
    case "set_room_timer": {
      const { room_id, timer_seconds } = payload;

      const { data: room } = await supabase
        .from("rooms")
        .select("host_id, phase")
        .eq("id", room_id)
        .maybeSingle();

      if (!room || !isRoomHost(room.host_id, user)) {
        return new Response("Forbidden", { status: 403, headers: corsHeaders });
      }
      if (room.phase !== "lobby") {
        return json({ error: "Game already started" }, 409);
      }
      const value = timer_seconds === null ? null : normalizeTimerSeconds(timer_seconds);
      if (timer_seconds !== null && value === null) {
        return json({ error: "Invalid timer_seconds (15–180 or null)" }, 400);
      }

      const { data: updated, error } = await supabase
        .from("rooms")
        .update({ timer_seconds: value })
        .eq("id", room_id)
        .eq("phase", "lobby")
        .select()
        .maybeSingle();
      if (error) {
        console.error("[set_room_timer] update failed:", error);
        return json({ error: "Timer not available", reason: "timer_unavailable" }, 409);
      }
      if (!updated) {
        return json({ error: "Game already started" }, 409);
      }
      return json({ room: updated });
    }

    // ── CLAIM HOST (any signed-in participant) ─────────────
    // "Spielleitung übernehmen": the fix for a room that hangs because its
    // host is gone (app killed, phone locked, walked off) — every
    // host-only step (close a phase, Continue, skip) waits on them, and no
    // existing override could help because the host is the one missing
    // (MULTIPLAYER_EDGE_CASES.md #4/#5). Allowed only when the host's app
    // has stopped checking in (room_presence, party_rescue.sql) for
    // HOST_GONE_AFTER_SECONDS (lobby: HOST_GONE_IN_LOBBY_AFTER_SECONDS),
    // and only for a player whose own app is checking in right now. A host
    // with no check-in row at all (an app version without the heartbeat)
    // is never taken over — unknown is not gone. The swap itself is
    // atomic on the old host_id, so two players tapping at once can't both
    // win. The SQL RPCs that check rooms.host_id (close_guessing_round,
    // close_impostor_round, …) follow the new host automatically.
    case "claim_host": {
      const { room_id } = payload;

      const { data: room } = await supabase
        .from("rooms")
        .select("id, host_id, phase, is_active")
        .eq("id", room_id)
        .maybeSingle();
      if (!room) {
        return json({ error: "Room not found or expired" }, 404);
      }
      if (!room.is_active || room.phase === "ended" || room.phase === "closed") {
        return json({ error: "Room is over", reason: "room_over" }, 409);
      }
      if (room.host_id === user!.id) {
        return json({ room, already_host: true });
      }

      const { data: me } = await supabase
        .from("room_participants")
        .select("id")
        .eq("room_id", room_id)
        .eq("user_id", user!.id)
        .limit(1)
        .maybeSingle();
      if (!me) {
        return new Response("Forbidden", { status: 403, headers: corsHeaders });
      }

      const { data: presence, error: presenceError } = await supabase
        .from("room_presence")
        .select("user_id, last_seen_at")
        .eq("room_id", room_id);
      if (presenceError) {
        console.error("[claim_host] room_presence unavailable:", presenceError);
        return json({ error: "Presence not available", reason: "presence_unavailable" }, 409);
      }

      const nowMs = Date.now();
      const silentSeconds = (userId: string | null) => {
        const row = (presence ?? []).find((p: { user_id: string }) => p.user_id === userId);
        if (!row) return null;
        const seenMs = Date.parse(row.last_seen_at);
        return Number.isNaN(seenMs) ? null : Math.max(0, (nowMs - seenMs) / 1000);
      };

      const hostSilent = silentSeconds(room.host_id);
      if (hostSilent === null) {
        return json({ error: "Host status unknown", reason: "host_unknown" }, 409);
      }
      const threshold = room.phase === "lobby" ? HOST_GONE_IN_LOBBY_AFTER_SECONDS : HOST_GONE_AFTER_SECONDS;
      if (hostSilent < threshold) {
        return json({ error: "Host is still here", reason: "host_present", wait_seconds: Math.ceil(threshold - hostSilent) }, 409);
      }
      const mySilent = silentSeconds(user!.id);
      if (mySilent === null || mySilent > HOST_GONE_AFTER_SECONDS) {
        return json({ error: "Check in first", reason: "caller_not_present" }, 409);
      }

      const { data: claimed, error: claimError } = await supabase
        .from("rooms")
        .update({ host_id: user!.id })
        .eq("id", room_id)
        .eq("host_id", room.host_id)
        .eq("is_active", true)
        .select()
        .maybeSingle();
      if (claimError) {
        return json({ error: claimError.message ?? "Claim failed" }, 500);
      }
      if (!claimed) {
        return json({ error: "Someone else took over first", reason: "already_claimed" }, 409);
      }
      console.log("[claim_host] host taken over", { room_id, phase: room.phase, host_silent_s: Math.round(hostSilent) });
      return json({ room: claimed });
    }

    // couple_reveal (the old "Das trifft es" single love-tap action) was
    // removed here — replaced by the agree/disagree mechanic, which writes
    // directly to public.couple_agreements from the client (RLS-gated, no
    // edge function involved) and awards its bonus via the
    // couple_agreement_bonus RPC. See supabase/sql/couple_agreements.sql.
    // couple_loves/couple_love_answer are left in the database, unused.

    default:
      return new Response(JSON.stringify({ error: "Unknown action" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
  }
}));
