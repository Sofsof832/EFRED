// lib/ageGate.ts
// Age check at signup (Baustein 4 of the product analysis). The Terms set a
// minimum age of MIN_AGE; until now nothing in the app asked for it.
//
// Only the birth YEAR is asked (no full date of birth = less personal data).
// With a year alone, someone born in (thisYear - MIN_AGE) may still be
// MIN_AGE - 1 until their birthday, so only years that guarantee MIN_AGE
// today pass. That turns away some players who are already MIN_AGE (born
// late in that year) — deliberately the safe side for an app with user
// content (see the UAE child-safety rules in the analysis).
//
// The year is stored with the terms acceptance in the auth user's metadata
// (lib/supabase.ts auth.signUp) — no schema change.
import { MIN_AGE } from "./legal";

export type BirthYearCheck = "ok" | "too_young" | "invalid";

export function checkBirthYear(input: string, now: Date = new Date()): BirthYearCheck {
  const trimmed = input.trim();
  if (!/^\d{4}$/.test(trimmed)) return "invalid";
  const year = Number(trimmed);
  const thisYear = now.getFullYear();
  if (year > thisYear || year < thisYear - 120) return "invalid";
  // Oldest possible age for this year is thisYear - year; the youngest is
  // one less. Only the youngest case counts.
  return thisYear - year - 1 >= MIN_AGE ? "ok" : "too_young";
}

// Arabic keyboards type Eastern Arabic (٠-٩) or Persian (۰-۹) digits on a
// number pad — map them to 0-9 so the field doesn't silently drop them.
export function toWesternDigits(input: string): string {
  return input
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}
