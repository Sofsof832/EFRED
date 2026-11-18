// supabase/functions/revenuecat-webhook/handler.ts
// RevenueCat → EFRED: keeps public.plus_entitlements in step with the
// stores (purchase, renewal, cancellation, expiry, refund).
//
// Security: RevenueCat sends the Authorization header you type into its
// dashboard (Integrations → Webhooks). It must equal the secret
// REVENUECAT_WEBHOOK_AUTH; anything else gets 401 and changes nothing.
// The app user id is the Supabase user id (lib/purchases.ts logs in with
// it), so anonymous RevenueCat ids are ignored.
//
// Always answers 200 for events it understood or deliberately ignores —
// RevenueCat retries on other statuses.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// deno-lint-ignore no-explicit-any
type Db = any;
export interface WebhookDeps {
  db: Db;
  secret: string | undefined;
  entitlement: string; // "plus"
  report?: (err: unknown, extra: Record<string, unknown>) => void;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

export function safeEqual(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

export interface Applied {
  active: boolean; willRenew: boolean; expires: string | null;
}

// What an event means for the entitlement; null = nothing to store.
// deno-lint-ignore no-explicit-any
export function interpret(ev: any): Applied | null {
  const expires = typeof ev?.expiration_at_ms === "number" ? new Date(ev.expiration_at_ms).toISOString() : null;
  switch (ev?.type) {
    case "INITIAL_PURCHASE":
    case "RENEWAL":
    case "UNCANCELLATION":
    case "PRODUCT_CHANGE":
    case "NON_RENEWING_PURCHASE":
    case "SUBSCRIPTION_EXTENDED":
    case "TEMPORARY_ENTITLEMENT_GRANT":
      return { active: true, willRenew: ev.type !== "NON_RENEWING_PURCHASE", expires };
    case "CANCELLATION":
      // Refund → access ends now; a normal cancellation keeps access until
      // the paid period is over (expiration_at_ms).
      if (ev.cancel_reason === "CUSTOMER_SUPPORT") return { active: false, willRenew: false, expires };
      return { active: true, willRenew: false, expires };
    case "BILLING_ISSUE":
      // Store grace period: keep access, the EXPIRATION event ends it.
      return { active: true, willRenew: true, expires: typeof ev.grace_period_expiration_at_ms === "number"
        ? new Date(ev.grace_period_expiration_at_ms).toISOString() : expires };
    case "EXPIRATION":
      return { active: false, willRenew: false, expires };
    default:
      return null; // TEST, TRANSFER, SUBSCRIPTION_PAUSED, INVOICE_ISSUANCE, …
  }
}

export async function handleWebhook(req: Request, deps: WebhookDeps): Promise<Response> {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const got = req.headers.get("Authorization") ?? "";
  if (!deps.secret || deps.secret.length < 16 || !safeEqual(got, deps.secret)) return json({ error: "unauthorized" }, 401);

  // deno-lint-ignore no-explicit-any
  let body: any = null;
  try { body = await req.json(); } catch { return json({ error: "bad_request" }, 400); }
  const ev = body?.event;
  if (!ev || typeof ev.type !== "string") return json({ error: "bad_request" }, 400);

  const applied = interpret(ev);
  if (!applied) return json({ ok: true, ignored: ev.type });

  // Only events for our entitlement (products without it are not Plus).
  const ents: unknown = ev.entitlement_ids;
  if (Array.isArray(ents) && ents.length > 0 && !ents.includes(deps.entitlement)) {
    return json({ ok: true, ignored: "other_entitlement" });
  }

  const ids = [ev.app_user_id, ev.original_app_user_id, ...(Array.isArray(ev.aliases) ? ev.aliases : [])]
    .filter((x): x is string => typeof x === "string" && UUID_RE.test(x));
  const userId = ids[0];
  if (!userId) return json({ ok: true, ignored: "anonymous_user" });

  const eventAt = new Date(typeof ev.event_timestamp_ms === "number" ? ev.event_timestamp_ms : Date.now()).toISOString();
  try {
    const { data, error } = await deps.db.rpc("plus_apply_event", {
      p_user: userId, p_event: ev.type, p_event_at: eventAt, p_active: applied.active,
      p_product: typeof ev.product_id === "string" ? ev.product_id : null,
      p_store: typeof ev.store === "string" ? ev.store : null,
      p_period: typeof ev.period_type === "string" ? ev.period_type : null,
      p_expires: applied.expires, p_will_renew: applied.willRenew,
    });
    if (error) {
      deps.report?.(new Error(`plus_apply_event failed ${error.code ?? ""}`), { type: ev.type });
      return json({ error: "not_set_up" }, 503); // RevenueCat retries later
    }
    return json({ ok: true, result: data });
  } catch (err) {
    deps.report?.(err, { type: ev.type });
    return json({ error: "failed" }, 500);
  }
}
