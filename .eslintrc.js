// Minimal ESLint config for this Expo project — composes the existing
// eslint-config-expo dependency (already covers TypeScript/React/React
// Hooks/Expo-specific rules) rather than layering on extra rulesets.
module.exports = {
  extends: ["expo"],
  ignorePatterns: [
    "/dist/*",
    "/web-build/*",
    "/.expo/*",
    // Deno Edge Functions — a separate runtime with its own URL-based
    // module resolution (https://deno.land/..., https://esm.sh/...), not
    // Node/npm packages. eslint-plugin-import's resolver can't (and
    // shouldn't) resolve these; they're not part of the Expo app bundle
    // this config is scoped to.
    "/supabase/functions/*",
  ],
};
