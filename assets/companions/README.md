# assets/companions/

Companion artwork (`anka`/`dschinn`/`layla`/`saqr`/`fanak`, each with 5
evolution stages + a showcase background) plus `efred_universe.png` (the
Party lobby background).

## Placeholder: `fanak_1…5.png` + `fanak_showcase_bg.png`

Fanak (الفنك, the fennec fox) is the fifth companion — fed by the 😈
"fies & frech" reaction (style `cheeky`, see
`supabase/sql/cheeky_reaction.sql`). The current files are **vector
placeholders drawn in code**, so the app is complete today but they look
flatter than the painted four. Replace them 1:1 — same file names, same
framing (transparent background, character centred, ~420 px tall, paws on
the bottom edge, roughly 0.7–0.8 width:height) — and no code changes are
needed. The showcase background is a 1140×406 wide banner, no character.

**Character:** a trickster, never scary — sly, cheeky, fun to be "roasted"
by. A literal devil was avoided on purpose (sensitive for the Arabic-
speaking audience) and a joker would overlap with Dschinn's jester hat, so
the "evil" reads only through small horns, a fang smirk and fox-fire.
Palette: magenta fur (#9D174D, highlights #DB2777) with a cream chest and
inner ears, acid-lime eyes and fire (#A3E635 / #BEF264 / core #F7FEE7),
dark plum accents (#4A044E). The in-app effects (lime fox-fire wisps, plum
smoke, ♠ sparks) are drawn separately in `components/CompanionFX.tsx` —
don't paint large effects into the PNGs.

**Prompts** (one per stage; the style line is shared — attach
`dschinn_3.png` as the style reference if the tool allows it):

> Style: glossy painted cartoon mascot, soft 3D shading, warm dark outline,
> vibrant saturated colours, a few tiny floating sparks, full body, centred,
> transparent background, no text — same style as the reference image.

1. `fanak_1.png` — *Prank Pup*: a tiny chibi fennec fox pup sitting, huge
   oversized ears, big round shiny lime-green eyes, a small mischievous grin
   with one tiny fang, magenta fur with cream chest, short fluffy tail.
2. `fanak_2.png` — *Whisper Fox*: a young fennec fox, half-lidded sly lime
   eyes, one-sided smirk showing a fang, bushy magenta tail curled around
   its paws with a faint lime glow at the tip.
3. `fanak_3.png` — *Mocker*: a confident fennec fox with two small curved
   violet horns between its big ears, lime neckerchief, sly smirk with a
   fang, a small lime fox-fire flame burning on the tail tip.
4. `fanak_4.png` — *Prince of Mischief*: a fennec fox prince in a dark plum
   cape with lime-lined corners and a high collar, medium curved horns,
   smug half-lidded smile, lime fox-fire on the tail tip.
5. `fanak_5.png` — *King of Pranks*: a regal fennec fox king, big curved
   horns, a glowing lime diamond on the forehead, plum cape, small lime
   flames at the paws and a big lime flame on the tail, playful grin with a
   fang — powerful but clearly playful, not menacing.
6. `fanak_showcase_bg.png` — wide 1140×406 banner, dark plum night
   (#1A0410 → #4A044E), drifting lime fox-fire wisps and a few faint
   playing-card ♠ shapes, soft vignette, no characters, no text; the centre
   stays calm because a character card sits on top.

## Missing: `party_hero.png`

`app/(tabs)/play/party.tsx`'s entry-phase hero banner (top of the mode
selection screen) is wired up to use `assets/companions/party_hero.png`,
but the file doesn't exist yet — the banner currently renders a plain
purple-to-dark gradient placeholder instead (see the `heroBanner` JSX
comment in party.tsx for exactly where the `<Image>` goes once this lands).

**Spec for the real asset:**
- Full-width banner, roughly 160-180px tall at typical phone widths
  (`resizeMode="cover"`)
- Sits behind a transparent-to-`Colors.bg` gradient fade (already wired up)
  so the bottom of the image should hold up fine when it fades into near-
  black — avoid critical detail/faces right at the bottom edge
- Tone: premium, playful, "play with friends" — the banner carries the
  screen's title/subtitle overlaid on its lower portion
