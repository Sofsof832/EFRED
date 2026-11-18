// Deno tests for stage-answer with a fake database — nothing is contacted.
//   deno test supabase/functions/stage-answer/stage_test.ts
import { strict as assert } from "node:assert";
import { clientIp, handleStageAnswer, hashedKey, parseStageBody, type StageDeps } from "./handler.ts";

const opts = { sanitizeOps: false, sanitizeResources: false };
const good = { code: "abc234", name: "  Lina  ", text: "Ich würde fliegen", device_key: "dev_12345678" };

function fake(o: { rate?: boolean | "error"; result?: string; user?: string | null } = {}) {
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  const db = {
    auth: { getUser: () => Promise.resolve({ data: { user: o.user ? { id: o.user } : null } }) },
    rpc: (name: string, args: Record<string, unknown>) => {
      calls.push({ name, args });
      if (name === "check_and_increment_rate_limit") {
        return Promise.resolve(o.rate === "error" ? { data: null, error: { code: "x" } } : { data: o.rate ?? true, error: null });
      }
      return Promise.resolve({ data: o.result ?? "ok", error: null });
    },
  };
  const deps: StageDeps = { db, salt: "test-salt" };
  return { deps, calls };
}

const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request("http://x/stage-answer", { method: "POST", headers: { "x-forwarded-for": "203.0.113.9, 10.0.0.1", ...headers }, body: JSON.stringify(body) });

Deno.test({ name: "stores a valid answer; IP and device are hashed", ...opts, fn: async () => {
  const { deps, calls } = fake();
  const r = await handleStageAnswer(post(good), deps);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true });
  const submit = calls.find((c) => c.name === "stage_submit_entry")!;
  assert.equal(submit.args.p_code, "ABC234");
  assert.equal(submit.args.p_name, "Lina");
  assert.equal(submit.args.p_user, null);
  assert.notEqual(submit.args.p_device_key, "dev_12345678");
  const keys = calls.filter((c) => c.name === "check_and_increment_rate_limit").map((c) => String(c.args.p_user_id));
  assert.equal(keys.length, 2);
  for (const k of keys) assert.match(k, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  assert.ok(!JSON.stringify(calls).includes("203.0.113.9"));
}});

Deno.test({ name: "rejects bad input before any database call", ...opts, fn: async () => {
  for (const b of [
    { ...good, code: "AB" }, { ...good, name: "" }, { ...good, text: "x".repeat(201) }, { ...good, device_key: "short" }, null,
  ]) {
    const { deps, calls } = fake();
    assert.equal((await handleStageAnswer(post(b), deps)).status, 400);
    assert.equal(calls.length, 0);
  }
}});

Deno.test({ name: "rate limits fail closed", ...opts, fn: async () => {
  const limited = fake({ rate: false });
  assert.equal((await handleStageAnswer(post(good), limited.deps)).status, 429);
  assert.ok(!limited.calls.some((c) => c.name === "stage_submit_entry"));
  const broken = fake({ rate: "error" });
  assert.equal((await handleStageAnswer(post(good), broken.deps)).status, 503);
}});

Deno.test({ name: "maps SQL results to statuses", ...opts, fn: async () => {
  const cases: [string, number][] = [["not_found", 404], ["closed", 409], ["disallowed", 422], ["full", 429], ["duplicate", 409]];
  for (const [result, status] of cases) {
    const { deps } = fake({ result });
    const r = await handleStageAnswer(post(good), deps);
    assert.equal(r.status, status);
    assert.deepEqual(await r.json(), { error: result });
  }
}});

Deno.test({ name: "a signed-in viewer is linked; a junk token is a guest", ...opts, fn: async () => {
  const a = fake({ user: "00000000-0000-0000-0000-0000000000d1" });
  await handleStageAnswer(post(good, { Authorization: "Bearer a.b.c" }), a.deps);
  assert.equal(a.calls.find((c) => c.name === "stage_submit_entry")!.args.p_user, "00000000-0000-0000-0000-0000000000d1");
  const b = fake({ user: "00000000-0000-0000-0000-0000000000d1" });
  await handleStageAnswer(post(good, { Authorization: "Bearer anon-key-not-a-jwt" }), b.deps);
  assert.equal(b.calls.find((c) => c.name === "stage_submit_entry")!.args.p_user, null);
}});

Deno.test("helpers", async () => {
  assert.equal(clientIp(post(good)), "203.0.113.9");
  assert.equal(await hashedKey("s", "v"), await hashedKey("s", "v"));
  assert.notEqual(await hashedKey("s", "v"), await hashedKey("t", "v"));
  assert.deepEqual(parseStageBody({ ...good, name: "A   B" })?.name, "A B");
});
