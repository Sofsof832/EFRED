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

  // Auth
  const jwt = req.headers.get("Authorization")?.replace("Bearer ", "");
  const { data: { user }, error: authError } = await supabase.auth.getUser(jwt!);
  if (authError || !user) return new Response("Unauthorized", { status: 401, headers: corsHeaders });

  const { action, payload } = await req.json();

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
          host_id: user.id,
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
        user_id: user.id,
        is_ready: true,
      });

      return new Response(JSON.stringify({ room }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ── JOIN ROOM ──────────────────────────────────────────
    case "join_room": {
      const { code, guest_name } = payload;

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
        user_id: user.id,
        guest_name: guest_name ?? null,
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

      if (room?.host_id !== user.id) {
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

      // Verify host
      const { data: room } = await supabase
        .from("rooms")
        .select("host_id, question_id, round_number, total_rounds, used_question_ids")
        .eq("id", room_id)
        .single();

      if (room?.host_id !== user.id) {
        return new Response("Forbidden", { status: 403, headers: corsHeaders });
      }

      // Find winner(s) — every answer tied for the most votes, not just
      // whichever row `.limit(1).single()` happened to return first. That
      // was the previous bug: a 2-way (or more) tie silently declared an
      // arbitrary "winner" instead of being recognized as a tie at all.
      const { data: roundAnswers } = await supabase
        .from("answers")
        .select("id, user_id, vote_count")
        .eq("room_id", room_id)
        .eq("question_id", room.question_id)
        .order("vote_count", { ascending: false });

      const maxVotes = roundAnswers?.[0]?.vote_count ?? 0;
      const winners = maxVotes > 0 ? (roundAnswers ?? []).filter((a) => a.vote_count === maxVotes) : [];
      const isTie = winners.length > 1;
      // Sole winner gets the full 100 XP; a tie splits it to 50 XP each
      // (matches the "+50 XP alle" tie toast in the client's results
      // reveal) — each tied player is still credited a full win, though.
      const xpPerWinner = isTie ? 50 : 100;

      if (winners.length > 0) {
        // Mark winners
        await supabase
          .from("answers")
          .update({ is_winner: true, xp_earned: xpPerWinner })
          .in("id", winners.map((w) => w.id));

        for (const winner of winners) {
          if (!winner.user_id) continue;

          await supabase.rpc("award_xp", {
            p_user_id: winner.user_id,
            p_xp: xpPerWinner,
          });

          // Read-modify-write, not `supabase.rpc(...)` passed as a column
          // value (that's a builder object, not a number; it never
          // actually incremented).
          const { data: winnerUser } = await supabase
            .from("users")
            .select("total_wins")
            .eq("id", winner.user_id)
            .single();
          if (winnerUser) {
            await supabase
              .from("users")
              .update({ total_wins: (winnerUser.total_wins ?? 0) + 1 })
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

      // Advance round or end game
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
          })
          .eq("id", room_id);
      }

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
