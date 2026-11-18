// lib/companion3d/outfits.ts
// Plus outfits on the 3D companion: small props built from the accessory
// kit (accessories.ts) and attached to the figure's head node, so they
// move with every nod, tilt and action. Ids are the emblem ids of
// lib/plus.ts (EMBLEMS) — lib/__tests__/companion3d.test.ts builds every
// outfit on every figure.
//
// Placement is derived from the head's own bounds at rest, so one recipe
// fits all figures: "worn" pieces sit on the crown of the head, "floating"
// pieces hover above it and turn slowly. Procedural fallback figures that
// expose no head anchor simply show no outfit (the 2D emblem covers them).
import * as THREE from "three";
import {
  AMETHYST, GOLD, MOON, RUBY, SAPPHIRE, SILVER, crescentGeometry, gemGeometry, starGeometry, toonMaterial,
  type ToonColors,
} from "./accessories";
import type { CompanionRig } from "./rig";

export const OUTFIT_IDS = ["crown", "shades", "tophat", "star", "flower", "headset", "moon", "diamond"] as const;
export type OutfitId = (typeof OUTFIT_IDS)[number];
export const isOutfitId = (v: unknown): v is OutfitId => (OUTFIT_IDS as readonly string[]).includes(v as string);

const INK: ToonColors = { base: "#241B33", shade: "#0C0714", light: "#5A4A7A", spec: "#FFFFFF" };
const PETAL: ToonColors = { base: "#FB8FB6", shade: "#B23A6B", light: "#FFD3E3", spec: "#FFFFFF" };
const LENS: ToonColors = { base: "#16202E", shade: "#05080D", light: "#4F7BB5", spec: "#FFFFFF" };

// Per-figure fit: scale = prop size relative to the head width, drop =
// lower the seat (fraction of head height, e.g. below Dschinn's flame
// hair), fwd = nudge towards the face (fraction of head depth).
const TUNE: Partial<Record<string, { scale?: number; drop?: number; fwd?: number }>> = {
  anka: { scale: 1.25, drop: 0.12 },
  dschinn: { scale: 1.15, drop: 0.3 },
  saqr: { scale: 1.15, drop: 0.1 },
  layla: { scale: 1.2 },
};

const FLOATING: readonly OutfitId[] = ["star", "moon", "diamond"];

export class Outfit {
  readonly group = new THREE.Group();
  private geos: THREE.BufferGeometry[] = [];
  private spinner: THREE.Object3D | null = null;
  private bobBase = 0;
  private t = 0;

  constructor(readonly id: OutfitId, private rig: CompanionRig) {
    this.group.name = "outfit";
    this.group.userData.noBounds = true;
  }

  private mesh(g: THREE.BufferGeometry, c: ToonColors, parent: THREE.Object3D = this.group, o: { glow?: number; gloss?: number; side?: THREE.Side } = {}) {
    this.geos.push(g);
    const m = new THREE.Mesh(g, toonMaterial(this.rig.mats, c, o));
    m.frustumCulled = false;
    m.userData.noBounds = true;
    parent.add(m);
    return m;
  }

  /** w = head width, top = centre of the head's top, in the anchor's local space */
  build(w: number, h: number, d: number, top: THREE.Vector3) {
    const r = w * 0.5;
    const g = this.group;
    g.position.copy(top);
    switch (this.id) {
      case "crown": {
        const R = r * 0.5, H = r * 0.3;
        this.mesh(new THREE.CylinderGeometry(R * 1.08, R, H, 28, 1, true), GOLD, g, { side: THREE.DoubleSide }).position.y = H / 2;
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * Math.PI * 2;
          const sp = this.mesh(new THREE.ConeGeometry(R * 0.26, H * 1.1, 4), GOLD);
          sp.position.set(Math.sin(a) * R * 1.05, H * 1.5, Math.cos(a) * R * 1.05);
          sp.rotation.y = a;
          const gem = this.mesh(gemGeometry(R * 0.13), i % 2 ? SAPPHIRE : RUBY, g, { glow: 0.25 });
          gem.position.set(Math.sin(a) * R * 1.1, H * 0.5, Math.cos(a) * R * 1.1);
          gem.rotation.y = a;
        }
        g.position.y -= h * 0.04;
        g.rotation.z = -0.1;
        break;
      }
      case "tophat": {
        const R = r * 0.42, H = r * 0.62;
        this.mesh(new THREE.CylinderGeometry(R * 1.7, R * 1.7, H * 0.08, 28), INK).position.y = H * 0.04;
        this.mesh(new THREE.CylinderGeometry(R * 1.05, R, H, 28), INK).position.y = H * 0.55;
        this.mesh(new THREE.CylinderGeometry(R * 1.04, R * 1.03, H * 0.2, 28), RUBY).position.y = H * 0.2;
        g.position.y -= h * 0.05;
        g.rotation.z = -0.16;
        break;
      }
      case "shades": {
        // pushed up into the hair, like on a sunny day
        const lw = r * 0.34, lh = r * 0.22;
        const lens = () => {
          const s = new THREE.Shape();
          const k = lh * 0.45;
          s.moveTo(-lw + k, lh); s.lineTo(lw - k, lh); s.quadraticCurveTo(lw, lh, lw, lh - k);
          s.lineTo(lw * 0.8, -lh + k); s.quadraticCurveTo(lw * 0.7, -lh, lw * 0.5, -lh);
          s.lineTo(-lw * 0.5, -lh); s.quadraticCurveTo(-lw * 0.7, -lh, -lw * 0.8, -lh + k);
          s.lineTo(-lw, lh - k); s.quadraticCurveTo(-lw, lh, -lw + k, lh);
          return new THREE.ExtrudeGeometry(s, { depth: r * 0.05, bevelEnabled: true, bevelThickness: r * 0.012, bevelSize: r * 0.012, bevelSegments: 1 });
        };
        const frame = new THREE.Group();
        g.add(frame);
        for (const sx of [-1, 1]) this.mesh(lens(), LENS, frame, { gloss: 90 }).position.x = sx * lw * 1.12;
        this.mesh(new THREE.BoxGeometry(lw * 0.5, lh * 0.22, r * 0.05), GOLD, frame).position.set(0, lh * 0.45, r * 0.025);
        frame.position.set(0, -h * 0.1, d * 0.36);
        frame.rotation.x = -0.75;
        break;
      }
      case "flower": {
        const f = new THREE.Group();
        g.add(f);
        const pr = r * 0.17;
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * Math.PI * 2;
          const p = this.mesh(new THREE.SphereGeometry(pr, 14, 10), PETAL, f);
          p.scale.set(1, 1, 0.45);
          p.position.set(Math.sin(a) * pr * 1.05, Math.cos(a) * pr * 1.05, 0);
        }
        this.mesh(new THREE.SphereGeometry(pr * 0.62, 12, 10), GOLD, f, { glow: 0.2 }).position.z = pr * 0.3;
        f.position.set(w * 0.3, -h * 0.12, d * 0.3);
        f.rotation.set(-0.5, 0.45, -0.3);
        break;
      }
      case "headset": {
        const R = r * 1.02;
        const band = this.mesh(new THREE.TorusGeometry(R, r * 0.055, 8, 36, Math.PI), INK);
        band.position.y = -h * 0.5;
        for (const sx of [-1, 1]) {
          const cup = this.mesh(new THREE.CylinderGeometry(r * 0.3, r * 0.3, r * 0.2, 20), INK);
          cup.rotation.z = Math.PI / 2;
          cup.position.set(sx * R, -h * 0.5, 0);
          const cap = this.mesh(new THREE.CylinderGeometry(r * 0.2, r * 0.2, r * 0.22, 20), AMETHYST, g, { glow: 0.3 });
          cap.rotation.z = Math.PI / 2;
          cap.position.set(sx * (R + r * 0.02), -h * 0.5, 0);
        }
        break;
      }
      case "star": {
        const s = this.mesh(starGeometry(r * 0.36, r * 0.1), GOLD, g, { glow: 0.35 });
        this.float(s, r * 0.55);
        break;
      }
      case "moon": {
        const m = this.mesh(crescentGeometry(r * 0.36, r * 0.1), MOON, g, { glow: 0.4 });
        m.rotation.z = 0.5;
        this.float(m, r * 0.55);
        break;
      }
      case "diamond": {
        const m = this.mesh(gemGeometry(r * 0.3, 1.35), SILVER, g, { glow: 0.3, gloss: 120 });
        m.scale.z = 1.6;
        this.float(m, r * 0.6);
        break;
      }
    }
  }

  private float(o: THREE.Object3D, lift: number) {
    this.spinner = o;
    this.bobBase = lift;
    o.position.y = lift;
  }

  tick(dt: number) {
    if (!this.spinner) return;
    this.t += dt;
    this.spinner.rotation.y += dt * 0.9;
    this.spinner.position.y = this.bobBase + Math.sin(this.t * 1.7) * this.bobBase * 0.08;
  }

  dispose() {
    this.group.removeFromParent();
    for (const g of this.geos) g.dispose();
    this.geos = [];
  }
}

/** Builds and attaches an outfit; null when the figure has no head anchor. */
export function attachOutfit(rig: CompanionRig, id: OutfitId): Outfit | null {
  const a = rig.outfitAnchor();
  if (!a) return null;
  a.node.updateWorldMatrix(true, true);
  const box = new THREE.Box3();
  const tmp = new THREE.Box3();
  const inv = new THREE.Matrix4().copy(a.node.matrixWorld).invert();
  a.shape.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || o.name === "outline" || !m.geometry) return;
    m.geometry.computeBoundingBox();
    tmp.copy(m.geometry.boundingBox!).applyMatrix4(m.matrixWorld).applyMatrix4(inv);
    box.union(tmp);
  });
  if (box.isEmpty()) return null;
  const size = box.getSize(new THREE.Vector3());
  const c = box.getCenter(new THREE.Vector3());
  const tune = TUNE[rig.kind] ?? {};
  const k = tune.scale ?? 1;
  const outfit = new Outfit(id, rig);
  // floating pieces hover above the real top; worn pieces use the tuned seat
  const drop = FLOATING.includes(id) ? 0 : tune.drop ?? 0;
  outfit.build(size.x * k, size.y, size.z, new THREE.Vector3(c.x, box.max.y - size.y * drop, c.z + size.z * (tune.fwd ?? 0)));
  a.node.add(outfit.group);
  return outfit;
}
