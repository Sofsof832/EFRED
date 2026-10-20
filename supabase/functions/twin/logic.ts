// supabase/functions/twin/logic.ts
// The KI-Zwilling's prompts, JSON shapes and checks. Pure — no network,
// no database — so it can be tested on its own (twin_test.ts).
//
// What goes to the model: the player's own answers that
// twin_answers_for_ai() (supabase/sql/ai_character.sql) hands out — only
// with consent, never Party answers, sensitive topics only when the player
// ticked that box — plus the question texts. Never the username, the
// e-mail address or the user id.
import { codePoints } from "../_shared/claude.ts";

export const MIN_ANSWERS = 10;

// Per player and day; the twin is a toy, not a chatbot service.
export const LIMITS = {
  build: { max: 3, windowSeconds: 86_400 },
  ask: { max: 30, windowSeconds: 86_400 },
  predict: { max: 12, windowSeconds: 86_400 },
} as const;
export type TwinAction = keyof typeof LIMITS;

// The six axes on the character card; negative = first pole, positive =
// second (labels in lib/i18n.ts, character.traits).
export const TRAIT_KEYS = ["head_heart", "careful_bold", "tradition_new", "me_we", "serious_playful", "calm_fiery"] as const;
export type TraitKey = typeof TRAIT_KEYS[number];

export interface AiAnswer {
  answered_at: string;
  question_type: string | null;
  topic: string | null;
  question: string;
  answer: string;
  choice_label: string | null;
}

const oneLine = (s: unknown) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim() : "");

// One line per answer, newest first, cut at maxChars in total.
export function formatAnswers(rows: AiAnswer[], maxChars: number): { text: string; used: number } {
  const lines: string[] = [];
  let size = 0;
  for (const r of rows) {
    const tags = [String(r.answered_at ?? "").slice(0, 10), r.question_type ?? "", r.topic ?? ""].filter(Boolean).join(" · ");
    const picked = r.choice_label ? ` | picked: ${oneLine(r.choice_label)}` : "";
    const line = `- [${tags}] Q: ${oneLine(r.question)}${picked} | A: ${oneLine(r.answer)}`;
    if (size + line.length + 1 > maxChars) break;
    lines.push(line);
    size += line.length + 1;
  }
  return { text: lines.join("\n"), used: lines.length };
}

const SPECIAL_CATEGORIES = `Never infer, guess or mention: health or illness, religion or belief, political party or a left/right
orientation, ethnicity or "race", sexual orientation or sex life, trade-union membership, criminal matters, or anything
about other people named in the answers. If answers touch such topics, describe only the general way of thinking
(e.g. "weighs both sides before deciding"), never the position or a label.`;

// ── Portrait ("Dein Charakter") ────────────────────────────────
export const PERSONA_SYSTEM = `You read one player's own answers from EFRED, a social question game, and describe how this
person thinks — their character as it shows in these answers — for the player themself to read.
Rules:
- Use only what the answers show. Few or contradictory answers -> say less and set confidence low.
- Warm, honest, respectful, like a good friend holding up a mirror. Second person ("du" in German).
  No diagnosis, no clinical or psychology labels, no judgement, no flattery.
- ${SPECIAL_CATEGORIES}
- No private facts in the output (no names, places, employers, family details), even if an answer mentions them.
- summary_*: 2-4 sentences. German with "du"; Arabic warm and simple (Gulf readers); English casual.
- traits: exactly these keys, each once, score from -100 to 100 (0 = unclear):
  head_heart (-100 decides with the head, +100 with the heart), careful_bold (-100 careful, +100 bold),
  tradition_new (-100 the proven way, +100 the new), me_we (-100 me first, +100 us first),
  serious_playful (-100 serious, +100 playful), calm_fiery (-100 calm, +100 fiery).
- values: the 3 things that matter most to this person, 1-3 words each, in German, Arabic and English.
- style_*: one sentence on how they answer (length, humour, tone, languages they mix).
- twin_prompt: English, 120-250 words, instructions for an AI that should answer exactly like this person:
  how they reason, what they tend to think about common topics, tone, humour, typical length, language habits.
  Same rules: no private facts, nothing from the never-list above.
- confidence: low (under 25 answers or very mixed), medium, high (many consistent answers).
Only output what the JSON schema asks for.`;

const TRILINGUAL = {
  type: "object",
  additionalProperties: false,
  required: ["de", "ar", "en"],
  properties: { de: { type: "string" }, ar: { type: "string" }, en: { type: "string" } },
} as const;

export const PERSONA_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["summary_de", "summary_ar", "summary_en", "traits", "values", "style_de", "style_ar", "style_en", "twin_prompt", "confidence"],
  properties: {
    summary_de: { type: "string" },
    summary_ar: { type: "string" },
    summary_en: { type: "string" },
    traits: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["key", "score"],
        properties: { key: { type: "string", enum: [...TRAIT_KEYS] }, score: { type: "integer" } },
      },
    },
    values: { type: "array", items: TRILINGUAL },
    style_de: { type: "string" },
    style_ar: { type: "string" },
    style_en: { type: "string" },
    twin_prompt: { type: "string" },
    confidence: { type: "string", enum: ["low", "medium", "high"] },
  },
} as const;

export interface Portrait {
  summary_de: string; summary_ar: string; summary_en: string;
  traits: { key: TraitKey; score: number }[];
  values: { de: string; ar: string; en: string }[];
  style_de: string; style_ar: string; style_en: string;
  confidence: "low" | "medium" | "high";
}

export function buildPersonaPrompt(answersText: string, used: number): string {
  return `These are ${used} answers of the same player, newest first.\n\n${answersText}`;
}

const clampScore = (n: unknown) => {
  const x = Math.round(Number(n));
  return Number.isFinite(x) ? Math.max(-100, Math.min(100, x)) : 0;
};
const within = (s: string, min: number, max: number) => codePoints(s) >= min && codePoints(s) <= max;

export function validatePersona(raw: unknown): { portrait: Portrait; twinPrompt: string } | { error: string } {
  // deno-lint-ignore no-explicit-any
  const r = raw as any;
  if (!r || typeof r !== "object") return { error: "not an object" };
  const summary = { de: oneLine(r.summary_de), ar: oneLine(r.summary_ar), en: oneLine(r.summary_en) };
  for (const [k, v] of Object.entries(summary)) if (!within(v, 20, 900)) return { error: `summary_${k} length` };
  const style = { de: oneLine(r.style_de), ar: oneLine(r.style_ar), en: oneLine(r.style_en) };
  for (const [k, v] of Object.entries(style)) if (!within(v, 5, 400)) return { error: `style_${k} length` };
  const twinPrompt = typeof r.twin_prompt === "string" ? r.twin_prompt.trim() : "";
  if (!within(twinPrompt, 80, 3000)) return { error: "twin_prompt length" };
  // Every axis exactly once; missing ones count as "unclear" (0).
  const byKey = new Map<string, number>();
  for (const t of Array.isArray(r.traits) ? r.traits : []) {
    if (t && (TRAIT_KEYS as readonly string[]).includes(t.key) && !byKey.has(t.key)) byKey.set(t.key, clampScore(t.score));
  }
  const traits = TRAIT_KEYS.map((key) => ({ key, score: byKey.get(key) ?? 0 }));
  const values = (Array.isArray(r.values) ? r.values : [])
    .map((v: unknown) => {
      // deno-lint-ignore no-explicit-any
      const o = v as any;
      return { de: oneLine(o?.de), ar: oneLine(o?.ar), en: oneLine(o?.en) };
    })
    .filter((v: { de: string; ar: string; en: string }) => within(v.de, 1, 40) && within(v.ar, 1, 40) && within(v.en, 1, 40))
    .slice(0, 3);
  const confidence = ["low", "medium", "high"].includes(r.confidence) ? r.confidence : "low";
  return {
    portrait: {
      summary_de: summary.de, summary_ar: summary.ar, summary_en: summary.en,
      traits, values,
      style_de: style.de, style_ar: style.ar, style_en: style.en,
      confidence,
    },
    twinPrompt,
  };
}

// ── Chat ("Frag deinen Zwilling") ──────────────────────────────
export function twinChatSystem(twinPrompt: string, answersText: string): string {
  return `You are the "KI-Zwilling" (AI twin) of one EFRED player, chatting with that same player in the app.
Answer the way this player would: first person, with their typical opinions, reasoning, tone and length, based ONLY
on the profile and the player's real answers below.
- If their answers don't cover something, answer in their spirit and say it is a guess ("Ich glaube, ich würde …").
- You are not the player and not a human. If asked, say you are their AI twin, built from their answers.
- Never invent private facts (names, places, family, job). ${SPECIAL_CATEGORIES.replace(/\n/g, " ")}
- 1-3 sentences, like they write. Reply in the language of the player's last message (German, Arabic or English).
- Nothing hateful, sexual, violent or dangerous; no medical, legal or financial advice — you may say what "you" would do.
- Plain text only, no links.

PROFILE (how the player thinks):
${twinPrompt}

THE PLAYER'S REAL ANSWERS (newest first):
${answersText || "(none yet)"}`;
}

export const REPLY_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["reply"],
  properties: { reply: { type: "string" } },
} as const;

export const MAX_MESSAGE = 500;
export const MAX_REPLY = 800;

export function cleanMessage(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.replace(/\s+/g, " ").trim();
  return within(s, 1, MAX_MESSAGE) ? s : null;
}

export function validateReply(raw: unknown): string | null {
  // deno-lint-ignore no-explicit-any
  const text = typeof (raw as any)?.reply === "string" ? (raw as any).reply : "";
  const s = text.replace(/https?:\/\/\S+/gi, "").replace(/[ \t]+/g, " ").trim();
  if (codePoints(s) < 1) return null;
  return codePoints(s) > MAX_REPLY ? [...s].slice(0, MAX_REPLY - 1).join("") + "…" : s;
}

// ── Guess ("Dein Zwilling hätte … gewählt") ────────────────────
export interface OptionLike { de: string; ar: string; en: string; emoji?: string }

export function predictSystem(twinPrompt: string, answersText: string): string {
  return `You are the AI twin of one EFRED player. Predict which option this player will pick for a new question,
based ONLY on their profile and their earlier answers. Give the option index and one short line why, in first person
as the twin ("Ich glaube, ich nehme …"), in German, Arabic (simple, Gulf readers) and English, at most 120 characters each.
${SPECIAL_CATEGORIES}

PROFILE:
${twinPrompt}

EARLIER ANSWERS (newest first):
${answersText || "(none)"}`;
}

export function predictUser(question: string, options: OptionLike[]): string {
  return `Question: ${oneLine(question)}\nOptions:\n${options.map((o, i) => `${i}: ${oneLine(o.en || o.de)}`).join("\n")}`;
}

export const PREDICT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["choice", "reason_de", "reason_ar", "reason_en"],
  properties: {
    choice: { type: "integer" },
    reason_de: { type: "string" },
    reason_ar: { type: "string" },
    reason_en: { type: "string" },
  },
} as const;

export function parseOptions(raw: unknown): OptionLike[] | null {
  if (!Array.isArray(raw) || raw.length < 2 || raw.length > 4) return null;
  const out: OptionLike[] = [];
  for (const o of raw) {
    // deno-lint-ignore no-explicit-any
    const r = o as any;
    if (!r || typeof r.de !== "string" || typeof r.ar !== "string" || typeof r.en !== "string") return null;
    out.push({ de: r.de, ar: r.ar, en: r.en, ...(typeof r.emoji === "string" ? { emoji: r.emoji } : {}) });
  }
  return out;
}

export function validatePrediction(raw: unknown, optionCount: number): { choice: number; reason: { de: string; ar: string; en: string } } | null {
  // deno-lint-ignore no-explicit-any
  const r = raw as any;
  const choice = Number(r?.choice);
  if (!Number.isInteger(choice) || choice < 0 || choice >= optionCount) return null;
  const cut = (s: unknown) => {
    const t = oneLine(s).replace(/https?:\/\/\S+/gi, "").trim();
    return codePoints(t) > 140 ? [...t].slice(0, 139).join("") + "…" : t;
  };
  return { choice, reason: { de: cut(r?.reason_de), ar: cut(r?.reason_ar), en: cut(r?.reason_en) } };
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Stored chat rows (oldest first) -> alternating turns that start with the
// player and end with the twin, so the new message can follow.
export function toHistory(rows: { role: string; content: string }[]): { role: "user" | "assistant"; content: string }[] {
  const turns: { role: "user" | "assistant"; content: string }[] = [];
  for (const r of rows) {
    const role = r.role === "twin" ? "assistant" : r.role === "user" ? "user" : null;
    if (!role || typeof r.content !== "string" || !r.content.trim()) continue;
    if (turns.length === 0 && role === "assistant") continue;
    if (turns.length > 0 && turns[turns.length - 1].role === role) turns[turns.length - 1] = { role, content: r.content };
    else turns.push({ role, content: r.content });
  }
  if (turns.length > 0 && turns[turns.length - 1].role === "user") turns.pop();
  return turns;
}
