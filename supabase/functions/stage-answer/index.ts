// supabase/functions/stage-answer/index.ts
// Creator-Bühne viewer answers — see handler.ts for the checks and
// supabase/sql/creator_stage.sql for the tables and functions.
//
// Setup (in a terminal):
//   1. run supabase/sql/creator_stage.sql in the SQL editor
//   2. npx supabase secrets set STAGE_IP_SALT=<any long random text>
//      (only hashes IPs for rate limiting; generate it yourself, never
//      put it in a file of this repo)
//   3. npx supabase functions deploy stage-answer --no-verify-jwt
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { reportEdgeError } from "../_shared/sentry.ts";
import { handleStageAnswer } from "./handler.ts";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

// Without STAGE_IP_SALT the project URL is used — limits still work, the
// hash is just easier to reverse for someone who knows the URL.
const salt = Deno.env.get("STAGE_IP_SALT") ?? `efred-stage|${Deno.env.get("SUPABASE_URL") ?? ""}`;

Deno.serve((req: Request) =>
  handleStageAnswer(req, { db, salt, report: (err, extra) => reportEdgeError("stage-answer", err, extra) })
);
