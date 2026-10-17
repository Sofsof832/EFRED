// lib/ugcErrors.ts
// Maps the server-side UGC safety errors (App Store readiness, 2026-10-04)
// to one of three kinds, so every screen shows the same localized message
// (translations[lang].safety.*) instead of a generic "failed":
//   - "disallowed": banned-words filter (answer_content_filter.sql for
//      answers; comments/Profile Questions already raised "... contains
//      disallowed language")
//   - "blocked":    block_enforcement.sql — 'Interaction blocked'
//   - "suspended":  user_suspension.sql — 'Account suspended'
// Pure (no React/RN) — unit-tested in lib/__tests__/ugcErrors.test.ts.

export type UgcErrorKind = "disallowed" | "blocked" | "suspended";

function messageOf(err: unknown): string {
  if (!err) return "";
  if (typeof err === "string") return err;
  if (typeof err === "object") {
    const e = err as { message?: unknown; details?: unknown; hint?: unknown };
    return [e.message, e.details, e.hint].filter((x) => typeof x === "string").join(" ");
  }
  return String(err);
}

export function classifyUgcError(err: unknown): UgcErrorKind | null {
  const msg = messageOf(err).toLowerCase();
  if (msg.includes("disallowed language")) return "disallowed";
  if (msg.includes("interaction blocked")) return "blocked";
  if (msg.includes("account suspended")) return "suspended";
  return null;
}

// The localized text for a classified error, or null when the error isn't
// one of these (callers keep their existing generic handling then).
export function ugcErrorMessage(
  err: unknown,
  safety: { disallowedContentMsg: string; interactionBlockedMsg: string; accountSuspendedMsg: string },
): string | null {
  switch (classifyUgcError(err)) {
    case "disallowed": return safety.disallowedContentMsg;
    case "blocked": return safety.interactionBlockedMsg;
    case "suspended": return safety.accountSuspendedMsg;
    default: return null;
  }
}

// Expected safety rejections (filter / block / suspension) are normal
// outcomes, not bugs — they must not be reported to Sentry as errors
// (lib/supabase.ts reportRoomActionFailure checks this).
export function isExpectedSafetyRejection(err: unknown): boolean {
  return classifyUgcError(err) !== null;
}
