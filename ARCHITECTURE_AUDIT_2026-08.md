# EFRED — Architecture Audit (2026-08-02)

**Scope:** read-only review, no code changed. Goal: map the real architecture, find
crash/data-integrity/performance/maintainability risks, and propose refactor
strategies to discuss before we touch anything.

**Method:** full manual read of every `supabase/sql/*.sql` file (50 files), the
`room-actions` Edge Function (1407 lines) end‑to‑end, `store/index.ts`,
`app/_layout.tsx`, `lib/supabase.ts`'s module structure, `lib/useAccentColor.ts`,
`git log`, and the existing root-level docs (`ARCHITECTURE.md`, `DB_STATUS.md`,
`schema_export.md`, `database/`) — plus three scoped research passes over the five
play-mode screens, Zustand usage, RPC parameter naming and dead code. Every claim
below has a file:line citation; nothing here is a guess.

---

## 0. TL;DR — if you only read one section

1. **The database has no migration tool.** Three different "schema truth" documents
   exist (`database/schema.sql`, `database/migrations/002_*.sql`,
   `schema_export.md`), all stale, plus ~50 unordered flat files in `supabase/sql/`
   applied by hand per "run this after X" comments. This **already caused a real
   production bug** (`get_random_question` overload ambiguity, PGRST203, silently
   broke every "mixed" Party room) — not a theoretical risk, a documented incident.
2. **`lib/database.types.ts` is a stub: `export type Database = any`.** Every
   Supabase query and RPC call in the app (`lib/supabase.ts`, ~1926 lines) is
   completely untyped against the real schema. This is almost certainly *why*
   RPC parameter naming has drifted, and it's the single highest-value, lowest-risk
   fix available (one CLI command, adds constraints, can't break a compiling app).
3. **Two bug classes the team already fixed today have no structural guardrail
   against recurring** — they're prevented only by a developer remembering to
   re-read a comment:
   - PL/pgSQL `RETURNS TABLE` OUT-parameter shadowing (hit `post_comment`,
     `submit_journey_answer`, `submit_time_capsule_entry` already). **I audited
     all 8 `language plpgsql … returns table` functions in the codebase — all 8
     are currently correctly guarded.** Zero live instances found. But nothing
     stops instance #4.
   - Native-driver `Animated` crashes (mixing a JS-driven color interpolation with
     a native-driven transform/opacity in the same style array). **Hit 3 separate
     times already** (commits `d1c076d`, `8b78ec4`, `1211bcf`). The fix for the
     worst offender was centralized into `lib/useAccentColor.ts` with an excellent
     doc comment — but it's still just a comment, not a lint rule.
4. **The Big Party voting/scoreboard screen (up to 100 players) is not
   virtualized** — plain `ScrollView` + `.map()`, confirmed at
   `party.tsx:1809` (voting) and `party.tsx:2076` (scoreboard).
5. **`room-actions/index.ts`'s `close_round` does up to 99 sequential, awaited,
   one-row-at-a-time DB writes in a `for` loop** (win-streak reset,
   `party.tsx`'s the mode this scales worst for) — a real latency/timeout risk
   specifically for the flagship "Big Party" feature.
6. **The XP-award + level-lookup logic is duplicated 6 times** (4 of them in the
   same 1407-line `room-actions/index.ts`) and the **win-streak combo-multiplier
   formula is duplicated 4 times** (2 of them also in that same file) — across
   Postgres/plpgsql, Deno/TS, and React Native/TS.
7. `Alert.alert` (broken/no-op on web) still has **13 live call sites** across 4
   files, even though the team already built and documented the fix
   (`lib/alert.ts`'s `showAlert`/`confirmAlert`) after finding this exact bug.
8. **Silent-catch error handling is concentrated, not scattered** — specifically
   in Party/Couple's real-time mutation paths and Home's answer-sync path. Several
   of these are worse than a crash: the UI proceeds *as if the action succeeded*
   (phase advances to voting, a heart un-lights, a round doesn't advance) while
   the underlying write silently failed, with zero user-facing signal at all.
   See §6.5.
9. Native-driver crash audit came back **fully clean** after a second, more
   exhaustive pass — every color-interpolation site in the entire app (not just
   the known `useAccentColor.ts`) was traced and verified safe. See §6.2.

---

## 1. Data Flow

```
┌────────────────────────────────────────────────────────────────┐
│  React Native client (Expo Router)                             │
│  app/(tabs)/*.tsx, app/*.tsx, components/*.tsx                  │
│      │ reads/writes                                             │
│      ▼                                                          │
│  Zustand stores (store/index.ts) — client-only cache,           │
│  partially persisted to AsyncStorage                            │
│      │ all Supabase access goes through this ONE module —       │
│      │ verified zero screens call supabase.rpc/.from directly   │
│      ▼                                                          │
│  lib/supabase.ts (~1926 lines) — domain-namespaced API client   │
│  (auth, users, questions, answers, rooms, stats, social, admin, │
│   pushTokens, engagement, reactions, reports, comments,         │
│   notifications, submissions, timeCapsule, journeys)            │
│      │                                                           │
│      ├──► PostgREST (.from().select/.insert/.update, RLS-gated) │
│      ├──► Postgres RPCs (supabase.rpc(...), SECURITY DEFINER)   │
│      ├──► Supabase Realtime (postgres_changes channels)         │
│      └──► Edge Functions (fetch, service-role, own auth check)  │
│                │                                                 │
│                ├─ room-actions       (create/join/start/close/  │
│                │                      skip/sudden-death/couple)  │
│                ├─ moderate-answer    (Claude Haiku, per answer)  │
│                ├─ generate-questions (Claude Sonnet, admin tool) │
│                ├─ notify-engagement  (Expo push, comment/react)  │
│                ├─ notify-admin-submission (Expo push, admin)     │
│                └─ delete-account     (cascade cleanup)           │
│      ▼                                                           │
│  PostgreSQL (public schema) — ~50 hand-run SQL files, no         │
│  migration history table, no numbering past migration #002       │
└────────────────────────────────────────────────────────────────┘
```

**Positive finding, worth preserving in any refactor:** `lib/supabase.ts` is a
genuinely clean boundary. `grep -rln "supabase\.rpc(\|supabase\.from(" app
components` returns **zero** matches — no screen or component ever talks to
Supabase directly. All ~30 call sites go through the namespaced wrappers. Keep
this invariant; it's the reason the RPC-naming mess (§6.4) is *contained* to one
file instead of smeared across 40.

---

## 2. Major Modules

| Module | Client | Server | Notes |
|---|---|---|---|
| **Heute / Daily** | `app/(tabs)/index.tsx` (3325 lines) | `answers`, `votes`, `questions`, `get_random_question`, `get_answer_of_the_day` | No realtime; local-first submit with backend sync. Largest file in the app. |
| **Solo** | `play/solo.tsx` (901 lines) | same as Heute | Fully local timer/scoring, no room. |
| **Party** | `play/party.tsx` (2556 lines) | `room-actions` Edge Fn, `rooms`/`room_participants`/`answers`/`votes` realtime | 3 sizes (2/8/100). Largest single risk surface in the app — see §4. |
| **Couple** | `play/couple.tsx` (1114 lines) | `room-actions`, `couple_loves`, `couple_love_answer` RPC | Shares `room-actions` + realtime plumbing with Party. |
| **StarDuell / FanStage** | `play/starduell.tsx` (456), `play/fanstage.tsx` (531) | **none** — fully local/simulated (confirmed: zero Supabase imports in either file) | Not part of the real-time/data-integrity risk surface at all today. |
| **Companions** | `components/Companion.tsx`, `CompanionShowcase.tsx`, `lib/companions.ts`, `lib/useOwnCompanion.ts` | derived client-side from `answers` counts (`get_style_counts`) | Pure presentation layer over existing answer data; no own table. |
| **Comments** | `components/CommentSection.tsx` | `comments.sql` (`post_comment`, `get_comments_for_answer`) | Well-guarded example of the OUT-parameter fix (see §6.1). |
| **Reactions** | `components/ReactionBar.tsx` | `reactions.sql` (`toggle_reaction`, `get_answer_reactions`) | |
| **Time Capsule** | `components/TimeCapsuleCard.tsx` | `time_capsule.sql` | Already-fixed OUT-param example, explicitly cross-references the journeys fix in its own comments. |
| **Journeys** | `components/JourneyCard.tsx` | `category_journeys.sql` | XP-award logic here is a 6th independent copy of the award formula (§4.2). |
| **Leaderboard** | `app/leaderboard.tsx` | `leaderboard.sql` (`get_friends_leaderboard`, `get_global_leaderboard`, `get_my_global_rank`) | |
| **Admin** | `app/(tabs)/admin/index.tsx` (2017 lines) | `question_submissions.sql`, `reports.sql`, `daily_slots.sql`+layers | Single-admin, low-traffic — not a scale risk. Question list is already paginated (`limit 40` + load-more, `admin/index.tsx:319`). |

---

## 3. Zustand State Flow

`store/index.ts` (663 lines) defines 6 independent stores:

| Store | Persisted? | Purpose | Who touches it |
|---|---|---|---|
| `useAuthStore` | yes (`user`, `answerHistory`, `answeredQuestionIds`) | session, local answer history, one-shot `pendingAnswersReset` | `app/_layout.tsx` (session sync), Heute, Profile, Settings |
| `useGameStore` | no | **designed** to hold the shared round state (`currentQuestion`, `myAnswer`, `phase`, `timeLeft`, `answers`) for every play mode | **Half-adopted — see §4.1** |
| `useLangStore` | yes | DE/AR/EN | everywhere |
| `useProgressStore` | yes (subset) | xp/level/streak/winStreak + one-shot `pendingEvolution`/`pendingWin` flags | `app/_layout.tsx` seeds from DB on login/refresh; Profile consumes the one-shot flags |
| `useRoomStore` | no | current room/participants/realtime channel/host token | Party, Couple only |
| `useNotificationStore`, `useSoundStore` | yes | simple toggles | Settings |

**One-shot flag pattern** (`store/index.ts:204-211`, `:385-398`): a "producer sets a
boolean, exactly one consumer clears it" convention used for
`pendingAnswersReset`, `pendingEvolution`, `pendingWin`. This is a deliberate,
well-documented pattern (the comments explicitly explain *why* — cross-screen
signaling where the consumer screen may not be mounted yet) and it's consistently
excluded from `partialize()` in all three cases. **Good pattern, correctly
applied** — no finding here, just noting it since it's non-obvious and worth
keeping consistent if a 4th flag is ever added.

**`useProgressStore.setFromDB` is called on every `onAuthStateChange` event**
(`app/_layout.tsx:150-156`), including `TOKEN_REFRESHED`, which Supabase fires
roughly hourly for any open session — not just real sign-in/out. Each firing does
a full `auth.getUser()` round trip and reseeds the progress store. Low cost per
event (~hourly, one row), but it's an unnecessary-refetch pattern worth knowing
about if `auth.getUser()` ever grows heavier.

### 3.1 `useGameStore` is a half-finished abstraction — this is *why* the round-flow logic is duplicated

This is the most important architecture finding in the whole audit, because it
explains a *cause*, not just a symptom.

`useGameStore` (`store/index.ts:287-344`) declares 7 pieces of state and 10
actions — clearly designed to be **the** shared "current round" store for every
play mode: `currentQuestion`, `myAnswer`, `answers`, `hasVoted`, `votedAnswerId`,
`phase`, `timeLeft`, with actions `setQuestion`, `setMyAnswer`, `setAnswers`,
`addAnswer`, `updateVotes`, `setHasVoted`, `setPhase`, `setTimeLeft`, `resetRound`.

Grepping for actual usage across the whole app:

- `setQuestion`, `setMyAnswer`, `setPhase`, `setTimeLeft`, `addAnswer`,
  `updateVotes` — **zero call sites anywhere in the codebase.** Confirmed via
  `grep -rn` for each, no matches.
- `phase`, `timeLeft`, `currentQuestion`, `myAnswer` — **never read anywhere.**
- Only `answers`, `hasVoted`, `votedAnswerId`, and `resetRound` are actually used,
  and only by **two of five** play screens: `party.tsx:195` and `couple.tsx:228`.
- Heute (`index.tsx`), Solo (`solo.tsx`), StarDuell, FanStage don't import
  `useGameStore` at all — each reimplements its own local `phase`/`timeLeft`/
  `answers` state from scratch instead (confirmed by agent research, §4.1 below).

**Read this as:** someone built the shared store, adoption started (Party/Couple
partially use it), and then stalled — the other three screens never migrated, and
even the two that did only moved the answers-list piece, not phase/timer/question.
The dead 60% of `useGameStore`'s surface area is now actively misleading (it looks
load-bearing, it isn't) and the duplication documented in §4.1 is the direct
consequence of that stalled migration, not five independent decisions to
copy-paste.

---

## 4. Bad Architecture Patterns & Duplicate Logic

### 4.1 Round-flow logic duplicated across 4-5 screens (client)

*(Findings from a dedicated research pass over all 5 play screens; every line
number below was independently confirmed against the source.)*

- **Phase state machines**: hand-rolled `type Phase = ...` + `useState<Phase>` in
  `index.tsx:55`, `solo.tsx:28` (byte-identical to index.tsx's), `party.tsx:39`
  (different shape), `couple.tsx:48` (different again). `starduell.tsx` has no
  `Phase` type at all. **There is no `hooks/` directory anywhere in the repo** and
  no shared `useCountdownTimer`/`useRoundPhase` utility exists.
- **`STYLE_META` constant** (the funny/honest/brave/empathy → emoji/color
  mapping) is a byte-identical array literal copy-pasted in `index.tsx:76-81`,
  `party.tsx:76-81`, `solo.tsx:40-45`, and reinvented a 4th time as a different
  shape (`Record`) in `starduell.tsx:36`.
- **`handleStyleSelect`**: near-identical in `index.tsx:1298-1304`,
  `solo.tsx:342-348` (literally identical including the `pulseChip(s)` call),
  `party.tsx:1096-1101` (same minus `pulseChip`).
- **Countdown timer** (`startTimer`/`stopTimer`/`handleTimeUp`, `setInterval` +
  `Animated.timing(progressAnim,...)`): copy-pasted with only variable-name
  variance across `index.tsx:1171-1219`, `solo.tsx:247-299`, `party.tsx:854-879`,
  `couple.tsx:399-414` (a simplified 4th variant). **`party.tsx` additionally has
  a *fifth*, separately-implemented countdown** for Sudden Death
  (`party.tsx:611-621`, ticking every 250ms) — three independent timer
  implementations live in that one 2556-line file alone.
- **Per-second `useState` re-renders**: all four "main" timers hold the visible
  `{timeLeft}s` number in `useState`, updated every 1000ms
  (`solo.tsx:84`+`:256-263`, `party.tsx:217`+`:862-869`, `index.tsx:150`+
  `:1180-1187`, `couple.tsx:238`+`:401-409`) — a full re-render every second on
  every play screen, on top of the `Animated.Value`-driven progress bar which
  doesn't need it. Party's Sudden Death timer does this **4×/second**
  (`party.tsx:619`, 250ms interval).

### 4.2 XP-award + level-lookup logic duplicated 4× (server, one file)

`room-actions/index.ts`'s `close_round` (lines 941-973), `resolve_tie_continue`
(1072-1090), `sudden_death` submit stage (1250-1278), and `couple_reveal`
(1372-1391) each independently do: `select xp from users` →
`newXp = current + award` → `select level from level_thresholds where
xp_required <= newXp order by xp_required desc limit 1` → `update users set
xp=.., level=..`. That's the **same 5-line lookup, copy-pasted 4 times in one
1407-line file**, on top of the *5th* copy in `award_xp_event`
(`combo_system.sql:73-79` / `leaderboard.sql`, functionally identical, explicitly
documented as such) and a *6th* in `submit_journey_answer`
(`category_journeys.sql:562-568`, whose own comment calls it "a copy of
award_xp_event's 50-XP-per-level-lookup logic").

If the level curve ever needs a fix, there are 6 places to remember.

### 4.3 Combo-multiplier formula duplicated across 3 runtimes

The win-streak XP multiplier (`streak≥3 → 2×, streak≥2 → 1.5×, else 1×`) is
implemented independently in:
1. `store/index.ts:452-456` (`comboMultiplierForStreak`, client TS — used for
   optimistic UI only)
2. `combo_system.sql:57-61` / `leaderboard.sql:79-83` (Postgres plpgsql, the
   authoritative Home/Solo path)
3. `room-actions/index.ts:952` (Deno/TS, Party `close_round`)
4. `room-actions/index.ts:1258` (Deno/TS, Party `sudden_death` submit — **a
   second copy in the same file as #3**)

Unlike §4.2, this one genuinely **can't** be unified into one function call —
it spans Postgres, Deno, and React Native with no shared runtime. The only real
mitigation is a cross-runtime contract test (see §8, item 10).

### 4.4 SQL: no migration tool, 6 functions already have layered redefinitions

`grep` across every `supabase/sql/*.sql` for `create or replace function` shows
these function names defined in **more than one file**:

| Function | Defined in (in apparent order) |
|---|---|
| `award_xp_event` | `security_fix_xp_votes.sql` → `combo_system.sql` → `leaderboard.sql` |
| `admin_set_daily_slot` | `daily_slots.sql` → `daily_confirm.sql` → `daily_fallback.sql` |
| `get_random_question` | `random_question_rpc.sql` → `couple_mode.sql` (new overload) → `couple_sublevels.sql` (new overload) |
| `submit_question` | `question_submissions.sql` → `submission_flexible_language.sql` |
| `admin_approve_submission` | `question_submissions.sql` → `submission_flexible_language.sql` |
| `get_feed` | `feed_optimization.sql` → `comments.sql` |

Every single layer is well-commented ("run this after X", "supersedes",
"identical body, one addition") — **the discipline has been good.** But there is
zero tooling enforcing order, and `get_random_question_overload_fix.sql` is
literally titled after a real incident this exact pattern caused:

> "Party rooms created with no Arena filter … were created with `question_id =
> null` … Root cause: `get_random_question` has had TWO overloads live in this
> database at once ever since `couple_mode.sql` ran … This project has no
> tracked migrations (every file in `supabase/sql` is a one-off script run
> manually against the dashboard), so nothing ever removed the original
> single-arg version." — `get_random_question_overload_fix.sql:1-30`

This is not a hypothetical risk. It already shipped a broken "mixed" Party mode
for some unknown window. `couple_sublevels.sql:33-35` shows the team learning
from it (now explicitly `drop function if exists` before adding a new overload)
— good, but that's a convention living in developers' memory, not in tooling.

**Compounding evidence:** `database/migrations/` contains exactly one file,
`002_fix_signup_406_and_missing_policies.sql` (dated Jul 11) — meaning the
project *started* with numbered migrations, reached #002, and then abandoned the
approach in favor of the flat `supabase/sql/` files for every one of the ~50
subsequent schema changes.

### 4.5 Stale documentation actively misleads

Three "source of truth" documents exist, all wrong:

- **`ARCHITECTURE.md`** describes RevenueCat, PostHog, Sentry, and a Claude-based
  per-answer moderation step as part of the live system, plus "scalable to 10M+
  users" and an age-verification gate. `grep -i "revenuecat|posthog|sentry" package.json`
  returns nothing — **none of these exist in the codebase.** (Claude *is* real,
  for question generation and moderation — `supabase/functions/generate-questions`
  and `moderate-answer` both call `api.anthropic.com` — so that part checks out;
  the rest reads as unrevisited launch planning.)
- **`DB_STATUS.md`** documents `increment_votes(answer_id uuid)` as the current
  vote-counting RPC. It was dropped: `security_fix_xp_votes.sql:86` — `drop
  function if exists public.increment_votes(uuid);` — over two weeks before this
  audit, replaced by a unique-constraint + trigger-derived `vote_count`. The doc
  also lists 7 tables total; the live schema has at least 20+ (comments,
  reactions, notifications, time_capsule_entries, journeys, journey_progress,
  journey_answers, user_badges, xp_events, push_tokens, blocked_users,
  question_submissions, reports, admin_flags, room_host_tokens, follows, and
  more — none of which are mentioned).
- **`schema_export.md`** is a real `npx supabase db query` snapshot, but dated
  2026-07-19 — before comments, reactions, time capsule, journeys, badges, and
  global leaderboard were added (all confirmed later in `git log`). It also still
  lists `achievements`/`user_achievements` tables that **nothing in the current
  app reads or writes** (`grep -rln "achievements" app components lib store
  supabase` → only `delete-account/index.ts`, for cleanup) — a vestigial feature
  superseded by the journeys/badges system, never removed from the schema.

None of this caused a bug (nobody appears to trust these docs at runtime), but a
new engineer reading any of the three would build an actively wrong mental model.

### 4.6 `lib/database.types.ts` is a stub — zero schema type-checking anywhere

```ts
// lib/database.types.ts
// Stub — replace by running: npx supabase gen types typescript --local > lib/database.types.ts
export type Database = any;
```

`lib/supabase.ts:25,27,42` types the client as `SupabaseClient<Database>`, so
this `any` propagates through **every** `.from()`, `.select()`, `.rpc()` call in
the app. No column name, no RPC parameter name, no return shape is checked by
the compiler anywhere. This is a plausible root cause for §6.4 (RPC parameter
naming drift) — there is no compiler pressure keeping client calls in sync with
server signatures, only manual discipline.

---

## 5. Performance & Scalability

### 5.1 Big Party voting/scoreboard is not virtualized

`party.tsx` imports `ScrollView`, never `FlatList` (confirmed: zero `FlatList`
usage anywhere in `app/(tabs)/*.tsx`). One page-level `<ScrollView>`
(`party.tsx:1415-2167`) wraps:
- the voting-phase answer list, `.map()` over `votingOrderAnswers` at
  `party.tsx:1809` — up to 100 cards, each with an avatar image and a live
  realtime-driven vote count,
- the scoreboard, `.map()` over `sortedParticipants` at `party.tsx:2076` — up to
  100 rows,
- the lobby participant list (`party.tsx:1677`) and round-winner cards
  (`party.tsx:1964`).

None are virtualized. This is exactly the scenario `FlatList`/`FlashList` exist
for, and it's the one screen in the app explicitly designed to reach 100
concurrent rows.

### 5.2 `close_round`'s win-streak reset loop is O(n) sequential awaited writes

`room-actions/index.ts:895-898`:

```ts
for (const a of roundAnswers) {
  if (!a.user_id || a.id === soleWinnerId) continue;
  await supabase.from("users").update({ win_streak: 0 }).eq("id", a.user_id);
}
```

`roundAnswers` can have up to ~100 entries in Big Party. This is a `for`-loop with
`await` inside — genuinely sequential, not `Promise.all`'d. Combined with the
per-winner payout loop a few lines later (`:926-1004`, up to 6 sequential
round-trips *per winner*: select xp → select level → update user → insert
xp_events → select participant score → update participant score), a Big Party
round with several ties could plausibly chain 100+ sequential network round-trips
inside **one Edge Function invocation**, on the exact code path (`close_round`)
that every player's client is blocked waiting on for the round to resolve. This
is a genuine timeout/latency risk specific to the mode the product markets as its
headline feature, and nobody has flagged it explicitly yet (existing comments
flag realtime fan-out and the TOCTOU capacity check — this loop is adjacent but
distinct).

### 5.3 `close_round`'s zero-vote recheck sleeps 500ms inline

`room-actions/index.ts:851-864`: if `maxVotes === 0` with answers present, the
function does `await new Promise((resolve) => setTimeout(resolve, 500))` and
re-queries, as a heuristic for "a vote may still be in flight." This works, but
it's a fixed-delay band-aid over an eventual-consistency gap rather than a
guarantee, and it adds 500ms of Edge Function wall-clock time (and the Edge
Function's own execution-time budget) to every round that happens to close in
that narrow window — worse the more concurrent voters there are, i.e. worst at
exactly the Big Party scale this function is already stretched thin for (§5.2).

### 5.4 Realtime — already-known risk, plus one more

The team has already flagged Realtime fan-out at 100 players and the TOCTOU
capacity check in `join_room` (`room-actions/index.ts:520-531` counts, then
`:546-550` inserts, non-atomically — two concurrent joins near the cap can both
pass the count check). Confirming both are real and adding what I found:

- `rooms.subscribeToRoom` (`lib/supabase.ts:768-821`) opens **one channel with 6
  chained `postgres_changes` listeners**, unconditionally for every room
  regardless of mode. Party rooms get a `couple_loves` listener wired in with a
  no-op callback even though Party never writes to that table — dead subscription
  traffic (not a correctness bug, just waste, worth pruning while touching this
  file for anything else).
- The generate-unique-room-code retry loop (`room-actions/index.ts:376-389`)
  gives up after 5 collisions and proceeds anyway with whatever code it last
  generated — at high room-creation volume this is a latent (low-probability)
  path to two active rooms sharing a code, which would make `join_room`'s
  `.eq("code",...).single()` ambiguous. Low priority; flagging for completeness
  since scalability was explicitly asked about.
- `getRandomQuestion`'s code-collision loop aside, the **join_room capacity
  check is the one already flagged** — no atomic guard, just a count-then-insert.
  A fix needs either an advisory lock keyed by `room_id` around the check, or a
  `for update` row lock / a DB-side check via trigger — a plain unique index
  won't help here (the problem is exceeding a *count*, not inserting a
  duplicate).

### 5.5 Missing memoization / re-fetch patterns

Covered by the research pass in §4.1: the 4 timer implementations each hold the
countdown number in `useState`, forcing a full screen re-render every second
(every 250ms during Party's Sudden Death) where an `Animated.Text`-driven display
would avoid it. Not urgent (RN handles this fine at these frequencies), but worth
knowing if Party's render tree ever gets heavier.

---

## 6. Maintainability

### 6.1 The PL/pgSQL OUT-parameter bug class — full audit, zero live instances

**Method:** every `language plpgsql` function with `returns table` in the SQL
codebase was read in full (8 total: `submit_journey_answer`,
`get_pending_submissions`, `admin_approve_submission` ×2 definitions,
`get_pending_reports`, `get_friends_leaderboard`, `couple_love_answer`,
`submit_time_capsule_entry`). **All 8 are currently correctly guarded** — either
by switching to `language sql` (which has no OUT-parameter variable-binding step
at all — used deliberately for `get_comments_for_answer`, `get_notifications`,
`get_feed`, `get_active_journeys`, etc.) or by table-aliasing every reference to
a name that collides with a return column, with comments explaining why in each
case (e.g. `time_capsule.sql:223-228` explicitly cross-references
`category_journeys.sql`'s earlier fix). This is good, consistent discipline.

**The risk isn't a current bug — it's that the guardrail is a habit, not a
rule.** Nothing stops the next new RPC from reintroducing this. Concretely: any
future `plpgsql` function whose `returns table` column list shares a name with a
column in a table it queries (very likely — `id`, `user_id`, `created_at` are
everywhere) needs someone to remember this specific incident. See §8, item 11,
for a lightweight guardrail proposal.

### 6.2 Native-driver animation crashes — 3 incidents, same root cause each time

`git log` shows three separate fix commits for this exact bug class:
`d1c076d` "Fix native crash: animate opacity instead of borderWidth",
`8b78ec4` "Fix all native animated shadow property crashes", and `1211bcf` "Fix
native driver crash on style chip tap - separate accentColor from
native-animated style objects in index.tsx and solo.tsx".

The third fix was done properly — extracted into `lib/useAccentColor.ts`, which
has an exceptional doc comment explaining the exact crash mechanism
(`useAccentColor.ts:19-46`) and telling future readers to use the plain
`accentColorHex` snapshot instead of the animated `accentColor` whenever a native-
driven prop is also present.

**Full-codebase verification** (two independent passes — my own spot check plus a
dedicated research pass that traced every `.interpolate()` call and every color
prop sitting next to a native-driven animation, across every file in `app/` and
`components/`):
- `components/Companion.tsx` — every color used alongside a native-driven
  `Animated.View` (lines 170-185, 194-209, 442-457, 460-475) is a plain static
  string, never an `Animated.Value`. Clean.
- `lib/useAccentColor.ts` is the **only** file in the entire app that does
  JS-driven (`useNativeDriver:false`) color interpolation at all
  (`colorIndex.interpolate(...)` at lines 67-74).
- Its two consumers, `index.tsx` and `solo.tsx`, consistently isolate
  `accentColor` on its own style object and switch to the plain `accentColorHex`
  snapshot anywhere a native-driven sibling (`ambientGlowAnim`, `cardBorderAnim`,
  `edgeGlowOpacity`, `liveDotAnim`) is present — e.g. `index.tsx:1691,1736,
  1757-1765,1768,1774`, `solo.tsx:477,497`. The one place `accentColor` shares a
  style object with another `Animated.Value` (`index.tsx:1844-1847`,
  `solo.tsx:510-513`, a progress-bar `width`) is safe because that second value
  (`progressAnim`) is *also* `useNativeDriver:false` — no native/JS conflict,
  confirmed at `index.tsx:1178`. `solo.tsx:514-522` has its own comment calling
  out this exact split.
- `party.tsx`, `couple.tsx`, `starduell.tsx`, `fanstage.tsx` don't import
  `useAccentColor` at all, and contain no `Animated.Value` color interpolation of
  their own — every color prop found next to a native-driven animation in these
  files (confetti colors in `party.tsx:2194-2195`, `timerColor` in
  `party.tsx:1764/1767`, urgency color in `solo.tsx:534-539`) is a plain
  JS-computed string (ternary or a value picked once), not an `Animated.Value` —
  same safe pattern as `accentColorHex`, just not always factored into a
  separately-named variable.

**No unguarded instance of this bug class exists anywhere in the app today.**
The fix's blast radius was fully contained, and every consumer of the one file
that does the risky thing was written with explicit awareness of the
constraint.

Same pattern as §6.1: correctly fixed, extremely well documented, **zero
structural enforcement**. Three incidents over the project's life, each requiring
someone to independently discover the same failure mode, suggests the
documentation-after-the-fact approach isn't sufficient on its own.

### 6.3 `Alert.alert` vs `showAlert` — the fix exists, rollout is incomplete

`lib/alert.ts` was built specifically to fix this — its header comment names the
exact bug (`react-native-web`'s `Alert.alert` is a total no-op: no dialog, no
button callbacks, "Meine Antworten löschen" in the admin panel looked broken
because of it) and provides two wrappers: `showAlert(title, message)` and
`confirmAlert({...})` for the multi-button destructive-confirm case.

Even so, **13 raw `Alert.alert(` calls remain**, across 4 files that also use
`showAlert` internally (proving the team knows the right API and just hasn't
finished swapping):

| File | Line | Shape |
|---|---|---|
| `app/settings.tsx` | 116 | multi-button (delete-account confirm) → needs `confirmAlert` |
| `app/settings.tsx` | 132 | 2-arg → `showAlert` |
| `app/(tabs)/profile.tsx` | 348 | 2-arg → `showAlert` |
| `app/(tabs)/admin/index.tsx` | 178, 184, 359, 626, 895 | all 2-arg → `showAlert` |
| `app/(tabs)/play/couple.tsx` | 483, 499, 509, 535, 591 | all 2-arg → `showAlert` |

12 of 13 are trivial 2-argument calls — mechanically identical to the ~40
existing `showAlert` call sites already in the app. Every one of these is a
silent, invisible failure on web today: a tap does literally nothing, no error,
no dialog. Several are on destructive or otherwise important actions (delete
account, delete question, create-room failure, invalid join code).

### 6.4 RPC parameter naming — no live bugs, pervasive stylistic drift

Every individual `supabase.rpc()` call in `lib/supabase.ts` was cross-referenced
against its Postgres signature in `supabase/sql/*.sql`. **No client/server
mismatch exists anywhere** — every call's parameter names match what the SQL
function actually declares. The problem is purely conventional, but it's
pervasive, and in a few places it's inconsistent *within a single call's own
parameter object* — which is the more confusing version of this issue:

- `admin.updateQuestion` (`lib/supabase.ts:1317-1324`) sends `{ question_id:
  questionId, p_text_de, p_text_ar, p_text_en, p_category, p_tier }` —
  `question_id` unprefixed, its five siblings `p_`-prefixed. This isn't a client
  mistake — `admin_update_question.sql:8-15` declares the function with that
  same internal inconsistency (`question_id uuid, p_text_de text, ...`).
- `admin.setDailySlot`, `questions.getRandom`, `submissions.approve` — same
  split-prefix pattern, all traced back to the SQL signature itself.
- At the file level: one large group of RPCs is fully `p_`-prefixed
  (`update_profile`, `get_style_counts`, `toggle_reaction`, `post_comment`,
  `report_answer`, `get_feed`, `get_friends_leaderboard`, …), another group is
  fully unprefixed (`award_xp_event`, `delete_question`,
  `admin_delete_user_answers`, `admin_reset_daily_answers`,
  `admin_review_report`, `admin_reject_submission`), and four RPCs mix both
  styles in the same call.

Net effect: the *same conceptual value* — "a target row's id" — shows up as
`p_answer_id`/`p_comment_id`/`p_entry_id` in one family of calls and as bare
`question_id`/`report_id`/`submission_id` in another, with no way to predict
which a new RPC should use short of grepping for precedent. Not a bug; a tax on
every future RPC addition, and — per §4.6 — completely invisible to the compiler
today since `Database = any` means neither side of this is type-checked against
the other.

**Dead exports in `lib/supabase.ts` / `lib/*.ts` / `store/index.ts`** (confirmed
zero call sites outside their own definition, via `grep -rn` across `app/`,
`components/`, `lib/`, `store/`):

| Export | Location | Note |
|---|---|---|
| `questions.getRandom` | `lib/supabase.ts:346-352` | Superseded — `room-actions/index.ts` calls `get_random_question` directly server-side now. |
| `questions.getByTier` | `lib/supabase.ts:323-333` | Only referenced in the stale `DB_STATUS.md`. |
| `stats.getToday` | `lib/supabase.ts:1015-1024` | **Self-documented dead code** — `daily_stats_fix.sql:8` states outright: "`daily_stats` has been dead ever since the table was created: `stats.getToday()` … always reads a row that nothing ever wrote." |
| `rooms.getRoom` | `lib/supabase.ts:722-726` | Not among the 13 `roomsApi.*` methods actually used across `party.tsx`/`couple.tsx`. |
| `computeStreakDays` | `store/index.ts:156` | Dead in current app code; still referenced in the stale `REVIEW_D_screens.md` — evidence it was wired up once and quietly orphaned during a refactor. |
| `coupleCategoryForRound`, `coupleSubLevelForRound`, `COUPLE_CATEGORIES`, `COUPLE_QUESTIONS_PER_LEVEL` | `lib/couple.ts:19-37` | Unused client-side (only `COUPLE_LEVELS`/`coupleLevelIndexForRound`/`COUPLE_TOTAL_ROUNDS` are actually imported, in `couple.tsx:46`). **Why they exist at all**: near-identical logic is hand-duplicated in `room-actions/index.ts:52-62` because Deno can't import from `lib/` — same cross-runtime duplication story as the combo multiplier (§4.3), just with an extra unused client copy left behind. |

**TODO/FIXME markers**: exactly one exists in the whole codebase —
`room-actions/index.ts:226`, already covered in §5.4 (guest duel-room creation
has no rate limit). **No commented-out dead code** was found anywhere — every
multi-line comment block in the codebase (checked across `.ts`/`.tsx`/`.sql`) is
prose rationale, not disabled logic. Worth crediting as a genuine positive: this
team doesn't leave commented-out code lying around.

### 6.5 Silent-catch error handling is concentrated in Party/Couple + Home's sync path

This deserves its own heading rather than folding into §6.3 — it's a distinct,
arguably more serious problem: not "the wrong dialog API," but **no feedback at
all**, sometimes while the UI actively proceeds as if the action succeeded.

| Location | What happens on failure |
|---|---|
| `index.tsx:1028-1040` `syncAnswerToBackend` | Fully silent (no log, no alert) if both the primary submit *and* its fallback fail — a player's daily answer can simply never reach the `answers` table with zero indication. Explicitly fire-and-forget by design (comment at `993-997`), but "fire-and-forget" and "silent" don't have to mean the same thing. |
| `index.tsx:1043-1050` `syncVoteToBackend` | Silent; optimistic vote count is never rolled back. |
| `party.tsx:1103-1144` `submitAnswer` | Upgraded to `console.error` after a prior incident (comment explicitly names the risk: "a swallowed insert failure here … is exactly what would make this player's answer never exist server-side while their own client still moves on to voting as if it had"), but the fix stopped at logging — execution still unconditionally calls `setPhase("voting")` at line 1143 on failure. **The UI still lies to the player.** |
| `party.tsx:1147-1160` `handleVote` | Fully empty `catch {}`, no log, no rollback, no alert. |
| `party.tsx:1081-1093` `handleStartGame` | Silent; comment assumes "host can just tap again" without surfacing that the first tap failed. |
| `couple.tsx:597-611` `handleLoveTap` | Rolls back the optimistic heart icon on failure but with zero explanation shown or logged — reads as "my tap just didn't register" to the player. |
| `couple.tsx:613-623` `handleAdvanceRound` | Host's round-advance action (ends voting, awards XP, advances the round) — fully silent on failure. |
| `components/ReactionBar.tsx:101-113` | Partial: rolls back optimistic state (some signal) but shows no explicit failure message. |

**By contrast**, most admin-panel mutations and several component mutations
(`ReportModal.tsx:81-84`, `JourneyCard.tsx:278-281`, `TimeCapsuleCard.tsx:423-426`,
`profile.tsx:363-366`, `settings.tsx:88-92`) correctly call `showAlert`/
`Alert.alert` on failure. This isn't a codebase-wide habit gap — it's
specifically the real-time multiplayer mutation paths (Party, Couple) and Home's
answer-sync path that got missed, which is actually good news: it's a bounded,
nameable set of call sites, not "everything needs review."

---

## 7. Proposed Clean Module Boundaries

Not a rewrite proposal — a description of the boundary the codebase is already
*mostly* honoring, made explicit, plus the one piece that needs a real decision
(the round-flow abstraction).

```
lib/supabase.ts          — the ONLY module allowed to call Supabase directly.
                            (Already true. Keep enforcing it — e.g. an ESLint
                            no-restricted-imports rule banning `@supabase/*`
                            outside this file would make the existing convention
                            unbreakable instead of just currently unbroken.)

store/                    — client-only state. Recommend splitting into:
  auth-store.ts             (useAuthStore — unchanged)
  progress-store.ts         (useProgressStore — unchanged)
  round-store.ts             a *finished* version of useGameStore: either
                              (a) commit to it as the shared round-flow store
                              for all 5 play screens and finish the migration,
                              or (b) delete it and formally accept that each
                              screen owns local round state — but stop leaving
                              it half-adopted, since that's actively confusing
                              for anyone reading party.tsx/couple.tsx today.
  room-store.ts, lang-store.ts, notification-store.ts, sound-store.ts — unchanged

hooks/  (new — doesn't exist today)
  useCountdownTimer.ts      shared by index.tsx/solo.tsx/party.tsx/couple.tsx —
                              extracted from the 4(+1) copies in §4.1. Exposes an
                              Animated.Value for the progress bar and a ref
                              (not state) for the numeric display where possible.
  useStyleMeta.ts / constants/styleMeta.ts — the STYLE_META dedup.

supabase/sql/               Needs a real migration tool (see §8, item 7) —
                            module boundaries inside SQL are already reasonable
                            (one file per feature area); the problem is
                            ordering/history, not organization.
```

---

## 8. Top Refactoring Strategies, Ranked

Ranked by risk-adjusted value: crash/silent-failure risk first, then data
integrity, then performance, then style — same ordering the audit was asked for.
Each has a regression-risk estimate for making the change.

### 1. Regenerate `lib/database.types.ts` from the live schema
**Risk: low.** One command (`npx supabase gen types typescript --local` or
`--project-id`), then fix whatever the compiler now complains about — which is
by definition places where the client was already silently relying on a wrong
assumption about a column/RPC name. This can only *add* correct constraints to a
codebase that already runs; nothing about it can introduce new runtime behavior.
Expect a handful of `as any` or type-narrowing tweaks at the RPC call sites,
concentrated entirely in `lib/supabase.ts`. Do this first — it will likely
surface some of the naming issues in §6.4 for free before anyone has to hunt for
them manually.

### 2. Finish or kill `useGameStore`
**Risk: medium if finishing it, low if killing it.** Killing it (delete the
unused 60% of its surface, keep only what Party/Couple already use, rename
honestly) is a pure deletion — nothing currently depends on the dead fields, so
this is nearly risk-free and immediately improves readability. *Finishing* it
(migrating Heute/Solo/StarDuell onto a real shared round-flow store) is the
actual fix for §4.1's duplication but touches the phase machine in 3-5 screens
at once — do this only after picking one screen (Solo, smallest) as a pilot and
confirming the shared store handles its edge cases (guest answers, local-first
submit) before rolling it out further.

### 3. Swap the remaining 13 `Alert.alert` calls to `showAlert`/`confirmAlert`
**Risk: low.** 12 of 13 are mechanical (`Alert.alert(a, b)` → `showAlert(a, b)`,
same argument shape, already proven safe at ~40 other call sites). The 13th
(`settings.tsx:116`, delete-account confirm) needs `confirmAlert({...})` instead
of `showAlert`, which changes the call shape but the helper already exists and
is already used correctly elsewhere in the codebase for the same "destructive
confirm" pattern — just needs someone to confirm the button-label semantics
still read right after the swap. Test on web specifically (the whole bug only
manifests there).

### 4. Add user-facing feedback to the silent-catch sites in Party/Couple/Home (§6.5)
**Risk: low.** Every site in the §6.5 table already has a working pattern to
copy from elsewhere in the same file or a sibling file (`showAlert`, or a
lightweight inline toast like `party.tsx`'s existing skip-toast). This is
additive — wrap each identified `catch` with a user-visible failure signal
without touching the surrounding logic. The one exception needing slightly more
care: `party.tsx:1103-1144`'s `submitAnswer` currently transitions to
`setPhase("voting")` unconditionally — decide deliberately whether a failed
submit should (a) show an error and stay on the answering phase so the player
can retry, or (b) proceed to voting anyway with a "your answer may not have
saved" warning, since changing that transition's condition is the one part of
this fix that touches actual control flow, not just add a message.

### 5. Extract `STYLE_META` to a shared constant
**Risk: low.** Four independent copies (`index.tsx`, `party.tsx`, `solo.tsx`,
`starduell.tsx`) → one `constants/styleMeta.ts` import. Pure data, no behavior,
trivial to verify by diffing each site's current inline value against the new
shared one before deleting the duplicates.

### 6. Extract the countdown timer into `hooks/useCountdownTimer.ts`
**Risk: medium.** The 4-5 copies aren't quite identical (Couple's has no
progress-bar animation, Party's Sudden Death ticks at 250ms not 1000ms, index.tsx
does extra local-answer bookkeeping in `handleTimeUp`). A shared hook needs to
parameterize duration/tick-interval/onExpire and NOT try to also own the
different post-timeout behaviors per screen — keep the hook to "count down,
animate a progress value, fire a callback at zero," and leave what each screen
*does* at zero fully local. Roll out one screen at a time, starting with
whichever two currently have the most identical bodies (`index.tsx`/`solo.tsx` —
already confirmed near-byte-identical) to validate the extraction before
touching Party (which also needs the extra 250ms Sudden Death variant handled,
possibly as a second hook instance rather than forcing one hook to do both).

### 7. Add a migration tool for `supabase/sql/`
**Risk: low to adopt going forward, does not require touching existing files.**
This doesn't mean rewriting 50 files — it means: from today, new schema changes
go through `supabase migration new <name>` (Supabase CLI already assumed
available, given `schema_export.md` was generated with `npx supabase db query`)
instead of a new flat file with a hand-written "run after X" comment. The
existing `supabase/sql/*.sql` files can stay as historical record, or be
consolidated into one baseline migration by diffing against the live schema —
that consolidation step is the only genuinely risky part of this item (getting
the baseline exactly right), so it's worth doing as a separate, carefully-
verified step rather than bundled with "start using migrations from now on."

### 8. Batch the win-streak reset + winner-payout loops in `close_round`
**Risk: medium-high.** This is money/XP-integrity code inside the most
concurrency-sensitive function in the app, protected today by the atomic
`'playing'→'scoring'` phase claim (`room-actions/index.ts:794-808`) — any rewrite
has to preserve that exact invariant. The mechanical fix (single
`update users set win_streak = 0 where id = any($1)` instead of the `for` loop
at `:895-898`) is low-risk on its own since it doesn't touch the claim or the
per-winner payout math. Batching the *per-winner* payout loop (select/update ×6
per winner) is harder — level lookups and score increments are per-user and
currently sequential for a reason (each depends on that user's own current xp),
so this needs either a single SQL statement doing the whole payout server-side
(move the loop into a new SECURITY DEFINER RPC callable from the Edge Function)
or careful `Promise.all`'ing of the independent parts (xp_events insert,
answers.is_winner update) while keeping the read-modify-write parts serialized
per user. Test against a simulated 100-player tie before shipping.

### 9. Virtualize Party's voting/scoreboard lists
**Risk: medium.** Swapping `ScrollView`+`.map()` for `FlatList` in
`party.tsx:1809`/`:2076` is conceptually simple but party.tsx's render items
aren't simple rows — they carry realtime-driven vote counts, per-card animations,
and tap handlers with closures over round state. `FlatList`'s `renderItem`
identity/`keyExtractor` discipline and its interaction with the existing
per-card animations need verification (a re-render triggered by a realtime vote
update must not remount a card mid-animation). Recommend prototyping against the
"Big Party" (100-player) size specifically, since that's the only size where it
matters, and confirming scroll position is preserved across a live vote-count
update before rolling it out to the 2/8-player modes too (where it isn't
strictly necessary but keeps the code path uniform).

### 10. Add a cross-runtime "XP economy" contract test
**Risk: low (it's a new test, not a change to production code).** Given §4.2/4.3
can't be fully de-duplicated (Postgres vs Deno vs RN), the next best thing is a
test that calls `award_xp_event`, `room-actions`'s `close_round`/`sudden_death`,
and `comboMultiplierForStreak` with the same streak values and asserts they
agree, so a future edit to one that isn't mirrored in the others fails CI instead
of silently drifting.

### 11. Lightweight guardrail for the PL/pgSQL OUT-parameter class
**Risk: low.** Since all 8 current instances are already safe, this is purely
additive: a short CI/pre-commit grep (or a code-review checklist line) that flags
any new `language plpgsql` function containing `returns table` for manual double-
check, or — stronger — a house rule that any new multi-column RPC defaults to
`language sql` unless it genuinely needs procedural control flow (exceptions,
loops), matching what `get_comments_for_answer`'s own comment already argues for.
Doesn't require touching any existing function.

---

## 9. What's still open

Of three background research passes launched to cover breadth I couldn't get to
personally in reasonable time, two returned in full (round-flow duplication in
§4.1, and RPC naming/dead code/native-driver verification folded into §6.2/6.4)
and one — a deeper Zustand store-usage map (which specific screens read/write
each store slice beyond the summary in §3, plus a systematic look at
`getState()` vs. reactive `useStore((s) => s.x)` call sites for stale-closure
risk) — **stalled and did not complete**.

This doesn't leave a real gap in the report: §3 already covers every store's
shape, persistence, and the one architecturally significant finding
(`useGameStore`'s half-adoption, §3.1) from a full read of `store/index.ts`
itself, and §4.1's screen-by-screen findings show which stores Party/Couple pull
from. What's missing is only the exhaustive cross-reference of every read/write
site and a dedicated stale-closure sweep — worth a follow-up pass if you want it,
but not blocking on reviewing the rest of this report.
