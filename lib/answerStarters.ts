// lib/answerStarters.ts
// Heute answer preparation (Block 2B): a question-type-specific placeholder
// plus a couple of tappable sentence starters, so a blank input isn't the
// first thing a player has to solve. Purely optional — tapping a starter
// only pre-fills the input, nothing is required. Copy lives in
// lib/i18n.ts (home.answerPrompts); this file only picks and applies it.

export interface AnswerPrompt {
  placeholder: string;
  starters: string[];
}

// Unknown/missing question_type falls back to the generic placeholder with
// no starters rather than to some other type's wording.
export function answerPromptFor(
  prompts: Record<string, AnswerPrompt>,
  questionType: string | null | undefined,
  fallbackPlaceholder: string
): AnswerPrompt {
  const p = questionType ? prompts[questionType] : undefined;
  return p ?? { placeholder: fallbackPlaceholder, starters: [] };
}

// Starters are only offered while the input is empty, so applying one never
// overwrites typed text. Trailing space so the player can keep typing.
export function applyStarter(current: string, starter: string, maxLength: number): string {
  if (current.trim()) return current;
  return `${starter} `.slice(0, maxLength);
}
