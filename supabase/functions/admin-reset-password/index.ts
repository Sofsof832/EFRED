// supabase/functions/admin-reset-password/index.ts
// Admin-triggered password reset — lets an admin resend the Supabase Auth
// recovery email to a user, e.g. someone who's locked out and never got to
// self-serve via "Passwort vergessen". Runs with the service-role key
// because two things here are impossible from client code with the anon
// key:
//   - resolving a user id -> email. auth.users.email is never exposed to
//     the public schema (see the header comment in
//     supabase/sql/admin_setup.sql on why admin state lives in a side
//     table instead of a users column — same reasoning: RLS can't do
//     column-level restriction, so nothing in `public` can carry email).
//   - supabase.auth.admin.* itself is service-role only by design.
//
// Two actions, same admin check on both:
//   "lookup" — resolves and returns the target's email only, so the admin
//     panel can show it in the confirm dialog ("An {email} senden?")
//     BEFORE anything is actually sent.
//   "send"   — re-resolves the email server-side (never trusts a
//     client-supplied email) and calls resetPasswordForEmail, which sends
//     the exact same templated recovery email as the self-service flow.
//
// Admin check: same data public.is_admin() reads (supabase/sql/
// admin_setup.sql), but queried directly against admin_flags with the
// service-role client instead of calling the RPC — the service-role
// client's Postgres session carries no caller JWT, so auth.uid() inside
// is_admin() would resolve to null here regardless of who's calling.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

// Fixed, not client-supplied: the admin panel runs on react-native-web
// (see the "Alert.alert is a no-op on web" comments throughout
// app/(tabs)/admin/index.tsx), where expo-linking's Linking.createURL
// resolves to an http(s) page URL, not the mobile scheme — a redirectTo
// taken from that request would silently email the target a link their
// phone can't open. lib/deepLinks.ts owns this same literal for the
// self-service flow; Deno can't import that file directly, so it's
// duplicated here — keep both in sync if the path ever changes.
const MOBILE_RESET_PASSWORD_URL = "efred://reset-password";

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

  const jwt = req.headers.get("Authorization")?.replace("Bearer ", "");
  const { data: { user }, error: authError } = await supabase.auth.getUser(jwt!);
  if (authError || !user) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const { data: adminFlag } = await supabase
    .from("admin_flags")
    .select("is_admin")
    .eq("user_id", user.id)
    .maybeSingle();
  if (!adminFlag?.is_admin) {
    return new Response(JSON.stringify({ error: "Forbidden: admin only" }), {
      status: 403,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const { userId, action } = await req.json();
    if (!userId || (action !== "lookup" && action !== "send")) {
      return new Response(JSON.stringify({ error: "userId and a valid action are required" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: targetUser, error: getUserError } = await supabase.auth.admin.getUserById(userId);
    if (getUserError || !targetUser?.user?.email) {
      return new Response(JSON.stringify({ error: "User not found" }), {
        status: 404,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const email = targetUser.user.email;

    if (action === "lookup") {
      return new Response(JSON.stringify({ email }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { error: resetError } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: MOBILE_RESET_PASSWORD_URL,
    });
    if (resetError) throw resetError;

    return new Response(JSON.stringify({ ok: true, email }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    return new Response(JSON.stringify({ error: String(error) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
