// lib/companion3d/characters/ankaPainted.ts
// Anka from her reference sheet: the phoenix with spread flame-feather
// wings, painted with the sheet's own views. Signature "Feuer machen": she
// turns, draws a breath with her wings rising, then breathes a stream of
// fire across the screen while embers pour off her crest.

import * as THREE from "three";
import type { ActionDef, Theme } from "../rig";
import { PaintedRig, type CopyLook, type StageLook } from "../painted";
import { FeatherFan, type FanStrip } from "../feathers";
import model from "../models/anka";
import { env, smooth, SHAPE, TAU, clamp } from "../kit";
import { GOLD, RUBY, flameBladeGeometry, gemGeometry, glowDisc } from "../accessories";

const THEME: Theme = { glow: "#FB923C", spark: "#FDE68A", rim: "#FFB15C", shadow: "#1c0806" };

// Evolution (the sheet is stage 3, "Feuervogel") — every stage has its own build and temper:
// 1 Glutküken       – a round fluff ball of a chick, huge eyes, wing stubs; clumsy, sneezes sparks
// 2 Flammenschwinge – a chunky, chesty youngster; cocky, shows off its new wings
// 3 Feuervogel      – the sheet
// 4 Phönixherrscher – broad and powerful: double wings, a fanned tail, a golden flame crown; proud
// 5 Urphönix        – the body turns to living fire, burning wing edges, a crown of fire; floats
const WING_BACK: [number, number, number] = [0.78, 0.5, 0.42];
/** how far the wings sweep back at rest (rad) */
const SWEEP = 0.6;
export const ANKA_LOOKS: Record<number, StageLook> = {
  1: {
    warp: { neck: 1.27, head: 1.28, body: 1.02, bodyY: 0.7, band: 0.14 },
    round: { body: 0.9, head: 0.35 },
    parts: {
      wingL: { scale: 0.4, rot: [0, 0, -0.75] },
      wingR: { scale: 0.4, rot: [0, 0, 0.75] },
      tail: { scale: [0.5, 0.38, 0.5] },
      talons: { scale: 0.85 },
    },
    grade: { hue: 0.12, lift: 0.08, sat: 0.92, bright: 1.05 },
    eyes: 1.34,
  },
  2: {
    warp: { neck: 1.27, head: 1.17, body: 1.3, bodyY: 0.8, band: 0.14 },
    round: { body: 0.65, head: 0.2 },
    parts: {
      wingL: { scale: 0.7, rot: [0, 0, -0.1] },
      wingR: { scale: 0.7, rot: [0, 0, 0.1] },
      tail: { scale: [0.75, 0.68, 0.75] },
      talons: { scale: 1.1 },
    },
    grade: { hue: 0.06, lift: 0.035 },
    eyes: 1.16,
  },
  3: {},
  4: {
    warp: { neck: 1.27, head: 1.0, body: 1.16, bodyY: 1.03, band: 0.14 },
    parts: { wingL: { scale: 1.1 }, wingR: { scale: 1.1 }, tail: { scale: 1.08 }, talons: { scale: 1.1 } },
    copies: [
      { of: "wingL", rot: [0, 0, -0.34], scale: 0.94, move: [0, -0.02, -0.04], tint: WING_BACK },
      { of: "wingR", rot: [0, 0, 0.34], scale: 0.94, move: [0, -0.02, -0.04], tint: WING_BACK },
      { of: "tail", rot: [0, 0, 0.42], scale: 0.92, move: [0, 0, -0.03], tint: WING_BACK },
      { of: "tail", rot: [0, 0, -0.42], scale: 0.92, move: [0, 0, -0.03], tint: WING_BACK },
    ],
    grade: { sat: 1.07, contrast: 1.04 },
    glow: 0.03,
  },
  5: {
    warp: { neck: 1.27, head: 1.0, body: 1.1, bodyY: 1.05, band: 0.14 },
    parts: { wingL: { scale: 1.2 }, wingR: { scale: 1.2 }, tail: { scale: 1.15 } },
    copies: [
      { of: "wingL", rot: [0, 0, -0.36], scale: 0.96, move: [0, -0.02, -0.04], tint: [1.0, 0.72, 0.4], glow: 0.35 },
      { of: "wingR", rot: [0, 0, 0.36], scale: 0.96, move: [0, -0.02, -0.04], tint: [1.0, 0.72, 0.4], glow: 0.35 },
      { of: "tail", rot: [0, 0, 0.45], scale: 0.95, move: [0, 0, -0.03], tint: [1.0, 0.72, 0.4], glow: 0.35 },
      { of: "tail", rot: [0, 0, -0.45], scale: 0.95, move: [0, 0, -0.03], tint: [1.0, 0.72, 0.4], glow: 0.35 },
    ],
    grade: { sat: 1.1, bright: 1.04 },
    fx: { fire: 1 },
    glow: 0.1,
  },
};

export class AnkaPainted extends PaintedRig {
  readonly kind = "anka" as const;
  readonly signature = "fire";
  readonly theme = THEME;
  private beakTip = new THREE.Object3D();
  private crestTop = new THREE.Object3D();
  private fireLight = new THREE.PointLight(0xff8a2a, 0, 4, 2);
  /** loose feathers of the wings and the tail */
  private fans: { fan: FeatherFan; part: string; side: number; pz: number; py: number; wave: number }[] = [];

  constructor(stage: number, tex: THREE.Texture) {
    super(stage, model, tex, ANKA_LOOKS[stage] ?? {});
    this.buildFans(ANKA_LOOKS[stage] ?? {});
    this.base = { ...this.base, lidTop: 0, lidBottom: 0, blush: 0 };
    // beak tip = front-most point of the beak mesh (rest pose)
    const beak = this.parts.beak.mesh;
    const pos = beak.geometry.attributes.position as THREE.BufferAttribute;
    let best = 0;
    for (let i = 1; i < pos.count; i++) if (pos.getZ(i) > pos.getZ(best)) best = i;
    this.beakTip.position.set(pos.getX(best), pos.getY(best) - 0.02, pos.getZ(best) + 0.02);
    beak.add(this.beakTip);
    const head = this.parts.head.mesh;
    const hp = head.geometry.attributes.position as THREE.BufferAttribute;
    let top = 0;
    for (let i = 1; i < hp.count; i++) if (hp.getY(i) > hp.getY(top)) top = i;
    this.crestTop.position.set(hp.getX(top), hp.getY(top), hp.getZ(top));
    head.add(this.crestTop);
    this.fireLight.position.set(0.5, 1.4, 0.8);
    this.root.add(this.fireLight);
    if (stage >= 4) this.buildCrown(stage >= 5 ? 0.45 : 0);
    if (stage === 5) {
      const aura = glowDisc(this.mats, "#FF8A1E", 1.15, 0.5);
      aura.position.set(0, 1.25, -0.4);
      this.root.add(aura);
    }
    // temper per stage
    this.fidgets = [
      ["babyFlap", "sneeze", "lookAround"],
      ["showOff", "bigFlap", "ruffle"],
      ["bigFlap", "ruffle", "lookAround"],
      ["proud", "bigFlap", "lookAround"],
      ["blazeUp", "bigFlap", "proud"],
    ][stage - 1];
    if (stage === 4) this.base = { ...this.base, lidTop: 0.14 };
    this.finish({ spread: 0, flap: 0, blaze: 0, breathe: 0, tailSwish: 0, shiver: 0 });
  }
  protected themeFor() {
    return THEME;
  }

  /**
   * Wings and tail as fans of curved, rounded feathers (the cards keep only
   * the arm / covert base). Each feather has its own spring, so the tips lag
   * behind a beat of the wing and drift in a slow, relaxed wave.
   */
  private buildFans(look: StageLook) {
    const strips = (model.fans ?? {}) as Record<string, FanStrip[]>;
    const pivots: Record<string, [number, number, number]> = {};
    for (const p of model.parts) pivots[p.id] = (p.pivot ?? [0, 0, 0]) as [number, number, number];
    // the cupped wing and the tail swept back — the bends the cards had, now per feather
    const zOf = (id: string) => {
      const pv = pivots[id];
      if (id === "tail") return (_x: number, y: number) => -0.16 - 0.34 * Math.pow(Math.min(1.3, Math.max(0, (pv[1] - y) / pv[1])), 1.5);
      return (x: number, _y: number) => -0.06 + 0.16 * (x - pv[0]) * (x - pv[0]);
    };
    const shapeFor = (id: string) => (id === "tail" ? { thick: 0.011, curl: 0.05, roof: 0.008 } : { thick: 0.012, curl: 0.045, roof: 0.007 });
    const mk = (id: string, c?: CopyLook, n = 0) => {
      const st = strips[id];
      if (!st || !this.parts[id]) return;
      let extra: THREE.Matrix4 | undefined;
      if (c) {
        extra = new THREE.Matrix4().compose(
          new THREE.Vector3(...(c.move ?? [0, 0, 0])),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(...(c.rot ?? [0, 0, 0]))),
          typeof c.scale === "number" ? new THREE.Vector3(c.scale, c.scale, c.scale) : new THREE.Vector3(...(c.scale ?? [1, 1, 1])),
        );
      }
      const fan = this.addFan(id, st, { zOf: zOf(id), shape: shapeFor(id), tint: c?.tint, glow: c?.glow, extra, seed: 1 + n });
      if (c?.order) fan.root.renderOrder = c.order;
      this.fans.push({ fan, part: id, side: id === "wingL" ? 1 : id === "wingR" ? -1 : 0, pz: 0, py: 0, wave: 1 - n * 0.15 });
    };
    for (const id of ["wingL", "wingR", "tail"]) mk(id);
    (look.copies ?? []).forEach((c, i) => mk(c.of, c, i + 1));
  }

  /** stage 4: a fan of golden flame blades behind the crest, a ruby in front */
  private buildCrown(glow: number) {
    const head = this.part("head")!;
    const top = this.crestTop.position;
    const gold = this.toon(GOLD, { gloss: 46, glow, rimK: 0.6 });
    const crown = new THREE.Group();
    crown.position.set(top.x, top.y - 0.2, top.z - 0.06);
    head.add(crown);
    crown.position.set(top.x, top.y - 0.24, top.z - 0.08);
    const blades: [number, number, number][] = [
      [0, 0.52, 0], [-0.42, 0.44, 0.14], [0.42, 0.44, -0.14], [-0.84, 0.34, 0.22], [0.84, 0.34, -0.22],
    ];
    for (const [a, h, curl] of blades) {
      const g = flameBladeGeometry(0.07, h, curl * 2.2, 0.026);
      const m = this.accessory(g, gold, crown, 0.011);
      m.rotation.z = -a;
      m.position.set(Math.sin(a) * 0.06, -Math.abs(a) * 0.04, -Math.abs(a) * 0.03);
    }
    // a ruby on the diamond mark of the crest
    head.updateWorldMatrix(true, true);
    const at = head.localToWorld(this.restToPart("head", 0, 1.74, 0));
    const ray = new THREE.Raycaster(new THREE.Vector3(at.x, at.y, 3), new THREE.Vector3(0, 0, -1));
    const hit = ray.intersectObject(this.parts.head.mesh, false)[0];
    const ruby = this.accessory(gemGeometry(0.05, 1.35), this.toon(RUBY, { gloss: 90, glow: 0.15 + glow }), head, 0.009);
    ruby.position.copy(head.worldToLocal(hit ? hit.point.clone() : at).add(new THREE.Vector3(0, 0, 0.02)));
  }
  protected outlineColor() {
    return "#3a0a04";
  }

  protected idle(t: number) {
    const p = this.pose;
    const st = this.stage;
    if (st === 1) {
      // the chick hops on the spot, wing stubs going like mad
      const h = Math.abs(Math.sin(t * 2.9));
      p.y += h * 0.05;
      p.sq += (h > 0.85 ? 0.03 : -0.02) * (1 - h);
      p.flap += Math.sin(t * 22) * 0.05;
      p.headRoll += Math.sin(t * 1.1) * 0.08;
      p.breathe += Math.sin(t * 3.4);
      return;
    }
    // hovering phoenix: slow rise and fall, wings breathing with it
    const slow = st >= 4 ? 3.2 : 2.6;
    p.y += Math.sin(t * Math.PI * 2 / slow) * 0.03 + 0.02 + (st === 5 ? 0.08 : 0);
    p.flap += Math.sin(t * Math.PI * 2 / slow + 0.6) * (st >= 4 ? 0.12 : 0.09);
    p.breathe += Math.sin(t * 2.4);
    p.headRoll += Math.sin(t * 0.9) * 0.035;
    p.tailSwish += Math.sin(t * 1.5) * 0.5;
    if (st === 2) {
      p.lean -= 0.04; // chest out
      p.spread += 0.15 + Math.sin(t * 1.7) * 0.08;
    }
    if (st >= 4) p.headPitch -= 0.05; // head held high
  }

  protected apply(t: number, dt = 0) {
    const p = this.pose, e = this.e;
    const body = this.part("body")!;
    body.rotation.set(p.lean, 0, p.roll);
    const b = 1 + p.breathe * 0.01;
    body.scale.set(b, 1, b);
    this.part("head")!.rotation.set(p.headPitch - e.lookY * 0.14, p.headYaw + e.lookX * 0.28, p.headRoll);
    const sp = clamp(p.spread, -0.5, 1.5);
    for (const [id, side] of [["wingL", 1], ["wingR", -1]] as const) {
      const w = this.part(id)!;
      // raise/lower in the frontal plane + sweep the tips forward/back
      // relaxed: the wings sweep back a little, so from the side they read as curved blades, not flat sheets
      w.rotation.set(0, side * (SWEEP - p.flap * 0.9 + sp * 0.12), side * (p.flap * 0.55 + sp * 0.32));
    }
    const tail = this.part("tail")!;
    tail.rotation.set(-0.04 + Math.sin(t * 1.9) * 0.025, 0, p.tailSwish * 0.05);
    // the feathers trail the beat of their wing and breathe in a slow wave
    for (const f of this.fans) {
      const g = this.part(f.part)!;
      const vz = dt > 0 ? (g.rotation.z - f.pz) / dt : 0;
      const vy = dt > 0 ? (g.rotation.y - f.py) / dt : 0;
      f.pz = g.rotation.z;
      f.py = g.rotation.y;
      f.fan.update(t, dt, {
        velZ: clamp(vz, -8, 8),
        velY: clamp(-f.side * vy, -8, 8),
        open: f.part === "tail" ? p.spread * 0.05 : p.spread * 0.08,
        wave: (this.stage === 1 ? 0.5 : 1) * f.wave,
        shiver: p.shiver + p.blaze * 0.15,
      });
    }
    this.applyFace();
    this.uni.uEmissive.value = 0.06 + p.blaze * 0.22;
    this.fireLight.intensity = p.blaze * 7 * (0.85 + 0.15 * Math.sin(t * 31));
  }

  protected ambient(t: number, dt: number) {
    const p = this.pose;
    const rate = 3 + this.stage * 1.2 + p.blaze * 30;
    if (Math.floor(t * rate) !== Math.floor((t - dt) * rate)) {
      const at = this.world(this.crestTop, new THREE.Vector3((this.rand() - 0.5) * 0.12, 0, 0));
      this.glowFx.emit({ at, vel: new THREE.Vector3((this.rand() - 0.5) * 0.3, 0.75, 0), spread: 0.15, life: 1.0, size: 0.07, sizeEnd: 0.015, color: "#FFF1B8", colorEnd: "#F97316", swirl: 3 });
    }
    // the living-fire phoenix: flames lick up from the wing edges and the tail
    if (this.stage >= 5) {
      const fr = 30 + p.blaze * 20;
      if (Math.floor(t * fr) !== Math.floor((t - dt) * fr)) {
        const side = this.rand() < 0.5 ? 1 : -1;
        const w = this.part(side > 0 ? "wingL" : "wingR")!;
        const u = this.rand();
        const at = this.world(w, new THREE.Vector3(side * (0.15 + u * 0.8), 0.2 + u * 0.8 + (this.rand() - 0.5) * 0.15, 0.03));
        this.glowFx.emit({ at, vel: new THREE.Vector3(side * 0.08, 0.6 + this.rand() * 0.35, 0.04), spread: 0.08, life: 0.6, size: 0.22, sizeEnd: 0.03, color: "#FFF4C2", colorMid: "#FF8A1E", colorEnd: "#B42306", alpha: 0.7, shape: SHAPE.glow });
      }
      // a crown of fire above the crest
      const cr = 22;
      if (Math.floor(t * cr) !== Math.floor((t - dt) * cr)) {
        const at = this.world(this.crestTop, new THREE.Vector3((this.rand() - 0.5) * 0.3, 0.02, -0.04));
        this.glowFx.emit({ at, vel: new THREE.Vector3((this.rand() - 0.5) * 0.25, 0.75 + this.rand() * 0.35, 0), spread: 0.05, life: 0.55, size: 0.2, sizeEnd: 0.02, color: "#FFF8D6", colorMid: "#FFB020", colorEnd: "#E2470C", alpha: 0.8, shape: SHAPE.glow });
      }
    }
    // embers drifting off the wing tips
    const wr = 1.5 + this.stage * 0.6 + p.blaze * 10;
    if (Math.floor(t * wr) !== Math.floor((t - dt) * wr)) {
      const side = this.rand() < 0.5 ? 1 : -1;
      const w = this.part(side > 0 ? "wingL" : "wingR")!;
      const at = this.world(w, new THREE.Vector3(side * (0.35 + this.rand() * 0.55), 0.1 + this.rand() * 0.6, 0.02));
      this.glowFx.emit({ at, vel: new THREE.Vector3(side * 0.1, 0.5, 0.05), spread: 0.12, life: 1.1, size: 0.05, sizeEnd: 0.01, color: "#FFE4A0", colorEnd: "#EA580C", shape: SHAPE.glow });
    }
  }

  protected charActions(): Record<string, ActionDef> {
    return {
      fire: {
        dur: 3.4,
        run: (c) => {
          const u = c.u;
          const turn = env(u, 0.0, 0.55, 2.4, 2.95);
          const inhale = env(u, 0.05, 0.62, 0.64, 0.8);
          const blow = env(u, 0.68, 0.82, 2.1, 2.35);
          c.add("spinY", 0.42 * turn);
          c.add("headYaw", 0.45 * turn);
          c.add("lean", -0.12 * inhale + 0.1 * blow);
          c.add("headPitch", -0.22 * inhale + 0.1 * blow);
          c.add("sq", 0.04 * inhale - 0.02 * blow);
          c.add("spread", 0.8 * inhale + 1.0 * blow);
          c.add("flap", Math.sin(u * 16) * 0.06 * blow);
          c.add("blaze", 1.2 * blow + 0.4 * inhale);
          c.add("x", Math.sin(u * 47) * 0.005 * blow);
          c.face("lookX", 0, blow);
          c.face("glow", 0.8, blow);
          c.face("lidTop", 0.3, blow);
          c.face("lidTilt", 0.45, blow);
          c.face("happy", 1, env(u, 2.4, 2.6, 3.0, 3.35));
          if (c.every(0.03, 0.08, 0.62)) {
            const tip = this.world(this.beakTip);
            const a = this.rand() * TAU;
            const from = tip.clone().add(new THREE.Vector3(Math.cos(a) * 0.55, Math.sin(a) * 0.45, 0.25));
            this.glowFx.emit({ at: from, vel: tip.clone().sub(from).multiplyScalar(2.2), life: 0.42, size: 0.07, sizeEnd: 0.02, color: "#FFE9A8", colorEnd: "#FB923C", shape: SHAPE.star });
          }
          if (u > 0.72 && u < 2.2 && c.w > 0.5) {
            const tip = this.world(this.beakTip);
            const fwd = this.dir(this.beakTip.parent!, new THREE.Vector3(0, -0.05, 1));
            fwd.z *= 0.35;
            fwd.normalize();
            for (let i = 0; i < 3; i++) {
              this.glowFx.emit({
                at: tip, vel: fwd.clone().multiplyScalar(2.0 + this.rand() * 0.6), spread: 0.28, jitter: 0.02,
                life: 0.6, size: 0.09, sizeEnd: 0.6, color: "#FFF1B0", colorMid: "#FF6A00", colorEnd: "#B42306", alpha: 0.62, drag: 1.5, gravity: 0.7,
              });
            }
            if (c.every(0.05)) {
              this.softFx.emit({ at: tip.clone().addScaledVector(fwd, 1.05), vel: fwd.clone().multiplyScalar(1.0).add(new THREE.Vector3(0, 0.5, 0)), spread: 0.2, life: 1.0, size: 0.32, sizeEnd: 0.85, color: "#4B3B4F", colorEnd: "#2A2030", alpha: 0.26 });
            }
          }
          if (c.at(2.6)) {
            const tip = this.world(this.beakTip);
            for (let i = 0; i < 2; i++) this.softFx.emit({ at: tip, vel: new THREE.Vector3(0.1 * (i - 0.5), 0.45, 0.15), life: 1.1, size: 0.12, sizeEnd: 0.42, color: "#8B7C8F", colorEnd: "#3B3340", alpha: 0.5 });
          }
        },
      },
      babyFlap: {
        dur: 1.6,
        run: (c) => {
          // tries to fly: furious flapping, a little lift … and a bump back down
          const k = env(c.u, 0, 0.1, 1.0, 1.25);
          c.add("flap", Math.sin(c.u * 40) * 0.3 * k);
          c.add("y", Math.sin(Math.PI * smooth(0.1, 1.1, c.u)) * 0.14);
          c.add("sq", -0.06 * env(c.u, 1.1, 1.2, 1.25, 1.45));
          c.face("lidTop", 0.35, k);
          c.face("happy", 1, env(c.u, 1.2, 1.3, 1.45, 1.6));
        },
      },
      sneeze: {
        dur: 1.5,
        run: (c) => {
          const wind = env(c.u, 0.1, 0.6, 0.62, 0.7);
          const snap = env(c.u, 0.68, 0.72, 0.85, 1.1);
          c.add("headPitch", -0.22 * wind + 0.22 * snap);
          c.add("sq", 0.04 * wind - 0.05 * snap);
          c.face("lidTop", 0.6 * wind + 1 * snap, 1);
          if (c.at(0.72)) {
            const tip = this.world(this.beakTip);
            for (let i = 0; i < 12; i++) {
              const a = this.rand() * TAU;
              this.glowFx.emit({ at: tip, vel: new THREE.Vector3(Math.cos(a) * 0.5, Math.sin(a) * 0.5 + 0.2, 0.6), life: 0.5, size: 0.06, sizeEnd: 0.01, color: "#FFF1B0", colorEnd: "#F97316", drag: 3, shape: SHAPE.star });
            }
            this.softFx.emit({ at: tip, vel: new THREE.Vector3(0, 0.2, 0.3), life: 0.8, size: 0.08, sizeEnd: 0.25, color: "#9A8A96", colorEnd: "#4B4050", alpha: 0.5 });
          }
        },
      },
      showOff: {
        dur: 2.0,
        run: (c) => {
          const k = env(c.u, 0, 0.35, 1.4, 1.9);
          c.add("spread", 1.1 * k);
          c.add("lean", -0.06 * k);
          c.add("headPitch", -0.1 * k);
          c.add("y", 0.04 * k);
          c.add("blaze", 0.6 * k);
          c.face("lidTop", 0.25, k);
          if (c.at(0.5)) this.burst(this.world(this.crestTop), "#FDBA74", 10, 0.8);
        },
      },
      proud: {
        dur: 2.4,
        run: (c) => {
          const k = env(c.u, 0, 0.5, 1.7, 2.3);
          c.add("spread", 0.7 * k);
          c.add("flap", Math.sin(c.u * 3.2) * 0.12 * k);
          c.add("headPitch", -0.12 * k);
          c.add("y", 0.05 * k);
          c.face("lidTop", 0.3, k);
        },
      },
      blazeUp: {
        dur: 2.2,
        run: (c) => {
          const k = env(c.u, 0, 0.4, 1.5, 2.2);
          c.add("blaze", 1.6 * k);
          c.add("spread", 0.6 * k);
          c.add("y", 0.08 * k);
          c.face("glow", 0.7, k);
        },
      },
      bigFlap: {
        dur: 1.4,
        run: (c) => {
          const k = env(c.u, 0, 0.15, 1.05, 1.4);
          c.add("flap", Math.sin(c.u * 11) * 0.32 * k);
          c.add("spread", 0.4 * k);
          c.add("y", Math.max(0, Math.sin(c.u * 11)) * 0.05 * k);
          c.add("blaze", 0.4 * k);
        },
      },
      ruffle: {
        dur: 0.9,
        run: (c) => {
          const k = env(c.u, 0, 0.1, 0.6, 0.9);
          c.add("sq", Math.sin(c.u * 40) * 0.02 * k);
          c.add("roll", Math.sin(c.u * 34) * 0.03 * k);
          c.add("spread", 0.25 * k);
          c.add("blaze", 0.5 * k);
          c.add("shiver", 1.4 * k);
        },
      },
      lookAround: {
        dur: 2.2,
        run: (c) => {
          const k = env(c.u, 0, 0.35, 1.6, 2.1);
          const s = Math.floor(this.t * 0.41) % 2 === 0 ? 1 : -1;
          c.add("headYaw", 0.5 * s * k);
          c.face("lookX", 0.9 * s, k);
        },
      },
    };
  }
}
