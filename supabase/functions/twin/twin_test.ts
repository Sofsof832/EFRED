// Deno tests for the KI-Zwilling Edge Function (handler.ts + logic.ts)
// with a fake database and a fake Claude API — nothing is contacted.
//   deno test --allow-env supabase/functions/twin/twin_test.ts
// CLAUDE_API_KEY is set to a dummy value inside the test process only.
import { strict as assert } from "node:assert";
import { handleTwin } from "./handler.ts";
import {
  formatAnswers, MIN_ANSWERS, PERSONA_SCHEMA, PREDICT_SCHEMA, REPLY_SCHEMA, toHistory, TRAIT_KEYS, validatePersona,
  validatePrediction, validateReply,
} from "./logic.ts";
import { ANTHROPIC_MESSAGES_URL } from "../_shared/claude.ts";

type Row = Record<string, unknown>;
const UID = "00000000-0000-0000-0000-0000000000b1";
const QID = "11111111-0000-0000-0000-000000000005";
const QID_OPEN = "11111111-0000-0000-0000-000000000003";

class FakeQuery {
  private filters: ((r: Row) => boolean)[] = [];
  private desc = false;
  private n = Infinity;
  private single = false;
  constructor(private rows: Row[]) {}
  select(_c?: string) { return this; }
  eq(c: string, v: unknown) { this.filters.push((r) => r[c] === v); return this; }
  is(c: string, v: unknown) { this.filters.push((r) => (r[c] ?? null) === v); return this; }
  order(_c: string, o?: { ascending?: boolean }) { this.desc = o?.ascending === false; return this; }
  limit(n: number) { this.n = n; return this; }
  maybeSingle() { this.single = true; return this; }
  then<A, B>(ok?: ((v: { data: unknown; error: null }) => A) | null, bad?: ((e: unknown) => B) | null) {
    let hit = this.rows.filter((r) => this.filters.every((f) => f(r)));
    if (this.desc) hit = hit.slice().reverse(); // rows are kept oldest first
    hit = hit.slice(0, this.n);
    return Promise.resolve({ data: this.single ? (hit[0] ?? null) : hit, error: null }).then(ok, bad);
  }
}

interface State {
  enabled: boolean;
  rate: "ok" | "limited" | "error";
  answers: Row[];
  tables: Record<string, Row[]>;
  rpcCalls: { name: string; args: Row }[];
}

function fakeDb(state: State) {
  const result = (data: unknown, error: unknown = null) => Promise.resolve({ data, error });
  return {
    auth: { getUser: (jwt: string) => result({ user: jwt === "good-jwt" ? { id: UID } : null }) },
    from: (t: string) => new FakeQuery(state.tables[t] ??= []),
    rpc: (name: string, args: Row) => {
      state.rpcCalls.push({ name, args });
      const consent = state.tables.ai_consents.some((c) => c.user_id === args.p_user && c.revoked_at == null);
      switch (name) {
        case "twin_enabled_for": return result(state.enabled);
        case "check_and_increment_rate_limit":
          return state.rate === "error" ? result(null, { message: "boom" }) : result(state.rate === "ok");
        case "twin_answers_for_ai":
          return result(consent ? state.answers.filter((a) => a.question_id !== args.p_exclude_question) : []);
        case "twin_save_persona":
          if (!consent) return result(false);
          state.tables.user_personas = [{ user_id: args.p_user, twin_prompt: args.p_twin_prompt, portrait: args.p_portrait }];
          return result(true);
        case "twin_add_messages":
          if (!consent) return result(false);
          state.tables.twin_messages.push({ user_id: args.p_user, role: "user", content: args.p_user_text });
          state.tables.twin_messages.push({ user_id: args.p_user, role: "twin", content: args.p_twin_text });
          return result(true);
        case "twin_save_prediction": {
          if (!consent) return result([]);
          const row = { user_id: args.p_user, question_id: args.p_question, predicted_choice: args.p_choice, reason: args.p_reason, actual_choice: 1 };
          state.tables.twin_predictions.push(row);
          return result([{ predicted_choice: row.predicted_choice, reason: row.reason, actual_choice: row.actual_choice }]);
        }
      }
      return result(null, { message: `unknown rpc ${name}` });
    },
  };
}

const answer = (i: number): Row => ({
  question_id: `q-${i}`, answered_at: `2026-10-${String(1 + (i % 17)).padStart(2, "0")}T10:00:00Z`, question_type: "hot_take",
  topic: null, question: `Question number ${i}?`, answer: `My honest answer ${i}`, choice_label: i % 2 ? "Yes" : null,
});

function setup(over: Partial<State> = {}): State {
  Deno.env.set("CLAUDE_API_KEY", "dummy-test-value");
  Deno.env.delete("ANTHROPIC_API_KEY");
  return {
    enabled: true,
    rate: "ok",
    answers: Array.from({ length: 12 }, (_, i) => answer(i)),
    rpcCalls: [],
    tables: {
      ai_consents: [{ user_id: UID, purpose: "twin", revoked_at: null }],
      user_personas: [],
      twin_messages: [],
      twin_predictions: [],
      questions: [
        { id: QID, text_de: "Heute A oder B?", text_en: "Today A or B?", answer_options: [
          { de: "A", ar: "أ", en: "A" }, { de: "B", ar: "ب", en: "B" }, { de: "C", ar: "ج", en: "C" }] },
        { id: QID_OPEN, text_de: "Offen?", text_en: "Open?", answer_options: null },
      ],
    },
    ...over,
  };
}

const persona = {
  summary_de: "Du denkst erst nach und sagst dann klar, was du meinst.",
  summary_ar: "تفكر قبل ما تتكلم وبعدين تقول رايك بوضوح.",
  summary_en: "You think first and then say clearly what you mean.",
  traits: [{ key: "head_heart", score: -140 }, { key: "careful_bold", score: 35 }, { key: "head_heart", score: 90 }],
  values: [{ de: "Ehrlichkeit", ar: "الصراحة", en: "Honesty" }, { de: "", ar: "x", en: "y" }],
  style_de: "Kurz und direkt.", style_ar: "مختصر ومباشر.", style_en: "Short and direct.",
  twin_prompt: "You answer briefly and directly. You weigh both sides, then pick one. You like practical solutions and a bit of dry humour. ".repeat(2),
  confidence: "medium",
};

function claude(replies: unknown[]) {
  const calls: Row[] = [];
  // A fake fetch: async so it returns a Promise like the real one.
  // deno-lint-ignore require-await
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    assert.equal(String(input), ANTHROPIC_MESSAGES_URL);
    calls.push(JSON.parse(String(init?.body)));
    const next = replies.shift();
    if (next instanceof Response) return next;
    return new Response(JSON.stringify({ model: "fake-model", stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(next) }] }), { status: 200 });
  }) as typeof fetch;
  return { calls, fetchImpl };
}

const post = (body: unknown, jwt = "good-jwt") =>
  new Request("https://x.test/functions/v1/twin", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(jwt ? { Authorization: `Bearer ${jwt}` } : {}) },
    body: JSON.stringify(body),
  });
// deno-lint-ignore no-explicit-any
const run = async (state: State, body: unknown, net = claude([]), jwt = "good-jwt", reports: any[] = []) => {
  // deno-lint-ignore no-explicit-any
  const res = await handleTwin(post(body, jwt), { db: fakeDb(state) as any, fetch: net.fetchImpl, report: (e, x) => reports.push({ e, x }) });
  return { status: res.status, body: await res.json() };
};
const opts = { sanitizeOps: false, sanitizeResources: false };

Deno.test({ name: "gates: sign-in, action, switch, consent, key", ...opts, fn: async () => {
  assert.equal((await run(setup(), { action: "build" }, claude([]), "")).status, 401);
  assert.equal((await run(setup(), { action: "build" }, claude([]), "bad-jwt")).status, 401);
  assert.equal((await run(setup(), { action: "hack" })).status, 400);
  assert.deepEqual((await run(setup({ enabled: false }), { action: "build" })).body, { error: "disabled" });
  const noConsent = setup();
  noConsent.tables.ai_consents = [{ user_id: UID, purpose: "twin", revoked_at: "2026-10-01" }];
  assert.deepEqual((await run(noConsent, { action: "ask", message: "hi" })).body, { error: "no_consent" });
  const s = setup();
  Deno.env.delete("CLAUDE_API_KEY");
  assert.deepEqual((await run(s, { action: "build" })), { status: 503, body: { error: "no_api_key" } });
}});

Deno.test({ name: "build: needs 10 answers before spending anything", ...opts, fn: async () => {
  const s = setup({ answers: Array.from({ length: MIN_ANSWERS - 1 }, (_, i) => answer(i)) });
  const net = claude([persona]);
  const r = await run(s, { action: "build" }, net);
  assert.deepEqual(r, { status: 409, body: { error: "not_enough_answers", have: 9, need: 10 } });
  assert.equal(net.calls.length, 0);
  assert.ok(!s.rpcCalls.some((c) => c.name === "check_and_increment_rate_limit"));
}});

Deno.test({ name: "build: portrait from the answers, cleaned up, saved", ...opts, fn: async () => {
  const s = setup();
  const net = claude([persona]);
  const r = await run(s, { action: "build" }, net);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.answers_used, 12);
  assert.deepEqual(r.body.portrait.traits.map((t: { key: string }) => t.key), [...TRAIT_KEYS]);
  assert.equal(r.body.portrait.traits[0].score, -100); // clamped, first one wins
  assert.equal(r.body.portrait.traits[2].score, 0); // missing axis = unclear
  assert.equal(r.body.portrait.values.length, 1);
  assert.equal(s.tables.user_personas.length, 1);
  const req = net.calls[0];
  assert.equal(req.model, "claude-sonnet-5-5");
  assert.deepEqual(req.thinking, { type: "disabled" });
  const sent = JSON.stringify(req);
  assert.ok(sent.includes("My honest answer 3"));
  assert.ok(!sent.includes(UID), "the user id never goes to the model");
  const limitCall = s.rpcCalls.find((c) => c.name === "check_and_increment_rate_limit");
  assert.equal(limitCall?.args.p_action, "twin_build");
}});

Deno.test({ name: "build: a broken portrait is not saved; model errors are reported without content", ...opts, fn: async () => {
  const s = setup();
  // deno-lint-ignore no-explicit-any
  const reports: any[] = [];
  const r = await run(s, { action: "build" }, claude([{ ...persona, summary_de: "kurz" }]), "good-jwt", reports);
  assert.deepEqual(r, { status: 502, body: { error: "model_failed" } });
  assert.equal(s.tables.user_personas.length, 0);
  assert.deepEqual(reports[0].x, { action: "build", reason: "summary_de length" });

  const r2 = await run(setup(), { action: "build" }, claude([new Response('{"type":"error"}', { status: 400 })]), "good-jwt", reports);
  assert.deepEqual(r2, { status: 502, body: { error: "model_failed" } });
  assert.deepEqual(reports[1].x, { action: "build", status: 400 });
}});

Deno.test({ name: "limits: over the limit -> 429, limit check broken -> no model call", ...opts, fn: async () => {
  const net = claude([persona]);
  assert.deepEqual((await run(setup({ rate: "limited" }), { action: "build" }, net)).body, { error: "rate_limited" });
  assert.deepEqual((await run(setup({ rate: "error" }), { action: "build" }, net)).body, { error: "rate_limit_unavailable" });
  assert.equal(net.calls.length, 0);
}});

Deno.test({ name: "ask: needs a portrait, sends history, stores both messages", ...opts, fn: async () => {
  const s = setup();
  assert.deepEqual((await run(s, { action: "ask", message: "Was denkst du über KI?" })).body, { error: "no_persona" });
  s.tables.user_personas = [{ user_id: UID, twin_prompt: persona.twin_prompt }];
  assert.equal((await run(s, { action: "ask", message: "   " })).status, 400);
  assert.equal((await run(s, { action: "ask", message: "x".repeat(501) })).status, 400);
  s.tables.twin_messages.push(
    { user_id: UID, role: "twin", content: "orphan" },
    { user_id: UID, role: "user", content: "Hallo" },
    { user_id: UID, role: "twin", content: "Hi, ich bin dein Zwilling." },
  );
  const net = claude([{ reply: "Ich glaube, ich würde KI erst mal testen. https://spam.example" }]);
  const r = await run(s, { action: "ask", message: "Was denkst du über KI?" }, net);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.reply, "Ich glaube, ich würde KI erst mal testen.");
  const req = net.calls[0];
  assert.equal(req.model, "claude-haiku-5-5");
  assert.deepEqual((req.messages as Row[]).map((m) => m.role), ["user", "assistant", "user"]);
  assert.match(String(req.system), /You answer briefly and directly/);
  assert.equal(s.tables.twin_messages.length, 5);
}});

Deno.test({ name: "predict: options only, one guess per card, never sees the answer to that card", ...opts, fn: async () => {
  const s = setup();
  s.tables.user_personas = [{ user_id: UID, twin_prompt: persona.twin_prompt }];
  s.answers.push({ ...answer(99), question_id: QID, answer: "THE REAL ANSWER", choice_label: "B" });
  assert.equal((await run(s, { action: "predict", question_id: "not-a-uuid" })).status, 400);
  assert.equal((await run(s, { action: "predict", question_id: QID_OPEN })).status, 400);

  const bad = await run(s, { action: "predict", question_id: QID }, claude([{ choice: 7, reason_de: "", reason_ar: "", reason_en: "" }]));
  assert.deepEqual(bad, { status: 502, body: { error: "model_failed" } });

  const net = claude([{ choice: 1, reason_de: "Ich glaube, ich nehme B.", reason_ar: "أتوقع أختار ب.", reason_en: "I think I'd pick B." }]);
  const r = await run(s, { action: "predict", question_id: QID }, net);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.choice, 1);
  assert.equal(r.body.actual, 1);
  const sent = JSON.stringify(net.calls[0]);
  assert.ok(sent.includes("0: A") && sent.includes("2: C"));
  assert.ok(!sent.includes("THE REAL ANSWER"), "the answer to this card is excluded");

  const again = claude([]);
  const r2 = await run(s, { action: "predict", question_id: QID }, again);
  assert.equal(r2.body.existing, true);
  assert.equal(again.calls.length, 0);
}});

Deno.test("logic: answers format, history, replies, guesses, schemas", () => {
  const { text, used } = formatAnswers([
    { answered_at: "2026-10-18T09:00:00Z", question_type: "dilemma", topic: "ai", question: "Q  one?", answer: "A\none", choice_label: "Yes" },
    { answered_at: "2026-10-17T09:00:00Z", question_type: "memory", topic: null, question: "Q two?", answer: "x".repeat(500), choice_label: null },
  ], 120);
  assert.equal(used, 1);
  assert.equal(text, "- [2026-10-18 · dilemma · ai] Q: Q one? | picked: Yes | A: A one");

  assert.deepEqual(toHistory([
    { role: "twin", content: "a" }, { role: "user", content: "b" }, { role: "user", content: "c" },
    { role: "twin", content: "d" }, { role: "user", content: "e" },
  ]), [{ role: "user", content: "c" }, { role: "assistant", content: "d" }]);

  assert.equal(validateReply({ reply: "" }), null);
  assert.equal([...(validateReply({ reply: "ج".repeat(900) }) ?? "")].length, 800);
  assert.equal(validatePrediction({ choice: 2, reason_de: "x" }, 3)?.choice, 2);
  assert.equal(validatePrediction({ choice: 3 }, 3), null);
  assert.equal(validatePrediction({ choice: 1.5 }, 3), null);
  assert.ok("error" in validatePersona(null));

  const forbidden = ["minLength", "maxLength", "maxItems", "minItems", "minimum", "maximum", "pattern"];
  const walk = (node: unknown) => {
    if (!node || typeof node !== "object") return;
    const o = node as Record<string, unknown>;
    if (o.type === "object") assert.equal(o.additionalProperties, false);
    for (const k of forbidden) assert.ok(!(k in o), k);
    Object.values(o).forEach(walk);
  };
  [PERSONA_SCHEMA, REPLY_SCHEMA, PREDICT_SCHEMA].forEach(walk);
});
