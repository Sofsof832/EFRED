// Block 2B — Heute: fair timer, answer preparation, clearer results.
// Pure helpers are tested directly; the screen wiring is checked against
// app/(tabs)/index.tsx's source (same approach as dailyFunnel.test.ts —
// the screen itself isn't renderable under jest without mocking most of
// the app).
import { describe, it, expect, jest, beforeEach } from "@jest/globals";
import { readFileSync } from "fs";
import { join } from "path";

import { ANSWER_TIME, tickTimer, timerExpiryOutcome, canSubmitAnswer, draftOnReturn } from "../dailyTimer";
import { answerPromptFor, applyStarter } from "../answerStarters";
import { newDailyFunnelRound, trackDailyAnswerTimerExpired, trackDailyAnswerStarted } from "../dailyFunnel";
import { selectDailyResultsList } from "../dailyResults";
import { trackEvent } from "../analytics";
import { translations, LANGS } from "../i18n";

jest.mock("../analytics", () => ({ trackEvent: jest.fn() }));

const track = trackEvent as unknown as jest.Mock<(name: string, props?: Record<string, unknown>) => Promise<void>>;
const idx = readFileSync(join(__dirname, "../../app/(tabs)/index.tsx"), "utf8");
const between = (from: string, to: string): string => {
  const a = idx.indexOf(from);
  const b = idx.indexOf(to, a + from.length);
  if (a < 0 || b < 0) throw new Error(`markers not found: ${from} / ${to}`);
  return idx.slice(a, b);
};
const handleTimeUp = between("const handleTimeUp = (round: DailyFunnelRound) => {", "useEffect(() => () => stopTimer(), []);");
const submitAnswer = between("const submitAnswer = async () => {", "const animateXP = ");
const ctx = { question_id: "q1", question_type: "dilemma", language: "DE", daily_slot_index: 0 };

beforeEach(() => track.mockReset());

// Runs the countdown the way the screen's interval does, one tick per second.
function runClock(from: number): { ticks: number; warned: number[] } {
  let left = from;
  let ticks = 0;
  const warned: number[] = [];
  for (;;) {
    const t = tickTimer(left);
    ticks++;
    left = t.next;
    if (t.warn) warned.push(t.next);
    if (t.expired) return { ticks, warned };
  }
}

describe("timer: expiry keeps the draft, never publishes", () => {
  it("runs the full 90 s, expires exactly once, warns on the last seconds only", () => {
    expect(ANSWER_TIME).toBe(90);
    const { ticks, warned } = runClock(ANSWER_TIME);
    expect(ticks).toBe(90);
    expect(warned).toEqual([5, 4, 3, 2, 1]);
    expect(tickTimer(1)).toEqual({ next: 0, expired: true, warn: false });
    expect(tickTimer(0).expired).toBe(true); // a stray extra tick stays "expired", never negative
  });

  it("timer runs out with text typed: the text stays, nothing is auto-sent", () => {
    const outcome = timerExpiryOutcome("Ich würde sofort", false);
    expect(outcome).toEqual({ autoSubmit: false, keepDraft: true, empty: false, isGuest: false });
  });

  it("an empty answer is never auto-sent", () => {
    expect(timerExpiryOutcome("   ", false)).toMatchObject({ autoSubmit: false, empty: true });
    expect(canSubmitAnswer("", false)).toBe(false);
    expect(canSubmitAnswer("  \n ", false)).toBe(false);
  });

  it("Heute's expiry handler has no publish path at all", () => {
    for (const forbidden of [
      "syncAnswerToBackend(", "submitAnswer(", "addXP(", "recordAnswerSubmitted(", "addAnsweredQuestionId(",
      "setPhase(", "setInput(", "setAnswers(", "setPendingAnswerDraft(", "confirmAlert(",
    ]) {
      expect(handleTimeUp).not.toContain(forbidden);
    }
    expect(handleTimeUp).toContain("setTimerExpired(true);");
    // stale callback (round moved on, or the send already started) does nothing
    expect(handleTimeUp).toContain("if (funnelRoundRef.current !== round || submitLockRef.current) return;");
  });

  it("no side effects inside a setState updater: the interval works on a ref", () => {
    const start = between("const startTimer = () => {", "const stopTimer = () => {");
    expect(start).toContain("tickTimer(timeLeftRef.current)");
    expect(start).not.toMatch(/setTimeLeft\(\(/);
    expect(start).toContain("handleTimeUp(round);");
  });

  it("after expiry writing is closed, what was typed in time can still be played, and the note explains it", () => {
    // Kartentisch: the note sits under the card, inside the answering block.
    const below = between("{/* ── Under the card while answering: one primary action ── */}", "PHASE: RESULTS");
    expect(below).toContain("{phase === \"answering\" && !!supaQuestion && (");
    expect(below).toContain("{timerExpired && (");
    expect(idx).toContain("input.trim() ? t.home.timeUpDraftKept(ANSWER_TIME) : t.home.timeUpEmpty(ANSWER_TIME)");
    // the input locks at expiry; keystrokes after it are ignored
    const writing = between("{phase === \"answering\" && !!supaQuestion && (\n                        <>", "{/* PHASE: RESULTS");
    expect(writing).toContain("<View style={[styles.writeDivider");
    expect(writing).toContain("onChangeText={handleInputChange}");
    expect(writing).toContain("editable={!timerExpired}");
    expect(idx).toContain("if (timerExpiredRef.current) return;");
    // the send button is not gated on the timer: the draft written in time counts
    expect(below).toContain("onPress={submitAnswer}");
    expect(below).not.toMatch(/disabled=\{[^}]*timerExpired/);
  });

  it("an expired question stays expired when the player leaves and comes back", () => {
    expect(idx).toContain("expiredTimerKeysRef.current.add(timerKeyRef.current)");
    expect(idx).toContain("resetTimerExpiry(questionId, dailyDate);");
    expect(idx).toContain("resetTimerExpiry(effectiveQuestionId, effectiveDailyDate);");
  });

  it("the note says it plainly in DE/EN/AR: the 90 s are over, no more writing, play what you wrote / card expired", () => {
    const expectations: Record<string, { kept: RegExp[]; empty: RegExp[] }> = {
      DE: { kept: [/90 Sekunden sind vorbei/, /schreiben geht nicht mehr/, /Spiel jetzt aus/],
            empty: [/90 Sekunden sind vorbei/, /verfallen/] },
      EN: { kept: [/90 seconds are up/, /no more writing/, /Play what you wrote/],
            empty: [/90 seconds are up/, /expired/] },
      AR: { kept: [/90/, /الكتابة/, /العب/],
            empty: [/90/, /انتهت صلاحية/] },
    };
    for (const l of LANGS) {
      const h = translations[l].home;
      for (const re of expectations[l].kept) expect(h.timeUpDraftKept(ANSWER_TIME)).toMatch(re);
      for (const re of expectations[l].empty) expect(h.timeUpEmpty(ANSWER_TIME)).toMatch(re);
      expect(h.timeUpDraftKept(ANSWER_TIME)).not.toMatch(/55|60 /);
    }
    expect(ANSWER_TIME).toBe(90); // the 90 s stay
  });
});

describe("manual send: the one publish path", () => {
  it("guard: text present and no send in flight", () => {
    expect(canSubmitAnswer("hi", false)).toBe(true);
    expect(canSubmitAnswer("hi", true)).toBe(false); // concurrent second tap
  });

  it("the send button calls submitAnswer, disabled only for empty text (or a missing side on an opinion card)", () => {
    expect(idx).toContain("onPress={submitAnswer}");
    expect(idx).toContain("disabled={!canPlay}");
    expect(idx).toContain("const canPlay = !!input.trim() && !needsChoice;");
    expect(submitAnswer).not.toContain("timerExpired)"); // expiry never blocks sending
  });

  it("submitAnswer takes the lock synchronously before any await, persists once, and records after_timer_expired", () => {
    const lockCheck = submitAnswer.indexOf("if (!canSubmitAnswer(input, submitLockRef.current)) return;");
    const lockSet = submitAnswer.indexOf("submitLockRef.current = true;");
    const firstAwait = submitAnswer.indexOf("await ");
    expect(lockCheck).toBeGreaterThan(0);
    expect(lockSet).toBeGreaterThan(lockCheck);
    expect(firstAwait).toBeGreaterThan(lockSet);
    expect((submitAnswer.match(/syncAnswerToBackend\(/g) ?? []).length).toBe(1);
    expect(submitAnswer).toContain("syncAnswerToBackend(newAnswer, timerExpiredRef.current, historyDate);");
  });
});

describe("peek → answer keeps the draft for the same question", () => {
  it("draftOnReturn keeps text only for the question it was typed for", () => {
    expect(draftOnReturn("q1", "q1", "Ich würde")).toBe("Ich würde");
    expect(draftOnReturn("q1", "q2", "Ich würde")).toBe(""); // other question -> clean
    expect(draftOnReturn(null, "q1", "x")).toBe("");          // never typed here -> clean
    expect(draftOnReturn("q1", "", "x")).toBe("");            // no question on screen
  });

  it("handleAnswerNow uses it instead of wiping; typing and a restored signup draft record the question", () => {
    const answerNow = between("const handleAnswerNow = () => {", "const handleNextDaily = async () => {");
    expect(answerNow).toContain("setInput(draftOnReturn(draftQuestionIdRef.current, effectiveQuestionId, inputRef.current));");
    expect(answerNow).not.toContain('setInput("")');
    expect(between("const handleInputChange = (text: string) => {", "// ── TIME UP")).toContain("draftQuestionIdRef.current = effectiveQuestionId;");
    expect(between("const draft = useAuthStore.getState().pendingAnswerDraft;", "}, [currentUser?.id, effectiveQuestionId, effectiveDailyDate]);"))
      .toContain("draftQuestionIdRef.current = qid;");
  });

  it("a genuinely new question and a language switch still reset the input (unchanged)", () => {
    const fresh = between("const enterFreshRound = async (questionId: string, dailyDate: string | null | undefined) => {", "const handleAnswerNow = () => {");
    expect(fresh).toContain('setInput("");');
    const langReset = between("// ── Reset when global lang changes", "}, [lang]);");
    expect(langReset).toContain('setInput("");');
  });
});

describe("signup gate keeps the draft", () => {
  it("guest send: draft saved before the gate, nothing published", () => {
    const guest = submitAnswer.slice(submitAnswer.indexOf("if (!currentUser) {"), submitAnswer.indexOf("if (!canSubmitAnswer("));
    expect(guest).toContain("setPendingAnswerDraft({");
    expect(guest).toContain("text: input,");
    expect(guest).toContain('block_reason: "explicit_submit"');
    expect(guest).toContain("confirmAlert({");
    expect(guest).toContain("return;");
    expect(guest).not.toContain("syncAnswerToBackend(");
    expect(guest).not.toContain("setInput(");
  });

  it("the held draft is restored into the input after signup/login (not auto-sent)", () => {
    const restore = between("const draft = useAuthStore.getState().pendingAnswerDraft;", "}, [currentUser?.id, effectiveQuestionId, effectiveDailyDate]);");
    expect(restore).toContain('if (decision === "restore") {');
    expect(restore).toContain("setInput(draft!.text);");
    expect(restore).not.toContain("submitAnswer(");
    expect(restore).not.toContain("syncAnswerToBackend(");
  });

  it("the signup hint is not shown twice: no focus nudge on Heute's input", () => {
    expect(idx).not.toContain("maybeShowSignupNudge(");
    // guest end-of-day: one profile CTA (DayDoneNextAction), banner hidden
    // then (Kartentisch: and while a card is in play — the send gate is the prompt)
    expect(idx).toContain("{phase === \"results\" && !isDayDone && <ProfileBanner lang={lang} />}");
  });
});

describe("analytics fire at most once", () => {
  it("timer_expired: once per round, even if expiry is reported twice", () => {
    const round = newDailyFunnelRound();
    trackDailyAnswerTimerExpired(round, ctx, { empty: false, isGuest: false });
    trackDailyAnswerTimerExpired(round, ctx, { empty: false, isGuest: false });
    expect(track.mock.calls.map((c) => c[0])).toEqual(["daily_answer_timer_expired"]);
  });

  it("started: once per round, keystrokes and starter chips share one path", () => {
    const round = newDailyFunnelRound();
    for (let i = 0; i < 4; i++) trackDailyAnswerStarted(round, ctx, true);
    expect(track).toHaveBeenCalledTimes(1);
    expect((idx.match(/trackDailyAnswerStarted\(/g) ?? []).length).toBe(1);
    expect(idx).toContain("onChangeText={handleInputChange}");
    expect(idx).toContain("onPress={() => handleInputChange(applyStarter(input, s, answerMax))}");
  });

  it("each event has exactly one call site on Heute", () => {
    expect((idx.match(/trackDailyAnswerTimerExpired\(/g) ?? []).length).toBe(1);
    expect((idx.match(/trackDailyAnswerSubmitted\(/g) ?? []).length).toBe(1);
  });
});

describe("answer preparation: placeholder + starters per question type", () => {
  const TYPES = ["hypothetical", "confession", "memory", "dilemma", "hot_take",
    "prediction", "persuade", "superlative", "judgment", "perspective"];

  it("every question type has a placeholder and 2 short starters in DE/EN/AR", () => {
    for (const l of LANGS) {
      for (const type of TYPES) {
        const p = translations[l].home.answerPrompts[type];
        expect(p?.placeholder.length).toBeGreaterThan(0);
        expect(p.starters).toHaveLength(2);
        for (const s of p.starters) expect(s.length).toBeLessThanOrEqual(30);
      }
    }
  });

  it("unknown type falls back to the generic placeholder, no starters", () => {
    const t = translations.DE.home;
    expect(answerPromptFor(t.answerPrompts, "nope", t.placeholder)).toEqual({ placeholder: t.placeholder, starters: [] });
    expect(answerPromptFor(t.answerPrompts, undefined, t.placeholder).starters).toEqual([]);
    expect(answerPromptFor(t.answerPrompts, "memory", t.placeholder).placeholder).toBe(t.answerPrompts.memory.placeholder);
  });

  it("a starter only fills an empty input and respects the length cap", () => {
    expect(applyStarter("", "Ich würde", 150)).toBe("Ich würde ");
    expect(applyStarter("schon getippt", "Ich würde", 150)).toBe("schon getippt");
    expect(applyStarter("", "abcdef", 4)).toBe("abcd");
  });

  it("starters are optional: shown only while the input is empty, no new required field", () => {
    expect(idx).toContain("{!input && answerPrompt.starters.length > 0 && (");
    expect(idx).toContain("placeholder={answerPrompt.placeholder}");
  });
});

describe("results stay understandable: own answer, payoff, counts", () => {
  it("own answer stays in the list even far down the ranking", () => {
    const answers = Array.from({ length: 30 }, (_, i) => ({ id: `a${i}`, reactionCount: 30 - i, isOwn: i === 25 }));
    const list = selectDailyResultsList(answers);
    expect(list.some((e) => e.item.isOwn && e.rank === 26)).toBe(true);
  });

  it("own answer card with its reaction count in words, plus the social payoff and companion moment", () => {
    // Kartentisch: the own answer is written on the played card
    expect(idx).toContain("<Text style={[styles.playedLabel, { color: cardSuit.ink }, isRtl && styles.rtl]}>{t.home.yourAnswerTitle}</Text>");
    expect(idx).toContain("? `❤️ ${t.home.reactionsCount(ownAnswer.reactionCount)}`");
    expect(idx).toContain(": t.home.ownNoReactionsYet}");
    expect(idx).toContain("<SocialPayoffCard");
    expect(idx).toContain("ref={reactionCompanionRef}");
    expect(idx).toContain("triggerAnswerReaction();");
  });

  it("no unexplained percentages: the list shows counts, the world mood explains its %", () => {
    expect(idx).not.toContain("{pct}%");
    expect(idx).toContain("❤️ {t.home.reactionsCount(a.reactionCount)}");
    expect(idx).toContain("{t.home.worldMoodHint}");
    expect(idx).toContain("{t.home.resultsSortedHint}");
  });
});

describe("Today simplified", () => {
  it("LiveBanner (never enabled) is gone", () => {
    expect(idx).not.toMatch(/LiveBanner|isLiveEventActive/);
    for (const l of LANGS) expect(translations[l].home).not.toHaveProperty("liveBannerMsg");
  });

  it("one primary next action at the end of the day; secondary cards kept, foldable", () => {
    expect((idx.match(/<DayDoneNextAction lang=\{lang\} \/>/g) ?? []).length).toBe(2); // last results + skipped-last
    expect(idx).not.toContain("styles.shareAllBtn");
    expect(idx).toContain("<WeeklyArchive lang={lang} />");
    expect(idx).toContain("{answerOfTheDay && (() => {");
    expect(idx).toContain("{featuredComment && (() => {");
    expect(idx).toContain("<View style={!showCommunity && styles.collapsed}>");
    expect(idx).toContain("{isDayDone && (\n              <>\n                <CliffhangerCard lang={lang} />");
  });

  it("new copy exists in all three languages", () => {
    for (const l of LANGS) {
      const h = translations[l].home;
      for (const k of ["yourAnswerTitle", "ownNoReactionsYet", "alreadyAnsweredMsg",
        "resultsSortedHint", "worldMoodHint", "moreCommunityShow", "moreCommunityHide"] as const) {
        expect(h[k].length).toBeGreaterThan(0);
      }
      expect(h.timeUpDraftKept(90).length).toBeGreaterThan(0);
      expect(h.timeUpEmpty(90).length).toBeGreaterThan(0);
    }
  });
});
