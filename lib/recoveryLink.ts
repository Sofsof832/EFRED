// In-memory cache for the raw password-reset deep link URL. See the Bug #1
// note in app/_layout.tsx: the root layout's Linking 'url' listener is
// always mounted, so it never misses the event the way reset-password.tsx
// can on a warm start (the event fires before that screen mounts). The
// layout stashes the URL here via set(); reset-password.tsx should read it
// via consume() so a cached link isn't reused across separate reset flows.
let cachedUrl: string | null = null;

export const recoveryLink = {
  set(url: string) {
    cachedUrl = url;
  },
  get(): string | null {
    return cachedUrl;
  },
  consume(): string | null {
    const url = cachedUrl;
    cachedUrl = null;
    return url;
  },
};
