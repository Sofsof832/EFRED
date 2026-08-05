# assets/companions/

Companion artwork (`anka`/`dschinn`/`layla`/`saqr`, each with 5 evolution
stages + a showcase background) plus `efred_universe.png` (the Party lobby
background).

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
