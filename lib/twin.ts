// lib/twin.ts — "Dein Charakter" + KI-Zwilling, app side. Pure helpers,
// no React, no Supabase — unit-tested in lib/__tests__/twin.test.ts.
// Server side: supabase/sql/ai_character.sql (consent, storage, stats)
// and supabase/functions/twin (the AI actions).
import type { Lang } from "./i18n";

// Stored with every consent (ai_consents.policy_version). Change it
// whenever the consent text (t.twin.consentPoints) or the privacy policy
// section for the twin changes, so it is clear which text was agreed to.
export const TWIN_CONSENT_VERSION = "2026-10-19-entwurf";

// Must match TRAIT_KEYS in supabase/functions/twin/logic.ts (twin.test.ts
// reads that file and compares).
export const TRAIT_KEYS = ["head_heart", "careful_bold", "tradition_new", "me_we", "serious_playful", "calm_fiery"] as const;
export type TraitKey = typeof TRAIT_KEYS[number];

export interface Trilingual { de: string; ar: string; en: string }

export interface TwinPortrait {
  summary_de: string; summary_ar: string; summary_en: string;
  traits: { key: TraitKey; score: number }[];
  values: Trilingual[];
  style_de: string; style_ar: string; style_en: string;
  confidence: "low" | "medium" | "high";
}

export interface TwinStatusLike {
  enabled: boolean;
  consent: { include_sensitive: boolean } | null;
  persona: { built_at: string; answers_used: number } | null;
  eligible_answers: number;
  min_answers: number;
}

export interface CharacterStatsLike {
  answers: number;
  choices: number;
  with_majority: number;
  twin_guesses: number;
  twin_hits: number;
}

export const pick = (t: Trilingual | null | undefined, lang: Lang): string =>
  !t ? "" : lang === "AR" ? t.ar || t.en || t.de : lang === "EN" ? t.en || t.de : t.de || t.en;

export function portraitText(p: TwinPortrait, lang: Lang): { summary: string; style: string; values: string[] } {
  return {
    summary: pick({ de: p.summary_de, ar: p.summary_ar, en: p.summary_en }, lang),
    style: pick({ de: p.style_de, ar: p.style_ar, en: p.style_en }, lang),
    values: (p.values ?? []).map((v) => pick(v, lang)).filter(Boolean),
  };
}

// -100..100 -> 0..1 along the bar (first pole left in LTR).
export function traitPosition(score: unknown): number {
  const n = Number(score);
  if (!Number.isFinite(n)) return 0.5;
  return (Math.max(-100, Math.min(100, n)) + 100) / 200;
}

// Every axis once, in the fixed order; unknown or missing = 0 (unclear).
export function orderedTraits(traits: { key: string; score: number }[] | null | undefined): { key: TraitKey; score: number }[] {
  const by = new Map<string, number>();
  for (const t of traits ?? []) if (!by.has(t.key)) by.set(t.key, Number(t.score) || 0);
  return TRAIT_KEYS.map((key) => ({ key, score: by.get(key) ?? 0 }));
}

// Share of decisions with the majority — only once there are enough
// (counted server-side: questions with at least 3 votes).
export const MIN_MAJORITY_CHOICES = 5;
export function majorityShare(s: CharacterStatsLike | null | undefined): number | null {
  if (!s || s.choices < MIN_MAJORITY_CHOICES) return null;
  return Math.round((s.with_majority / s.choices) * 100);
}
export function majorityKind(pct: number): "team" | "own" | "rebel" {
  return pct >= 60 ? "team" : pct >= 40 ? "own" : "rebel";
}

export function twinAccuracy(s: CharacterStatsLike | null | undefined): { hits: number; guesses: number } | null {
  if (!s || s.twin_guesses < 1) return null;
  return { hits: s.twin_hits, guesses: s.twin_guesses };
}

// What the twin section shows. "paused": switched off by the admins after
// the player had agreed — what exists stays visible and deletable, no new
// AI calls.
export type TwinStage = "hidden" | "paused" | "intro" | "collecting" | "ready_to_build" | "active";
export function twinStage(st: TwinStatusLike | null | undefined): TwinStage {
  if (!st) return "hidden";
  if (!st.enabled) return st.consent ? "paused" : "hidden";
  if (!st.consent) return "intro";
  if (st.persona) return "active";
  return st.eligible_answers >= st.min_answers ? "ready_to_build" : "collecting";
}

// The twin can guess on Heute only with everything in place.
export function twinCanGuess(st: TwinStatusLike | null | undefined): boolean {
  return !!st && st.enabled && !!st.consent && !!st.persona;
}

export type TwinErrorKind = "rate_limited" | "model_failed" | "unavailable" | "not_enough" | "failed" | "offline";
// Server error codes (supabase/functions/twin/handler.ts) -> message key.
export function twinErrorKind(reason: string | null | undefined): TwinErrorKind {
  switch (reason) {
    case "rate_limited": return "rate_limited";
    case "model_failed": return "model_failed";
    case "not_enough_answers": return "not_enough";
    case "disabled": case "no_api_key": case "not_set_up": case "rate_limit_unavailable": case "no_consent": case "no_persona":
      return "unavailable";
    case "offline": return "offline";
    default: return "failed";
  }
}
