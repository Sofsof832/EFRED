import { describe, it, expect, jest, beforeEach } from "@jest/globals";

import { answers } from "../supabase";
import { trackEvent } from "../analytics";
import {
  isFirstAnswer, shouldReportFirstReaction, shouldReportPayoffViewed,
  recordAnswerPersisted, maybeReportFirstReaction, maybeReportPayoffViewed, getFirstAnswerState,
} from "../firstAnswer";

// Hoisted above the imports by babel-jest.
jest.mock("../supabase", () => ({ answers: { getOwnEarliestAnswerId: jest.fn() } }));
jest.mock("../analytics", () => ({ trackEvent: jest.fn() }));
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
const earliest = answers.getOwnEarliestAnswerId as unknown as jest.Mock<() => Promise<string | null>>;
const track = trackEvent as unknown as jest.Mock<(name: string, props?: Record<string, unknown>) => Promise<void>>;
const events = () => track.mock.calls.map((c) => c[0]);

beforeEach(async () => {
  await AsyncStorage.clear();
  earliest.mockReset();
  track.mockReset();
});

describe("pure decisions", () => {
  it("first only when the server's earliest answer IS the persisted one", () => {
    expect(isFirstAnswer("a1", "a1")).toBe(true);
    expect(isFirstAnswer("a0", "a1")).toBe(false);
    expect(isFirstAnswer(null, "a1")).toBe(false);
  });

  it("first reaction only for the stored first answer, once, with reactions", () => {
    const state = { answerId: "a1", reactionReported: false };
    expect(shouldReportFirstReaction(state, "a1", 1)).toBe(true);
    expect(shouldReportFirstReaction(state, "a1", 0)).toBe(false);
    expect(shouldReportFirstReaction(state, "other", 3)).toBe(false);
    expect(shouldReportFirstReaction({ ...state, reactionReported: true }, "a1", 3)).toBe(false);
    expect(shouldReportFirstReaction({ answerId: null, reactionReported: false }, "a1", 3)).toBe(false);
    expect(shouldReportFirstReaction(null, "a1", 3)).toBe(false);
  });

  it("payoff viewed only for the stored first answer, once", () => {
    const state = { answerId: "a1", reactionReported: false };
    expect(shouldReportPayoffViewed(state, "a1")).toBe(true);
    expect(shouldReportPayoffViewed({ ...state, payoffReported: true }, "a1")).toBe(false);
    expect(shouldReportPayoffViewed(state, "a2")).toBe(false);
  });
});

describe("recordAnswerPersisted — reliable first-answer detection", () => {
  it("first answer: fires completed once (with entry point), then never again", async () => {
    earliest.mockResolvedValue("a1");
    expect(await recordAnswerPersisted("u1", "a1", "heute")).toBe(true);
    expect(events()).toEqual(["first_answer_completed"]);
    expect(track.mock.calls[0][1]).toMatchObject({ answer_id: "a1", entry_point: "heute" });

    expect(await recordAnswerPersisted("u1", "a2", "heute")).toBe(false);
    expect(events()).toHaveLength(1);
    expect(earliest).toHaveBeenCalledTimes(1); // classified once, then cached
  });

  it("reinstall / new device: earlier server answers → not first, even with empty local state", async () => {
    earliest.mockResolvedValue("old-answer");
    expect(await recordAnswerPersisted("u2", "new-answer", "heute")).toBe(false);
    expect(events()).toEqual([]);
    expect(await getFirstAnswerState("u2")).toEqual({ answerId: null, reactionReported: false });
  });

  it("race: two answers saved before the check — only the true earliest can be first", async () => {
    earliest.mockResolvedValue("a1"); // a1 and a2 both persisted already
    expect(await recordAnswerPersisted("u3", "a2", "heute")).toBe(false);
    expect(events()).toEqual([]);
  });

  it("weekly archive catch-up counts as an entry point", async () => {
    earliest.mockResolvedValue("arch1");
    expect(await recordAnswerPersisted("u4", "arch1", "weekly_archive")).toBe(true);
    expect(track.mock.calls[0][1]).toMatchObject({ entry_point: "weekly_archive" });
  });

  it("check failure or unreadable result stores nothing and fires nothing (retry later)", async () => {
    earliest.mockRejectedValue(new Error("offline"));
    expect(await recordAnswerPersisted("u5", "a1", "heute")).toBe(false);
    earliest.mockResolvedValue(null);
    expect(await recordAnswerPersisted("u5", "a1", "heute")).toBe(false);
    expect(events()).toEqual([]);
    expect(await getFirstAnswerState("u5")).toBeNull();
  });
});

describe("payoff viewed / reaction seen", () => {
  beforeEach(async () => {
    earliest.mockResolvedValue("a1");
    await recordAnswerPersisted("u1", "a1", "heute");
    track.mockReset();
  });

  it("payoff_viewed fires once, only for the first answer (no exposure claim)", async () => {
    await maybeReportPayoffViewed("u1", "other", 3);
    await maybeReportPayoffViewed("u1", "a1", 3);
    await maybeReportPayoffViewed("u1", "a1", 4);
    expect(events()).toEqual(["first_answer_payoff_viewed"]);
    expect(track.mock.calls[0][1]).toEqual({ answer_id: "a1", other_answers_count: 3 });
  });

  it("reaction_seen fires once for the first answer, ignores others", async () => {
    await maybeReportFirstReaction("u1", "other", 5, "heute_results");
    await maybeReportFirstReaction("u1", "a1", 1, "notifications_list");
    await maybeReportFirstReaction("u1", "a1", 2, "push_opened");
    expect(events()).toEqual(["first_answer_reaction_seen"]);
    expect(track.mock.calls[0][1]).toEqual({ answer_id: "a1", source: "notifications_list" });
  });

  it("the two flags don't overwrite each other", async () => {
    await maybeReportPayoffViewed("u1", "a1", 0);
    await maybeReportFirstReaction("u1", "a1", 1, "heute_results");
    expect(await getFirstAnswerState("u1")).toEqual({ answerId: "a1", reactionReported: true, payoffReported: true });
  });

  it("never fires for an account without a stored first answer", async () => {
    await maybeReportFirstReaction("nobody", "a1", 3, "heute_results");
    await maybeReportPayoffViewed("nobody", "a1", 3);
    expect(events()).toEqual([]);
  });
});

describe("old event names are gone (no claim of real exposure / receipt)", () => {
  it("analytics union and app code no longer use them", () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { readFileSync } = require("fs");
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { join } = require("path");
    for (const rel of ["../analytics.ts", "../firstAnswer.ts", "../../app/(tabs)/index.tsx"]) {
      const src: string = readFileSync(join(__dirname, rel), "utf8");
      expect(src).not.toMatch(/"first_answer_social_exposure"|"first_answer_reaction_received"/);
    }
  });

  it("the payoff card never states 'first answer' as a fact", () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { translations } = require("../i18n");
    for (const lang of ["DE", "EN", "AR"]) {
      expect(translations[lang].socialPayoff).not.toHaveProperty("firstAnswerTitle");
    }
  });
});

describe("first_answer_reaction_seen fires only where the author actually sees a reaction", () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { readFileSync } = require("fs");
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { join } = require("path");
  const read = (rel: string): string => readFileSync(join(__dirname, rel), "utf8");

  it("Heute: only focused + results + own answer card with a count actually in view", () => {
    const src = read("../../app/(tabs)/index.tsx");
    const calls = src.match(/maybeReportFirstReaction\(/g) ?? [];
    expect(calls).toHaveLength(1);
    // Block 2B: the "Deine Antwort" card always shows the own count, so
    // that card (not only the winner card) is where the author sees it —
    // and only once it is measurably on screen (lib/__tests__/visibility.test.ts).
    expect(src).toContain('"heute_own_answer_card"');
    expect(src).not.toContain('"heute_results"');
    expect(src).toMatch(/ownIsShownWithReactions = !!ownAnswer && ownAnswer\.reactionCount > 0/);
    expect(src).toMatch(/isFocused && phase === "results" && currentUser\?\.id && seenOwnId && isRealAnswerId\(seenOwnId\)/);
    // the own-answer card really shows the count to the author
    expect(src).toContain("t.home.reactionsCount(ownAnswer.reactionCount)");
    // ...and every card on the table (the trump included) shows its count
    expect(src).toContain("t.home.reactionsCount(a.reactionCount)");
  });

  it("Notifications: only rows actually viewable on screen, not every loaded row", () => {
    const src = read("../../app/notifications.tsx");
    expect(src).toContain("onViewableItemsChanged={onReactionRowsViewable}");
    expect(src).toMatch(/itemVisiblePercentThreshold: 50, minimumViewTime: 500/);
    const loader = src.slice(src.indexOf("notificationsApi.getAll()"), src.indexOf("notificationsApi.markAllRead()"));
    expect(loader).not.toContain("maybeReportFirstReaction");
  });

  it("Push: only when the author opened a reaction push", () => {
    const src = read("../../app/_layout.tsx");
    expect(src).toMatch(/data\.type === "engagement_reaction"\) void maybeReportFirstReaction\(uid, data\.answer_id, 1, "push_opened"\)/);
  });

  it("the author's own ReactionBar shows no count (why a fetched count isn't 'seen')", () => {
    expect(read("../../components/ReactionBar.tsx")).toMatch(/if \(isOwn\) return null;/);
  });

  it("event keeps answer_id so the real reaction (reactions.created_at) stays joinable", async () => {
    earliest.mockResolvedValue("a9");
    await recordAnswerPersisted("u9", "a9", "heute");
    track.mockReset();
    await maybeReportFirstReaction("u9", "a9", 1, "push_opened");
    expect(track.mock.calls[0]).toEqual(["first_answer_reaction_seen", { answer_id: "a9", source: "push_opened" }]);
    expect(read("../firstAnswer.ts")).toMatch(/min\(reactions\.created_at\)/);
  });
});
