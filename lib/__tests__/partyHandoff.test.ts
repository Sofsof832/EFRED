import { describe, it, expect } from "@jest/globals";
import { markOncePerRoom, followablePlayers } from "../partyHandoff";

describe("markOncePerRoom", () => {
  it("true once per room id, never for a missing id", () => {
    const seen = new Set<string>();
    expect(markOncePerRoom(seen, "r1")).toBe(true);
    expect(markOncePerRoom(seen, "r1")).toBe(false);
    expect(markOncePerRoom(seen, "r2")).toBe(true);
    expect(markOncePerRoom(seen, null)).toBe(false);
  });
});

describe("followablePlayers", () => {
  it("drops guests, the viewer and duplicates", () => {
    const out = followablePlayers([
      { userId: "me", name: "Me" },
      { userId: null, name: "Guest" },
      { userId: "u1", name: "A", avatarUrl: "x" },
      { userId: "u1", name: "A again" },
      { userId: "u2", name: "B" },
    ], "me");
    expect(out).toEqual([
      { userId: "u1", name: "A", avatarUrl: "x" },
      { userId: "u2", name: "B", avatarUrl: undefined },
    ]);
  });
});
