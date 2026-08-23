// lib/deepLinks.ts
// Single source of truth for the app's password-reset deep link. Both the
// self-service "Passwort vergessen" flow (app/(tabs)/profile.tsx) and the
// admin-triggered reset (supabase/functions/admin-reset-password) pass this
// same URL as `redirectTo` to Supabase Auth, so a link generated either way
// always lands on the same screen — app/reset-password.tsx, via the "efred"
// scheme registered in app.json.
//
// Deliberately a fixed literal, NOT expo-linking's Linking.createURL(): this
// codebase's admin panel runs on react-native-web (see the repeated
// "Alert.alert is a total no-op on web" comments in app/(tabs)/admin/
// index.tsx), and Linking.createURL resolves to an http(s) page URL on web,
// not the mobile scheme — an admin triggering a reset from a browser would
// otherwise email the target a link their phone can't open. A fixed
// "efred://..." literal is correct regardless of which platform initiated
// the request, at the cost of not working inside Expo Go (whose URLs are
// exp://<ip>:port/--/... and can't be added to Supabase's redirect allow
// list anyway, since they rotate). Test this flow with a dev-client or
// standalone/EAS build, not Expo Go.
//
// supabase/functions/admin-reset-password/index.ts hardcodes this exact
// same string independently (Deno can't import this file) — keep the two
// in sync if the path ever changes.
export const RESET_PASSWORD_REDIRECT_URL = "efred://reset-password";
