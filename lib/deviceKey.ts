// lib/deviceKey.ts
// A random, app-generated key per device/browser, used only so the
// Creator-Bühne can limit how often one device answers (the server hashes
// it again before storing). Not tied to the account, not an advertising
// id. Kept in AsyncStorage (localStorage on web); if storage fails a new
// key is made per session, which only makes the limit per session.
import AsyncStorage from "@react-native-async-storage/async-storage";

const KEY = "efred.deviceKey.v1";
let cached: string | null = null;

export function makeDeviceKey(rand: () => number = Math.random): string {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let out = "";
  for (let i = 0; i < 24; i++) out += chars[Math.floor(rand() * chars.length) % chars.length];
  return out;
}

export async function getDeviceKey(): Promise<string> {
  if (cached) return cached;
  try {
    const stored = await AsyncStorage.getItem(KEY);
    if (stored && /^[A-Za-z0-9_-]{8,64}$/.test(stored)) {
      cached = stored;
      return stored;
    }
  } catch { /* fall through to a fresh key */ }
  cached = makeDeviceKey();
  try { await AsyncStorage.setItem(KEY, cached); } catch { /* session-only key */ }
  return cached;
}
