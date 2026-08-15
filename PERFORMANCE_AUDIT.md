# EFRED — Performance Audit (2026-08-14)

**Scope:** read-only, no code changed. Evidence-based, not speculative — every
number below is either counted directly from source or derived from a stated,
labeled assumption (network RTT estimates, mainly). Baseline documents:
`ARCHITECTURE_AUDIT_2026-08.md` (2026-08-02) and `ARCHITECTURE_AUDIT_DELTA.md`
(2026-08-14), both re-verified against current source rather than trusted
as-is.

**Framing, as requested:** this app has 3 users today. Nothing here is a
recommendation to optimize code that isn't measurably slow yet. The point of
this document is to separate what already hurts (rare — flagged **URGENT**)
from what only becomes a problem at a specific, stated scale, so launch
decisions can be made on evidence instead of instinct.

---

## 1. Known issues — verified and quantified

### 1.1 Big Party voting/scoreboard: still an unvirtualized `ScrollView` + `.map()`

**Confirmed still true.** `party.tsx` imports `ScrollView`, never `FlatList`/
`FlashList` (zero matches anywhere in `app/(tabs)/*.tsx`). One page-level
`<ScrollView>` (`party.tsx:1446-2369`) wraps four separate `.map()`s, each
capable of reaching the Big Party cap of **100 participants**
(`party.tsx:101`, `{ id: "big", maxPlayers: 100 }`):

| List | Line | Per-row elements (counted) | Per-row `<Image>` (avatar)? |
|---|---|---|---|
| Lobby participant grid | `party.tsx:1879` | ~4-5 (chip, avatar, name, host badge) | Yes — `Avatar` at `:1881` |
| Voting-phase answer cards | `party.tsx:2011` | ~14 (card, header row, style badge, text, vote row, report button) | No — emoji `Text`, not `Image` |
| Scoreboard rows | `party.tsx:2278` | ~11-16 depending on conditionals (glow, host/you badges, follow button) | Yes — `Avatar` at `:2288` |
| Round-winner cards | `party.tsx:2166` | not counted (bounded by winner count, not participant count — usually 1-2) | — |

**Concrete worst case (100-player Big Party, lobby or scoreboard phase):**
~1,100-1,600 React elements mounted simultaneously, **plus up to 100
concurrent `<Image>` decodes** for `Avatar`'s `uri` (`components/Avatar.tsx:19`
— every participant with a photo gets its own unbatched network fetch +
decode, all at once, since nothing here is windowed). The voting phase avoids
the image cost (avatars there are a plain emoji `Text`, confirmed at
`party.tsx:2034`) but still mounts ~1,400 elements for the same 100 cards.

**Why this matters specifically on a mid-range Android device, not just
"more DOM nodes":** `ScrollView` mounts every row into the native view
hierarchy regardless of scroll position — there's no recycling. On a
mid-range Android device (limited GPU memory, non-hardware-accelerated image
decode paths more often than iOS, a slower JS thread than what most
development happens on), the two costs that actually bite are (1) up to 100
simultaneous native `Image` decodes competing for memory and network at
once when the scoreboard or lobby phase mounts, and (2) the initial
layout/measure pass over ~1,000+ native views blocking the JS thread long
enough to read as a stutter or a multi-hundred-ms freeze right when a phase
changes — exactly the moment the screen is already animating (fade-in,
`lobbyBgFadeAnim`) and the user is actively watching for feedback.

**At what participant count does it become a problem in practice:** this is
an **unmeasured estimate**, not a benchmarked number — reported as a
reasoned guess based on typical `ScrollView`-mount costs on comparable
screen complexity, not a profiling run against this actual codebase. Treat
the "20-30" and "50" figures below as "somewhere in this range," not
precise thresholds:

> Rough estimate: noticeable jank becomes plausible somewhere in the 20-30
> participant range on a mid-range Android device (enough rows that the
> initial mount/measure pass is visible), worsening above ~50. Below ~15 (the
> "2/8" room sizes), native view mount cost at that count is negligible on
> any device this app targets.

**To turn this into a real number:** create a Big Party room, seed N
synthetic participants, and watch JS-thread FPS/frame-drop count when the
lobby or scoreboard phase mounts — that's a 15-minute check that replaces
this estimate with a measured one, worth doing before spending fix effort
here. **Since Big Party is the only size that reaches double digits, this
only matters if/when Big Party rooms are actually used at that scale** —
worth checking actual room-size usage before prioritizing the fix (see §4's
ranking).

### 1.2 `close_round`'s sequential awaited writes — re-quantified, and the original framing needs one correction

**The win-streak reset loop is still exactly as described**
(`room-actions/index.ts:1387-1390`):
```ts
for (const a of roundAnswers) {
  if (!a.user_id || a.id === soleWinnerId) continue;
  await supabase.from("users").update({ win_streak: 0 }).eq("id", a.user_id);
}
```
Up to 99 sequential, awaited, one-row-at-a-time network round trips (100
participants minus the sole winner) in the worst case.

**Correction to the original audit's framing:** the original document combined
this loop with the *per-winner payout loop* (`:1418-1497` now, was `:926-1004`)
to project "100+ sequential round-trips … could plausibly chain." That
combination is no longer accurate as written, because `close_round` returns
early on a tie (`:1402-1411`, before the payout loop) — meaning the payout
loop below it can only ever run with **0 or 1** winners, never more. So
`close_round`'s own worst case is:

| Step | Sequential round trips |
|---|---|
| Host check + atomic phase claim + initial answers select | 3 |
| Zero-vote recheck (situational — only if `maxVotes === 0`) | +1 select, **+500ms fixed sleep** (`:1343-1356`) |
| Win-streak reset loop (100 participants, non-tie round) | up to 99 |
| `advanceRoomRound` (next question RPC + rooms update) | 2 |
| Single-winner payout (select xp/level → update user → insert xp_events → update answer → select+update participant score) | 7 |
| **Total (non-tie, 100 participants)** | **~111 sequential round trips**, +500ms situationally |

**The actual up-to-100-winner sequential payout risk lives in a sibling
function the original audit didn't examine: `resolve_tie_continue`**
(`room-actions/index.ts:1519-1612`). Because `close_round` defers every tie to
this function (or to `sudden_death`), and a tie is exactly the case where
multiple winners exist, `resolve_tie_continue`'s per-tied-winner loop
(`:1561-1598` — select xp/total_wins → select level → update user → select
participant score → update participant score, **5** round trips per winner,
no `xp_events` insert unlike `close_round`'s version) is where a genuine
mass-tie (e.g. 100 players, votes split evenly across many answers) produces
up to **~500 sequential round trips** in one invocation — worse than
`close_round`'s own worst case, and not previously flagged.

**Timeout limit, confirmed from current Supabase docs:** Edge Functions have
a **2-second CPU-time limit** (doesn't apply here — these are `await`ed
network I/O, not CPU work) and a **wall-clock duration limit of 150s on the
free plan, 400s on paid plans**.

**Direct answer to "at what player count does this risk a timeout":
it structurally can't, at the 100-player cap this app currently has.**
Working backward at an estimated 100ms/round-trip (typical same-region
PostgREST latency — not independently benchmarked in this pass, stated as an
assumption): hitting the free-tier 150s wall-clock limit would need roughly
**~1,500 sequential round trips** in one invocation. The realistic worst
case — a mass tie among all 100 Big Party participants — chains
`close_round`'s win-streak loop (which still runs *before* the tie
early-return, resetting all ~100 rows since `soleWinnerId` is null on a tie)
and `resolve_tie_continue`'s per-winner payout loop into **one user-blocking
sequence**, since the round can't advance until both calls finish: ~100 (
win-streak) + ~11 (fixed overhead across both calls) + ~500 (tie payout,
100 winners × 5 round trips) ≈ **~610 sequential round trips total** — about
40% of the ~1,500 needed to threaten the free-tier limit, and it would take
a ~4x latency spike on top of that (or the free tier specifically, unverified
in this pass — worth confirming which plan this project is on) to get close.
**The actual timeout limit is not the binding constraint here at any
player count the current 100-cap allows.**

**What actually bites well before any hard limit:** every player in the room
is blocked on this exact response (the client `await`s `close_round`/
`resolve_tie_continue` directly for the round to advance) — so the real
failure mode is a **~30-60s UX stall in the mass-tie case** (at the 100ms/RT
estimate), which reads as "the app is frozen" long before any server-side
cutoff would ever fire. That's the actionable number, not the timeout.

---

## 2. New in the three party modes (whosaidit, impostor, guessme)

**Headline finding: none of the three repeat `close_round`'s Deno-loop
mistake.** All per-round scoring (`close_guessing_round`,
`close_impostor_round`, `judge_predictions`) moved the "loop over
participants and award XP" logic into a single `plpgsql` function, called
once via `supabase.rpc(...)` (confirmed: `lib/supabase.ts:1088-1093, 1189,
1320` are each a single RPC call, never looped client-side). The `for … in
loop` inside those functions (`whosaidit_mode.sql:340-356`,
`impostor_mode.sql:823-863`, `guessme_mode.sql:515-539`) executes **inside
Postgres, in one transaction** — each iteration is a local function call
(`perform public._apply_xp_award(...)`), not a network round trip. This is
fundamentally not the same risk class as `close_round`'s loop, regardless of
row count.

**Checked against all four categories asked for:**

| Category | Finding |
|---|---|
| Unvirtualized lists over player-count data | Present (`ScrollView`+`.map()` in all three, same as Party) but **capped at `MAX_PLAYERS = 8`** in all three (`whosaidit.tsx:60`, `impostor.tsx:69`, `guessme.tsx:76`) — the exact scale trigger identified in §1.1 (20+ participants) can never be reached. Not a finding worth acting on. |
| N+1 query patterns | None found. Round-close scoring is one RPC per round in all three (see above), not one query per player. `getMyQuestion`/`getRoundAnswers` (impostor) are each called once per phase transition, not polled. |
| Sequential awaits in a loop (client or edge-function side) | None found in the three new modes' TS. The only `for` loops with `await` inside are bounded, situational retry-with-backoff helpers (`guessme.tsx:355-364`, `impostor.tsx:353`) unrelated to player count. |
| Re-fetching in a Realtime handler where local state would do | **Present, same pattern as Party/Couple** — see §3.1. Bounded to 8 participants, low impact. |

---

## 3. Rendering and memory in the app shell

### 3.1 Refetch-on-every-Realtime-event instead of local state patch

**All five room-based screens** (`party.tsx`, `couple.tsx`, `whosaidit.tsx`,
`impostor.tsx`, `guessme.tsx`) wire realtime callbacks to a full re-query
instead of applying the event's own payload:

```ts
// party.tsx:921-925 — the highest-impact instance
const channel = roomsApi.subscribeToRoom(roomRow.id, {
  onParticipantJoin: refetchParticipants,   // re-queries ALL participants
  onParticipantUpdate: refetchParticipants,
  onAnswerNew: refetchAnswers,              // re-queries ALL answers
  onVoteUpdate: refetchAnswers,             // re-queries ALL answers, on every single vote
});
```

`refetchAnswers`/`refetchParticipants` (`party.tsx:153-190`, same idiom
repeated in `couple.tsx`, `whosaidit.tsx`, `impostor.tsx`, `guessme.tsx`) each
do a full `SELECT` for the whole room, discarding the realtime payload's own
`new` row entirely.

**Where this actually matters — Big Party's `onVoteUpdate`:** during a
100-player voting phase, every vote cast fires an `onVoteUpdate` event to
**every connected client**, and each client re-queries the full answer list
in response. Worst case: 100 votes × 100 connected clients = **up to 10,000
redundant full-list queries** fired over the course of one voting phase. This
is a real, quantifiable network-amplification pattern that already exists in
shipped code — not something the new modes introduced (they copy the same
idiom, just bounded to 8 participants, so ≤64 redundant queries in the
extreme case — low impact there).

### 3.2 `useRoomStore()`/`useGameStore()` called without a selector — full-screen re-render on every store write

**All five mode screens** subscribe to the entire store object instead of the
specific fields they read:

```ts
// party.tsx:225-226 — same pattern in couple.tsx:227-228, whosaidit.tsx:145-146,
// impostor.tsx:123, guessme.tsx:120
const { room, participants, isHost, hostToken, ... } = useRoomStore();
const { answers, hasVoted, votedAnswerId, ... } = useGameStore();
```

Zustand's `useStore()` called with no selector function re-renders the
component on **any** write to that store, not just the fields destructured
out of it. Combined with §3.1: every `setParticipants`/`setAnswers` call from
a refetch re-renders the **entire** screen component — for `party.tsx`
specifically, a ~2,800-line single component covering every phase's JSX, not
just the currently-visible list. At Big Party scale during active voting,
this means up to 100 redundant full-component re-renders per client, once per
vote, compounding §3.1's query amplification with unnecessary React work on
top of it.

### 3.3 Missing cleanup — one real, currently-live bug: `couple.tsx`'s heart-loop animation leak (magnitude corrected after tracing RN's own `Animated` source)

Every screen's realtime channel and round timer is correctly torn down on
unmount (`party.tsx:373-378`, `couple.tsx:272-276`, `whosaidit.tsx:177-181`,
`impostor.tsx:153-157`, `guessme.tsx:151-155` — all call `stopTimer()` +
`channel?.unsubscribe()`), and every `Animated.loop` found elsewhere in the
app (`Companion.tsx:391-422, 618-627`, `index.tsx`'s 7 ambient-glow/timer
loops) has a matching `.stop()` in its effect's cleanup. **This is
genuinely good, consistent discipline across the codebase** — worth stating
plainly since the user explicitly flagged this category as the one to treat
seriously.

**One exception — `couple.tsx:416-426`:**

```ts
const startHeartLoop = () => {
  heartAnims.forEach((anim, i) => {
    anim.setValue(0);
    Animated.loop(
      Animated.sequence([
        Animated.delay(i * 420),
        Animated.timing(anim, { toValue: 1, duration: 3400 + i * 220, useNativeDriver: true }),
      ])
    ).start();   // <-- return value never stored anywhere
  });
};
```

Called once per round (`couple.tsx:381`, on every transition into the
`"revealing"` phase — Couple runs `COUPLE_TOTAL_ROUNDS = 24` rounds per
session, `lib/couple.ts:26`). My first pass through this reported "up to 144
orphaned loops accumulating by round 24" — that number doesn't survive a
check against RN's actual `Animated` source
(`node_modules/react-native/Libraries/Animated/`), so here's the corrected
mechanism:

- `Animated.sequence(...)._isUsingNativeDriver()` **unconditionally returns
  `false`** (`AnimatedImplementation.js:355-357`) regardless of the child
  `timing()`'s own `useNativeDriver: true` — so `Animated.loop` here always
  takes the JS-thread recursive `restart()` path, never the native-loop path
  (`AnimatedImplementation.js:486-490`).
- `AnimatedValue.animate()` **always stops whatever animation currently owns
  the value before attaching a new one** (`AnimatedValue.js:244-246`,
  `this._animation && this._animation.stop()`), and `TimingAnimation.stop()`
  fires its callback with `{finished: false}` (`TimingAnimation.js:174-179`),
  which `sequence`'s `onComplete` (`AnimatedImplementation.js:309-313`)
  propagates upward, which `loop`'s `restart` treats as a bail-out signal
  (`AnimatedImplementation.js:470-476`) — it does **not** schedule another
  iteration.
- Net effect: because every `heartAnims[i]` is a single shared value, once
  two competing `startHeartLoop()` calls' timing phases both attempt to
  drive the *same* value, whichever attaches second automatically stops and
  terminates the other's entire loop chain — this self-limits within a
  single session. **The 144-and-growing claim was wrong; a session that
  keeps calling `startHeartLoop()` round after round does not accumulate
  loops beyond a handful of transiently-overlapping instances that get
  killed off within roughly one heart-cycle (~3.4-4.4s) of each other.**

**What's still a real bug, at a smaller and different scale:** none of this
self-stopping machinery is triggered by unmounting the screen — nothing in
`couple.tsx` calls `.stop()`, `.setValue()`, or anything else on `heartAnims`
when the component unmounts (`couple.tsx:272-276`'s cleanup only covers
`stopTimer()` + `channel?.unsubscribe()`). Whichever of the up to
`HEART_COUNT = 6` (`couple.tsx:51`) heart loops is active at the moment the
player leaves the Couple screen keeps running forever in the background —
RN's JS-driven `Animated` loops tick via `requestAnimationFrame` independent
of React's component lifecycle, so this isn't cleaned up implicitly by
unmounting. **User-visible symptom:** up to 6 leaked animation-frame
callbacks per Couple session that reaches the reveal phase at least once and
is then navigated away from — a real, standing leak, present today, but
per-session-constant rather than growing with round count. Still exactly the
"degrades a long session" category the user asked to treat seriously
(repeated Couple play across a session compounds it, screen by screen), just
smaller than originally reported.

**Fix:** capture the returned `Animated.CompositeAnimation` per heart into a
ref array (same pattern already used correctly for `shimmerLoopRef`/
`waveLoopsRef` in `party.tsx:677-680`) and stop them in the existing unmount
cleanup. **Regression risk: low** — purely additive (store + stop on
unmount), doesn't change what the animation looks like, mirrors an existing
correct pattern elsewhere in the same codebase.

### 3.4 Images — bundled companion artwork is fine; user avatar photos are the real finding

**Status: Resolved, commit `5d2601a`.** Upload path now resizes to a 512px
longest edge (JPEG, 0.8 quality) before upload; read path requests a sized
Storage transform variant at every `Avatar` call site, which also covers
avatars uploaded before this fix. Finding left as-written below for the
reasoning.

No "party hero banner" asset exists separately from `assets/companions/
efred_universe.png` (1200×900, 278KB) — that's the image used as `party.tsx`'s
lobby `ImageBackground` (`party.tsx:1848`) and, per the original architecture
review, in 5 other places (Home's question card, onboarding, the Companion
showcase's Layla fallback).

**Checked against the specific question asked — "loading full resolution
into a small view" — for the bundled companion PNGs:** not found. Each
companion's 5 evolution-stage PNGs are already sized roughly in proportion to
how they're displayed (e.g. `layla_1.png` at 75×92 through `dschinn_5.png` at
367×325 — smallest early-stage sprites are the smallest files, largest
late-stage sprites are the largest), and the smallest on-screen instance
found (`index.tsx:2444`, `size={32}`) uses the same small source files as
every other instance — there's no case of a single oversized master image
being force-scaled down into a tiny view across many call sites.

**But the same check on user-uploaded avatars finds exactly the pattern
asked about, confirmed at the upload path.** `profile.tsx:362-368` picks a
photo via `ImagePicker.launchImageLibraryAsync({ allowsEditing: true, aspect:
[1,1], quality: 0.7, base64: true })` — `aspect:[1,1]` only constrains the
*crop shape*, not pixel dimensions, and `quality: 0.7` is JPEG compression
(reduces file size/artifacts), not a resize. `auth.uploadAvatar`
(`lib/supabase.ts:188-202`) uploads that base64 as-is to Supabase Storage and
returns `getPublicUrl(path)` with only a cache-busting `?t=` timestamp
appended (`:196`) — **no `?width=`/`resize=` transform param, no
server-side resize step anywhere in the path.** Whatever pixel dimensions a
user's cropped photo has — easily 3000×3000+ from a modern phone camera —
is exactly what `Avatar`'s `<Image source={{ uri }}>` (`components/
Avatar.tsx:19`) fetches over the network and decodes, for every one of its
call sites: `size={26}` (party lobby, `party.tsx:1881`), `size={30}`
(scoreboard, `party.tsx:2288`), `size={80}` (profile header,
`profile.tsx:618`), and equivalents in the other four mode screens.

**This directly compounds §1.1**, not just as an isolated issue: the Big
Party lobby and scoreboard lists that mount up to 100 concurrent `Avatar`
images are, for every participant who's ever uploaded a photo, each
potentially fetching and decoding a multi-megapixel JPEG into a ~26-30px
circle — the network and decode cost of §1.1's "up to 100 concurrent image
loads" estimate is a floor, not a ceiling, once real avatar photos are in
play. Unlike §1.1, **this doesn't need Big Party or any particular scale to
matter** — it costs the same (one oversized decode) the very first time any
single user's avatar renders anywhere, at 3 users or 1000.

**Fix:** append Supabase Storage's built-in transform params to the stored/
requested URL (e.g. `?width=200&height=200&resize=cover` on
`getPublicUrl`/render calls, or generate the URL via `.getPublicUrl(path, {
transform: { width: 200, height: 200 } })` if using a Supabase client version
that supports it) — no upload-path change needed, this can be applied purely
at read time in `Avatar.tsx` or wherever `avatar_url` is consumed. **Regression
risk: low** — purely additive on the read side; verify the project's Supabase
plan actually has image transformations enabled (a paid-tier feature) before
relying on it, and fall back to a client-side resize on upload
(`expo-image-manipulator`) if not.

**What *is* worth a look, low priority:** the three `*_showcase_bg.png`
files (`anka_showcase_bg.png`, `dschinn_showcase_bg.png`,
`saqr_showcase_bg.png`) are all 570×203 pixels but 229-252KB each — roughly
**8× the bytes-per-pixel** of `efred_universe.png` (1200×900 at 278KB) despite
being smaller, simpler-looking gradient backgrounds. This reads as a PNG
export/compression issue (worth a re-export pass, possibly to WebP), not a
resolution-mismatch issue — it affects app bundle size and first-load time,
not runtime rendering cost, and isn't scale-dependent (same cost at 3 users
or 1000).

---

## 4. Ranked action list — by when it starts mattering

**On the requested axis (10 / 100 / 1000 users):** for this app, total
registered-user count and per-room participant count are different numbers,
and every finding above except §3.3 (the leak) and §3.4 (avatar resolution)
is driven by the latter, not the former. Concretely:

- At **10 total users**, a Big Party room realistically never fills past a
  handful of participants — §1.1/§1.2/§3.1/§3.2's thresholds (20-30+
  concurrent participants in one room) are not reached regardless of how
  many total users the app has.
- At **100 total users**, Big Party rooms plausibly start reaching the
  20-50+ participant range that makes §1.1/§3.1/§3.2 real, and the tie
  scenarios in §1.2 become more likely simply because more simultaneous
  voters exist to produce a wide tie.
- At **1000 total users**, rooms regularly running near the 100-player cap
  with real concurrent voting is the expected case, not an edge case — every
  item below §3.3/§3.4 in the ranking is worth having already fixed by then.

§3.3 (leak) and §3.4 (avatar resolution) don't scale with user count at
all — they're already true today, which is why they're ranked URGENT below
independent of the 10/100/1000 framing.

**URGENT (already true at 3 users — a real bug today, not a scale issue):**

| # | Item | Symptom | Fix | Regression risk |
|---|---|---|---|---|
| 1 | `couple.tsx:416-426` heart-loop leak (§3.3) | Up to 6 animation loops per Couple session leak past unmount and run forever in the background — magnitude corrected from an earlier "144, accumulating per round" claim after tracing RN's own `Animated` source; the loops are self-limiting *within* a session but not cleaned up *across* a session boundary (unmount) | Store loop refs, stop them in the existing unmount cleanup | Low |
| 2 | Avatar upload has no resize/transform (§3.4) | Every user-uploaded avatar (up to 3000×3000+ px from a phone camera) is fetched and decoded at full resolution into 26-80px circles, everywhere it's shown — true today, for one user, before any scale question applies | Add a Supabase Storage image-transform param at read time (`?width=200&height=200`), or resize client-side on upload | Low |

**Matters at ~10-30 concurrent participants in one room (i.e., Big Party
actually being used with a real group, not user *count* across the app —
see the 10/100/1000 mapping above):**

| # | Item | Symptom | Fix | Regression risk |
|---|---|---|---|---|
| 3 | Party lobby/scoreboard unvirtualized lists (§1.1) | Jank plausible mounting the lobby or scoreboard phase once a room passes ~20-30 participants (unmeasured estimate — see §1.1), worse above ~50; compounded by #2 above once real avatar photos are in the mix | Swap `ScrollView`+`.map()` for `FlatList`/`FlashList` on the two `Avatar`-bearing lists specifically (lobby, scoreboard); measure actual FPS impact first (§1.1) before committing effort | Medium — per-card animations/realtime updates need re-verification against `FlatList`'s recycling, per the original audit's own caution |
| 4 | `onVoteUpdate`/`onAnswerNew` full refetch (§3.1) + no-selector store subscription (§3.2) | Every vote during Big Party voting triggers a full re-query + full-screen re-render on every connected client — up to 10,000 redundant queries across one voting phase at 100 players | Patch local state from the realtime payload's own row instead of refetching; narrow `useRoomStore`/`useGameStore` calls to selectors for the fields each screen actually reads | Medium — touches the core realtime data flow for all 5 room-based screens; roll out to one screen at a time |

**Matters only if/when Big Party rooms regularly run near their 100-player
cap with real concurrent voting activity (the "100 users" / "1000 users"
end of the mapping above, not "3 users"):**

| # | Item | Symptom | Fix | Regression risk |
|---|---|---|---|---|
| 5 | `close_round` + `resolve_tie_continue`'s combined sequential writes on a mass tie (§1.2) | A 100-player mass tie chains ~610 sequential round trips across the two calls (the round can't advance until both finish) — not a timeout risk at any player count the current 100-cap allows (would need ~1,500 to threaten the free-tier limit), but a real **~30-60s UX stall** that reads as "the app is frozen" | Batch the win-streak reset into a single `update ... where id = any($1)` in both functions; the per-winner payout math is harder to batch (each depends on that user's own current xp) — see original audit item #8 for the same caution applied to `close_round` | Medium-high — money/XP-integrity code, protected by an atomic phase claim that any rewrite must preserve |

**Not worth acting on now — confirmed low-impact, included for completeness
since explicitly asked about:**

- Whosaidit/impostor/guessme's unvirtualized lists — capped at 8 players,
  never reaches the scale where §1.1's threshold applies.
- The three new modes' server-side scoring loops — execute inside one
  Postgres transaction, not network round trips; not the same risk class as
  `close_round`'s loop regardless of player count.
- Bundled companion PNGs and the party lobby background — no
  oversized-into-small-view case found there (§3.4); only the *uploaded
  avatar* path has that problem (promoted to URGENT item #2 above).
- `*_showcase_bg.png` compression (§3.4) — poor bytes-per-pixel, but a fixed
  app-bundle-size cost, not scale-dependent and not a runtime rendering cost.

---

## 5. What this document didn't re-verify

Everything in the original audit's §5 (Realtime fan-out at 100 players, the
`join_room` capacity-check TOCTOU, the code-collision retry loop) and the
delta's own findings (RLS gap, XP-award duplication, round-flow duplication)
are unchanged by this pass and not re-derived here — this document is scoped
to the specific performance questions asked, not a re-run of the full
architecture audit. See the two prior documents for everything else still
open.
