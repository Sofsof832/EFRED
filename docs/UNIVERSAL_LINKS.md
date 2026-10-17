# Universal Links / Share Links — status and remaining steps

Status: **prepared, NOT enabled.** Nothing in `app.json` was changed for this.

## Current state (works today)

- Share links and notification taps use the custom scheme `efred://` (`app.json` → `scheme: "efred"`):
  - `efred://answer/<id>` → `app/answer/[id].tsx` (`lib/share.ts` `answerDeepLink`)
  - `efred://player/<id>` → `app/player/[id].tsx` (`lib/share.ts` `profileDeepLink`)
  - `efred://reset-password` → password reset (`lib/deepLinks.ts`)
- Limitation: a person **without** the app who taps a shared `efred://` link gets nothing (no web fallback, no App Store redirect). Not an App Review requirement — a growth issue (P1).

## Why it is not enabled yet

1. **No suitable domain.** The only web presence is `https://sofsof832.github.io/EFRED/` (a GitHub Pages *project* page). Apple fetches the association file from the **domain root**: `https://<domain>/.well-known/apple-app-site-association`. A project page under `/EFRED/` cannot serve that path; only the user-site repository `sofsof832.github.io` (or a custom domain) could.
2. **Build risk.** Adding `ios.associatedDomains` adds the *Associated Domains* capability to the App ID. The last iOS build log showed EAS skipping Apple-side validation in non-interactive mode ("Skipping Provisioning Profile validation on Apple Servers because we aren't authenticated"). A capability change without an interactive credentials sync is likely to fail the next production build.

## Steps to enable (manual, outside this repo)

1. Choose the domain — recommended: a custom domain (e.g. `efred.app`) pointed at GitHub Pages or any static host. Alternative: the `sofsof832.github.io` user-site repo.
2. Publish `docs/universal-links/apple-app-site-association` (prepared, Team ID `9742822G96`, bundle `app.efred.mobile`) at
   `https://<domain>/.well-known/apple-app-site-association`
   - served over HTTPS, no redirect, `Content-Type: application/json`, no `.json` extension.
   - GitHub Pages: add an empty `.nojekyll` file at the repo root so `.well-known/` is published.
3. Publish simple fallback pages for `https://<domain>/answer/*` and `https://<domain>/player/*` (e.g. "Open in EFRED" + App Store link) for people without the app.
4. Only then, in `app.json`:
   ```json
   "ios": { "associatedDomains": ["applinks:<domain>"] }
   ```
   and run the next iOS build **interactively** (`eas build --platform ios --profile production` without `--non-interactive`) so EAS can enable the capability and regenerate the provisioning profile.
5. Switch `lib/share.ts` `answerDeepLink` / `profileDeepLink` to `https://<domain>/answer/<id>` and `https://<domain>/player/<id>`. Keep `efred://` working — expo-router handles both (`app/_layout.tsx` already routes `/answer/` and `/player/` and exempts them from the onboarding redirect).
6. Verify with Apple's validator / `swcutil` on a device, then test a link from Notes/Messages with the app installed and uninstalled.
