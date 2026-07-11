// supabase/functions/room-actions/index.ts
// Handles: create room, join room, submit vote, close round

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

serve(async (req: Request) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
  );

  // Auth
  const jwt = req.headers.get("Authorization")?.replace("Bearer ", "");
  const { data: { user }, error: authError } = await supabase.auth.getUser(jwt!);
  if (authError || !user) return new Response("Unauthorized", { status: 401 });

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

      // Pick a question for this tier
      const { data: question } = await supabase
        .from("questions")
        .select("id")
        .eq("tier", tier)
        .eq("is_active", true)
        .order("play_count", { ascending: true })
        .limit(1)
        .single();

      const { data: room, error } = await supabase
        .from("rooms")
        .insert({
          code,
          host_id: user.id,
          question_id: question?.id,
          mode,
          tier,
          total_rounds: total_rounds ?? 5,
          is_live_event: is_live_event ?? false,
          creator_handle: creator_handle ?? null,
        })
        .select()
        .single();

      if (error) return new Response(JSON.stringify({ error }), { status: 500 });

      // Auto-join host
      await supabase.from("room_participants").insert({
        room_id: room.id,
        user_id: user.id,
        is_ready: true,
      });

      return new Response(JSON.stringify({ room }), {
        headers: { "Content-Type": "application/json" },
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
          headers: { "Content-Type": "application/json" },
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
          headers: { "Content-Type": "application/json" },
        });
      }

      const { error } = await supabase.from("room_participants").upsert({
        room_id: room.id,
        user_id: user.id,
        guest_name: guest_name ?? null,
      });

      if (error) return new Response(JSON.stringify({ error }), { status: 500 });

      return new Response(JSON.stringify({ room }), {
        headers: { "Content-Type": "application/json" },
      });
    }

    // ── CLOSE VOTING (host only) ───────────────────────────
    case "close_round": {
      const { room_id } = payload;

      // Verify host
      const { data: room } = await supabase
        .from("rooms")
        .select("host_id, question_id, round_number, total_rounds")
        .eq("id", room_id)
        .single();

      if (room?.host_id !== user.id) {
        return new Response("Forbidden", { status: 403 });
      }

      // Find winner (most votes in this room)
      const { data: winner } = await supabase
        .from("answers")
        .select("id, user_id, vote_count")
        .eq("room_id", room_id)
        .eq("question_id", room.question_id)
        .order("vote_count", { ascending: false })
        .limit(1)
        .single();

      if (winner) {
        // Mark winner
        await supabase
          .from("answers")
          .update({ is_winner: true, xp_earned: 100 })
          .eq("id", winner.id);

        // Award XP
        if (winner.user_id) {
          await supabase.rpc("award_xp", {
            p_user_id: winner.user_id,
            p_xp: 100,
          });

          // Update win count
          await supabase
            .from("users")
            .update({ total_wins: supabase.rpc("increment", { x: 1 }) })
            .eq("id", winner.user_id);
        }

        // Add points to room participant
        await supabase
          .from("room_participants")
          .update({ score: supabase.rpc("increment", { x: 100 }) })
          .eq("room_id", room_id)
          .eq("user_id", winner.user_id);
      }

      // Advance round or end game
      const isLastRound = room.round_number >= room.total_rounds;

      if (isLastRound) {
        await supabase
          .from("rooms")
          .update({ is_active: false })
          .eq("id", room_id);
      } else {
        // Pick next question
        const { data: nextQ } = await supabase
          .from("questions")
          .select("id")
          .eq("tier", "standard")
          .neq("id", room.question_id)
          .order("play_count", { ascending: true })
          .limit(1)
          .single();

        await supabase
          .from("rooms")
          .update({
            round_number: room.round_number + 1,
            question_id: nextQ?.id,
          })
          .eq("id", room_id);
      }

      return new Response(
        JSON.stringify({ winner, game_over: isLastRound }),
        { headers: { "Content-Type": "application/json" } }
      );
    }

    default:
      return new Response(JSON.stringify({ error: "Unknown action" }), { status: 400 });
  }
});
