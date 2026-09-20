# EFRED — First Tester Round: Checklist

For the people testing the app. Takes about 10–15 minutes. Read `TESTER_ROUND_RELEASE_NOTES.md` first if you haven't — it explains what's changed and what's already known to be a bit rough.

## Before you report anything

For every "if it fails" below, please include:
- **What screen** you were on (tab name, e.g. "Heute", "Feed")
- **What you tapped/typed**
- **What happened instead** of the expected result
- **Device + how you're running the app** (e.g. "iPhone 14, TestFlight build" or "Android, Expo Go" — this matters a lot, see the Troubleshooting section)
- A screenshot if you can

---

## 1. Guest onboarding

| Action | Expected result |
|---|---|
| Open the app for the very first time | You see a short intro, then a language picker (DE/AR/EN) |
| Pick a language and continue | You land on the **Heute** tab, with no login/signup wall — you should never be forced to create an account just to see the app |

**If it fails:** report exactly which screen you got stuck on, and whether there was any error message or just nothing happened.

## 2. Guest answer / signup flow

| Action | Expected result |
|---|---|
| As a guest (not logged in), on Heute, tap into the answer box and start typing | Nothing blocks you from typing |
| Tap **Submit** without an account | A "save your progress" prompt appears, offering to create an account — your typed answer is **not** lost |
| Create an account from that prompt | You're returned to the same question with your answer still in the text box, ready to submit for real |
| Alternatively: type an answer as a guest and just let the 90-second timer run out | You should see the **same** "create an account" prompt — not a fake "success" screen |

**If it fails:** report whether you saw NO prompt at all (silent failure), or whether your typed text was lost, and whether this happened on submit vs. on timer expiry.

## 3. Daily Question

| Action | Expected result |
|---|---|
| Open Heute, look at the timer once you start typing | Counts down from **90 seconds** (not less) |
| Type a long answer | You can type up to **150 characters**; the counter turns amber, then red as you approach the limit |
| Submit a real answer (as a logged-in user) | You briefly see an XP badge, then land on a results screen showing your own answer plus others' |
| Check your streak | If you already had a streak going, you should see a small flame icon with your day count; if you just extended a multi-day streak, a brief "🔥 X-day streak!" toast should flash near the bottom of the screen |

**If it fails:** note the exact timer value you saw at the start, the exact character count where typing stopped (if it stopped early), and whether you reached the results screen at all.

## 4. Skip

| Action | Expected result |
|---|---|
| On an unanswered Daily Question, tap "Überspringen" / Skip | A brief confirmation toast appears, and you move to the next question (or an end-of-day screen if it was the last one) |
| Try to skip a second question the same day | You should be blocked/told you've already used today's skip |

**If it fails:** report whether skip silently did nothing, or whether it let you skip more than once in a day.

## 5. Feed — Following / For You

| Action | Expected result |
|---|---|
| Open the Feed tab as a guest | You see a clear message explaining an account is needed, with a button to sign up — **not** a blank empty list |
| Open Feed as a logged-in user who follows nobody yet | A clear "you're not following anyone" message with a button to find people — not a blank list |
| Open Feed once you follow at least one person who has answered | Their answers appear in "Following" |
| Switch to "For You" | Some content should appear (or its own distinct "nothing here yet" message) |
| Turn off wifi/data and pull to refresh, or catch it if a load ever fails | You should see an actual error message with a **Retry** button — not a permanently blank screen |

**If it fails:** say which of the two tabs, and whether you saw a blank screen with no explanation vs. an actual error.

## 6. Reaction

| Action | Expected result |
|---|---|
| Tap a reaction emoji on someone else's answer (logged in) | It highlights immediately, no waiting |
| Try reacting as a guest | A "create an account" prompt appears instead of the reaction happening |

**If it fails:** report if the reaction silently did nothing, or if it appeared to work but then reverted.

## 7. Comment

| Action | Expected result |
|---|---|
| Post a comment on an answer (logged in) | It appears in the thread right away |
| Try posting something with obvious profanity | You should get a specific message about disallowed language, not a generic error |
| Try commenting as a guest | A "create an account" prompt appears instead |

**If it fails:** report the exact text you tried to post and the exact error (or lack of one).

## 8. Follow

| Action | Expected result |
|---|---|
| Follow another player from their profile or an answer card | The button switches to "Following" immediately |
| Try following as a guest | A "create an account" prompt appears instead |

**If it fails:** report whether the button changed state but nothing actually happened (check if they show up in Feed later).

## 9. Share

**Note:** the image share only works in a real build, not Expo Go — see Troubleshooting below before reporting this as broken.

| Action | Expected result |
|---|---|
| After answering, tap "Teilen" (Share) | Your device's native share sheet opens with an image of your answer |
| Look at the shared image | It should have a small link/text near the bottom pointing back to EFRED |
| If the image share fails for any reason | You should still get a fallback plain-text share (question + your answer), not nothing |

**If it fails:** report whether nothing happened at all (no share sheet), vs. the share sheet opening but with no image.

## 10. Notifications

| Action | Expected result |
|---|---|
| After your first answer, look for a notification opt-in prompt | A friendly "want to be reminded?" prompt should appear once |
| Accept it | Your device's real OS permission dialog appears |
| Have another tester follow you or react to your answer | You should receive a push notification |
| Tap that push notification | It should open the app directly to that follower's profile, or directly to the reacted-to answer — **not just the app's home screen** |

**If it fails:** report whether the push arrived at all, and if it did, exactly where tapping it took you.

---

## Troubleshooting

**Image sharing doesn't work / crashes.** This is expected if you're running the app through **Expo Go** — image capture for sharing needs a real build (TestFlight / an installed APK). Text-only sharing should still work in Expo Go. Tell us which one you're using when you report anything share-related.

**Notification permission prompt never appears, or notifications never arrive.**
1. Check your phone's own Settings → Notifications → EFRED isn't disabled at the OS level.
2. Check the in-app Settings screen — is the reminder toggle actually on?
3. Note whether you denied the permission the first time it was asked — some devices won't re-prompt automatically after a denial.

**Guest vs. logged-in confusion.** As a guest you can: browse Heute, read the Daily Question, peek at others' answers, browse Feed content once you're logged in. As a guest you **cannot**: submit a real Daily Question answer, react, comment, or follow — all four should show a friendly "create an account" prompt, never a silent failure or a crash.

**Reporting a broken deep link (share link or notification tap):** please note (a) which action produced the link (share vs. notification), (b) whether you already had EFRED installed on that device, (c) what actually happened when you tapped it (nothing / opened a browser / opened the app to the wrong screen), and (d) your platform (iOS/Android).

**Reporting a missing or wrong analytics event:** you as a tester won't be able to see analytics events directly — that's a developer-side check (see `ANALYTICS_VERIFICATION.md`). If you suspect something didn't get tracked (e.g. you're sure you skipped a question but suspect it wasn't logged), just note the exact action and time you did it, and pass that along — a developer will look it up.
