// first_answer_reaction_seen on Heute must mean "the author really saw the
// own-answer card with its count", not "the card was rendered". The
// geometry is pure (lib/visibility.ts); the dwell/measure wiring in
// app/(tabs)/index.tsx is checked against its source, same approach as the
// other Heute tests (the screen isn't renderable under jest).
import { describe, it, expect } from "@jest/globals";
import { readFileSync } from "fs";
import { join } from "path";

import {
  visibleFraction, isSufficientlyVisible, REACTION_SEEN_MIN_FRACTION, REACTION_SEEN_MIN_VIEW_MS,
} from "../visibility";

const read = (rel: string): string => readFileSync(join(__dirname, rel), "utf8");
const idx = read("../../app/(tabs)/index.tsx");
const viewport = { y: 100, height: 600 }; // window coords: 100..700

describe("visibleFraction", () => {
  it("fully inside / fully outside", () => {
    expect(visibleFraction({ y: 200, height: 100 }, viewport)).toBe(1);
    expect(visibleFraction({ y: 800, height: 100 }, viewport)).toBe(0); // below the fold
    expect(visibleFraction({ y: -300, height: 100 }, viewport)).toBe(0); // scrolled past
  });

  it("partially cut at the bottom and top edges", () => {
    expect(visibleFraction({ y: 650, height: 100 }, viewport)).toBe(0.5);
    expect(visibleFraction({ y: 40, height: 100 }, viewport)).toBe(0.4);
  });

  it("a failed or zero measurement never counts as seen", () => {
    expect(visibleFraction({ y: 0, height: 0 }, viewport)).toBe(0);
    expect(visibleFraction({ y: 200, height: 100 }, { y: 0, height: 0 })).toBe(0);
    expect(visibleFraction({ y: NaN, height: 100 }, viewport)).toBe(0);
  });

  it("threshold is at least half the card", () => {
    expect(isSufficientlyVisible({ y: 650, height: 100 }, viewport)).toBe(true);  // exactly 50 %
    expect(isSufficientlyVisible({ y: 651, height: 100 }, viewport)).toBe(false); // 49 %
  });

  it("same thresholds as the Notifications FlatList", () => {
    expect(REACTION_SEEN_MIN_FRACTION).toBe(0.5);
    expect(REACTION_SEEN_MIN_VIEW_MS).toBe(500);
    expect(read("../../app/notifications.tsx")).toMatch(/itemVisiblePercentThreshold: 50, minimumViewTime: 500/);
  });
});

describe("Heute wiring: reported only after a visible dwell", () => {
  const block = idx.slice(idx.indexOf("const measureOwnCardVisible = "), idx.indexOf("useEffect(() => () => clearReactionSeenTimer(), []);"));

  it("measures the card against the ScrollView viewport, not the window", () => {
    expect(block).toContain("const scroll = scrollViewportRef.current;");
    expect(block).toContain("isSufficientlyVisible({ y: cy, height: ch }, { y: sy, height: sh })");
    expect(idx).toContain("<View ref={scrollViewportRef} style={{ flex: 1 }} collapsable={false}>\n        <ScrollView");
  });

  it("the report sits inside the dwell timeout, behind a second measurement and an eligibility re-check", () => {
    const dwell = block.indexOf("setTimeout(() => {");
    const report = block.indexOf("maybeReportFirstReaction(");
    expect(dwell).toBeGreaterThan(0);
    expect(report).toBeGreaterThan(dwell);
    const inTimeout = block.slice(dwell, report);
    expect(inTimeout).toContain("measureOwnCardVisible((stillVisible) => {");
    expect(inTimeout).toContain("if (!stillVisible || !target) return;");
    expect(block).toContain("}, REACTION_SEEN_MIN_VIEW_MS);");
  });

  it("no longer fires straight from the render-driven effect", () => {
    const effect = idx.slice(idx.indexOf("useEffect(() => {\n    checkOwnCardReactionSeen();"));
    expect(effect.slice(0, effect.indexOf("});") + 3)).not.toContain("maybeReportFirstReaction(");
  });

  it("re-checks on scroll and on the card's layout; scrolling away cancels the dwell", () => {
    expect(idx).toContain("onScroll={() => { if (reactionSeenTargetRef.current) checkOwnCardReactionSeen(); }}");
    expect(idx).toContain("onLayout={() => checkOwnCardReactionSeen()}");
    expect(idx).toContain("ref={ownAnswerCardRef}");
    expect(block).toContain("if (!visible || !reactionSeenTargetRef.current) { clearReactionSeenTimer(); return; }");
  });
});
