import { describe, it, expect } from "@jest/globals";
import { readFileSync } from "fs";
import { join } from "path";

import {
  rankByReactions, selectDailyResultsList, mergeOwnIntoWindow, DAILY_RESULTS_WINDOW, DAILY_RESULTS_LIST_MAX,
} from "../dailyResults";

const read = (rel: string): string => readFileSync(join(__dirname, rel), "utf8");
// Window order = newest first (as getDailyResults returns it).
const a = (id: string, reactionCount: number, isOwn = false) => ({ id, reactionCount, isOwn });

describe("ranking over the fetched window", () => {
  it("most reactions first; ties keep window order (newest first) — stable", () => {
    const window = [a("n1", 2), a("n2", 5), a("n3", 2), a("n4", 5)];
    expect(rankByReactions(window).map((x) => x.id)).toEqual(["n2", "n4", "n1", "n3"]);
    // Same input twice → same output (no reshuffle between refetches).
    expect(rankByReactions(window)).toEqual(rankByReactions([...window]));
  });

  it("does not mutate the input", () => {
    const window = [a("x", 0), a("y", 3)];
    rankByReactions(window);
    expect(window.map((x) => x.id)).toEqual(["x", "y"]);
  });

  it("winner is the most-reacted answer across the whole window, not just the rendered list", () => {
    const window = Array.from({ length: 30 }, (_, i) => a(`a${i}`, 0));
    window[25] = a("old-top", 9); // old answer far down the newest-first window
    expect(rankByReactions(window)[0].id).toBe("old-top");
  });
});

describe("results list", () => {
  it("top N by reactions", () => {
    const window = Array.from({ length: 20 }, (_, i) => a(`a${i}`, i));
    const list = selectDailyResultsList(window, 10);
    expect(list).toHaveLength(10);
    expect(list[0]).toEqual({ item: window[19], rank: 1 });
    expect(list.map((e) => e.rank)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it("own answer stays visible outside the top N — with its REAL rank, not the list slot", () => {
    const window = [...Array.from({ length: 22 }, (_, i) => a(`a${i}`, 5)), a("mine", 0, true)];
    const list = selectDailyResultsList(window, 10);
    expect(list).toHaveLength(10);
    const last = list[list.length - 1];
    expect(last.item.id).toBe("mine");
    expect(last.rank).toBe(23); // not "#10"
  });

  it("own answer inside the top N is not duplicated and keeps its rank", () => {
    const list = selectDailyResultsList([a("b", 1), a("mine", 9, true)], 10);
    expect(list.map((e) => [e.item.id, e.rank])).toEqual([["mine", 1], ["b", 2]]);
  });

  it("window is larger than the rendered list", () => {
    expect(DAILY_RESULTS_WINDOW).toBeGreaterThan(DAILY_RESULTS_LIST_MAX);
    expect(selectDailyResultsList([a("x", 1)], 0)).toEqual([]);
  });
});

describe("own answer never drops out of the window (re-entry on a busy question)", () => {
  it("appends own row when it is older than the newest-N window", () => {
    const window = [{ id: "n1" }, { id: "n2" }];
    expect(mergeOwnIntoWindow(window, { id: "old-mine" }).map((r) => r.id)).toEqual(["n1", "n2", "old-mine"]);
  });
  it("no duplicate when it is already inside; no-op without own row", () => {
    const window = [{ id: "n1" }, { id: "mine" }];
    expect(mergeOwnIntoWindow(window, { id: "mine" })).toHaveLength(2);
    expect(mergeOwnIntoWindow(window, null)).toHaveLength(2);
  });
  it("getDailyResults fetches the own row with the same daily-only filters and merges it", () => {
    const sb = read("../supabase.ts");
    const fn = sb.slice(sb.indexOf("getDailyResults: async"), sb.indexOf("getForQuestion: async"));
    expect(fn).toContain('base().eq("user_id", ownUserId)');
    expect(fn).toContain("mergeOwnIntoWindow(");
    expect(fn).toContain("supabase.auth.getSession()");
  });
  it("Heute renders the real rank", () => {
    const idx = read("../../app/(tabs)/index.tsx");
    // 5-card day: the list and "Die andere Seite" share one renderer, which
    // gets the real rank.
    expect(idx).toContain(".map(({ item: a, rank }) => renderTableAnswer(a, rank))");
    expect(idx).toContain("const renderTableAnswer = (a: Answer, rank: number) => {");
    // Kartentisch: the table card draws the rank pip
    expect(idx).toContain("rank={rank}");
    expect(read("../../components/PlayingCard.tsx")).toContain("`#${rank}`");
    expect(idx).not.toContain("#{i + 1}</Text>\n                      <View style={styles.resultBody}>");
  });
});

describe("daily-only query (source)", () => {
  const sb = read("../supabase.ts");
  const fn = sb.slice(sb.indexOf("getDailyResults: async"), sb.indexOf("getForQuestion: async"));
  const recent = sb.slice(sb.indexOf("getRecent: async"), sb.indexOf("getPublicForUser: async"));

  it.each([["getDailyResults", fn], ["getRecent", recent]])("%s: no room answers, no profile-question answers, stable order", (_name, src) => {
    expect(src).toContain('.is("room_id", null)');
    expect(src).toContain('.eq("is_profile_question", false)');
    expect(src).toContain('.eq("is_flagged", false)');
    expect(src).toMatch(/\.order\("created_at", \{ ascending: false \}\)\s*\.order\("id", \{ ascending: false \}\)/);
    expect(src).not.toContain("vote_count");
  });

  it("getForQuestion is unchanged for its room / profile-question callers", () => {
    const gfq = sb.slice(sb.indexOf("getForQuestion: async"), sb.indexOf("getOwnForQuestion: async"));
    expect(gfq).toContain('.order("vote_count", { ascending: false })');
    expect(gfq).not.toContain('.is("room_id", null)');
  });

  it("Heute uses the daily query and the ranking helpers only", () => {
    const idx = read("../../app/(tabs)/index.tsx");
    expect(idx).not.toContain("answersApi.getForQuestion(");
    // one publication only (a re-published question must not mix its days)
    expect((idx.match(/answersApi\.getDailyResults\(questionId, dailyDate\)/g) ?? []).length).toBe(3);
    expect(idx).toContain("const winner   = rankByReactions(answers)[0];");
    expect(idx).toContain("selectDailyResultsList(answers.filter(");
    expect(idx).not.toMatch(/\[\.\.\.answers\]\.sort\(/);
  });
});
