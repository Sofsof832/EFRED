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
  // join_room is the only action a guest (no account — the client sends
  // the anon key as its bearer token, see lib/supabase.ts rooms.join) may
  // call; every other action still requires a resolved user, same as
  // before. Guests can join and then answer/vote (those go straight
  // through Postgres RLS with user_id null, not through this function),
  // but can never create a room or start/close a round — those cases
  // below all still key off `user`, which join_room is the only one that
  // tolerates being null.
  const jwt = req.headers.get("Authorization")?.replace("Bearer ", "");
  const { data: { user } } = await supabase.auth.getUser(jwt!);
  if (!user && action !== "join_room") {
    return new Response("Unauthorized", { status: 401, headers: corsHeaders });
  }

  // Rate limiting (see supabase/sql/rate_limit.sql) — one fixed-window
  // counter per (user, action) via check_and_increment_rate_limit, which
  // the auth gate above already guarantees `user` is non-null for except
  // join_room. Guest join_room calls (no account yet) are skipped here —
  // an IP-based fallback for guests is a later TODO, not covered by this
  // per-user counter.
  const RATE_LIMITS: Record<string, { max: number; windowSeconds: number }> = {
    create_room: { max: 5, windowSeconds: 3600 },
    join_room: { max: 20, windowSeconds: 3600 },
    start_game: { max: 10, windowSeconds: 3600 },
    close_round: { max: 50, windowSeconds: 3600 },
  };
  const rateLimit = RATE_LIMITS[action];
  if (rateLimit && user) {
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

  switch (action) {
    // ── CREATE ROOM ────────────────────────────────────────
    case "create_room": {
      const { tier, mode, total_rounds, is_live_event, creator_handle } = payload;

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

      // Random starting question (category='debate' OR tier='standard') —
      // the room-level `tier` param no longer narrows this pick; it still
      // gets stored on the room row for other uses.
      const { data: firstQuestions, error: questionError } = await supabase.rpc("get_random_question", { exclude_ids: [] });
      if (questionError) console.error("get_random_question failed:", questionError);
      const question = firstQuestions?.[0] ?? null;

      const { data: room, error } = await supabase
        .from("rooms")
        .insert({
          code,
          host_id: user!.id,
          question_id: question?.id,
          used_question_ids: question ? [question.id] : [],
          mode,
          tier,
          total_rounds: total_rounds ?? 5,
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

      // Auto-join host
      await supabase.from("room_participants").insert({
        room_id: room.id,
        user_id: user!.id,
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
      const { code, guest_name } = payload;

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

      const { error } = await supabase.from("room_participants").upsert({
        room_id: room.id,
        user_id: user?.id ?? null,
        guest_name: user ? null : guest_name.trim(),
      });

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
        .select("host_id, phase")
        .eq("id", room_id)
        .single();

      if (room?.host_id !== user!.id) {
        return new Response("Forbidden", { status: 403, headers: corsHeaders });
      }
      if (room.phase !== "lobby") {
        return new Response(JSON.stringify({ error: "Game already started" }), {
          status: 409,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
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
        .select("host_id")
        .eq("id", room_id)
        .single();

      if (hostCheck?.host_id !== user!.id) {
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
        .select("id, question_id, round_number, total_rounds, used_question_ids")
        .single();

      if (!claimedRoom) {
        console.log("[close_round] already closed — no row claimed", { room_id });
        return new Response(
          JSON.stringify({ already_closed: true }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      const room = claimedRoom;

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
      // Sole winner gets the full 100 XP; a tie splits it to 50 XP each
      // (matches the "+50 XP alle" tie toast in the client's results
      // reveal) — each tied player is still credited a full win, though.
      const xpPerWinner = isTie ? 50 : 100;

      console.log("[close_round] vote snapshot before deciding winner(s)", {
        room_id,
        round_number: room.round_number,
        voteCounts: roundAnswers.map((a) => ({ id: a.id, vote_count: a.vote_count })),
        maxVotes,
        winnerCount: winners.length,
        isTie,
      });

      // Advance round or end game. No extra WHERE guard needed here — the
      // 'scoring' claim above already guarantees this caller is the only
      // one that can be processing this room right now.
      const isLastRound = room.round_number >= room.total_rounds;

      if (isLastRound) {
        await supabase
          .from("rooms")
          .update({ is_active: false, phase: "ended" })
          .eq("id", room_id);
      } else {
        // Random next question, excluding everything already asked in
        // this room so far this game.
        const usedIds: string[] = room.used_question_ids ?? [];
        const { data: nextQuestions, error: nextQuestionError } = await supabase.rpc("get_random_question", { exclude_ids: usedIds });
        if (nextQuestionError) console.error("get_random_question failed:", nextQuestionError);
        const nextQ = nextQuestions?.[0] ?? null;

        await supabase
          .from("rooms")
          .update({
            round_number: room.round_number + 1,
            question_id: nextQ?.id,
            used_question_ids: nextQ ? [...usedIds, nextQ.id] : usedIds,
            phase: "playing",
          })
          .eq("id", room_id);
      }

      if (winners.length > 0) {
        // Mark winners
        await supabase
          .from("answers")
          .update({ is_winner: true, xp_earned: xpPerWinner })
          .in("id", winners.map((w) => w.id));

        for (const winner of winners) {
          if (!winner.user_id) continue;

          // award_xp was dropped (see supabase/sql/security_fix_xp_votes.sql
          // — it let any client credit arbitrary XP to an arbitrary user).
          // This runs under the service role already, so xp/level are
          // updated directly here instead, using the same level_thresholds
          // lookup award_xp used to keep solo and party level math in sync.
          const { data: winnerUser } = await supabase
            .from("users")
            .select("xp, total_wins")
            .eq("id", winner.user_id)
            .single();
          if (winnerUser) {
            const newXp = (winnerUser.xp ?? 0) + xpPerWinner;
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
              })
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
              .update({ score: (winnerParticipant.score ?? 0) + xpPerWinner })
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

    default:
      return new Response(JSON.stringify({ error: "Unknown action" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
  }
});
