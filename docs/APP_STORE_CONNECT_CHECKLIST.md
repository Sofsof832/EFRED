# EFRED — App Store Connect checklist (iOS 1.0.0)

Legend: **DONE** = verified in the repo/EAS · **MANUAL** = needs an action in App Store Connect (or another dashboard) that cannot be done from the repository. Nothing marked MANUAL has been done.

| Item | Status | Value / action |
|---|---|---|
| Bundle ID | DONE | `app.efred.mobile` (`app.json`) |
| Version | DONE | `1.0.0` (`app.json` `expo.version`; also the OTA `runtimeVersion`, policy `appVersion`) |
| Build number | DONE (auto) | Managed remotely by EAS (`appVersionSource: remote`, `autoIncrement`). Last iOS build: **23** (2026-09-30) — **predates the release-blocker fixes; a new build is required** (will be 24+). |
| Export compliance / encryption | DONE | `ITSAppUsesNonExemptEncryption: false` (HTTPS only, no custom crypto) |
| App Privacy (nutrition label) | MANUAL | See "App Privacy answers" below |
| Privacy Policy URL | MANUAL (publish update) | `https://sofsof832.github.io/EFRED/privacy-policy.html` — reachable; **Sentry section must be added first** (`docs/legal/PRIVACY_POLICY_UPDATE.md`) |
| Support URL | MANUAL | App Store Connect requires a URL. Suggest `https://sofsof832.github.io/EFRED/terms-of-service.html#contact` or a small support page that shows `Alswedsofyan@gmail.com`. In-app: Settings → Support & contact (DONE). |
| Marketing URL | MANUAL (optional) | Only if a landing page exists |
| Age rating questionnaire | MANUAL | See "Age rating" below |
| Review account + notes | MANUAL | Create the two accounts and paste the notes from `docs/APP_STORE_REVIEW.md` |
| Review attachment | MANUAL | Screen recording of one full Party round |
| Screenshots | MANUAL | Required sizes: 6.9" (or 6.7") iPhone; 13" iPad only if iPad support stays enabled (`supportsTablet: true` in `app.json` → iPad screenshots are then **required**) |
| App description | MANUAL | Should mention: daily questions, social feed, party games, companion; community rules / reporting |
| Keywords | MANUAL | max. 100 characters |
| Primary / secondary category | MANUAL | Suggestion: Social Networking / Games → Trivia or Word |
| Copyright | MANUAL | e.g. `2026 <legal name>` |
| Contact information (review) | MANUAL | Name, phone, email of the person App Review can reach |
| Sign in with Apple | DONE (not required) | Email/password only, no third-party login |
| Account deletion in app | DONE (code) | Settings → Delete account; requires the SQL + `delete-account` deploy (see final report) |

## App Privacy answers (App Store Connect → App Privacy)

"Do you or your third-party partners collect data from this app?" → **Yes**.
Tracking (ATT / "used to track you"): **No** for every type below — no ad SDKs, no cross-app tracking, no data brokers.

| Data type (Apple's category) | Collected | Linked to user | Purposes |
|---|---|---|---|
| Contact Info → Email Address | Yes | Yes | App Functionality (account) |
| Contact Info → Name | Yes (username / display name) | Yes | App Functionality |
| User Content → Photos or Videos | Yes (profile picture) | Yes | App Functionality |
| User Content → Other User Content | Yes (answers, comments, profile questions, reactions) | Yes | App Functionality |
| Identifiers → User ID | Yes (Supabase user id; also sent to Sentry) | Yes | App Functionality, Analytics, App Functionality → diagnostics |
| Identifiers → Device ID | Yes (Expo/APNs push token) | Yes | App Functionality (push notifications) |
| Usage Data → Product Interaction | Yes (`analytics_events`, `feed_impressions`) | Yes | Analytics, App Functionality (feed ranking) |
| Diagnostics → Crash Data | Yes (Sentry) | **Yes** (Sentry user id is set) | App Functionality |
| Diagnostics → Performance Data | Yes (Sentry, 5 % traces) | **Yes** | App Functionality |
| Diagnostics → Other Diagnostic Data | Yes (Sentry breadcrumbs: screen route, warnings/errors) | **Yes** | App Functionality |
| Location, Contacts, Health, Financial, Browsing/Search History, Sensitive Info | No | — | — |

Third parties to keep in mind for these answers: Supabase (backend), Sentry (diagnostics, EU), Expo push service + APNs (push). **Not** Anthropic (no answer text leaves Supabase).

## Age rating — analysis (no number guessed)

Evidence (live database, read-only, 2026-10-04 — active questions, excluding user profile questions):

- ~2,000 active questions; categories: general (1,113), funny, science, philosophy, sport, food/travel, history/culture, **love** (100), debate (97 standard + **13 "adult"** — these are political/geopolitical "what if" questions, e.g. Middle-East conflict, borders), fantasy, impostor, **couple** (100; icebreaker / *flirt* / closer / deep — flirt questions are suggestive-romantic, e.g. "What do you wear to impress me?", not sexual).
- Keyword scan of active questions: ~10 mention death/violence (hypotheticals), ~10 religion/politics, ~8 betting/gambling wording, 1 drugs/alcohol, 1 sexual/intimate. No explicit sexual content, no graphic violence found in the scan. The repo files `Dark Humor Questions.md` / `Provokante Fragen.md` are source material; check which of them were imported (no "dark humor" category exists live).
- **User-generated content** with strangers: answers, comments, profile questions, follows, reactions, open Party rooms (joinable by code, including guests). Filtered (word list), reportable, blockable, moderated by an admin.
- The Terms of Service already set a **minimum age of 17**.

Questionnaire answers this supports (verify the wording in the current App Store Connect questionnaire):
- Profanity or crude humor: **Infrequent/Mild** (humor questions; profanity is filtered but UGC can contain mild language).
- Mature/suggestive themes: **Infrequent/Mild** (couple "flirt" level, love category).
- Horror/fear, realistic violence: **Infrequent/Mild** at most (hypothetical "what if" questions only).
- Alcohol/drugs, gambling (simulated): **None or Infrequent/Mild** — no gambling mechanics; only question wording.
- Sexual content/nudity: **None** (forbidden by the Terms; filtered and reportable).
- **User-generated content / user-to-user interaction: Yes** (this is the deciding factor).

Recommendation: answer the questionnaire truthfully as above and **align the minimum age in the Terms with the rating App Store Connect calculates** — i.e. if the result is lower than 17+, either keep the Terms' 17 (stricter is allowed) or deliberately lower it; if Apple's result is 18+, raise the Terms to 18. Do not pick a lower rating than the content and the UGC answers produce.

## TestFlight

| Item | Status |
|---|---|
| Build with all fixes | MANUAL — new EAS iOS build after the SQL + Edge Function deploy (see final report) |
| Beta App Description, Feedback email, What to Test | MANUAL — reuse the review notes; "What to Test": Party modes (all 6), reporting/blocking, account deletion |
| External testers | MANUAL — the first build of a version goes through TestFlight Beta Review; it needs the demo account + notes too |
