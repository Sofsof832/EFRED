// lib/dailyFive.ts — the 5-card Heute day, app side (supabase/sql/
// daily_five.sql). Pure helpers, no React, no Supabase — unit-tested in
// lib/__tests__/dailyFive.test.ts.
//
//   1 🌍 Welt heute · 2 ⚽ Sport & Stars · 3 🤖 KI & Zukunft
//   4 🔥 Deine Meinung · 5 📖 Deine Geschichte
//
// The app never assumes how many cards a day has: getDaily() returns 3
// (switch off) or 5 (switch on) — or, mid-switch, anything in between — and
// every helper here works from the question itself (its topic and type),
// not from its slot number.
import type { Lang } from "./i18n";

export type Lane = 1 | 2 | 3;
export type CardKind = "world" | "sport" | "ai" | "opinion" | "story";

// Must match public.daily_lane_for_topic() — dailyFive.test.ts reads the
// SQL file and compares.
export const LANE_TOPICS: Record<Lane, readonly string[]> = {
  1: ["world", "politics", "war_peace", "economy", "climate", "society", "health"],
  2: ["sport", "stars", "culture", "internet"],
  3: ["ai", "tech", "future"],
};

export function laneForTopic(topic: string | null | undefined): Lane | null {
  if (!topic) return null;
  for (const lane of [1, 2, 3] as Lane[]) if (LANE_TOPICS[lane].includes(topic)) return lane;
  return null;
}

export const STORY_TYPES: readonly string[] = ["memory", "confession"];

export interface DailyQuestionLike {
  question_type?: string | null;
  topic?: string | null;
}

// A story card: written answer up to STORY_MAX_LENGTH, no countdown.
export function isStoryQuestion(q: DailyQuestionLike | null | undefined): boolean {
  if (!q) return false;
  return q.topic === "story" || STORY_TYPES.includes(q.question_type ?? "");
}

// Which card look a question gets. Lane questions are recognised by their
// topic everywhere; "opinion" (card 4) only on a 5-card day — a 3-card day
// keeps the classic question-type look.
export function cardKindFor(q: DailyQuestionLike | null | undefined, cardsToday: number): CardKind | null {
  if (!q) return null;
  const lane = laneForTopic(q.topic);
  if (lane === 1) return "world";
  if (lane === 2) return "sport";
  if (lane === 3) return "ai";
  if (cardsToday < 5) return null;
  return isStoryQuestion(q) ? "story" : "opinion";
}

export const DEFAULT_ANSWER_MAX_LENGTH = 150;
export const STORY_MAX_LENGTH = 500;

export function answerLimitFor(q: DailyQuestionLike | null | undefined): number {
  return isStoryQuestion(q) ? STORY_MAX_LENGTH : DEFAULT_ANSWER_MAX_LENGTH;
}

// Stories get time; everything else keeps the soft 90 s round (Block 2B:
// running out never sends anything).
export function usesTimer(q: DailyQuestionLike | null | undefined): boolean {
  return !isStoryQuestion(q);
}

// "Karte abwerfen": once a day on 3 cards, twice on 5 — so a war or
// politics card never has to be answered.
export function skipsPerDay(cardsToday: number): number {
  return cardsToday >= 5 ? 2 : 1;
}

// ── Answer options (questions.answer_options / answers.choice) ─────
export interface AnswerOption { de: string; ar: string; en: string; emoji?: string }

// Same rules as public.is_valid_answer_options(); anything else -> null
// (the card then simply has no chips).
export function parseAnswerOptions(raw: unknown): AnswerOption[] | null {
  if (!Array.isArray(raw) || raw.length < 2 || raw.length > 4) return null;
  const out: AnswerOption[] = [];
  for (const o of raw) {
    if (!o || typeof o !== "object") return null;
    const r = o as Record<string, unknown>;
    if (typeof r.de !== "string" || typeof r.ar !== "string" || typeof r.en !== "string") return null;
    if (!r.de.trim() || !r.ar.trim() || !r.en.trim()) return null;
    const opt: AnswerOption = { de: r.de.trim(), ar: r.ar.trim(), en: r.en.trim() };
    if (typeof r.emoji === "string" && r.emoji.trim()) opt.emoji = r.emoji.trim();
    out.push(opt);
  }
  return out;
}

export function optionLabel(opt: AnswerOption, lang: Lang): string {
  return lang === "AR" ? opt.ar : lang === "EN" ? opt.en : opt.de;
}

export function optionChipText(opt: AnswerOption, lang: Lang): string {
  return opt.emoji ? `${opt.emoji} ${optionLabel(opt, lang)}` : optionLabel(opt, lang);
}

export interface ChoiceSplitRow { choice: number; votes: number }
export interface ChoiceSplit { counts: number[]; total: number; percents: number[] }

// Percent per option that always adds up to 100 (largest remainder), 0s
// when nobody has picked yet. Rows for an index outside the options are
// ignored.
export function choiceSplit(rows: ChoiceSplitRow[] | null | undefined, optionCount: number): ChoiceSplit {
  const counts = Array.from({ length: Math.max(0, optionCount) }, () => 0);
  for (const r of rows ?? []) {
    const i = Number(r.choice);
    const v = Number(r.votes);
    if (Number.isInteger(i) && i >= 0 && i < counts.length && Number.isFinite(v) && v > 0) counts[i] += v;
  }
  const total = counts.reduce((a, b) => a + b, 0);
  if (total === 0) return { counts, total, percents: counts.map(() => 0) };
  const exact = counts.map((c) => (c * 100) / total);
  const percents = exact.map(Math.floor);
  let left = 100 - percents.reduce((a, b) => a + b, 0);
  const order = exact
    .map((x, i) => ({ i, frac: x - Math.floor(x), c: counts[i] }))
    .sort((a, b) => b.frac - a.frac || b.c - a.c || a.i - b.i);
  for (const o of order) {
    if (left <= 0) break;
    percents[o.i] += 1;
    left -= 1;
  }
  return { counts, total, percents };
}

// "Die andere Seite": the best answer from someone who picked differently
// — most reactions, ties to the list order (Heute's list is newest first).
// Null when the player picked nothing or nobody disagrees yet.
export function pickOtherSide<T extends { id: string; choice?: number | null; reactionCount: number; isOwn?: boolean }>(
  answers: T[],
  myChoice: number | null | undefined,
): T | null {
  if (myChoice === null || myChoice === undefined) return null;
  let best: T | null = null;
  for (const a of answers) {
    if (a.isOwn || a.choice === null || a.choice === undefined || a.choice === myChoice) continue;
    if (!best || a.reactionCount > best.reactionCount) best = a;
  }
  return best;
}

// ── "Worum geht's?" + source on current questions ──────────────────
export interface NewsFieldsLike {
  news_context_de?: string | null;
  news_context_ar?: string | null;
  news_context_en?: string | null;
  news_source_name?: string | null;
  news_source_url?: string | null;
  valid_until?: string | null;
}

export function contextFor(q: NewsFieldsLike | null | undefined, lang: Lang): string | null {
  if (!q) return null;
  const pick = lang === "AR" ? q.news_context_ar : lang === "EN" ? q.news_context_en : q.news_context_de;
  const text = (pick ?? q.news_context_en ?? q.news_context_de ?? "").trim();
  return text || null;
}

export function sourceFor(q: NewsFieldsLike | null | undefined): { name: string; url: string } | null {
  const url = q?.news_source_url?.trim();
  if (!url || !/^https:\/\/[^\s]+$/i.test(url)) return null;
  let name = q?.news_source_name?.trim() ?? "";
  if (!name) {
    try { name = new URL(url).hostname.replace(/^www\./, ""); } catch { name = url; }
  }
  return { name, url };
}

// A question with a last day is "aktuell" (gets the 🔴 Aktuell badge).
export function isCurrentQuestion(q: NewsFieldsLike | null | undefined): boolean {
  return !!q?.valid_until;
}

// ── Admin text form for answer options ─────────────────────────────
// One option per line: "👍 Ja | إي | Yes" (emoji optional). Empty -> null
// (open question); anything not 2-4 well-formed lines -> "invalid".
// No Unicode property escapes on purpose (not every RN JS engine has them).
const LETTERS = /[A-Za-z0-9\u00C0-\u024F\u0600-\u06FF]/;
const chars = (s: string) => [...s].length;

export function parseOptionLines(text: string): AnswerOption[] | null | "invalid" {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) return null;
  if (lines.length < 2 || lines.length > 4) return "invalid";
  const out: AnswerOption[] = [];
  for (const line of lines) {
    const parts = line.split("|").map((p) => p.trim());
    if (parts.length !== 3) return "invalid";
    let [de] = parts;
    const [, ar, en] = parts;
    let emoji: string | undefined;
    const m = /^(\S+)\s+(.+)$/.exec(de);
    if (m && !LETTERS.test(m[1])) {
      emoji = m[1];
      de = m[2].trim();
    }
    for (const label of [de, ar, en]) if (chars(label) < 1 || chars(label) > 40) return "invalid";
    if (emoji && chars(emoji) > 8) return "invalid";
    out.push(emoji ? { de, ar, en, emoji } : { de, ar, en });
  }
  return out;
}

export function optionsToLines(opts: AnswerOption[] | null | undefined): string {
  return (opts ?? []).map((o) => `${o.emoji ? `${o.emoji} ` : ""}${o.de} | ${o.ar} | ${o.en}`).join("\n");
}
