// lib/answerLanguage.ts
// Language comparison on answers ("So antwortet die Welt"): every answer
// carries answers.language (de|ar|en). These helpers group, count and
// order answers so the reader's own language comes first and the other
// languages are one tap away — pure, so they're tested in
// lib/__tests__/answerLanguage.test.ts.

export type AnswerLang = "de" | "ar" | "en";
export type AppLang = "DE" | "AR" | "EN";
export type LangFilter = "all" | AnswerLang;

export const ANSWER_LANGS: readonly AnswerLang[] = ["de", "ar", "en"];

export const LANG_FLAG: Record<AnswerLang, string> = { de: "🇩🇪", ar: "🌍", en: "🇬🇧" };

export function toAnswerLang(app: AppLang): AnswerLang {
  return app === "AR" ? "ar" : app === "EN" ? "en" : "de";
}

export function isAnswerLang(v: unknown): v is AnswerLang {
  return v === "de" || v === "ar" || v === "en";
}

// Counts per language; unknown/missing languages are not counted.
export function countByLanguage<T extends { language?: string | null }>(rows: T[]): Record<AnswerLang, number> {
  const out: Record<AnswerLang, number> = { de: 0, ar: 0, en: 0 };
  for (const r of rows) if (isAnswerLang(r.language)) out[r.language]++;
  return out;
}

// Filter chips in display order: "all", then the reader's language, then
// the others by how many answers they have (ties keep de, ar, en order).
// Languages with no answers are left out — a chip that shows nothing is noise.
export function languageChips(counts: Record<AnswerLang, number>, own: AnswerLang): LangFilter[] {
  const others = ANSWER_LANGS.filter((l) => l !== own && counts[l] > 0)
    .sort((a, b) => counts[b] - counts[a] || ANSWER_LANGS.indexOf(a) - ANSWER_LANGS.indexOf(b));
  return ["all", ...(counts[own] > 0 ? [own] : []), ...others];
}

// Is a comparison worth showing at all? Only when at least two languages
// have answers.
export function hasLanguageMix(counts: Record<AnswerLang, number>): boolean {
  return ANSWER_LANGS.filter((l) => counts[l] > 0).length >= 2;
}

// "all": own language first, the rest after — stable within each group,
// so the server's order (votes / recency) is kept.
export function applyLanguageFilter<T extends { language?: string | null }>(
  rows: T[], filter: LangFilter, own: AnswerLang,
): T[] {
  if (filter !== "all") return rows.filter((r) => r.language === filter);
  const mine = rows.filter((r) => r.language === own);
  const rest = rows.filter((r) => r.language !== own);
  return [...mine, ...rest];
}
