// One daily answer per (account, question, publication day).
// Repro of the Block 2B manual-test bug: answer with an account, answer the
// same question as a guest (signup gate holds the draft), log back in ->
// the draft came back and could be sent a second time. A question published
// again on a later day must, however, be answerable again.
// Pure decisions are tested directly; the Heute/Archive/Feed wiring against
// the source (same approach as the other Heute tests). The DB guarantee is
// tested on real Postgres semantics in
// supabase/sql/tests/local/daily_answer_publication.test.mjs (PGlite; true
// concurrency: supabase/sql/tests/daily_answer_publication_concurrency.sql).
import { describe, it, expect } from "@jest/globals";
import { readFileSync } from "fs";
import { join } from "path";

import {
  decideDraftRestore, isDuplicateDailyAnswerError, isInvalidDailyDateError, isMissingDailyDateColumnError,
  publicationKey, hasAnsweredPublication, removeKeysForQuestions, questionIdOfKey, DAILY_ANSWER_UNIQUE_INDEX,
} from "../dailyAnswerGuard";

const read = (rel: string): string => readFileSync(join(__dirname, rel), "utf8");
const idx = read("../../app/(tabs)/index.tsx");
const sb = read("../supabase.ts");
const archive = read("../../components/WeeklyArchive.tsx");
const feed = read("../../app/(tabs)/feed.tsx");
const store = read("../../store/index.ts");
const migration = read("../../supabase/sql/daily_answer_publication.sql");
const between = (src: string, from: string, to: string): string => {
  const a = src.indexOf(from);
  const b = src.indexOf(to, a + from.length);
  if (a < 0 || b < 0) throw new Error(`markers not found: ${from} / ${to}`);
  return src.slice(a, b);
};
const restoreEffect = between(idx, "const draft = useAuthStore.getState().pendingAnswerDraft;", "}, [currentUser?.id, effectiveQuestionId, effectiveDailyDate]);");
const submitAnswer = between(idx, "const submitAnswer = async () => {", "const animateXP = ");
const sync = between(idx, "const syncAnswerToBackend = async", "// ── Level-up");
const syncCatch = between(idx, 'console.error("[Home] answer persistence failed:", err);', "submittedAnswerId.current = real.id;");

describe("answered = per publication, not per question", () => {
  it("keys carry the publication day", () => {
    expect(publicationKey("q1", "2026-09-09")).toBe("q1@2026-09-09");
    const keys = [publicationKey("q1", "2026-08-08")];
    expect(hasAnsweredPublication(keys, "q1", "2026-08-08")).toBe(true);
    expect(hasAnsweredPublication(keys, "q1", "2026-09-09")).toBe(false); // re-published later: open again
    expect(hasAnsweredPublication(keys, "q2", "2026-08-08")).toBe(false);
    expect(hasAnsweredPublication(keys, "q1", null)).toBe(false);
  });

  it("bare ids from older app versions don't count (server check decides) but are still removable", () => {
    expect(hasAnsweredPublication(["q1"], "q1", "2026-09-09")).toBe(false);
    expect(removeKeysForQuestions(["q1", "q1@2026-09-09", "q2@2026-09-09"], ["q1"])).toEqual(["q2@2026-09-09"]);
    expect(questionIdOfKey("q1@2026-09-09")).toBe("q1");
    expect(store).toContain("answeredQuestionIds: removeKeysForQuestions(state.answeredQuestionIds, questionIds),");
  });

  it("Heute, Feed banner and Weekly Archive all use the publication key", () => {
    expect(idx).not.toMatch(/answeredQuestionIds\.includes\(/);
    expect(idx).not.toMatch(/answeredIds\.includes\(/);
    expect(idx).toContain("hasAnsweredPublication(answeredQuestionIds, effectiveQuestionId, effectiveDailyDate)");
    expect(idx).toContain("addAnsweredQuestionId(publicationKey(effectiveQuestionId, effectiveDailyDate));");
    expect(idx).not.toMatch(/addAnsweredQuestionId\((effectiveQuestionId|currentQid|questionId)\)/);
    expect(feed).toContain("!hasAnsweredPublication(answered, q.id, q.daily_date)");
    expect(archive).toContain("addAnsweredQuestionId(publicationKey(catchUpTarget.question_id, catchUpTarget.daily_date))");
  });

  it("Today results never mix two publications", () => {
    expect((idx.match(/answersApi\.getDailyResults\(questionId, dailyDate\)/g) ?? []).length).toBe(3);
    expect(idx).toContain("answersApi.getRecent(questionId, real.id, 5, dailyDate)");
    const fn = between(sb, "getDailyResults: async", "getForQuestion: async");
    expect(fn).toContain('useDate ? q.eq("daily_date", daily_date) : q');
    const recent = between(sb, "getRecent: async", "getPublicForUser: async");
    expect(recent).toContain('if (withDate && daily_date) query = query.eq("daily_date", daily_date);');
  });
});

describe("guest draft after login", () => {
  const cur = { questionId: "q1", dailyDate: "2026-09-09" };
  it("already answered this publication: the stored guest draft is NOT restored", () => {
    expect(decideDraftRestore({ questionId: "q1", dailyDate: "2026-09-09" }, cur, true)).toBe("show_existing_answer");
  });
  it("not yet answered this publication: the draft comes back (and can be sent deliberately)", () => {
    expect(decideDraftRestore({ questionId: "q1", dailyDate: "2026-09-09" }, cur, false)).toBe("restore");
  });
  it("server check failed: restore as before — the pre-save check and the DB index still guard", () => {
    expect(decideDraftRestore({ questionId: "q1", dailyDate: "2026-09-09" }, cur, null)).toBe("restore");
  });
  it("a draft for the same question's EARLIER publication is dropped, not restored into today", () => {
    expect(decideDraftRestore({ questionId: "q1", dailyDate: "2026-08-08" }, cur, false)).toBe("drop");
  });
  it("other question dropped; legacy draft without a day matched by question", () => {
    expect(decideDraftRestore({ questionId: "old" }, cur, false)).toBe("drop");
    expect(decideDraftRestore({ questionId: "q1" }, cur, false)).toBe("restore");
  });

  it("Heute asks the server for THIS publication before restoring, waits for a loaded question", () => {
    expect(restoreEffect).toContain("answersApi.getOwnDailyAnswer(qid, uid, dailyDate)");
    expect(restoreEffect).toContain("decideDraftRestore(draft, { questionId: qid, dailyDate }, alreadyAnswered)");
    expect(restoreEffect).toContain('if (decision === "restore") {');
    expect(restoreEffect).toContain("void showExistingDailyAnswer(qid, dailyDate,");
    expect(restoreEffect).toContain("if (submitLockRef.current) return;");
    expect(idx).toContain("if (!uid || !qid) return;");
  });

  it("the guest drafts remember their publication (Heute and Weekly Archive)", () => {
    expect(submitAnswer).toContain("dailyDate: effectiveDailyDate,");
    expect(archive).toContain("dailyDate: catchUpTarget.daily_date,");
    expect(archive).toContain("(!draft.dailyDate || r.daily_date === draft.dailyDate)");
  });

  it("showing the existing answer drops the draft, saves nothing and pays no XP", () => {
    const show = between(idx, "const showExistingDailyAnswer = async (", "const timerRef ");
    expect(show).toContain("setPendingAnswerDraft(null);");
    expect(show).toContain('setInput("");');
    expect(show).toContain("await enterQuestion(questionId, dailyDate);");
    expect(show).toContain("t.home.alreadyAnsweredMsg");
    for (const forbidden of ["syncAnswerToBackend(", "addXP(", "recordAnswerSubmitted(", "animateXP(", "triggerAnswerReaction(", "addAnswerToHistory(", "syncStatsToBackend("]) {
      expect(show).not.toContain(forbidden);
    }
  });
});

describe("duplicate request: no second answer, no second XP or stats", () => {
  it("submitAnswer re-checks this publication after the lock and BEFORE any local XP/streak commit", () => {
    const lock = submitAnswer.indexOf("submitLockRef.current = true;");
    const check = submitAnswer.indexOf("answersApi.getOwnDailyAnswer(questionIdAtSend, currentUser.id, dailyDateAtSend)");
    const bail = submitAnswer.indexOf("await showExistingDailyAnswer(questionIdAtSend, dailyDateAtSend, true);");
    const xp = submitAnswer.indexOf("addXP(10)");
    expect(lock).toBeGreaterThan(0);
    expect(check).toBeGreaterThan(lock);
    expect(bail).toBeGreaterThan(check);
    expect(xp).toBeGreaterThan(bail);
  });

  it("the publication day is sent with the insert (validated server-side)", () => {
    expect(sync).toContain("daily_date: dailyDate,");
    expect(archive).toContain("daily_date: catchUpTarget.daily_date,");
  });

  it("server stats (record_answer_stats) only after the row exists — never for a rejected duplicate", () => {
    expect(submitAnswer).not.toContain("syncStatsToBackend()");
    const persisted = sync.indexOf("submittedAnswerId.current = real.id;");
    expect(sync.indexOf("const statsDone = syncStatsToBackend();", persisted)).toBeGreaterThan(persisted);
    const dupBlock = syncCatch.slice(syncCatch.indexOf("if (isDuplicateDailyAnswerError(err)) {"));
    const dup = dupBlock.slice(0, dupBlock.indexOf("return;") + 7);
    expect(dup).not.toContain("syncStatsToBackend(");
    expect(dup).not.toContain("recordStyle(");
  });

  it("a DB-rejected duplicate undoes the local round: XP/streak from server, history entry removed, no submitted event", () => {
    const dupBlock = syncCatch.slice(syncCatch.indexOf("if (isDuplicateDailyAnswerError(err)) {"));
    const dup = dupBlock.slice(0, dupBlock.indexOf("return;") + 7);
    expect(dup).toContain("reconcileProgressFromServer()");
    expect(dup).toContain("removeAnswerFromHistory(historyDate)");
    expect(dup).toContain("setXpShown(false);");
    expect(dup).toContain("t.home.alreadyAnsweredMsg");
    expect(syncCatch).not.toContain("trackDailyAnswerSubmitted(");
    expect(store).toContain("removeAnswerFromHistory: (date) =>");
  });

  it("server XP still requires a persisted row (unchanged) and is only requested after a successful insert", () => {
    const xpSql = read("../../supabase/sql/award_xp_event_consolidated.sql");
    expect(xpSql).toMatch(/elsif event_type = 'answer' then[\s\S]*?where id = p_answer_id and user_id = p_user_id/);
    const persisted = sync.indexOf("submittedAnswerId.current = real.id;");
    expect(sync.indexOf("const statsDone = syncStatsToBackend();")).toBeGreaterThan(persisted);
    // XP (which ends in a server reconcile of streak/total) only starts once
    // the stats write resolved — no stale streak read back.
    expect(sync).toContain("void statsDone.then(() => syncXPToBackend(persistedAnswerId));");
    expect(sync).not.toMatch(/^\s*syncXPToBackend\(/m);
    // Weekly Archive: XP only after the insert returned
    const catchUp = between(archive, "const handleCatchUpSubmit = async () => {", "  return (");
    expect(catchUp.indexOf('auth.awardXP("archive_answer")')).toBeGreaterThan(catchUp.indexOf("answersApi.submit({"));
    expect(catchUp).toContain("if (isDuplicateDailyAnswerError(err)) {");
  });

  it("recognises exactly this index's violation, the date rejection and a missing column", () => {
    expect(isDuplicateDailyAnswerError({ code: "23505", message: `duplicate key value violates unique constraint "${DAILY_ANSWER_UNIQUE_INDEX}"` })).toBe(true);
    expect(isDuplicateDailyAnswerError({ code: "23505", message: 'duplicate key value violates unique constraint "idx_answers_one_per_user_per_profile_question"' })).toBe(false);
    expect(isDuplicateDailyAnswerError(new Error("network"))).toBe(false);
    expect(isInvalidDailyDateError({ code: "22023", message: "Invalid daily_date 2026-01-01 for question x: not a publication inside the answer window" })).toBe(true);
    expect(isInvalidDailyDateError({ code: "22023", message: "something else" })).toBe(false);
    expect(isMissingDailyDateColumnError({ code: "42703", message: "column answers.daily_date does not exist" })).toBe(true);
    expect(isMissingDailyDateColumnError({ code: "PGRST204", message: "Could not find the 'daily_date' column of 'answers' in the schema cache" })).toBe(true);
    expect(isMissingDailyDateColumnError({ code: "42703", message: "column answers.foo does not exist" })).toBe(false);
  });

  it("app keeps working if it ships before the migration: insert and reads retry without daily_date", () => {
    const submit = between(sb, "  submit: async (params: {", "  // Single answer by id");
    expect(submit).toContain("if (error && daily_date && isMissingDailyDateColumnError(error)) {");
    const results = between(sb, "getDailyResults: async", "getForQuestion: async");
    expect(results).toContain("if (windowRes.error && useDate && isMissingDailyDateColumnError(windowRes.error)) {");
  });
});

describe("Party and Profile Questions stay outside the rule", () => {
  it("the client checks only daily answers of this publication", () => {
    const fn = between(sb, "getOwnDailyAnswer: async", "getRecent: async");
    expect(fn).toContain('.is("room_id", null)');
    expect(fn).toContain('.eq("is_profile_question", false)');
    expect(fn).toContain('.eq("daily_date", daily_date)');
  });

  it("the DB index is partial and the trigger forces daily_date NULL outside the scope", () => {
    expect(migration).toMatch(/create unique index if not exists idx_answers_one_per_user_per_daily_publication\s+on public\.answers \(user_id, question_id, daily_date\)\s+where room_id is null and is_profile_question = false\s+and user_id is not null and daily_date is not null;/);
    expect(migration).toMatch(/if new\.room_id is not null or new\.is_profile_question or new\.user_id is null then\s+new\.daily_date := null;/);
    expect(migration).not.toMatch(/^\s*delete\s/im);
  });

  it("every Party mode still sends room_id and never daily_date", () => {
    for (const mode of ["party", "couple", "impostor", "whosaidit", "guessme"]) {
      const src = read(`../../app/(tabs)/play/${mode}.tsx`);
      const call = src.slice(src.indexOf("answersApi.submit({"), src.indexOf("answersApi.submit({") + 400);
      expect(call).toContain("room_id: currentRoom.id");
      expect(call).not.toContain("daily_date");
    }
  });
});
