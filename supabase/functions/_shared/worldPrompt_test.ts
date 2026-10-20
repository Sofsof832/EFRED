// Deno tests for worldPrompt.ts — what reaches the admin list.
//   deno test supabase/functions/_shared/worldPrompt_test.ts
import { strict as assert } from "node:assert";
import type { Headline } from "./news.ts";
import { ALL_LANE_TOPICS, buildUserPrompt, DRAFTS_SCHEMA, LANE_TOPICS, SYSTEM_PROMPT, validateDrafts } from "./worldPrompt.ts";

const headlines: Headline[] = [
  { feedId: "bbc-world", source: "BBC", lane: 1, lang: "en", title: "Ceasefire talks resume", link: "https://bbc.com/1", summary: "Talks resume in Cairo.", publishedAt: "2026-10-19T08:00:00.000Z" },
  { feedId: "kicker", source: "kicker", lane: 2, lang: "de", title: "Bayern gewinnt", link: "https://kicker.de/2", summary: "", publishedAt: null },
  { feedId: "verge-ai", source: "The Verge", lane: 3, lang: "en", title: "New AI model", link: "https://verge.com/3", summary: "", publishedAt: null },
];

const good = (over: Record<string, unknown> = {}) => ({
  headline_index: 0,
  topic: "war_peace",
  question_type: "judgment",
  text_de: "Sollten Länder mehr für Friedensgespräche tun?",
  text_ar: "تتوقع الدول لازم تسوي أكثر عشان محادثات السلام؟",
  text_en: "Should countries do more for peace talks?",
  context_de: "Die Gespräche wurden in Kairo wieder aufgenommen.",
  context_ar: "رجعت المحادثات في القاهرة.",
  context_en: "Talks resumed in Cairo.",
  options: [
    { de: "Ja", ar: "إي", en: "Yes", emoji: "👍" },
    { de: "Kommt drauf an", ar: "على حسب", en: "It depends", emoji: "🤔" },
    { de: "Nein", ar: "لا", en: "No", emoji: "👎" },
  ],
  sensitivity: "high",
  rationale: "Peace talks are the top story today.",
  ...over,
});

Deno.test("a well-formed draft passes, cleaned up", () => {
  const { drafts, rejected } = validateDrafts({ drafts: [good({ text_de: "  Sollten   Länder mehr für Frieden tun?  " })] }, headlines);
  assert.equal(rejected.length, 0);
  assert.equal(drafts.length, 1);
  assert.equal(drafts[0].text_de, "Sollten Länder mehr für Frieden tun?");
  assert.equal(drafts[0].headline.link, "https://bbc.com/1");
  assert.equal(drafts[0].answer_options?.length, 3);
  assert.equal(drafts[0].answer_options?.[0].emoji, "👍");
});

Deno.test("open questions: empty options -> null", () => {
  const { drafts } = validateDrafts({ drafts: [good({ options: [] })] }, headlines);
  assert.equal(drafts[0].answer_options, null);
});

Deno.test("rejects what the model can get wrong", () => {
  const cases: [Record<string, unknown>, RegExp][] = [
    [{ headline_index: 9 }, /unknown headline_index/],
    [{ topic: "gossip" }, /unknown topic/],
    [{ topic: "sport" }, /does not fit card 1/],
    [{ question_type: "quiz" }, /unknown question_type/],
    [{ text_ar: "Should countries do more for peace talks?" }, /no Arabic script/],
    [{ text_en: "Read more at https://x.com now please" }, /link or mention/],
    [{ text_de: "Kurz" }, /text_de length/],
    [{ text_de: "x".repeat(161) }, /text_de length/],
    [{ context_en: "y".repeat(401) }, /context_en too long/],
    [{ options: [{ de: "Ja", ar: "إي", en: "Yes", emoji: "👍" }] }, /1 options/],
    [{ options: [{ de: "", ar: "إي", en: "Yes", emoji: "" }, { de: "Nein", ar: "لا", en: "No", emoji: "" }] }, /option label length/],
  ];
  for (const [over, reason] of cases) {
    const { drafts, rejected } = validateDrafts({ drafts: [good(over)] }, headlines);
    assert.equal(drafts.length, 0, JSON.stringify(over));
    assert.match(rejected[0].reason, reason);
  }
});

Deno.test("one question per headline; unknown sensitivity counts as high", () => {
  const { drafts, rejected } = validateDrafts({
    drafts: [good(), good({ text_en: "Another take on the same story?" }), good({
      headline_index: 1, topic: "sport", question_type: "prediction",
      text_de: "Wird Bayern diese Saison Meister?", text_ar: "تتوقع بايرن ياخذ الدوري؟", text_en: "Will Bayern win the league?",
      sensitivity: "whatever",
    })],
  }, headlines);
  assert.equal(drafts.length, 2);
  assert.match(rejected[0].reason, /same headline/);
  assert.equal(drafts[1].sensitivity, "high");
});

Deno.test("garbage in -> nothing out", () => {
  assert.deepEqual(validateDrafts(null, headlines), { drafts: [], rejected: [] });
  assert.deepEqual(validateDrafts({ drafts: "no" }, headlines), { drafts: [], rejected: [] });
});

Deno.test("prompt lists every headline with its index and card, and the counts", () => {
  const p = buildUserPrompt(headlines, { 1: 3, 2: 2, 3: 1 }, ["Old question?"]);
  assert.match(p, /Write 3 questions for card 1, 2 for card 2 and 1 for card 3/);
  assert.match(p, /\[0\] \(card 1, BBC, en, 2026-10-19 08:00 UTC\) Ceasefire talks resume — Talks resume in Cairo\./);
  assert.match(p, /\[2\] \(card 3, The Verge, en, undated\) New AI model/);
  assert.match(p, /- Old question\?/);
  assert.match(SYSTEM_PROMPT, /GULF dialect/);
});

Deno.test("schema follows the structured-output rules", () => {
  const forbidden = ["minLength", "maxLength", "maxItems", "minItems", "minimum", "maximum", "pattern"];
  const walk = (node: unknown, path: string) => {
    if (!node || typeof node !== "object") return;
    const o = node as Record<string, unknown>;
    if (o.type === "object") assert.equal(o.additionalProperties, false, `${path} needs additionalProperties: false`);
    for (const k of forbidden) assert.ok(!(k in o), `${path} uses ${k}`);
    for (const [k, v] of Object.entries(o)) walk(v, `${path}.${k}`);
  };
  walk(DRAFTS_SCHEMA, "schema");
  assert.deepEqual(ALL_LANE_TOPICS, [...LANE_TOPICS[1], ...LANE_TOPICS[2], ...LANE_TOPICS[3]]);
});
