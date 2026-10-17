import { describe, it, expect, jest, beforeEach } from "@jest/globals";
import { readFileSync } from "fs";
import { join } from "path";

import { trackEvent } from "../analytics";
import { useAuthStore } from "../../store";
import {
  appendCapped, userRoomKey, trackPartyCompleted, trackPartyCtaViewed, trackPartyConnectionCreated, notePartyRoomPhase,
  __resetPartyAnalyticsForTests,
} from "../partyAnalytics";

jest.mock("../analytics", () => ({ trackEvent: jest.fn() }));
jest.mock("../../store", () => ({ useAuthStore: { getState: jest.fn() } }));
jest.mock("@react-native-async-storage/async-storage", () => {
  const store = new Map<string, string>();
  return {
    __esModule: true,
    default: {
      getItem: async (k: string) => store.get(k) ?? null,
      setItem: async (k: string, v: string) => { store.set(k, v); },
      clear: async () => { store.clear(); },
    },
  };
});

// eslint-disable-next-line @typescript-eslint/no-var-requires
const AsyncStorage = require("@react-native-async-storage/async-storage").default;
const track = trackEvent as unknown as jest.Mock<(name: string, props?: Record<string, unknown>) => Promise<void>>;
const events = () => track.mock.calls.map((c) => c[0]);
const getState = useAuthStore.getState as unknown as jest.Mock<() => unknown>;
const signIn = (id: string | null) => getState.mockReturnValue({ user: id ? { id } : null });

const MODES = ["party", "couple", "guessme", "impostor", "whosaidit"] as const;
const modeSrc = (m: string) => readFileSync(join(__dirname, `../../app/(tabs)/play/${m}.tsx`), "utf8");
const handoffSrc = readFileSync(join(__dirname, "../../components/PartyDailyHandoff.tsx"), "utf8");

beforeEach(async () => {
  await AsyncStorage.clear();
  track.mockReset();
  __resetPartyAnalyticsForTests();
  signIn("me");
});

describe("party_completed — once per (user, room) on this device", () => {
  it("dedupe key is per user AND room", () => {
    expect(userRoomKey("u1", "r1")).toBe("u1:r1");
    expect(userRoomKey(null, "r1")).toBe("guest:r1");
  });

  it("a different account on the same device completing the same room is its own completion", async () => {
    await trackPartyCompleted("party", "r1");
    signIn("other");
    await trackPartyCompleted("party", "r1");
    signIn("me");
    await trackPartyCompleted("party", "r1");
    expect(events()).toEqual(["party_completed", "party_completed"]);
  });

  it("documents device-local scope (no global-uniqueness claim)", () => {
    const src = readFileSync(join(__dirname, "../partyAnalytics.ts"), "utf8");
    expect(src.replace(/\s*\/\/\s*/g, " ")).toMatch(/NOT globally unique/);
  });

  it("fires once per room, even when called repeatedly / concurrently", async () => {
    await Promise.all([trackPartyCompleted("party", "r1"), trackPartyCompleted("party", "r1")]);
    await trackPartyCompleted("party", "r1");
    await trackPartyCompleted("whosaidit", "r2");
    await trackPartyCompleted("party", null);
    expect(events()).toEqual(["party_completed", "party_completed"]);
  });

  it("survives an app restart (reconnect to the same ended room)", async () => {
    await trackPartyCompleted("guessme", "r1");
    __resetPartyAnalyticsForTests(); // new process: in-memory guard gone
    await trackPartyCompleted("guessme", "r1");
    expect(events()).toEqual(["party_completed"]);
  });

  it("stored room list stays capped and deduped", () => {
    expect(appendCapped(["a", "b"], "a", 50)).toEqual(["b", "a"]);
    expect(appendCapped(["a", "b", "c"], "d", 3)).toEqual(["b", "c", "d"]);
  });

  it("fires when a room seen live reaches 'ended' — even if the results animation is skipped", async () => {
    notePartyRoomPhase("party", "r1", "lobby");
    notePartyRoomPhase("party", "r1", "playing");
    notePartyRoomPhase("party", "r1", "ended"); // no handoff card involved at all
    notePartyRoomPhase("party", "r1", "ended"); // duplicate realtime delivery
    await new Promise((r) => setTimeout(r, 0));
    expect(events()).toEqual(["party_completed"]);
  });

  it("joining an already-ended room (never seen live) does not count", async () => {
    notePartyRoomPhase("whosaidit", "late", "ended");
    notePartyRoomPhase("couple", "gone", "closed");
    notePartyRoomPhase("couple", "gone", "ended");
    await new Promise((r) => setTimeout(r, 0));
    expect(events()).toEqual([]);
  });

  it("every mode feeds its OWN room's phase in — not the handoff card", () => {
    for (const m of MODES) {
      const src = modeSrc(m);
      expect(src).toContain(`notePartyRoomPhase("${m}", statsRoomId, statsRoomPhase)`);
      expect(src).toMatch(/if \(!statsRoomId \|\| !isOwnRoom\(statsRoomId, ownRoomIdRef\.current\)\) return;\s*notePartyRoomPhase/);
    }
    expect(handoffSrc).not.toContain("party_completed\"");
    expect(handoffSrc).not.toContain("trackPartyCompleted");
  });
});

describe("handoff CTA + follow events", () => {
  it("cta_viewed once per room", () => {
    trackPartyCtaViewed("party", "r1");
    trackPartyCtaViewed("party", "r1");
    expect(events()).toEqual(["party_to_daily_cta_viewed"]);
  });

  it("party_connection_created: once per (user, room), incl. across restarts", async () => {
    await trackPartyConnectionCreated("party", "r1", "u1", "scoreboard");
    await trackPartyConnectionCreated("party", "r1", "u2", "scoreboard"); // 2nd follow, same room
    __resetPartyAnalyticsForTests(); // app restart
    await trackPartyConnectionCreated("party", "r1", "u3", "handoff");
    await trackPartyConnectionCreated("couple", "r2", "u4", "handoff"); // other room
    expect(events()).toEqual(["party_connection_created", "party_connection_created"]);
    expect(track.mock.calls[0][1]).toEqual({ mode: "party", room_id: "r1", followed_user_id: "u1", source: "scoreboard" });
  });

  it("party_connection_created: never for guests or without a room", async () => {
    signIn(null);
    await trackPartyConnectionCreated("party", "r1", "u1", "handoff");
    signIn("me");
    await trackPartyConnectionCreated("party", null, "u1", "handoff");
    expect(events()).toEqual([]);
  });

  it("party_connection_created only follows a CREATED follow at every call site", () => {
    const party = modeSrc("party");
    expect(party).toMatch(/await followUserTracked\([^)]*\);\s*void trackPartyConnectionCreated\(/);
    expect(handoffSrc).toContain("onFollowed: () => void trackPartyConnectionCreated(");
    for (const f of [party, handoffSrc]) expect(f).not.toContain("party_player_followed");
  });
});

describe("Daily CTA must not close the room for others", () => {
  it.each(MODES)("%s: CTA uses leaveRoomLocally, which never ends the room", (m) => {
    const src = modeSrc(m);
    expect(src).toContain("onLeaveRoom={leaveRoomLocally}");
    expect(src).not.toContain("onLeaveRoom={handleLeave}");
    const local = src.slice(src.indexOf("const leaveRoomLocally = () => {"));
    const body = local.slice(0, local.indexOf("\n  };"));
    expect(body).not.toContain("endRoom");
    expect(body).toContain("leaveRoom()");
  });

  it.each(MODES)("%s: regular handleLeave unchanged — host still ends the room, then leaves locally", (m) => {
    const src = modeSrc(m);
    const start = src.slice(src.indexOf("const handleLeave = () => {"));
    const body = start.slice(0, start.indexOf("\n  };"));
    expect(body).toMatch(/if \(ownsStoreRoom && isHost && currentRoom\) \{\s*roomsApi\.endRoom/);
    expect(body).toContain("leaveRoomLocally();");
  });

  it("server side: end_room is already a no-op for an 'ended' room (defense in depth)", () => {
    const fn = readFileSync(join(__dirname, "../../supabase/functions/room-actions/index.ts"), "utf8");
    const endRoom = fn.slice(fn.indexOf('case "end_room"'));
    expect(endRoom.slice(0, 1200)).toMatch(/room\.phase === "ended" \|\| room\.phase === "closed"/);
  });
});
