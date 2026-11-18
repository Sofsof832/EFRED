import { describe, it, expect, beforeAll, afterAll } from "@jest/globals";
import * as THREE from "three";

import { createRig, PAINTED_KINDS } from "../companion3d/characters";
import { PaintedRig, setAtlasProvider, b64ToBytes } from "../companion3d/painted";
import type { CompanionKind } from "../companion3d/rig";

// The 3D companions are pure three.js (no GL needed to build or animate
// them), so every character × stage × action can be stepped headlessly.
// Guards against the classic regressions: a NaN pose (one undefined pose
// key turns a whole curve into NaN and three throws deep inside
// CatmullRomCurve3), a missing action, or bounds that break the camera fit.

const KINDS: CompanionKind[] = ["anka", "dschinn", "saqr", "layla", "fanak"];
const SIGNATURE: Record<CompanionKind, string> = {
  anka: "fire",
  dschinn: "laugh",
  saqr: "glasses",
  layla: "charm",
  fanak: "glare",
};

type Rig = ReturnType<typeof createRig>;

function finitePositions(rig: Rig) {
  let bad = 0;
  rig.root.traverse((o) => {
    const p = o.position;
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z)) bad++;
  });
  return bad;
}

function exercise(rig: Rig, kind: CompanionKind) {
  expect(rig.kind).toBe(kind);
  expect(rig.signature).toBe(SIGNATURE[kind]);

  // rest-pose bounds drive the camera — must be real and sensibly sized
  const size = rig.bounds.getSize(rig.center.clone());
  expect(Number.isFinite(size.x) && Number.isFinite(size.y)).toBe(true);
  expect(size.y).toBeGreaterThan(0.8);
  expect(size.y).toBeLessThan(4);

  for (const action of [null, rig.signature, ...Object.keys(rig.actions)]) {
    if (action) expect(rig.play(action) || rig.busy).toBe(true);
    for (let i = 0; i < 240; i++) rig.update(1 / 60);
    expect(finitePositions(rig)).toBe(0);
  }
  for (const r of ["win", "lose", "evolve"] as const) {
    rig.react(r);
    for (let i = 0; i < 120; i++) rig.update(1 / 30);
  }
  // drag + spring back
  rig.dragStart();
  rig.dragBy(0.4);
  rig.dragEnd();
  for (let i = 0; i < 180; i++) rig.update(1 / 60);
  expect(Math.abs(rig.spin)).toBeLessThan(0.05);
  expect(finitePositions(rig)).toBe(0);
  rig.dispose();
}

describe("3D companions", () => {
  for (const kind of KINDS) {
    for (let stage = 1; stage <= 5; stage++) {
      it(`${kind} stage ${stage} builds, frames itself and runs every action`, () => {
        const rig = createRig(kind, stage);
        // without an atlas every kind falls back to its procedural build
        expect(rig instanceof PaintedRig).toBe(false);
        exercise(rig, kind);
      });
    }
  }

  it("clamps out-of-range stages instead of throwing", () => {
    expect(createRig("anka", 0).stage).toBe(1);
    expect(createRig("fanak", 9).stage).toBe(5);
  });
});

// The painted companions (built from the reference sheets) only need their
// atlas texture to exist — the GL upload happens later in the view. A blank
// texture is enough to build and animate them headlessly.
describe("painted 3D companions", () => {
  beforeAll(() => setAtlasProvider(() => new THREE.Texture()));
  afterAll(() => setAtlasProvider(() => null));

  for (const kind of PAINTED_KINDS) {
    for (const stage of [1, 2, 3, 4, 5]) {
      it(`${kind} stage ${stage} uses the painted model and runs every action`, () => {
        const rig = createRig(kind, stage);
        expect(rig instanceof PaintedRig).toBe(true);
        // the mesh data decoded into real geometry
        let tris = 0;
        rig.root.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.isMesh && m.geometry?.index) tris += m.geometry.index.count / 3;
        });
        expect(tris).toBeGreaterThan(1500);
        exercise(rig, kind);
      });
    }
  }

  it("keeps Fanak procedural (no sheet yet)", () => {
    expect(createRig("fanak", 3) instanceof PaintedRig).toBe(false);
  });

  it("decodes base64 mesh data without atob", () => {
    const g = globalThis as unknown as { atob?: (s: string) => string };
    const saved = g.atob;
    try {
      g.atob = undefined;
      expect(Array.from(b64ToBytes("AAEC/w=="))).toEqual([0, 1, 2, 255]);
    } finally {
      g.atob = saved;
    }
  });
});

describe("Plus outfits on the 3D companions", () => {
  /* eslint-disable @typescript-eslint/no-var-requires */
  const { attachOutfit, OUTFIT_IDS } = require("../companion3d/outfits") as typeof import("../companion3d/outfits");
  const { EMBLEMS } = require("../plus") as typeof import("../plus");
  /* eslint-enable @typescript-eslint/no-var-requires */

  beforeAll(() => setAtlasProvider(() => new THREE.Texture()));
  afterAll(() => setAtlasProvider(() => null));

  it("procedural fallback figures show no 3D outfit instead of failing", () => {
    setAtlasProvider(() => null);
    const rig = createRig("anka", 3);
    expect(attachOutfit(rig, "crown")).toBeNull();
    rig.dispose();
    setAtlasProvider(() => new THREE.Texture());
  });

  it("outfit ids are exactly the emblem ids", () => {
    expect([...OUTFIT_IDS].sort()).toEqual(EMBLEMS.map((e) => e.id).sort());
  });

  for (const kind of ["anka", "dschinn", "saqr", "layla", "fanak"] as const) {
    it(`${kind}: every outfit attaches to the head, ticks and disposes`, () => {
      const rig = createRig(kind, 3);
      const boundsBefore = rig.bounds.clone();
      for (const id of OUTFIT_IDS) {
        const o = attachOutfit(rig, id);
        expect(o).not.toBeNull();
        expect(o!.group.parent).toBe(rig.outfitAnchor()!.node);
        expect(o!.group.children.length).toBeGreaterThan(0);
        for (let i = 0; i < 5; i++) { rig.update(1 / 30); o!.tick(1 / 30); }
        o!.dispose();
        expect(o!.group.parent).toBeNull();
      }
      expect(rig.bounds.equals(boundsBefore)).toBe(true); // framing unchanged
      rig.dispose();
    });
  }
});

describe("Plus skins on the 3D companions", () => {
  /* eslint-disable @typescript-eslint/no-var-requires */
  const { SkinFx, SKIN_DEFS, SKIN_IDS } = require("../companion3d/skins") as typeof import("../companion3d/skins");
  const { SKINS } = require("../plus") as typeof import("../plus");
  /* eslint-enable @typescript-eslint/no-var-requires */
  beforeAll(() => setAtlasProvider(() => new THREE.Texture()));
  afterAll(() => setAtlasProvider(() => null));

  it("skin ids match the catalog", () => {
    expect([...SKIN_IDS].sort()).toEqual(SKINS.map((s) => s.id).sort());
  });

  for (const kind of ["anka", "dschinn", "saqr", "layla", "fanak"] as const) {
    it(`${kind}: every skin applies, animates and is fully undone`, () => {
      const rig = createRig(kind, 3);
      const colors = () => {
        const out: number[] = [];
        rig.root.traverse((o) => {
          const m = o as THREE.Mesh;
          const mat = m.material as THREE.MeshStandardMaterial;
          if (m.isMesh && mat?.isMeshStandardMaterial) {
            out.push(mat.color.getHex());
            const a = m.geometry.getAttribute("color");
            if (a) out.push(a.array[0], a.array[1], a.array[2]);
          }
        });
        return out;
      };
      const before = colors();
      const fxChildren = rig.fx.children.length;
      for (const def of SKIN_DEFS) {
        const fx = new SkinFx(def, rig);
        for (let i = 0; i < 40; i++) { rig.update(1 / 30); fx.tick(1 / 30); }
        fx.dispose();
      }
      expect(colors()).toEqual(before);
      expect(rig.fx.children.length).toBe(fxChildren);
      rig.dispose();
    });
  }
});
