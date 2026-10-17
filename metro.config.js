// Expo's default Metro config, wrapped by Sentry so every bundle (EAS
// build and `eas update`) carries debug IDs — that's what lets Sentry
// match an uploaded source map to a crash without a manual release/dist.
const { getSentryExpoConfig } = require("@sentry/react-native/metro");

const config = getSentryExpoConfig(__dirname);

module.exports = config;
