// supabase/functions/world-drafts/index.ts
// KI-Vorschläge aus Schlagzeilen (Heute cards 1-3). Two callers:
//  - the evening schedule (supabase/sql/daily_five_cron.sql): pg_net POST
//    with the header x-cron-secret = the CRON_SECRET function secret
//    (read from Supabase Vault in the database, never written in a file).
//    Answers 202 at once and works in the background.
//  - an admin in the app ("🪄 Vorschläge holen"): the user's JWT; checked
//    against admin_flags here. Waits for the result (~30-60 s).
// Everyone else gets 401/403.
//
// Deploy (JWT is verified in here, the schedule has none):
//   npx supabase functions deploy world-drafts --no-verify-jwt
// Secrets (set once in a terminal, never in a file):
//   npx supabase secrets set CLAUDE_API_KEY=...   (already used by older functions)
//   npx supabase secrets set CRON_SECRET=...      (if not set yet)
// Optional: WORLD_DRAFTS_MODEL (default claude-sonnet-5-5),
//   WORLD_DRAFTS_PER_CARD ("3,2,2"), NEWS_FEEDS (JSON, see _shared/news.ts).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { reportEdgeError } from "../_shared/sentry.ts";
import { runWorldDrafts } from "./run.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

function sameSecret(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const cronSecret = Deno.env.get("CRON_SECRET") ?? "";
  const given = req.headers.get("x-cron-secret") ?? "";
  let trigger: "cron" | "admin";
  if (cronSecret.length >= 16 && given && sameSecret(given, cronSecret)) {
    trigger = "cron";
  } else {
    const jwt = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "") ?? "";
    if (!jwt) return json({ error: "Unauthorized" }, 401);
    const { data: { user } } = await supabase.auth.getUser(jwt);
    if (!user) return json({ error: "Unauthorized" }, 401);
    const { data: flag } = await supabase.from("admin_flags").select("is_admin").eq("user_id", user.id).maybeSingle();
    if (!flag?.is_admin) return json({ error: "Forbidden" }, 403);
    trigger = "admin";
  }

  // deno-lint-ignore no-explicit-any
  let body: any = {};
  try { body = await req.json(); } catch { body = {}; }
  const force = trigger === "admin" && body?.force === true;

  if (trigger === "cron") {
    const task = runWorldDrafts(supabase, { trigger, force: false })
      .then((s) => console.log("[world-drafts] cron", JSON.stringify(s)))
      .catch((err) => { console.error("[world-drafts] cron failed:", err); reportEdgeError("world-drafts", err, { trigger }); });
    // deno-lint-ignore no-explicit-any
    const edge = (globalThis as any).EdgeRuntime;
    if (edge?.waitUntil) edge.waitUntil(task); else await task;
    return json({ ok: true, started: true }, 202);
  }

  try {
    const summary = await runWorldDrafts(supabase, { trigger, force });
    if (summary.error && summary.error !== "no_api_key") reportEdgeError("world-drafts", new Error(summary.error), { detail: summary.detail });
    return json(summary, summary.error === "no_api_key" ? 503 : summary.error ? 502 : 200);
  } catch (err) {
    reportEdgeError("world-drafts", err, { trigger });
    return json({ ok: false, error: "failed" }, 500);
  }
});
