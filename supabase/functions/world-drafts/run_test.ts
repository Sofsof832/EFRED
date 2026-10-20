// Deno tests for runWorldDrafts (run.ts) with a fake database and a fake
// network — no Supabase, no Claude API, no news sites are contacted.
//   deno test --allow-env supabase/functions/world-drafts/run_test.ts
// CLAUDE_API_KEY is set to a dummy value inside the test process only.
import { strict as assert } from "node:assert";
import { runWorldDrafts } from "./run.ts";
import { ANTHROPIC_MESSAGES_URL } from "../_shared/claude.ts";

type Row = Record<string, unknown>;

// Just enough of supabase-js's query builder for run.ts.
class FakeDb {
  tables: Record<string, Row[]> = { world_question_drafts: [], admin_flags: [], push_tokens: [] };
  now = new Date();
  from(table: string) { return new FakeQuery(this, table); }
}

// A thenable, like supabase-js builders: `await` runs the query.
class FakeQuery {
  private filters: ((r: Row) => boolean)[] = [];
  private countOnly = false;
  private limitN = Infinity;
  private upsertRows: Row[] | null = null;
  private conflict = "";
  constructor(private db: FakeDb, private table: string) {}
  select(_cols?: string, opts?: { count?: string; head?: boolean }) { if (opts?.head) this.countOnly = true; return this; }
  gte(col: string, v: string) { this.filters.push((r) => String(r[col]) >= v); return this; }
  eq(col: string, v: unknown) { this.filters.push((r) => r[col] === v); return this; }
  in(col: string, vs: unknown[]) { this.filters.push((r) => vs.includes(r[col])); return this; }
  limit(n: number) { this.limitN = n; return this; }
  upsert(rows: Row[], opts: { onConflict: string; ignoreDuplicates: boolean }) {
    assert.equal(opts.ignoreDuplicates, true);
    this.upsertRows = rows;
    this.conflict = opts.onConflict;
    return this;
  }
  then<A, B>(ok?: ((v: { data: unknown; count?: number | null; error: null }) => A) | null, bad?: ((e: unknown) => B) | null) {
    return Promise.resolve(this.run()).then(ok, bad);
  }
  private run() {
    const rows = this.db.tables[this.table] ??= [];
    if (this.upsertRows) {
      const inserted: Row[] = [];
      for (const r of this.upsertRows) {
        if (rows.some((x) => x[this.conflict] === r[this.conflict])) continue;
        const row = { id: crypto.randomUUID(), created_at: this.db.now.toISOString(), ...r };
        rows.push(row);
        inserted.push(row);
      }
      return { data: inserted.map((r) => ({ id: r.id })), error: null };
    }
    const hit = rows.filter((r) => this.filters.every((f) => f(r)));
    if (this.countOnly) return { data: null, count: hit.length, error: null };
    return { data: hit.slice(0, this.limitN), error: null };
  }
}

const NOW = new Date("2026-10-19T15:10:00Z");
const rss = (items: [string, string][]) =>
  `<rss><channel>${items.map(([title, link]) =>
    `<item><title>${title}</title><link>${link}</link><pubDate>Mon, 19 Oct 2026 09:00:00 GMT</pubDate></item>`).join("")}</channel></rss>`;
const FEEDS: Record<string, string> = {
  "https://feeds.bbci.co.uk/news/world/rss.xml": rss([["Ceasefire talks resume in Cairo", "https://www.bbc.com/news/a1"]]),
  "https://feeds.bbci.co.uk/sport/rss.xml": rss([["Club wins the cup final", "https://www.bbc.com/sport/b2"]]),
  "https://www.theverge.com/rss/ai-artificial-intelligence/index.xml": rss([["Lab releases new AI model", "https://www.theverge.com/c3"]]),
};

const draft = (i: number, topic: string, de: string, ar: string, en: string) => ({
  headline_index: i, topic, question_type: "hot_take", text_de: de, text_ar: ar, text_en: en,
  context_de: "", context_ar: "", context_en: "", options: [], sensitivity: "medium", rationale: "test",
});

interface Net {
  fetch: typeof fetch;
  claudeBodies: Record<string, unknown>[];
  claudeHeaders: Headers[];
  pushes: unknown[];
  feedCalls: number;
}

function fakeNet(claude: () => Response): Net {
  const net: Net = { fetch: null as unknown as typeof fetch, claudeBodies: [], claudeHeaders: [], pushes: [], feedCalls: 0 };
  // A fake fetch: async so it returns a Promise like the real one.
  // deno-lint-ignore require-await
  net.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url === ANTHROPIC_MESSAGES_URL) {
      net.claudeBodies.push(JSON.parse(String(init?.body)));
      net.claudeHeaders.push(new Headers(init?.headers));
      return claude();
    }
    if (url === "https://exp.host/--/api/v2/push/send") {
      net.pushes.push(...JSON.parse(String(init?.body)));
      return new Response("{}", { status: 200 });
    }
    net.feedCalls++;
    const body = FEEDS[url];
    return body ? new Response(body, { status: 200 }) : new Response("gone", { status: 404 });
  }) as typeof fetch;
  return net;
}

const claudeOk = (drafts: unknown[]) => () =>
  new Response(JSON.stringify({
    model: "claude-sonnet-5-5", stop_reason: "end_turn",
    content: [{ type: "text", text: JSON.stringify({ drafts }) }],
  }), { status: 200, headers: { "content-type": "application/json" } });

const THREE = [
  draft(0, "war_peace", "Sollten Gespräche Vorrang vor allem haben?", "تتوقع المحادثات لازم تكون أهم شي؟", "Should talks come before everything else?"),
  draft(1, "sport", "Ist ein Pokalsieg mehr wert als die Liga?", "الكاس أهم من الدوري برايك؟", "Is a cup win worth more than the league?"),
  draft(2, "ai", "Würdest du einem neuen KI-Modell vertrauen?", "تثق في موديل ذكاء اصطناعي جديد؟", "Would you trust a brand-new AI model?"),
  draft(2, "sport", "Zweite Frage zur selben Schlagzeile?", "سؤال ثاني عن نفس الخبر؟", "A second question on the same headline?"),
];

function setup() {
  Deno.env.set("CLAUDE_API_KEY", "dummy-test-value");
  Deno.env.delete("ANTHROPIC_API_KEY");
  Deno.env.delete("NEWS_FEEDS");
  Deno.env.delete("WORLD_DRAFTS_MODEL");
  Deno.env.set("WORLD_DRAFTS_PER_CARD", "1,1,1");
  const db = new FakeDb();
  db.now = NOW;
  db.tables.admin_flags.push({ user_id: "admin-1", is_admin: true }, { user_id: "user-2", is_admin: false });
  db.tables.push_tokens.push({ user_id: "admin-1", expo_push_token: "ExponentPushToken[admin]" }, { user_id: "user-2", expo_push_token: "ExponentPushToken[user]" });
  return db;
}
// deno-lint-ignore no-explicit-any
const asClient = (db: FakeDb) => db as any;
const opts = { sanitizeOps: false, sanitizeResources: false };

Deno.test({ name: "happy path: headlines -> checked drafts -> pending rows -> admin push", ...opts, fn: async () => {
  const db = setup();
  const net = fakeNet(claudeOk(THREE));
  const r = await runWorldDrafts(asClient(db), { trigger: "cron", force: false, now: NOW }, { fetch: net.fetch });

  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.created, 3);
  assert.equal(r.headlines, 3);
  assert.equal(r.rejected.length, 1);
  assert.equal(r.failed_feeds.length, 9); // the other default feeds answer 404 here

  const rows = db.tables.world_question_drafts;
  assert.equal(rows.length, 3);
  for (const row of rows) {
    assert.equal(row.status, "pending");
    assert.equal(row.valid_from, "2026-10-20");
    assert.equal(row.valid_until, "2026-10-22");
    assert.match(String(row.content_key), /^news:[0-9a-f]{64}$/);
    assert.match(String(row.source_url), /^https:\/\//);
    assert.equal(row.model, "claude-sonnet-5-5");
  }
  assert.deepEqual(rows.map((x) => x.topic).sort(), ["ai", "sport", "war_peace"]);

  // The model call: structured output, no thinking, key only in the header.
  const body = net.claudeBodies[0];
  assert.equal(body.model, "claude-sonnet-5-5");
  assert.deepEqual(body.thinking, { type: "disabled" });
  // deno-lint-ignore no-explicit-any
  assert.equal((body.output_config as any).format.type, "json_schema");
  assert.equal(net.claudeHeaders[0].get("x-api-key"), "dummy-test-value");
  assert.equal(net.claudeHeaders[0].get("anthropic-version"), "2023-06-01");
  assert.ok(!JSON.stringify(body).includes("dummy-test-value"));

  // Only admins get the push, with the route the app knows.
  assert.equal(net.pushes.length, 1);
  // deno-lint-ignore no-explicit-any
  const push = net.pushes[0] as any;
  assert.equal(push.to, "ExponentPushToken[admin]");
  assert.deepEqual(push.data, { type: "world_drafts" });
  assert.match(push.body, /3 neue Weltfragen/);
}});

Deno.test({ name: "the same headlines never come back (content_key)", ...opts, fn: async () => {
  const db = setup();
  await runWorldDrafts(asClient(db), { trigger: "cron", force: false, now: NOW }, { fetch: fakeNet(claudeOk(THREE)).fetch });
  const net = fakeNet(claudeOk(THREE));
  const r = await runWorldDrafts(asClient(db), { trigger: "admin", force: true, now: NOW }, { fetch: net.fetch });
  assert.equal(r.skipped, "no_headlines");
  assert.equal(net.claudeBodies.length, 0);
  assert.equal(db.tables.world_question_drafts.length, 3);
}});

Deno.test({ name: "spend guards: cooldown and daily cap, force skips both", ...opts, fn: async () => {
  const db = setup();
  db.tables.world_question_drafts.push({ id: "x", content_key: "news:old", created_at: new Date(NOW.getTime() - 5 * 60_000).toISOString() });
  const net = fakeNet(claudeOk(THREE));
  const cool = await runWorldDrafts(asClient(db), { trigger: "admin", force: false, now: NOW }, { fetch: net.fetch });
  assert.equal(cool.skipped, "cooldown");
  assert.equal(net.feedCalls + net.claudeBodies.length, 0);

  const db2 = setup();
  for (let i = 0; i < 30; i++) {
    db2.tables.world_question_drafts.push({ id: `d${i}`, content_key: `news:${i}`, created_at: "2026-10-19T01:00:00.000Z" });
  }
  const cap = await runWorldDrafts(asClient(db2), { trigger: "cron", force: false, now: NOW }, { fetch: net.fetch });
  assert.equal(cap.skipped, "daily_cap");

  const forced = await runWorldDrafts(asClient(db2), { trigger: "admin", force: true, now: NOW }, { fetch: net.fetch });
  assert.equal(forced.created, 3);
}});

Deno.test({ name: "no key, model errors: nothing is created", ...opts, fn: async () => {
  const db = setup();
  Deno.env.delete("CLAUDE_API_KEY");
  const net = fakeNet(claudeOk(THREE));
  const noKey = await runWorldDrafts(asClient(db), { trigger: "cron", force: false, now: NOW }, { fetch: net.fetch });
  assert.equal(noKey.error, "no_api_key");
  assert.equal(net.feedCalls, 0);

  Deno.env.set("CLAUDE_API_KEY", "dummy-test-value");
  const bad = fakeNet(() => new Response('{"type":"error","error":{"type":"invalid_request_error"}}', { status: 400 }));
  const r = await runWorldDrafts(asClient(db), { trigger: "cron", force: false, now: NOW }, { fetch: bad.fetch });
  assert.equal(r.error, "model_failed");
  assert.match(String(r.detail), /claude 400/);
  assert.equal(db.tables.world_question_drafts.length, 0);
  assert.equal(bad.pushes.length, 0);

  const refusal = fakeNet(() => new Response(JSON.stringify({ stop_reason: "refusal", content: [] }), { status: 200 }));
  const r2 = await runWorldDrafts(asClient(db), { trigger: "cron", force: false, now: NOW }, { fetch: refusal.fetch });
  assert.equal(r2.error, "model_failed");
  assert.equal(db.tables.world_question_drafts.length, 0);
}});
