# Multiplayer Edge Cases — Pre-flight Review: whosaidit, impostor, guessme

**Scope:** read-only, no code changed. These three modes are fully built and
deployed but have never been played by real concurrent players. This traces
their state machines deliberately — leave-mid-phase, simultaneous action,
never-acts/no-timeout, reconnect — against party/couple as the proven
baseline, so what's worth hardening can be decided before anyone hits them.

**Method:** full read of `supabase/sql/whosaidit_mode.sql` (364 lines),
`impostor_mode.sql` (871 lines), `guessme_mode.sql` (547 lines), every
whosaidit/impostor/guessme-related case in
`supabase/functions/room-actions/index.ts`, the three mode screens'
phase-restore and phase-transition handlers, `store/index.ts`'s room store,
and the equivalent party/couple code paths for comparison. Every claim below
has a file:line citation.

---

## 0. TL;DR

1. **There is no timeout anywhere in these three modes — confirmed, not
   assumed.** Grepped all three SQL files for `deadline`/`timeout`/
   `expires_at`/auto-advance patterns: zero matches. The only cron job in
   the whole project (`supabase/sql/daily_cron.sql`) is unrelated to rooms.
   Every phase transition in whosaidit/impostor/guessme depends entirely on
   a specific human tapping a specific button, forever, with no fallback.
2. **There is no leave/disconnect detection anywhere in the app — not just
   these three modes.** `leaveRoom()` (`store/index.ts:598-602`) only clears
   local client state and unsubscribes the realtime channel. It never
   touches `room_participants` server-side. Backgrounding, force-quitting,
   or losing connection is **indistinguishable from being slow** to every
   other client and to the server. This is inherited baseline risk across
   the whole app, not something new to these three modes. A player who's
   stuck watching a dead round is not trapped in the UI, though — a ✕
   leave button exists on every non-entry screen in all three modes
   (§1.1) — but the *room*, and everyone still in it, stays dead.
3. **Guessme is structurally the most fragile of the three, exactly as
   suspected.** Whosaidit and impostor gate every phase transition to the
   **host** — the same single point of failure party/couple already have,
   proven and accepted. Guessme gates **three of its four transitions to
   the current round's target** — a role that **rotates through every
   participant**, not just the host. In an N-round guessme game, there are
   effectively N different people whose dropped connection can permanently
   stall the room, not one.
4. **Confirmed, direct answer to the judging-phase worry: if the target
   leaves during `judging`, the round is stuck with no host or server
   override.** `judge_predictions` (`guessme_mode.sql:454-456`) rejects any
   caller who isn't the exact target `auth.uid()`. No host override exists
   anywhere — the host's own screen shows nothing but a spinner
   (`guessme.tsx:982-986`), though the host (and everyone else) can still
   tap ✕ to leave the UI locally (see §1.1). This is the single worst
   finding in this review. **One important nuance, traced in §1.7: the
   departed target CAN technically rejoin server-side — `join_room` has no
   phase gate — but nothing client-side remembers the room or offers a
   rejoin affordance, so in practice this is only self-healing if the
   player still has the room code and thinks to retype it.**
5. **Good news, direct answer to a different named worry: "the impostor
   leaves before voting" does NOT break the round.** `close_impostor_round`
   doesn't wait for completeness — it scores whatever `impostor_votes` rows
   exist (`impostor_mode.sql:810-822`, a `left join`). A missing vote from
   anyone, including the impostor themselves, just resolves to "didn't
   guess correctly" via `coalesce(...)`. Same graceful-degradation pattern
   in whosaidit's `close_guessing_round`. The host does not need everyone
   to act — only needs to decide when to close.
6. **A different impostor risk exists that isn't about leaving mid-round:
   the impostor *pick itself* can land on someone already gone.**
   `start_impostor_round`'s selection (`impostor_mode.sql:495-499`) has no
   liveness filter — it's a plain `order by random()` over every
   `room_participants` row. If it picks an absent player, nobody present
   ever receives the "odd one out" variant, so the round completes with no
   impostor to find and the absent pick still scores as "survived
   undetected." Same root cause as guessme's target-rotation problem (§4)
   — worth fixing together.
7. **All double-tap/simultaneous-host-action protection is solid across all
   three modes**, matching party's proven idiom exactly: every phase claim
   is an atomic `update ... where phase = 'X'` that only the first caller
   wins. Checked all 7 claims (`close_answering`,
   `close_impostor_answering`, `close_guessme_answering`,
   `close_guessme_predicting`, `close_guessing_round`,
   `close_impostor_round`, `judge_predictions`, plus `advance_round` for
   all three modes) — every one is race-safe. This is the one category
   that needed **no** hardening.
8. **Reconnect restores the correct phase in all three modes** (server
   `rooms.phase` drives `enterRoom`'s dispatch, not client memory) but
   **not whether you already acted** — all three modes unconditionally
   reset `submitted`/`voted`/`predicted` flags to `false` on every phase
   entry, including a reconnect mid-phase. Harmless in practice (every
   submit is an upsert), but the UI briefly lies about your own status.

---

## 1. Cross-cutting structural facts

### 1.1 No presence, no heartbeat, no leave detection (whole app, not new)

`store/index.ts:598-602`:
```ts
leaveRoom: () => {
  const { channel } = get();
  if (channel) channel.unsubscribe();
  set({ room: null, participants: [], channel: null, isHost: false, hostToken: null });
},
```
Purely local. Grepped `room-actions/index.ts` for `presence`/`onDisconnect`/
`leave_room`/`last_seen`/`heartbeat` — zero matches. There is no server-side
concept of "this participant is gone." A `room_participants` row, once
written, is permanent until the room itself is deleted (`create_room`'s
host-leaves-lobby path aside). This means every finding below about "X
leaves" really means "X's client stops sending requests" — the server has
no way to know the difference between that and X just being slow.

**Correction to how "stuck" reads below: the player isn't trapped, the
room is.** All three mode screens render the same ✕ `handleLeave` button
outside the entry phase that party's `handleLeave` established
(`party.tsx:1472-1474`), confirmed identically present at
`whosaidit.tsx:649-653`, `impostor.tsx` (same pattern), and
`guessme.tsx:677-680`. Any player — including one watching a permanently
dead round — can tap it and back out of the screen immediately. What
"stuck forever" means throughout this report is specifically *the room
never progresses for whoever stays in it*, not that anyone is UI-locked.

### 1.2 Host reassignment does not exist, anywhere

Grepped all of `room-actions/index.ts` for host reassignment logic —
`host_id` is set exactly once, at `create_room` (`room-actions/index.ts:491`),
and never written again by any other action, for any mode. If a host
disconnects, there is no mechanism, automatic or manual, that hands host
authority to anyone else. This is true for party and couple today, already
accepted risk — see §4 for why it matters more for guessme.

### 1.3 Every phase-transition claim is atomic and double-tap-safe (positive finding)

Every close-phase action across all three modes follows the identical,
proven idiom party's `close_round` established
(`room-actions/index.ts:1270-1292`): `update rooms set phase = 'next' where
id = X and phase = 'current'`, and only the caller whose update actually
matched a row proceeds. A second, concurrent, or retried call gets zero
rows back and returns `{ already_closed: true }` harmlessly. Verified
individually:

| Claim | Location | Guard |
|---|---|---|
| `close_answering` (whosaidit) | `room-actions/index.ts:961-967` | `.eq("phase","playing")` |
| `close_impostor_answering` | `room-actions/index.ts:1006-1012` | `.eq("phase","playing")` |
| `close_guessme_answering` | `room-actions/index.ts:1067-1073` | `.eq("phase","playing")` |
| `close_guessme_predicting` | `room-actions/index.ts:1114-1120` | `.eq("phase","predicting")` |
| `close_guessing_round` | `whosaidit_mode.sql:299-302` | `.eq("phase","guessing")` |
| `close_impostor_round` | `impostor_mode.sql:784-787` | `.eq("phase","accusing")` |
| `judge_predictions` | `guessme_mode.sql:458-461` | `.eq("phase","judging")` |
| `advance_round` (all 3 modes) | `room-actions/index.ts:826-916` | per-mode atomic claim, see §1.3.1 |

**One nuance worth flagging, not a bug:** `advance_round`'s guessme branch
(`room-actions/index.ts:894-916`) calls `start_guessme_round` for the *next*
round **before** claiming the current round's advance. The file's own
comment (`room-actions/index.ts:879-893`) explains why this is safe — a
losing concurrent "Continue" tap computes the identical round number and
`start_guessme_round`'s `on conflict do nothing`
(`guessme_mode.sql:298-300`) makes the duplicate call a no-op. Traced this
myself against the guessme SQL and confirmed it holds: there's no "wrong
round's target" outcome possible here, unlike impostor's version (which
*is* windowed — see §3's accusing-phase entry — but that window is also
already documented and handled client-side with a retry, not silently
broken).

### 1.4 Independent per-player submissions never race each other

`submit_guesses`, `submit_impostor_vote`, and `submit_prediction` are all
upserts keyed on a unique constraint that includes the submitting user's id
(`answer_guesses(room_id, round_number, guesser_id, answer_id)`,
`impostor_votes(room_id, round_number, voter_id)`,
`guessme_predictions(room_id, round_number, predictor_id)`). Two different
players submitting "at the same moment" can never conflict with each other
— different rows, no shared lock contention beyond normal row-level
concurrency. **The "two players submit simultaneously" scenario asked
about does not exist as a real risk in any of the three modes.**

### 1.5 Phase-advance arriving while a player is still writing

Realtime `onRoomUpdate` flows straight into `useRoomStore.setRoom`, and each
screen's `useEffect([room?.phase, room?.round_number])` immediately
dispatches the new phase — there is no confirmation, no grace period. If
the host closes a phase (e.g. `close_answering`) while another player is
mid-keystroke on their answer, that player's screen flips away and their
unsent input is silently discarded — no error, no data corruption, just
lost participation for that round. **This is not a new risk**: it's
identical to party's existing "host can end voting/answering early"
authority, which the game has always given hosts. Verified this is the same
shape in all three new modes (whosaidit `whosaidit.tsx`, impostor
`impostor.tsx`, guessme `guessme.tsx` all drive phase purely off `rooms`
realtime, no local override). Not ranked as a finding — it's intentional
existing behavior, not a defect these modes introduced.

### 1.6 Reconnect: phase is right, "did I already act" is not

All three screens restore phase correctly from server state on mount/join
(`enterRoom`, dispatching to the matching `enter*` function per
`room.phase` — `whosaidit.tsx:292-296`, `impostor.tsx:235-239`, and the
equivalent phase-transition effect in `guessme.tsx`). That part is solid —
a real app restart mid-round lands you back on the correct screen.

What's **not** re-derived from the server: whether you personally already
submitted this phase's action. Every `enter*` handler unconditionally
resets the local flag:

- `whosaidit.tsx:485-486` — `enterGuessing()`: `setGuesses({});
  setGuessesSubmitted(false);` — always, including when re-entering an
  already-in-progress guessing phase you'd already submitted to.
- `impostor.tsx:442-443` — `enterAccusing()`: `setMyVote(null);
  setVoteSubmitted(false);` — same pattern.
- `guessme.tsx` — the equivalent answering/predicting entry points reset
  `submitted`/`predictionSubmitted` the same unconditional way.

**Consequence:** a player who submits, then force-quits and reopens the app
while the room is still in that same phase, sees the submission UI again as
if they hadn't acted. Tapping submit again is harmless — every one of these
is an upsert (`on conflict ... do update`) — but the screen briefly lies
about their own status until they either notice their guesses look
reset or just resubmit. **Cosmetic, not data-breaking**, but worth an
honest mention since it's the same shape in all three modes and would read
as a real bug to a first-time player mid-round.

### 1.7 Recovery path: can a departed host/target actually rejoin?

Every "stuck forever" finding in §2–§4 assumes the departed player never
comes back. That assumption needed checking, not assuming, since it
changes both the severity and the right fix — so it was traced directly
rather than left implicit.

**Server-side, rejoining mid-round is actually allowed.** `join_room`
(`room-actions/index.ts:559-674`) only rejects on room not found/inactive
(`:569-581`), a mode mismatch (`:592-597`), guest-in-a-real-account-only-mode
(`:625-630`), or the room being at capacity (`:632-643`). **There is no
`phase === 'lobby'` check anywhere in this handler.** The participant write
itself is the same `upsert(..., { onConflict: "room_id,user_id" })`
already used for ordinary retries (`:658-662`), so a departed host or
target rejoining mid-round with the same account hits no conflict — the
existing `room_participants` row is just re-touched, and the RPCs that
gate on `host_id`/`target_user_id` would accept them immediately, since
those checks are against user id, not against "did you ever leave."

**Client-side, nothing makes that reachable in practice.** `useRoomStore`
is explicitly **not** wrapped in `persist()` (`store/index.ts:574`,
confirmed by the store's own comment at `:558-561`: "never persisted...
guest host status, like real host status, doesn't survive an app
restart"), unlike `useAuthStore`/`useLangStore`/`useProgressStore`, which
all are. After a force-quit or a killed background app, the client has
**zero memory of which room it was in** — not the room id, not the code.
Grepped the app for any "rejoin your last room" affordance (recent-room
banner, deep link, stored code) — none exists anywhere.

**Net effect:** the departed player's only path back into a stuck round is
to still have the room code memorized or written down somewhere outside
the app, navigate to the join screen themselves, and retype it — while the
round is still in whatever phase can accept them. That's not a realistic
self-service recovery for someone who force-quit mid-game and didn't
think to save the code first. **"Stuck forever" in §2–§4 is therefore the
right practical framing**, but the root cause is more precisely "no
persisted room memory + no rejoin affordance," not "the server refuses
them" — which matters for the fix: the cheapest real mitigation may be
persisting the current room id and surfacing a "rejoin your game" prompt
on the Play tab, since `join_room` already accepts the rejoin with no
server-side changes needed. A host/target-override RPC (the fix suggested
in §6) is the fallback for when the departed player genuinely isn't coming
back, not the only option.

---

## 2. Whosaidit — phase by phase

`lobby → playing (answering) → guessing → scoring → playing (next round) / ended`

- **lobby → playing**: `start_game`, host-only (existing party pattern,
  unaffected here). No new risk.
- **playing (answering)**: identical submission path to party
  (`answers.submit`, unchanged) — proven. Each player has their own
  15/20s-style countdown; timing out only auto-submits *their own* answer
  (`whosaidit.tsx:272-275`, `handleTimeUp` calls `submitAnswer()`, nothing
  else). It does **not** auto-close the phase.
  - **Host leaves during answering**: nobody else can call
    `close_answering` (`room-actions/index.ts:951`, `isRoomHost` check) —
    the round is stuck at `playing` with no way to advance. Every non-host
    player sees an infinite "waiting for others" spinner
    (`whosaidit.tsx:844-846`) until they tap ✕ and leave (§1.1); the room
    itself never progresses for anyone who stays.
- **playing → guessing** (`close_answering`, `room-actions/index.ts:942-979`):
  host-only, atomic. Same failure mode as above if attempted while host is
  gone — the call itself is safe (403, not a crash), but nobody but the
  host can ever succeed at it.
- **guessing**: `submit_guesses` is a full-batch upsert, independent per
  player (§1.4). **A player who never guesses does not block anything** —
  see next bullet.
  - **Host leaves during guessing (the user's named scenario)**:
    `close_guessing_round` checks `auth.uid()` against `rooms.host_id`
    directly inside the SQL function itself
    (`whosaidit_mode.sql:289-291`), independent of `room-actions` entirely
    (this RPC is called directly from the client, not routed through the
    edge function). **Confirmed: if the host is gone, this can never
    succeed — the round is stuck in `guessing` forever, no fallback.**
    Every other player sees the same spinner-with-no-escape as above.
  - **A non-host player leaves during guessing without submitting**: no
    problem. `close_guessing_round`'s scoring loop
    (`whosaidit_mode.sql:309-339`) is a `left join` against
    `answer_guesses` — `coalesce(cc.cnt, 0)` / `coalesce(fc.cnt, 0)` treat
    a missing guesser as contributing zero correct/fooled counts. The host
    can close whenever they judge enough people have guessed.
- **guessing → scoring** (`close_guessing_round`): host-only, atomic, as
  above.
- **scoring → playing/ended** (`advance_round`): host-only, atomic
  (`room-actions/index.ts:815,826-834`). Double-tap-safe via `applied`
  check on `advanceRoomRound`.

**Whosaidit's entire failure surface is "the host leaves," identical in
kind to party's existing accepted risk** — no phase in whosaidit is *more*
exposed than party already is.

---

## 3. Impostor — phase by phase

`lobby → playing (answering, per-player variant) → accusing → scoring → playing (next round) / ended`

- **playing (answering)**: each player fetches their own variant via
  `get_my_question` (`impostor_mode.sql:520-570`), not the shared
  `rooms.question_id`. **Documented, already-handled race**: `advance_round`
  claims `scoring→playing` *before* calling `start_impostor_round`
  (`room-actions/index.ts:838-849`, comment explains this deliberately),
  so there's a brief window where a fast client could see `phase='playing'`
  before its `impostor_rounds` row exists. `get_my_question` raises
  `'Round not ready yet'` (`impostor_mode.sql:555-557`) in that window —
  the client handles it with a short retry, not a crash
  (`impostor.tsx`'s `fetchMyQuestionWithRetry`, `QUESTION_RETRY_ATTEMPTS`).
  This is a real window but a genuinely handled one — not a finding.
  - **Host leaves during answering**: same as whosaidit — nobody else can
    call `close_impostor_answering` (`room-actions/index.ts:996`,
    `isRoomHost`). Stuck.
- **playing → accusing** (`close_impostor_answering`): host-only, atomic.
- **accusing**: `submit_impostor_vote` independent per player (§1.4).
  - **"The impostor leaves before voting" (the user's named scenario) —
    confirmed does NOT break the round.** `close_impostor_round`'s scoring
    loop (`impostor_mode.sql:810-822`) is a `left join` against
    `impostor_votes`; a missing vote from *anyone*, including the
    impostor, resolves via `coalesce(v_row.loop_vote = v_impostor_id,
    false)` (`:838`) to "not correct" — never blocks the close. The host
    doesn't wait for completeness, same as whosaidit.
  - **One real but minor scoring artifact from this same gap**:
    `v_total_players` is computed by counting `room_participants` rows
    (`impostor_mode.sql:801-803`), not by any notion of who's still
    connected. An impostor who left is still counted toward "how many
    players could have suspected me," so if the remaining (actually
    present) players don't unanimously vote for the absent impostor, they
    still get scored "survived undetected" (+15 XP,
    `impostor_mode.sql:828-829`) purely because nobody who *could* vote
    did. Not a break — a mildly wrong-feeling scoring outcome. Same root
    cause (`room_participants` rows are never pruned) will very slightly
    skew any mode's per-round math whenever someone has actually left, not
    unique to impostor, just most visible here because of the "survived
    undetected" framing.
  - **Host leaves during accusing**: `close_impostor_round` checks
    `auth.uid()` against `rooms.host_id` directly
    (`impostor_mode.sql:774`), same as whosaidit's equivalent. Stuck
    forever, no fallback.
- **accusing → scoring** (`close_impostor_round`): host-only, atomic.
- **scoring → playing/ended** (`advance_round`): host-only, atomic
  (`room-actions/index.ts:850-877`), double-tap-safe via the explicit
  `claimed` check before calling `start_impostor_round`.

**A second, more important gap in the same family as guessme's rotation
issue (§4): `start_impostor_round` can pick a departed participant as the
impostor, silently voiding the round's entire mechanic.** The pick has no
liveness filter:

```sql
select rp.user_id into v_impostor_user_id
from public.room_participants rp
where rp.room_id = p_room_id and rp.user_id is not null
order by random()
limit 1;
```
(`impostor_mode.sql:495-499`) — any row in `room_participants` is eligible,
including someone who left rounds ago. If it lands on an absent player,
**every present participant receives the same variant A question** (only
the picked impostor would have gotten variant B, and they're not there to
answer). The round completes cleanly — nobody's blocked, `close_impostor_round`
scores normally — but there is no impostor to find, so every accusation is
scored against an absent, un-findable target, and the absent player still
collects the "survived undetected" +15 XP described just below. Unlike
guessme's version of this bug, this one doesn't stall anything — it
silently voids the round's premise while looking like a normal completed
round. Same root cause as guessme's rotation issue (`room_participants`
rows are never liveness-filtered) — worth fixing together, see §6.

**One structural note distinct to impostor**: `impostor_rounds` and
`question_pairs` are RLS-gated to `phase in ('scoring','ended')` only
(`impostor_mode.sql:244-256, 266-276` — deliberate, to protect the
impostor's identity pre-reveal). If a round is permanently stuck at
`accusing` (host gone), **nobody, including the players themselves, can
ever read who the impostor was or what the two question variants were** —
there's no partial-state visibility to fall back on. This doesn't make the
stall worse functionally (the round was dead either way), but it does mean
there's zero debugging/closure available to the players stuck in it — the
room just goes quiet forever with no "at least tell us what happened."

**Impostor's failure surface is also entirely "the host leaves,"** same
inherited risk class as party/whosaidit. The one impostor-specific wrinkle
is the RLS-driven total information blackout on a stuck round, and the
minor "absent impostor scores as successful" artifact — both low severity.

---

## 4. Guessme — phase by phase (the one that worries you, correctly)

`lobby → playing (target answers) → predicting → judging → scoring → playing (next round, new target) / ended`

This is the one mode where the gating role is **not the host** — it's
whoever `guessme_rounds.target_user_id` says is this round's target, a
different person almost every round (`guessme_mode.sql:274-291`: round 1 =
`rooms.host_id` directly; round N≥2 = `room_participants` ordered by
`joined_at`, `target = participants[(N-1) mod count]`).

**Note this makes round 1 a special case, not a distinct one**: since
round 1's target is *always* `rooms.host_id` (`guessme_mode.sql:274-275`,
confirmed directly in the SQL, not inferred), findings #1–#3 below and
whosaidit/impostor's "host leaves" findings (#4–#5) describe the exact
same person for round 1 specifically. The genuinely new risk this section
describes only diverges from the host-leaves baseline starting round 2,
once the target rotates to someone who isn't the host.

- **playing (target answers)**: same shared answer path as
  party/whosaidit. Non-target participants see a pure waiting screen with
  **no host escape hatch at all** (`guessme.tsx`, the non-`isTarget` branch
  of the `playing` phase render — confirmed no button rendered there for
  anyone, host included).
  - **Target leaves before answering**: `close_guessme_answering`
    (`room-actions/index.ts:1035-1085`) is gated to `isRoundTarget`
    (`:1050`, defined `room-actions/index.ts:203-218`) — checks
    `guessme_rounds.target_user_id === caller`. If the target is gone,
    *nobody* — not the host, not any other participant — can pass this
    check. It also independently requires the target to already have an
    `answers` row (`:1054-1065`, `"Submit your answer first"`), so even if
    someone else could theoretically call it, there's nothing for it to
    advance yet anyway. **Round stuck at `playing` forever.**
- **playing → predicting** (`close_guessme_answering`): target-only,
  atomic, per above.
- **predicting**: non-target participants call `submit_prediction`,
  independent upserts (§1.4) — a non-target who never predicts does not
  block anything (there's no completeness check anywhere in
  `close_guessme_predicting` or `judge_predictions`, mirroring whosaidit/
  impostor's graceful-degradation pattern).
  - **Target leaves during predicting** (after answering, before tapping
    "start judging"): `close_guessme_predicting`
    (`room-actions/index.ts:1095-1132`) is also `isRoundTarget`-gated
    (`:1110`). Same dead end — **stuck forever**, and every prediction
    already submitted sits unread: `guessme_predictions`' own RLS only
    opens up others' rows once `phase in ('judging','scoring','ended')`
    (`guessme_mode.sql:223-233`) — a permanently-`predicting` room means
    those predictions are permanently invisible to anyone but their own
    author, not just temporarily hidden.
- **predicting → judging** (`close_guessme_predicting`): target-only,
  atomic, per above.
- **judging**: **the scenario you specifically flagged.**
  `judge_predictions` (`guessme_mode.sql:396-543`) is target-only —
  `if v_target_user_id is distinct from v_caller then raise exception
  'Forbidden: target only'` (`:454-456`). Confirmed directly in the client
  too: every judging-phase action (`handleFinishJudging` →
  `roomsApi.judgePredictions`, `guessme.tsx:540`) only renders behind
  `isTarget` (`guessme.tsx:936`); every other participant — host included
  — sees nothing but `t.guessme.waitingForJudging` and a spinner
  (`guessme.tsx:982-986`); ✕ (§1.1) lets them leave the screen, but no
  button, override, or path forward exists to actually advance the round.
  **Confirmed: if the target leaves during judging, the round — and the
  entire room, since nothing downstream of it can ever run — has no
  server or host recovery path (see §1.7 for the caveat on whether the
  target themselves could still rejoin and finish it). This is real, and
  it's the worst finding in this review.**
- **judging → scoring** (`judge_predictions`): target-only, atomic, per
  above. Also handles the "target leaves mid-judging, having marked *some*
  predictions but not all" case gracefully *if they do reach this call*:
  any prediction not covered by `p_results` defaults to a miss rather than
  staying `NULL` forever (`guessme_mode.sql:482-487`, decision #7 in the
  file's own header, `:123-129`). This only helps if the target actually
  calls `judge_predictions` at all — it does nothing for the leave-before-
  submitting-anything case above.
- **scoring → playing/ended** (`advance_round`): reverts to **host-only**
  here (`room-actions/index.ts:815`), same as every other mode — so once a
  round *does* reach scoring, round-advance is exactly as resilient (or
  not) as whosaidit/impostor/party. The fragility is entirely concentrated
  in the three target-gated transitions before scoring.

**Compounding factor unique to guessme: the departed target stays in the
rotation forever.** `start_guessme_round`'s round≥2 target math
(`guessme_mode.sql:285-291`) computes `target = participants[(N-1) mod
count]` from `room_participants` rows — which, per §1.1, are never removed
when someone leaves. If a player who already left is ever the modular
target again in a later round (a near-certainty in any game with more
rounds than participants), **the exact same stall recurs**, with no memory
of it having happened before. This isn't a one-off risk — it's a
structurally repeating one across a single game's lifetime, roughly once
per full rotation.

---

## 5. Comparison to party/couple — what's actually new here

| | party | couple | whosaidit / impostor | guessme |
|---|---|---|---|---|
| Round-close gated to | host only (`room-actions/index.ts:1266`) | **either participant** (`:1253-1265`) | host only | **rotating target** (not host) |
| Timeout on the one phase that can stall | Sudden Death: 15s **client-side** countdown only, no server enforcement — but... | n/a | none | none |
| Manual override if the timer/host never resolves it | **yes** — `resolve_tie_continue` explicitly accepts `phase='sudden_death'` as a host escape hatch (`room-actions/index.ts:1509-1537`, comment: *"if nobody submits during the 15s blitz, there's no server-side timer to auto-resolve it, so the host falling back to 'just accept the tie' is what prevents the room getting stuck forever"*) | n/a (either partner can always just close) | **none** | **none** |
| Scoring waits for full completeness | no (graceful, same as new modes) | n/a | no (graceful) | no (graceful) |
| Departed participant still counts toward totals | yes (inherited) | yes | yes | yes, **and** can be re-selected as target |

**The honest comparison isn't "old modes are safe, new modes aren't" — it's
narrower than that.** Party already accepts "host leaves = round dies" as a
risk; whosaidit and impostor inherit exactly that same risk, unchanged, not
worse. What's genuinely new and worse:

1. **Couple already solved the "one person is unavailable" problem better
   than any of the three new modes did** — participant-scoped, not
   host-scoped, close authority. Nobody carried that pattern into
   whosaidit/impostor/guessme, even though whosaidit and impostor's
   answering/guessing/accusing phases could have used the same
   "any participant with standing can close" idea instead of hard host-only.
2. **Party's one genuinely stall-prone phase (Sudden Death) has a manual
   escape hatch. None of the three new modes have an equivalent for any of
   their stall-prone phases.** This is the clearest, most concrete
   regression relative to the existing proven baseline — the team already
   knew to build this kind of fallback once, and it wasn't repeated here.
3. **Guessme's target-rotation spreads the single-point-of-failure role
   across every player, not just the host**, which no existing mode does.

---

## 6. Ranked findings

Ranked by blast radius first (breaks the round for everyone > breaks it for
one player > looks wrong), then by how likely it is to actually get hit
given real usage patterns.

### Breaks the round for everyone, permanently, no recovery

| # | Finding | Code path | Fix |
|---|---|---|---|
| 1 | **Guessme: target leaves during `judging` → room dead forever, host has zero visibility or override.** Worst finding in this review — judging is the last of three target-gated transitions, and by that point real prediction/answer data already exists that nobody can ever act on. | `judge_predictions` target check: `guessme_mode.sql:454-456`. Client: no host branch anywhere in `guessme.tsx`'s judging-phase render (`:936-987`). | **Server + client.** Server needs a way for the host (or a timeout) to force-resolve a stuck judging phase — e.g. an explicit "target abandoned, host takes over judging" escape hatch mirroring `resolve_tie_continue`'s pattern, or an all-miss auto-resolution after a grace period. Client needs a host-visible button to trigger it once available. |
| 2 | **Guessme: target leaves during `predicting` (after answering, before "start judging") → room dead, and every already-submitted prediction becomes permanently unreadable** (RLS gates non-own predictions to `phase in ('judging','scoring','ended')`, which can never arrive). | `close_guessme_predicting` target check: `room-actions/index.ts:1110`, `isRoundTarget`: `:203-218`. RLS: `guessme_mode.sql:223-233`. | **Server + client.** Same shape of fix as #1, one phase earlier. |
| 3 | **Guessme: target leaves before ever answering** → round never leaves `playing`. Lowest-cost version of the same class (least work lost) but still a full stall. | `close_guessme_answering`: `room-actions/index.ts:1035-1085`, `isRoundTarget` check `:1050`. | **Server + client**, same escape-hatch shape, or: let the host re-trigger `start_guessme_round` for a *different* target if the current one never answers within some window. |
| 4 | **Whosaidit: host leaves during `playing` or `guessing`** → round permanently stuck; every non-host player sees an unbreakable spinner. | `close_answering`: `room-actions/index.ts:951` (`isRoomHost`). `close_guessing_round`: `whosaidit_mode.sql:289-291` (checked independently inside the RPC itself, not just at the edge-function layer). | **Server + client.** Same risk party already accepts, so the fix (if pursued) should be shared infrastructure — a host-abandonment escape hatch or host-migration mechanism — not a whosaidit-specific patch. |
| 5 | **Impostor: host leaves during `playing` or `accusing`** → same shape as #4, plus the RLS-driven total information blackout described in §3 (nobody can ever see what the round even was). | `close_impostor_answering`: `room-actions/index.ts:996`. `close_impostor_round`: `impostor_mode.sql:774`. RLS: `impostor_mode.sql:244-256, 266-276`. | Same as #4 — shared host-abandonment fix, not impostor-specific. |

### Breaks it for one player / one round only, doesn't kill the room

| # | Finding | Code path | Fix |
|---|---|---|---|
| 6 | **A player mid-input when the host closes a phase early loses their unsent input**, no warning. Inherited from party's existing "host can end early" authority — not a defect these modes introduced, listed for completeness since it was explicitly asked about. | Realtime-driven phase dispatch in all three screens, no local override anywhere. | If ever addressed, **client-side** only — a "are you sure, N players haven't answered" confirmation on the host's close action, same fix would apply to party too. |
| 7 | **Impostor: an absent (left) impostor can still score "survived undetected" (+15 XP)** purely because `v_total_players` counts `room_participants` rows, not connected players, and nobody who's actually present happened to vote for someone who isn't. | `impostor_mode.sql:801-803` (count), `:828-829` (scoring branch). | **Server-side**, low priority — would need a real presence signal to fix properly (see finding on §1.1), not patchable in isolation without one. |
| 8 | **Impostor: `start_impostor_round` can pick an already-departed participant as the impostor**, silently voiding the round's mechanic — every present player gets the same variant, there's no impostor to find, and the absent pick still scores "survived undetected." Same root cause as guessme's rotation issue in §4 (`room_participants` rows are never liveness-filtered), and shares its fix. | `impostor_mode.sql:495-499` (the `order by random()` pick, no liveness filter). | **Server-side.** Same fix as guessme's rotation compounding factor (§4) — either a liveness/last-active signal to filter eligible picks against, or, cheaper short-term, exclude participants whose most recent action predates some threshold. Worth fixing once, shared between both modes, not twice. |

### Looks wrong, no functional harm

| # | Finding | Code path | Fix |
|---|---|---|---|
| 9 | **All three modes reset "did I submit" state unconditionally on phase re-entry**, so a reconnecting player who already acted sees the action screen again as if they hadn't. Harmless — every submit is an upsert — but reads as a bug. | `whosaidit.tsx:485-486` (`enterGuessing`), `impostor.tsx:442-443` (`enterAccusing`), equivalent in `guessme.tsx`. | **Client-side only, and confirmed feasible under current RLS** — no policy change needed. On phase entry, check for an existing own row before resetting the submitted flag to `false`: `answer_guesses_select_participant` (`whosaidit_mode.sql:83-90`) and `impostor_votes_select_participant` (`impostor_mode.sql:285-292`) are both participant-scoped (any participant can read the room's rows, including their own, pre-reveal), and `guessme_predictions_select_own_or_revealed` (`guessme_mode.sql:222-233`) explicitly permits `predictor_id = auth.uid()` even before the phase-gated reveal. All three reads are reachable today. |

---

## 7. What's already solid — no action needed

- Atomic phase claims across all 7 close-actions and all 3 modes'
  `advance_round` branches — genuinely matches party's proven idiom, no
  gaps found (§1.3).
- Independent per-player submissions never race each other — the
  "simultaneous submit" scenario asked about isn't a real risk in any of
  the three modes (§1.4).
- Reconnect correctly restores the right *phase* from server state in all
  three modes, every time — only the "did I already act" sub-state is
  stale, not the phase itself (§1.6).
- Impostor's documented `get_my_question` retry-on-`'Round not ready yet'`
  window is a genuinely handled race, not a silent gap — verified the
  client-side retry actually exists (§3).
- Guessme's "unjudged prediction defaults to miss, not permanent NULL"
  design (`guessme_mode.sql:482-487`) is a good, deliberate piece of
  defensive design — it just doesn't reach far enough back to cover a
  target who never opens judging at all (see finding #1/#2).
