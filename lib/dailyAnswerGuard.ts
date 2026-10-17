// lib/dailyAnswerGuard.ts
// One daily answer per (account, question, publication day) — client half of
// the rule whose real guarantee is the partial unique index + trigger in
// supabase/sql/daily_answer_publication.sql. Pure helpers, no React/Supabase
// imports, so lib/__tests__/dailyAnswerGuard.test.ts can test them.
//
// "Publication day" = questions.daily_date for Heute (today) / the archived
// day for a Weekly-Archive catch-up; on the server answers.daily_date,
// validated against daily_question_log. A question can be published again
// on a later day and is then answerable again — so nothing on the client
// may key "already answered" on the question id alone.
//
// The bug this closes (Block 2B manual test): answeredQuestionIds is
// device-local and not reloaded on login; a guest draft held by the signup
// gate was restored for an account that had already answered, and could be
// sent again. Heute now asks the server for THIS publication before
// restoring and again right before saving; the DB index catches anything
// that still slips through (two devices, a race, older app versions).

export const DAILY_ANSWER_UNIQUE_INDEX = "idx_answers_one_per_user_per_daily_publication";

// ── answeredQuestionIds entries ─────────────────────────────────────────
// Stored as "<questionId>@<YYYY-MM-DD>". Entries written by older app
// versions are bare question ids; they can't say which publication they
// were for, so they are ignored by hasAnsweredPublication (the server check
// is the authority) and still removed by question id.
export function publicationKey(questionId: string, dailyDate: string | null | undefined): string {
  return `${questionId}@${dailyDate ?? ""}`;
}

export function hasAnsweredPublication(
  keys: readonly string[],
  questionId: string | null | undefined,
  dailyDate: string | null | undefined
): boolean {
  if (!questionId || !dailyDate) return false;
  return keys.includes(publicationKey(questionId, dailyDate));
}

export function questionIdOfKey(key: string): string {
  const at = key.indexOf("@");
  return at < 0 ? key : key.slice(0, at);
}

export function removeKeysForQuestions(keys: readonly string[], questionIds: readonly string[]): string[] {
  return keys.filter((k) => !questionIds.includes(questionIdOfKey(k)));
}

// ── Guest draft after login ─────────────────────────────────────────────
export type DraftRestoreDecision =
  | "restore"              // same publication, account hasn't answered it -> put the draft back
  | "show_existing_answer" // same publication, account already answered -> drop draft, show results
  | "drop";                // draft belongs to another question/publication -> drop silently (unchanged)

export interface DraftRef {
  questionId: string;
  // Absent on drafts saved by older app versions: matched by question only.
  dailyDate?: string | null;
}

// alreadyAnswered: true/false from the server for this publication; null
// when the check failed — the draft is then restored as before, and the
// pre-save check plus the DB index stay the guard.
export function decideDraftRestore(
  draft: DraftRef,
  current: { questionId: string; dailyDate: string | null | undefined },
  alreadyAnswered: boolean | null
): DraftRestoreDecision {
  if (!current.questionId || draft.questionId !== current.questionId) return "drop";
  if (draft.dailyDate && current.dailyDate && draft.dailyDate !== current.dailyDate) return "drop";
  return alreadyAnswered === true ? "show_existing_answer" : "restore";
}

// ── Server errors ───────────────────────────────────────────────────────
type PgLikeError = { code?: unknown; message?: unknown; details?: unknown };
const textOf = (e: PgLikeError) =>
  `${typeof e.message === "string" ? e.message : ""} ${typeof e.details === "string" ? e.details : ""}`;

// The insert hit the one-answer-per-publication index (SQLSTATE 23505 on
// THIS index — any other unique violation is not ours to reinterpret).
export function isDuplicateDailyAnswerError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as PgLikeError;
  return e.code === "23505" && textOf(e).includes(DAILY_ANSWER_UNIQUE_INDEX);
}

// The trigger rejected the publication day (not a publication of this
// question inside the answer window — daily_answer_publication.sql raises
// SQLSTATE 22023). Certainly nothing was saved.
export function isInvalidDailyDateError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as PgLikeError;
  return e.code === "22023" && textOf(e).includes("Invalid daily_date");
}

// answers.daily_date doesn't exist yet (app shipped before the migration
// ran, or the migration was rolled back with the column dropped). Postgres
// reports an unknown column in a filter as 42703; PostgREST reports an
// unknown column in an insert body as PGRST204. Callers then retry without
// the column, so the app keeps working in either deploy order.
export function isMissingDailyDateColumnError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as PgLikeError;
  return (e.code === "42703" || e.code === "PGRST204") && textOf(e).includes("daily_date");
}
