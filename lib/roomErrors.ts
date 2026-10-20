// lib/roomErrors.ts
// Turns whatever a room action threw (lib/supabase.ts rooms.* — create
// throws "room-actions <status>: <body>", join "room-actions <status>:
// <message>", the others the server's `error` string) into one of a few
// kinds the screens can explain in plain words. Every Party mode used to
// show the same "Raum konnte nicht erstellt werden" / "Ungültiger Code"
// for all of these — a rate limit, a full room and a missing login all
// looked identical. Pure, unit-tested in lib/__tests__/roomErrors.test.ts.

export type RoomErrorKind =
  | "rate_limited"
  | "account_required"
  | "not_found"
  | "full"
  | "mode_mismatch"
  | "already_started"
  | "min_players"
  | "network"
  | "unknown";

function messageOf(err: unknown): string {
  if (err instanceof Error) return err.message ?? "";
  if (typeof err === "string") return err;
  if (err && typeof err === "object" && "message" in err) return String((err as { message: unknown }).message ?? "");
  return "";
}

export function roomErrorKind(err: unknown): RoomErrorKind {
  const msg = messageOf(err);
  const m = msg.toLowerCase();
  if (!m) return "unknown";
  if (m.includes("too many requests") || /room-actions 429\b/.test(m)) return "rate_limited";
  if (m.includes("requires an account") || m.includes("unauthorized") || /room-actions 401\b/.test(m)) return "account_required";
  if (m.includes("mode mismatch")) return "mode_mismatch";
  if (m.includes("room is full")) return "full";
  if (m.includes("not found or expired") || m.includes("room not found") || /room-actions 404\b/.test(m)) return "not_found";
  if (m.includes("already started")) return "already_started";
  if (m.includes("needs at least")) return "min_players";
  if (m.includes("network request failed") || m.includes("failed to fetch") || m.includes("network error") || m.includes("load failed")) return "network";
  return "unknown";
}

// "This mode needs at least 3 players" → 3 (null when not stated).
export function minPlayersFromError(err: unknown): number | null {
  const match = /needs at least (\d+)/i.exec(messageOf(err));
  return match ? Number(match[1]) : null;
}

export interface RoomErrorCopy {
  rateLimited: string;
  accountRequired: string;
  notFound: string;
  full: string;
  modeMismatch: string;
  alreadyStarted: string;
  minPlayers: (n: number | null) => string;
  network: string;
}

// The message for a kind, or null for "unknown" (the screen keeps its own
// generic fallback text for that).
export function roomErrorText(kind: RoomErrorKind, copy: RoomErrorCopy, err?: unknown): string | null {
  switch (kind) {
    case "rate_limited": return copy.rateLimited;
    case "account_required": return copy.accountRequired;
    case "not_found": return copy.notFound;
    case "full": return copy.full;
    case "mode_mismatch": return copy.modeMismatch;
    case "already_started": return copy.alreadyStarted;
    case "min_players": return copy.minPlayers(minPlayersFromError(err));
    case "network": return copy.network;
    default: return null;
  }
}
