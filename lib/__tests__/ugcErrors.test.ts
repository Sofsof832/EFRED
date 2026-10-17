import { describe, it, expect } from "@jest/globals";
import { classifyUgcError, ugcErrorMessage } from "../ugcErrors";
import { translations } from "../i18n";

// Exact error texts raised by the SQL (answer_content_filter.sql,
// comments.sql/profile_daily_question.sql, block_enforcement.sql,
// user_suspension.sql), as PostgREST returns them.
const pg = (message: string) => ({ message, code: "P0001", details: null, hint: null });

describe("answer moderation errors", () => {
  it("answer filter -> disallowed", () => {
    expect(classifyUgcError(pg("Answer contains disallowed language"))).toBe("disallowed");
  });
  it("existing comment / Profile Question filters keep mapping to disallowed", () => {
    expect(classifyUgcError(pg("Comment contains disallowed language"))).toBe("disallowed");
    expect(classifyUgcError(pg("Question contains disallowed language"))).toBe("disallowed");
  });
  it("a normal error is not classified (callers keep their generic handling)", () => {
    expect(classifyUgcError(pg("duplicate key value violates unique constraint"))).toBeNull();
    expect(classifyUgcError(new Error("Network request failed"))).toBeNull();
    expect(classifyUgcError(null)).toBeNull();
  });
});

describe("blocking / suspension errors", () => {
  it("block trigger -> blocked", () => {
    expect(classifyUgcError(pg("Interaction blocked"))).toBe("blocked");
  });
  it("suspension trigger -> suspended", () => {
    expect(classifyUgcError(pg("Account suspended"))).toBe("suspended");
  });
  it("works for Error objects and room-actions style strings too", () => {
    expect(classifyUgcError(new Error("Interaction blocked"))).toBe("blocked");
    expect(classifyUgcError("rpc failed: Account suspended")).toBe("suspended");
  });
});

describe("localized messages exist in every language", () => {
  it.each(["DE", "AR", "EN"] as const)("%s", (lang) => {
    const s = translations[lang].safety;
    expect(ugcErrorMessage(pg("Answer contains disallowed language"), s)).toBe(s.disallowedContentMsg);
    expect(ugcErrorMessage(pg("Interaction blocked"), s)).toBe(s.interactionBlockedMsg);
    expect(ugcErrorMessage(pg("Account suspended"), s)).toBe(s.accountSuspendedMsg);
    expect(ugcErrorMessage(pg("something else"), s)).toBeNull();
    expect(s.disallowedContentMsg.length).toBeGreaterThan(0);
  });
});
