// components/companionImages.ts
// Per-companion, per-stage character art. Lives in its own module (moved out
// of components/Companion.tsx, which still re-exports it unchanged) so
// components/CompanionFX.tsx can use the art for its reaction cameo without
// an import cycle (Companion.tsx imports CompanionFX.tsx).
import type { ImageSourcePropType } from "react-native";
import type { CompanionType } from "../lib/companions";

// One image per evolution stage (index 0 = stage 1 ... index 4 = stage 5),
// each a bigger/more powerful rendition of the same character.
export type StageImages = [ImageSourcePropType, ImageSourcePropType, ImageSourcePropType, ImageSourcePropType, ImageSourcePropType];

export const COMPANION_IMAGES: Record<CompanionType, StageImages> = {
  // The four painted companions use their 3D-rendered stills so the collection
  // grid shows the same quality as the 3D stage, without the GL start-up cost.
  anka: [
    require("../assets/companions3d/stills/anka_1.webp"),
    require("../assets/companions3d/stills/anka_2.webp"),
    require("../assets/companions3d/stills/anka_3.webp"),
    require("../assets/companions3d/stills/anka_4.webp"),
    require("../assets/companions3d/stills/anka_5.webp"),
  ],
  dschinn: [
    require("../assets/companions3d/stills/dschinn_1.webp"),
    require("../assets/companions3d/stills/dschinn_2.webp"),
    require("../assets/companions3d/stills/dschinn_3.webp"),
    require("../assets/companions3d/stills/dschinn_4.webp"),
    require("../assets/companions3d/stills/dschinn_5.webp"),
  ],
  saqr: [
    require("../assets/companions3d/stills/saqr_1.webp"),
    require("../assets/companions3d/stills/saqr_2.webp"),
    require("../assets/companions3d/stills/saqr_3.webp"),
    require("../assets/companions3d/stills/saqr_4.webp"),
    require("../assets/companions3d/stills/saqr_5.webp"),
  ],
  layla: [
    require("../assets/companions3d/stills/layla_1.webp"),
    require("../assets/companions3d/stills/layla_2.webp"),
    require("../assets/companions3d/stills/layla_3.webp"),
    require("../assets/companions3d/stills/layla_4.webp"),
    require("../assets/companions3d/stills/layla_5.webp"),
  ],
  // Vector-drawn placeholder art (see assets/companions/README.md) until the
  // painted versions in the same style as the other four exist.
  fanak: [
    require("../assets/companions/fanak_1.png"),
    require("../assets/companions/fanak_2.png"),
    require("../assets/companions/fanak_3.png"),
    require("../assets/companions/fanak_4.png"),
    require("../assets/companions/fanak_5.png"),
  ],
};
