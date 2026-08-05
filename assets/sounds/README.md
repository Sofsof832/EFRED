# assets/sounds/

Short one-shot SFX, each mapped to a `SoundName` in `lib/sound.ts`.

| File | Role | Duplicate-checked |
|---|---|---|
| `submit.mp3` | answer sent | ✅ distinct (see below) |
| `vote.mp3` | vote cast | ✅ distinct |
| `win.mp3` | round won | ✅ distinct |
| `levelup.mp3` | level up | ✅ distinct |
| `tick.mp3` | countdown last-5-seconds beep | ✅ distinct |
| `reaction.wav` | emoji reaction tapped | ⚠️ placeholder — see below |

Verified via MD5 on 2026-08-05: `submit.mp3`, `vote.mp3`, `win.mp3`,
`levelup.mp3`, and `tick.mp3` all hash differently from each other and from
`reaction`. No other duplicates exist in this folder.

## `reaction.wav` — placeholder, replace before launch

`reaction.mp3` was byte-identical to `submit.mp3` (same MD5) — almost
certainly copied over as a stand-in when the reaction feature was added and
never swapped for a real asset. Since no other sound file in the project fit
the role and no audio tooling (ffmpeg/sox) is available in this environment
to author a real one, it's replaced with `reaction.wav`, a tone generated
in Node (raw PCM written directly to a WAV container — no external audio
libraries): a 140ms mono sine sweep (700→1500Hz over the first ~18%) with a
3ms attack ramp and a fast exponential decay (rate 9). Good enough to make
reaction taps feel distinct from submits right now, but it's a synthesized
placeholder, not a designed SFX.

**Before launch, replace `reaction.wav` with a proper "pop/ping" asset:**
- Duration < 200ms
- Light, playful, high-pitched — should read as a quick tap acknowledgment,
  not a reward (contrast with `submit.mp3`'s fuller "answer confirmed" tone)
- Mono is fine; any format Metro bundles as an asset (`.mp3`, `.wav`, `.m4a`)
  works with `expo-av`'s `Audio.Sound.createAsync`
- Update the `require(...)` extension in `lib/sound.ts`'s `SOUND_SOURCES` if
  the replacement isn't also a `.wav`
