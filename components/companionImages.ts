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
  anka: [
    require("../assets/companions/anka_1.png"),
    require("../assets/companions/anka_2.png"),
    require("../assets/companions/anka_3.png"),
    require("../assets/companions/anka_4.png"),
    require("../assets/companions/anka_5.png"),
  ],
  dschinn: [
    require("../assets/companions/dschinn_1.png"),
    require("../assets/companions/dschinn_2.png"),
    require("../assets/companions/dschinn_3.png"),
    require("../assets/companions/dschinn_4.png"),
    require("../assets/companions/dschinn_5.png"),
  ],
  saqr: [
    require("../assets/companions/saqr_1.png"),
    require("../assets/companions/saqr_2.png"),
    require("../assets/companions/saqr_3.png"),
    require("../assets/companions/saqr_4.png"),
    require("../assets/companions/saqr_5.png"),
  ],
  layla: [
    require("../assets/companions/layla_1.png"),
    require("../assets/companions/layla_2.png"),
    require("../assets/companions/layla_3.png"),
    require("../assets/companions/layla_4.png"),
    require("../assets/companions/layla_5.png"),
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
