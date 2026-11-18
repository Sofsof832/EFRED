// lib/companion3d/characters/laylaPainted.ts
// Layla from her reference sheet: the moon moth with leaf-feathered body,
// leaf antennae and crescent-moon wings, painted with the sheet's views.
// Signature "charmant sein": head tilt, a slow wink with a sparkle, a blush,
// little hearts floating up and a coy flutter of all four wings.

import * as THREE from "three";
import type { ActionDef, Theme } from "../rig";
import { PaintedRig, paintedBlobGeometry, type StageLook } from "../painted";
import { Flex, type FanStrip, type FeatherFan } from "../feathers";
import model from "../models/layla";
import { env, smooth, easeOutBack, heartGeometry, SHAPE, TAU, clamp, lerp } from "../kit";
import { MOON, SILVER, crescentGeometry, glowDisc, starGeometry } from "../accessories";

const THEME: Theme = { glow: "#C4B5FD", spark: "#FEF9C3", rim: "#D9CCFF", shadow: "#0d0520" };

// Evolution (the sheet is stage 3, "Mondmotte") — every stage has its own build and temper:
// 1 Mondraupe      – a fluffy moon caterpillar: her face on a curl of soft segments; wiggly and cuddly
// 2 Dämmerflügel   – a chubby, round moth baby with tiny wings; shy, hides behind a blush
// 3 Mondmotte      – the sheet
// 4 Herzenshüterin – fuller wings, a glowing heart jewel; warm-hearted, sends little hearts
// 5 Mondkönigin    – long moon-moth tails, a silver crescent tiara, glowing moon spots; graceful
const NO_WINGS = { hide: true };
export const LAYLA_LOOKS: Record<number, StageLook> = {
  1: {
    warp: { neck: 1.08, head: 1.14, body: 1, bodyY: 1 },
    parts: {
      body: { hide: true },
      wingL: NO_WINGS,
      wingR: NO_WINGS,
      wing2L: NO_WINGS,
      wing2R: NO_WINGS,
      antL: { scale: 0.6 },
      antR: { scale: 0.6 },
      head: { move: [0, -0.12, 0.02] },
    },
    round: { head: 0.25 },
    grade: { lift: 0.07, bright: 1.04 },
    eyes: 1.28,
  },
  2: {
    warp: { neck: 1.08, head: 1.18, body: 1.12, bodyY: 0.7, band: 0.12 },
    round: { body: 0.65, head: 0.15 },
    parts: {
      wingL: { scale: 0.58, rot: [0, 0, -0.25] },
      wingR: { scale: 0.58, rot: [0, 0, 0.25] },
      wing2L: { scale: 0.48 },
      wing2R: { scale: 0.48 },
      antL: { scale: 0.8 },
      antR: { scale: 0.8 },
    },
    grade: { lift: 0.05 },
    eyes: 1.18,
  },
  3: {},
  4: {
    warp: { neck: 1.08, head: 1.0, body: 1.1, bodyY: 1.03, band: 0.12 },
    parts: { wingL: { scale: 1.12 }, wingR: { scale: 1.12 }, wing2L: { scale: 1.08 }, wing2R: { scale: 1.08 } },
    grade: { sat: 1.05 },
    fx: { spots: 0.35 },
    glow: 0.03,
  },
  5: {
    parts: {
      wingL: { scale: 1.18 },
      wingR: { scale: 1.18 },
      wing2L: { scale: [1.0, 1.32, 1.0], rot: [0, 0, 0.1] },
      wing2R: { scale: [1.0, 1.32, 1.0], rot: [0, 0, -0.1] },
    },
    grade: { sat: 1.1, contrast: 1.04 },
    fx: { spots: 0.6, sparkle: 0.55 },
    sparkColor: "#FFF7D6",
    glow: 0.07,
  },
};

interface Heart {
  mesh: THREE.Mesh;
  age: number;
  life: number;
  vel: THREE.Vector3;
  spin: number;
  size: number;
}

export class LaylaPainted extends PaintedRig {
  readonly kind = "layla" as const;
  readonly signature = "charm";
  readonly theme = THEME;
  private hearts: Heart[] = [];
  private eyeAnchors: THREE.Object3D[] = [];

  private segments: THREE.Mesh[] = [];
  /** the moth wings as soft membranes: they trail the beat and ripple */
  private wings: { flex: Flex; part: string; side: number; open: number }[] = [];
  private leaves: { fan: FeatherFan; part: string; pz: number }[] = [];

  constructor(stage: number, tex: THREE.Texture) {
    super(stage, model, tex, LAYLA_LOOKS[stage] ?? {});
    this.buildWings(LAYLA_LOOKS[stage] ?? {});
    this.base = { ...this.base, lidTop: 0, lidBottom: 0, blush: 0 };
    const S = model.S, F = model.views.front!;
    for (const e of model.eyes) this.eyeAnchors.push(this.anchor("head", (e.cx - F.cx) / S, (F.by - e.cy) / S, 0.32));
    if (stage === 1) this.buildCaterpillar();
    if (stage === 4) this.buildHeartJewel();
    if (stage >= 5) {
      this.buildTiara();
      const aura = glowDisc(this.mats, "#B9A6FF", 1.1, 0.35);
      aura.position.set(0, 1.0, -0.35);
      this.root.add(aura);
    }
    const geo = heartGeometry(0.12, 0.045);
    this.disposables.push(geo);
    const mat = this.mats.skin("#F472B6", { rough: 0.3, emissive: "#EC4899", emissiveIntensity: 0.4 });
    for (let i = 0; i < 8; i++) {
      const m = new THREE.Mesh(geo, mat);
      m.visible = false;
      this.fx.add(m);
      this.hearts.push({ mesh: m, age: 1, life: 1, vel: new THREE.Vector3(), spin: 0, size: 1 });
    }
    // temper per stage
    this.fidgets = [
      ["wiggle", "shy", "wiggle"],
      ["shy", "peek", "flutter"],
      ["flutter", "shy", "twirl"],
      ["heartPuff", "flutter", "twirl"],
      ["moonGlow", "twirl", "flutter"],
    ][stage - 1];
    if (stage === 2) this.base = { ...this.base, blush: 0.35 };
    if (stage === 4) this.base = { ...this.base, blush: 0.2 };
    this.finish({ flap: 0, flapFast: 0, antenna: 0, breathe: 0, wiggle: 0, glowUp: 0 });
  }
  protected themeFor() {
    return THEME;
  }

  /**
   * The moth wings, the hanging lobes of the lower wings and the leaf antennae are one soft patch each, cut
   * from the sheet's silhouette (tools/companion3d/fans.py) and swept back like the cards were — but real
   * membranes: wings and lobes trail every beat and ripple, the leaves lag behind the sway of the antennae.
   */
  private buildWings(look: StageLook) {
    const strips = (model.fans ?? {}) as Record<string, FanStrip[]>;
    const pivots: Record<string, [number, number, number]> = {};
    for (const p of model.parts) pivots[p.id] = (p.pivot ?? [0, 0, 0]) as [number, number, number];
    const table = [
      ["wingL", 1, "wing"], ["wingR", -1, "wing"], ["wing2L", 1, "lobe"], ["wing2R", -1, "lobe"], ["antL", 1, "leaf"], ["antR", -1, "leaf"],
    ] as const;
    for (const [id, side, kind] of table) {
      const st = strips[id];
      if (!st || !this.parts[id] || look.parts?.[id]?.hide) continue;
      const pv = pivots[id];
      // swept back from the shoulder, the rim curling forward a little (the cupped wing of the sheet's side views)
      const zOf =
        kind === "wing"
          ? (x: number, _y: number) => { const dx = Math.abs(x - pv[0]); return -0.12 - 0.8 * dx + 0.35 * dx * dx; }
          : kind === "lobe"
            ? (x: number, _y: number) => { const dx = Math.abs(x - pv[0]); return -0.16 - 0.6 * dx + 0.3 * dx * dx; }
            : (x: number, _y: number) => -0.02 - 0.55 * Math.abs(x - pv[0]);
      const shape = kind === "leaf" ? { thick: 0.011, curl: 0, roof: 0.016, rows: 12 } : { thick: 0.007, curl: 0, roof: 0, rows: 16 };
      const fan = this.addFan(id, st, { zOf, shape, seed: 3 + side + (kind === "lobe" ? 5 : 0) });
      if (kind === "leaf") this.leaves.push({ fan, part: id, pz: 0 });
      else this.wings.push({ flex: new Flex(fan.feathers[0].mesh, this.flexMaterial()), part: id, side, open: 0 });
    }
  }

  /** stage 1: soft segments curling away under her head, every other one with a moon spot */
  private buildCaterpillar() {
    const body = this.part("body")!;
    const segs: [number, number, number, number, boolean][] = [
      // x, y, z, radius, moon spot
      [0.0, 0.8, 0.0, 0.27, false],
      [0.15, 0.52, -0.03, 0.24, true],
      [0.36, 0.33, -0.06, 0.21, false],
      [0.57, 0.22, -0.08, 0.18, true],
      [0.75, 0.17, -0.1, 0.14, false],
    ];
    for (const [x, y, z, r, spot] of segs) {
      // skin: the chest fluff, or a moon spot of the lower wing
      const at: [number, number, number] = spot ? [-0.3, 0.53, 0.05] : [0, 0.86, 0.05];
      const geo = paintedBlobGeometry([r, r * 0.92, r * 0.95], at, [r * 0.85, r * 0.85, r * 0.85], 22);
      const m = this.paintedMesh(geo, body);
      m.position.set(x, y, z);
      m.userData.base = m.position.clone();
      this.segments.push(m);
    }
  }

  /** stage 4: a glowing heart jewel set in the chest fluff */
  private buildHeartJewel() {
    const body = this.part("body")!;
    const at = this.restToPart("body", 0, 0.9, 0.3);
    body.updateWorldMatrix(true, true);
    const ray = new THREE.Raycaster(new THREE.Vector3(at.x, at.y, 3), new THREE.Vector3(0, 0, -1));
    const hit = ray.intersectObject(this.parts.body.mesh, false)[0];
    const gem = this.accessory(heartGeometry(0.09, 0.04), this.toon({ base: "#F472B6", shade: "#9D174D", light: "#FFD1E8" }, { gloss: 90, glow: 0.3 }), body, 0.008);
    gem.position.set(at.x, at.y, (hit ? hit.point.z : 0.2) + 0.03);
    gem.rotation.z = Math.PI;
    const halo = glowDisc(this.mats, "#F9A8D4", 0.2, 0.55);
    halo.position.copy(gem.position).add(new THREE.Vector3(0, 0, -0.01));
    body.add(halo);
  }

  /** stage 5: a silver crescent tiara with little stars */
  private buildTiara() {
    const head = this.part("head")!;
    const at = this.restToPart("head", 0, 1.52, 0.3);
    head.updateWorldMatrix(true, true);
    const w = head.localToWorld(at.clone());
    const ray = new THREE.Raycaster(new THREE.Vector3(w.x, w.y, 3), new THREE.Vector3(0, 0, -1));
    const hit = ray.intersectObject(this.parts.head.mesh, false)[0];
    const z = hit ? head.worldToLocal(hit.point.clone()).z : at.z;
    const tiara = new THREE.Group();
    tiara.position.set(at.x, at.y, z + 0.02);
    tiara.rotation.x = -0.25;
    head.add(tiara);
    const moon = this.accessory(crescentGeometry(0.11, 0.03), this.toon(MOON, { gloss: 60, glow: 0.35 }), tiara, 0.008);
    moon.rotation.z = Math.PI / 2;
    moon.position.y = 0.06;
    const silver = this.toon(SILVER, { gloss: 60, glow: 0.1 });
    for (const k of [-1, 1]) {
      const st = this.accessory(starGeometry(0.045, 0.014), silver, tiara, 0.006);
      st.position.set(k * 0.16, 0.0, -0.02);
      st.rotation.z = k * 0.3;
    }
    const halo = glowDisc(this.mats, "#E9E3FF", 0.32, 0.5);
    halo.position.set(0, 0.06, -0.02);
    tiara.add(halo);
  }
  protected outlineColor() {
    return "#230a55";
  }

  protected idle(t: number) {
    const p = this.pose;
    const st = this.stage;
    if (st === 1) {
      p.headRoll += Math.sin(t * 1.6) * 0.08;
      p.y += Math.abs(Math.sin(t * 1.6)) * 0.02;
      p.breathe += Math.sin(t * 3);
      return;
    }
    p.y += Math.sin(t * Math.PI * 2 / 3) * 0.03 + 0.03 + (st === 5 ? 0.05 : 0);
    p.roll += Math.sin(t * Math.PI * 2 / 3 + 0.5) * 0.025;
    p.headRoll += Math.sin(t * 1.2) * 0.05;
    p.flap += (Math.sin(t * (st === 2 ? 4.5 : st === 5 ? 1.6 : 2.3)) * 0.5 + 0.5) * (st === 5 ? 1.4 : 1);
    p.breathe += Math.sin(t * 2.3);
    if (st === 2) {
      // shy: keeps glancing down and away
      p.headPitch += 0.05;
      p.headRoll -= 0.05;
    }
  }

  protected apply(t: number, dt = 0) {
    const p = this.pose, e = this.e;
    this.part("body")!.rotation.set(p.lean, 0, p.roll);
    this.part("head")!.rotation.set(p.headPitch - e.lookY * 0.12, p.headYaw + e.lookX * 0.26, p.headRoll);
    const fast = clamp(p.flapFast, 0, 1);
    const quick = (Math.sin(t * 30) * 0.5 + 0.5) * fast;
    const slow = p.flap * 0.12;
    for (const [id, side, k] of [["wingL", 1, 1], ["wingR", -1, 1], ["wing2L", 1, 0.7], ["wing2R", -1, 0.7]] as const) {
      const w = this.part(id)!;
      const open = lerp(slow, quick * 0.7, fast) * k;
      // tips sweep back (around the body axis) and lift a touch
      w.rotation.set(0, side * open, side * open * 0.25);
    }
    for (const w of this.wings) {
      const open = w.side * this.part(w.part)!.rotation.y;
      const vel = dt > 0 ? (open - w.open) / dt : 0;
      w.open = open;
      w.flex.update(t, dt, { vel: clamp(vel, -12, 12), wave: 1 - 0.6 * fast, shiver: fast });
    }
    const sway = Math.sin(t * 1.8) * 0.06 + p.antenna * 0.18;
    this.part("antL")!.rotation.set(-p.antenna * 0.1, 0, -sway);
    this.part("antR")!.rotation.set(-p.antenna * 0.1, 0, sway * 0.9 + Math.sin(t * 2.1) * 0.02);
    for (const l of this.leaves) {
      // the leaf lags behind the sway of its stalk and lives a little on its own
      const g = this.part(l.part)!;
      const vz = dt > 0 ? (g.rotation.z - l.pz) / dt : 0;
      l.pz = g.rotation.z;
      l.fan.update(t, dt, { velZ: clamp(vz, -8, 8), wave: 0.9, shiver: p.antenna * 0.5 });
    }
    this.applyFace();
    this.uni.uEmissive.value = 0.05 + e.glow * 0.25;
    const wig = 1 + p.wiggle * 3;
    for (let i = 0; i < this.segments.length; i++) {
      const m = this.segments[i];
      const b = m.userData.base as THREE.Vector3;
      const w = Math.sin(t * (3 + p.wiggle * 6) - i * 0.9);
      m.position.set(b.x, b.y + w * 0.012 * wig * (i > 0 ? 1 : 0.4), b.z);
      m.scale.set(1 + w * 0.025 * wig, 1 - w * 0.025 * wig, 1 + w * 0.025 * wig);
    }
    this.uni.uSpots.value = (this.look.fx?.spots ?? 0) + p.glowUp * 0.8;
  }

  private spawnHeart(at: THREE.Vector3, vel: THREE.Vector3, size = 1) {
    const h = this.hearts.find((q) => q.age >= q.life);
    if (!h) return;
    h.age = 0;
    h.life = 1.6 + this.rand() * 0.5;
    h.vel.copy(vel);
    h.spin = (this.rand() - 0.5) * 3;
    h.size = size;
    h.mesh.position.copy(at);
    h.mesh.visible = true;
  }

  protected ambient(t: number, dt: number) {
    for (const h of this.hearts) {
      if (h.age >= h.life) {
        h.mesh.visible = false;
        continue;
      }
      h.age += dt;
      const u = h.age / h.life;
      h.vel.multiplyScalar(Math.exp(-1.2 * dt));
      h.mesh.position.addScaledVector(h.vel, dt);
      h.mesh.position.x += Math.sin(h.age * 6 + h.spin) * 0.004;
      h.mesh.rotation.set(0, Math.sin(h.age * 3) * 0.6, Math.sin(h.age * 4 + h.spin) * 0.25);
      const s = easeOutBack(smooth(0, 0.18, u)) * (1 - smooth(0.7, 1, u)) * h.size;
      h.mesh.scale.setScalar(Math.max(0.0001, s));
    }
    // moon dust around the wings
    const rate = 2 + this.stage * 0.8;
    if (Math.floor(t * rate) !== Math.floor((t - dt) * rate)) {
      const side = this.rand() < 0.5 ? 1 : -1;
      const w = this.part(side > 0 ? "wingL" : "wingR")!;
      const at = this.world(w, new THREE.Vector3(side * (0.25 + this.rand() * 0.55), (this.rand() - 0.3) * 0.6, 0.04));
      this.glowFx.emit({ at, vel: new THREE.Vector3(0, 0.25, 0.05), spread: 0.06, life: 1.3, size: 0.09, sizeEnd: 0, color: "#FFFFFF", colorEnd: "#FEF9C3", shape: SHAPE.star });
    }
  }

  protected charActions(): Record<string, ActionDef> {
    return {
      charm: {
        dur: 3.3,
        run: (c) => {
          const u = c.u;
          const k = env(u, 0.0, 0.35, 2.5, 3.2);
          c.add("headRoll", 0.22 * k);
          c.add("headPitch", 0.05 * k);
          c.add("roll", Math.sin(u * 4) * 0.04 * k);
          c.add("y", 0.05 * env(u, 0.8, 1.2, 2.2, 2.8));
          c.face("blush", 1, k);
          c.face("lookX", 0, k);
          c.face("lookY", 0.05, k);
          // lash flutter, then the wink
          const flutter = env(u, 0.12, 0.16, 0.36, 0.4) * (Math.sin(u * 60) * 0.5 + 0.5);
          c.face("lidTop", 0.7 * flutter, flutter > 0 ? 1 : 0);
          const wink = env(u, 0.5, 0.62, 0.95, 1.1);
          c.face("winkL", 1, wink);
          c.face("happy", 0, 1);
          c.add("flapFast", env(u, 0.85, 1.0, 2.0, 2.4));
          c.add("antenna", env(u, 0.6, 0.8, 2.2, 2.6));
          if (c.at(0.64)) {
            const at = this.world(this.eyeAnchors[0]).add(new THREE.Vector3(-0.06, 0.06, 0.05));
            this.glowFx.emit({ at, size: 0.42, sizeEnd: 0.05, life: 0.55, color: "#FFFFFF", colorEnd: "#FEF9C3", shape: SHAPE.star });
            this.glowFx.emit({ at, size: 0.5, sizeEnd: 0.2, life: 0.35, color: "#C4B5FD", alpha: 0.6 });
          }
          if (c.every(0.15, 0.8, 1.7)) {
            const side = Math.floor(u / 0.15) % 2 === 0 ? 1 : -1;
            const from = this.world(this.part("head")!, new THREE.Vector3(side * 0.36, 1.4, 0.15));
            const v = new THREE.Vector3(side * (0.35 + this.rand() * 0.5), 0.95 + this.rand() * 0.4, 0.2);
            this.spawnHeart(from, v, 0.75 + this.rand() * 0.4);
          }
        },
      },
      wiggle: {
        dur: 1.6,
        run: (c) => {
          const k = env(c.u, 0, 0.2, 1.2, 1.6);
          c.add("wiggle", k);
          c.face("happy", 1, env(c.u, 0.3, 0.45, 1.1, 1.4));
          c.face("blush", 0.6, k);
        },
      },
      peek: {
        dur: 2.0,
        run: (c) => {
          const hide = env(c.u, 0, 0.3, 0.9, 1.2);
          c.add("headPitch", 0.18 * hide);
          c.face("lidTop", 0.6, hide);
          c.face("lookX", 0.7, hide);
          const peek = env(c.u, 1.0, 1.2, 1.7, 2.0);
          c.face("lookX", 0, peek);
          c.face("blush", 1, hide + peek);
          c.face("happy", 0.8, peek);
        },
      },
      heartPuff: {
        dur: 1.8,
        run: (c) => {
          const k = env(c.u, 0, 0.25, 1.2, 1.8);
          c.add("headRoll", 0.12 * k);
          c.face("happy", 0.9, k);
          c.face("blush", 0.7, k);
          if (c.at(0.45) || c.at(0.75)) {
            const from = this.world(this.part("body")!, new THREE.Vector3(0, 0.95, 0.3));
            this.spawnHeart(from, new THREE.Vector3((this.rand() - 0.5) * 0.6, 0.9, 0.25), 0.7);
          }
        },
      },
      moonGlow: {
        dur: 2.4,
        run: (c) => {
          const k = env(c.u, 0, 0.6, 1.6, 2.4);
          c.add("glowUp", k);
          c.add("flapFast", 0.4 * k);
          c.add("y", 0.05 * k);
          c.face("lidTop", 0.4, k);
          c.face("glow", 0.6, k);
        },
      },
      flutter: {
        dur: 1.3,
        run: (c) => {
          const k = env(c.u, 0, 0.15, 0.9, 1.3);
          c.add("flapFast", k);
          c.add("y", 0.04 * k);
        },
      },
      shy: {
        dur: 1.6,
        run: (c) => {
          const k = env(c.u, 0, 0.25, 1.1, 1.6);
          c.face("blush", 1, k);
          c.face("lookX", -0.8, k);
          c.face("lookY", -0.4, k);
          c.face("lidTop", 0.3, k);
          c.add("headRoll", -0.14 * k);
          c.add("headPitch", 0.08 * k);
        },
      },
      twirl: {
        dur: 1.6,
        run: (c) => {
          c.add("spinY", TAU * smooth(0.1, 1.3, c.u));
          c.add("flapFast", env(c.u, 0, 0.2, 1.1, 1.5));
        },
      },
    };
  }
}
