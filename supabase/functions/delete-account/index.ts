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
// ============================================================
// Deletion semantics — two categories, decided per table (see
// supabase/sql/account_deletion_fk_hardening.sql for the FK-level side of
// this same decision):
//
//   SURVIVES, ANONYMISED — answers, votes, room participation (rooms +
//   room_participants), game rounds (guessme_rounds, impostor_rounds),
//   moderation reports (reports, comment_reports). Other people's votes,
//   comments, and reactions hang off these rows; hard-deleting them would
//   destroy contributions from users who never asked to have their data
//   removed. Handled ENTIRELY by the ON DELETE SET NULL constraints added
//   in account_deletion_fk_hardening.sql — this function does nothing for
//   these tables. auth.admin.deleteUser() below cascades into them
//   automatically. (Prior to that migration, this function manually
//   hard-deleted rows in exactly these tables before calling deleteUser —
//   that was the bug: the manual code ran BEFORE the constraint could ever
//   fire SET NULL, so these rows were always destroyed outright, silently
//   overriding the anonymise-not-delete decision. Removed below.)
//
//   DELETED ENTIRELY — comments, XP/badges (user_achievements, xp_events,
//   user_badges), time capsule entries, journey progress
//   (journey_progress, journey_answers), follows, notifications, push
//   tokens (push_tokens, push_registration_log), and the avatar image
//   itself. These are purely personal — no other user's data is attached
//   to them — so an anonymised remnant would only weaken the erasure
//   without serving anyone. All of these already carry ON DELETE CASCADE
//   to public.users and would be removed automatically when
//   auth.admin.deleteUser() cascades — the explicit deletes below are
//   deliberate belt-and-suspenders, not load-bearing: erasure of purely
//   personal data shouldn't depend on a constraint nobody re-checks, the
//   same way the SET NULL side shouldn't have depended on this function
//   remembering to run in the right order.
//
// Storage is not part of the Postgres FK graph at all — the avatars bucket
// object is deleted explicitly, first, since it's the most sensitive item
// here (a face photo, publicly readable by URL — see avatars_storage.sql)
// and has no FK/cascade mechanism to rely on.
//
// Deliberately absent from both lists: questions.submitted_by_user_id (set
// on approved community submissions — see supabase/sql/
// question_submissions.sql). No explicit handling needed — its FK is ON
// DELETE SET NULL (supabase/sql/question_attribution_fk_fix.sql), same
// "survives anonymised" shape as answers/reports above, and was the
// original instance of this exact bug class.
// ============================================================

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
    // Avatar object — public bucket, fixed path, no FK/cascade mechanism
    // covers Storage. A DELETE on a key that was never uploaded is a
    // no-op success (S3-compatible semantics), so this is safe to run
    // unconditionally even for a user who never set a profile photo.
    // Not fatal on failure: surfaced in the response for follow-up, but a
    // Storage error here must never block the rest of account erasure.
    const { error: avatarError } = await supabase.storage
      .from("avatars")
      .remove([`${userId}/avatar.jpg`]);
    if (avatarError) {
      console.error("[delete-account] avatar removal failed:", avatarError);
    }

    // Purely personal data — deleted entirely, not anonymised. All of
    // these already cascade at the DB level; explicit here so erasure of
    // personal-only data doesn't silently depend on schema config staying
    // correct (see header comment).
    await supabase.from("comments").delete().eq("user_id", userId);
    await supabase.from("user_achievements").delete().eq("user_id", userId);
    await supabase.from("xp_events").delete().eq("user_id", userId);
    await supabase.from("user_badges").delete().eq("user_id", userId);
    await supabase.from("time_capsule_entries").delete().eq("user_id", userId);
    await supabase.from("journey_progress").delete().eq("user_id", userId);
    await supabase.from("journey_answers").delete().eq("user_id", userId);
    await supabase.from("follows").delete().eq("follower_id", userId);
    await supabase.from("follows").delete().eq("following_id", userId);
    await supabase.from("notifications").delete().eq("recipient_user_id", userId);
    await supabase.from("notifications").delete().eq("actor_user_id", userId);
    await supabase.from("push_tokens").delete().eq("user_id", userId);
    await supabase.from("push_registration_log").delete().eq("user_id", userId);

    // Everything else — answers, votes, room_participants, rooms, reports,
    // comment_reports, guessme_rounds, impostor_rounds, and public.users
    // itself — is handled by the ON DELETE SET NULL / CASCADE constraints
    // that fire when auth.admin.deleteUser() removes the auth.users row.
    // No manual deletes here: see header comment for why that used to be
    // wrong (it pre-empted SET NULL with a hard delete every time).
    const { error: deleteUserError } = await supabase.auth.admin.deleteUser(userId);
    if (deleteUserError) throw deleteUserError;

    return new Response(JSON.stringify({ ok: true, avatar_removed: !avatarError }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    return new Response(JSON.stringify({ error: String(error) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
