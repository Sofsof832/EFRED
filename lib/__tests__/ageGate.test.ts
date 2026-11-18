// Signup age check (lib/ageGate.ts) — Baustein 4 of the product analysis.
import { describe, it, expect } from "@jest/globals";
import { checkBirthYear, toWesternDigits } from "../ageGate";
import { MIN_AGE } from "../legal";

const NOW = new Date(2026, 10, 12); // 12 Nov 2026

describe("checkBirthYear", () => {
  it("lets through a year that guarantees the minimum age", () => {
    expect(checkBirthYear(String(2026 - MIN_AGE - 1), NOW)).toBe("ok");
    expect(checkBirthYear("1990", NOW)).toBe("ok");
  });

  it("turns away a year where the player may still be younger", () => {
    // Born in 2009: 16 or 17 in 2026 — the safe side is "too young".
    expect(checkBirthYear(String(2026 - MIN_AGE), NOW)).toBe("too_young");
    expect(checkBirthYear("2015", NOW)).toBe("too_young");
  });

  it("rejects anything that isn't a plausible four-digit year", () => {
    for (const v of ["", "98", "19988", "abcd", "2030", "1850"]) {
      expect(checkBirthYear(v, NOW)).toBe("invalid");
    }
  });

  it("ignores surrounding spaces", () => {
    expect(checkBirthYear(" 1995 ", NOW)).toBe("ok");
  });
});

describe("toWesternDigits", () => {
  it("maps Eastern Arabic and Persian digits", () => {
    expect(toWesternDigits("١٩٩٨")).toBe("1998");
    expect(toWesternDigits("۲۰۰۵")).toBe("2005");
    expect(toWesternDigits("1998")).toBe("1998");
  });
});
