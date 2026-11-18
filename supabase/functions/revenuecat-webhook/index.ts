// supabase/functions/revenuecat-webhook/index.ts
// See handler.ts. Setup (terminal, never in a file of this repo):
//   1. run supabase/sql/efred_plus.sql
//   2. npx supabase secrets set REVENUECAT_WEBHOOK_AUTH=<long random text you generate>
//   3. npx supabase functions deploy revenuecat-webhook --no-verify-jwt
//   4. RevenueCat dashboard → Integrations → Webhooks:
//        URL    https://<project-ref>.supabase.co/functions/v1/revenuecat-webhook
//        Authorization header value = the same text as in step 2
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { reportEdgeError } from "../_shared/sentry.ts";
import { handleWebhook } from "./handler.ts";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

Deno.serve((req: Request) =>
  handleWebhook(req, {
    db,
    secret: Deno.env.get("REVENUECAT_WEBHOOK_AUTH"),
    entitlement: Deno.env.get("PLUS_ENTITLEMENT") ?? "plus",
    report: (err, extra) => reportEdgeError("revenuecat-webhook", err, extra),
  })
);
