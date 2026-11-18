import { describe, it, expect, beforeAll, afterAll } from "@jest/globals";
import * as THREE from "three";

import { createRig } from "../companion3d/characters";
import { FLEX_VERTEX, setAtlasProvider } from "../companion3d/painted";
import { Flex, FeatherFan, Spring, bladeGeometry, featherGeometry, stripDir, stripLen, type FanStrip } from "../companion3d/feathers";

// Feathers, wing membranes and tails are generated at runtime from the strips
// the offline pipeline cut out of the sheets (tools/companion3d/fans.py). These
// tests guard the maths (finite, indexed, closed patches) and the motion
// (springs and membrane flex stay bounded whatever the wing is told to do).

const strip: FanStrip = { ax: 0, ay: 0, a0: -0.3, a1: 0.3, R: Array(9).fill(1), I: Array(9).fill(0.2), i: 0 };

function allFinite(attr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) {
  const a = attr.array as ArrayLike<number>;
  for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) return false;
  return true;
}

describe("feather geometry", () => {
  it("featherGeometry builds a finite, indexed patch with rest + restN for the painting", () => {
    const g = featherGeometry(strip, { thick: 0.01, curl: 0.05, roof: 0.01, rows: 8 }, { top: "front", bottom: "back" }, () => 0);
    const pos = g.getAttribute("position");
    expect(allFinite(pos)).toBe(true);
    expect(allFinite(g.getAttribute("rest"))).toBe(true);
    expect(allFinite(g.getAttribute("restN"))).toBe(true);
    expect(allFinite(g.getAttribute("normal"))).toBe(true);
    // both faces of the blade: the index points only at real vertices
    const idx = g.index!.array as ArrayLike<number>;
    let max = 0;
    for (let i = 0; i < idx.length; i++) max = Math.max(max, idx[i]);
    expect(max).toBeLessThan(pos.count);
    expect(idx.length % 3).toBe(0);
    // the top is painted from the front (+z), the bottom from the back (−z)
    const restN = g.getAttribute("restN");
    const zs = new Set<number>();
    for (let i = 0; i < restN.count; i++) zs.add(restN.getZ(i));
    expect(zs.has(1) && zs.has(-1)).toBe(true);
  });

  it("a strip points where it was cut and reaches as far as its longest ray", () => {
    expect(stripDir(strip)).toBeCloseTo(0, 6);
    expect(stripLen({ ...strip, R: [0.5, 0.9, 0.7] })).toBeCloseTo(0.9, 6);
    const g = featherGeometry(strip, { thick: 0.01, curl: 0, roof: 0, rows: 6 }, { top: "front", bottom: "back" });
    g.computeBoundingBox();
    // the strip's own frame: x runs along the feather, up to its longest radius
    expect(g.boundingBox!.max.x).toBeGreaterThan(0.95);
    expect(g.boundingBox!.max.x).toBeLessThan(1.05);
  });

  it("bladeGeometry closes into a rounded tip with a real thickness", () => {
    const g = bladeGeometry(0.6, 0.09, { thick: 0.015, curl: 0.05, roof: 0.01, base: 0.5 }, { top: "back", bottom: "back", map: (x, y) => [x, y] });
    expect(allFinite(g.getAttribute("position"))).toBe(true);
    g.computeBoundingBox();
    const size = g.boundingBox!.getSize(new THREE.Vector3());
    expect(size.x).toBeCloseTo(0.6, 2);
    expect(size.y).toBeLessThanOrEqual(0.19);
    expect(size.z).toBeGreaterThan(0.02);
  });
});

describe("feather motion", () => {
  it("a spring settles on its target and stays stable at low frame rates", () => {
    const s = new Spring(70, 9);
    for (let i = 0; i < 600; i++) s.step(1 / 20, 0.4);
    expect(s.x).toBeCloseTo(0.4, 2);
    const wild = new Spring(70, 9);
    for (let i = 0; i < 60; i++) wild.step(0.5, i % 2 ? 3 : -3);
    expect(Number.isFinite(wild.x)).toBe(true);
    expect(Math.abs(wild.x)).toBeLessThan(10);
  });

  it("a fan keeps each feather's resting pose out of the plane and stays bounded when driven hard", () => {
    const fan = new FeatherFan(new THREE.MeshBasicMaterial());
    const geo = bladeGeometry(0.5, 0.08, { thick: 0.01, curl: 0, roof: 0 }, { top: "back", bottom: "back", map: (x, y) => [x, y] });
    const f = fan.add(geo, new THREE.Vector3(), -Math.PI / 2, 0.5, 0, 1, undefined, { lift: -0.3, twist: 0.1 });
    // the pose is there before the first update
    expect(f.group.rotation.y).toBeCloseTo(0.3, 6);
    expect(f.group.rotation.x).toBeCloseTo(0.1, 6);
    for (let i = 0; i < 300; i++) fan.update(i / 60, 1 / 60, { velZ: i % 2 ? 40 : -40, velY: 40, open: 1, wave: 1, shiver: 1 });
    for (const q of fan.feathers) {
      const r = q.group.rotation;
      expect(Number.isFinite(r.x + r.y + r.z)).toBe(true);
      // the resting pose (0.3 / 0.1) plus a bounded drive
      expect(Math.abs(r.x)).toBeLessThan(0.1 + 0.6 + 0.2);
      expect(Math.abs(r.y)).toBeLessThan(0.3 + 0.8 + 0.2);
    }
  });

  it("a membrane's rim lag stays bounded and its flex uniform follows the drive", () => {
    const g = featherGeometry(strip, { thick: 0.007, curl: 0, roof: 0, rows: 12 }, { top: "front", bottom: "back" }, () => 0);
    const mat = new THREE.ShaderMaterial({ uniforms: { uFlex: { value: new THREE.Vector4() } } });
    const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial());
    const flex = new Flex(mesh, mat);
    // the flexing shader is on the mesh now, and the patch's reach is where the strip reaches
    expect(mesh.material).toBe(mat);
    expect(flex.reach).toBeGreaterThan(0.95);
    expect(flex.reach).toBeLessThan(1.05);
    const u = mat.uniforms.uFlex.value as THREE.Vector4;
    expect(u.w).toBeCloseTo(1 / flex.reach, 6);
    let maxLag = 0;
    for (let i = 0; i < 240; i++) {
      flex.update(i / 60, 1 / 60, { vel: i % 2 ? 12 : -12, wave: 1, shiver: 1 });
      expect([u.x, u.y, u.z, u.w].every(Number.isFinite)).toBe(true);
      maxLag = Math.max(maxLag, Math.abs(u.x));
    }
    // it moves, but a wing rim never leaves the wing
    expect(maxLag).toBeLessThan(0.4);
    expect(u.y).toBe(1);
    expect(u.z).toBe(1);
    // the geometry itself is never touched (the shader flexes it)
    expect(allFinite(g.getAttribute("position"))).toBe(true);
  });

  it("the flexing vertex shader declares everything the painted fragment shader reads", () => {
    for (const name of ["vRest", "vRestN", "vN", "vViewPos", "uFlex", "uTime"]) expect(FLEX_VERTEX).toContain(name);
  });

  it("a membrane without time passing keeps its last pose (no NaN from dt = 0)", () => {
    const g = featherGeometry(strip, { thick: 0.007, curl: 0, roof: 0, rows: 6 }, { top: "front", bottom: "back" }, () => 0);
    const mat = new THREE.ShaderMaterial({ uniforms: { uFlex: { value: new THREE.Vector4() } } });
    const flex = new Flex(new THREE.Mesh(g, new THREE.MeshBasicMaterial()), mat);
    flex.update(1, 0, { vel: 5 });
    expect((mat.uniforms.uFlex.value as THREE.Vector4).toArray().every(Number.isFinite)).toBe(true);
  });
});

// Every painted companion with fans / membranes, stepped through its actions: the
// geometry the feathers rebuild every frame has to stay finite.
describe("painted companions with feathers and membranes", () => {
  beforeAll(() => setAtlasProvider(() => new THREE.Texture()));
  afterAll(() => setAtlasProvider(() => null));

  for (const kind of ["anka", "saqr", "layla", "dschinn"] as const) {
    for (const stage of [1, 3, 5]) {
      it(`${kind} stage ${stage}: every vertex stays finite through its actions`, () => {
        const rig = createRig(kind, stage);
        for (const action of [rig.signature, ...Object.keys(rig.actions).slice(0, 4)]) {
          rig.play(action);
          for (let i = 0; i < 150; i++) rig.update(1 / 60);
        }
        let bad = 0;
        rig.root.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          const pos = m.geometry?.getAttribute("position");
          if (pos && !allFinite(pos)) bad++;
          const nor = m.geometry?.getAttribute("normal");
          if (nor && !allFinite(nor)) bad++;
        });
        expect(bad).toBe(0);
        rig.dispose();
      });
    }
  }

  // The patches are cut from the sheet's silhouette in rays, so one also spans the gap between two
  // feathers; the painting is cut to the drawing there (CUT in the shader), or the sheet's white
  // matte shows as a hairline beside the gap.
  it("loose feathers and membranes are cut to the drawing, the body is not", () => {
    for (const kind of ["anka", "layla", "dschinn"] as const) {
      const rig = createRig(kind, 3);
      let cut = 0;
      let whole = 0;
      rig.root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        const mat = m.material as THREE.ShaderMaterial;
        if (mat.defines?.CUT) {
          cut++;
          expect(mat.fragmentShader).toContain("#ifdef CUT");
          // the cut edge is one pixel wide: alpha to coverage on a multisampled canvas, a plain cut elsewhere
          expect(mat.alphaToCoverage).toBe(true);
          expect(mat.transparent).toBe(false);
        } else {
          whole++;
          expect(mat.alphaToCoverage).toBeFalsy();
        }
      });
      expect(cut).toBeGreaterThanOrEqual(2);
      expect(whole).toBeGreaterThan(0);
      rig.dispose();
    }
  });
});
