// Regression guards for the "Party entspannt & stabil" pass — the server
// and screen details that made Wer hat das gesagt? / Errate meine Antwort
// hang after round 1, Der Hochstapler unstartable with 3 players, and new
// questions appear with their time already up. Source scans, same style as
// dailyTimer.test.ts: cheap, and they fail loudly if a fix is undone.
import { describe, it, expect } from "@jest/globals";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "..", "..");
const src = (p: string) => readFileSync(join(root, p), "utf8");
const roomActions = src("supabase/functions/room-actions/index.ts");
const section = (from: string, to: string) => {
  const a = roomActions.indexOf(from);
  const b = roomActions.indexOf(to, a + from.length);
  expect(a).toBeGreaterThan(-1);
  expect(b).toBeGreaterThan(a);
  return roomActions.slice(a, b);
};

describe("room-actions", () => {
  it("every room handed to advanceRoomRound was selected WITH its id (was id=eq.undefined → stuck after round 1)", () => {
    expect(roomActions).not.toContain('.select("host_id, mode, phase, round_number, total_rounds, used_question_ids, category")');
    expect(roomActions.match(/\.select\("id, host_id, mode, phase, round_number, total_rounds, used_question_ids, category"\)/g)?.length).toBe(2);
  });

  it("advance_round: whosaidit/impostor/guessme start the round and its countdown anchor in ONE update", () => {
    const adv = section('case "advance_round": {', 'case "close_answering": {');
    expect(adv).toContain('advanceRoomRound(supabase, room, "scoring", { stampRoundStart: true })');
    expect(adv).toContain('.update({ round_number: nextRound, phase: "playing", round_advanced_at: new Date().toISOString() })');
    const guard = adv.indexOf('if (room.mode === "whosaidit" || room.mode === "impostor" || room.mode === "guessme") {');
    const genericStamp = adv.indexOf(".update({ round_advanced_at: new Date().toISOString() })");
    expect(guard).toBeGreaterThan(-1);
    expect(genericStamp).toBeGreaterThan(guard);
  });

  it("party/couple keep their Continue signal: close_round never stamps the round", () => {
    const close = section('case "close_round": {', 'case "set_room_timer": {');
    expect(close).not.toContain("stampRoundStart");
    expect(close).not.toContain("round_advanced_at");
  });

  it("start_game is atomic and uses the shared minimums", () => {
    const start = section('case "start_game": {', 'case "advance_round": {');
    expect(start).toContain('.eq("phase", "lobby")');
    expect(start).toContain("MIN_PLAYERS_BY_MODE[room.mode]");
    expect(roomActions).toContain("const MIN_PLAYERS_BY_MODE: Record<string, number> = { whosaidit: 3, impostor: 3, guessme: 2 };");
  });

  it("screens' MIN_PLAYERS match the server", () => {
    const min = (file: string) => Number(/const MIN_PLAYERS = (\d+);/.exec(src(file))?.[1]);
    expect(min("app/(tabs)/play/whosaidit.tsx")).toBe(3);
    expect(min("app/(tabs)/play/impostor.tsx")).toBe(3);
    expect(min("app/(tabs)/play/guessme.tsx")).toBe(2);
  });

  it("rate limits fit a real game night", () => {
    expect(roomActions).toContain("create_room: { max: 30, windowSeconds: 3600 }");
    expect(roomActions).toContain("join_room: { max: 60, windowSeconds: 3600 }");
  });

  it("a guest who wins a round gets the points on the scoreboard", () => {
    const close = section('case "close_round": {', 'case "set_room_timer": {');
    expect(close).toContain('.is("user_id", null)');
    expect(close).toContain('.eq("guest_name", guestName)');
  });

  it("claim_host refuses an unknown host and swaps atomically on the old host_id", () => {
    const claim = section('case "claim_host": {', "// couple_reveal");
    expect(claim).toContain('reason: "host_unknown"');
    expect(claim).toContain('.eq("host_id", room.host_id)');
  });
});

describe("mode screens", () => {
  const screens = ["whosaidit", "impostor", "guessme"].map((m) => [m, src(`app/(tabs)/play/${m}.tsx`)] as const);

  it.each(screens)("%s: relaxed by default, no fixed ANSWER_TIME", (_m, code) => {
    expect(code).not.toMatch(/const ANSWER_TIME = \d+/);
    expect(code).toContain("roomTimerSeconds(");
    expect(code).toContain("answerDeadline(");
  });

  it.each(screens)("%s: the timeout reads what's typed now (refs), not the round's start state", (_m, code) => {
    expect(code).toContain("if (inputRef.current.trim() && !submittedRef.current) void submitAnswer();");
    expect(code).not.toContain("if (input.trim() && !submitted) submitAnswer();");
  });

  it.each(screens)("%s: waiting list, host rescue and lobby timer switch are wired", (_m, code) => {
    expect(code).toContain("useRoomLive(");
    expect(code).toContain("<HostRescueBanner");
    expect(code).toContain("<TimerToggle");
    expect(code).toContain("useAutoStep(");
  });

  it("party: a timeout keeps the typed answer instead of '(keine Antwort)'", () => {
    const party = src("app/(tabs)/play/party.tsx");
    expect(party).not.toContain("const text = timedOut || !input.trim() ? t.common.noAnswer : input.trim();");
    expect(party).toContain("const text = typed || t.common.noAnswer;");
  });

  it("the heartbeat runs once, app-wide", () => {
    expect(src("app/(tabs)/_layout.tsx")).toContain("useRoomHeartbeat();");
  });
});

describe("party_rescue.sql", () => {
  const sql = src("supabase/sql/party_rescue.sql");
  it("creates the presence/progress functions for signed-in players only", () => {
    for (const fn of ["room_heartbeat", "get_room_presence", "room_presence_leave", "get_round_progress"]) {
      expect(sql).toContain(`create or replace function public.${fn}(p_room_id uuid)`);
      expect(sql).toContain(`revoke all on function public.${fn}(uuid) from public, anon;`);
      expect(sql).toContain(`grant execute on function public.${fn}(uuid) to authenticated;`);
    }
  });
  it("repairs the phase check and voting_seconds only when needed, all in one transaction", () => {
    expect(sql).toContain("rooms_phase_check");
    expect(sql).toContain("alter column voting_seconds drop not null");
    expect(sql.indexOf("begin;")).toBeLessThan(sql.indexOf("commit;"));
  });
});
