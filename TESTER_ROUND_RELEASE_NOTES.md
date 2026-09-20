# EFRED — First Tester Round: Release Notes

What to tell testers before they start, and what the team should already know going in.

## What's unchanged

- **Feed ranking (Following and For You) has not been touched.** Nothing about what order answers appear in, or which answers get surfaced, changed in this round. If a tester has ranking feedback, it's evaluating the existing ranking, not something new.
- No product behavior, UX, or UI changed as part of preparing this test round — only documentation was added.

## What's new / worth knowing about

- **Daily Question timer is 90 seconds** (previously 55s). Starts counting on the first keystroke, not on opening the question.
- **Daily Question answer limit is 150 characters** (previously 80).
- Guests can browse freely (Heute, peek at answers, Feed content once logged in) but need an account to actually submit an answer, react, comment, or follow — this is intentional, not a bug, and should always come with a friendly prompt rather than a silent block.
- A brief positive toast now appears when a tester genuinely extends a multi-day streak (separate from the existing "streak broken" screen).
- Notification taps now route to the actual relevant content (a follower's profile, or the reacted/commented-on answer) instead of just opening the app generically.
- Answer shares now carry a link back into EFRED printed on the shared image/text.

## Current known limitations (not blockers — testers can proceed, but shouldn't re-report these as new findings)

1. **Image sharing does not work in Expo Go** — it needs a real build (TestFlight / installed APK). Text-only share fallback still works everywhere.
2. **Shared links only work if the recipient already has EFRED installed.** There's no "app not installed → web page" fallback yet — no web domain is registered for that.
3. If today's Daily Question fails to load due to a real fetch error, it currently looks identical to "the admin hasn't published today's questions yet." Both show the same "coming soon" message.
4. The in-app notification center (bell icon) shows the same empty state for "genuinely no notifications" and "the fetch failed" — no distinct error/retry there yet.
5. Reactions and comments work normally and are fully saved, but are **not currently tracked as analytics events** (`reaction_added` / `comment_created` are defined but not wired). Don't expect to see them in the analytics event log — the real reaction/comment data itself is unaffected and lives in its own tables.
6. The standing daily reminder and the "remind me at midnight" (Cliffhanger) notifications don't carry any special routing data — tapping either one always opens the app's home tab (Heute), which is the intended behavior, not a bug.

## Analytics: still a small-sample baseline

Before this tester round, there was exactly **one** KPI snapshot in the system's entire history, with most metrics based on single-digit sample sizes (e.g. 5–8 users/events). This means:

- Don't treat any current KPI number as a stable baseline yet — it reflects whatever limited activity existed before real testers arrived.
- This tester round is expected to be the **first real activity** most of the recently-added funnel events (`daily_question_skipped`, `daily_answer_blocked_signup`, `daily_question_cta_viewed`, `daily_question_cta_clicked`) will have ever seen in production — see `ANALYTICS_VERIFICATION.md` to confirm they actually fired once testing is done.
- Wait for at least a few days of tester activity, spanning more than one UTC day, before drawing any conclusion from `get_kpi_trend()` — a single day's snapshot still can't show a real trend.

## Related documents

- `TESTER_CHECKLIST.md` — the actual step-by-step checklist for testers, plus troubleshooting.
- `ANALYTICS_VERIFICATION.md` — developer-side steps to confirm analytics events landed correctly after the round.
