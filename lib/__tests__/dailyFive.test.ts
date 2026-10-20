// The 5-card day, app side (lib/dailyFive.ts) — and that it agrees with the
// database (supabase/sql/daily_five.sql) where both encode the same rule.
import { describe, it, expect } from "@jest/globals";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  LANE_TOPICS, laneForTopic, isStoryQuestion, cardKindFor, answerLimitFor, usesTimer, skipsPerDay,
  parseAnswerOptions, optionLabel, optionChipText, choiceSplit, pickOtherSide, contextFor, sourceFor,
  isCurrentQuestion, STORY_MAX_LENGTH, DEFAULT_ANSWER_MAX_LENGTH, parseOptionLines, optionsToLines,
} from "../dailyFive";

const root = join(__dirname, "..", "..");
const sql = readFileSync(join(root, "supabase/sql/daily_five.sql"), "utf8");

describe("lanes", () => {
  it("match public.daily_lane_for_topic() in daily_five.sql", () => {
    const fn = sql.slice(sql.indexOf("create or replace function public.daily_lane_for_topic"));
    for (const lane of [1, 2, 3] as const) {
      const re = new RegExp(`when p_topic in \\(([^)]*)\\) then ${lane}::smallint`);
      const listed = (re.exec(fn)?.[1] ?? "").split(",").map((s) => s.trim().replace(/'/g, ""));
      expect(listed).toEqual([...LANE_TOPICS[lane]]);
    }
  });
  it("every lane topic is allowed by the questions_topic_check constraint", () => {
    const check = /questions_topic_check check \(\s*topic is null or topic in \(([^)]*)\)/m.exec(sql)?.[1] ?? "";
    for (const t of Object.values(LANE_TOPICS).flat()) expect(check).toContain(`'${t}'`);
    expect(check).toContain("'story'");
  });
  it("match the KI-Vorschläge lanes in supabase/functions/_shared/worldPrompt.ts", () => {
    const src = readFileSync(join(root, "supabase/functions/_shared/worldPrompt.ts"), "utf8");
    const block = src.slice(src.indexOf("export const LANE_TOPICS"));
    for (const lane of [1, 2, 3] as const) {
      const m = new RegExp(`${lane}: \\[([^\\]]*)\\]`).exec(block);
      const listed = (m?.[1] ?? "").split(",").map((x) => x.trim().replace(/"/g, "")).filter(Boolean);
      expect(listed).toEqual([...LANE_TOPICS[lane]]);
    }
  });
  it("maps topics to cards", () => {
    expect(laneForTopic("war_peace")).toBe(1);
    expect(laneForTopic("stars")).toBe(2);
    expect(laneForTopic("future")).toBe(3);
    expect(laneForTopic("story")).toBeNull();
    expect(laneForTopic(null)).toBeNull();
    expect(laneForTopic("gossip")).toBeNull();
  });
});

describe("card kinds", () => {
  it("lane questions keep their card look on any day", () => {
    expect(cardKindFor({ topic: "politics", question_type: "hot_take" }, 3)).toBe("world");
    expect(cardKindFor({ topic: "sport", question_type: "memory" }, 5)).toBe("sport");
    expect(cardKindFor({ topic: "ai" }, 5)).toBe("ai");
  });
  it("general questions are Meinung/Story only on a 5-card day", () => {
    expect(cardKindFor({ topic: null, question_type: "dilemma" }, 5)).toBe("opinion");
    expect(cardKindFor({ topic: null, question_type: "memory" }, 5)).toBe("story");
    expect(cardKindFor({ topic: "story", question_type: "hypothetical" }, 5)).toBe("story");
    expect(cardKindFor({ topic: null, question_type: "dilemma" }, 3)).toBeNull();
    expect(cardKindFor(null, 5)).toBeNull();
  });
  it("stories get 500 characters and no countdown", () => {
    expect(isStoryQuestion({ question_type: "confession" })).toBe(true);
    expect(answerLimitFor({ question_type: "memory" })).toBe(STORY_MAX_LENGTH);
    expect(answerLimitFor({ question_type: "hot_take" })).toBe(DEFAULT_ANSWER_MAX_LENGTH);
    expect(usesTimer({ question_type: "memory" })).toBe(false);
    expect(usesTimer({ question_type: "hot_take", topic: "war_peace" })).toBe(true);
  });
  it("two discards on a 5-card day, one otherwise", () => {
    expect(skipsPerDay(5)).toBe(2);
    expect(skipsPerDay(3)).toBe(1);
    expect(skipsPerDay(0)).toBe(1);
  });
});

describe("answer options", () => {
  const opts = [{ de: "Ja", ar: "إي", en: "Yes", emoji: "👍" }, { de: "Nein", ar: "لا", en: "No" }];
  it("parses valid options and rejects everything else", () => {
    expect(parseAnswerOptions(opts)).toEqual(opts);
    expect(parseAnswerOptions(null)).toBeNull();
    expect(parseAnswerOptions([opts[0]])).toBeNull();
    expect(parseAnswerOptions([...opts, ...opts, opts[0]])).toBeNull();
    expect(parseAnswerOptions([{ de: "Ja", ar: "", en: "Yes" }, opts[1]])).toBeNull();
    expect(parseAnswerOptions({ de: "x" })).toBeNull();
  });
  it("labels per language, emoji in front", () => {
    expect(optionLabel(opts[0], "AR")).toBe("إي");
    expect(optionChipText(opts[0], "DE")).toBe("👍 Ja");
    expect(optionChipText(opts[1], "EN")).toBe("No");
  });
});

describe("choiceSplit", () => {
  it("always sums to 100 and keeps the counts", () => {
    const s = choiceSplit([{ choice: 0, votes: 1 }, { choice: 1, votes: 1 }, { choice: 2, votes: 1 }], 3);
    expect(s.total).toBe(3);
    expect(s.percents.reduce((a, b) => a + b, 0)).toBe(100);
    expect(s.counts).toEqual([1, 1, 1]);
  });
  it("rounds like humans expect for 2:1", () => {
    expect(choiceSplit([{ choice: 0, votes: 2 }, { choice: 1, votes: 1 }], 2).percents).toEqual([67, 33]);
  });
  it("is all zeros before the first vote and ignores unknown options", () => {
    expect(choiceSplit([], 3)).toEqual({ counts: [0, 0, 0], total: 0, percents: [0, 0, 0] });
    expect(choiceSplit([{ choice: 7, votes: 4 }], 2).total).toBe(0);
  });
});

describe("pickOtherSide", () => {
  const a = (id: string, choice: number | null, reactionCount: number, isOwn = false) => ({ id, choice, reactionCount, isOwn });
  it("best-reacted answer from a different choice, never the own one", () => {
    const list = [a("me", 0, 9, true), a("x", 0, 5), a("y", 2, 1), a("z", 1, 3)];
    expect(pickOtherSide(list, 0)?.id).toBe("z");
  });
  it("ties go to the earlier (newer) answer", () => {
    expect(pickOtherSide([a("new", 1, 2), a("old", 1, 2)], 0)?.id).toBe("new");
  });
  it("nothing without an own choice or without disagreement", () => {
    expect(pickOtherSide([a("x", 1, 2)], null)).toBeNull();
    expect(pickOtherSide([a("x", 0, 2), a("y", null, 5)], 0)).toBeNull();
  });
});

describe("news fields", () => {
  it("context in the reader's language, with fallback", () => {
    expect(contextFor({ news_context_de: "DE", news_context_en: "EN" }, "AR")).toBe("EN");
    expect(contextFor({ news_context_de: "DE" }, "DE")).toBe("DE");
    expect(contextFor({ news_context_de: "  " }, "DE")).toBeNull();
  });
  it("only https sources, name falls back to the host", () => {
    expect(sourceFor({ news_source_url: "https://www.bbc.com/news/x" })).toEqual({ name: "bbc.com", url: "https://www.bbc.com/news/x" });
    expect(sourceFor({ news_source_name: "kicker", news_source_url: "https://kicker.de/a" })?.name).toBe("kicker");
    expect(sourceFor({ news_source_url: "http://insecure.example" })).toBeNull();
    expect(sourceFor({ news_source_url: "javascript:alert(1)" })).toBeNull();
  });
  it("a question with a last day is current", () => {
    expect(isCurrentQuestion({ valid_until: "2026-10-20" })).toBe(true);
    expect(isCurrentQuestion({ valid_until: null })).toBe(false);
  });
});

describe("admin option lines", () => {
  it("parses emoji + three languages per line", () => {
    expect(parseOptionLines("👍 Ja | إي | Yes\n👎 Nein | لا | No")).toEqual([
      { de: "Ja", ar: "إي", en: "Yes", emoji: "👍" },
      { de: "Nein", ar: "لا", en: "No", emoji: "👎" },
    ]);
  });
  it("emoji is optional, a word in front stays part of the label", () => {
    expect(parseOptionLines("Eher ja | نوعاً ما | Kind of\nNein | لا | No")).toEqual([
      { de: "Eher ja", ar: "نوعاً ما", en: "Kind of" },
      { de: "Nein", ar: "لا", en: "No" },
    ]);
  });
  it("empty = open question, malformed = invalid", () => {
    expect(parseOptionLines("  \n ")).toBeNull();
    expect(parseOptionLines("👍 Ja | إي | Yes")).toBe("invalid");
    expect(parseOptionLines("Ja | Yes\nNein | No")).toBe("invalid");
    expect(parseOptionLines("a|b|c\nd|e|f\ng|h|i\nj|k|l\nm|n|o")).toBe("invalid");
  });
  it("round-trips through optionsToLines", () => {
    const opts = [{ de: "Ja", ar: "إي", en: "Yes", emoji: "👍" }, { de: "Nein", ar: "لا", en: "No" }];
    expect(parseOptionLines(optionsToLines(opts))).toEqual(opts);
  });
});
