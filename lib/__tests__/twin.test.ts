// "Dein Charakter" + KI-Zwilling, app side (lib/twin.ts) — and that it
// agrees with the server (supabase/functions/twin/logic.ts,
// supabase/sql/ai_character.sql) where both encode the same rule.
import { describe, it, expect } from "@jest/globals";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  TRAIT_KEYS, TWIN_CONSENT_VERSION, majorityKind, majorityShare, orderedTraits, pick, portraitText, traitPosition,
  twinAccuracy, twinCanGuess, twinErrorKind, twinStage,
} from "../twin";
import { translations } from "../i18n";

const root = join(__dirname, "..", "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

describe("matches the server", () => {
  it("same six trait axes as the twin function", () => {
    const src = read("supabase/functions/twin/logic.ts");
    const m = /export const TRAIT_KEYS = \[([^\]]*)\]/.exec(src);
    const keys = (m?.[1] ?? "").split(",").map((s) => s.trim().replace(/"/g, "")).filter(Boolean);
    expect(keys).toEqual([...TRAIT_KEYS]);
  });
  it("consent version fits ai_consents.policy_version (1-40 chars) and is what the app sends", () => {
    expect(TWIN_CONSENT_VERSION.length).toBeGreaterThan(0);
    expect(TWIN_CONSENT_VERSION.length).toBeLessThanOrEqual(40);
    expect(read("lib/supabase.ts")).toContain("p_policy_version: TWIN_CONSENT_VERSION");
  });
  it("the sensitive topics left out by default are lane topics the app knows", () => {
    const sql = read("supabase/sql/ai_character.sql");
    expect(sql).toContain("q.topic not in ('politics', 'war_peace', 'health')");
  });
});

describe("texts", () => {
  it("every language labels all six axes and lists the same consent points", () => {
    for (const lang of ["DE", "AR", "EN"] as const) {
      const tw = translations[lang].twin;
      for (const k of TRAIT_KEYS) expect(tw.traits[k]).toHaveLength(2);
      expect(tw.consentPoints).toHaveLength(5);
      // The consent names the processor and the deletion promise in every language.
      expect(tw.consentPoints.join(" ")).toContain("Anthropic");
      expect(tw.suggestions.length).toBeGreaterThan(0);
    }
  });
});

describe("portrait helpers", () => {
  const portrait = {
    summary_de: "DE", summary_ar: "AR", summary_en: "EN",
    traits: [{ key: "me_we" as const, score: 40 }, { key: "head_heart" as const, score: -250 }],
    values: [{ de: "Ehrlichkeit", ar: "الصراحة", en: "Honesty" }],
    style_de: "kurz", style_ar: "قصير", style_en: "short",
    confidence: "low" as const,
  };
  it("text in the reader's language", () => {
    expect(portraitText(portrait, "AR")).toEqual({ summary: "AR", style: "قصير", values: ["الصراحة"] });
    expect(pick({ de: "", ar: "", en: "x" }, "DE")).toBe("x");
    expect(pick(null, "EN")).toBe("");
  });
  it("all six axes in a fixed order, unknown = 0, clamped position", () => {
    const o = orderedTraits(portrait.traits);
    expect(o.map((x) => x.key)).toEqual([...TRAIT_KEYS]);
    expect(o.find((x) => x.key === "careful_bold")?.score).toBe(0);
    expect(traitPosition(-250)).toBe(0);
    expect(traitPosition(0)).toBe(0.5);
    expect(traitPosition(100)).toBe(1);
    expect(traitPosition("x")).toBe(0.5);
  });
});

describe("numbers", () => {
  const stats = (choices: number, with_majority: number, twin_guesses = 0, twin_hits = 0) =>
    ({ answers: 50, choices, with_majority, twin_guesses, twin_hits });
  it("majority share only from 5 decisions on", () => {
    expect(majorityShare(stats(4, 4))).toBeNull();
    expect(majorityShare(stats(8, 6))).toBe(75);
    expect(majorityKind(75)).toBe("team");
    expect(majorityKind(50)).toBe("own");
    expect(majorityKind(20)).toBe("rebel");
  });
  it("twin accuracy once it has guessed", () => {
    expect(twinAccuracy(stats(0, 0))).toBeNull();
    expect(twinAccuracy(stats(0, 0, 4, 3))).toEqual({ hits: 3, guesses: 4 });
  });
});

describe("stages", () => {
  const base = { enabled: true, consent: null, persona: null, eligible_answers: 3, min_answers: 10 };
  it("walks intro -> collecting -> ready -> active, paused when switched off", () => {
    expect(twinStage(null)).toBe("hidden");
    expect(twinStage({ ...base, enabled: false })).toBe("hidden");
    expect(twinStage(base)).toBe("intro");
    const consent = { include_sensitive: false };
    expect(twinStage({ ...base, consent })).toBe("collecting");
    expect(twinStage({ ...base, consent, eligible_answers: 10 })).toBe("ready_to_build");
    const persona = { built_at: "2026-10-19", answers_used: 12 };
    expect(twinStage({ ...base, consent, persona })).toBe("active");
    expect(twinStage({ ...base, enabled: false, consent, persona })).toBe("paused");
  });
  it("guesses only with switch, consent and portrait", () => {
    expect(twinCanGuess({ ...base, consent: { include_sensitive: false } })).toBe(false);
    expect(twinCanGuess({ ...base, consent: { include_sensitive: false }, persona: { built_at: "x", answers_used: 1 } })).toBe(true);
  });
  it("server error codes map to messages", () => {
    expect(twinErrorKind("rate_limited")).toBe("rate_limited");
    expect(twinErrorKind("no_api_key")).toBe("unavailable");
    expect(twinErrorKind("not_enough_answers")).toBe("not_enough");
    expect(twinErrorKind(undefined)).toBe("failed");
  });
});

describe("Heute", () => {
  const src = read("app/(tabs)/index.tsx");
  it("the twin's guess only appears after the own answer", () => {
    expect(src).toContain("{answerOptions && hasAnsweredCurrent && !!effectiveQuestionId && (\n                  <TwinGuess");
  });
  it("the guess is requested after the pick, never before", () => {
    const guess = read("components/TwinGuess.tsx");
    expect(guess).toContain("const can = twinCanGuess(status) && ownChoice !== null;");
  });
});
