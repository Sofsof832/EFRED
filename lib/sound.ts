// lib/sound.ts
// Short one-shot sound effects, each paired with an existing haptic call
// (lib/haptics.ts) at the same six moments — see the safeImpact/
// safeNotification call next to every playSound() call site. No-op on web
// (same Platform.OS gate as lib/haptics.ts) and gated by the player's
// "Soundeffekte" toggle in Profile settings (useSoundStore, default on).
//
// Files in assets/sounds/ (short, well under 1s):
//   submit.mp3    - answer sent
//   vote.mp3      - vote cast
//   win.mp3       - round won
//   levelup.mp3   - level up
//   tick.mp3      - countdown last-5-seconds beep
//   reaction.wav  - emoji reaction tapped; a synthesized placeholder pop
//                   (was byte-identical to submit.mp3 — see
//                   assets/sounds/README.md for why it's .wav and what
//                   should replace it before launch)
// getSound's try/catch still guards each load so a corrupt or missing
// asset degrades to a no-op instead of crashing.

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
  reaction: require("../assets/sounds/reaction.wav"),
};

// Loaded lazily (first playSound() call for a given name) rather than all
// six up front, so a screen that never plays e.g. 'levelup' never even
// attempts it. Cached afterwards — creating a fresh Sound per tap would
// mean a decode on every countdown tick.
const preloaded = new Map<SoundName, Audio.Sound>();
// Names that failed to load (placeholder/missing/invalid asset) —
// remembered so a broken sound only logs once, not on every call.
const failed = new Set<SoundName>();

// Audio.setAudioModeAsync is called once at app startup (app/_layout.tsx),
// not here — this file only ever plays sounds, it doesn't own session setup.
// playsInSilentModeIOS is false there, so this still silences correctly
// when the iOS hardware ring/silent switch is on (haptics alone still fire).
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
    console.error(`[sound] "${name}" failed to load —`, err);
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
    console.error(`[sound] playSound("${name}") failed:`, err);
  }
}
