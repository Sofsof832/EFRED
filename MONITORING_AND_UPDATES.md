# Monitoring (Sentry) & OTA Updates (expo-updates)

Launch Readiness P0 #1 + #2. No secrets in this repo — every value below
lives in EAS environment variables or Supabase secrets.

## Environment variables

### EAS (`eas env:create` / expo.dev → Project → Environment variables)

| Variable | Environments | Visibility | Used by |
|---|---|---|---|
| `EXPO_PUBLIC_SUPABASE_URL` | production, preview | plain | already set (production) |
| `EXPO_PUBLIC_SUPABASE_ANON_KEY` | production, preview | plain | already set (production) |
| `EXPO_PUBLIC_SENTRY_DSN` | production, preview | plain (a DSN is public by design) | `lib/sentry.ts` — baked into the JS bundle |
| `SENTRY_AUTH_TOKEN` | production, preview | **secret** | source-map / debug-symbol upload during `eas build` |
| `SENTRY_ORG` | production, preview | plain | same — org slug (not set in app.json on purpose) |
| `SENTRY_PROJECT` | production, preview | plain | same — project slug |

Without `SENTRY_AUTH_TOKEN` the native upload step can fail the build. If a
build must go out before Sentry is set up, set `SENTRY_DISABLE_AUTO_UPLOAD=true`
for that build (errors still get reported, just unsymbolicated).

`EXPO_PUBLIC_*` values are inlined at **bundle time**. They must be present
for `eas build` (EAS env vars) **and** for `eas update` (see below) — an OTA
bundle built without `EXPO_PUBLIC_SENTRY_DSN` silently ships without Sentry.

Only `production` currently has EAS env vars; `preview` builds need the same
set before they report anything.

### Supabase Edge Functions (`supabase secrets set ...`)

| Secret | Used by |
|---|---|
| `SENTRY_DSN` | `supabase/functions/_shared/sentry.ts` (room-actions, notify-engagement). Can be a separate Sentry project from the app. Unset = no-op. |
| `SENTRY_ENVIRONMENT` | optional, defaults to `production` |

Deploy after setting it: `supabase functions deploy room-actions` and
`supabase functions deploy notify-engagement` (both bundle `_shared/`).

## Release identity in Sentry

- Native release/dist come from the SDK itself: `app.efred.mobile@<version>+<build number>`.
  EAS increments the build number remotely (`appVersionSource: remote`).
  Nothing is hardcoded.
- Platform (ios/android), OS and device are automatic.
- OTA identity is added as tags: `update_launch` (embedded/ota), `update_channel`,
  `runtime_version`, `update_id`. Filter by `update_id` to tell a regression shipped
  via `eas update` apart from the store binary.
- `environment` = the build's update channel (`production` / `preview`).
- `route` tag + navigation breadcrumbs = the screen. User = Supabase user id only
  (`sendDefaultPii: false`).

## OTA updates

- `runtimeVersion.policy = "appVersion"`: an update only reaches builds with the
  same `expo.version` (app.json, currently `1.0.0`).
  **Rule: any native change (new native package, config plugin, app.json native
  config, Expo SDK bump) → bump `expo.version` and ship a store build.**
  JS/asset-only changes → `eas update`.
- Channels (eas.json): `development`, `preview`, `production` — each build profile
  pulls its own channel.
- Builds made **before** expo-updates was added can never receive OTA updates;
  only the next store build onward can.

### Publishing an update

```bash
# --environment makes eas update bundle with the EAS env vars (EXPO_PUBLIC_*),
# same as the store build — no need to touch the local .env.local
eas update --channel production --environment production --message "..."
# then source maps for that update:
npx sentry-expo-upload-sourcemaps dist        # needs SENTRY_AUTH_TOKEN/ORG/PROJECT in the shell
```

## Not covered here

- Party reconnect / background recovery (Launch Readiness P0 #3).
- Sentry is a new processor of personal data (user id, device info, IP):
  privacy policy + LEGAL_INVENTORY.md need an entry, and the Sentry data
  region (EU vs US) should be chosen deliberately when creating the project.
