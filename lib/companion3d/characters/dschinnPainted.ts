// lib/companion3d/characters/dschinnPainted.ts
// Dschinn from his reference sheet: the flame genie with crossed arms, gold
// earrings and bracelets, flame hair and a smoke tail — painted with the
// sheet's own views. The floating flame droplets around him are real 3D
// orbs. Signature "Lachen": head thrown back, eyes squeezed shut, the grin
// stretches wide open, he shakes with laughter and tears of joy fly.

import * as THREE from "three";
import type { ActionDef, Theme } from "../rig";
import { PaintedRig, type StageLook } from "../painted";
import type { FanStrip, FeatherFan } from "../feathers";
import model from "../models/dschinn";
import { env, smooth, SHAPE, TAU, clamp } from "../kit";
import { GOLD, RUBY, SAPPHIRE, crownProfile, crownTips, dropGemGeometry, gemGeometry, glowDisc, hugBand, lampGeometry } from "../accessories";

const THEME: Theme = { glow: "#FCD34D", spark: "#FEF3C7", rim: "#FFD36B", shadow: "#1d1004" };

// Evolution (the sheet is stage 3, "Wunschbringer") — every stage has its own build and temper:
// 1 Rauchwicht         – a round, giggly head on a puff of smoke; can't sit still
// 2 Schalkgeist        – a chubby little imp with a round belly; a prankster, winks and snickers
// 3 Wunschbringer      – the sheet
// 4 Wesir der Wünsche  – broader, golden circlet with a ruby, his own magic lamp; smug and clever
// 5 Sultan der Wünsche – big and broad, jewelled crown, glowing lamp; grants wishes with a booming laugh
export const DSCHINN_LOOKS: Record<number, StageLook> = {
  1: {
    warp: { neck: 1.0, head: 1.18, body: 1, bodyY: 1 },
    round: { head: 0.3, tail: 0.25 },
    parts: {
      body: { hide: true },
      curlL: { hide: true },
      curlR: { hide: true },
      tail: { scale: [1.0, 0.95, 1.0], move: [0, 0.5, 0.03] },
    },
    grade: { lift: 0.06, bright: 1.04, sat: 0.95 },
    eyes: 1.28,
  },
  2: {
    warp: { neck: 1.0, head: 1.14, body: 1.08, bodyY: 0.78 },
    round: { body: 0.6, head: 0.12 },
    parts: { curlL: { scale: 0.7 }, curlR: { scale: 0.7 }, tail: { scale: 0.85 } },
    grade: { lift: 0.03 },
    eyes: 1.14,
  },
  3: {},
  4: {
    warp: { neck: 1.0, head: 1.0, body: 1.1, bodyY: 1.02 },
    parts: { curlL: { scale: 1.12 }, curlR: { scale: 1.12 }, tail: { scale: 1.1 } },
    grade: { sat: 1.05, contrast: 1.03 },
    glow: 0.03,
  },
  5: {
    warp: { neck: 1.0, head: 1.0, body: 1.2, bodyY: 1.06 },
    parts: { curlL: { scale: 1.25 }, curlR: { scale: 1.25 }, tail: { scale: 1.2 } },
    grade: { sat: 1.08, contrast: 1.05, bright: 1.03 },
    fx: { sparkle: 0.5 },
    sparkColor: "#FFF6D6",
    glow: 0.07,
  },
};

interface Orb {
  mesh: THREE.Mesh;
  r: number;
  h: number;
  phase: number;
  speed: number;
  size: number;
}

export class DschinnPainted extends PaintedRig {
  readonly kind = "dschinn" as const;
  readonly signature = "laugh";
  readonly theme = THEME;
  private orbs: Orb[] = [];
  private eyeAnchors: THREE.Object3D[] = [];
  private hairTop = new THREE.Object3D();

  private lamp: THREE.Group | null = null;
  /** the pointed ears are soft, leaf-like patches that lag behind a head turn */
  private ears: { fan: FeatherFan; part: string; pz: number }[] = [];

  constructor(stage: number, tex: THREE.Texture) {
    super(stage, model, tex, DSCHINN_LOOKS[stage] ?? {});
    this.buildEars(DSCHINN_LOOKS[stage] ?? {});
    this.base = { ...this.base, lidTop: 0, lidBottom: 0, blush: 0, mouthOpen: 0 };
    const S = model.S, F = model.views.front!;
    for (const e of model.eyes) {
      this.eyeAnchors.push(this.anchor("head", (e.cx - F.cx) / S + Math.sign(e.cx - F.cx) * 0.06, (F.by - e.cy) / S - 0.02, 0.28));
    }
    const hp = this.parts.head.mesh.geometry.attributes.position as THREE.BufferAttribute;
    let top = 0;
    for (let i = 1; i < hp.count; i++) if (hp.getY(i) > hp.getY(top)) top = i;
    this.hairTop.position.set(hp.getX(top), hp.getY(top) - 0.05, hp.getZ(top));
    this.parts.head.mesh.add(this.hairTop);
    // floating flame droplets (they were painted around him on the sheet)
    const orbMat = this.mats.skin("#FFB21E", { rough: 0.35, emissive: "#FF9F0A", emissiveIntensity: 0.55 });
    const orbGeo = new THREE.SphereGeometry(1, 18, 14);
    this.disposables.push(orbGeo);
    const n = 4 + this.stage;
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(orbGeo, orbMat);
      m.userData.noBounds = true;
      this.root.add(m);
      this.orbs.push({ mesh: m, r: 0.62 + (i % 3) * 0.12, h: 0.35 + ((i * 0.37) % 1) * 1.45, phase: (i / n) * TAU, speed: 0.35 + (i % 4) * 0.08, size: 0.025 + (i % 3) * 0.012 });
    }
    if (stage === 4) this.buildCirclet();
    if (stage >= 5) this.buildCrown();
    if (stage >= 4) this.buildLamp(stage >= 5);
    // temper per stage
    this.fidgets = [
      ["giggle", "twirl", "giggle"],
      ["wink", "snicker", "tease"],
      ["wink", "chuckle", "orbit"],
      ["lampRub", "wink", "orbit"],
      ["grantWish", "chuckle", "lampRub"],
    ][stage - 1];
    if (stage === 4) this.base = { ...this.base, lidTop: 0.12, lidTilt: 0.1 };
    this.finish({ breathe: 0, shake: 0, orbFast: 0, tailSwish: 0, lampGlow: 0 });
  }
  /** the ears: one soft, swept-back patch each, cut from the sheet's silhouette (tools/companion3d/fans.py) */
  private buildEars(look: StageLook) {
    const strips = (model.fans ?? {}) as Record<string, FanStrip[]>;
    for (const id of ["earL", "earR"]) {
      const st = strips[id];
      if (!st || !this.parts[id] || look.parts?.[id]?.hide) continue;
      const pv = (model.parts.find((q) => q.id === id)?.pivot ?? [0, 0, 0]) as [number, number, number];
      const zOf = (x: number, _y: number) => -0.04 - 0.9 * Math.abs(x - pv[0]);
      const fan = this.addFan(id, st, { zOf, shape: { thick: 0.012, curl: -0.03, roof: 0.01, rows: 10 }, seed: id === "earL" ? 7 : 8 });
      this.ears.push({ fan, part: id, pz: 0 });
    }
  }

  protected themeFor() {
    return THEME;
  }

  /** stage 4: a golden circlet across the forehead with a ruby drop */
  private buildCirclet() {
    const head = this.part("head")!;
    const y = this.restToPart("head", 0, 1.5, 0).y + this.pivots.head.y;
    const band = hugBand(this.parts.head.mesh, head, { y, tilt: 0.1, height: 0.045, offset: 0.006, thick: 0.02, seg: 56 });
    this.accessory(band.geometry, this.toon(GOLD, { gloss: 50 }), head, 0.008);
    const gem = this.accessory(dropGemGeometry(0.05), this.toon(RUBY, { gloss: 90, glow: 0.15 }), head, 0.008);
    gem.position.copy(band.outer[28]).add(new THREE.Vector3(0, -0.025, 0.022));
  }

  /** stage 5: a jewelled crown, the flame hair rising out of it */
  private buildCrown() {
    const head = this.part("head")!;
    const y = this.restToPart("head", 0, 1.52, 0).y + this.pivots.head.y;
    const n = 5;
    const band = hugBand(this.parts.head.mesh, head, { y, tilt: 0.12, height: crownProfile(n, 0.062, 0.135, 0.5), offset: 0.008, thick: 0.024, flare: 0.3, seg: 80 });
    const gold = this.toon(GOLD, { gloss: 50, glow: 0.05 });
    this.accessory(band.geometry, gold, head, 0.009);
    const pearl = this.toon({ base: "#FFF7E8", shade: "#C9A77A", light: "#FFFFFF" }, { gloss: 60 });
    const seg = 80;
    for (const a of crownTips(n)) {
      const i = Math.round(((a + Math.PI) / (Math.PI * 2)) * seg) % seg;
      const m = this.accessory(new THREE.SphereGeometry(0.022, 12, 8), pearl, head, 0.006);
      m.position.copy(band.top[i]);
    }
    const ruby = this.accessory(gemGeometry(0.045, 1.3), this.toon(RUBY, { gloss: 90, glow: 0.18 }), head, 0.008);
    ruby.position.copy(band.outer[seg / 2]).lerp(band.top[seg / 2], 0.45).add(new THREE.Vector3(0, 0, 0.02));
    for (const k of [-1, 1]) {
      const i = seg / 2 + k * 9;
      const sap = this.accessory(gemGeometry(0.028, 1.1), this.toon(SAPPHIRE, { gloss: 90, glow: 0.12 }), head, 0.006);
      sap.position.copy(band.outer[i]).lerp(band.top[i], 0.4);
      sap.position.add(sap.position.clone().sub(band.centre).setY(0).normalize().multiplyScalar(0.018));
    }
  }

  /** stage 4+: his magic lamp hovers at his side */
  private buildLamp(glowing: boolean) {
    const lamp = new THREE.Group();
    const gold = this.toon(GOLD, { gloss: 46, glow: glowing ? 0.18 : 0 });
    for (const g of lampGeometry()) this.accessory(g, gold, lamp, 0.008);
    const gem = this.accessory(gemGeometry(0.02, 1.1), this.toon(RUBY, { gloss: 90, glow: 0.2 }), lamp, 0.005);
    gem.position.set(0, 0.0, 0.085);
    if (glowing) {
      const halo = glowDisc(this.mats, "#FFD36B", 0.32, 0.55);
      halo.position.z = -0.05;
      lamp.add(halo);
    }
    lamp.scale.setScalar(1.2);
    lamp.rotation.set(0.15, -0.5, 0);
    this.root.add(lamp);
    this.lamp = lamp;
  }
  protected outlineColor() {
    return "#4a1d02";
  }

  protected idle(t: number) {
    const p = this.pose;
    const st = this.stage;
    if (st === 1) {
      // the wisp can't sit still: bobs, sways, spins its head
      p.y += Math.sin(t * 3.1) * 0.05 + 0.05;
      p.roll += Math.sin(t * 1.9) * 0.08;
      p.headRoll += Math.sin(t * 2.3) * 0.07;
      p.tailSwish += Math.sin(t * 3.2) * 1.4;
      p.breathe += Math.sin(t * 3.4);
      return;
    }
    p.y += Math.sin(t * Math.PI * 2 / 2.8) * 0.04 + 0.03;
    p.roll += Math.sin(t * Math.PI * 2 / 2.8 + 0.8) * (st === 2 ? 0.06 : 0.03);
    p.headRoll += Math.sin(t * 1.1 + 0.4) * 0.05;
    p.breathe += Math.sin(t * 2.6) * (st >= 4 ? 1.4 : 1);
    p.tailSwish += Math.sin(t * 1.7);
    if (st >= 4) p.headPitch -= 0.04;
  }

  protected apply(t: number, dt = 0) {
    const p = this.pose, e = this.e;
    this.part("body")!.rotation.set(p.lean, 0, p.roll);
    const b = 1 + p.breathe * 0.01;
    this.part("body")!.scale.set(b, 1 + p.breathe * 0.006, b);
    this.part("head")!.rotation.set(p.headPitch - e.lookY * 0.12, p.headYaw + e.lookX * 0.3, p.headRoll);
    this.part("tail")!.rotation.set(Math.sin(t * 1.3) * 0.04, 0, p.tailSwish * 0.07);
    this.part("curlL")!.rotation.set(0, 0, Math.sin(t * 1.9) * 0.05);
    this.part("curlR")!.rotation.set(0, 0, -Math.sin(t * 1.7 + 1) * 0.05);
    this.part("earL")!.rotation.z = Math.sin(t * 1.3) * 0.03;
    this.part("earR")!.rotation.z = -Math.sin(t * 1.3 + 0.5) * 0.03;
    for (const ear of this.ears) {
      const g = this.part(ear.part)!;
      const vz = dt > 0 ? (g.rotation.z - ear.pz) / dt : 0;
      ear.pz = g.rotation.z;
      ear.fan.update(t, dt, { velZ: clamp(vz, -8, 8), wave: 0.6, shiver: p.orbFast * 0.3 });
    }
    this.applyFace();
    if (this.lamp) {
      this.lamp.position.set(-0.86, 0.46 + Math.sin(t * 1.6) * 0.04 + p.y * 0.5 + p.lampGlow * 0.12, 0.12);
      this.lamp.rotation.z = Math.sin(t * 1.2) * 0.06 + Math.sin(t * 9) * 0.08 * p.lampGlow;
      this.lamp.scale.setScalar(1.2 * (1 + p.lampGlow * 0.12));
    }
    const speed = 1 + p.orbFast * 4;
    for (const o of this.orbs) {
      o.phase += 0.016 * o.speed * speed;
      const a = o.phase;
      o.mesh.position.set(Math.cos(a) * o.r, o.h + Math.sin(a * 2.3) * 0.06 + this.pose.y, Math.sin(a) * o.r * 0.55);
      const pulse = 1 + Math.sin(t * 3 + o.h * 7) * 0.12;
      o.mesh.scale.setScalar(o.size * pulse);
    }
  }

  protected ambient(t: number, dt: number) {
    if (this.lamp && Math.floor(t * 6) !== Math.floor((t - dt) * 6)) {
      const at = this.world(this.lamp, new THREE.Vector3(0.31, 0.11, 0));
      this.softFx.emit({ at, vel: new THREE.Vector3(0.05, 0.35, 0), spread: 0.05, life: 1.2, size: 0.05, sizeEnd: 0.16, color: "#FFE7A3", colorEnd: "#F59E0B", alpha: 0.45 });
    }
    const rate = 3 + this.stage;
    if (Math.floor(t * rate) !== Math.floor((t - dt) * rate)) {
      const at = this.world(this.hairTop, new THREE.Vector3((this.rand() - 0.5) * 0.15, 0, 0));
      this.glowFx.emit({ at, vel: new THREE.Vector3((this.rand() - 0.5) * 0.25, 0.6, 0), spread: 0.1, life: 0.9, size: 0.06, sizeEnd: 0.01, color: "#FFF7D6", colorEnd: "#F59E0B", swirl: 2 });
    }
  }

  protected charActions(): Record<string, ActionDef> {
    return {
      laugh: {
        dur: 3.1,
        run: (c) => {
          const u = c.u;
          const k = env(u, 0.0, 0.3, 2.3, 2.65);
          const shake = Math.abs(Math.sin(u * Math.PI * 4.4));
          c.add("headPitch", -0.17 * k + 0.05 * env(u, 0, 0.12, 0.12, 0.3));
          c.add("lean", -0.08 * k);
          c.add("y", shake * 0.06 * k);
          c.add("sq", (shake - 0.5) * 0.04 * k);
          c.add("headRoll", Math.sin(u * 9) * 0.04 * k);
          c.add("orbFast", k);
          c.face("happy", 1, k);
          c.face("mouthOpen", 0.95 + shake * 0.05, k);
          // wipe a tear
          const wipe = env(u, 2.35, 2.6, 2.8, 3.05);
          c.add("headRoll", -0.1 * wipe);
          c.face("winkR", 1, wipe);
          if (c.every(0.11, 0.35, 2.2)) {
            const side = Math.floor(u / 0.11) % 2 === 0 ? 0 : 1;
            const s = side === 0 ? -1 : 1;
            const out = this.dir(this.part("head")!, new THREE.Vector3(s * 1.1, 0.9, 0.5)).multiplyScalar(1.15);
            this.softFx.emit({ at: this.world(this.eyeAnchors[side]), vel: out, spread: 0.18, life: 0.8, size: 0.07, sizeEnd: 0.05, color: "#BFE3FF", colorEnd: "#7CC4FF", gravity: -4.2, shape: SHAPE.drop, alpha: 0.95 });
          }
          if (c.every(0.23, 0.3, 2.2)) {
            const h = this.world(this.part("head")!, new THREE.Vector3((this.rand() - 0.5) * 0.9, 1.75, 0.1));
            this.glowFx.emit({ at: h, vel: new THREE.Vector3((this.rand() - 0.5) * 0.6, 0.9, 0.2), life: 0.7, size: 0.12, sizeEnd: 0.03, color: "#FFFBEA", colorEnd: "#FBBF24", shape: SHAPE.star });
          }
        },
      },
      giggle: {
        dur: 1.3,
        run: (c) => {
          const k = env(c.u, 0, 0.12, 0.9, 1.3);
          c.face("happy", 1, k);
          c.face("mouthOpen", 0.55, k);
          c.add("y", Math.abs(Math.sin(c.u * 24)) * 0.04 * k);
          c.add("headRoll", Math.sin(c.u * 14) * 0.06 * k);
        },
      },
      twirl: {
        dur: 1.5,
        run: (c) => {
          c.add("spinY", TAU * smooth(0.1, 1.2, c.u));
          c.add("y", Math.sin(Math.PI * smooth(0.1, 1.2, c.u)) * 0.12);
          c.face("happy", 1, env(c.u, 1.1, 1.2, 1.35, 1.5));
        },
      },
      snicker: {
        dur: 1.6,
        run: (c) => {
          const k = env(c.u, 0, 0.15, 1.2, 1.6);
          c.face("winkL", 0.6, k);
          c.face("mouthOpen", 0.35, k);
          c.add("roll", Math.sin(c.u * 30) * 0.025 * k);
          c.add("headPitch", 0.06 * k);
        },
      },
      tease: {
        dur: 2.0,
        run: (c) => {
          const lean = env(c.u, 0, 0.35, 0.9, 1.2);
          c.add("z", 0.18 * lean);
          c.add("lean", 0.1 * lean);
          c.face("lidTop", 0.35, lean);
          c.face("lookX", 0, lean);
          const laugh = env(c.u, 1.1, 1.25, 1.7, 2.0);
          c.face("happy", 1, laugh);
          c.face("mouthOpen", 0.8, laugh);
          c.add("y", Math.abs(Math.sin(c.u * 22)) * 0.03 * laugh);
        },
      },
      lampRub: {
        dur: 2.2,
        run: (c) => {
          const k = env(c.u, 0, 0.3, 1.7, 2.2);
          c.add("headYaw", -0.35 * k);
          c.face("lookX", -0.9, k);
          c.face("lookY", -0.4, k);
          c.add("lampGlow", k);
          if (c.at(1.0) && this.lamp) this.burst(this.world(this.lamp), "#FDE68A", 12, 0.7);
          c.face("happy", 0.8, env(c.u, 1.2, 1.4, 1.8, 2.1));
        },
      },
      grantWish: {
        dur: 2.6,
        run: (c) => {
          const k = env(c.u, 0, 0.3, 2.0, 2.6);
          c.add("orbFast", 1.5 * k);
          c.add("y", 0.06 * k);
          c.add("headPitch", -0.12 * k);
          c.face("happy", 1, k);
          c.face("mouthOpen", 0.7, env(c.u, 0.5, 0.7, 1.6, 2.0));
          if (c.every(0.12, 0.6, 1.8)) {
            const at = this.world(this.part("head")!, new THREE.Vector3((this.rand() - 0.5) * 1.6, 0.3 + this.rand() * 1.2, 0.3));
            this.glowFx.emit({ at, vel: new THREE.Vector3(0, 0.4, 0.1), life: 0.9, size: 0.14, sizeEnd: 0.02, color: "#FFFBEA", colorEnd: "#FBBF24", shape: SHAPE.star });
          }
        },
      },
      wink: {
        dur: 1.2,
        run: (c) => {
          const k = env(c.u, 0, 0.12, 0.7, 1.0);
          c.face("winkR", 1, k);
          c.add("headRoll", -0.1 * k);
          if (c.at(0.18)) this.burst(this.world(this.eyeAnchors[0]), "#FDE68A", 5, 0.6);
        },
      },
      chuckle: {
        dur: 1.4,
        run: (c) => {
          const k = env(c.u, 0, 0.15, 1.0, 1.4);
          c.face("happy", 1, k);
          c.face("mouthOpen", 0.6, k);
          c.add("y", Math.abs(Math.sin(c.u * 20)) * 0.022 * k);
        },
      },
      orbit: {
        dur: 1.8,
        run: (c) => {
          c.add("orbFast", env(c.u, 0, 0.3, 1.2, 1.8));
          c.add("headRoll", Math.sin(c.u * 4) * 0.06 * env(c.u, 0, 0.3, 1.2, 1.8));
        },
      },
    };
  }
}
