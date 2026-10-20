// Deno tests for the minimal Claude client (claude.ts) — fake fetch only.
//   deno test --allow-env supabase/functions/_shared/claude_test.ts
// CLAUDE_API_KEY is set to a dummy value inside the test process only.
import { strict as assert } from "node:assert";
import { ANTHROPIC_MESSAGES_URL, ClaudeError, claudeJson, codePoints } from "./claude.ts";

const req = {
  model: "claude-haiku-5-5",
  system: "sys",
  user: "hello",
  schema: { type: "object", additionalProperties: false, properties: { ok: { type: "boolean" } }, required: ["ok"] },
  maxTokens: 100,
};
const reply = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
const opts = { sanitizeOps: false, sanitizeResources: false };

function recorder(responses: (() => Response)[]) {
  const calls: { url: string; init: RequestInit }[] = [];
  // A fake fetch: async so it returns a Promise like the real one.
  // deno-lint-ignore require-await
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), init: init ?? {} });
    const next = responses.shift();
    if (!next) throw new Error("no more responses");
    return next();
  }) as typeof fetch;
  return { calls, fetchImpl };
}

Deno.test({ name: "sends a structured-output request and parses the JSON text block", ...opts, fn: async () => {
  Deno.env.set("CLAUDE_API_KEY", "dummy-test-value");
  const { calls, fetchImpl } = recorder([() => reply({
    model: "claude-haiku-5-5", stop_reason: "end_turn", usage: { input_tokens: 5, output_tokens: 3 },
    content: [{ type: "text", text: '{"ok":true}' }],
  })]);
  const r = await claudeJson<{ ok: boolean }>({ ...req, thinking: { type: "disabled" } }, fetchImpl);
  assert.deepEqual(r.data, { ok: true });
  assert.equal(r.usage?.output_tokens, 3);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, ANTHROPIC_MESSAGES_URL);
  const h = new Headers(calls[0].init.headers);
  assert.equal(h.get("x-api-key"), "dummy-test-value");
  assert.equal(h.get("anthropic-version"), "2023-06-01");
  const body = JSON.parse(String(calls[0].init.body));
  assert.equal(body.max_tokens, 100);
  assert.deepEqual(body.messages, [{ role: "user", content: "hello" }]);
  assert.equal(body.output_config.format.type, "json_schema");
  assert.deepEqual(body.thinking, { type: "disabled" });
}});

Deno.test({ name: "retries 529 (retry-after) and then succeeds", ...opts, fn: async () => {
  Deno.env.set("CLAUDE_API_KEY", "dummy-test-value");
  const { calls, fetchImpl } = recorder([
    () => reply({ type: "error" }, 529, { "retry-after": "1" }),
    () => reply({ stop_reason: "end_turn", content: [{ type: "text", text: '{"ok":false}' }] }),
  ]);
  const r = await claudeJson<{ ok: boolean }>(req, fetchImpl);
  assert.deepEqual(r.data, { ok: false });
  assert.equal(calls.length, 2);
}});

Deno.test({ name: "400, refusal, cut-off and a missing key are errors without retry", ...opts, fn: async () => {
  Deno.env.set("CLAUDE_API_KEY", "dummy-test-value");
  const bad = recorder([() => reply({ type: "error" }, 400)]);
  await assert.rejects(claudeJson(req, bad.fetchImpl), (e: unknown) => e instanceof ClaudeError && e.status === 400 && !e.retryable);
  assert.equal(bad.calls.length, 1);

  const refusal = recorder([() => reply({ stop_reason: "refusal", content: [] })]);
  await assert.rejects(claudeJson(req, refusal.fetchImpl), /refusal/);
  const cut = recorder([() => reply({ stop_reason: "max_tokens", content: [{ type: "text", text: '{"ok"' }] })]);
  await assert.rejects(claudeJson(req, cut.fetchImpl), /max_tokens/);

  Deno.env.delete("CLAUDE_API_KEY");
  Deno.env.delete("ANTHROPIC_API_KEY");
  const none = recorder([]);
  await assert.rejects(claudeJson(req, none.fetchImpl), /CLAUDE_API_KEY is not set/);
  assert.equal(none.calls.length, 0);
}});

Deno.test("codePoints counts like Postgres char_length", () => {
  assert.equal(codePoints("👨‍👩‍👧"), 5);
  assert.equal(codePoints("إي"), 2);
});
