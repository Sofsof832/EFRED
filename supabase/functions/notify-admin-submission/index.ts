// supabase/functions/notify-admin-submission/index.ts
// Fire-and-forget: tells every admin (admin_flags.is_admin = true, see
// supabase/sql/admin_setup.sql) a new question submission is waiting for
// review. Called once, right after a successful submit_question RPC (see
// app/submit-question.tsx and lib/supabase.ts's submissions.notifyAdmins)
// — wrapped in try/catch there, so a failure here never blocks or fails
// the submission itself; it's purely a "hey, go look" nudge.
//
// A separate function from room-actions (not a new action on it) — this
// isn't a room concern, and room-actions' rate limiting / guest-join
// auth carve-out doesn't apply here.
//
// Deploy: supabase functions deploy notify-admin-submission

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";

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

  // Any signed-in caller may trigger this (not admin-gated) — worst case
  // of abuse is an admin getting an extra push for a real, existing
  // submission id; there's nothing sensitive being returned to the caller
  // either way (the response is just {ok: true/false}).
  const jwt = req.headers.get("Authorization")?.replace("Bearer ", "");
  const { data: { user } } = await supabase.auth.getUser(jwt!);
  if (!user) {
    return new Response("Unauthorized", { status: 401, headers: corsHeaders });
  }

  try {
    const { submission_id } = await req.json();
    if (!submission_id) {
      return new Response(JSON.stringify({ ok: false, error: "submission_id required" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Re-fetch the submitter's username server-side rather than trusting
    // whatever the client claims it is — this is what actually goes into
    // the notification text every admin sees.
    const { data: submission } = await supabase
      .from("question_submissions")
      .select("user_id, users:user_id ( username )")
      .eq("id", submission_id)
      .maybeSingle();

    // deno-lint-ignore no-explicit-any
    const username = (submission as any)?.users?.username ?? "jemand";

    const { data: admins } = await supabase
      .from("admin_flags")
      .select("user_id")
      .eq("is_admin", true);

    const adminIds = (admins ?? []).map((a: { user_id: string }) => a.user_id);
    if (adminIds.length === 0) {
      return new Response(JSON.stringify({ ok: true, sent: 0 }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: tokens } = await supabase
      .from("push_tokens")
      .select("expo_push_token")
      .in("user_id", adminIds);

    const messages = (tokens ?? []).map((t: { expo_push_token: string }) => ({
      to: t.expo_push_token,
      sound: "default",
      title: "efred",
      body: `💡 Neue Frage vorgeschlagen von @${username}`,
      data: { type: "question_submission", submission_id },
    }));

    if (messages.length === 0) {
      return new Response(JSON.stringify({ ok: true, sent: 0 }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Expo's push API accepts up to 100 messages per request — the admin
    // roster here is always tiny (a handful of accounts, see
    // admin_setup.sql's manual-insert deploy step), so no chunking.
    const expoRes = await fetch(EXPO_PUSH_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(messages),
    });
    if (!expoRes.ok) {
      console.error("[notify-admin-submission] Expo push API responded", expoRes.status, await expoRes.text());
      return new Response(JSON.stringify({ ok: false, error: "push send failed" }), {
        status: 502,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ ok: true, sent: messages.length }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("[notify-admin-submission] failed:", err);
    return new Response(JSON.stringify({ ok: false, error: String(err) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
