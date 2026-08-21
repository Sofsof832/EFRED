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

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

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
  if (error) console.error("get_random_question failed:", error);
  if ((data?.length ?? 0) > 0) return data;

  if (params.p_category && !params.p_category.startsWith("couple_")) {
    console.warn("category exhausted, falling back to mixed:", params.p_category);
    const { data: fallbackData, error: fallbackError } = await supabase.rpc("get_random_question", {
      exclude_ids: params.exclude_ids,
    });
    if (fallbackError) console.error("get_random_question fallback failed:", fallbackError);
    return fallbackData ?? [];
  }

  return data ?? [];
}

// Shared by close_round's sole-winner path, resolve_tie_continue, and
// sudden_death's submit stage — every place a round's outcome is finally
// settled (i.e. NOT held at 'tie_pending'/'sudden_death') needs to move
// the room to its next question or end the game identically. Extracted so
// this logic — which determines round_number/question_id for every
// client — exists exactly once instead of drifting across three call
// sites that are each hard to exercise in isolation.
// applied: whether this call's own UPDATE actually matched a row. Every
// existing caller (close_round, resolve_tie_continue, sudden_death's
// submit stage) already holds an exclusive claim on the room at phase
// 'scoring' from its own atomic 'X'->'scoring' transition immediately
// before calling this — the added `.eq("phase", "scoring")` guard below is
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
  fromPhase: string = "scoring"
): Promise<{ isLastRound: boolean; applied: boolean }> {
  const isLastRound = room.round_number >= room.total_rounds;

  if (isLastRound) {
    const { data: updated } = await supabase
      .from("rooms")
      .update({ is_active: false, phase: "ended", sudden_death_deadline: null, sudden_death_eligible_user_ids: null })
      .eq("id", room.id)
      .eq("phase", fromPhase)
      .select("id")
      .maybeSingle();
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

    const { data: updated } = await supabase
      .from("rooms")
      .update({
        round_number: room.round_number + 1,
        question_id: nextQ?.id,
        used_question_ids: nextQ ? [...usedIds, nextQ.id] : usedIds,
        phase: "playing",
        sudden_death_deadline: null,
        sudden_death_eligible_user_ids: null,
      })
      .eq("id", room.id)
      .eq("phase", fromPhase)
      .select("id")
      .maybeSingle();
    return { isLastRound, applied: !!updated };
  }
}

// Authorizes a host-only action (start_game/close_round/
// resolve_tie_continue) for either kind of host:
//   - a real user: room.host_id is set, and the caller's own resolved
//     `user` must match it exactly (unchanged from before this change).
//   - a guest duel host (room.host_id null — see create_room): looked up
//     via the separate room_host_tokens table (never exposed to any
//     client — see supabase/sql/party_guest_hosts.sql for why it's a
//     separate table, not a rooms column) and compared against whatever
//     token this caller's request included. Missing/empty on either side
//     never matches — a room that somehow has no stored token can't be
//     "hosted" by an empty token guess, and a caller sending no token
//     can never match a room that does have one.
async function isRoomHost(
  // deno-lint-ignore no-explicit-any
  supabase: any,
  roomId: string,
  hostId: string | null,
  user: { id: string } | null,
  hostToken?: string
): Promise<boolean> {
  if (hostId) return user?.id === hostId;
  if (!hostToken) return false;
  const { data } = await supabase
    .from("room_host_tokens")
    .select("token")
    .eq("room_id", roomId)
    .maybeSingle();
  return !!data?.token && data.token === hostToken;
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

serve(async (req: Request) => {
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
  // join_room has always been guest-reachable (no account — the client
  // sends the anon key as its bearer token, see lib/supabase.ts
  // rooms.join). Guest room creation is now also allowed, but ONLY for a
  // 2-player duel (payload.mode==='party' && payload.max_players===2) —
  // 2-8er, Big Party, and Couple all still require a resolved user, same
  // as every action not listed here. start_game/close_round/
  // resolve_tie_continue are also let through unauthenticated: a guest
  // duel host has no user_id for the old `host_id === user.id` check to
  // match, so those 3 cases now authorize via isRoomHost() below instead
  // (real host_id match for logged-in hosts, or a room_host_tokens match
  // for a guest-hosted duel) — letting the *request* through here doesn't
  // grant anything by itself; a non-host caller (guest or not) still gets
  // rejected inside the case once isRoomHost() comes back false. Every
  // other action (sudden_death, couple_reveal, etc.) is unaffected and
  // still requires a real user, exactly as before.
  const isGuestDuelCreate = action === "create_room" && payload?.mode === "party" && payload?.max_players === 2;
  const GUEST_HOST_ACTIONS = ["join_room", "start_game", "close_round", "resolve_tie_continue", "advance_round", "skip_question"];
  const jwt = req.headers.get("Authorization")?.replace("Bearer ", "");
  const { data: { user } } = await supabase.auth.getUser(jwt!);
  if (!user && !isGuestDuelCreate && !GUEST_HOST_ACTIONS.includes(action)) {
    return new Response("Unauthorized", { status: 401, headers: corsHeaders });
  }

  // Rate limiting (see supabase/sql/rate_limit.sql) — one fixed-window
  // counter per (user, action) via check_and_increment_rate_limit. Any
  // call with no resolved `user` — join_room, guest duel create_room, and
  // a guest duel host's own start_game/close_round/resolve_tie_continue —
  // is skipped here entirely and goes unmetered; an IP-based fallback for
  // guests is a later TODO, not covered by this per-user counter. Worth
  // noting explicitly: this means guest duel-room creation currently has
  // NO rate limit at all, unlike the 5/hour cap logged-in create_room
  // calls get.
  const RATE_LIMITS: Record<string, { max: number; windowSeconds: number }> = {
    create_room: { max: 5, windowSeconds: 3600 },
    join_room: { max: 20, windowSeconds: 3600 },
    start_game: { max: 10, windowSeconds: 3600 },
    close_round: { max: 50, windowSeconds: 3600 },
    resolve_tie_continue: { max: 50, windowSeconds: 3600 },
    advance_round: { max: 50, windowSeconds: 3600 },
    skip_question: { max: 30, windowSeconds: 3600 },
    sudden_death: { max: 50, windowSeconds: 3600 },
    couple_reveal: { max: 200, windowSeconds: 3600 },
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
      const { tier, mode, total_rounds, is_live_event, creator_handle, max_players, category, start_round, host_guest_name, host_token } = payload;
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

      // Guest duel creation only (see isGuestDuelCreate/the auth gate
      // above — this is the only shape of create_room a null `user` can
      // ever reach). Requires both a nickname (same free-text convention
      // as join_room's guest_name) and a client-generated host_token to
      // register as this room's host below — see isRoomHost() and
      // room_host_tokens for why 2-8er/Big Party/Couple never take this
      // path at all (their !user calls already 401'd before reaching here).
      if (!user) {
        if (!host_guest_name?.trim()) {
          return new Response(JSON.stringify({ error: "host_guest_name is required to create a room without an account" }), {
            status: 400,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        if (!host_token?.trim()) {
          return new Response(JSON.stringify({ error: "host_token is required to create a room without an account" }), {
            status: 400,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
      }
      // Couple mode only — lets the couple jump straight to a later level
      // (Flirt/Näher kommen/Tiefe) instead of always starting at Eisbrecher.
      // Clamped into range so a bad/out-of-range client value can't produce
      // a round_number past total_rounds or land on a partial final level.
      const startRound = isCouple && Number.isInteger(start_round) && start_round >= 1
        ? Math.min(start_round, COUPLE_LEVELS.length * COUPLE_QUESTIONS_PER_LEVEL - COUPLE_QUESTIONS_PER_LEVEL + 1)
        : 1;

      // Party mode's 3 fixed room sizes — see the mode cards on the Party
      // tab's entry screen (app/(tabs)/play/party.tsx: PARTY_ROOM_MODES).
      // Rejected outright rather than clamped: a bad max_players here
      // becomes the room's join-capacity check for its entire lifetime
      // (see the `count >= room.max_players` check in join_room below), so
      // silently coercing a stray value to the nearest valid size would
      // hide a client bug behind a room that quietly enforces a cap nobody
      // asked for.
      const PARTY_MAX_PLAYERS = [2, 8, 100];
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
      // see the notes accompanying this change for why. null for 2er/2-8er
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
          host_id: user?.id ?? null,
          // Guest duel host only (see the !user block above — every other
          // mode/size still requires a real user, so this is null there).
          host_guest_name: user ? null : host_guest_name.trim(),
          question_id: question?.id,
          used_question_ids: question ? [question.id] : [],
          mode,
          tier,
          round_number: startRound,
          // Couple rooms derive their category from round_number instead
          // (see coupleCategoryForRound) — never store an Arena for them.
          category: isCouple ? null : normalizedCategory,
          // 8 couple sub-levels x 3 questions each, unless the caller
          // overrides; 5 for every party room size regardless of
          // max_players — see the votingSeconds/total_rounds comment above.
          total_rounds: total_rounds ?? (isCouple ? COUPLE_LEVELS.length * COUPLE_QUESTIONS_PER_LEVEL : 5),
          max_players: resolvedMaxPlayers,
          voting_seconds: votingSeconds,
          is_live_event: is_live_event ?? false,
          creator_handle: creator_handle ?? null,
        })
        .select()
        .single();

      if (error) {
        return new Response(JSON.stringify({ error }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Guest duel host only — registers this room's host_token (see
      // isRoomHost/room_host_tokens) so start_game/close_round/
      // resolve_tie_continue can authorize this guest later. A failure
      // here would leave a room nobody can ever control (host_id is
      // null and no token exists to match), so unlike the best-effort
      // "auto-join host" insert below, this one is fatal — surfaced as an
      // error rather than silently returning an uncontrollable room.
      if (!user) {
        const { error: tokenError } = await supabase
          .from("room_host_tokens")
          .insert({ room_id: room.id, token: host_token.trim() });
        if (tokenError) {
          console.error("[create_room] room_host_tokens insert failed:", tokenError);
          return new Response(JSON.stringify({ error: "Failed to register room host" }), {
            status: 500,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
      }

      // Auto-join host
      await supabase.from("room_participants").insert({
        room_id: room.id,
        user_id: user?.id ?? null,
        guest_name: user ? null : host_guest_name.trim(),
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
      const { code, guest_name, expected_mode } = payload;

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
      // is the honest version of the same outcome: guest duel creation
      // (`isGuestDuelCreate` above) never covered Couple either, so this
      // makes join_room consistent with create_room instead of the one
      // remaining place a Couple guest could still get partway in.
      if ((room.mode === "whosaidit" || room.mode === "impostor" || room.mode === "guessme" || room.mode === "couple") && !user) {
        return new Response(JSON.stringify({ error: "This mode requires an account" }), {
          status: 403,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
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
      const { room_id, host_token } = payload;

      const { data: room } = await supabase
        .from("rooms")
        .select("host_id, phase, mode, round_number")
        .eq("id", room_id)
        .single();

      if (!room || !(await isRoomHost(supabase, room_id, room.host_id, user, host_token))) {
        return new Response("Forbidden", { status: 403, headers: corsHeaders });
      }
      if (room.phase !== "lobby") {
        return new Response(JSON.stringify({ error: "Game already started" }), {
          status: 409,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      // Min 3 players — can't be enforced at join time (a room always
      // starts at 1 participant), so it lives here instead, mirrored
      // client-side by a disabled Start button + hint (see
      // app/(tabs)/play/whosaidit.tsx).
      if (room.mode === "whosaidit") {
        const { count: participantCount } = await supabase
          .from("room_participants")
          .select("id", { count: "exact", head: true })
          .eq("room_id", room_id);
        if ((participantCount ?? 0) < 3) {
          return new Response(JSON.stringify({ error: "Wer hat das gesagt? needs at least 3 players" }), {
            status: 409,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
      }
      // Min 4 players (below that, deduction is trivial — with 3 players
      // and one impostor, the other two are automatically "the real
      // question" by elimination). Same enforcement point/reasoning as
      // whosaidit's min-3 check above, mirrored client-side by a disabled
      // Start button + hint (see app/(tabs)/play/impostor.tsx).
      if (room.mode === "impostor") {
        const { count: participantCount } = await supabase
          .from("room_participants")
          .select("id", { count: "exact", head: true })
          .eq("room_id", room_id);
        if ((participantCount ?? 0) < 4) {
          return new Response(JSON.stringify({ error: "Der Hochstapler needs at least 4 players" }), {
            status: 409,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        // Round 1's pair + impostor pick, BEFORE the phase flip below —
        // so by the time any client observes phase='playing' via the
        // `rooms` realtime UPDATE, get_my_question already has a row to
        // serve them. See supabase/sql/impostor_mode.sql's
        // deliberate-scope-decision #3 for why this RPC is called from
        // here (service role) rather than by the host's own client.
        const { error: startRoundError } = await supabase.rpc("start_impostor_round", {
          p_room_id: room_id,
          p_round_number: room.round_number,
        });
        if (startRoundError) {
          console.error("[start_game] start_impostor_round failed:", startRoundError);
          return new Response(JSON.stringify({ error: "Failed to prepare the first round" }), {
            status: 500,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
      }
      // Min 3 players (target + 2 guessers — below that there's nobody
      // left to predict). Same enforcement point/reasoning as whosaidit's
      // and impostor's checks above, mirrored client-side by a disabled
      // Start button + hint (see app/(tabs)/play/guessme.tsx).
      if (room.mode === "guessme") {
        const { count: participantCount } = await supabase
          .from("room_participants")
          .select("id", { count: "exact", head: true })
          .eq("room_id", room_id);
        if ((participantCount ?? 0) < 3) {
          return new Response(JSON.stringify({ error: "Errate meine Antwort needs at least 3 players" }), {
            status: 409,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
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
          return new Response(JSON.stringify({ error: "Failed to prepare the first round" }), {
            status: 500,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
      }

      const { data: updated, error } = await supabase
        .from("rooms")
        .update({ phase: "playing" })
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
      const { room_id, host_token } = payload;

      const { data: room } = await supabase
        .from("rooms")
        .select("host_id, mode, phase, round_number, total_rounds, used_question_ids, category")
        .eq("id", room_id)
        .single();

      if (!room || !(await isRoomHost(supabase, room_id, room.host_id, user, host_token))) {
        return new Response("Forbidden", { status: 403, headers: corsHeaders });
      }

      // whosaidit defers picking the next round's question to THIS
      // "Continue" tap rather than to close_guessing_round (a plpgsql RPC,
      // which can't reach fetchRandomQuestion's thin-Arena fallback) — see
      // supabase/sql/whosaidit_mode.sql's header comment. Every other mode
      // already advanced round_number/question_id earlier (close_round/
      // resolve_tie_continue/sudden_death), so for them this stays exactly
      // what it always was: a bare round_advanced_at stamp.
      if (room.mode === "whosaidit" && room.phase === "scoring") {
        const { applied } = await advanceRoomRound(supabase, room);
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
          const { data: claimed } = await supabase
            .from("rooms")
            .update({ round_number: nextRound, phase: "playing" })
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
            return new Response(JSON.stringify({ error: "Failed to prepare the next round" }), {
              status: 500,
              headers: { ...corsHeaders, "Content-Type": "application/json" },
            });
          }
        }
        const { applied } = await advanceRoomRound(supabase, room);
        if (!applied) {
          // Another concurrent "Continue" tap already advanced this round.
          return new Response(JSON.stringify({ already_closed: true }), {
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
      }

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
      const { room_id, host_token } = payload;

      const { data: room } = await supabase
        .from("rooms")
        .select("host_id, mode, phase")
        .eq("id", room_id)
        .single();

      if (!room || !(await isRoomHost(supabase, room_id, room.host_id, user, host_token))) {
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
      const { room_id, host_token } = payload;

      const { data: room } = await supabase
        .from("rooms")
        .select("host_id, mode, phase")
        .eq("id", room_id)
        .single();

      if (!room || !(await isRoomHost(supabase, room_id, room.host_id, user, host_token))) {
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
      const { room_id, host_token } = payload;

      const { data: room } = await supabase
        .from("rooms")
        .select("host_id, mode, phase")
        .eq("id", room_id)
        .single();

      if (!room || !(await isRoomHost(supabase, room_id, room.host_id, user, host_token))) {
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
      const { room_id, host_token } = payload;

      const { data: room } = await supabase
        .from("rooms")
        .select("host_id, mode, phase, round_number, total_rounds, used_question_ids, category")
        .eq("id", room_id)
        .single();

      if (!room || !(await isRoomHost(supabase, room_id, room.host_id, user, host_token))) {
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
          return new Response(JSON.stringify({ error: "Failed to prepare the next round" }), {
            status: 500,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
      }

      const { applied } = await advanceRoomRound(supabase, room, "playing");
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
      const { room_id, host_token } = payload;

      const { data: room } = await supabase
        .from("rooms")
        .select("host_id, question_id, round_number, phase, mode, category, used_question_ids, question_skipped_round")
        .eq("id", room_id)
        .single();

      if (!room || !(await isRoomHost(supabase, room_id, room.host_id, user, host_token))) {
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
      const { room_id, host_token } = payload;

      const { data: room } = await supabase
        .from("rooms")
        .select("host_id, phase, is_active")
        .eq("id", room_id)
        .single();

      if (!room || !(await isRoomHost(supabase, room_id, room.host_id, user, host_token))) {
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
          sudden_death_deadline: null,
          sudden_death_eligible_user_ids: null,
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
      const { room_id, host_token } = payload;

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
      // either partner can call this once both have answered. Couple mode
      // stays login-required (unlike duel), so a guest (`!user`) is
      // rejected outright here rather than reaching the `user!.id` lookup
      // below with a null user. Every other mode keeps the host-only gate
      // (isRoomHost — real host_id match, or a guest duel host's
      // room_host_tokens match).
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
      } else if (!hostCheck || !(await isRoomHost(supabase, room_id, hostCheck.host_id, user, host_token))) {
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
      // decide; the reveal itself (side-by-side answers, optional mutual
      // "Das trifft es" tap) is handled entirely by the couple_reveal
      // action below. This is purely the "we're both ready, move on" step.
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
      // Safe to run immediately even for a tie we're about to hold open
      // below — resetting to 0 is monotonic; if Sudden Death later
      // produces a winner, their streak just starts fresh at 1 (the tie
      // already broke whatever streak they had coming in).
      for (const a of roundAnswers) {
        if (!a.user_id || a.id === soleWinnerId) continue;
        await supabase.from("users").update({ win_streak: 0 }).eq("id", a.user_id);
      }

      // ── Tie: hold instead of resolving ──────────────────────
      // "Same question stays" for Sudden Death means close_round can no
      // longer unconditionally advance round_number/question_id on a tie —
      // it holds the room at 'tie_pending' (still the tied question, still
      // this round_number) and defers both the award AND the round-advance
      // to whichever the host picks next: resolve_tie_continue (accept the
      // tie, same 50-XP-each behavior this branch used to run inline) or
      // sudden_death (stage='start'). No XP is awarded and no answer is
      // marked is_winner here — either follow-up action does that, exactly
      // once, so a tie can never be double-paid.
      if (isTie) {
        await supabase.from("rooms").update({ phase: "tie_pending" }).eq("id", room_id);
        console.log("[close_round] tie — holding at tie_pending, not advancing", {
          room_id, round_number: room.round_number, winnerCount: winners.length,
        });
        return new Response(
          JSON.stringify({ winners, is_tie: true, game_over: false }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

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

    // ── ACCEPT TIE (host only) ─────────────────────────────
    // The host's alternative to sudden_death after a close_round tie:
    // award the flat, non-combo 50 XP each (win_streak was already reset
    // to 0 for these players back in close_round) and advance the round,
    // exactly what close_round used to do inline on a tie before Sudden
    // Death required holding it open instead. Also accepts phase =
    // 'sudden_death' as a host-triggered escape hatch — if nobody submits
    // during the 15s blitz, there's no server-side timer to auto-resolve
    // it, so the host falling back to "just accept the tie" is what
    // prevents the room getting stuck forever.
    case "resolve_tie_continue": {
      const { room_id, host_token } = payload;

      const { data: hostCheck } = await supabase
        .from("rooms")
        .select("host_id")
        .eq("id", room_id)
        .single();
      if (!hostCheck || !(await isRoomHost(supabase, room_id, hostCheck.host_id, user, host_token))) {
        return new Response("Forbidden", { status: 403, headers: corsHeaders });
      }

      const { data: claimedRoom } = await supabase
        .from("rooms")
        .update({ phase: "scoring" })
        .eq("id", room_id)
        .in("phase", ["tie_pending", "sudden_death"])
        .select("id, question_id, round_number, total_rounds, used_question_ids, category")
        .single();

      if (!claimedRoom) {
        return new Response(
          JSON.stringify({ already_closed: true }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      const room = claimedRoom;

      const { data: tiedAnswers } = await supabase
        .from("answers")
        .select("id, user_id, vote_count")
        .eq("room_id", room_id)
        .eq("question_id", room.question_id)
        .order("vote_count", { ascending: false });

      const rows = tiedAnswers ?? [];
      const maxVotes = rows[0]?.vote_count ?? 0;
      const winners = maxVotes > 0 ? rows.filter((a) => a.vote_count === maxVotes) : [];

      if (winners.length > 0) {
        await supabase.from("answers").update({ is_winner: true, xp_earned: 50 }).in("id", winners.map((w) => w.id));

        for (const winner of winners) {
          if (!winner.user_id) continue;

          const { data: winnerUser } = await supabase
            .from("users")
            .select("xp, total_wins")
            .eq("id", winner.user_id)
            .single();
          if (winnerUser) {
            const newXp = (winnerUser.xp ?? 0) + 50;
            const { data: levelRow } = await supabase
              .from("level_thresholds")
              .select("level")
              .lte("xp_required", newXp)
              .order("xp_required", { ascending: false })
              .limit(1)
              .maybeSingle();

            await supabase
              .from("users")
              .update({ xp: newXp, level: levelRow?.level ?? 1, total_wins: (winnerUser.total_wins ?? 0) + 1 })
              .eq("id", winner.user_id);
          }

          const { data: winnerParticipant } = await supabase
            .from("room_participants")
            .select("score")
            .eq("room_id", room_id)
            .eq("user_id", winner.user_id)
            .single();
          if (winnerParticipant) {
            await supabase
              .from("room_participants")
              .update({ score: (winnerParticipant.score ?? 0) + 50 })
              .eq("room_id", room_id)
              .eq("user_id", winner.user_id);
          }
        }
      }

      const { isLastRound } = await advanceRoomRound(supabase, room);
      // Returned so the host's own client can update its local room state
      // immediately instead of waiting on the realtime echo (see
      // hostAppliedRoundEndRef in party.tsx) — same reasoning as why
      // close_round's direct response, not realtime, drives the host.
      const { data: freshRoom } = await supabase.from("rooms").select("*").eq("id", room_id).single();

      return new Response(
        JSON.stringify({ winners, is_tie: true, game_over: isLastRound, room: freshRoom }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // ── SUDDEN DEATH ────────────────────────────────────────
    // Two stages, one action (payload.stage), mirroring how close_round's
    // atomic claim works: 'start' (host only) moves the room from
    // 'tie_pending' into a 15s blitz on the SAME question; 'submit' is
    // called by a tied player right after they've posted a normal answer
    // row (via the existing answers.submit path) — first eligible,
    // in-window submitter to reach this wins outright, no voting.
    case "sudden_death": {
      const { room_id, stage, answer_id } = payload;

      if (stage === "start") {
        const { data: hostCheck } = await supabase
          .from("rooms")
          .select("host_id")
          .eq("id", room_id)
          .single();
        if (hostCheck?.host_id !== user!.id) {
          return new Response("Forbidden", { status: 403, headers: corsHeaders });
        }

        const { data: claimedRoom } = await supabase
          .from("rooms")
          .update({ phase: "sudden_death", sudden_death_deadline: new Date(Date.now() + 15000).toISOString() })
          .eq("id", room_id)
          .eq("phase", "tie_pending")
          .select("id, question_id")
          .single();

        if (!claimedRoom) {
          return new Response(
            JSON.stringify({ already_closed: true }),
            { headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }

        // Eligible = whoever was actually tied for the win — recomputed
        // fresh rather than trusting a client-supplied list. Written in a
        // second, uncontested update (this call already holds the
        // exclusive 'tie_pending'->'sudden_death' claim, so nothing else
        // can be racing this room right now).
        const { data: tiedAnswers } = await supabase
          .from("answers")
          .select("user_id, vote_count")
          .eq("room_id", room_id)
          .eq("question_id", claimedRoom.question_id);
        const rows = tiedAnswers ?? [];
        const maxVotes = rows.length ? Math.max(...rows.map((a) => a.vote_count ?? 0)) : 0;
        const eligibleIds = rows
          .filter((a) => a.vote_count === maxVotes && a.user_id)
          .map((a) => a.user_id as string);

        const { data: room } = await supabase
          .from("rooms")
          .update({ sudden_death_eligible_user_ids: eligibleIds })
          .eq("id", room_id)
          .select()
          .single();

        return new Response(
          JSON.stringify({ room }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      if (stage === "submit") {
        // Cheap pre-check BEFORE the atomic claim — deliberately, so an
        // ineligible or too-late caller never consumes the claim and
        // strands a genuine, in-window tied player out of winning. Only a
        // caller that passes every check here attempts the claim below.
        const { data: room } = await supabase
          .from("rooms")
          .select("phase, question_id, round_number, total_rounds, used_question_ids, sudden_death_deadline, sudden_death_eligible_user_ids")
          .eq("id", room_id)
          .single();

        if (!room || room.phase !== "sudden_death") {
          return new Response(JSON.stringify({ error: "Not in sudden death" }), {
            status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        if (!(room.sudden_death_eligible_user_ids ?? []).includes(user!.id)) {
          return new Response("Forbidden", { status: 403, headers: corsHeaders });
        }
        if (!room.sudden_death_deadline || Date.now() > new Date(room.sudden_death_deadline).getTime()) {
          return new Response(JSON.stringify({ error: "Sudden death window has closed" }), {
            status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }

        // The submitted answer must be real, this player's own, and for
        // this exact question/room — never trust answer_id alone.
        const { data: answerRow } = await supabase
          .from("answers")
          .select("id, user_id, text, style, vote_count")
          .eq("id", answer_id)
          .eq("user_id", user!.id)
          .eq("question_id", room.question_id)
          .eq("room_id", room_id)
          .single();
        if (!answerRow) {
          return new Response(JSON.stringify({ error: "Invalid answer" }), {
            status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }

        // ── Atomic claim — same idiom as close_round's 'playing'->'scoring'.
        // Only the first eligible, in-window, valid-answer caller to reach
        // this line ever wins it; every later one gets 0 rows back.
        const { data: claimedRoom } = await supabase
          .from("rooms")
          .update({ phase: "scoring" })
          .eq("id", room_id)
          .eq("phase", "sudden_death")
          .select("id, question_id, round_number, total_rounds, used_question_ids, category")
          .single();

        if (!claimedRoom) {
          return new Response(
            JSON.stringify({ already_closed: true }),
            { headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }

        await supabase.from("answers").update({ is_winner: true, xp_earned: 100 }).eq("id", answerRow.id);

        // Fresh sudden-death win always starts a new streak at 1 (1x) —
        // win_streak was already reset to 0 for this player back when the
        // original round tied, so there's nothing to multiply yet.
        const { data: winnerUser } = await supabase
          .from("users")
          .select("xp, total_wins, win_streak")
          .eq("id", user!.id)
          .single();
        let xpAward = 100;
        if (winnerUser) {
          const newStreak = (winnerUser.win_streak ?? 0) + 1;
          const comboMultiplier = newStreak >= 3 ? 2 : newStreak >= 2 ? 1.5 : 1;
          xpAward = Math.round(100 * comboMultiplier);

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
              win_streak: newStreak,
            })
            .eq("id", user!.id);

          await supabase.from("answers").update({ xp_earned: xpAward }).eq("id", answerRow.id);
        }

        const { data: winnerParticipant } = await supabase
          .from("room_participants")
          .select("score")
          .eq("room_id", room_id)
          .eq("user_id", user!.id)
          .single();
        if (winnerParticipant) {
          await supabase
            .from("room_participants")
            .update({ score: (winnerParticipant.score ?? 0) + xpAward })
            .eq("room_id", room_id)
            .eq("user_id", user!.id);
        }

        const { isLastRound } = await advanceRoomRound(supabase, claimedRoom);

        return new Response(
          JSON.stringify({
            winners: [{ id: answerRow.id, user_id: user!.id, vote_count: answerRow.vote_count ?? 0 }],
            is_tie: false,
            game_over: isLastRound,
            sudden_death: true,
          }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      return new Response(JSON.stringify({ error: "Unknown sudden_death stage" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ── COUPLE MODE: "Das trifft es" mutual-love tap ───────────
    // Either partner taps this on the OTHER partner's answer (the client
    // never shows this button on your own answer). Awarding is handled by
    // couple_love_answer's atomic array-append + RETURNING — see
    // supabase/sql/couple_mode.sql for why a naive read-then-write here
    // would double-award on two near-simultaneous taps.
    case "couple_reveal": {
      const { room_id, answer_id } = payload;

      const { data: answerRow } = await supabase
        .from("answers")
        .select("id, room_id, question_id, user_id")
        .eq("id", answer_id)
        .eq("room_id", room_id)
        .single();

      if (!answerRow) {
        return new Response(JSON.stringify({ error: "Invalid answer" }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (answerRow.user_id === user!.id) {
        return new Response(JSON.stringify({ error: "Can't love your own answer" }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { data: room } = await supabase.from("rooms").select("mode").eq("id", room_id).single();
      if (room?.mode !== "couple") {
        return new Response(JSON.stringify({ error: "Not a couple room" }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { data: loveResult, error: loveError } = await supabase.rpc("couple_love_answer", {
        p_room_id: room_id,
        p_question_id: answerRow.question_id,
        p_user_id: user!.id,
      });
      if (loveError) {
        return new Response(JSON.stringify({ error: loveError.message }), {
          status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const justCompleted = !!loveResult?.[0]?.just_completed;

      if (justCompleted) {
        // Both partners loved each other's answer this question — flat
        // +15 XP each, registered users only (a guest partner has no
        // users row to credit; still counts as a match visually for both).
        const { data: participants } = await supabase
          .from("room_participants")
          .select("user_id")
          .eq("room_id", room_id);

        for (const p of participants ?? []) {
          if (!p.user_id) continue;
          const { data: partnerUser } = await supabase
            .from("users")
            .select("xp")
            .eq("id", p.user_id)
            .single();
          if (!partnerUser) continue;

          const newXp = (partnerUser.xp ?? 0) + 15;
          const { data: levelRow } = await supabase
            .from("level_thresholds")
            .select("level")
            .lte("xp_required", newXp)
            .order("xp_required", { ascending: false })
            .limit(1)
            .maybeSingle();

          await supabase
            .from("users")
            .update({ xp: newXp, level: levelRow?.level ?? 1 })
            .eq("id", p.user_id);
        }
      }

      return new Response(
        JSON.stringify({ matched: justCompleted }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    default:
      return new Response(JSON.stringify({ error: "Unknown action" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
  }
});
