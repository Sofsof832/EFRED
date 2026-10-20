// supabase/functions/twin/index.ts
// KI-Zwilling (Charakter + Zwilling, private, opt-in) — see handler.ts for
// what it does and which checks run before any data reaches the model,
// and supabase/sql/ai_character.sql for consent, storage and deletion.
//
// Deploy (JWT verified by the gateway AND checked in here):
//   npx supabase functions deploy twin
// Secret (already set for world-drafts; set once in a terminal, never in a file):
//   npx supabase secrets set CLAUDE_API_KEY=...
// Optional: TWIN_BUILD_MODEL (default claude-sonnet-5-5),
//   TWIN_CHAT_MODEL / TWIN_PREDICT_MODEL (default claude-haiku-5-5).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { reportEdgeError } from "../_shared/sentry.ts";
import { handleTwin } from "./handler.ts";

Deno.serve((req: Request) => {
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return handleTwin(req, {
    db,
    fetch,
    report: (err, extra) => reportEdgeError("twin", err, extra),
  });
});
