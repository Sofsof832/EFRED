// lib/recoveryLink.ts
// Warm-start cache for password-reset deep-link URLs.
//
// Root cause of Bug #1 ("Password-Reset-Link ungültig" on warm starts):
// When the app is already running and the user taps the recovery email link,
// the OS delivers the URL and Expo Router navigates to /reset-password — but
// by the time that screen mounts and its useEffect runs, the Linking 'url'
// event has already fired. Linking.getInitialURL() returns the original
// cold-start URL (not the recovery link), so parseRecoveryLink() never sees
// the tokens, and the 2.5s timeout fires the "invalid" state.
//
// Fix: _layout.tsx's Linking listener (always mounted) catches the URL first
// and stores it here. reset-password.tsx calls consume() on mount to get the
// URL before falling back to Linking.getInitialURL(). The value is cleared
// on consume() so it can't be replayed to a second session.
let _url: string | null = null;

export const recoveryLink = {
  /** Called by _layout.tsx's warm-start url listener. */
  set: (url: string): void => {
    _url = url;
  },
  /** Called by reset-password.tsx on mount — clears the cache after reading. */
  consume: (): string | null => {
    const u = _url;
    _url = null;
    return u;
  },
};
