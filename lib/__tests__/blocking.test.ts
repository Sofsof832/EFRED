import { describe, it, expect, jest, beforeEach } from "@jest/globals";
import { readFileSync } from "fs";
import { join } from "path";

import { users } from "../supabase";
import { showAlert, confirmAlert } from "../alert";
import { translations } from "../i18n";
import {
  useBlockStore, isUserBlocked, canBlockUser, confirmAndBlockUser, unblockUser,
} from "../blocking";
import { alertIfUgcError } from "../ugcAlert";
import { isExpectedSafetyRejection } from "../ugcErrors";

// Hoisted above the imports by babel-jest.
jest.mock("../supabase", () => ({
  users: { block: jest.fn(), unblock: jest.fn() },
}));
jest.mock("../alert", () => ({ showAlert: jest.fn(), confirmAlert: jest.fn() }));

const t = translations.DE;
const block = users.block as unknown as jest.Mock<(id: string) => Promise<void>>;
const unblock = users.unblock as unknown as jest.Mock<(id: string) => Promise<void>>;
const confirm = confirmAlert as unknown as jest.Mock<(o: any) => void>;
const alert = showAlert as unknown as jest.Mock<(title: string, msg: string) => void>;

beforeEach(() => {
  block.mockReset(); unblock.mockReset(); confirm.mockReset(); alert.mockReset();
  useBlockStore.setState({ blockedIds: new Set(), unblockedIds: new Set() });
});

describe("who can be blocked", () => {
  it("only another account author, only when signed in", () => {
    expect(canBlockUser("me", "other")).toBe(true);
    expect(canBlockUser("me", "me")).toBe(false);
    expect(canBlockUser(null, "other")).toBe(false);
    expect(canBlockUser("me", null)).toBe(false); // guest answer
  });
});

describe("block (shared by profile, answer card, comment, report dialog)", () => {
  it("asks for confirmation naming the user and explaining the effect", () => {
    confirmAndBlockUser({ userId: "u2", username: "mira", t });
    expect(block).not.toHaveBeenCalled(); // nothing before confirming
    const opts = confirm.mock.calls[0][0];
    expect(opts.title).toBe(t.safety.blockConfirmTitle("@mira"));
    expect(opts.title).toContain("@mira");
    expect(opts.message).toBe(t.safety.blockConfirmMsg);
    expect(opts.destructive).toBe(true);
  });

  it("on confirm: blocks server-side, updates the session store and the UI immediately", async () => {
    block.mockResolvedValue(undefined);
    const onBlocked = jest.fn();
    confirmAndBlockUser({ userId: "u2", username: "mira", t, onBlocked });
    await confirm.mock.calls[0][0].onConfirm();
    expect(block).toHaveBeenCalledWith("u2");
    expect(useBlockStore.getState().blockedIds.has("u2")).toBe(true);
    expect(onBlocked).toHaveBeenCalledWith("u2");
    expect(alert).toHaveBeenCalledWith("", t.safety.blockedToastNamed("@mira"));
  });

  it("a failed block changes nothing locally and says so", async () => {
    block.mockRejectedValue(new Error("network"));
    const onBlocked = jest.fn();
    confirmAndBlockUser({ userId: "u2", username: "mira", t, onBlocked });
    await confirm.mock.calls[0][0].onConfirm();
    expect(useBlockStore.getState().blockedIds.has("u2")).toBe(false);
    expect(onBlocked).not.toHaveBeenCalled();
    expect(alert).toHaveBeenCalledWith("", t.safety.blockFailedMsg);
  });

  it("without a username the dialog still names someone", () => {
    confirmAndBlockUser({ userId: "u2", username: null, t });
    expect(confirm.mock.calls[0][0].title).toBe(t.safety.blockConfirmTitle(t.safety.someUser));
  });
});

describe("unblock", () => {
  it("unblocks server-side and makes the user visible again in this session", async () => {
    unblock.mockResolvedValue(undefined);
    useBlockStore.getState().markBlocked("u2");
    const ok = await unblockUser({ userId: "u2", t });
    expect(ok).toBe(true);
    expect(unblock).toHaveBeenCalledWith("u2");
    expect(useBlockStore.getState().blockedIds.has("u2")).toBe(false);
    expect(isUserBlocked("u2", new Set(["u2"]), useBlockStore.getState())).toBe(false);
  });
  it("a failed unblock reports it", async () => {
    unblock.mockRejectedValue(new Error("x"));
    expect(await unblockUser({ userId: "u2", t })).toBe(false);
    expect(alert).toHaveBeenCalledWith("", t.safety.unblockFailedMsg);
  });
});

describe("list visibility (Feed / Heute filter)", () => {
  const empty = { blockedIds: new Set<string>(), unblockedIds: new Set<string>() };
  it("hides users blocked at load or during the session", () => {
    expect(isUserBlocked("u2", new Set(["u2"]), empty)).toBe(true);
    expect(isUserBlocked("u3", new Set(), { ...empty, blockedIds: new Set(["u3"]) })).toBe(true);
    expect(isUserBlocked("u4", new Set(), empty)).toBe(false);
    expect(isUserBlocked(null, new Set(["x"]), empty)).toBe(false); // guest content stays
  });
});

describe("every entry point uses the same block flow", () => {
  const root = join(__dirname, "..", "..");
  const src = (p: string) => readFileSync(join(root, p), "utf8");
  it.each([
    ["Player profile ⋯", "app/player/[id].tsx"],
    ["Answer card ⋯ (Feed)", "app/(tabs)/feed.tsx"],
    ["Answer card ⋯ (Heute)", "app/(tabs)/index.tsx"],
    ["Answer card ⋯ (Party)", "app/(tabs)/play/party.tsx"],
    ["Comment menu", "components/CommentSection.tsx"],
    ["Report dialog", "components/ReportModal.tsx"],
  ])("%s", (_label, file) => {
    expect(src(file)).toContain("confirmAndBlockUser(");
  });
  it("profile offers unblock", () => {
    expect(src("app/player/[id].tsx")).toContain("unblockUser(");
  });
});

describe("suspended-user UX", () => {
  const roomActionsBody = 'room-actions 500: {"error":{"code":"P0001","message":"Account suspended"}}';
  it.each(["DE", "AR", "EN"] as const)("localized message (%s)", (lang) => {
    alert.mockReset();
    expect(alertIfUgcError(new Error(roomActionsBody), translations[lang])).toBe(true);
    expect(alert).toHaveBeenCalledWith("", translations[lang].safety.accountSuspendedMsg);
  });
  it("covers create/join (room-actions), vote/agreement/submission (PostgREST) shapes", () => {
    expect(alertIfUgcError({ message: "Account suspended", code: "P0001" }, t)).toBe(true);
    expect(alertIfUgcError(new Error("Interaction blocked"), t)).toBe(true);
    expect(alertIfUgcError(new Error("room-actions 404: Room not found"), t)).toBe(false);
  });
  it("expected rejections are not Sentry errors", () => {
    expect(isExpectedSafetyRejection(roomActionsBody)).toBe(true);
    expect(isExpectedSafetyRejection("room-actions 500: internal")).toBe(false);
  });
});
