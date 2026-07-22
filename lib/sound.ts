// lib/sound.ts
// Short one-shot sound effects, each paired with an existing haptic call
// (lib/haptics.ts) at the same six moments — see the safeImpact/
// safeNotification call next to every playSound() call site. No-op on web
// (same Platform.OS gate as lib/haptics.ts) and gated by the player's
// "Soundeffekte" toggle in Profile settings (useSoundStore, default on).
//
// Files needed in assets/sounds/ (short, well under 1s, .mp3):
//   submit.mp3    - answer sent
//   vote.mp3      - vote cast
//   win.mp3       - round won
//   levelup.mp3   - level up
//   tick.mp3      - countdown last-5-seconds beep
//   reaction.mp3  - emoji reaction tapped
// The requires below already point at these paths — right now they're
// text placeholders (not real audio), not missing files, so Metro can
// still bundle them. Loading one fails at runtime instead, and that
// failure is swallowed (see getSound's try/catch) so nothing crashes or
// blocks before the real files are dropped in.

import { Platform } from "react-native";
import { Audio, type AVPlaybackSource } from "expo-av";
import { useSoundStore } from "../store";

export type SoundName = "submit" | "vote" | "win" | "levelup" | "tick" | "reaction";

const SOUND_SOURCES: Record<SoundName, AVPlaybackSource> = {
  submit: require("../assets/sounds/submit.mp3"),
  vote: require("../assets/sounds/vote.mp3"),
  win: require("../assets/sounds/win.mp3"),
  levelup: require("../assets/sounds/levelup.mp3"),
  tick: require("../assets/sounds/tick.mp3"),
  reaction: require("../assets/sounds/reaction.mp3"),
};

// Loaded lazily (first playSound() call for a given name) rather than all
// six up front, so a screen that never plays e.g. 'levelup' never even
// attempts it. Cached afterwards — creating a fresh Sound per tap would
// mean a decode on every countdown tick.
const preloaded = new Map<SoundName, Audio.Sound>();
// Names that failed to load (placeholder/missing/invalid asset) —
// remembered so a broken sound only logs once, not on every call.
const failed = new Set<SoundName>();

// No Audio.setAudioModeAsync call here — the expo-av default already
// silences playback when the iOS hardware ring/silent switch is on, which
// is the right behavior for "subtle" effects like these (haptics alone
// still fire). Flip on playsInSilentModeIOS only if that default turns
// out to be unwanted.
async function getSound(name: SoundName): Promise<Audio.Sound | null> {
  if (failed.has(name)) return null;
  const existing = preloaded.get(name);
  if (existing) return existing;
  try {
    const { sound } = await Audio.Sound.createAsync(SOUND_SOURCES[name], { shouldPlay: false });
    preloaded.set(name, sound);
    return sound;
  } catch (err) {
    failed.add(name);
    console.log(`[sound] "${name}" not available yet (add a real assets/sounds/${name}.mp3) —`, err);
    return null;
  }
}

export async function playSound(name: SoundName): Promise<void> {
  if (Platform.OS === "web") return;
  if (!useSoundStore.getState().soundEffectsEnabled) return;
  try {
    const sound = await getSound(name);
    if (!sound) return;
    await sound.setPositionAsync(0);
    await sound.playAsync();
  } catch (err) {
    console.log(`[sound] playSound("${name}") failed:`, err);
  }
}
