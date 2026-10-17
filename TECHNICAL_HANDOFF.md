# EFRED — Technical Handoff Document

**Date:** 2026-09-15
**Scope:** Read-only analysis. No functional changes were made to the project while producing this document.
**Audience:** A developer picking up this codebase for the first time.
**Method:** Direct reading of current source (routes, lib, components, SQL, Edge Functions), full commit history (`git log`), and cross-referencing against the project's own existing audit documents (listed in §9) — re-verifying their claims against current code rather than assuming they're still accurate, since several are 4-6 weeks old and the codebase has moved fast since.

---

## 0. Read This First: This Repo Already Has Extensive Self-Documentation

Before reading further, know that this project has an unusual amount of existing internal documentation — six substantial audit/review documents already exist at the repo root, written by prior sessions doing exactly this kind of read-only analysis. This handoff document's job is to (a) give you the current, accurate system map those documents don't individually provide, and (b) tell you which of their findings are still true today, verified fresh. It does **not** replace them — several contain security/performance/legal detail this document only summarizes. Full index in §9.

The two you should treat as stale planning artifacts, not current-state descriptions: **`README.md`** and **`ARCHITECTURE.md`**. Both describe the pre-launch MVP plan (RevenueCat, PostHog, Sentry, a `duel`/`live` mode, an `(auth)/sign-in.tsx` screen, a 7-table schema) — none of that matches the shipped product. RevenueCat/PostHog/Sentry are not integrated anywhere in current source. The `README.md`'s file-structure diagram and API table are aspirational, not descriptive.

---

## 1. What EFRED Is

EFRED (إفرض — "suppose/what if") is a mobile-first social party game built around a daily question. Players answer prompts across German, Arabic (Gulf dialect), and English; other players react to and comment on answers; reactions drive a personal "companion" creature that evolves through 5 stages per style. Beyond the daily solo loop, there's a full suite of real-time multiplayer party modes played in shared rooms via a 6-character join code (standard Party/Crew, a couple's mode, and three "social deduction"-style modes: Whosaidit, Impostor, Guessme).

The name in the UI and code is stylized as "efred" / "EFRED"; Arabic branding renders it as إفرض.

---

## 2. Tech Stack (current, verified against `package.json`)

| Layer | Technology | Notes |
|---|---|---|
| Client | React Native 0.76.9 + Expo SDK ^52, Expo Router ~4.0.22 (file-based routing) | iOS + Android + Expo Web from one codebase |
| State | Zustand ^4.5.2 | Single `store/index.ts`; partial AsyncStorage persistence |
| Backend | Supabase (Postgres + Auth + Realtime + Storage + Edge Functions) | No ORM; hand-written SQL, no migration tool (see §5.1) |
| Edge Functions | Deno/TypeScript, 7 functions under `supabase/functions/` | Mixed live/dead — see §5.3 |
| AI | Claude API (Anthropic) | Content moderation (`moderate-answer`); a question-generation function exists but is dead code — see §5.3 |
| Push | `expo-notifications` + Expo push service, Firebase/FCM config for Android | |
| i18n | Hand-rolled, `lib/i18n.ts` | DE/AR/EN, RTL support for Arabic |

**Not present despite being named in `README.md`/`ARCHITECTURE.md`:** RevenueCat (no IAP/subscription code found anywhere in source), Sentry, PostHog, age-verification (Veriff). Whatever monetization/analytics story ships later has not been started in this codebase.

**Build config** (`app.json` / `eas.json`):
- Bundle IDs: `app.efred.mobile` (both iOS and Android)
- New Architecture explicitly disabled (`newArchEnabled: false`)
- `owner: "mira-sofsof"`, EAS project id `3690a293-48eb-48aa-a8a1-4f20e47cdc4c`
- iOS production build pinned to `macos-sequoia-15.6-xcode-26.2` (deliberately — see commit `9bb6600`: keeps Xcode 26 for App Store submission requirements while staying below 26.4 to avoid a Clang 21 build break)
- Android push wired via `google-services.json` (present in repo root, real Firebase config, not a placeholder)
- `tsconfig.json` excludes `supabase/functions` from the app's TS project (Edge Functions are a separate Deno runtime, not typechecked by `npm run type-check`)

**Environment variables** (`.env.local`, gitignored): `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`. Edge Function secrets (`CLAUDE_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `CRON_SECRET`) are set via the Supabase dashboard, not in-repo — not verifiable from source, take on faith or check the dashboard directly.

---

## 3. Repository Structure (top-level)

```
efred/
├── app/                    # Expo Router screens — see §4.1
├── components/             # Shared React Native components — see §4.2
├── lib/                    # API client + utilities — see §4.3
├── store/                  # Zustand state — see §4.4
├── constants/              # Design tokens — see §4.5
├── supabase/
│   ├── sql/                # 90 hand-run SQL files — see §5.1-5.2 (NOT numbered migrations)
│   └── functions/          # 7 Deno Edge Functions — see §5.3
├── database/               # ORIGINAL schema only — stale, see §5.1
├── assets/                 # Images, fonts, sounds
├── *.md (repo root)        # Extensive prior audit/review docs — see §9
├── *.md (question content) # "Dark Humor Questions.md" etc. — source-of-truth
│                            # authoring files for question content batches,
│                            # processed into supabase/sql/new_questions_*.sql
├── app.json / eas.json     # Expo/EAS build config
└── package.json
```

Two directories worth flagging as **not part of the product**: `Claude outputs/` (untracked, leftover files from prior assistant sessions — `recoveryLink.ts`, `TutorialOverlay.tsx` duplicates; the real versions are `lib/recoveryLink.ts` and `components/TutorialOverlay.tsx`) and `dist/` (a build output directory, gitignored).

---

## 4. Client Architecture

### 4.1 Routing structure (`app/`)

Expo Router, file-based. There is **no `(auth)` route group** — auth (login/signup/email-confirm/forgot-password) is not a separate screen, it's a `Phase` state machine (`"loading"|"auth"|"confirm"|"forgotPassword"|"forgotSent"|"profile"`) embedded directly in `app/(tabs)/profile.tsx`. The app is guest-first: onboarding never forces a login, and most read/browse actions work without an account. **This directly contradicts `README.md`'s file tree** (which describes an `app/(auth)/sign-in.tsx` + `sign-up.tsx`) — take the code, not the README, as ground truth.

**Root layout — `app/_layout.tsx`:** wraps everything in `SafeAreaProvider` + a top-level `<Stack>` + an always-mounted `<TutorialOverlay />` sibling, inside a dependency-free class-based `ErrorBoundary` (deliberately has no theme/store imports, so it still renders a raw crash screen even if *those* are what's broken). Responsibilities: registers the global notification handler and audio mode once at module scope before any screen mounts; calls `calibrateServerClock()` once at startup (device-vs-server clock skew fix for game timers); listens for password-reset deep links app-wide via `Linking`, caching them in `lib/recoveryLink.ts` so a warm-start arrival isn't lost before `reset-password.tsx` mounts; keeps `useAuthStore.user` in sync with the real Supabase session via `getSession()` + `onAuthStateChange`, reseeding `useProgressStore` (xp/level/streak) from the DB every time a session resolves (Supabase is the single source of truth; the Zustand stores are just a mirror); does a one-shot cold-start redirect to `/onboarding` if the `AsyncStorage` onboarded flag isn't set (skipped if the app opened straight into `/reset-password` via deep link). Uses `useNavigationContainerRef()` instead of `useRootNavigationState()` for readiness — the latter causes an **unbounded render loop specifically when called in the root layout** (confirmed against `node_modules` source + upstream `expo-router` issue #36121, fixed only in a version this app isn't on) — silent infinite loop on native, a thrown "Maximum update depth exceeded" on web.

**Tab layout — `app/(tabs)/_layout.tsx`:** 4 visible tabs plus a conditionally-hidden 5th:

| Tab (file) | Icon | Notes |
|---|---|---|
| `play/party` | game-controller | **Default landing tab** (`initialRouteName`) |
| `index` (Heute) | globe | Daily question hub |
| `feed` | albums | Social feed |
| `profile` | person-circle | Also the auth screen when logged out |
| `admin/index` | shield-checkmark | Only visible when `user.isAdmin === true`; `href: null` otherwise (dropped from the bar entirely, not just hidden) |

7 more routes (`play/solo`, `play/fanstage`, `play/starduell`, `play/couple`, `play/whosaidit`, `play/impostor`, `play/guessme`) are registered under `(tabs)` (so they share its screen options) but are `href: null` — reachable only via `router.push()`, never shown as tabs. Tab bar icons are real `Ionicons`, deliberately not emoji (emoji glyphs ignore RN's `color` style, which broke active-tab tinting when tried).

**`(tabs)` root screens:**

| File | Lines | Purpose |
|---|---|---|
| `index.tsx` (Heute) | 3628 | Core game loop, biggest screen in the app. Full walkthrough in §6. |
| `feed.tsx` | 370 | Follows-only social feed of other players' answers. Reaction bar + comment section + report per entry, unread-notification bell badge, block-list/hidden-id filtering client-side. |
| `profile.tsx` | 1116 | **Dual-purpose.** Signed-out → full auth UI (the `Phase` state machine above). Signed-in → profile screen (avatar upload, bio, stats, companion XP ring, "Sammlung" tile row → Companion Showcase/Badges/Leaderboard, settings entry point). |
| `admin/index.tsx` | 2566 | Admin panel, gated at the tab layer and re-checked server-side in every RPC. Full walkthrough in §6. |

**`(tabs)/play/*` game modes:**

| File | Lines | Real backend? | Notes |
|---|---|---|---|
| `solo.tsx` | 901 | Yes | Single-player, self-picked style, random questions, `style→answering→voting→results`. No `useGameStore`/`useRoomStore` — fully local. |
| `fanstage.tsx` | 531 | **No — dead/orphaned.** | Zero calls into `lib/supabase.ts`, hardcoded "influencer" object, fake local voting. Confirmed unreachable from any navigation in the app (only reachable by typing the URL/deep link directly). This is the README's never-built "TikTok live event mode." |
| `starduell.tsx` | 456 | **No — mock, currently unreachable.** | Zero Supabase calls. Its only entry point, `index.tsx`'s `LiveBanner` (`router.push("/(tabs)/play/starduell")`, gated behind a hard-coded `isLiveEventActive = false`), was removed in Block 2B. |
| `party.tsx` | 2702 | Yes | Biggest file in the app. Double duty: (1) the mode/arena selection hub (links to Couple/Whosaidit/Impostor/Guessme, hosts Time Capsule/Category Journey cards); (2) the actual "Crew"/"Big Party" real-time room game (`entry→lobby→answering→voting→scoreboard`). |
| `couple.tsx` | 1419 | Yes | Private 2-person room, `mode='couple'`. No voting/winner — both answer, stay hidden until both submit (client-side gate only, not server-enforced), then side-by-side reveal with an optional "😍 Das trifft es" tap. |
| `whosaidit.tsx` | 1179 | Yes | `answering→guessing→reveal`. Reuses `answers.submit` unchanged; guessing/reveal are new RPCs. |
| `impostor.tsx` | 1266 | Yes | `answering→accusing→reveal`. Each player gets their own question variant (`rooms.question_id` stays null for the whole room). |
| `guessme.tsx` | 1440 | Yes | `answering→predicting→judging→reveal`. Unlike Impostor, reuses one shared `rooms.question_id` — what varies per round is *who* answers it. |

**A confirmed landmine, re-verified against current source, not just inherited from an old audit:** `handleCopyCode` is byte-identical across all 5 real mode screens (party/couple/whosaidit/impostor/guessme). `handleShareInvite` and the lobby JSX block are near-identical too. `useGameStore`/`useRoomStore` adoption is genuinely split: `party.tsx`/`couple.tsx`/`whosaidit.tsx` use both stores; `impostor.tsx`/`guessme.tsx` use **only** `useRoomStore`; `solo.tsx` uses neither. A new mode screen copying `impostor.tsx` as a template would silently continue that split rather than converge on one pattern.

**Other top-level routes:** `onboarding.tsx` (3 intro cards + a language-picker page, then straight into `(tabs)` — never routes to an auth screen), `leaderboard.tsx` (🌍 Global / 👥 Freunde tabs), `followers.tsx`, `notifications.tsx` (in-app notification center; marks all read on mount but keeps the *initial* snapshot so items don't visually flip mid-scroll), `search.tsx`, `settings.tsx`, `reset-password.tsx` (manually parses the URL fragment since Supabase's `detectSessionInUrl` is web-only; handles both cold- and warm-start arrival), `submit-question.tsx`, `answer/[id].tsx` (exists purely so a comment/reaction notification tap has somewhere to land, since Feed is follows-only), `question/[id].tsx` (all-answers view for one question, from `WeeklyArchive`), `player/[id].tsx` (public profile view). No deep-linking scheme beyond password reset.

### 4.2 `components/` inventory (20 files, no subdirectories)

- **Companion system:** `Companion.tsx` (character art renderer, native-driver-only animation), `CompanionShowcase.tsx` (2×2 collection modal), `CompanionXPRing.tsx` (compact portrait + progress arc on Profile), `BadgesShowcase.tsx` (journey badges — a separate system from companions).
- **Sharing** (pure-presentational, off-screen-rendered via `react-native-view-shot` + `lib/share.ts`): `ShareCard.tsx` (answer/winner/result variants), `DailySummaryShareCard.tsx` ("share all 3" end-of-day card), `CoupleCompatibilityShareCard.tsx`.
- **Reactions/comments/moderation** (shared across Heute/Feed/detail screens — deliberately *not* mounted in Party/Couple, "gameplay-focused"): `ReactionBar.tsx` (fixed emoji set, one per user per answer, switching swaps it; guest taps trigger the signup nudge instead of a doomed RPC call), `CommentSection.tsx`, `ReportModal.tsx` (repeat reports are a silent server-side no-op).
- **Tutorial:** `TutorialOverlay.tsx` (5-slide first-login overlay, self-gating — reads AsyncStorage + auth store itself, mounted as a root-layout sibling with zero props).
- **"Mehr entdecken" discovery features on Heute:** `WeeklyArchive.tsx`, `TimeCapsuleCard.tsx`, `JourneyCard.tsx`, `SubmitQuestionTile.tsx`/`SubmitQuestionPrompt.tsx` (two entry points into the same submission flow, deliberately not sharing a hook).
- **Generic/shared UI:** `Avatar.tsx` (rewrites Storage URLs to a pre-sized variant), `ComboBadge.tsx`, `SectionHeaderLine.tsx`, `QuestionAttribution.tsx` (the "💡 von @username" credit line).

### 4.3 `lib/` inventory

**`lib/supabase.ts` (2810 lines) — 18 exported namespaces**, the sole boundary to Supabase (no screen calls `.from()`/`.rpc()` directly):

| Namespace | Representative methods |
|---|---|
| `auth` | `signUp`, `signIn`, `signOut`, password reset, `getUser`, `awardXP`, `recordAnswerStats`, `resetWinStreak`, `getPublicProfile`, `updateProfile`, `uploadAvatar`, `deleteAccount` |
| `users` | `block`, `getBlockedIds` |
| `questions` | `getById`, `getDaily`, `getByTier`, `getRandom`, `getAnswerOfTheDay`, `getFeaturedCommentToday`, `getWeeklyArchive` |
| `answers` | `submit`, `getById`, `getForQuestion`, `getOwnForQuestion`, `getRecent`, `getPublicForUser`, `getOwnHistory`, `getStyleCounts`, `vote` (legacy, Party still uses it), `claimReactionWin` |
| `rooms` | `create`, `join`, `getModeByCode`, `getParticipants`, `startGame`, `subscribeToRoom`, `closeRound`, `advanceRound`, `skipQuestion`, `endRoom`, plus every mode-specific RPC (Couple/Whosaidit/Impostor/Guessme) bolted on here — the client mirror of `room-actions`'s growing action surface |
| `stats` | `getToday`, `getTodayReactionStats`, `recordStyle` |
| `social` | follow/unfollow, `getFeed`, both leaderboards, `searchUsers` |
| `admin` | Full question CRUD, daily-slot management, user stats, password reset, reports queue, `getAdminStats`/`getRecentSignups` |
| `pushTokens`, `pushRegistrationLog`, `engagement`, `reactions`, `reports`, `comments`, `notifications`, `submissions`, `timeCapsule`, `journeys` | One namespace each, self-explanatory from name |

**`(supabase as any)` casts — 12 current occurrences, all inside `admin`** (grew from 6 at the last audit): question CRUD (`question_type` column — now actually present in generated types, but these call sites weren't revisited when it landed), `getAdminStats`/`getRecentSignups`/`getRecentPushRegistrationLog` (RPCs added after the last types regeneration), `admin_update_question`'s shape, `hostForceJudgePredictions`, `pushRegistrationLog.record`. Root cause every time is the same: nothing enforces that `lib/database.types.ts` matches what's actually applied to the DB. **Current gap as of this session: `is_new`** (added to `questions` by `new_questions_priority.sql`) has zero occurrences in `database.types.ts` — not regenerated since.

**Every other `lib/` file:**

| File | Purpose |
|---|---|
| `database.types.ts` (2604 ln) | Generated Supabase types — real, not a stub, but drifts around admin RPCs and brand-new columns (above). |
| `i18n.ts` (3959 ln) | One `Translations` interface + a `translations` object with full DE/AR/EN copies (~950 lines each). No JSON, no lazy-loading, no pluralization library — plurals are hand-written functions. |
| `notifications.ts` (345 ln) | Two independent mechanisms: a local daily 19:00 reminder re-decided on every app open (zero server involvement), and push-token registration for a future server-side send. |
| `arenas.ts` (98 ln) | Category/topic filter list for random-question pools; `id` must match `questions.category` exactly except a client-only `"mixed"` sentinel. |
| `useAccentColor.ts` (79 ln) | Style-driven color interpolation, deliberately kept separate from native-driver animation to avoid the crash class mentioned in §8. |
| `sound.ts` (75 ln) | One-shot SFX, no-op on web, gated by `useSoundStore`. |
| `couple.ts` (71 ln) | Couple-mode level progression, derived from `rooms.round_number` — **intentionally duplicated** in `room-actions` (Deno/Expo boundary), same pattern as the XP-curve duplication elsewhere. |
| `signupNudge.ts` (53 ln) | Once-per-session "create an account" prompt on a guest's first gated action (answer/react/comment/follow/report). |
| `share.ts` (51 ln) | Shared `captureAndShare()` — `ViewShot` capture → `expo-sharing`. |
| `alert.ts` (49 ln) | `showAlert`/`confirmAlert` wrapping `Alert.alert` — required because **`react-native-web`'s `Alert.alert` is a total no-op** (its source is an empty static method); without this, confirm-dialog callbacks, including destructive actions, silently never fire on web. |
| `leveling.ts` (35 ln) | Level↔XP curve. |
| `follow.ts` (40 ln) | Shared follow/unfollow toggle; gates on auth before any optimistic UI update. |
| `haptics.ts` (27 ln) | Wraps `expo-haptics` (throws on web without this wrapper). |
| `ranks.ts` (25 ln) | Level→rank-tier mapping, independent of companion type. |
| `deepLinks.ts` / `recoveryLink.ts` | Password-reset redirect URL + warm-start race fix, respectively. |
| `rtl.ts` (5 ln) | `flexRow(isRTL)` → `{flexDirection: "row"\|"row-reverse"}`. |
| `legal.ts` (5 ln) | Privacy policy / ToS URL constants. |

### 4.4 `store/` — state management (Zustand, single file, 709 lines)

7 stores, 5 persisted to AsyncStorage, 2 in-memory-only:

| Store | Persisted? | Purpose |
|---|---|---|
| `useAuthStore` | Yes | `user`, `answerHistory`, `answeredQuestionIds` (blocks re-answering across restarts), `pendingAnswerDraft` (a guest's typed-but-unsent answer, held across the signup prompt). |
| `useGameStore` | No | Ephemeral per-round state: `currentQuestion`, `myAnswer`, `answers`, vote state, `phase`, `timeLeft`. |
| `useLangStore` | Yes | Just `lang`, default `"EN"`. |
| `useProgressStore` | Yes | `xp`/`level`/`streakDays`/`totalAnswers`/`winStreak`, plus one-shot signals `pendingEvolution`/`pendingWin` (consumed-then-cleared by whichever screen reacts to them). |
| `useRoomStore` | No | `room`, `participants`, `channel` (live Realtime channel), `isHost`, `hostToken` (guest-host credential — doesn't survive a restart, by design). |
| `useNotificationStore` | Yes | Toggle state + `scheduledReminderId` for *targeted* cancellation — **never** `cancelAllScheduledNotificationsAsync`, which would also wipe the unrelated Cliffhanger midnight reminder. |
| `useSoundStore` | Yes | Just `soundEffectsEnabled`, default `true`. |

Store adoption split confirmed directly (not inherited from an old audit): `party.tsx`/`couple.tsx`/`whosaidit.tsx` use both `useGameStore` and `useRoomStore`; `impostor.tsx`/`guessme.tsx` use only `useRoomStore`; `solo.tsx` uses neither.

### 4.5 `constants/design.ts` (286 lines, sole file in `constants/`)

`StyleKey = "funny"|"honest"|"brave"|"empathy"` and `StyleColors` (gold/teal/purple/red) are the canonical style→color mapping used everywhere. `Colors` is a 2026-08 "purple theme" rewrite (dark purple gradient background, never flat gray/black; a hard rule that gold/teal fills pair with dark text via a `textOn()` helper, everything else with white). `CoupleColors`, `PartyModeColors` (7 hues), `CategoryColors` (10 hues) exist so adjacent selection cards never collide visually. Plus `Spacing`, `Typography`, `BorderRadius`, `Shadow`. Everything `as const`; no hardcoded hex is supposed to exist outside this file.

### 4.6 i18n / RTL

Translation source is `lib/i18n.ts` — one statically-typed object, no external JSON. Switching is instant, no restart needed: `useLangStore` holds a single `lang` value, and every screen does `const t = translations[lang]` directly.

**RTL is handled entirely manually, not via React Native's native RTL flip** — `I18nManager` is used nowhere in the codebase (confirmed by repo-wide search). Every screen computes `isRtl = lang === "AR"` locally and threads it through `flexRow(isRtl)` for row layouts and ad hoc `isRtl && styles.rtl` overrides for text. Deliberate tradeoff: avoids a jarring reload when switching to Arabic mid-session, but means **every new screen/component must remember to do this by hand** — nothing catches a forgotten `flexRow`/`rtl` style at build time.

### 4.7 Auth Flow Summary

Putting §4.1's routing facts together: a fresh install lands in `(tabs)` with no account after onboarding; sign-in/sign-up is a `Phase` state machine inside `profile.tsx`, not a separate screen; session state is synced centrally in `app/_layout.tsx`, independent of which tab mounts first; password reset is a real deep link with an explicit warm-start race fix. **Guest participation is real and load-bearing in multiplayer** — room-based modes (Party/Couple) support guest participants with no `user_id`, which is exactly why the RLS residual gap in §5.6 exists (`auth.uid()` is null for a guest, so no RLS policy can scope a guest to only their own room).

---

## 5. Backend Architecture (Supabase: SQL + Edge Functions)

### 5.1 Core schema

The baseline schema (`database/schema.sql`, day-1) defines 10 tables and 6 enums; 90 additional files in `supabase/sql/` (not numbered migrations — additive, idempotent scripts meant to run in a specific order, frequently `DROP`/`CREATE OR REPLACE`-ing functions defined in earlier files) have since added ~19 more tables, one new enum, and dozens of columns. There is no migration runner wired up — everything is run by hand in the Supabase SQL editor (explicitly noted in several file headers, e.g. `users_public_read_policy.sql`).

**Original 10 tables** (`database/schema.sql`): `users`, `level_thresholds`, `questions`, `rooms`, `room_participants`, `answers`, `votes`, `daily_stats`, `achievements`/`user_achievements`, `reports`.

**Original 6 enums**: `question_tier` ('junior'/'standard'/'adult'), `answer_style` ('funny'/'honest'/'brave'/'empathy'), `game_mode` ('solo'/'party'/'duel'/'live_event' — 'duel' later removed from product, 'live_event' never shipped; 'couple', 'whosaidit', 'impostor', 'guessme' added later via `alter type ... add value`), `subscription_tier`, `language_code`, `report_reason` (later remapped: 'hate'→'offensive', 'nsfw'→'inappropriate').

**Added later, one new enum**: `question_type` (`question_types.sql`) — 10 values: `hypothetical, confession, memory, dilemma, hot_take, prediction, persuade, superlative, judgment, perspective`. Drives daily-slot-group assignment (§7.2).

**Tables added since day 1** (grouped by owning feature — detail in §5.2-§5.6): `admin_flags`; `journeys`/`journey_questions`/`journey_progress`/`journey_answers`/`user_badges`; `comments`/`comment_reports`/`blocked_users`/`banned_words`; `couple_agreements`/`couple_loves`; `daily_question_log`; `follows`; `guessme_rounds`/`guessme_predictions`; `notifications`; `room_host_tokens`; `xp_events`; `question_pairs`/`impostor_rounds`/`impostor_votes`; `push_registration_log`; `push_tokens`; `question_submissions`; `reactions`; `request_counts`; `time_capsule_questions`/`time_capsule_entries`; `answer_guesses`.

**Key business-logic columns worth knowing**: `questions.question_type`, `.is_daily`/`.daily_slot`/`.daily_date`/`.source`/`.is_new` (daily rotation — §7.2), `.category` (drives content-pool filtering everywhere — `'couple_%'` and `'impostor%'` prefixes are *excluded* from every general random-pick path, not a real taxonomy), `.sub_level` (couple mode only), `.submitted_by_user_id`/`.show_author` (community submissions); `rooms.phase` (a growing check-constraint enum, currently `lobby, playing, scoring, tie_pending, sudden_death, guessing, accusing, predicting, judging, ended` — each new party mode has added its own phase values to this same constraint), `.category` (Arena filter), `.mode` (the `game_mode` value); `answers.room_id` (null = Feed-eligible; non-null = scoped to a room's RLS); `users.xp`/`.level`/`.win_streak`.

### 5.2 Feature-grouped inventory of `supabase/sql/*.sql`

- **Schema/admin setup**: `admin_setup.sql` (`admin_flags` table + `is_admin()` + `delete_question`/`admin_delete_user_answers`/`admin_reset_daily_answers`), `admin_update_question.sql`, `admin_stats.sql` (`get_admin_stats`/`get_recent_signups`), `users_public_read_policy.sql`.
- **Question content & typing**: `question_types.sql`/`question_types_content.sql`/`question_types_v2_enum.sql`/`question_types_v2_content.sql`/`question_types_v2_fix.sql`, `personal_questions_expansion.sql`, `hardcoded_questions_seed.sql`, `debate_questions_seed.sql`, `new_questions_batch.sql`/`new_questions_priority.sql` (§7.2/§7.3), `question_review_flag.sql`, `question_attribution_display.sql`/`question_attribution_fk_fix.sql`, `questions_updated_at_and_display_number.sql`, `submission_flexible_language.sql`, `get_random_question_overload_fix.sql`, `random_question_rpc.sql` (`get_random_question`, the shared random-pick RPC every mode calls).
- **Daily rotation**: `daily_slots.sql`, `daily_confirm.sql`, `daily_fallback.sql`, `daily_slot_groups.sql`, `daily_cron.sql`, `daily_answers_require_account.sql`, `daily_stats_fix.sql`, `admin_daily_question.sql` (legacy, superseded — see §7.2).
- **Party/room core**: `party_rooms.sql` (base `rooms`/`room_participants` policy shape, `rooms_read_public`), `party_guest_hosts.sql` (`room_host_tokens` — lets a guest "own" a room they created without an account), `party_room_sizes.sql`, `party_round_advance_sync.sql`, `party_skip_question.sql`, `room_join_routing.sql`, `room_force_end.sql`, `room_participants_unique_fix.sql`, `close_round_reentry_fix.sql`, `multiplayer_stall_hardening.sql`, `combo_system.sql` (win-streak XP multiplier), `sudden_death.sql`/`remove_sudden_death.sql` (added then removed), `vote_count_fix.sql`/`vote_requires_answer.sql`/`vote_round_integrity_fix.sql`/`guest_votes_fix.sql`/`guest_answers_fix.sql`.
- **Couple mode**: `couple_mode_enum.sql`, `couple_mode.sql` (original heart-tap mechanic — dead code, left in place), `couple_agreements.sql` (current agree/disagree + compatibility-score mechanic), `couple_sublevels.sql`, `couple_new_questions.sql`.
- **Whosaidit mode**: `whosaidit_mode_enum.sql`, `whosaidit_mode.sql`.
- **Impostor mode**: `impostor_mode_enum.sql`, `impostor_mode.sql`, `impostor_pairs.sql`/`impostor_pairs_fix2.sql`/`impostor_pairs_revision.sql` (20 curated question-pair seed content).
- **Guessme mode**: `guessme_mode_enum.sql`, `guessme_mode.sql`.
- **Social**: `follows_table.sql`, `comments.sql` (comments + profanity filter + rate limit + reports + blocking), `reactions.sql` (emoji reactions + "Antwort des Tages"), `highlight_comment.sql` ("Kommentar des Tages"), `notifications.sql`, `notify_engagement.sql`.
- **XP/leaderboard/level**: `award_xp_event_consolidated.sql`, `combo_system.sql`, `security_fix_xp_votes.sql`, `leaderboard.sql`, `record_answer_stats_rpc.sql`.
- **Notifications/push**: `push_tokens.sql`, `push_registration_log.sql`.
- **Moderation/reports/rate-limiting**: `rate_limit.sql`, `reports.sql`, `self_vote_guard.sql`, `feed_fix.sql`, `feed_optimization.sql`.
- **Account/auth**: `account_deletion_fk_hardening.sql`, `avatars_storage.sql`.
- **Misc features**: `time_capsule.sql`, `weekly_archive.sql`, `category_journeys.sql`, `arena_categories.sql`, `question_submissions.sql`, `profile_bio.sql`.
- **Security tightening**: `rls_answer_visibility.sql` (§5.6).

### 5.3 Party mode mechanics

**`room-actions` (Edge Function)** is the single state-machine driver for every room-based mode: one endpoint, an `action` field switched on `create_room, join_room, start_game, advance_round, close_answering, close_impostor_answering, close_guessme_answering, close_guessme_predicting, host_force_close_guessme_predicting, host_force_skip_guessme_round, skip_question, end_room, close_round`. Runs under `SUPABASE_SERVICE_ROLE_KEY` (bypasses RLS), does its own authorization (host checks, atomic phase-claim, participant checks) rather than relying on RLS for room mutation.

**Couple mode**: 2-player only. Question pool is `category like 'couple_%'` across 8 tiers (`sub_level` × category, 3 questions/tier), advancing automatically by round number. Each round: both partners answer, then each independently taps agree/disagree (`couple_agreements`, one row per user per round). `couple_agreement_bonus` RPC awards a flat +5 XP once *both* partners agree on the same round. End of game shows an aggregated compatibility score.

**Whosaidit ("Wer hat das gesagt?")**: phase machine `lobby → playing → guessing → scoring → (playing next round | ended)`. In `guessing`, every player submits (`submit_guesses`) a guess of who wrote each anonymous answer; `close_guessing_round` tallies +10 XP per correct attribution and +5 XP to an author for each wrong guess against them, via a shared `_apply_xp_award(user, amount)` helper (needed here because `award_xp_event` is hardcoded to credit `auth.uid()` only). Guests cannot join (no stable identity for guessing/being guessed). Min 3 players enforced at `start_game`.

**Impostor ("Der Hochstapler")**: phase machine `lobby → playing → accusing → scoring → (playing | ended)`. Uses curated `question_pairs` (variant A/B of the same question): one random participant per round secretly gets variant B via `start_impostor_round` (service_role-only, so not even the host can learn who the impostor is by calling it); everyone else gets variant A via `get_my_question`. `get_round_answers` resolves everyone's answers with author names attached since two question_ids exist per round; everyone votes via `submit_impostor_vote`. `close_impostor_round` scores: +10 XP per correct accuser, +15 XP to the impostor if undetected, +0 if caught. `question_pairs`/`impostor_rounds` are RLS-gated to "readable only once phase is 'scoring' or 'ended'" specifically so the impostor's identity can't be read off the row before reveal. Guests blocked; min 4 / max 8 players.

**Guessme ("Errate meine Antwort")**: phase machine `lobby → playing → predicting → judging → scoring → (playing next round, new target | ended)`. One rotating target (round 1 = host; round N≥2 = next participant by `joined_at`) answers privately; everyone else submits a prediction (`submit_prediction`); the target judges each prediction hit/miss (`judge_predictions`, target-only). Scoring: +10 XP per correct predictor, +3 XP to the target per correct prediction received. This mode's file header documented a real, self-diagnosed RLS gap — closed by a later file, see §5.6.

**No "untested" caveat survives anywhere in current source** — the min-player-count guards mentioned in each mode's original commit message are implemented as real checks in `start_game` today.

### 5.4 XP / Leveling / Leaderboard

`award_xp_event(event_type, p_answer_id default null)` has been redefined across 6 files over the project's history; the current, live version is in `reaction_companion_migration.sql` (most recently touched to add a `reaction_received` branch — see §7.1). Standard branches: `'answer'` = +10 XP, `'vote'` = +25 XP (requires a real matching `votes` row), `'win'` = 100 XP × combo multiplier (win_streak ≥3 → 2.0x, ≥2 → 1.5x, else 1.0x), `'archive_answer'` = +5 XP. Level is derived from the highest `level_thresholds.xp_required <= new_xp`. Every award also inserts into `xp_events` (append-only log; both leaderboards currently rank by `users.xp` directly, not a windowed sum of this log).

**Party mode's XP is NOT awarded through `award_xp_event`** — `room-actions`'s `close_round` writes `users.xp`/`.level` directly (already running under service role) and separately inserts its own `xp_events` row. Two more one-off award paths duplicate the xp/level/xp_events tail rather than extending `award_xp_event`: `couple_agreement_bonus` and `_apply_xp_award` (shared by whosaidit/impostor/guessme) — because `award_xp_event`'s signature can't safely be widened to accept an arbitrary target user without reopening the exact hole `security_fix_xp_votes.sql` closed (arbitrary XP to an arbitrary user).

**Leaderboards** (`leaderboard.sql`): `get_friends_leaderboard(p_user_id)` (caller's followed users + self; `p_user_id` must equal `auth.uid()`), `get_global_leaderboard(p_limit=100)` (top N worldwide, no materialized rank — full sort every call, flagged in-file as a future scale concern), `get_my_global_rank()`. Both return `dominant_style`/`dominant_style_count` so the client can show that player's companion.

### 5.5 Social features

**Reactions** (`reactions.sql`, narrowed by `reaction_companion_migration.sql`): `toggle_reaction(answer_id, emoji)` — insert/switch/remove, one per (user, answer), self-reaction blocked. Emoji set is now exactly `😂 🔥 💯 🤝` (was `😂 🔥 💯 🥺 👏`), mapped 1:1 to companion styles (§7.1). Also defines "Antwort des Tages" (yesterday's most-reacted daily answer, featured today); `highlight_comment.sql` adds the parallel "Kommentar des Tages" (`get_featured_comment_today`).

**Comments** (`comments.sql`): three safety layers — `check_comment_text` against a `banned_words` table (rejects before write), rate limiting (20/hour/user, same helper room-actions uses), and `comment_reports` with an auto-hide trigger at 3 reports. `blocked_users` also hides a blocked user's answers from Heute/Party voting and Feed.

**Follows** (`follows_table.sql`): directed follow graph, self-follow blocked, unique pair. Backs Feed and the friends leaderboard.

**Notifications** (`notifications.sql` + `notify_engagement.sql`/`notify-engagement` function): in-app bell plus a fire-and-forget push after comment/reaction/follow — a push failure never blocks the underlying action. Text is localized to the *recipient's* language, not the actor's.

### 5.6 Moderation, rate-limiting, reports, security

`rate_limit.sql`'s `check_and_increment_rate_limit` is a single atomic upsert, `service_role`-only (callers pass an explicit `p_user_id` — room-actions calls it on behalf of whichever user/guest is acting). `reports.sql` reused a table that existed in the original schema but was fully unwired (RLS on, zero policies) and added the actual moderation queue + auto-hide-at-3-reports. `self_vote_guard.sql` is a `BEFORE INSERT` trigger backstopping the client-side "hide the vote button on your own answer" UI.

**Security model**: `is_admin()` (`admin_setup.sql`) is the single source of truth for admin checks, backed by a *separate* `admin_flags` table (deliberately not an `is_admin` column on `users`, since Postgres RLS can't do column-level restriction and a column would be readable through `users`' public-read policy). Nearly every privileged RPC starts with `if not public.is_admin() then raise exception`. `SECURITY DEFINER` is pervasive for cross-RLS-boundary functions, paired by convention with `set search_path = public, pg_temp` and an explicit `revoke all from public` + narrow `grant`.

**The RLS gap flagged in `ARCHITECTURE_AUDIT_DELTA.md`: confirmed closed.** `guessme_mode.sql`'s own header documented that `public.answers` and `public.rooms` both carried an unconditional `using (true)` SELECT policy. **This was closed by `rls_answer_visibility.sql`**: a new `is_room_participant(room_id)` SECURITY DEFINER helper now gates `answers` (room-scoped rows only — `room_id is null` rows stay public for Feed/profile/archive), `rooms` (participant-only, no public branch), and `room_participants`. One deliberately accepted **residual gap, documented in-file**: Party rooms with at least one guest participant remain readable by *any* anonymous caller, not just that room's own guest (RLS has no way to verify "this anonymous caller is that specific guest"). Judged low-severity since Party answers become visible to the whole room once voting opens anyway. Couple/whosaidit/impostor/guessme reject guest joins outright server-side, so none of them carry this residual exposure.

### 5.7 Edge Functions (`supabase/functions/*`)

| Function | Trigger | Auth | Status |
|---|---|---|---|
| `room-actions` | Client call (every room-mode screen) | Service role internally; own host/phase/participant checks | **Live**, core |
| `moderate-answer` | Non-blocking client fetch after `answers.submit` | Service role | **Live** — banned-word fast path, then Claude Haiku for borderline content; fails open (auto-approve + flag) on API error |
| `delete-account` | Client call from account settings | JWT-verified caller, always deletes only their own id | **Live** |
| `admin-reset-password` | Admin panel | Service role, `is_admin` re-checked via direct `admin_flags` query | **Live** |
| `notify-admin-submission` | After a community question submission | Service role | **Live** |
| `notify-engagement` | After comment/reaction/follow succeeds | Service role, JWT-verified actor | **Live** |
| `generate-questions` | Cron (per its own comment) | Bearer `CRON_SECRET` | **Dead/legacy** — see §2, references a non-existent model, predates the daily-slot system, nothing calls it |

### 5.8 Account deletion & data lifecycle

`delete-account` runs under service role, always targets the caller's own id. Two categories, enforced at the FK level:
- **Survives, anonymized** (`ON DELETE SET NULL`): `answers`, `votes`, `rooms`/`room_participants`, `guessme_rounds`/`impostor_rounds`, `reports`/`comment_reports`, `questions.submitted_by_user_id`. Other users' votes/comments/reactions hang off these rows.
- **Deleted entirely** (`ON DELETE CASCADE` + explicit deletes as belt-and-suspenders): `comments`, `user_achievements`, `xp_events`, `user_badges`, `time_capsule_entries`, `journey_progress`/`journey_answers`, `follows`, `notifications`, `push_tokens`/`push_registration_log`.
- The avatar Storage object is deleted explicitly first (no FK/cascade mechanism covers Storage).
- A documented prior bug: the function used to hard-delete "survives anonymized" rows *before* calling `deleteUser()`, overriding the anonymize decision every time. Fixed by removing those manual deletes and trusting the FK cascade instead.

---

## 6. Product Walkthrough — The Player & Admin Experience

### 6.1 First launch / onboarding

Onboarding (`app/onboarding.tsx`) is purely a language-and-vibe intro, **not** an account flow: a full-bleed hero image pans as you swipe, 3 intro cards, then a language picker (Deutsch/العربية/English). Picking a language sets the onboarded flag and routes straight into `(tabs)` **as a guest** — no login required. A real account is only created later, whenever the player first opens the Profile tab and taps Sign Up.

Once a real session exists, `TutorialOverlay` (mounted as a root-layout sibling) shows a 5-slide swipeable tutorial exactly once per device, gated on both a logged-in user *and* an AsyncStorage "seen it" flag. Guests never see it; it fires the first time after their first real login. Slide order flips for RTL.

### 6.2 Home / Heute (daily) — full walkthrough of `app/(tabs)/index.tsx`

Top to bottom: wordmark + streak flame + language pill → per-question progress bar (up to 3 segments) → conditional LIVE banner → an animated slogan/divider → then one of three states: "coming soon" (no daily question configured yet), a "done for today" card + Cliffhanger teaser (if the player skipped the last question — deliberately shows no results, since skipping means they never saw those answers), or the normal question card (companion peeking over its corner, question-type emoji badge, community-attribution if applicable).

A "World Pulse Teaser" FOMO strip ("X people already answered today") shows while answering. The answer timer starts on the *first keystroke*, not on card mount — 55 seconds, with escalating urgency animation as it runs low. Answering phase: an 80-char input, Submit, a "👀 peek at other answers" option, and Skip (max 1/day, stays visible-but-grayed after use rather than disappearing, so later questions don't look like skipping was never an option).

Results phase: XP-gained badge, share button, the single best (most-reacted) answer card with full comment thread, a "near miss" badge if within 1-3 reactions of the top, every answer ranked with a reaction-share bar, the World Emotion Bar (aggregate reaction mix), then either "next question" or, once all 3 are cleared, a "done for today" card + "share all 3" button. After that: the Cliffhanger teaser for tomorrow and a question-submission prompt.

Community section: "Antwort des Tages" (yesterday's single top-voted answer, own gradient card + reaction bar) and, beneath it when one exists, "💬 Kommentar des Tages" (the most recent comment on that featured answer). Then the Weekly Archive (`WeeklyArchive.tsx`) — a horizontal 7-day strip; tapping an unanswered day opens a single-step catch-up modal (style+text together, no timer) that awards **half** normal XP via a dedicated `archive_answer` event and explicitly does **not** touch the player's streak — a deliberate anti-cheese design so skipping today can't be laundered by backfilling later. Then a profile banner, a compact companion progress row (opens `CompanionShowcase`), and a "💡 Frage vorschlagen" row at the bottom.

**Stale-comment finding:** `components/TimeCapsuleCard.tsx`/`JourneyCard.tsx` still have header comments claiming they live "on the Heute screen" — they were actually relocated to the Party tab's entry screen in a later change (§6.4); the comments weren't updated when the code moved.

Also on this screen: a one-time "enable notifications?" modal fires right after the player's very first answer ever (not every day), and a "💔 streak broken" modal appears on return after a missed day.

### 6.3 Solo mode — `app/(tabs)/play/solo.tsx`

**Finding: this mode is not connected to the backend at all.** Verified directly — no `answers.`/`questions.`/`getForQuestion`/`getDaily` call anywhere in the file. It ships a hardcoded `SEED_ANSWERS` constant (the same 5 fake opponent answers with fixed vote counts, every time, every language) and even the question text is a static translation string, not a fetched question. The style-pick → answer → vote-among-5-canned-answers → results flow still runs the old pre-reaction-driven style-picker mechanic that the rest of the app removed (§7.1). It does still update real XP/streak/combo via `useProgressStore` locally, so it's not entirely inert, but as *content* it's an offline demo rather than live gameplay. **Worth confirming with product ownership whether this is an intentional practice mode or unfinished migration debt** — nothing in the commit history explicitly says either way.

### 6.4 Party / Crew mode + sub-modes — `app/(tabs)/play/party.tsx`

The entry screen is a hero banner, a guest-nickname field if logged out, then a 2-column grid of 7 mode cards: Crew (2-8 players), Big Party (up to 100), two Couple entry points ("Erstes Kapitel" / "Tiefe Verbindung" — same mode, different starting depth), Whosaidit, Impostor, Guessme. Below a "join by code" card sits a "🧭 discover more" row — **this is where Time Capsule and Category Journeys actually live now** (see the stale-comment note in §6.2). Creating a room needs a real account; joining by code does not.

**Standard Party/Crew loop:** lobby (room code + copy/share, live player list, host-only Start) → answering (shared question, 45s server-anchored timer, host can skip once/round) → voting (answers shown anonymized as "Player N") → scoreboard, a scripted reveal (3-2-1 countdown, losers revealed worst-to-best capped at 7 cards even at 100 players, then a finale — confetti/trophy for a sole winner, a shimmer treatment for a tie). Winners can share; every player gets inline follow buttons on the scoreboard.

**Couple mode:** private 2-person room. Both answer the same question each round, text hidden client-side until both submit, then a side-by-side reveal. No vote/winner — each partner independently taps ❤️ Agree / 💔 Disagree; both-agree triggers a small celebration + XP bonus. Progression is a vertical "level path" (8 sub-levels; only the current level is named, the next shows as a locked "?"). End screen shows a compatibility percentage (rounds both agreed ÷ total) with its own shareable card.

**Whosaidit:** everyone answers anonymously, then a guessing phase where each player tries to match every answer to its author, then reveal with scoring.

**Impostor:** `rooms.question_id` is deliberately null for the whole room — each player fetches their own assigned variant, one player (the impostor) silently gets a different one without being told. Answer → accusing phase (group votes on who got the odd question) → reveal.

**Guessme:** reuses one shared question per round; what varies is *who* answers it. Everyone else predicts what the target will say before it's revealed. Answering → predicting → judging → reveal.

All three newer sub-modes are separate screens rather than phase-branches inside `party.tsx`, deliberately, per their own header comments — to avoid bolting more state onto an already ~2700-line file.

### 6.5 Category Journeys & Time Capsule

**Time Capsule:** a solo, account-only feature — write an introspective answer, it seals for 6 months; past the seal date the card glows and opening it reveals the old answer beside a prompt for a fresh one. One card visible at a time.

**Category Journeys:** thematic 8-question series worked through at the player's own pace, earning XP + a badge on completion, account-only.

### 6.6 Weekly Archive

Covered in §6.2 — a component mounted on Heute, not a separate route. Tapping into a specific archived question's card navigates to `app/question/[id].tsx` (all-answers view), distinct from `app/answer/[id].tsx` (exactly one answer, the landing spot for a comment/reaction push notification).

### 6.7 Profile screen

Handles both the auth flow (logged out: login/signup toggle, forgot-password, email-confirmation waiting screen) and the real profile (logged in): avatar with upload/crop (auto-resized to 512px) and a `CompanionXPRing` badge, display name/handle/rank title, follower/following counts, a 150-char autosaving bio, an XP/streak stat row, a "🎒 Sammlung" section (Begleiter → `CompanionShowcase`, Abzeichen → `BadgesShowcase`, Rangliste → `/leaderboard`), the player's own answer history with a working reaction bar and comment section, and a link to `/settings`.

### 6.8 Leaderboard

Two tabs, both ranked by **total lifetime XP**, not a rolling weekly figure (despite what the header label might suggest — noted in-code as a "possible future" addition): 🌍 Global (top 100, plus a separate "Dein Rang" card if outside the top 100) and 👥 Freunde (everyone followed, plus self). Each row: rank (medal top 3), avatar, username, rank title, a small live companion icon, total XP.

### 6.9 Social interactions

The 😂🔥💯🤝 reaction bar appears under every answer everywhere (Heute, Feed, Profile history, player profiles, party scoreboards); comments sit under the same answers, word-filtered and rate-limited server-side, with an inline block-user action. Follow buttons appear on scoreboards, profile pages, search results, follower/following lists. Public profiles (`app/player/[id].tsx`) show avatar/bio/level/streak/companion/follow button/comment-enabled answer history. Share captures an off-screen `ShareCard` as an image and opens the native share sheet.

**Finding: Feed's gift button is a stub.** `app/(tabs)/feed.tsx` has a 🎁 gift button on each answer that only shows a toast — no gifting logic or backend call exists behind it, verified directly.

### 6.10 Notifications

3 types exist — follow, comment, reaction — all created entirely by DB triggers, never a client insert, capped at the 30 most recent. Opening the screen marks everything read immediately but keeps showing the "was unread" highlight for already-rendered items so nothing flickers away mid-scroll. Separately, Settings drives a daily-reminder push toggle and an engagement-notification (comments/reactions on your stuff) toggle, both defaulted on server-side.

### 6.11 Admin panel — full walkthrough of `app/(tabs)/admin/index.tsx`

Five sub-tabs:
- **📊 Übersicht:** a stat-card grid (total users, new signups 24h/7d, active users 24h, answers today split daily-vs-party, active rooms + players), a recent-signups list (level + whether they've answered anything), and a **push-notification diagnostic log** — every branch of the client's push-permission flow (granted/denied/dismissed/threw/DB-write-failed/unsupported-platform) writes a row here per user/device, specifically so a real tester's silent push failure becomes visible without asking them to relay logs.
- **Fragen:** three things in one tab — **Vorschläge** (pending community submissions, tri-lingual, with Approve/Reject — approving opens a modal to confirm whether to credit the author publicly), **Tagesfragen** (the 3 daily slots, each showing tri-lingually, an "auto"-badge if `ensure_daily_questions` filled it rather than an admin, inline edit, and a "pick new for this slot" searchable browser), and **Alle Fragen** (full searchable/filterable/editable catalog list).
- **Nutzer:** search by username → a stat card (XP/level/answers/wins) with 3 actions: "Clear local" (self only), "Reset password" (fires the same recovery email as self-service, via the `admin-reset-password` Edge Function), and a red **"Delete from DB"** — a genuinely destructive action on another user's account.
- **Self:** shows the admin's own answer count, one button to wipe just their own test answers (zeroes out associated XP/stats).
- **🚩 Meldungen:** moderation queue — report reason, cumulative count, the flagged question+answer text, an optional reporter note, who reported it (or "deleted account"), Dismiss/Remove.

### 6.12 Settings screen

Deliberately slim (moved off Profile in a 2026-08 pass): language switcher, 3 toggles (daily reminder push, engagement push, sound effects — the last is local-only, the other two round-trip to the server), privacy/ToS links, Logout, Delete Account (destructive-styled confirm, cascades through `auth.deleteAccount()` then returns to onboarding). Bio editing and the daily-skip toggle are **not** here — bio lives inline on Profile, and "skip today's question" is a button on Heute itself, not a settings preference.

---

## 7. Deep-Dive Systems

These three systems were researched in full depth in prior work this session (direct source reads, not summarized from commit messages) and are documented here at that same depth.

### 7.1 Companion System

Each player has 4 possible companions, one per answer "style": **Anka** 🔥 (brave, Phoenix), **Dschinn** 😂 (funny, Djinn), **Saqr** 💯 (honest, Falcon), **Layla** 🤝 (empathy, Moon Moth). Definitions (names in DE/AR/EN, 5-stage names, 5-stage flavor stories, gradient colors) live entirely in `lib/companions.ts`.

**How the dominant style is determined:** whichever style has the most *received reactions* on the player's answers wins (`dominantStyleFromCounts`, tie-break order `funny > honest > brave > empathy`, deterministic). This is **not** based on self-picked answer style anymore — see the migration note below. Zero reactions on every style → no dominant companion → the app shows a "mystery egg" placeholder instead.

**How stage (1-5) is determined**, independently per companion (`stageForStyleCount` in `lib/companions.ts`): 0-9 reactions → stage 1, 10-24 → stage 2, 25-49 → stage 3, 50-99 → stage 4, 100+ → stage 5. A companion is "unlocked" (shows its real form instead of a lock icon) the moment its count is > 0, regardless of stage.

**When it updates:** there's no background job — every screen that shows a companion (`lib/useOwnCompanion.ts` hook, `components/CompanionShowcase.tsx`, `app/player/[id].tsx` for other players) fetches live counts from the DB (`get_style_counts` RPC) on mount/modal-open and recomputes. `useOwnCompanion.ts` falls back to local `answerHistory`-derived counts only for guests (no `user.id`) or momentarily while the DB fetch is in flight.

**The reaction-driven migration** (`supabase/sql/reaction_companion_migration.sql`, "Phase 1", later completed by commit `6725437` "Phase 2"): `get_style_counts` used to count the player's *own* answers grouped by a self-picked style field. It now counts *reactions other players left on the player's answers*, mapped through a fixed emoji set: 😂→funny, 🔥→brave, 💯→honest, 🤝→empathy. New daily answers are saved with `style = null`; only non-daily modes (Party/Solo/Whosaidit/Impostor/Guessme) still self-select a style locally. The reaction toggle (`toggle_reaction` RPC) awards the *answer's author* +2 XP per reaction (not the reactor), capped at the first 10 live reactions per answer, and a player cannot react to their own answer. Function signature/return shape (`style`, `count`) is unchanged, so no TypeScript consumer needed updating — only where the numbers come from changed.

### 7.2 Daily Question Rotation & the `is_new` Priority System

**Three admin-picked slots per day**, not one (`supabase/sql/daily_slots.sql` superseded the original single-question system). Columns on `public.questions`: `is_daily`, `daily_slot` (1/2/3, unique among `is_daily=true` rows), `daily_date`, `source` ('admin'|'auto'|null), and (added this session) `is_new`.

Each slot draws from a fixed `question_type` group, defined in `supabase/sql/daily_slot_groups.sql` (the current, active definition — supersedes older versions in `question_types.sql`):
- **Slot 1 (Global/Diskussion):** `hot_take`, `judgment`, `dilemma`, `persuade`, `prediction`
- **Slot 2 (Fun/Fantasy/Empathie):** `hypothetical`, `superlative`, `perspective`
- **Slot 3 (Persönlich):** `confession`, `memory`

**Publishing is two-step** (`supabase/sql/daily_confirm.sql`, fixing a real 2026-07-22 production bug where admin picks silently never appeared): `admin_set_daily_slot(slot, question_id)` only *stages* a question (`is_daily=true`, `daily_date=null`). Nothing is visible to players until `admin_confirm_daily_questions()` stamps `daily_date = current_date` on **all 3 slots in one statement**, so players see all 3 or none — never a partial day.

**Client read path:** `questions.getDaily()` in `lib/supabase.ts` calls the `ensure_daily_questions` RPC first (self-healing fallback), then queries `is_daily=true AND daily_date=today AND daily_slot is not null`, ordered by `daily_slot`.

**Auto-fallback** (`ensure_daily_questions()`, runs on every `getDaily()` call *and* via a daily `pg_cron` job at `'5 0 * * *'` UTC = 04:00 Dubai — deliberately not Dubai midnight, since the function's notion of "today" has no timezone conversion of its own; see `daily_cron.sql`'s header for why 20:05 UTC would no-op every night). Per slot: already published today → skip; admin staged but unconfirmed → publish as-is (admin picks always win over the auto-fill, never overridden); stale/empty → demote if stale, then call `_pick_daily_fallback_candidate(today, allowed_types_for_slot)`.

**`_pick_daily_fallback_candidate` now has 4 tiers** (Tier 0 added by `supabase/sql/new_questions_priority.sql`, this session's own work — see below):
- **Tier 0 (new):** `is_new = true` AND in the slot's allowed type group AND not used as a daily question in the last 30 days (per `daily_question_log`).
- **Tier 1:** in the slot's allowed group AND not used in the last 30 days (original tier, unchanged).
- **Tier 2:** in the slot's allowed group, ignoring the 30-day window.
- **Tier 3:** total fallback, ignoring the group entirely — a slot is never left empty.
All tiers exclude `category like 'couple_%'` and `'impostor%'` content. Selection within a tier is `order by random()` — **not** `order by created_at`, which matters below.

**A trigger clears `is_new`** the moment a question is actually published to a daily slot (`daily_date` set to a real date, via either publishing path) — so a question gets exactly one "new" priority pass, then rejoins the ordinary pool permanently.

**The `is_new` system's known limitation, flagged at implementation time:** the 900 questions added this session split unevenly across the three slot groups by content type (572 land in slot 1's group, 160 in slot 2's, 168 in slot 3's) — at one pick per slot per day, slots 2/3 exhaust their `is_new` backlog in ~5 months while slot 1 has ~19 months of runway. Also: **admin picks bypass Tier 0 entirely** — if an admin manually stages all 3 slots on a given day, zero `is_new` questions get consumed that day, by design (admin priority always wins).

**Run-order dependency to know about:** `new_questions_priority.sql`'s `_pick_daily_fallback_candidate` redefinition replaces *by exact signature* `(date, question_type[])`. If `daily_slot_groups.sql` hadn't already been applied to a given database, this would silently create a second function overload instead of replacing anything, and the new tier would never fire — no error, just silent no-op. Worth a live signature check (`select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname='public' and p.proname='_pick_daily_fallback_candidate'`) if daily rotation behavior ever looks wrong.

### 7.3 Question Content Pipeline

Five root-level `.md` files (`Dark Humor Questions.md`, `MORALISCHE FRAGEN.md`, `AI - ZUKUNFT.md`, `Provokante Fragen.md`, `Tief & Psychologisch.md`) are hand-authored/AI-assisted question banks — 900 questions total, each with DE/AR(Gulf dialect)/EN versions — that get processed into `supabase/sql/new_questions_batch.sql` for insertion into `public.questions`. This is a content-authoring workflow, not a runtime system: the `.md` files are the editable source of truth for question *text*; the generated SQL is a one-time insert artifact (uses `gen_random_uuid()` per row, so re-running it duplicates all 900 rows — it is not safely idempotent despite the `on conflict do nothing` clause, which targets `id` and can never actually collide).

Each question is classified into one of the 10 `question_type` enum values (`hypothetical`, `confession`, `memory`, `dilemma`, `hot_take`, `prediction`, `persuade`, `superlative`, `judgment`, `perspective`) based on content — this classification is what determines which daily slot (§7.2) a question can ever be picked for. `tier` is `'standard'` and `category` is `'general'` for the whole batch, matching the existing content pool's convention.

### 7.4 A Note on Orphaned Screens: `fanstage.tsx`

`app/(tabs)/play/fanstage.tsx` exists as a file and is registered as a hidden tab-bar screen in `app/(tabs)/_layout.tsx`, but nothing in the current app appears to navigate to it — `party.tsx` (the mode-selector screen) doesn't reference it, and a repo-wide search found no `router.push`/`router.replace`/`<Link>` pointing at `/play/fanstage` anywhere. `starduell.tsx` (a related "live event" mode) IS reachable, conditionally, from a `LiveBanner` on the Home screen when `isLiveEventActive`. This matches the commit history: `README.md`'s original plan had both `duel.tsx` and `live.tsx`; commit `c69d571` ("Remove Duell mode: redundant with Crew") removed one live mode from the party selector but the file and translation keys (`lib/i18n.ts`) for `fanstage` were left in place. Worth confirming with whoever owns product direction whether this is intentionally-parked-for-later or genuinely dead code before deleting it.

---

## 8. Known Issues & Tech Debt — Current Status

This synthesizes the audit trail (§9) against what was independently re-verified during this handoff's own research (marked ✅ re-verified fresh vs. 📋 carried from the cited audit without independent re-check).

| Issue | Status | Source |
|---|---|---|
| No migration tool; 3+ "schema truth" documents, all stale | **Still true** ✅ — `database/schema.sql` is a day-1 snapshot, `supabase/sql/` has grown to 90 hand-run files with no runner | `ARCHITECTURE_AUDIT_2026-08.md` |
| `lib/database.types.ts` was a `Database = any` stub | **Fixed, and held** ✅ — real generated types file, regenerated repeatedly per new feature (whosaidit/impostor/guessme all got real types) | `ARCHITECTURE_AUDIT_2026-08.md` §1.1, `ARCHITECTURE_AUDIT_DELTA.md` §1.1 |
| ...but admin-surface RPCs specifically drift from generated types (`(supabase as any)` casts for `question_type`, `admin_update_question`, `get_admin_stats`/`get_recent_signups`) | 📋 not re-checked this pass — worth a fresh `grep -c "(supabase as any)" lib/supabase.ts` before relying on this being fixed | `ARCHITECTURE_AUDIT_DELTA.md` §1.1 |
| RLS gap on `answers`/`rooms`/`room_participants` (`using (true)` unconditionally) | **Fixed** ✅ — `rls_answer_visibility.sql` closes it with an `is_room_participant()` helper; one documented, deliberately-accepted residual gap remains for Party rooms containing guest participants (any anon caller can read them, not just that room's own guest) | `ARCHITECTURE_AUDIT_DELTA.md` §3, confirmed via direct read this pass |
| `Alert.alert` (no-op on web) — 13 live call sites | **Fixed, and held** ✅ — `lib/alert.ts`'s `showAlert`/`confirmAlert` adopted by every subsequent screen including all 3 new party modes | `ARCHITECTURE_AUDIT_2026-08.md`, `ARCHITECTURE_AUDIT_DELTA.md` §1.2 |
| Native-driver `Animated` crashes (JS-driven color interpolation + native-driven transform in one style array) — hit 3 times historically | **Held clean** ✅ per delta audit; not re-checked in this pass | `ARCHITECTURE_AUDIT_DELTA.md` §1.3/§2.3 |
| XP-award + level-lookup logic duplicated across the codebase | **Still true, now worse in count but better in kind** — 6 original sites, a 7th (`_apply_xp_award`) added as a genuinely shared helper reused by 3 modes rather than 3 more copy-pastes; confirmed this pass that Couple's `couple_agreement_bonus` is an 8th independent site | `ARCHITECTURE_AUDIT_2026-08.md`, `ARCHITECTURE_AUDIT_DELTA.md` §2.1, this document §5.4 |
| Big Party voting/scoreboard screens (up to 100 players) use unvirtualized `ScrollView` + `.map()` | **Still true** 📋 — quantified at ~1,100-1,600 elements + up to 100 concurrent avatar image decodes at 100 players; not re-verified this pass but no evidence of a fix in later commits | `PERFORMANCE_AUDIT.md` |
| `room-actions`'s `close_round` does sequential per-player DB writes in a loop | 📋 not re-checked this pass | `ARCHITECTURE_AUDIT_2026-08.md` |
| Round-flow duplication across party mode screens (whosaidit/impostor/guessme ~1150-1230 lines each, large near-identical blocks) | 📋 as of 2026-08-14, described as having gotten *worse* via copy-paste; not re-checked this pass | `ARCHITECTURE_AUDIT_DELTA.md` §2.2 |
| `useGameStore` "half-adoption" (some mode screens use it, others don't) | 📋 not re-checked this pass — verify current adoption before trusting either the original or delta audit's snapshot | `ARCHITECTURE_AUDIT_2026-08.md`, `ARCHITECTURE_AUDIT_DELTA.md` §2.2 |
| Whosaidit/Impostor/Guessme "fully built and deployed but never played by real concurrent players" | **Still the operational reality as of this handoff** — no evidence in `git log` of a dedicated concurrency/load-testing pass since these modes shipped; the "untested, needs N+ players" caveat has been removed from *commit messages* (real player-count guards now exist in `start_game`), but that is a code guard, not evidence of real concurrent play | `MULTIPLAYER_EDGE_CASES.md` |
| `generate-questions` Edge Function is dead code | **Confirmed dead** ✅✅ — verified independently twice now (once earlier this session while researching daily rotation, once again via this handoff's backend research): references a non-existent Claude model, predates the daily-slot system entirely, `lib/supabase.ts` never calls it | This document §5.7 |
| `fanstage.tsx` appears unreachable from any current UI path | **New finding, this pass** — see §7.4 | This document |
| `is_new` priority system: uneven slot-group distribution in the 900-question batch (slot 1 gets ~19 months of runway, slots 2/3 exhaust in ~5) | **New, by design of this session's own work** — flagged at implementation time, not yet a "problem" since it hasn't had time to manifest | This document §7.2 |
| `solo.tsx` has zero backend connectivity — hardcoded fake opponent answers and static question text, not a real game mode | **New finding, this pass** — verified directly, no `answers.`/`questions.` calls anywhere in the file; still updates real local XP/streak, so not fully inert | This document §6.3 |
| Feed's 🎁 gift button has no logic behind it — shows a toast only | **New finding, this pass** — verified directly, no backend call exists | This document §6.9 |

**Not independently re-verified in this handoff pass at all** (carry the audit's original caveats forward): the exact current line counts of party-mode screens, whether the combo-multiplier duplication count has changed further, PL/pgSQL `RETURNS TABLE` OUT-parameter guardrail compliance on any function written after 2026-08-14, and everything in `LEGAL_INVENTORY.md` (license/personal-data/minors findings — that document is fact-based and dated 2026-08-18; nothing in this session's work touched those areas).

---

## 9. Existing Documentation Index

All at repo root. Listed oldest to newest; later documents explicitly re-verify (not just cite) claims from earlier ones.

| Document | Date | Status | What it covers |
|---|---|---|---|
| `README.md` | pre-launch | **Stale** — describes planned MVP, not shipped product | File structure, API table, scaling-math projections. Don't trust the file tree or tech-stack claims (RevenueCat/PostHog/Sentry). |
| `ARCHITECTURE.md` | pre-launch | **Stale** — same planning-doc issue | High-level system diagram, security model bullet list. Directionally still true (Supabase + RN + Edge Functions) but specifics (age verification, RevenueCat) never shipped. |
| `DB_STATUS.md` | 2026-07-03 | **Stale** — explicitly self-described as "derived from client code, not the real DB," and from when the schema had 7 tables | Use only as a historical snapshot of the *very* early schema shape. |
| `schema_export.md` | 2026-07-19 | **Stale but real** — an actual `pg_dump`-style export against the live DB at that date (14 tables) | Useful as a "what did the schema look like a month before the party-modes explosion" reference; current table count is much higher (see §5.1). |
| `REVIEW_A_core.md` … `REVIEW_E_sql.md` | 2026-07-14 | **Superseded raw source dumps** | Not analysis — literal file-tree + full-file-content dumps of core screens/SQL at that date. Useful only if you need to diff "what did `index.tsx` look like before X" and don't want to use `git show`. |
| `ARCHITECTURE_AUDIT_2026-08.md` | 2026-08-02 | **Foundational, mostly still accurate** | The deepest single read-through that exists: full manual read of 50 SQL files + `room-actions` (1407 lines then) + core screens. Identifies the no-migration-tool problem, the (at-the-time) `Database = any` stub, RPC parameter-naming drift, XP-award logic duplicated 6x, `Alert.alert` web no-op bug (13 sites), Big Party's unvirtualized `ScrollView`. Read this for the *reasoning*, not just the findings — most were later fixed and this doc explains why they mattered. |
| `ARCHITECTURE_AUDIT_DELTA.md` | 2026-08-14 | **Accurate as of its date; verify before trusting on anything code-line-specific** | Re-verifies which of the original audit's findings held after whosaidit/impostor/guessme/admin-overview shipped. Key open item at that date: an RLS gap on `answers`/`rooms`/`room_participants` (`using (true)` unconditionally) — **confirmed fixed** by this document's own research, see §5.6. |
| `PERFORMANCE_AUDIT.md` | 2026-08-14 | **Accurate, and explicitly scale-aware** — states upfront "this app has 3 users today," framing findings as "will matter at N users" not "matters now" | Big Party's unvirtualized lists quantified (~1,100-1,600 elements + up to 100 concurrent avatar image decodes at 100 players), `close_round`'s sequential per-player DB writes. Read before doing any Party-mode performance work — it already did the measurement. |
| `MULTIPLAYER_EDGE_CASES.md` | undated (references guessme, so post-2026-08-14) | **Load-bearing — read before touching whosaidit/impostor/guessme** | States plainly that these three modes are "fully built and deployed but have never been played by real concurrent players." Traces leave-mid-phase, simultaneous action, no-timeout, and reconnect state machines against Party/Couple as a proven baseline. Has a ranked findings section (breaks-the-round-permanently vs single-round vs cosmetic). |
| `LEGAL_INVENTORY.md` | 2026-08-18 | **Accurate for its scope, deliberately conservative** | Third-party license audit, personal-data inventory, age/minors handling, moderation/UGC posture, real-person-mention risk. States explicit UNKNOWN/GAP markers rather than guessing — worth reading verbatim rather than summarized if you're near a legal/compliance decision. |

**Since `ARCHITECTURE_AUDIT_DELTA.md` (2026-08-14), per `git log`, the codebase has shipped:** the admin overview tab; RLS hardening (`8e44e2b`); the pg_cron daily-rotation job (`d790c93`); avatar resizing; community-question attribution; a party-mode stall-hardening pass (host force-advance, activity-derived selection); judgment/perspective question types; a purple/gold/teal visual theme pass; the reaction-driven companion migration (Phases 1 and 2, `2ea5879`/`6725437`); removal of Duell mode; follow push notifications; Firebase/FCM Android config; couple mode's agree/disagree mechanic; server clock calibration; the infinite-render-loop fix (`1f08464`); increased daily-answer timer; push-registration-failure visibility; hardened account deletion; category journeys; time capsule; comment system + word filter; the 4-mode party system; the couple-mode vertical level path redesign; report/moderation system; independent per-companion progression; the 5-stage companion art system; the weekly archive redesign; the global leaderboard; a first-time tutorial overlay; "Kommentar des Tages"; daily slot type groups; and this session's 900-question content batch + `is_new` priority system. **None of the six audit documents above have been updated to reflect any of this** — this handoff document is the first pass covering that whole span, and even it only goes as deep as time allowed (see §8's closing paragraph for what wasn't independently re-verified).

---

## 10. Recommended Next Steps

If picking this project up cold, in rough priority order:

1. **Read `MULTIPLAYER_EDGE_CASES.md` in full before touching Whosaidit/Impostor/Guessme.** These three modes have never been played by real concurrent users — that document's ranked findings (breaks-the-round-permanently vs. single-round vs. cosmetic) are the closest thing to a test report that exists.
2. **Decide what to do with `solo.tsx`, `fanstage.tsx`, and `starduell.tsx`** (§6.3, §4.1) — none are connected to real backend data. If Solo is meant to be a real mode, it needs the same `getRandom`/`answers.submit` wiring every other mode has; if it's an intentional offline practice mode, that should be a comment in the file, not silence. `fanstage.tsx` looks like dead code with no reachable entry point — confirm before deleting.
3. **Regenerate `lib/database.types.ts`** against the live schema and re-check the 12 `(supabase as any)` casts in `lib/supabase.ts`'s `admin` namespace (§4.3) — several are one regeneration away from being closeable, including the brand-new `is_new` column.
4. **A migration tool is still the single highest-leverage infrastructure investment** (per `ARCHITECTURE_AUDIT_2026-08.md`'s original #1 finding, still true) — 90 hand-run SQL files with implicit run-order dependencies is the root cause behind at least two other findings in this document (the `_pick_daily_fallback_candidate` signature-collision risk in §7.2, and the historical `get_random_question` overload incident cited in the original audit).
5. **If Party mode usage ever approaches real scale (dozens of concurrent players in one Big Party room), revisit `PERFORMANCE_AUDIT.md`'s virtualization findings** before it becomes a live incident rather than a projection.
6. **Update or retire `README.md`/`ARCHITECTURE.md`.** They actively mislead a new contributor about the current auth flow, tech stack, and file structure. Even a short "see `TECHNICAL_HANDOFF.md`, this file is historical" note at the top would help.

