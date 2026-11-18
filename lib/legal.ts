// lib/legal.ts
// Shared URLs for the legal documents linked from app/settings.tsx and the
// signup screen (app/(tabs)/profile.tsx).
export const PRIVACY_POLICY_URL = "https://sofsof832.github.io/EFRED/privacy-policy.html";
export const TERMS_OF_SERVICE_URL = "https://sofsof832.github.io/EFRED/terms-of-service.html";

// Public support contact (App Store Guideline 1.2 requires published contact
// information for apps with user-generated content) — the same address the
// Privacy Policy and Terms already list. Settings -> "Support & contact".
export const SUPPORT_EMAIL = "Alswedsofyan@gmail.com";

// Version of the Terms of Service / Privacy Policy a new account explicitly
// accepts at signup (checkbox, app/(tabs)/profile.tsx). Stored with the
// acceptance time in the auth user's metadata (auth.signUp). Bump this
// whenever the published texts change materially.
export const TERMS_VERSION = "2026-10-04";

// Minimum age from the Terms of Service. Checked at signup (lib/ageGate.ts).
export const MIN_AGE = 17;
