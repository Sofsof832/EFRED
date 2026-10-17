import { describe, it, expect, jest, beforeEach } from "@jest/globals";
import { readFileSync } from "fs";
import { join } from "path";

import { trackEvent } from "../analytics";
import { social } from "../supabase";
import { useAuthStore } from "../../store";
import { followUserTracked, toggleFollow } from "../follow";
import { translations } from "../i18n";

jest.mock("../analytics", () => ({ trackEvent: jest.fn() }));
jest.mock("../supabase", () => ({ social: { followUser: jest.fn(), unfollowUser: jest.fn() } }));
jest.mock("../../store", () => ({ useAuthStore: { getState: jest.fn() } }));
jest.mock("../alert", () => ({ showAlert: jest.fn() }));
jest.mock("../signupNudge", () => ({ maybeShowSignupNudge: jest.fn() }));

const track = trackEvent as unknown as jest.Mock<(name: string, props?: Record<string, unknown>) => Promise<void>>;
const followUser = social.followUser as unknown as jest.Mock<(id: string) => Promise<void>>;
const unfollowUser = social.unfollowUser as unknown as jest.Mock<(id: string) => Promise<void>>;
const getState = useAuthStore.getState as unknown as jest.Mock<() => unknown>;
const followEvents = () => track.mock.calls.filter((c) => c[0] === "follow_created");
const flush = () => new Promise((r) => setTimeout(r, 0));

const duplicateKey = Object.assign(new Error("duplicate key value violates unique constraint"), { code: "23505" });

beforeEach(() => {
  track.mockReset();
  followUser.mockReset();
  unfollowUser.mockReset();
  getState.mockReturnValue({ user: { id: "me" } });
});

describe("follow_created — one event per successful follow mutation", () => {
  it("fires once after the insert succeeded, with context fields", async () => {
    followUser.mockResolvedValue(undefined);
    await followUserTracked("x1", "party_scoreboard", { mode: "party", room_id: "r1" });
    expect(followEvents()).toEqual([
      ["follow_created", { followed_user_id: "x1", source: "party_scoreboard", mode: "party", room_id: "r1" }],
    ]);
  });

  it("no event when the insert fails (e.g. double tap rejected by the unique constraint)", async () => {
    followUser.mockResolvedValueOnce(undefined).mockRejectedValueOnce(duplicateKey);
    await followUserTracked("x1", "search");
    await expect(followUserTracked("x1", "search")).rejects.toBe(duplicateKey);
    expect(followEvents()).toHaveLength(1);
  });

  it("follow → unfollow → follow counts twice (no session dedupe); unfollow fires nothing", async () => {
    followUser.mockResolvedValue(undefined);
    unfollowUser.mockResolvedValue(undefined);
    const base = {
      userId: "x2", t: translations.DE, source: "player_profile", onSignupPrompt: () => {},
      applyOptimistic: () => {}, rollback: () => {}, setBusy: () => {},
    };
    toggleFollow({ ...base, currentlyFollowing: false }); await flush();
    toggleFollow({ ...base, currentlyFollowing: true }); await flush();
    toggleFollow({ ...base, currentlyFollowing: false }); await flush();
    expect(followEvents()).toHaveLength(2);
    expect(track.mock.calls.map((c) => c[0])).toEqual(["follow_created", "follow_created"]);
  });

  it("toggleFollow: onFollowed only after a created follow, never on failure", async () => {
    followUser.mockRejectedValue(duplicateKey);
    const onFollowed = jest.fn();
    toggleFollow({
      userId: "x3", currentlyFollowing: false, t: translations.DE, source: "party_end",
      onSignupPrompt: () => {}, applyOptimistic: () => {}, rollback: () => {}, setBusy: () => {}, onFollowed,
    });
    await flush();
    expect(onFollowed).not.toHaveBeenCalled();
    expect(followEvents()).toHaveLength(0);
  });

  it("follow_created is fired only inside followUserTracked (no stray direct calls)", () => {
    const files = [
      "../../app/(tabs)/index.tsx", "../../app/(tabs)/play/party.tsx",
      "../../components/PartyDailyHandoff.tsx", "../../app/search.tsx", "../../app/followers.tsx",
    ];
    for (const f of files) {
      const src = readFileSync(join(__dirname, f), "utf8");
      expect(src).not.toContain('trackEvent("follow_created"');
      expect(src).not.toMatch(/await social\.followUser\(/);
    }
    const follow = readFileSync(join(__dirname, "../follow.ts"), "utf8");
    expect(follow.match(/trackEvent\("follow_created"/g)?.length).toBe(1);
    expect(follow).not.toMatch(/trackedFollows|shouldTrackFollowCreated/);
  });
});
