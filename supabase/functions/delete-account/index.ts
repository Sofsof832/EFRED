// supabase/functions/delete-account/index.ts
// Permanently deletes the signed-in user's account and all their data.
//
// Runs with the service-role key, which is why this has to be an Edge
// Function rather than client code — supabase.auth.admin.deleteUser()
// requires it, and that key must never ship inside the app bundle.
//
// The target is always the caller's own id, taken from their JWT — never
// a client-supplied id — so this can only ever delete your own account.
//
// Deletes in FK-dependency order (public.users has no ON DELETE CASCADE
// from most of these; only `follows` does):
//   1. room_participants (any room they're/were in, as host or guest)
//   2. rooms they hosted (cascades that room's remaining participants)
//   3. reports they filed, or filed against one of their own answers
//      (reports.answer_id has no cascade, so this must happen before #5)
//   4. daily_stats.top_answer_id references cleared if it points at one
//      of their answers (no cascade there either)
//   5. answers (cascades votes on those answers via votes.answer_id)
//   6. votes they cast on other people's answers
//   7. user_achievements
//   8. auth.admin.deleteUser — cascades public.users (schema FK) and,
//      from there, follows in both directions (has ON DELETE CASCADE).
//
// Deliberately absent from the list above: questions.submitted_by_user_id
// (set on approved community submissions — see supabase/sql/
// question_submissions.sql). It doesn't need explicit cleanup here because
// its FK is ON DELETE SET NULL (supabase/sql/question_attribution_fk_fix.sql)
// — the question survives with the credit line simply gone, handled by
// Postgres as part of step 8's cascade, not by this function. Before that
// fix shipped, this FK had no ON DELETE action at all, and step 8 failed
// outright for any account with an approved, attributed question — a live
// bug that hit all three real users, not a hypothetical one.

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

  if (req.method !== "POST") return new Response("Method not allowed", { status: 405, headers: corsHeaders });

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
  );

  const jwt = req.headers.get("Authorization")?.replace("Bearer ", "");
  const { data: { user }, error: authError } = await supabase.auth.getUser(jwt!);
  if (authError || !user) return new Response("Unauthorized", { status: 401, headers: corsHeaders });

  const userId = user.id;

  try {
    await supabase.from("room_participants").delete().eq("user_id", userId);
    await supabase.from("rooms").delete().eq("host_id", userId);

    const { data: ownAnswers } = await supabase.from("answers").select("id").eq("user_id", userId);
    const ownAnswerIds = (ownAnswers ?? []).map((a) => a.id);

    if (ownAnswerIds.length > 0) {
      await supabase.from("reports").delete().in("answer_id", ownAnswerIds);
      await supabase.from("daily_stats").update({ top_answer_id: null }).in("top_answer_id", ownAnswerIds);
    }
    await supabase.from("reports").delete().eq("reporter_id", userId);

    await supabase.from("answers").delete().eq("user_id", userId);
    await supabase.from("votes").delete().eq("voter_id", userId);
    await supabase.from("user_achievements").delete().eq("user_id", userId);

    const { error: deleteUserError } = await supabase.auth.admin.deleteUser(userId);
    if (deleteUserError) throw deleteUserError;

    return new Response(JSON.stringify({ ok: true }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    return new Response(JSON.stringify({ error: String(error) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
