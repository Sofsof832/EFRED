# EFRED — Legal/Compliance Inventory (Pre-Launch)

Prepared for legal review. This document reports **facts found in the codebase and repository as of 2026-08-18**, with file/line citations. It draws no legal conclusions. Where a fact could not be determined from the code, that is stated explicitly as an **UNKNOWN / GAP** rather than assumed.

Scope: repo at `C:\Users\vw-10\efred` (React Native / Expo app, Supabase backend). Live database content (actual rows, not schema) was generally **not** queried directly — findings about data are based on schema, RLS policies, and application code, not a live data audit.

---

## UPDATE 2026-10-04 — App Store readiness (supersedes the sections named below)

The sections below were written on 2026-08-18. These facts have changed since; where they conflict, **this section is current**.

| Topic | Was (2026-08-18) | Now |
|---|---|---|
| Crash/diagnostics (§2.3 "Analytics / crash reporting") | None | **Sentry** (`@sentry/react-native` in the app, `deno.land/x/sentry` in the `room-actions` and `notify-engagement` Edge Functions). Data region **EU** (`ingest.de.sentry.io`). Collects crash/JS error reports, stack traces, device/OS model and version, app version/build, OTA update id/channel, the current screen route, navigation/warning/error breadcrumbs, 5 % sampled performance traces, and the **Supabase user id** (no email/username; `sendDefaultPii: false`; plain `console.log` breadcrumbs filtered out — `lib/sentry.ts`). **Disclosure needed** in the privacy policy (draft: `docs/legal/PRIVACY_POLICY_UPDATE.md`). Dashboard setting "Prevent Storing of IP Addresses" must be enabled manually. |
| Anthropic (§2.3, §5.1) | Every answer sent to Anthropic via `moderate-answer` | **No data goes to Anthropic.** `moderate-answer` was never deployed (live check 2026-10-04) and the app no longer calls it (`lib/supabase.ts` `answers.submit`). Answer moderation is now the database word filter (below). Do **not** list Anthropic as a processor unless that function is deliberately deployed later. |
| Answer moderation (§5.1) | AI moderation (in practice: none, function not deployed) | Server-side banned-words filter on **every** answer insert — `supabase/sql/answer_content_filter.sql`, same `check_comment_text` / `banned_words` list comments and Profile Questions use. Rejected text is never stored. |
| Blocking (§5.3) | One-directional mute (content hidden) | Two-directional interaction block enforced server-side — no comments, reactions, follows, Profile-Question answers or notifications between the two, existing follows removed (`supabase/sql/block_enforcement.sql`). Entry points: comment menu, report dialog on answer cards (Feed, Heute, Party), player profile (block + unblock). Pushes also suppressed (`notify-engagement`). |
| Abusive users | Content could only be hidden | Admin **suspension** (`supabase/sql/user_suspension.sql`): a suspended account can still read and delete itself, but cannot post, comment, react, follow or publish Profile Questions. Triggered from the admin report queue. |
| Account deletion (§2.4) | (described an older function) | `delete-account` now calls `delete_user_account_data` (one transaction, idempotent) then `auth.admin.deleteUser`. Profile Questions are **anonymised** (owner + date nulled, deactivated) — other users' answers to them remain, consistent with answers/votes. Fixes a live failure: deletion used to fail for anyone who had published a Profile Question (`supabase/sql/account_deletion_profile_question_fix.sql`). |
| Consent | Informative line under the signup button | Explicit checkbox at signup; `terms_version` (`lib/legal.ts` `TERMS_VERSION`) and `terms_accepted_at` stored in the auth user's metadata; `auth.users.created_at` is the server-side timestamp. **Accounts created before this build have no recorded explicit consent.** |
| Support contact | Only inside the legal pages | In-app: Settings → "Support & contact" (`lib/legal.ts` `SUPPORT_EMAIL`). |
| iOS purpose strings (§4.2) | Camera + microphone strings injected by `expo-image-picker` | Removed (`cameraPermission: false`, `microphonePermission: false`); only `NSPhotoLibraryUsageDescription` remains. |
| Minimum age (§3) | — | Terms of Service state a minimum age of **17**. See `docs/APP_STORE_CONNECT_CHECKLIST.md` for the age-rating analysis. |

The legal pages themselves are hosted outside this repository (`sofsof832.github.io/EFRED`); the proposed text changes are in `docs/legal/` and still have to be published.

---

## 1. Third-Party Assets and Licences

### 1.1 Runtime dependencies (package.json)

All 41 direct dependencies (37 runtime + 4 dev) were checked against the `license` field of the installed package in `node_modules`.

| Package | Version installed | Licence |
|---|---|---|
| @expo/vector-icons | 14.0.4 | MIT |
| @opentelemetry/api | 1.9.1 | **Apache-2.0** |
| @react-native-async-storage/async-storage | 1.23.1 | MIT |
| @react-navigation/native | 7.3.14 | MIT |
| @supabase/supabase-js | 2.112.1 | MIT |
| base64-arraybuffer | 1.0.2 | MIT |
| expo | 52.0.49 | MIT |
| expo-asset | 11.0.5 | MIT |
| expo-av | 15.0.2 | MIT |
| expo-clipboard | 7.0.1 | MIT |
| expo-constants | 17.0.8 | MIT |
| expo-dev-client | 5.0.20 | MIT |
| expo-device | 7.0.3 | MIT |
| expo-file-system | 18.0.12 | MIT |
| expo-font | 13.0.4 | MIT |
| expo-haptics | 14.0.1 | MIT |
| expo-image-manipulator | 13.0.6 | MIT |
| expo-image-picker | 16.0.6 | MIT |
| expo-keep-awake | 14.0.3 | MIT |
| expo-linear-gradient | 14.0.2 | MIT |
| expo-linking | 7.0.5 | MIT |
| expo-notifications | 0.29.14 | MIT |
| expo-router | 4.0.22 | MIT |
| expo-sharing | 13.0.1 | MIT |
| expo-splash-screen | 0.29.24 | MIT |
| expo-status-bar | 2.0.1 | MIT |
| react | 18.3.1 | MIT |
| react-dom | 18.3.1 | MIT |
| react-native | 0.76.9 | MIT |
| react-native-safe-area-context | 4.12.0 | MIT |
| react-native-screens | 4.4.0 | MIT |
| react-native-svg | 15.8.0 | MIT |
| react-native-url-polyfill | 2.0.0 | MIT |
| react-native-view-shot | 4.0.3 | MIT |
| react-native-web | 0.19.13 | MIT |
| zustand | 4.5.7 | MIT |
| @types/react (dev) | 18.3.31 | MIT |
| eslint (dev) | 8.57.1 | MIT |
| eslint-config-expo (dev) | 8.0.1 | MIT |
| jest (dev) | 29.7.0 | MIT |
| jest-expo (dev) | 52.0.6 | MIT |
| typescript (dev) | 5.3.3 | **Apache-2.0** |

**Flagged licences:** none. All 41 direct dependencies are MIT (37) or Apache-2.0 (2 — `@opentelemetry/api`, `typescript`). No GPL/AGPL/LGPL/MPL/copyleft licence and no missing/unclear licence field was found among direct dependencies.

**GAP:** this covers only the packages declared directly in `package.json`. **Transitive dependencies (everything else in `node_modules`) were not audited** — a full legal licence audit would typically also need to check the full dependency tree (e.g. via a license-checker tool), which was not run here.

`@opentelemetry/api` is a declared dependency but is not imported or used anywhere in `app/`, `lib/`, or `components/` — it appears to be pulled in only as an optional peer dependency of `@supabase/supabase-js`'s tracing hooks and is inert in this app (see §2.3).

### 1.2 Files in `assets/`

**Companion artwork** — `assets/companions/`: `anka_1.png`…`anka_5.png`, `dschinn_1.png`…`dschinn_5.png`, `layla_1.png`…`layla_5.png`, `saqr_1.png`…`saqr_5.png` (5-stage "evolution" art per character), `anka_showcase_bg.png`, `dschinn_showcase_bg.png`, `saqr_showcase_bg.png` (note: no `layla_showcase_bg.png` exists), `efred_universe.png` (Party lobby background).

**Icon/splash** — `assets/icon.png`, `assets/splash.png`. These two files are byte-identical (same size, 426,885 bytes) — apparently the same source image reused for both roles.

**Audio** — `assets/sounds/`: `submit.mp3`, `vote.mp3`, `win.mp3`, `levelup.mp3`, `tick.mp3`, `reaction.wav`.

**Provenance/licence findings, per file group:**

- `assets/companions/README.md` documents only that one asset (`party_hero.png`) is missing and its design spec. **It contains no licensing, attribution, or source information for any existing companion artwork, showcase backgrounds, or `efred_universe.png`.**
- `assets/sounds/README.md` documents that the five `.mp3` files were verified byte-distinct from one another by MD5 hash on 2026-08-05, but **records no source, licence, or attribution for any of them.**
- `reaction.wav` is explicitly documented as a **synthesized placeholder** — a sine-sweep tone generated programmatically in Node (raw PCM written to a WAV container), not sourced from any third party, but flagged in the README as "replace before launch" (`assets/sounds/README.md:18-38`).
- A repository-wide search for licensing/attribution terms (license, attribution, credit, unsplash, freepik, flaticon, midjourney, dall-e, stable diffusion, "generated with", artist, designer, copyright, iconscout, shutterstock, getty, pexels, pixabay, figma, canva) found no matches relating to image or audio assets. The only "credit"/"attribution" hits in the repo relate to the in-app question-attribution feature (crediting a user's submitted question with "💡 von @username"), which is unrelated.
- **No `LICENSE`, `CREDITS`, or similar file exists anywhere in the repository** for any asset.

**GAP — explicit, for the lawyer:**
- **The companion artwork (all 21 PNGs), `efred_universe.png`, `icon.png`, and `splash.png` have no recorded licence, attribution, or chain of title anywhere in the repository.** Origin (commissioned, hand-drawn, AI-generated, licensed stock) is undocumented in the code/repo.
- **The five production sound effects (`submit.mp3`, `vote.mp3`, `win.mp3`, `levelup.mp3`, `tick.mp3`) have unknown provenance and no attribution recorded.** Only a duplicate-detection note exists, not a source or licence record.
- `reaction.wav` is the one exception — its origin is documented (in-house synthesis) — but it is a temporary placeholder, not the intended final asset.

### 1.3 Fonts

- `expo-font` is a declared dependency and listed as a bare config plugin in `app.json:49`, but no call to `Font.loadAsync` or `useFonts` exists anywhere in the app code.
- **No custom font files** (`.ttf`/`.otf`) exist anywhere in the repository outside `node_modules`; there is no `assets/fonts/` directory.
- **No remote font loading** — no reference to `fonts.google` or a Google Fonts/CDN URL anywhere in the repo.
- `fontFamily` is set to the literal string `"monospace"` in exactly one place (`app/_layout.tsx:70`, a debug/error text style) — this is a platform system font, not a bundled or remote font.
- `constants/design.ts` defines only numeric `fontWeight` values; no custom `fontFamily` is set for the app's typography. **The app relies entirely on the OS default system font** (San Francisco on iOS, Roboto on Android).
- `expo-font` is present most likely as a transitive requirement of `@expo/vector-icons` (which bundles icon fonts, e.g. Ionicons, and needs `expo-font` to load them at runtime). The individual icon-font families bundled inside `@expo/vector-icons` were not enumerated for per-family licence — the package itself is MIT (§1.1), but if a lawyer wants icon-glyph-level licensing this is a **GAP** not covered here.

**Conclusion:** no custom or remotely-loaded font files were found; no font-related licensing exposure identified beyond the unaudited transitive icon-font bundle noted above.

---

## 2. Personal Data Inventory

Source of truth: `lib/database.types.ts` (current Supabase-generated schema types), cross-referenced against `database/schema.sql` and the 70+ files in `supabase/sql/` that have altered the schema since. Live row counts/content were not queried.

### 2.1 Tables storing personal data, column by column

**`public.users`** (extends Supabase Auth's `auth.users`; `id` is a foreign key to `auth.users(id) on delete cascade`)

| Column | Required/Optional | Notes |
|---|---|---|
| `id` | required | = `auth.users.id` |
| `username` | required | unique |
| `display_name` | required | |
| `avatar_url` | optional | public URL — see §2.2 |
| `bio` | optional | free text, ≤150 chars |
| `age_verified` | required (boolean, default `false`) | **flag only — no date-of-birth or age value is stored anywhere; this column is never set by any code path found (see §3)** |
| `language` | required (enum: de/ar/en) | |
| `expo_push_token` | optional | a push-token column directly on `users`, in addition to the separate `push_tokens` table below — both appear to store the same kind of data |
| `notify_on_engagement` | required, default `true` | notification opt-out flag |
| `level`, `xp`, `total_answers`, `total_wins`, `streak_days`, `streak_last`, `tier`, `subscription` | various, mostly required | game-state fields tied to the identifiable user |
| `created_at`, `updated_at` | required | |

**Email/password:** `public.users` has **no email column**. Email and password are collected via Supabase Auth's own `signUp()` call and live only in Supabase's internal `auth.users` table (not part of the app's own schema, not covered by `database.types.ts`).

**`push_tokens`** (`supabase/sql/push_tokens.sql`) — `user_id` (FK, cascade), `expo_push_token`, `platform`, `created_at`. One row per device. No retention/TTL found — rows persist until the user deletes them or the account is deleted.

**`push_registration_log`** (`supabase/sql/push_registration_log.sql`) — diagnostic log: `user_id` (FK, cascade), `platform`, `outcome`, `error_text` (nullable free-text raw error message), `created_at`. Not user-readable (insert-only RLS policy); admin-readable via RPC. No retention/TTL found.

**`comments`** (`supabase/sql/comments.sql`) — `answer_id`, `user_id` (nullable, cascade), `guest_name` (nullable, effectively unused per code comment), `text` (≤300 chars, free text), `is_flagged`, `report_count`, `created_at`.

**`comment_reports`** — `reporter_id` (FK to users, **no cascade — see §2.4**), `comment_id`, `reason`, `note` (free text), `status`, `created_at`.

**`reactions`** (`supabase/sql/reactions.sql`) — `answer_id`, `user_id` (FK, cascade), `emoji` (fixed set of 5 — no free text), `created_at`.

**`follows`** (`supabase/sql/follows_table.sql`) — `follower_id`, `following_id` (both FK, cascade), `created_at`. Publicly readable.

**`question_submissions`** (`supabase/sql/question_submissions.sql`) — **stores submitter identity**: `user_id` (FK, cascade, required), submitted question text (DE/AR/EN), `category`, `reason` (submitter's free-text rationale), `show_author` (submitter's own attribution preference), `status`, `admin_note`. If approved and `show_author=true`, the submitter's username is displayed publicly next to the question.

**`room_participants`** (`database/schema.sql`) — `user_id` (nullable — null means guest, no cascade clause), `guest_name` (free-text nickname for anonymous party players), `score`, `joined_at`.

**`answers`** / **`votes`** — can be anonymous: `answers.user_id` and `votes.voter_id` are both nullable; guest answers/votes carry no persistent identifier beyond a session-scoped `guest_name`.

**`couple_loves`** (`supabase/sql/couple_mode.sql`) — `loved_user_ids` is a `uuid[]` array (no real foreign-key constraint on the array elements) tracking which of two paired users "loved" an answer in Couple mode. The couple's actual answer text lives in `answers`, joinable by `room_id` — meaning a couple's private in-game answers are queryable together via the room.

**`rate_limit` / `request_counts`** (`supabase/sql/rate_limit.sql`) — `user_id` (no FK constraint), `action`, `window_start`, `count`. **Does not store IP addresses or device identifiers.** Guest/unauthenticated calls are currently unmetered (per code comment in `supabase/functions/room-actions/index.ts`, an IP-based fallback is noted as a future TODO, not implemented). No TTL/cleanup found for stale rows.

**`blocked_users`** (`supabase/sql/comments.sql`) — `blocker_user_id`, `blocked_user_id` (both FK, cascade), `created_at`. Readable only by the blocker.

**`notifications`** (`supabase/sql/notifications.sql`) — `recipient_user_id`, `actor_user_id` (both FK, cascade), `type`, `answer_id`/`comment_id` (nullable, cascade), `is_read`, `created_at`.

**`journey_answers`** (`supabase/sql/category_journeys.sql`) and **`time_capsule_entries`** (`supabase/sql/time_capsule.sql`) — free-text introspective personal reflections (≤500 chars each) tied to `user_id` (cascade). Prompts include topics like fears, regrets, and "what's missing in your life." `time_capsule_entries.sealed_until` (default: now + 6 months) is a **reveal/display gate only** — no evidence was found that content is deleted after the seal period. These are likely the most sensitive free-text personal-content fields in the schema.

**Retention/expiry — general finding:** No column-level TTL and no cron-based cleanup job was found for any personal-data table anywhere in `supabase/sql/`. The only scheduled cron job found repository-wide (`ensure-daily-questions`, `supabase/sql/daily_cron.sql`) only publishes daily question content and does not touch user data. `rooms.expires_at` exists but no job was found that acts on it to delete data — it appears to be gameplay logic only, not a retention mechanism.

**GAP:** there is no automated data-retention or scheduled-deletion policy for any personal data beyond the manual, user-initiated "delete account" flow (§2.4). Data is otherwise kept indefinitely.

### 2.2 Profile photos

- Stored in a Supabase Storage bucket named **`avatars`**, created as **public** (`insert into storage.buckets (id, name, public) values ('avatars', 'avatars', true)`, `supabase/sql/avatars_storage.sql:7-9`).
- An explicit public-read policy grants unauthenticated SELECT access to the whole bucket (`avatars_storage.sql:11-13`), with the file's own header comment stating this is deliberate ("Public bucket so avatar_url can be read directly by anyone").
- **Profile photos are accessible by URL without authentication.** The storage path is predictable (`<user_id>/avatar.jpg`).
- Writes are restricted to the uploader's own folder via a `storage.foldername(name) = auth.uid()` check.
- Upload flow: `expo-image-picker`'s photo-library picker → `expo-image-manipulator` resizes to 512px JPEG → uploaded to the public bucket → the resulting public URL is written into `users.avatar_url`.

### 2.3 Third parties receiving user data

| Third party | What leaves the app |
|---|---|
| **Supabase** | Full backend: database (all tables above), Auth (email/password), Storage (avatars), Edge Functions, Realtime. **Region confirmed as AWS `ap-south-1` (Mumbai, India)** — found directly in `supabase/functions/room-actions/supabase/.temp/pooler-url`, which shows a pooler connection string for host `aws-1-ap-south-1.pooler.supabase.com`. This corroborates the region stated in the request. |
| **Expo push notification service** (`exp.host`) | Device push-token registration (`push_tokens` table) is the only thing sent at registration time. Actual push **sends** do happen in this codebase: `supabase/functions/notify-engagement/index.ts` posts to `https://exp.host/--/api/v2/push/send` with a payload containing the recipient's push token, a notification title ("efred"), a body string that **includes the acting user's username** (e.g. "X commented on your answer"), and metadata (`answer_id`, notification type). So Expo receives push tokens plus small pieces of user-identifying text (usernames), not full answer/comment content. |
| **Anthropic API (Claude)** (`api.anthropic.com`) | `supabase/functions/moderate-answer/index.ts` sends the **full text of every user-submitted answer**, plus its `tier` and `language`, to `https://api.anthropic.com/v1/messages` for AI content moderation, using a server-held `CLAUDE_API_KEY`. This was not explicitly asked about by name in the request but is a material third-party data flow — user-generated answer content leaves the app/Supabase boundary and is sent to Anthropic for every answer that passes the initial word-filter check. |
| **EAS build (Expo)** | Build/version state is held remotely (`appVersionSource: "remote"` in `eas.json`). EAS builds inherently involve Apple/Google app-signing credentials (provisioning profiles, keystores) being generated or stored on Expo's infrastructure when `eas build`/`eas submit` is used. **GAP:** whether Expo-managed credentials or self-hosted keystores/certs are used was not determinable from the repository (no credentials file is committed). |
| **Apple / Google** | No Sign in with Apple or Google Sign-In code exists anywhere in the repo (confirmed no `expo-apple-authentication`, `expo-auth-session`, Google sign-in packages, or related calls). The only authentication method is Supabase's own email/password (`supabase.auth.signUp` / `signInWithPassword`). Apple's and Google's only role found is app-store **distribution** (App Store Connect / Play Console, via EAS submit) — not authentication and not analytics. |
| **Analytics / crash reporting** | **None found.** A repository-wide search for Sentry, Amplitude, Mixpanel, PostHog, Segment, Google Analytics, Crashlytics, and Firebase found no integration in application code (all matches were unrelated false positives, e.g. UI "segmented control" or documentation prose). This absence is also self-documented in the code: `supabase/sql/push_registration_log.sql` explicitly notes push-registration failures were previously invisible "on a build with no crash reporting (no Sentry/Bugsnag anywhere in package.json)." |

`@opentelemetry/api` is a declared but unused dependency (an optional peer dependency of the Supabase JS SDK's tracing hooks) — no traces or spans are sent anywhere; it is inert.

`.env.local` (containing the live Supabase project URL and anon key) is present in the working tree but is listed in `.gitignore` and confirmed **not tracked by git** (`git check-ignore -v .env.local` matches the ignore rule).

### 2.4 Account deletion — `supabase/functions/delete-account/index.ts`

This function explicitly deletes, in order: `room_participants` (by `user_id`), `rooms` hosted by the user, `reports` (both filed by the user and filed against their own answers), clears `daily_stats.top_answer_id` references to the user's answers, `answers`, `votes`, `user_achievements`, then calls Supabase Auth's `deleteUser()`, which cascades `public.users` and everything with a proper `ON DELETE CASCADE` foreign key to it (confirmed: `comments`, `blocked_users`, `follows`, `reactions`, `push_tokens`, `push_registration_log`, `question_submissions`, `notifications`, and several others).

**Confirmed gap — account deletion can fail outright** for a subset of users, because three tables have a `not null references public.users(id)` foreign key with **no `ON DELETE` action** (Postgres default `NO ACTION`), and are **not** cleaned up by `delete-account`:

1. **`comment_reports.reporter_id`** (`supabase/sql/comments.sql:70`) — any user who has ever reported a comment.
2. **`guessme_rounds.target_user_id`** (`supabase/sql/guessme_mode.sql:167`) — any user who has ever been the target in a "Guess Me" party round (a routine gameplay event, not an edge case).
3. **`impostor_rounds.impostor_user_id`** (`supabase/sql/impostor_mode.sql:209`) — any user who has ever been selected as the impostor in Impostor mode.

All three were directly confirmed by reading the referenced SQL. For an affected user, `auth.admin.deleteUser()` (the final step) will fail with a foreign-key-violation error; the account and all of that user's other data (already partially deleted by the earlier steps) will **not** be fully removed, and the edge function returns the raw stringified Postgres error rather than a clear message (`delete-account/index.ts:84-89`).

This is not a hypothetical bug class: the code contains a documented precedent for exactly this failure mode. `questions.submitted_by_user_id` had the identical problem (no `ON DELETE` action) until it was fixed to `ON DELETE SET NULL` in `supabase/sql/question_attribution_fk_fix.sql`, whose own comment states the bug **"failed outright for any account with an approved, attributed question — a live bug that hit all three real users, not a hypothetical one"** before the fix shipped. The three tables above have the same unfixed defect today.

**Minor, non-blocking orphan findings:**
- `request_counts` (rate-limit table) has no FK to `users` at all — rows referencing a deleted user's id are never cleaned up but cannot block deletion.
- `couple_loves.loved_user_ids` is an unconstrained array — a deleted user's id can remain embedded in this array indefinitely with no cleanup.

**GAP:** whether these deletion failures have actually occurred for real users, and whether any orphaned rows currently exist in the live database, was not checked (no live-data query was run).

---

## 3. Age and Minors

**Age gate / date-of-birth / age declaration: none exists.**

- `users.age_verified` is a boolean column (`database/schema.sql:38`, default `false`), but a repository-wide search found **no code anywhere in `app/` or `lib/` that reads, sets, or displays it.** It is dead schema — present in the type definitions but never wired to any UI or logic.
- No date-of-birth field exists anywhere in the schema.
- The onboarding flow (`app/onboarding.tsx`) consists of intro cards and a language picker only — no age question.
- Signup (`app/(tabs)/profile.tsx`) collects only username/email/password — no age or birthdate field, no age-related checkbox.
- `questions.tier` (`junior`/`standard`/`adult`) is an **admin-only content classification** used to label question difficulty/appropriateness for the moderation system (§5) — it is not a user-facing age selector. `users.tier` (a separate column, same enum) defaults to `'standard'` and was not found to be set by any user-facing signup or profile flow.

**Content relevant to an age rating, found in the repository:**

- **Couple mode sub-levels** ("Zu zweit"): 4 levels — icebreaker / flirt / closer / deep — each split into 2 sub-levels, reusing roughly 100 `couple_*`-category questions (`supabase/sql/couple_sublevels.sql`). **GAP: the actual text of these ~100 questions was not found anywhere in the version-controlled SQL files** — no seed file in `supabase/sql/` or `database/` inserts `category='couple_*'` question rows. They appear to have been added directly via the Supabase dashboard or admin panel, outside version control. **Their content — especially at the "closer" and "deep" levels — could not be reviewed from the codebase and should be pulled from the live database for review.**
- **`confession`** question type — sample content found in `supabase/sql/question_types_content.sql` (e.g. "What's the biggest lie you've ever told your parents?", "What secret have you been carrying around for years?", "What's something you did that you're still a little ashamed of?"). Introspective/personal but not sexual or violent in the sampled rows.
- **`judgment`** question type — sample content found in `supabase/sql/question_types_v2_content.sql` (e.g. "Is it okay to check your partner's phone if you have a real reason to suspect something?", "Would you report a close friend if you knew they were evading taxes?", "Is it okay to secretly record a conversation to protect yourself legally later?"). Morally/legally charged hypotheticals, not sexual or violent in the sampled rows.
- **Free-text user-generated content**: `answers.text`, `comments.text`, `journey_answers.answer_text`, `time_capsule_entries.answer_text` are all open free-text fields written by users, subject only to the moderation described in §5 (a small banned-word list plus, for answers only, AI moderation that fails open on error). Nothing in the schema prevents an adult user from writing sexual, violent, or otherwise mature content in these fields if it evades the filters.
- The **`debate`** category (hypothetical "what if" questions) includes some rows tagged `tier='adult'` on politically sensitive topics (e.g. a Middle East conflict question, a Trump/Nobel Peace Prize question) — not sexual or violent, but not "junior" content either. See §6 for the specific real-person references.

**GAP:** with no user-facing age gate at all, there is currently no mechanism preventing a user of any stated age from reaching couple mode, confession/judgment questions, or free-text UGC screens.

---

## 4. Legal Texts and Store Requirements

### 4.1 Privacy policy / terms of service / imprint

- **No privacy policy, terms of service, or imprint (Impressum) document exists anywhere in the app or the repository.** A search for `LICENSE`/`privacy`/`legal`/`terms`/`imprint`-named files in `app/` returned nothing.
- The signup screen (`app/(tabs)/profile.tsx:584`) displays a static line of text — sourced from `lib/i18n.ts:1147` (German: *"Mit der Registrierung stimmst du den Nutzungsbedingungen zu."*) and `lib/i18n.ts:2839` (English: *"By signing up you agree to the Terms of Service."*) — but this text is **plain, non-interactive text, not a link or button**; it does not point to any document, in-app screen, or URL. No Terms of Service document exists to be linked to.
- `app.json` contains no `privacyPolicyUrl`, no link, and no reference to any legal document.

**GAP:** there is currently no privacy policy, terms of service, or imprint available to users anywhere — in-app or via the linked static text — despite the signup screen implying agreement to terms that don't exist as a viewable document.

### 4.2 iOS purpose strings vs. actual usage

| Declared in `app.json` | Value | Matches code usage? |
|---|---|---|
| `NSPhotoLibraryUsageDescription` (iOS) | "efred uses your photo library so you can set a profile picture." | Yes — the only image-picker call found is `launchImageLibraryAsync` (profile photo upload flow, §2.2). No camera usage (`launchCameraAsync`) was found anywhere in the app. |
| `expo-image-picker` plugin `photosPermission` | Same string, config-plugin form | Consistent with the above. |
| `READ_EXTERNAL_STORAGE` (Android) | — | Consistent with the photo-library-only usage above. |
| `ITSAppUsesNonExemptEncryption` | `false` | Declarative export-compliance flag; not independently verified against actual encryption usage in this pass. |
| Notifications | `expo-notifications` plugin declared; no custom Info.plist notification purpose string present | iOS does not require a custom Info.plist string for local/push notification permission prompts (the system provides its own dialog) — no gap identified here. |
| Camera | **Not declared** (`NSCameraUsageDescription` absent) | Consistent — no camera API call was found anywhere in the app. |
| Microphone / location / contacts / tracking (`NSUserTrackingUsageDescription`) | Not declared | No corresponding API usage found (no location, contacts, microphone, or ad-tracking code identified in this pass). |

**No mismatch was found** between declared iOS/Android permission purpose strings and actual code usage — the app only requests photo-library access, and only uses it for profile-picture selection.

---

## 5. User-Generated Content and Moderation

Two independent, differently-designed moderation systems exist — one for answers, one for comments.

### 5.1 Answers (`supabase/functions/moderate-answer/index.ts`)

1. **Heuristic word filter** — a small hardcoded list (`["fuck", "shit", "كس", "طيز"]`, `moderate-answer/index.ts:36`) is checked first via case-insensitive substring match. A match immediately sets `is_flagged: true` and rejects the answer, without calling the AI step.
2. **AI moderation** — for answers that pass the word filter, the function sends the full answer text, the question's `tier` (junior/standard/adult), and `language` to the **Anthropic Claude API** (model `claude-haiku-4-5-20251001`) with tier-specific rules (e.g. adult tier: "No CSAM, no instructions for harm, no targeted harassment"). The model's `{"approved": true/false, "reason": ...}` JSON response sets `answers.is_flagged`.
3. **Fail-open on error** — if the Anthropic API call throws (network error, malformed response, etc.), the code explicitly **auto-approves the answer** (`is_flagged: false`) rather than blocking it, with the stated rationale "don't block users" (`moderate-answer/index.ts:98-108`). This means a moderation-service outage silently disables AI moderation for the duration of the outage, with no record other than server logs.
4. **Report-based auto-hide** — independent of the above, any answer accumulating **3 or more reports** (via `reports.report_answer` RPC) is automatically set `is_flagged = true` by a database trigger (`supabase/sql/reports.sql:130-148`), hiding it pending admin review, without requiring an admin to act first.
5. **Admin review queue** — admins see all `status='pending'` reports (`get_pending_reports()`) and can either **dismiss** (restores the answer, resets its report count to 0) or **remove** (keeps it flagged/hidden) via `admin_review_report()` (`supabase/sql/reports.sql:200-308`).

### 5.2 Comments (`supabase/sql/comments.sql`)

Comments use a separate, simpler pipeline — they are **not** sent to the Anthropic API:

1. **Database-level word filter** — a `banned_words` table (13 seeded words spanning English, German, and Arabic profanity/slurs) is checked via `check_comment_text()` before a comment is ever written; a match rejects the comment outright (`comments.sql:192-230`).
2. **Rate limiting** — 20 comments per hour per user, enforced via the same rate-limit mechanism used elsewhere in the app.
3. **Report-based auto-hide** — `comment_reports` mirrors the answers' 3-report auto-hide trigger exactly (same threshold, same mechanism).

### 5.3 Blocking

`blocked_users` (`supabase/sql/comments.sql`) is a server-side, persisted table (`blocker_user_id`, `blocked_user_id`). Blocking a user hides their answers and comments from the blocker across the Feed, Heute (daily), and Party screens (implemented client-side by filtering already-fetched results against the blocked-id set, and server-side in `get_feed`'s query). No "unblock" UI was found in the files reviewed — **GAP**, not confirmed either way from a full UI audit.

### 5.4 Appeals

**No appeal mechanism was found anywhere in the codebase.** There is no user-facing flow to contest a removed/hidden answer or comment, a block, or any other moderation action — search for appeal-related terms and UI screens found nothing. If one exists, it is not implemented in code reviewed here.

---

## 6. Content Mentioning Real People

A repository-wide search of the question bank (all `supabase/sql/*_seed.sql` / `*_content.sql` files) for named real individuals — covering current and recent heads of state/government, prominent tech executives, and a broad list of celebrities — found references to **two named real individuals**, both confined to `supabase/sql/debate_questions_seed.sql` (a "debate" category batch of hypothetical "what if" questions; an identical draft copy of the same content also exists in the documentation file `REVIEW_E_sql.md`, not a separate live dataset):

**Donald Trump** — named in 5 questions:
1. "What if you had Trump's job for one day — what would you do first?" (`debate_questions_seed.sql:17`)
2. "What if Trump was an animal — which one?" (`debate_questions_seed.sql:18`)
3. "What if Trump had become a TikToker instead of president?" (`debate_questions_seed.sql:19`)
4. "What if Trump and Elon Musk swapped jobs for a week?" (`debate_questions_seed.sql:20`)
5. "What if Trump won the Nobel Peace Prize?" (`debate_questions_seed.sql:36`, tagged `tier='adult'`)

**Elon Musk** — named in 2 questions:
1. "What if Trump and Elon Musk swapped jobs for a week?" (same row as above, `debate_questions_seed.sql:20`)
2. "What if Elon Musk offered you a seat to Mars — would you go?" (`debate_questions_seed.sql:58`)

No other named real individual (politician, celebrity, or public figure) was found in any scripted question text across the files searched, including the "impostor" mode's question pairs, "confession"/"judgment"/"perspective" content, and the hardcoded question seed. One "impostor" mode question pair asks generically "Which celebrity alive today would you invite to dinner?" (`supabase/sql/impostor_pairs.sql`) — this does not itself name a real person, but invites the **player's own free-text answer** to name one, which is user-generated content rather than scripted app content.

**GAP:** this search covered version-controlled seed files only. It did not query the live `questions` table directly, so any questions added later via the admin panel (which allows admins to create/edit question text outside these seed files) were not covered.

---

## Summary of explicit unknowns / gaps for legal review

- Transitive (non-direct) npm dependency licences were not audited.
- No licence, attribution, or provenance record exists for any companion artwork, `icon.png`/`splash.png`, or the five production sound effects.
- Whether EAS uses Expo-managed or self-hosted signing credentials was not determinable from the repo.
- No live-database query was run — findings on personal data, orphaned rows from deletion bugs, and question-bank content are based on schema/code, not live data.
- The actual text of the ~100 `couple_*` category questions (used across the 4 couple-mode levels / 8 sub-levels) is not present in any version-controlled file and could not be reviewed.
- Whether a user can "unblock" another user was not confirmed either way.
- Whether the account-deletion foreign-key failures described in §2.4 have actually occurred for real users was not checked.
