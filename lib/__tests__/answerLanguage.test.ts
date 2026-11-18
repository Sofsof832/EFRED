import { describe, it, expect } from "@jest/globals";
import {
  applyLanguageFilter, countByLanguage, hasLanguageMix, languageChips, toAnswerLang,
} from "../answerLanguage";

const rows = [
  { id: "1", language: "ar" },
  { id: "2", language: "de" },
  { id: "3", language: "en" },
  { id: "4", language: "ar" },
  { id: "5", language: null },
];

describe("answer language comparison", () => {
  it("maps app language to answer language", () => {
    expect(toAnswerLang("DE")).toBe("de");
    expect(toAnswerLang("AR")).toBe("ar");
    expect(toAnswerLang("EN")).toBe("en");
  });

  it("counts known languages only", () => {
    expect(countByLanguage(rows)).toEqual({ de: 1, ar: 2, en: 1 });
  });

  it("chips: all, own, then others by count; empty languages left out", () => {
    expect(languageChips({ de: 1, ar: 2, en: 1 }, "de")).toEqual(["all", "de", "ar", "en"]);
    expect(languageChips({ de: 0, ar: 2, en: 5 }, "de")).toEqual(["all", "en", "ar"]);
    expect(languageChips({ de: 3, ar: 0, en: 0 }, "ar")).toEqual(["all", "de"]);
  });

  it("mix needs two languages", () => {
    expect(hasLanguageMix({ de: 4, ar: 0, en: 0 })).toBe(false);
    expect(hasLanguageMix({ de: 4, ar: 1, en: 0 })).toBe(true);
  });

  it("all: own language first, order kept inside groups", () => {
    expect(applyLanguageFilter(rows, "all", "ar").map((r) => r.id)).toEqual(["1", "4", "2", "3", "5"]);
    expect(applyLanguageFilter(rows, "en", "de").map((r) => r.id)).toEqual(["3"]);
  });


});
