// lib/companion3d/characters/index.ts
// Painted characters (built from the reference sheets) are used whenever
// their atlas texture is available; the procedural versions remain the
// fallback (and Fanak, who has no sheet yet).
import type { CompanionKind, CompanionRig } from "../rig";
import { getAtlas } from "../painted";
import { Anka } from "./anka";
import { AnkaPainted } from "./ankaPainted";
import { Dschinn } from "./dschinn";
import { DschinnPainted } from "./dschinnPainted";
import { Fanak } from "./fanak";
import { Layla } from "./layla";
import { LaylaPainted } from "./laylaPainted";
import { Saqr } from "./saqr";
import { SaqrPainted } from "./saqrPainted";

export const PAINTED_KINDS: CompanionKind[] = ["anka", "dschinn", "saqr", "layla"];

export function createRig(kind: CompanionKind, stage: number): CompanionRig {
  const s = Math.min(5, Math.max(1, Math.round(stage)));
  const tex = PAINTED_KINDS.includes(kind) ? getAtlas(kind) : null;
  switch (kind) {
    case "anka":
      return tex ? new AnkaPainted(s, tex) : new Anka(s);
    case "dschinn":
      return tex ? new DschinnPainted(s, tex) : new Dschinn(s);
    case "saqr":
      return tex ? new SaqrPainted(s, tex) : new Saqr(s);
    case "layla":
      return tex ? new LaylaPainted(s, tex) : new Layla(s);
    case "fanak":
    default:
      return new Fanak(s);
  }
}
