// Room action errors in plain words (lib/roomErrors.ts) — every shape
// lib/supabase.ts's rooms.* can throw maps to one kind, and every kind has
// a message in all three languages.
import { describe, it, expect } from "@jest/globals";
import { roomErrorKind, roomErrorText, minPlayersFromError } from "../roomErrors";
import { translations } from "../i18n";

describe("roomErrorKind", () => {
  it.each([
    ['room-actions 429: {"error":"Too many requests"}', "rate_limited"],
    ["room-actions 429: Too many requests", "rate_limited"],
    ["room-actions 403: This mode requires an account", "account_required"],
    ["room-actions 401: Unauthorized", "account_required"],
    ["room-actions 404: Room not found or expired", "not_found"],
    ["room-actions 409: Room is full", "full"],
    ["room-actions 400: Room mode mismatch", "mode_mismatch"],
    ["Game already started", "already_started"],
    ["room-actions 409: Game already started", "already_started"],
    ["This mode needs at least 3 players", "min_players"],
    ["Der Hochstapler needs at least 4 players", "min_players"],
    ["Network request failed", "network"],
    ["TypeError: Failed to fetch", "network"],
    ['room-actions 500: {"error":{"code":"23502"}}', "unknown"],
    ["", "unknown"],
  ])("%s → %s", (msg, kind) => {
    expect(roomErrorKind(new Error(msg))).toBe(kind);
  });
  it("accepts plain strings / objects / nothing", () => {
    expect(roomErrorKind("Room is full")).toBe("full");
    expect(roomErrorKind({ message: "Too many requests" })).toBe("rate_limited");
    expect(roomErrorKind(null)).toBe("unknown");
    expect(roomErrorKind(undefined)).toBe("unknown");
  });
});

describe("minPlayersFromError", () => {
  it("reads the number when the server states it", () => {
    expect(minPlayersFromError(new Error("This mode needs at least 3 players"))).toBe(3);
    expect(minPlayersFromError(new Error("nope"))).toBeNull();
  });
});

describe("roomErrorText — a message for every kind, in every language", () => {
  it.each(["DE", "AR", "EN"] as const)("%s", (lang) => {
    const copy = translations[lang].partyFlow.errors;
    for (const kind of ["rate_limited", "account_required", "not_found", "full", "mode_mismatch", "already_started", "network"] as const) {
      const text = roomErrorText(kind, copy);
      expect(typeof text).toBe("string");
      expect((text ?? "").length).toBeGreaterThan(5);
    }
    expect(roomErrorText("min_players", copy, new Error("needs at least 3 players"))).toContain("3");
    expect(roomErrorText("unknown", copy)).toBeNull();
  });
});
