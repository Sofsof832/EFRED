// deno test supabase/functions/revenuecat-webhook/webhook_test.ts
import { strict as assert } from "node:assert";
import { handleWebhook, interpret, safeEqual, type WebhookDeps } from "./handler.ts";

const SECRET = "test-webhook-auth-value-123";
const UID = "00000000-0000-0000-0000-0000000000a1";
const opts = { sanitizeOps: false, sanitizeResources: false };

function fake(err = false) {
  const calls: Record<string, unknown>[] = [];
  const db = { rpc: (_n: string, a: Record<string, unknown>) => { calls.push(a); return Promise.resolve(err ? { data: null, error: { code: "x" } } : { data: "applied", error: null }); } };
  const deps: WebhookDeps = { db, secret: SECRET, entitlement: "plus" };
  return { deps, calls };
}
const post = (event: unknown, auth = SECRET) =>
  new Request("http://x/revenuecat-webhook", { method: "POST", headers: { Authorization: auth }, body: JSON.stringify({ event }) });
const base = { app_user_id: UID, product_id: "efred_plus_monthly", store: "APP_STORE", period_type: "TRIAL",
  entitlement_ids: ["plus"], event_timestamp_ms: 1800000000000, expiration_at_ms: 1800600000000 };

Deno.test({ name: "wrong or missing auth changes nothing", ...opts, fn: async () => {
  const { deps, calls } = fake();
  assert.equal((await handleWebhook(post({ ...base, type: "INITIAL_PURCHASE" }, "nope"), deps)).status, 401);
  assert.equal((await handleWebhook(post({ ...base, type: "INITIAL_PURCHASE" }), { ...deps, secret: undefined })).status, 401);
  assert.equal(calls.length, 0);
}});

Deno.test({ name: "purchase activates with expiry", ...opts, fn: async () => {
  const { deps, calls } = fake();
  const r = await handleWebhook(post({ ...base, type: "INITIAL_PURCHASE" }), deps);
  assert.equal(r.status, 200);
  assert.equal(calls[0].p_user, UID);
  assert.equal(calls[0].p_active, true);
  assert.equal(calls[0].p_will_renew, true);
  assert.equal(calls[0].p_expires, new Date(1800600000000).toISOString());
}});

Deno.test({ name: "ignored: test events, anonymous ids, other entitlements", ...opts, fn: async () => {
  const { deps, calls } = fake();
  for (const ev of [{ ...base, type: "TEST" }, { ...base, type: "RENEWAL", app_user_id: "$RCAnonymousID:abc" },
    { ...base, type: "RENEWAL", entitlement_ids: ["other"] }]) {
    assert.equal((await handleWebhook(post(ev), deps)).status, 200);
  }
  assert.equal(calls.length, 0);
}});

Deno.test({ name: "alias with the account id is used; db error asks for a retry", ...opts, fn: async () => {
  const a = fake();
  await handleWebhook(post({ ...base, type: "RENEWAL", app_user_id: "$RCAnonymousID:abc", aliases: [UID] }), a.deps);
  assert.equal(a.calls[0].p_user, UID);
  const b = fake(true);
  assert.equal((await handleWebhook(post({ ...base, type: "RENEWAL" }), b.deps)).status, 503);
}});

Deno.test("interpret + safeEqual", () => {
  assert.deepEqual(interpret({ type: "CANCELLATION", expiration_at_ms: 0 }), { active: true, willRenew: false, expires: new Date(0).toISOString() });
  assert.equal(interpret({ type: "CANCELLATION", cancel_reason: "CUSTOMER_SUPPORT" })?.active, false);
  assert.equal(interpret({ type: "EXPIRATION" })?.active, false);
  assert.equal(interpret({ type: "TRANSFER" }), null);
  assert.ok(safeEqual("abc", "abc"));
  assert.ok(!safeEqual("abc", "abd"));
  assert.ok(!safeEqual("abc", "abcd"));
});
