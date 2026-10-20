// supabase/functions/_shared/worldPrompt.ts
// What the model is asked for the KI-Vorschläge, the JSON shape it must
// answer in, and the checks every draft passes before it reaches the admin
// list (world_question_drafts). Pure — no network, no database.
import type { Headline, Lane } from "./news.ts";
import { codePoints } from "./claude.ts";

export const LANE_TOPICS: Record<Lane, string[]> = {
  1: ["world", "politics", "war_peace", "economy", "climate", "society", "health"],
  2: ["sport", "stars", "culture", "internet"],
  3: ["ai", "tech", "future"],
};
export const ALL_LANE_TOPICS = [...LANE_TOPICS[1], ...LANE_TOPICS[2], ...LANE_TOPICS[3]];
export const QUESTION_TYPES = [
  "hypothetical", "confession", "memory", "dilemma", "hot_take",
  "prediction", "persuade", "superlative", "judgment", "perspective",
] as const;
export type Sensitivity = "low" | "medium" | "high";

export function laneOfTopic(topic: string): Lane | null {
  if (LANE_TOPICS[1].includes(topic)) return 1;
  if (LANE_TOPICS[2].includes(topic)) return 2;
  if (LANE_TOPICS[3].includes(topic)) return 3;
  return null;
}

export const SYSTEM_PROMPT = `You write the daily "world cards" for EFRED (إفرض), a social question game.
Players live mostly in the Gulf / Arab world and in Germany and play in German, Arabic or English.
Every day they answer five questions; three of them are about what is happening in the world right now:
card 1 "Welt heute" (news, politics, war & peace, economy, climate, society, health),
card 2 "Sport & Stars" (sport, celebrities, music/film/series, internet culture),
card 3 "KI & Zukunft" (AI, technology, the future).

From the headlines you get, write short questions that make people give a REAL opinion or tell a REAL story
about the news — the kind of question friends would actually argue about over dinner.

Rules (all of them, always):
- Base every question on exactly one of the given headlines. Use only facts the headline or its summary states.
  Never invent numbers, quotes, names or events. If a headline is unclear or unverified, skip it.
- Two kinds are welcome, also for war and politics:
  (a) human questions — how it touches you, what you feel, what you would do, a story from your life;
  (b) clear pro/contra questions about decisions, policies, principles or public actions
      (e.g. "Should countries …?", "Is it right that …?").
- Never ask which side someone is on in a conflict, never ask to judge a people, nation, ethnicity or religion,
  never glorify violence, no graphic detail, no question about religion or sexuality,
  nothing about private individuals or children. Public figures only about their public actions, never mocking.
- Neutral wording: no loaded words, no side's framing. A pro/contra question on a contested issue always gets a
  neutral middle option (e.g. "It depends").
- Each question stands alone (someone who missed the news still understands it) and is short:
  at most 140 characters in German.
- context_*: one or two neutral sentences ("Worum geht's?") with what happened — only what the headline says,
  no judgement, at most 260 characters.
- options: for yes/no or A-vs-B questions 2–4 options, each at most 3 words plus one fitting emoji;
  for open questions (stories, "what would you…") an empty array.
- Languages: German with informal "du". Arabic in natural GULF dialect as people in the UAE / Saudi Arabia / Kuwait
  talk (e.g. "شنو رايك…", "المفروض…", "تتوقع…", "لو…") — not news-style Modern Standard Arabic. English casual.
  All three versions say the same thing.
- question_type: hot_take (strong opinion), judgment (is it right/fair), dilemma (trade-off), prediction (will …),
  perspective (how do you see …), hypothetical (if you …), memory or confession (personal story),
  superlative (the best/most …), persuade (convince me …).
- sensitivity: high for war, terror, deaths, disasters, elections, anything religion-adjacent;
  medium for political or economic disputes; low for sport, culture, tech and everyday life.
- rationale: one short English sentence why this headline makes a good question today.
Only output what the JSON schema asks for.`;

export interface DraftCounts { 1: number; 2: number; 3: number }

export function buildUserPrompt(headlines: Headline[], counts: DraftCounts, recentQuestions: string[]): string {
  const lines = headlines.map((h, i) => {
    const date = h.publishedAt ? h.publishedAt.slice(0, 16).replace("T", " ") + " UTC" : "undated";
    const summary = h.summary ? ` — ${h.summary.slice(0, 220)}` : "";
    return `[${i}] (card ${h.lane}, ${h.source}, ${h.lang}, ${date}) ${h.title}${summary}`;
  });
  const recent = recentQuestions.length > 0
    ? `\nAlready asked recently (do not repeat these topics):\n${recentQuestions.slice(0, 40).map((q) => `- ${q}`).join("\n")}\n`
    : "";
  return `Write ${counts[1]} questions for card 1, ${counts[2]} for card 2 and ${counts[3]} for card 3 — one question per headline,
each on a different story, the most discussed and most human stories first.
Use headline_index to say which headline a question is based on. The topic must fit the card
(card 1: ${LANE_TOPICS[1].join(", ")}; card 2: ${LANE_TOPICS[2].join(", ")}; card 3: ${LANE_TOPICS[3].join(", ")}).
${recent}
Headlines:
${lines.join("\n")}`;
}

// Structured-output schema (Claude API rules: additionalProperties false on
// every object; length limits are enforced in validateDrafts instead).
export const DRAFTS_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["drafts"],
  properties: {
    drafts: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: [
          "headline_index", "topic", "question_type", "text_de", "text_ar", "text_en",
          "context_de", "context_ar", "context_en", "options", "sensitivity", "rationale",
        ],
        properties: {
          headline_index: { type: "integer" },
          topic: { type: "string", enum: ALL_LANE_TOPICS },
          question_type: { type: "string", enum: [...QUESTION_TYPES] },
          text_de: { type: "string" },
          text_ar: { type: "string" },
          text_en: { type: "string" },
          context_de: { type: "string" },
          context_ar: { type: "string" },
          context_en: { type: "string" },
          options: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["de", "ar", "en", "emoji"],
              properties: {
                de: { type: "string" },
                ar: { type: "string" },
                en: { type: "string" },
                emoji: { type: "string" },
              },
            },
          },
          sensitivity: { type: "string", enum: ["low", "medium", "high"] },
          rationale: { type: "string" },
        },
      },
    },
  },
} as const;

export interface RawDraft {
  headline_index: number;
  topic: string;
  question_type: string;
  text_de: string; text_ar: string; text_en: string;
  context_de: string; context_ar: string; context_en: string;
  options: { de: string; ar: string; en: string; emoji: string }[];
  sensitivity: string;
  rationale: string;
}

export interface ValidDraft {
  headline: Headline;
  topic: string;
  question_type: string;
  text_de: string; text_ar: string; text_en: string;
  context_de: string | null; context_ar: string | null; context_en: string | null;
  answer_options: { de: string; ar: string; en: string; emoji?: string }[] | null;
  sensitivity: Sensitivity;
  rationale: string;
}

const ARABIC = /[\u0600-\u06FF]/;
const tidy = (s: unknown) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim() : "");

// Everything the database checks (world_question_drafts constraints) plus
// what the model could get wrong: unknown headline, topic on the wrong
// card, a second question on the same headline, missing Arabic script,
// links or mentions inside the text.
export function validateDrafts(
  raw: unknown,
  headlines: Headline[],
): { drafts: ValidDraft[]; rejected: { index: number; reason: string }[] } {
  const drafts: ValidDraft[] = [];
  const rejected: { index: number; reason: string }[] = [];
  // deno-lint-ignore no-explicit-any
  const list: any[] = Array.isArray((raw as any)?.drafts) ? (raw as any).drafts : [];
  const usedHeadline = new Set<number>();
  list.forEach((d, i) => {
    const fail = (reason: string) => rejected.push({ index: i, reason });
    const hi = Number(d?.headline_index);
    const headline = Number.isInteger(hi) ? headlines[hi] : undefined;
    if (!headline) return fail("unknown headline_index");
    if (usedHeadline.has(hi)) return fail("second question on the same headline");
    const topic = tidy(d?.topic);
    const lane = laneOfTopic(topic);
    if (!lane) return fail(`unknown topic ${topic}`);
    if (lane !== headline.lane) return fail(`topic ${topic} does not fit card ${headline.lane}`);
    const qtype = tidy(d?.question_type);
    if (!(QUESTION_TYPES as readonly string[]).includes(qtype)) return fail(`unknown question_type ${qtype}`);
    const text_de = tidy(d?.text_de), text_ar = tidy(d?.text_ar), text_en = tidy(d?.text_en);
    for (const [lang, t, max] of [["de", text_de, 160], ["ar", text_ar, 200], ["en", text_en, 160]] as const) {
      const n = codePoints(t);
      if (n < 8 || n > max) return fail(`text_${lang} length ${n}`);
      if (/https?:\/\/|www\.|@\w/i.test(t)) return fail(`text_${lang} contains a link or mention`);
    }
    if (!ARABIC.test(text_ar)) return fail("text_ar has no Arabic script");
    const ctx = (s: unknown) => { const t = tidy(s); return t ? t : null; };
    const context_de = ctx(d?.context_de), context_ar = ctx(d?.context_ar), context_en = ctx(d?.context_en);
    for (const [lang, t] of [["de", context_de], ["ar", context_ar], ["en", context_en]] as const) {
      if (t && codePoints(t) > 400) return fail(`context_${lang} too long`);
    }
    let answer_options: ValidDraft["answer_options"] = null;
    const opts = Array.isArray(d?.options) ? d.options : [];
    if (opts.length === 1 || opts.length > 4) return fail(`${opts.length} options`);
    if (opts.length >= 2) {
      answer_options = [];
      for (const o of opts) {
        const de = tidy(o?.de), ar = tidy(o?.ar), en = tidy(o?.en), emoji = tidy(o?.emoji);
        if ([de, ar, en].some((s) => codePoints(s) < 1 || codePoints(s) > 40)) return fail("option label length");
        const opt: { de: string; ar: string; en: string; emoji?: string } = { de, ar, en };
        if (emoji && codePoints(emoji) <= 8) opt.emoji = emoji;
        answer_options.push(opt);
      }
    }
    const sensitivity = (["low", "medium", "high"].includes(tidy(d?.sensitivity)) ? tidy(d?.sensitivity) : "high") as Sensitivity;
    usedHeadline.add(hi);
    drafts.push({
      headline, topic, question_type: qtype, text_de, text_ar, text_en,
      context_de, context_ar, context_en, answer_options, sensitivity,
      rationale: tidy(d?.rationale).slice(0, 300),
    });
  });
  return { drafts, rejected };
}
