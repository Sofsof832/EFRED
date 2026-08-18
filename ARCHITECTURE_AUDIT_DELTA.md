# EFRED — Architecture Audit Delta (2026-08-14)

**Scope:** read-only, no code changed. Baseline is `ARCHITECTURE_AUDIT_2026-08.md`
(2026-08-02, effectively frozen at commit `7a6b0b7`). This report covers only what
changed between `7a6b0b7` and `HEAD` (`654dcca`): the weekly archive redesign, three
new party modes (whosaidit, impostor, guessme), the question-type system, an admin
overview tab, a UI color pass over Heute/Profil, and the Expo SDK 51→52 upgrade.
**Method:** every claim below was independently re-verified against current source —
`git diff 7a6b0b7 HEAD`, full reads of the three new mode SQL files and mode
screens, `git show` on the specific commits that touched typing/Alert.alert, and a
line-by-line RLS policy trace for `answers`/`rooms`/`room_participants`. Every
load-bearing claim below was independently re-verified against current source;
where a count or fact is inherited from the original audit rather than re-derived
from scratch, that's noted inline. Where I disagree with a self-assessment already
written into the new code, I say so explicitly. This is static source review only —
no query was run against a live database, so the RLS exploit paths in §3.1 and the
`SECURITY DEFINER`/ownership reasoning in §3.2 are reasoned from source, not
demonstrated against real data.

---

## 0. TL;DR

1. **All three "already fixed" items from the original audit held**, and — more
   importantly — the new party modes actively *reused* the fixed patterns instead of
   forking their own weaker copies (`answers.submit`'s narrowed types, `showAlert`,
   real generated types). One caveat: the regenerated-types discipline **didn't
   extend to the admin surface** — `question_type` and this session's own
   `get_admin_stats`/`get_recent_signups` both ship as `(supabase as any)` casts,
   the same escape hatch the original fix was meant to close. See §1.
2. **The PL/pgSQL OUT-parameter guardrail (42702) went 8-for-8 → 15-for-15.** Seven
   new `plpgsql … returns table` functions landed across the three party modes and
   the admin overview tab; every single one correctly qualifies every column
   reference and v_-prefixes every local, and four of the seven *explicitly cite the
   incident in their own header comment*. This is the strongest positive finding in
   this delta — the "habit, not a rule" concern from the original audit has, so far,
   held perfectly under real pressure. See §2.3.
3. **The native/JS-driven `Animated` crash class: zero new instances**, and the color
   pass over Heute/Profil/Journeys/TimeCapsule went further than "didn't reintroduce
   it" — nearly every newly-added line touching `Animated` in that diff is a comment
   that explicitly asserts *"no Animated.Value involved"* / *"plain, non-Animated."*
   The lesson from `useAccentColor.ts` has become a reflex, not just a comment in one
   file. See §2.3.
4. **XP-award duplication: 6 → 7 distinct implementations, but the 7th was added the
   right way.** A new shared `_apply_xp_award` helper (`whosaidit_mode.sql:108`) is
   defined once and reused by whosaidit, impostor, and guessme (4 call sites, 1
   definition) — instead of three more copy-pasted 5-line lookups, which is what
   the pre-existing pattern in `room-actions/index.ts` would predict. The original 6
   are all still separately present, untouched. Net: the *count* went up, the *kind*
   of duplication got better. Combo-multiplier count is **unchanged at 4** — none of
   the three new modes touch streak/combo scoring at all. See §2.1.
5. **Round-flow duplication got substantially worse, and in the most literal way
   possible: copy-paste.** whosaidit.tsx/impostor.tsx/guessme.tsx are ~1150-1230
   lines each, and entire named blocks are byte-identical or near-byte-identical
   across all three (`handleCopyCode` 100% identical in all 4 mode screens including
   `party.tsx`; `handleCreate`/`handleShareInvite`/timer start/stop differ only by a
   mode string and an i18n namespace; the 58-line LOBBY JSX block is ~93% identical
   pairwise). `useGameStore`'s half-adoption — flagged in the original audit as the
   *cause* of this duplication — fractured further: whosaidit adopted it (a 3rd
   screen), impostor and guessme did not (joining Heute/Solo as screens that never
   touch it). See §2.2.
6. **A new, self-diagnosed, still-open RLS gap: `answers`/`rooms` are both `using
   (true)`, unconditionally.** `guessme_mode.sql`'s own header comment already
   found and documented this in detail, including a proposed fix. I independently
   re-derived and verified it, and the exploit is easier than that comment frames it
   — you don't even need to already know a room's id; `rooms_read_public` lets you
   enumerate every room ever created, and for impostor specifically the leak doesn't
   require reading answer text at all, just grouping `answers` by `question_id` and
   taking the minority group. I also found one thing the existing comment didn't
   fully account for: the proposed fix as literally written would break **Party's
   and Couple's guest participants** (`auth.uid()` is `null` for anonymous
   participants, so the suggested `EXISTS` clause can never match a guest's own
   room) — worth noting the fix's blast radius is otherwise *narrower* than that
   same comment assumes, since every reader that isn't a raw client SELECT is
   `SECURITY DEFINER` and was never gated by this policy in the first place. See §3 — this is
   the one section with an actual, concrete, currently-open finding, not just a
   verification of existing work.
7. **`lib/database.types.ts` and `award_xp_event` both picked up new layers of the
   exact pattern the original audit's §4.4 already flagged** (a function
   redefined across more files than before, with no tooling enforcing order) —
   `award_xp_event` now has a 4th redefinition site (`weekly_archive.sql:128`),
   well-commented and consistent with the existing convention, not a new risk class,
   just more of the same one.
8. **Expo SDK 51→52**: confirmed live (`package.json`: `expo: ^52`, `react-native:
   0.76.9`), `npx tsc --noEmit` clean, two follow-up fix commits already landed
   (`b2c4134` dependency-hoisting fix, `9bb6600` iOS build-image pin) and nothing
   past those two in the git log since. No new findings surfaced in this delta —
   not independently stress-tested beyond the type-check, since that's outside what
   static review can verify.

---

## 1. Resolved findings — verified, and checked for reintroduction

The task named three specific prior fixes. All three were independently re-verified
against current source, not assumed from the commit message.

### 1.1 Real Supabase types replacing `Database = any`

**Still true, and it's held up well.** `lib/database.types.ts` is a real 2369-line
generated file (`export type Database = {…}` with full `Tables`/`Functions` shapes),
not the stub. `grep -rn "Database = any"` across the whole repo returns nothing — no
file anywhere reintroduced the stub.

More than that: the regeneration discipline was **repeated three more times**, once
per new party mode — `git log --oneline -- lib/database.types.ts` shows the file was
touched in the same commit as each of `a29bc38` (whosaidit), `86b3500` (impostor),
and `654dcca` (guessme), and each of those commits' new tables
(`answer_guesses`, `question_pairs`/`impostor_rounds`/`impostor_votes`,
`guessme_rounds`/`guessme_predictions`) and new RPCs (`submit_guesses`,
`submit_impostor_vote`, `submit_prediction`, `close_guessing_round`,
`close_impostor_round`, `judge_predictions`, `start_guessme_round`, …) are present
in the generated types and referenced *without* an `as any` cast anywhere in
`lib/supabase.ts`. That's a genuine habit forming, not a one-time fix.

**Where it didn't hold:** the admin surface specifically. `grep -c "(supabase as
any)"` in `lib/supabase.ts` returns **6**, all inside the `admin` object:

| Site | Reason (per its own comment) |
|---|---|
| `admin.listQuestions`, `admin.getQuestionByNumber`, `admin.getDailyQuestions` | `question_type` column not in generated types |
| `admin.updateQuestion` | `admin_update_question`'s 7-arg shape (with `p_question_type`) not in generated types |
| `admin.getAdminStats`, `admin.getRecentSignups` | `get_admin_stats`/`get_recent_signups` not in generated types (added this session) |

I confirmed directly: `grep -n "question_type" lib/database.types.ts` returns **zero
matches**, even though `question_types.sql` (which adds the column) was committed in
the *same* commit (`86b3500`) that regenerated the types file for impostor's tables —
the regeneration ran before that migration was applied to whichever DB it was
generated against, or the two were bundled without re-running codegen a second time.
`get_admin_stats`/`get_recent_signups` (this session's own additions) show the exact
same gap for the same reason. **This is the same underlying problem the original
fix closed, recurring in a narrower spot**: nothing enforces that the committed
types file matches what's actually been applied to the DB, so it silently drifts
specifically around admin RPCs, twice in a row now.

### 1.2 13 `Alert.alert` calls converted

**Confirmed fully resolved, zero reintroduction.** `grep -rn "Alert\.alert("` across
`app/`, `components/`, `lib/` returns matches **only inside `lib/alert.ts` itself**
(the two lines where `showAlert`/`confirmAlert` call the real native API — that's
correct, that's where the wrapped call has to live). All three new mode screens
(`whosaidit.tsx`, `impostor.tsx`, `guessme.tsx`) import and use `showAlert`
exclusively from their first commit — none of them independently discovered or
reintroduced the raw API. `WeeklyArchive.tsx` and the admin overview tab (this
session's own work) do the same.

### 1.3 `answers.submit` type narrowing

**Confirmed, and — same story as §1.1 — actively reused rather than re-forked.**
`lib/supabase.ts:423-430` types `submit`'s params as `style: Enums<"answer_style">`
and `language: Enums<"language_code">` (real enum types, not loose strings). All
three new modes' own comments (`whosaidit.tsx:10`, `impostor.tsx:8`, `guessme.tsx:11`)
state explicitly that they "reuse `answers.submit` unchanged" rather than
implementing their own insert path — confirmed by grep: none of the three files
contain a second `.from("answers").insert(` call. The three new party-mode-specific
submit RPCs that *do* exist (`submitGuesses`, `submitImpostorVote`,
`submitPrediction` — for guesses/votes/predictions, not answers) are all
type-checked against the real generated `Database["public"]["Functions"]` shape too
(`grep -n "submit_guesses:\|submit_impostor_vote:\|submit_prediction:"
lib/database.types.ts` finds all three) — no `as any` needed for any of them.

---

## 2. Findings that got worse — quantified

### 2.1 XP-award duplication: 6 → 7 implementations; combo multiplier unchanged at 4

**XP-award + level-lookup logic.** The original 6 are all still present, unchanged
in count, at the same conceptual sites (line numbers shifted only because
`room-actions/index.ts` grew from 1407 to **1883 lines**, +34%, from the new
`close_impostor_answering`/`close_guessme_answering`/`close_guessme_predicting`
case handlers added ahead of them):

1. `close_round` — `room-actions/index.ts:1434` (was `:941-973`)
2. `resolve_tie_continue` — `room-actions/index.ts:1556` (was `:1072-1090`)
3. `sudden_death` submit — `room-actions/index.ts:1739` (was `:1250-1278`)
4. `couple_reveal` — `room-actions/index.ts:1857` (was `:1372-1391`)
5. `award_xp_event` — Postgres, home/solo path
6. `submit_journey_answer` — `category_journeys.sql`

**New 7th: `_apply_xp_award`** (`whosaidit_mode.sql:108-136`) — same 5-line
select-xp → compute-new-xp → select-level → update pattern, but this time defined
**once** and called from 4 sites across 3 files (`whosaidit_mode.sql:343`,
`impostor_mode.sql:843`, `guessme_mode.sql:508` and `:522`), each via `perform
public._apply_xp_award(...)`, never redefined. Its own header comment explains why
it isn't just a 7th call to `award_xp_event`: that function is hardcoded to
`auth.uid()` (self-only), and all three party-mode payout functions need to award
XP to *other* players from a single host-triggered, `SECURITY DEFINER` call — a
real, load-bearing constraint, not an oversight. So the 7th implementation was
structurally necessary, but **the honest count is still 6 → 7**, not 6 → 6: nobody
went back and folded the original 4 `room-actions/index.ts` copies (or
`submit_journey_answer`'s) into anything shared. If the level curve changes, there
are now 7 places to remember, not 6 — but three of the previous "would-have-been"
copies (one per new mode) were avoided entirely by writing the helper once.

**Combo/win-streak multiplier: unchanged at 4.** None of the three new party modes
touch it — `grep -n "combo\|multiplier\|win_streak\|streak"` across all three mode
SQL files returns nothing. This makes sense: whosaidit/impostor/guessme all award
flat per-correct-guess XP (+10, +15, +3, etc.), with no streak concept at all. The
original 4 sites (`store/index.ts:459` `comboMultiplierForStreak`,
`combo_system.sql`/`leaderboard.sql`'s shared Postgres implementation, and the two
`room-actions/index.ts` Deno copies, now at different line numbers) are all still
present and still agree on the same `≥3 → 2×, ≥2 → 1.5×, else 1×` formula —
confirmed by reading each directly, not just grepping for the constant.

### 2.2 Round-flow duplication: worse, and now spans 7 screens instead of 5

The screen count itself grew: index.tsx (Heute), solo.tsx, party.tsx, couple.tsx,
whosaidit.tsx, impostor.tsx, guessme.tsx = 7 (StarDuell/FanStage still excluded —
still zero Supabase imports, confirmed unchanged).

**Whosaidit/impostor/guessme are a copy-paste family, not three independent
builds.** Evidence, cheapest-to-verify first:

- **Identifier-normalized whole-file diff** (`sed 's/\w\+/X/g'` then `diff -y
  --suppress-common-lines`) gives a rough structural-similarity floor: whosaidit↔
  impostor ~54%, whosaidit↔guessme ~48%, impostor↔guessme ~63%. This *undercounts*
  the real overlap (it's sensitive to reordering), so treat these as a floor, not a
  ceiling.
- **Named handlers, byte-identical.** `handleCopyCode` is **word-for-word
  identical** across all four mode screens including `party.tsx` — same 6 lines,
  same `Clipboard.setStringAsync`/`Haptics`/`setTimeout(1500)`, in every file.
  `handleShareInvite` is identical between `party.tsx:1103` and every new screen
  except for which `t.<mode>.shareMessage` it calls. `handleCreate` is identical
  across whosaidit/impostor/guessme down to the `try/catch/finally` structure and
  the `console.error("[X] handleCreate failed:", …)` log line — the only diffs per
  screen are the mode string passed to `roomsApi.create`, the console tag, and the
  `t.<mode>.*` namespace. Same story for `startTimer`/`stopTimer`
  (`whosaidit.tsx:240-256` vs. `impostor.tsx:193-209`: identical, including the
  `next <= 5 && next > 0` haptic-buzz threshold).
- **The LOBBY JSX block is a near-verbatim copy.** All three mode screens mark it
  with the same `{/* ══ LOBBY ══ */}` banner and it's **exactly 58 lines in all
  three** (`whosaidit.tsx:710-767`, `impostor.tsx:696-753`, `guessme.tsx:747-804`).
  A normalized diff of just that block shows **4 differing lines out of 58** between
  whosaidit↔impostor and whosaidit↔guessme — ~93% identical.
- **`useGameStore`'s half-adoption fractured further, exactly as the original
  audit's §3.1 predicted it would.** `whosaidit.tsx` imports and uses it
  (`useGameStore.getState().setAnswers(...)` at `:120`, `const { answers, setAnswers
  } = useGameStore()` at `:146`) — a **3rd** adopter alongside party/couple, but
  again only for the `answers`/`hasVoted` slice, never `phase`/`timeLeft`/
  `currentQuestion`. `impostor.tsx` and `guessme.tsx` import it **zero times** —
  joining Heute/Solo as screens that reimplement local state from scratch. The
  store is now split 3-for/4-against across 7 screens, which is a worse split than
  2-for/3-against across 5. Nothing about the new work suggests anyone consulted
  the store's existence before deciding whether to use it per screen.
- **`STYLE_META`: 4 copies → 5, plus a new duplicate-within-a-duplicate.**
  `whosaidit.tsx:63-68` defines its own 5th independent
  funny/honest/brave/empathy → emoji/color array (verified byte-for-byte same
  data as the other four) — needed because whosaidit is a style-guessing mode;
  impostor/guessme don't reference `STYLE_META` at all (they don't use the style
  system). Inside `whosaidit.tsx` itself, immediately below `STYLE_META`, there's
  also a separate `STYLE_EMOJI: Record<Style, string>` (`:69`) carrying the exact
  same four emoji — a duplication of a duplication, contained to one file, but new.
- **The countdown-timer pattern: 5 copies → 8.** Each of the three new screens has
  its own independent `timerRef`/`startTimer`/`stopTimer`/`setInterval(...,
  1000)` implementation (`whosaidit.tsx:171-256`, `impostor.tsx:146-209`,
  `guessme.tsx:144-210`) — and, as shown above, they're byte-identical to each
  other. Combined with the original 4 screens + Party's Sudden Death 5th variant,
  that's **8 independent timer implementations** in the app now.

**Against `party.tsx` specifically:** whole-file normalized similarity is low
(~3-9%), but that's an artifact of `party.tsx` being 2.4× longer (2791 vs. ~1150-1230
lines) with entire Big-Party-only surfaces (100-player voting/scoreboard, Sudden
Death, 3 room sizes) that have no equivalent in the smaller modes — not evidence the
overlap is small. The specific handlers sampled above (`handleCopyCode`,
`handleShareInvite`, the `handleCreate`/`handleStartGame` skeleton) are identical or
near-identical between `party.tsx` and the trio; `party.tsx` reads as the literal
template the three new screens were built from and then diverged from once each
mode's actual phase machine took over. Rough estimate: **25-35% of each new
screen's ~1150-1230 lines is this kind of room-lifecycle boilerplate**
(state declarations, `handleCreate`/`Join`/`Leave`/`ShareInvite`/`CopyCode`/
`StartGame`, the `subscribeToRoom` wiring, the ENTRY/LOBBY JSX skeleton) — and
within that subset, cross-comparing the three screens to *each other*, 90-100% of it
is byte-or-near-byte identical.

### 2.3 The two known crash classes — zero new instances, one guardrail visibly working

**PL/pgSQL OUT-parameter shadowing (42702): 8-for-8 → 15-for-15, still zero live
bugs.** Every `language plpgsql … returns table` function added since the baseline
was read in full:

| Function | File | Guarded? |
|---|---|---|
| `close_guessing_round` | `whosaidit_mode.sql:262` | ✅ every ref table-aliased, `v_`-prefixed locals, loop var a single `record` never destructured — explicitly cites the 42702 pattern in its own header |
| `get_my_question` | `impostor_mode.sql:520` | ✅ same convention |
| `get_round_answers` | `impostor_mode.sql:584` | ✅ same convention |
| `close_impostor_round` | `impostor_mode.sql:733` | ✅ same convention, explicitly cross-references `close_guessing_round`'s comment |
| `judge_predictions` | `guessme_mode.sql:396` | ✅ same convention, explicitly cross-references both prior files |
| `get_admin_stats` | `admin_stats.sql:20` | ✅ `v_`-prefixed locals throughout (this session's own addition — no column-name collision risk exists anyway, since none of its 8 output columns match any real table column name) |
| `get_recent_signups` | `admin_stats.sql:109` | ✅ every column qualified with `u.` — genuine collision risk here (`id`/`username`/`avatar_url`/`level`/`xp`/`created_at` all exist on `public.users`), correctly avoided by full qualification, though the comment doesn't cite "42702" by number the way the three party-mode files do |

`get_weekly_archive` (`weekly_archive.sql:36`) also `returns table` but is
`language sql`, not `plpgsql` — no OUT-parameter binding step exists for `sql`
functions at all, so it was never a candidate; this matches the safe pattern the
original audit already praised. Total live instances of the bug: **still zero**,
across 15 functions now instead of 8. Four of the seven new ones explicitly name the
incident in their own comments and cross-reference each other — this reads as a real
team habit now, not a one-off.

**Native/JS-driven `Animated` crash class: zero new instances.** All `Animated.Value`
usage in the three new mode screens is opacity/`transform.scale`, 100%
`useNativeDriver: true`, confirmed by grepping every `.interpolate(` and
`useNativeDriver` call in each file — none import `useAccentColor`, none declare a
color-interpolating `Animated.Value` of their own. More notably: in the Heute/Profil/
Journeys/TimeCapsule color-pass diff, **every newly-added line that mentions
`Animated` except one is a comment explicitly disclaiming the risk** — `"Static row,
no Animated.Value at all"`, `"a plain, non-Animated LinearGradient"`, `"Static width
percentage, no Animated.Value"`, `"plain (not Animated), so adding a static border
carries [no risk]"`, `"Colors.amber... plain (non-Animated) background"`. The one
actual new `<Animated.View>` (`TimeCapsuleCard.tsx`, a glow border) only animates
`opacity`, no color. This is the same lesson `useAccentColor.ts` documented after 3
incidents, now visibly applied as a reflex at every single new touch of this part of
the codebase, not just remembered once and left in a comment nobody re-reads.

---

## 3. New problems introduced by the new code

### 3.1 `answers`/`rooms`/`room_participants` are all `using (true)` — self-diagnosed, still open

This is **not something I found independently first** — `guessme_mode.sql:27-64`
already documents it in detail, with a proposed fix, and explains exactly why it
couldn't be closed from within that file (it would tighten policies Feed/Party/
Couple/whosaidit/impostor all currently read through). I independently re-derived
and verified every claim in that comment against current source, and extended the
analysis to what it didn't cover.

**Current policies, confirmed:**
- `answers_read_all` — `for select using (true)` (`feed_fix.sql:16-18`, the live
  redefinition of `database/schema.sql:248`'s original)
- `rooms_read_public` — `for select using (true)` (`party_rooms.sql:51-52`)
- `participants_select_in_room` — `for select using (true)` (`party_rooms.sql:46-48`)

No grant statements restrict these to `authenticated` only — Supabase's default
project grants (table-level `SELECT` to both `anon` and `authenticated`) apply, so
these are readable by literally anyone holding the app's public anon key, which
ships in every client build by design.

**What's exposed per mode, and how hard it is:**

- **`rooms_read_public` alone lets you enumerate every room ever created** — not
  just look up a room whose id you already have. `GET
  .../rest/v1/rooms?select=id,code,question_id,mode,phase,created_at` returns every
  row in the table, no predicate required. This is actually easier than
  `guessme_mode.sql`'s own framing ("any authenticated user who already knows a
  room's id") suggests — you don't need to already know one.
- **whosaidit**: the entire mode's premise (match an answer to its author) is
  directly defeated by `GET .../answers?room_id=eq.X&question_id=eq.Y&select=
  id,user_id,text` — this returns exactly the (author, text) pairs the guessing
  phase is supposed to hide, before guessing even opens. No text-reading or
  inference needed; it's the literal secret in a `select`.
- **guessme**: same shape of leak, one field narrower — the target's answer text
  for the current round, readable the same way, during 'playing'/'predicting'/
  'judging', before `judge_predictions` (`guessme_mode.sql:396`) ever populates
  `guessme_rounds.target_answer_id` (the one thing that file's own design *does*
  fully control — see its decision #3). The app's own client never exposes it
  early; a direct REST call bypasses the app entirely.
- **impostor**: I re-derived this one independently rather than taking the "inferable
  from answer content" framing at face value, and it's actually **more mechanical
  than that implies**. `question_pairs` and `impostor_rounds` (which hold the actual
  `impostor_user_id`) are both correctly RLS-gated to `phase in ('scoring',
  'ended')` (`impostor_mode.sql:245-278`) — genuinely well-built, no leak there. But
  `answers` itself carries `question_id` on every row, and impostor rooms never
  route through the shared `rooms.question_id` column (each player gets their own
  variant via `get_my_question`) — so `GET .../answers?room_id=eq.X&select=
  user_id,question_id` for the current round returns exactly two `question_id`
  values among the room's answers, and the **minority group is the impostor** — a
  single grouped read, no text comparison or reasoning required, no need to touch
  the properly-protected tables at all.

**Exploit difficulty, overall: low.** No injection, no auth bypass, no special
tooling — a participant's own normal session (or, for the room-enumeration step,
possibly no session at all) plus a REST client. The only thing standing between a
curious player and this is that the app's own UI doesn't expose a "raw query"
button — anyone comfortable with browser dev tools or Postman clears the bar.

### 3.2 Does the proposed fix break anything? Independently traced every reader of `answers`

`guessme_mode.sql:58-64` proposes: replace `answers_read_all using (true)` with
`using (room_id is null or exists (select 1 from room_participants rp where
rp.room_id = answers.room_id and rp.user_id = auth.uid()))`.

I traced **every** consumer of `public.answers` in the codebase — not just the ones
named in that comment — split by whether it's actually gated by this policy at all:

**Very likely unaffected — every SQL function that reads `answers` is `SECURITY
DEFINER`, with one caveat on how far that claim can be pushed from static files
alone.** I checked all 16 SQL files that query the table (`comments.sql`,
`feed_optimization.sql`, `notifications.sql`, `reactions.sql`, `reports.sql`,
`leaderboard.sql`, `weekly_archive.sql`, `question_submissions.sql`,
`self_vote_guard.sql`, `vote_round_integrity_fix.sql`, `admin_*.sql`, plus the three
new party-mode files) and **every single function in every one of them is `SECURITY
DEFINER`** — including `get_feed`, `get_style_counts`, `get_weekly_archive`, and
`get_answer_of_the_day`. `SECURITY DEFINER` functions run with the function
*owner's* privileges, and RLS is skipped for that owner unless the table has `FORCE
ROW LEVEL SECURITY` set (confirmed by grep: no file in this schema ever sets it) or
the owner lacks `BYPASSRLS`. In a standard, unmodified Supabase project every
function is owned by `postgres`, which has `BYPASSRLS` by default — so in practice
this almost certainly means RLS never applied to any of these functions regardless
of what the table policies say. **What I can't verify from source files alone is
actual function ownership on the live database** — that's a live-DB property, not
something `grep` across `.sql` files can confirm. Worth running this once in the
Supabase SQL editor before leaning on it (a `psql`-only `\df+` won't work there):
`select p.proname, r.rolname as owner, r.rolbypassrls from pg_proc p join pg_roles
r on r.oid = p.proowner where p.proname in ('get_feed', 'get_style_counts');` — one
query answers both ownership and `BYPASSRLS` at once. I'd be surprised if it came
back any other way than expected, but the "unaffected" claim below rests on it.

If that assumption ever turned out wrong for a specific function, the one place it
would actually matter is `get_style_counts` (`feed_optimization.sql:76-86`) — I read
its full body and it has **no `room_id` filter at all**, unlike `get_feed`/
`get_weekly_archive`/`get_answer_of_the_day`, which all either filter to
`room_id is null` or are inherently scoped to `is_daily` questions (never answered
inside a room). If `get_style_counts` ever stopped bypassing RLS, a tightened
`answers_read_all` would make it silently undercount a *different* user's
room-mode answers (their party/whosaidit/impostor/guessme answers would disappear
from their companion style bar depending on whether the caller happens to share a
room with them) — a real, if minor and easy-to-miss, behavior change. Given the
`BYPASSRLS`-by-default reasoning above this is very unlikely to actually happen, but
it's the one function on this list actually worth a five-minute look before
shipping the fix, not because it's exposed today but because it's the one place
the "unaffected" claim has a load-bearing assumption underneath it.

**This is, even with that caveat, a narrower dependency than `guessme_mode.sql`'s
own comment assumes** — it lists "Feed/Party/Couple/whosaidit/impostor" as all
depending on the open policy, but Feed specifically doesn't, at the RLS layer.

**What genuinely does depend on it: 6 direct `.from("answers")` SELECT call sites in
`lib/supabase.ts`, all individually checked:**

| Call | Room-scoped? | Breaks under the fix? |
|---|---|---|
| `getById` (`:469`) | No — only ever called for a `room_id`-null answer (`app/answer/[id].tsx`, reached via comment/reaction notification taps) **or** guessme's own post-reveal fetch of `target_answer_id` (`guessme.tsx:580`), which only happens after `judge_predictions` has already legitimately unlocked it for that participant | No |
| `getForQuestion` (`:490`) | Called both ways: room_id omitted for Heute (`index.tsx`, ×2) and `app/question/[id].tsx`; room_id passed for `party.tsx`/`couple.tsx`/`whosaidit.tsx`, always the caller's own currently-joined room | No for authenticated participants — every room-scoped call is made by a genuine participant of that exact room. **Yes for guests** — see the Party/Couple guest gap below |
| `getRecent` (`:538`) | No — Heute only | No |
| `getPublicForUser` (`:570`) | No — explicit `.is("room_id", null)` | No |
| `getOwnHistory` (`:599`) | No — explicit `.is("room_id", null)` | No |
| `getStyleCounts` — wraps `get_style_counts` RPC | N/A | No (`SECURITY DEFINER`, see above) |

Neither `impostor.tsx` nor `guessme.tsx` calls `getForQuestion` at all — impostor
uses the dedicated `get_round_answers` RPC, guessme uses `getById` post-reveal only
— so neither introduces a new client-side dependency on the open policy either.

**One real gap the proposed fix doesn't account for: guest participants — in both
Party and Couple, not just Party.** The `EXISTS` clause checks `rp.user_id =
auth.uid()`. A guest participant's `room_participants` row has `user_id` null
(`guest_name` set instead — see the guest/host matching helper at `party.tsx:210`),
and an anonymous caller's `auth.uid()` is also null — `null = null` never matches in
SQL, so the clause can never pass for a guest reading their own room's answers.
`party.tsx` supports fully-anonymous guest duels end-to-end, both hosting
(`room-actions/index.ts:252`'s `isGuestDuelCreate`, gated to `mode === "party" &&
max_players === 2`) and joining; `getForQuestion(room.question_id, room.id)` at
`party.tsx:179` is called unconditionally, not gated on `currentUser`. **`couple.tsx`
also supports a guest partner joining** (not hosting — `isGuestDuelCreate` is
`party`-only — but `join_room`'s `!user && guest_name?.trim()` path is mode-agnostic
except for the explicit whosaidit/impostor/guessme block, so a signed-in host can
create a couple room and their partner can join it without an account); it makes
the identical room-scoped call at `couple.tsx:202`. Under the fix as literally
written, both would return **zero rows** to the guest during voting/reveal — not a
tightened secret, a broken feature. `room-actions/index.ts:609` confirms
whosaidit/impostor/guessme are **all account-required, no guests at all**
(`if ((room.mode === "whosaidit" || room.mode === "impostor" || room.mode ===
"guessme") && !user)` rejects the join) — so this gap doesn't touch any of the
three modes the security concern is actually about, only the two pre-existing modes
that were never part of the problem.

Worth noting: neither Party nor Couple actually needs this protection in the first
place — both modes' answers are meant to become visible to the whole room once
voting/reveal opens, that's the mechanic, unlike whosaidit/impostor/guessme's
hidden-until-reveal secrets. So the fix doesn't need to worry about guest *secrecy*
for either mode, only about not accidentally breaking guest *access*. A workable
version: extend the `EXISTS` clause with an `or (auth.uid() is null and exists
(select 1 from room_participants rp2 where rp2.room_id = answers.room_id and
rp2.user_id is null))` branch — any anonymous caller can read a room that has at
least one guest participant. That reads more permissive than it is: it can only
ever apply to Party/Couple rooms, because a guest (`user_id is null`) participant
row can never exist in a whosaidit/impostor/guessme room in the first place
(`room-actions/index.ts:609` blocks the join before a `room_participants` row is
ever written) — so the branch is structurally unreachable for the three modes that
actually need the secrecy this fix is protecting, and only ever opens up rooms that
already have no secret to protect.

**Verdict on the proposed fix:** directionally correct and worth shipping, blast
radius smaller than its own comment assumes (nothing RPC-based breaks, because
nothing RPC-based was ever gated by this policy — see the `SECURITY DEFINER` caveat
above for the one function worth a five-minute double-check first), but **not safe
to ship exactly as written** — it needs the guest-compatibility branch above, or an
explicit, deliberate decision to accept that Party *and* Couple guests lose answer
visibility during voting/reveal (which would be a regression, not a tightening,
since neither mode ever needed the secrecy).

---

## 4. Ranked action list

Ranked the same way as the original audit: crash/silent-failure and data-exposure
risk first, then duplication/maintainability, then style. Every item is scoped to
what changed in this delta — see the original document for everything else still
open (virtualizing Party's lists, the `close_round` sequential-write loop, etc.,
all unchanged and un-reverified here).

### 1. Fix the `answers`/`rooms`/`room_participants` RLS gap (§3)
**Risk: medium.** Not "low" despite being a pure RLS tightening, because getting it
wrong in the *other* direction (too strict) silently breaks a live feature rather
than throwing a visible error — exactly what would happen to Party's and Couple's
guest participants under the fix as currently drafted in `guessme_mode.sql`'s
comment. The actual column/policy change is a few lines; the risk is entirely in
getting the guest-compatibility branch right and testing it against both
guest-enabled modes before shipping, not in the mechanism itself. **Recommend:
before launch.** This is a live,
zero-effort-to-exploit data leak in three shipped-to-testers modes (whosaidit's
entire premise, guessme's core secret, impostor's identity), not a tidiness item —
testers are already in the build per the session's own context, and the earlier
this ships relative to real usage, the smaller the window where it matters that
nobody has to have actually exploited it yet. Test plan needs to cover **both**
guest-enabled modes before merging, not just Party: a real anonymous 2-player Party
duel through to voting, and a Couple room joined by a guest partner through to
reveal — both are broken by the fix's literal wording, and only fixed by it once
the guest-compatibility branch is added.

### 2. Regenerate `lib/database.types.ts` to cover `question_type` and `get_admin_stats`/`get_recent_signups`
**Risk: low.** Exactly the same risk profile as the original audit's #1 item — pure
addition of compiler constraints to code that already runs, can only surface
existing wrong assumptions, not create new ones. Unlike item 1, this is
tidiness/consistency, not a live risk: the 6 `as any` casts are all correctly
commented and none currently hide an actual bug (verified in §1.1). **Recommend:
post-launch**, but cheap enough to fold into whatever normal maintenance next
touches the admin panel — and worth pairing with a one-line CI or pre-commit check
("does `git diff` touch a table/RPC signature without also touching
`database.types.ts` in the same commit?") so this stops being a per-feature judgment
call.

### 3. Decide on `useGameStore`: finish it or kill it (compounds original audit item #2)
**Risk: unchanged from the original assessment** — low to kill the dead 60%, medium
to finish migrating every screen onto it. What's changed is the *cost of waiting*:
the original audit found a 2-vs-3 split (party/couple use it, index/solo/starduell
don't); it's now 3-vs-4 (whosaidit joined the "use it" side, impostor/guessme joined
the "don't" side) across 7 screens instead of 5. Each new mode screen built without
a documented decision on this makes the eventual unification strictly more
expensive (one more screen's worth of local state to migrate, or one more screen
that independently proves the "don't need it" case). **Recommend: before the next
new mode screen is built, not necessarily before this launch** — this doesn't block
shipping what already exists, but the trend line says the next mode screen (there
will likely be one) will make the same unreviewed choice again unless someone
decides now.

### 4. Extract the shared room-lifecycle boilerplate out of whosaidit/impostor/guessme (new, not in original audit — §2.2)
**Risk: medium.** The mechanical part (a `useRoomLifecycle({ mode, maxPlayers,
timerSeconds, i18nNamespace })`-shaped hook covering `handleCreate`/`Join`/`Leave`/
`ShareInvite`/`CopyCode`/`StartGame`/the timer/`subscribeToRoom` wiring, and
possibly the LOBBY JSX itself as a shared component parameterized by
`i18nNamespace`) is genuinely low-risk *in isolation* — the three source
implementations are close enough to byte-identical (§2.2) that reconciling them is
mostly deletion, not judgment calls. The risk is in the blast radius: this is now
the room-lifecycle skeleton for 4 screens (adding `party.tsx`, which shares the
same handlers but is far more complex around them), and `party.tsx` is explicitly
flagged elsewhere (original audit §5.1/5.2) as the highest-traffic, most
concurrency-sensitive screen in the app — an extraction that touches it needs to be
proven against the 3 smaller, simpler screens first and *not* touch `party.tsx` in
the same pass. **Recommend: post-launch.** This is real, compounding tech debt (the
next new mode screen will copy-paste from whichever of the three is closest to what
it needs, the same way impostor/guessme apparently copied from whosaidit), but
nothing here is a correctness or crash risk today — it's a "the 4th mode screen
will cost more than it should" problem, not a "this mode screen is broken" problem.

### 5. Consolidate the XP-award lookup, now that a real pattern exists to copy
**Risk: low-medium.** `_apply_xp_award` (§2.1) is proof the team already knows how
to do this correctly when starting fresh — the remaining work is retrofitting the 6
older call sites (4 in `room-actions/index.ts`, `award_xp_event`,
`submit_journey_answer`) onto something equivalent, which is exactly the original
audit's item #10 territory (a cross-runtime contract test) plus actually doing the
Postgres-side consolidation this time. Same caution as the original audit gave for
touching `close_round`: this is money/XP-integrity code, protected by the atomic
phase-claim invariant, so any consolidation has to preserve that exactly.
**Recommend: post-launch**, unchanged from the original audit's own prioritization
of this class of fix — nothing about this delta makes it more urgent, it's just one
data point closer to "there's now a proven pattern to converge on" rather than an
open question of what the shared shape should even look like.

### 6. Add the cross-file `award_xp_event` layering to the original audit's §4.4 table
**Risk: none — this is a documentation-only follow-up, not a code change.**
`award_xp_event` now has a 4th redefinition site (`weekly_archive.sql:128`), on top
of the 3 the original audit already catalogued. It's well-commented and consistent
with the existing convention (explicitly says why it re-creates rather than
parallels the function), so this isn't a new risk — just a table that's gone stale
one row. **Recommend: whenever someone next touches the original audit document**,
no urgency.

### 7. `strictNullChecks` is off project-wide — `tsc --noEmit` has never checked for null-safety bugs
**Risk: not that the flag is off — that it's been relied on as a correctness signal
while off.** `tsconfig.json` has no `"strict"` setting anywhere in its chain (checked
both the project file and `expo/tsconfig.base`), so `strictNullChecks` is disabled.
This surfaced directly during this session's account-deletion FK hardening: four
columns went from `NOT NULL` to nullable, `npx tsc --noEmit` came back with **zero
errors** both before and after, and that zero was worthless — a manual read-by-read
audit of the same change found four real runtime bugs `tsc` never flagged (a
deleted-account's null id colliding with a guest's null id in `.find()`/`===`
comparisons in `guessme.tsx`/`impostor.tsx`, wrongly attributing a guest's identity
to a deleted target/impostor). `tsc` passing has been used elsewhere in this
project's history (including in this audit's own §1.1) as evidence a typing change
is safe; for anything touching a value that can be `null`, it currently isn't
evidence of that at all.

**Measured, not estimated**: `strictNullChecks: true` was added to `tsconfig.json`
temporarily, `npx tsc --noEmit` was run once, and the change was reverted — no
errors were fixed, per the scope of this check. Result: **5 errors, all in one
file** (`lib/supabase.ts:159-161` and `:2154`, `:2200` — `fields.bio ?? null` /
similar passed into RPC params typed as `string | undefined`, not `string | null`).

That number is almost certainly a floor, not the real exposure — this codebase casts
through `as any` at a large fraction of its Supabase read sites (`q as any`, `ans as
any`, and the admin surface's `(supabase as any)` casts flagged elsewhere in this
document, §1 item 1), and every one of those casts is a wall `strictNullChecks`
cannot see past. The 4 runtime bugs found by hand this session, that produced 0
`tsc` errors even after enabling the flag transiently on their own changed files
being included in the same run, are direct evidence the 5-error count undercounts
real risk rather than reflecting it.

**Recommend: post-launch.** Turning this on for real is a real effort item (fix
whatever surfaces, not just the 5 found here — those 5 were found on top of this
session's own narrow change; a full enable will walk every nullable Supabase column
against every read site in the app) and shouldn't gate a launch. But it should be
tracked as a known gap rather than silently trusted: until it's on, "`tsc` is clean"
is not a claim this project can make about null-safety, only about syntax and
non-null type mismatches.
