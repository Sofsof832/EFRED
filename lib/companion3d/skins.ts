// lib/companion3d/skins.ts
// Plus skins: a complete transformation of the 3D companion, not an
// accessory. Each skin
//   - repaints the whole figure: the painting's light and dark are mapped
//     onto the skin's own three-colour ramp (gold, galaxy, ice, …), with
//     its own rim light, inner glow and surface glints,
//   - gives it signature gear that changes its silhouette: a sunburst for
//     the Golden King, a planet's ring for Cosmos, ice-shard wings, demon
//     wings and horns for Midnight, blades of light for Neon, a blossom of
//     light for Cherry Blossom, a rainbow for Prism,
//   - puts a glowing ring on the ground under the figure,
//   - surrounds it with its own living effect (rising gold dust, falling
//     snow, orbiting stars, drifting petals, …).
// Ids are the SKINS ids of lib/plus.ts. Works on all five figures: painted
// ones through their shader (painted.ts applySkin), procedural ones through
// their vertex/material colours (rig.ts applySkin).
import * as THREE from "three";
import { starGeometry } from "./accessories";
import { SHAPE } from "./kit";
import type { CompanionRig } from "./rig";

export interface SkinDef {
  id: string;
  /** dark → mid → light */
  ramp: [string, string, string];
  /** 0..1: how completely the ramp replaces the original colours */
  mix: number;
  contrast?: number;
  /** brightness shift before the ramp (+ = lighter) */
  bias?: number;
  rim: number;
  rimColor: string;
  glow?: number;
  sparkle?: number;
  sparkColor?: string;
  ring: string;
  fx: "rise" | "fall" | "orbit" | "petals" | "pulse" | "prism";
  fxColors: [string, string];
}

export const SKIN_DEFS: readonly SkinDef[] = [
  { id: "gold", ramp: ["#5A3000", "#F0A81C", "#FFF6C8"], mix: 0.96, contrast: 1.3, bias: 0.08, rim: 1.0, rimColor: "#FFF6CF", glow: 0.1, sparkle: 0.9, sparkColor: "#FFFFFF", ring: "#FFC53D", fx: "rise", fxColors: ["#FFFFFF", "#FFC53D"] },
  { id: "kosmos", ramp: ["#070326", "#4B2BC4", "#B9F3FF"], mix: 0.95, contrast: 1.35, rim: 1.1, rimColor: "#7DF9FF", glow: 0.12, sparkle: 1.0, sparkColor: "#FFFFFF", ring: "#8B6CFF", fx: "orbit", fxColors: ["#FFFFFF", "#9EE8FF"] },
  { id: "frost", ramp: ["#0B3A6B", "#7CCBF2", "#FFFFFF"], mix: 0.95, contrast: 1.3, rim: 1.2, rimColor: "#FFFFFF", glow: 0.08, sparkle: 1.0, sparkColor: "#E8FBFF", ring: "#BDEBFF", fx: "fall", fxColors: ["#FFFFFF", "#CFF3FF"] },
  { id: "midnight", ramp: ["#0A0614", "#3D2666", "#C3A6F0"], mix: 0.97, contrast: 1.2, bias: 0.12, rim: 1.9, rimColor: "#FF2D7A", glow: 0.0, sparkle: 0.25, sparkColor: "#FF5C9A", ring: "#FF2D7A", fx: "rise", fxColors: ["#FF8AB8", "#FF2D7A"] },
  { id: "neon", ramp: ["#060B2E", "#1B4BFF", "#3DFFF3"], mix: 0.95, contrast: 1.6, rim: 1.6, rimColor: "#FF3DF2", glow: 0.18, sparkle: 0.4, sparkColor: "#3DFFF3", ring: "#FF3DF2", fx: "pulse", fxColors: ["#3DFFF3", "#FF3DF2"] },
  { id: "sakura", ramp: ["#6B1F47", "#F58DB8", "#FFF1F6"], mix: 0.93, contrast: 1.25, rim: 0.9, rimColor: "#FFE1EE", glow: 0.06, sparkle: 0.3, sparkColor: "#FFFFFF", ring: "#FFA8CC", fx: "petals", fxColors: ["#FFD6E7", "#FF8FBD"] },
  { id: "prisma", ramp: ["#2A0A4A", "#FF4FA3", "#FFF7C2"], mix: 0.9, contrast: 1.35, rim: 1.2, rimColor: "#FFFFFF", glow: 0.12, sparkle: 0.8, sparkColor: "#FFFFFF", ring: "#FFFFFF", fx: "prism", fxColors: ["#FFFFFF", "#FFFFFF"] },
];
export const SKIN_IDS = SKIN_DEFS.map((s) => s.id);
export const skinDef = (id: unknown): SkinDef | null => SKIN_DEFS.find((s) => s.id === id) ?? null;

const RAINBOW = ["#FF5C7A", "#FFB03D", "#FFF06B", "#5CFF9E", "#5CC8FF", "#B57CFF"];

export class SkinFx {
  private group = new THREE.Group();
  private ring: THREE.Mesh;
  private disc: THREE.Mesh;
  private orbiters: THREE.Mesh[] = [];
  private geos: THREE.BufferGeometry[] = [];
  private t = 0;
  private acc = 0;
  private seed = 1 + Math.floor(Math.random() * 2147483000);
  private w: number; private h: number; private ground: number;
  private c = new THREE.Vector3();

  constructor(readonly def: SkinDef, private rig: CompanionRig) {
    rig.applySkin(def);
    const size = rig.bounds.getSize(new THREE.Vector3());
    rig.bounds.getCenter(this.c);
    this.w = Math.max(size.x, size.z * 1.2);
    this.h = size.y;
    this.ground = rig.bounds.min.y;
    this.group.userData.noBounds = true;
    const R = this.w * 0.5;
    const flat = (g: THREE.BufferGeometry, opacity: number) => {
      this.geos.push(g);
      const m = new THREE.Mesh(g, rig.mats.basic(def.ring, { additive: true, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false }));
      m.rotation.x = -Math.PI / 2;
      m.position.set(this.c.x, this.ground + 0.012, this.c.z);
      m.userData.noBounds = true;
      m.frustumCulled = false;
      m.renderOrder = -1;
      this.group.add(m);
      return m;
    };
    this.disc = flat(new THREE.CircleGeometry(R * 0.86, 48), 0.16);
    this.ring = flat(new THREE.RingGeometry(R * 0.86, R * 0.95, 64), 0.85);
    if (def.fx === "orbit") {
      for (let i = 0; i < 3; i++) {
        const g = starGeometry(this.w * (0.07 - i * 0.012), this.w * 0.02);
        this.geos.push(g);
        const m = new THREE.Mesh(g, rig.mats.basic(i === 1 ? "#9EE8FF" : "#FFFFFF", { additive: true, transparent: true, opacity: 0.95, depthWrite: false }));
        m.userData.noBounds = true;
        m.frustumCulled = false;
        this.orbiters.push(m);
        this.group.add(m);
      }
    }
    rig.fx.add(this.group);
    this.buildGear();
  }

  // ── Signature gear: big pieces that change the silhouette ──────
  // Everything hangs on rig.root (so it hops and leans with the figure),
  // sits just behind or around the body and is sized from its bounds.
  private gear = new THREE.Group();
  private anim: ((t: number) => void)[] = [];

  private glowMat(color: string, opacity: number) {
    return this.rig.mats.basic(color, { additive: true, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false });
  }
  private solidMat(color: string, opacity = 1) {
    return this.rig.mats.basic(color, { transparent: opacity < 1, opacity, side: THREE.DoubleSide });
  }
  private add(g: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D = this.gear) {
    this.geos.push(g);
    const m = new THREE.Mesh(g, mat);
    m.userData.noBounds = true;
    m.frustumCulled = false;
    parent.add(m);
    return m;
  }
  private shape(pts: [number, number][], k: number) {
    const sh = new THREE.Shape();
    pts.forEach(([x, y], i) => (i ? sh.lineTo(x * k, y * k) : sh.moveTo(x * k, y * k)));
    return new THREE.ShapeGeometry(sh);
  }
  /** a mirrored pair of flat wings that beat gently; returns the two pivots */
  private wings(pts: [number, number][], k: number, fill: THREE.Material, edge: THREE.Material | null, y: number, zb: number, spread = 0.25) {
    const pivots: THREE.Group[] = [];
    for (const sx of [-1, 1]) {
      const pv = new THREE.Group();
      pv.position.set(this.c.x + sx * this.w * 0.08, y, zb);
      pv.scale.x = sx;
      if (edge) { const e = this.add(this.shape(pts, k * 1.06), edge, pv); e.position.set(-k * 0.03, -k * 0.02, -0.004); }
      this.add(this.shape(pts, k), fill, pv);
      this.gear.add(pv);
      pivots.push(pv);
    }
    this.anim.push((t) => pivots.forEach((pv, i) => { pv.rotation.y = (i ? -1 : 1) * (spread + Math.sin(t * 2.4) * 0.22); pv.rotation.z = (i ? -1 : 1) * Math.sin(t * 1.2) * 0.04; }));
    return pivots;
  }

  private buildGear() {
    const { def, rig, w, h, c } = this;
    // gear is sized to stay inside the camera frame of every figure
    const S = Math.max(w, h) * 0.74;
    const zb = rig.bounds.min.z - S * 0.03;
    const midY = c.y + h * 0.12;
    this.gear.userData.noBounds = true;
    rig.root.add(this.gear);
    switch (def.id) {
      case "gold": {
        // sunburst: a slowly turning crown of light rays behind the king
        const sun = new THREE.Group();
        sun.position.set(c.x, midY, zb);
        for (let i = 0; i < 18; i++) {
          const long = i % 2 === 0;
          const ray = this.add(this.shape([[-0.035, 0.3], [0.035, 0.3], [0, long ? 0.74 : 0.56]], S), this.glowMat(long ? "#FFD257" : "#FFF1B0", long ? 0.6 : 0.4), sun);
          ray.rotation.z = (i / 18) * Math.PI * 2;
        }
        this.add(new THREE.RingGeometry(S * 0.27, S * 0.3, 64), this.glowMat("#FFE08A", 0.8), sun);
        this.add(new THREE.CircleGeometry(S * 0.27, 48), this.glowMat("#FFB81F", 0.16), sun);
        this.gear.add(sun);
        this.anim.push((t) => { sun.rotation.z = t * 0.25; sun.scale.setScalar(1 + Math.sin(t * 1.8) * 0.03); });
        break;
      }
      case "kosmos": {
        // a planet's ring around the body, a little planet and its moon
        const tilt = new THREE.Group();
        tilt.position.set(c.x, c.y - h * 0.02, c.z);
        tilt.rotation.set(1.22, 0, 0.3);
        const w = Math.min(this.w, h * 0.8) * 0.82; // ring radius unit
        this.add(new THREE.RingGeometry(w * 0.62, w * 0.7, 72), this.glowMat("#B9A2FF", 0.75), tilt);
        this.add(new THREE.RingGeometry(w * 0.73, w * 0.9, 72), this.glowMat("#6EE7FF", 0.38), tilt);
        this.add(new THREE.RingGeometry(w * 0.93, w * 0.95, 72), this.glowMat("#FFFFFF", 0.6), tilt);
        const planet = this.add(new THREE.SphereGeometry(w * 0.075, 18, 14), this.solidMat("#FF9D5C"), tilt);
        const moon = this.add(new THREE.SphereGeometry(w * 0.03, 12, 10), this.solidMat("#E8F6FF"), tilt);
        this.gear.add(tilt);
        this.anim.push((t) => {
          tilt.rotation.z = 0.3 + Math.sin(t * 0.5) * 0.08;
          planet.position.set(Math.cos(t * 0.8) * w * 0.82, Math.sin(t * 0.8) * w * 0.82, 0);
          moon.position.set(planet.position.x + Math.cos(t * 3) * w * 0.13, planet.position.y + Math.sin(t * 3) * w * 0.13, 0);
        });
        break;
      }
      case "frost": {
        // wings of ice shards and a crystal cluster at the feet
        const shard = (len: number, wid: number) => { const g = new THREE.OctahedronGeometry(1, 0); g.scale(wid, len, wid * 0.5); g.translate(0, len, 0); return g; };
        for (const sx of [-1, 1]) {
          const pv = new THREE.Group();
          pv.position.set(c.x + sx * w * 0.1, midY - h * 0.05, zb);
          [[0.5, 0.36, 0.085], [0.95, 0.44, 0.1], [1.4, 0.34, 0.08], [1.85, 0.24, 0.06]].forEach(([ang, len, wid], i) => {
            const m = this.add(shard(S * len, S * wid), this.solidMat(i % 2 ? "#DFF6FF" : "#9BDCFF", 0.92), pv);
            m.rotation.z = -sx * ang;
            const g = this.add(shard(S * len * 1.08, S * wid * 1.5), this.glowMat("#BDEBFF", 0.28), pv);
            g.rotation.z = -sx * ang; g.position.z = -0.004;
          });
          this.gear.add(pv);
          this.anim.push((t) => { pv.rotation.y = sx * (0.15 + Math.sin(t * 1.6) * 0.12); });
        }
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2 + 0.4;
          const m = this.add(shard(S * (0.07 + (i % 3) * 0.035), S * 0.03), this.solidMat(i % 2 ? "#FFFFFF" : "#A8E3FF", 0.95));
          m.position.set(c.x + Math.cos(a) * w * 0.5, this.ground, c.z + Math.sin(a) * w * 0.28);
          m.rotation.z = Math.cos(a) * -0.35;
        }
        break;
      }
      case "midnight": {
        // demon wings with a glowing edge
        const bat: [number, number][] = [[0, 0.1], [0.12, 0.36], [0.42, 0.62], [0.9, 0.66], [0.78, 0.44], [0.86, 0.2], [0.66, 0.24], [0.6, 0.02], [0.44, 0.1], [0.34, -0.12], [0.2, 0.0], [0.06, -0.14], [0, -0.1]];
        this.wings(bat, S * 0.86, this.solidMat("#140A22"), this.glowMat("#FF2D7A", 0.85), midY - h * 0.05, zb, 0.2);
        const a = rig.outfitAnchor();
        if (a) {
          // glowing horns on the head
          a.node.updateWorldMatrix(true, true);
          const box = new THREE.Box3().setFromObject(a.shape);
          const inv = new THREE.Matrix4().copy(a.node.matrixWorld).invert();
          box.applyMatrix4(inv);
          if (!box.isEmpty()) {
            const hw = (box.max.x - box.min.x), cx = (box.max.x + box.min.x) / 2;
            for (const sx of [-1, 1]) {
              const g = new THREE.ConeGeometry(hw * 0.085, hw * 0.4, 10); g.translate(0, hw * 0.2, 0);
              const horn = this.add(g, this.solidMat("#FF2D7A"), this.hornHost);
              horn.position.set(cx + sx * hw * 0.28, box.max.y - (box.max.y - box.min.y) * 0.16, (box.max.z + box.min.z) / 2);
              horn.rotation.z = -sx * 0.5;
              const gl = this.add(new THREE.ConeGeometry(hw * 0.14, hw * 0.5, 10).translate(0, hw * 0.2, 0), this.glowMat("#FF2D7A", 0.35), horn);
              gl.position.z = -0.002;
            }
            a.node.add(this.hornHost);
          }
        }
        break;
      }
      case "neon": {
        // blades of light as wings, and two scan hoops running up and down
        const blade: [number, number][] = [[0, 0.03], [0.95, 0.3], [0.2, -0.03]];
        for (const sx of [-1, 1]) {
          const pv = new THREE.Group();
          pv.position.set(c.x + sx * w * 0.1, midY, zb);
          pv.scale.x = sx;
          [0.75, 0.3, -0.15, -0.6].forEach((ang, i) => {
            const m = this.add(this.shape(blade, S * (0.78 - i * 0.1)), this.glowMat(i % 2 ? "#FF3DF2" : "#3DFFF3", 0.8), pv);
            m.rotation.z = ang;
          });
          this.gear.add(pv);
          this.anim.push((t) => { pv.rotation.y = sx * (0.2 + Math.sin(t * 3.2) * 0.16); pv.scale.y = 1 + Math.sin(t * 6 + sx) * 0.03; });
        }
        const hoops = [0, 1].map((i) => {
          const m = this.add(new THREE.RingGeometry(w * 0.58, w * 0.61, 64), this.glowMat(i ? "#FF3DF2" : "#3DFFF3", 0.9));
          m.rotation.x = -Math.PI / 2;
          return m;
        });
        this.anim.push((t) => hoops.forEach((m, i) => {
          const k = (Math.sin(t * 1.5 + i * Math.PI) + 1) / 2;
          m.position.set(c.x, this.ground + h * (0.08 + k * 0.84), c.z);
          m.scale.setScalar(0.85 + Math.sin(k * Math.PI) * 0.25);
        }));
        break;
      }
      case "sakura": {
        // a blossom of light opening behind the figure
        const bloom = new THREE.Group();
        bloom.position.set(c.x, midY, zb);
        const petal = (len: number, wid: number) => { const sh = new THREE.Shape(); sh.moveTo(0, 0); sh.bezierCurveTo(wid, len * 0.3, wid, len * 0.85, 0, len); sh.bezierCurveTo(-wid, len * 0.85, -wid, len * 0.3, 0, 0); return new THREE.ShapeGeometry(sh, 10); };
        const inner = new THREE.Group();
        for (let i = 0; i < 8; i++) {
          this.add(petal(S * 0.72, S * 0.2), this.glowMat("#FF8FBD", 0.5), bloom).rotation.z = (i / 8) * Math.PI * 2;
          this.add(petal(S * 0.5, S * 0.14), this.glowMat("#FFE3EF", 0.55), inner).rotation.z = ((i + 0.5) / 8) * Math.PI * 2;
        }
        inner.position.z = 0.003;
        bloom.add(inner);
        this.gear.add(bloom);
        this.anim.push((t) => { bloom.rotation.z = t * 0.12; inner.rotation.z = -t * 0.3; bloom.scale.setScalar(1 + Math.sin(t * 1.4) * 0.04); });
        break;
      }
      case "prisma": {
        // a rainbow standing behind the figure
        const arc = new THREE.Group();
        arc.position.set(c.x, this.ground + h * 0.18, zb);
        RAINBOW.forEach((col, i) => {
          const r0 = S * (0.74 - i * 0.055);
          this.add(new THREE.RingGeometry(r0 - S * 0.05, r0, 64, 1, 0, Math.PI), this.glowMat(col, 0.7), arc);
        });
        this.gear.add(arc);
        this.anim.push((t) => { arc.scale.setScalar(1 + Math.sin(t * 1.6) * 0.03); });
        break;
      }
    }
  }
  private hornHost = new THREE.Group();

  private rnd() {
    this.seed = (this.seed * 16807) % 2147483647;
    return this.seed / 2147483647;
  }

  tick(dt: number) {
    this.t += dt;
    const { def, rig, w, h, c } = this;
    rig.skinTime(this.t);
    for (const a of this.anim) a(this.t);
    const pulse = 0.5 + 0.5 * Math.sin(this.t * 2.2);
    (this.ring.material as THREE.MeshBasicMaterial).opacity = 0.55 + 0.4 * pulse;
    (this.disc.material as THREE.MeshBasicMaterial).opacity = 0.1 + 0.1 * pulse;
    this.ring.scale.setScalar(1 + 0.03 * pulse);
    this.ring.rotation.z = this.t * 0.3;
    if (def.fx === "prism") {
      rig.skinHue(this.t * 0.9);
      const col = RAINBOW[Math.floor(this.t * 1.5) % RAINBOW.length];
      (this.ring.material as THREE.MeshBasicMaterial).color.set(col);
      (this.disc.material as THREE.MeshBasicMaterial).color.set(col);
    }
    this.orbiters.forEach((m, i) => {
      const a = this.t * (0.9 + i * 0.35) + i * 2.1;
      const r = w * (0.62 + i * 0.07);
      const tilt = 0.35 + i * 0.3;
      m.position.set(c.x + Math.cos(a) * r, c.y + h * 0.12 + Math.sin(a) * r * Math.sin(tilt) * 0.55, c.z + Math.sin(a) * r * Math.cos(tilt));
      m.rotation.set(0, -a, this.t * 1.2);
    });

    const rate = def.fx === "orbit" ? 8 : def.fx === "pulse" ? 16 : 12; // particles per second
    this.acc += dt * rate;
    while (this.acc >= 1) {
      this.acc -= 1;
      const rx = (this.rnd() - 0.5) * w * 1.25, rz = (this.rnd() - 0.5) * w * 0.7;
      const col = def.fx === "prism" ? RAINBOW[Math.floor(this.rnd() * RAINBOW.length)] : def.fxColors[this.rnd() < 0.5 ? 0 : 1];
      const at = new THREE.Vector3(c.x + rx, 0, c.z + rz + w * 0.15);
      switch (def.fx) {
        case "rise":
        case "prism":
          at.y = this.ground + this.rnd() * h * 0.5;
          rig.glowFx.emit({ at, vel: new THREE.Vector3(0, h * 0.3, 0), spread: w * 0.05, life: 2.0, size: w * 0.13, sizeEnd: 0, color: col, colorEnd: def.fxColors[1], shape: SHAPE.star, swirl: 0.6 });
          break;
        case "fall":
          at.y = this.ground + h * (1.05 + this.rnd() * 0.15);
          rig.glowFx.emit({ at, vel: new THREE.Vector3(0, -h * 0.3, 0), spread: w * 0.04, life: 2.6, size: w * 0.075, sizeEnd: w * 0.03, color: col, shape: this.rnd() < 0.4 ? SHAPE.star : SHAPE.glow, swirl: 0.8, alpha: 0.95 });
          break;
        case "petals":
          at.y = this.ground + h * (1.0 + this.rnd() * 0.15);
          rig.softFx.emit({ at, vel: new THREE.Vector3(w * 0.12, -h * 0.24, 0), spread: w * 0.06, life: 3.0, size: w * 0.07, sizeEnd: w * 0.045, color: col, colorEnd: "#FFFFFF", shape: SHAPE.drop, swirl: 1.4, alpha: 0.95 });
          break;
        case "orbit":
          at.y = this.ground + this.rnd() * h * 1.05;
          at.x = c.x + (this.rnd() - 0.5) * w * 1.5;
          rig.glowFx.emit({ at, life: 1.2, size: w * 0.1, sizeEnd: 0, color: col, shape: SHAPE.star });
          break;
        case "pulse":
          // data sparks: quick neon dots shooting up around the figure
          at.set(c.x + rx * 1.1, this.ground + this.rnd() * h * 0.8, c.z + w * 0.3);
          rig.glowFx.emit({ at, vel: new THREE.Vector3(0, h * 0.75, 0), life: 0.8, size: w * 0.06, sizeEnd: 0, color: col, shape: SHAPE.glow });
          break;
      }
    }
  }

  dispose(restore = true) {
    this.group.removeFromParent();
    this.gear.removeFromParent();
    this.hornHost.removeFromParent();
    this.anim = [];
    for (const g of this.geos) g.dispose();
    this.geos = [];
    if (restore) { this.rig.skinHue(0); this.rig.applySkin(null); }
  }
}
