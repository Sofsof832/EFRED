// lib/companion3d/rig.ts
// Shared "life" for every 3D companion: expression state with smoothing,
// blinking, glancing around, following a finger, drag-to-turn with a spring
// back, mood, and an action system (layers that fade into each other so a
// tap mid-animation never snaps). Each character (anka.ts, fanak.ts, …)
// only builds its meshes, maps pose/expression onto them and defines its
// signature action.

import type { SkinDef } from "./skins";
import * as THREE from "three";
import { Mats, Particles, SHAPE, clamp, damp, easeInOut, env, lerp, rng, smooth, TAU, type EyeLook } from "./kit";

export type CompanionKind = "anka" | "dschinn" | "saqr" | "layla" | "fanak";
export type Mood = "idle" | "hype" | "urgent";
export type Reaction = "win" | "lose" | "evolve";

export interface Expr {
  lidTop: number;
  lidBottom: number;
  lidTilt: number;
  winkL: number; // character's left eye (+x, screen right)
  winkR: number;
  happy: number;
  lookX: number;
  lookY: number;
  browY: number;
  browTilt: number;
  browAsym: number; // + raises the left brow, lowers the right
  mouthOpen: number;
  mouthSmile: number;
  mouthSmirk: number;
  mouthWidth: number;
  blush: number;
  glow: number;
  big: number;
  pupil: number;
}

export const NEUTRAL: Expr = {
  lidTop: 0.14, lidBottom: 0.08, lidTilt: 0, winkL: 0, winkR: 0, happy: 0,
  lookX: 0, lookY: 0, browY: 0, browTilt: 0, browAsym: 0,
  mouthOpen: 0, mouthSmile: 0.4, mouthSmirk: 0, mouthWidth: 1,
  blush: 0, glow: 0, big: 1, pupil: 1,
};
const EXPR_KEYS = Object.keys(NEUTRAL) as (keyof Expr)[];
const EXPR_RATE: Partial<Record<keyof Expr, number>> = { lookX: 9, lookY: 9, mouthOpen: 20, happy: 16, winkL: 22, winkR: 22, blush: 5, glow: 7 };

export interface ActionCtx {
  /** seconds since the action started */
  u: number;
  /** u of the previous frame */
  prev: number;
  /** layer weight 0..1 (fades when another action takes over) */
  w: number;
  /** true exactly once, on the frame the action passes time `t` */
  at(t: number): boolean;
  /** true on frames that cross a multiple of `period` within [from, to] */
  every(period: number, from?: number, to?: number): boolean;
  /** additive pose offset */
  add(key: string, v: number): void;
  /** pull an expression channel towards v with strength k (0..1) */
  face(key: keyof Expr, v: number, k?: number): void;
}

export interface ActionDef {
  dur: number;
  run(c: ActionCtx): void;
}

interface Layer {
  name: string;
  def: ActionDef;
  u: number;
  prev: number;
  w: number;
  fading: boolean;
}

export const BASE_POSE = {
  x: 0, y: 0, z: 0, spinY: 0, sq: 0, lean: 0, roll: 0,
  headYaw: 0, headPitch: 0, headRoll: 0,
};

export interface Theme {
  glow: string;   // aura / burst colour
  spark: string;  // sparkle colour
  rim: string;    // rim light colour
  shadow: string; // ground shadow tint
}

export abstract class CompanionRig {
  /** Moves/turns as a whole (drag, jump, lean-in). Feet at y = 0. */
  readonly root = new THREE.Group();
  /** World-space effects (added to the scene next to root, not under it). */
  readonly fx = new THREE.Group();
  readonly mats = new Mats();
  readonly glowFx = new Particles(320, true);
  readonly softFx = new Particles(160, false);
  protected disposables: { dispose(): void }[] = [];
  /** Rest-pose bounds (for camera framing), filled by finish(). */
  readonly bounds = new THREE.Box3();
  readonly center = new THREE.Vector3();

  t = 0;
  mood: Mood = "idle";
  e: Expr = { ...NEUTRAL };
  readonly tgt: Expr = { ...NEUTRAL };
  base: Expr = { ...NEUTRAL };
  pose: Record<string, number> = { ...BASE_POSE };
  protected poseDefaults: Record<string, number> = { ...BASE_POSE };
  /** current blink closure 0..1 */
  blink = 0;
  protected blinkDur = 0.16;
  private blinkT = 1.6;
  private blinkU = -1;
  private blinkTwice = false;
  private glanceT = 1.2;
  private glance = { x: 0, y: 0 };
  /** finger/mouse position, normalised to the character box (−1..1, y up) */
  pointer: { x: number; y: number } | null = null;
  spin = 0;
  private spinVel = 0;
  private dragging = false;
  private releaseT = 0;
  autoplay = { fidgets: true, signatureEvery: 0 };
  /** camera framing hints (painted rigs want less perspective) */
  cameraFov: number | undefined = undefined;
  cameraTilt: number | undefined = undefined;
  private fidgetT = 7;
  private sigT = 0;
  protected rand = rng(23);
  private layers: Layer[] = [];

  abstract readonly kind: CompanionKind;
  abstract readonly theme: Theme;
  /** name of the character's own action (tap / win) */
  abstract readonly signature: string;
  protected fidgets: string[] = [];
  protected abstract charActions(): Record<string, ActionDef>;
  private _actions: Record<string, ActionDef> | null = null;
  get actions() {
    if (!this._actions) this._actions = { ...this.baseActions(), ...this.charActions() };
    return this._actions;
  }

  constructor(readonly stage: number) {
    this.fx.add(this.glowFx.points, this.softFx.points);
  }

  /**
   * Where Plus outfits attach (outfits.ts): `node` carries the head and
   * moves with it, `shape` is the head's own mesh (for sizing). null = this
   * figure shows no 3D outfit.
   */
  outfitAnchor(): { node: THREE.Object3D; shape: THREE.Object3D } | null {
    return null;
  }

  // Plus skins (skins.ts): recolour the whole figure. The base version
  // works on any procedural figure: vertex colours and plain material
  // colours are mapped by their brightness onto the skin's ramp (and put
  // back for null). PaintedRig overrides it with its shader's own ramp.
  private skinSaved: { attr?: THREE.BufferAttribute; mat?: THREE.MeshStandardMaterial; orig: Float32Array | THREE.Color; emissive?: THREE.Color; ei?: number; rough?: number }[] = [];
  private skinUni = { uSkinRim: { value: new THREE.Color("#ffffff") }, uSkinRimK: { value: 0 }, uSkinTime: { value: 0 }, uSkinSpark: { value: 0 } };
  applySkin(def: SkinDef | null) {
    for (const s of this.skinSaved) {
      if (s.attr) { (s.attr.array as Float32Array).set(s.orig as Float32Array); s.attr.needsUpdate = true; }
      if (s.mat) {
        s.mat.color.copy(s.orig as THREE.Color);
        if (s.emissive) { s.mat.emissive.copy(s.emissive); s.mat.emissiveIntensity = s.ei ?? 1; }
        if (s.rough !== undefined) s.mat.roughness = s.rough;
        s.mat.onBeforeCompile = () => {};
        s.mat.customProgramCacheKey = () => "";
        s.mat.needsUpdate = true;
      }
    }
    this.skinSaved = [];
    if (!def) return;
    const A = new THREE.Color(def.ramp[0]), M = new THREE.Color(def.ramp[1]), B = new THREE.Color(def.ramp[2]);
    const out = new THREE.Color();
    const ramp = (r: number, g: number, b: number) => {
      let l = 0.299 * r + 0.587 * g + 0.114 * b;
      // procedural figures are lit darker than the painted ones: lift the mids
      l = Math.pow(Math.min(1, Math.max(0, l)), 0.6);
      l = Math.min(1, Math.max(0, (l + (def.bias ?? 0) - 0.5) * (def.contrast ?? 1.25) + 0.5));
      if (l < 0.5) out.copy(A).lerp(M, l * 2); else out.copy(M).lerp(B, (l - 0.5) * 2);
      return out;
    };
    const seenA = new Set<THREE.BufferAttribute>(), seenM = new Set<THREE.Material>();
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || o.name === "outline" || o.userData.noBounds) return;
      const mat = m.material as THREE.MeshStandardMaterial;
      if (!mat || Array.isArray(mat) || !mat.isMeshStandardMaterial || mat.transparent) return;
      const attr = m.geometry?.getAttribute("color") as THREE.BufferAttribute | undefined;
      if (mat.vertexColors && attr && !seenA.has(attr)) {
        seenA.add(attr);
        const arr = attr.array as Float32Array;
        this.skinSaved.push({ attr, orig: arr.slice() });
        for (let i = 0; i < arr.length; i += attr.itemSize) {
          const c = ramp(arr[i], arr[i + 1], arr[i + 2]);
          arr[i] = arr[i] + (c.r - arr[i]) * def.mix; arr[i + 1] = arr[i + 1] + (c.g - arr[i + 1]) * def.mix; arr[i + 2] = arr[i + 2] + (c.b - arr[i + 2]) * def.mix;
        }
        attr.needsUpdate = true;
      }
      if (!seenM.has(mat)) {
        seenM.add(mat);
        this.skinSaved.push({ mat, orig: mat.color.clone(), emissive: mat.emissive.clone(), ei: mat.emissiveIntensity, rough: mat.roughness });
        // the painted figures get rim light and glints from their own shader;
        // procedural ones get the same two through the standard material
        this.skinUni.uSkinRim.value.set(def.rimColor);
        this.skinUni.uSkinRimK.value = Math.min(def.rim, 1.2) * 0.6;
        this.skinUni.uSkinSpark.value = def.sparkle ?? 0;
        mat.roughness = Math.min(mat.roughness, 0.38);
        mat.onBeforeCompile = (sh) => {
          Object.assign(sh.uniforms, this.skinUni);
          sh.fragmentShader = sh.fragmentShader
            .replace("#include <common>", "#include <common>\nuniform vec3 uSkinRim; uniform float uSkinRimK, uSkinTime, uSkinSpark;")
            .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
              {
                float fr = pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 2.2);
                totalEmissiveRadiance += uSkinRim * fr * uSkinRimK;
                vec3 q = floor(vViewPosition * 26.0);
                float hsh = fract(sin(dot(q, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
                float tw = pow(max(0.0, sin(uSkinTime * 3.0 + hsh * 40.0)), 14.0) * step(0.93, hsh);
                totalEmissiveRadiance += vec3(1.0) * tw * uSkinSpark * 1.6;
              }`);
        };
        mat.customProgramCacheKey = () => "efred-skin";
        mat.needsUpdate = true;
        if (!mat.vertexColors) mat.color.lerp(ramp(mat.color.r, mat.color.g, mat.color.b), def.mix);
        if (mat.emissive.getHex() === 0) { mat.emissive.set(def.ramp[1]); mat.emissiveIntensity = 0.32 + (def.glow ?? 0); }
      }
    });
  }
  /** animated hue turn for shimmering skins (painted figures only) */
  skinHue(_turn: number) {}
  /** per-frame clock for skin shimmer on procedural figures */
  skinTime(t: number) { this.skinUni.uSkinTime.value = t; }

  /** Call at the end of the subclass constructor. */
  protected finish(extraPose: Record<string, number> = {}) {
    this.poseDefaults = { ...BASE_POSE, ...extraPose };
    this.pose = { ...this.poseDefaults };
    this.e = { ...this.base };
    this.tgt.lookX = 0;
    this.apply(0, 0);
    this.root.updateMatrixWorld(true);
    this.bounds.makeEmpty();
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || o.name === "outline" || o.userData.noBounds || !o.visible) return;
      let hidden = false;
      for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible || p.userData.noBounds) hidden = true;
      if (hidden) return;
      m.geometry.computeBoundingBox();
      const bb = m.geometry.boundingBox!.clone().applyMatrix4(m.matrixWorld);
      this.bounds.union(bb);
    });
    this.bounds.getCenter(this.center);
  }

  // ── public API ─────────────────────────────────────────────────────────
  play(name: string) {
    const def = this.actions[name];
    if (!def) return false;
    const live = this.layers.find((l) => !l.fading);
    if (live && live.name === name && live.u < live.def.dur * 0.55) return false;
    if (live) live.fading = true;
    this.layers.push({ name, def, u: 0, prev: -0.0001, w: 0, fading: false });
    this.fidgetT = 9 + this.rand() * 6;
    return true;
  }
  get busy() {
    return this.layers.some((l) => !l.fading && l.name !== "hop");
  }
  react(kind: Reaction) {
    if (kind === "win") this.play(this.signature);
    else if (kind === "lose") this.play("sad");
    else this.play("evolve");
  }
  tap() {
    this.play(this.signature);
  }
  setMood(m: Mood) {
    this.mood = m;
  }
  dragStart() {
    this.dragging = true;
  }
  /** dx in "character box widths" since the last call */
  dragBy(dx: number) {
    this.spin += dx * 2.6;
    this.spinVel = dx * 2.6 * 60;
  }
  dragEnd() {
    this.dragging = false;
    this.releaseT = 0;
  }

  // ── per frame ──────────────────────────────────────────────────────────
  update(dtIn: number) {
    const dt = Math.min(Math.max(dtIn, 0), 1 / 20);
    this.t += dt;
    const t = this.t;
    for (const k in this.poseDefaults) this.pose[k] = this.poseDefaults[k];
    Object.assign(this.tgt, this.base);
    this.applyMood(t);
    this.updateGlance(dt);

    if (this.autoplay.fidgets && !this.busy) {
      this.fidgetT -= dt;
      if (this.fidgetT <= 0 && this.fidgets.length) {
        this.play(this.fidgets[Math.floor(this.rand() * this.fidgets.length)]);
        this.fidgetT = 8 + this.rand() * 8;
      }
    }
    if (this.autoplay.signatureEvery > 0 && !this.busy) {
      this.sigT += dt;
      if (this.sigT > this.autoplay.signatureEvery) {
        this.sigT = 0;
        this.play(this.signature);
      }
    }

    this.idle(t, dt);
    this.runLayers(dt);

    for (const k of EXPR_KEYS) this.e[k] = damp(this.e[k], this.tgt[k], EXPR_RATE[k] ?? 14, dt);
    this.updateBlink(dt);

    // drag spring: follow the finger, then turn back to face the player
    if (!this.dragging) {
      this.releaseT += dt;
      if (this.releaseT > 0.5) {
        const k = 26, c = 9;
        this.spinVel += (-this.spin * k - this.spinVel * c) * dt;
      } else this.spinVel *= Math.exp(-5 * dt);
      this.spin += this.spinVel * dt;
      if (Math.abs(this.spin) > TAU) this.spin -= Math.sign(this.spin) * TAU;
    }

    this.root.position.set(this.pose.x, this.pose.y, this.pose.z);
    this.root.rotation.set(0, this.spin + this.pose.spinY, 0);
    const sq = this.pose.sq;
    this.root.scale.set(1 - sq * 0.5, 1 + sq, 1 - sq * 0.5);
    this.apply(t, dt);
    this.ambient(t, dt);
    this.glowFx.update(dt);
    this.softFx.update(dt);
  }

  /** Eye parameters for one eye after blink/wink/mood. side: +1 = left (+x). */
  eyeLook(side: 1 | -1): EyeLook {
    const e = this.e;
    const wink = side > 0 ? e.winkL : e.winkR;
    return {
      top: Math.max(e.lidTop + wink * (1 - e.lidTop), this.blink),
      bottom: e.lidBottom + wink * 0.25,
      tilt: e.lidTilt,
      lookX: e.lookX,
      lookY: e.lookY,
      happy: e.happy,
      glow: e.glow,
      big: e.big,
      pupil: e.pupil,
    };
  }

  // ── subclass hooks ─────────────────────────────────────────────────────
  /** idle motion — add to this.pose */
  protected abstract idle(t: number, dt: number): void;
  /** map this.pose / this.e onto meshes */
  protected abstract apply(t: number, dt: number): void;
  /** always-on particles (embers, sparkles …) */
  protected ambient(_t: number, _dt: number) {}

  dispose() {
    this.mats.dispose();
    this.glowFx.dispose();
    this.softFx.dispose();
    for (const d of this.disposables) d.dispose();
    const geos = new Set<THREE.BufferGeometry>();
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.geometry) geos.add(m.geometry as THREE.BufferGeometry);
    });
    geos.forEach((g) => g.dispose());
    this.root.removeFromParent();
    this.fx.removeFromParent();
  }

  // ── helpers for subclasses ─────────────────────────────────────────────
  protected world(o: THREE.Object3D, local?: THREE.Vector3) {
    o.updateWorldMatrix(true, false);
    const v = local ? local.clone() : new THREE.Vector3();
    return v.applyMatrix4(o.matrixWorld);
  }
  /** world-space direction of an object's local axis */
  protected dir(o: THREE.Object3D, local: THREE.Vector3) {
    o.updateWorldMatrix(true, false);
    return local.clone().transformDirection(o.matrixWorld);
  }
  protected burst(at: THREE.Vector3, color: string, count = 24, speed = 1.6, shape: number = SHAPE.star) {
    for (let i = 0; i < count; i++) {
      const a = this.rand() * TAU, b = (this.rand() - 0.5) * Math.PI;
      const v = new THREE.Vector3(Math.cos(a) * Math.cos(b), Math.sin(b) * 0.8 + 0.25, Math.sin(a) * Math.cos(b)).multiplyScalar(speed * (0.6 + this.rand() * 0.6));
      this.glowFx.emit({ at, vel: v, life: 0.9, size: 0.16, sizeEnd: 0.04, color: "#ffffff", colorEnd: color, drag: 2.2, shape, jitter: 0.05 });
    }
  }

  // ── internals ──────────────────────────────────────────────────────────
  private applyMood(t: number) {
    const g = this.tgt;
    if (this.mood === "hype") {
      g.lidTop = Math.min(g.lidTop, 0.05);
      g.mouthSmile = Math.max(g.mouthSmile, 0.8);
      g.mouthOpen = Math.max(g.mouthOpen, 0.25);
      g.big = 1.05;
      this.pose.y += Math.abs(Math.sin(t * Math.PI * 2.4)) * 0.05;
    } else if (this.mood === "urgent") {
      g.lidTop = 0;
      g.browTilt = -0.5;
      g.browY = 0.35;
      g.pupil = 0.75;
      g.mouthSmile = -0.2;
      g.mouthOpen = 0.18;
      this.pose.x += Math.sin(t * 50) * 0.008;
    }
  }

  private updateGlance(dt: number) {
    if (this.pointer) {
      this.tgt.lookX = clamp(this.pointer.x, -1, 1) * 0.9;
      this.tgt.lookY = clamp(this.pointer.y, -1, 1) * 0.7;
      this.glanceT = 1.5;
      return;
    }
    this.glanceT -= dt;
    if (this.glanceT <= 0) {
      const r = this.rand();
      if (r < 0.45) this.glance = { x: 0, y: 0 };
      else this.glance = { x: (this.rand() - 0.5) * 1.3, y: (this.rand() - 0.4) * 0.6 };
      this.glanceT = 1.6 + this.rand() * 3.2;
    }
    this.tgt.lookX = this.glance.x;
    this.tgt.lookY = this.glance.y;
  }

  private updateBlink(dt: number) {
    if (this.blinkU < 0) {
      this.blinkT -= dt;
      if (this.blinkT <= 0) {
        this.blinkU = 0;
        this.blinkTwice = this.rand() < 0.18;
      }
      this.blink = 0;
      return;
    }
    this.blinkU += dt / this.blinkDur;
    const u = this.blinkU;
    this.blink = u < 0.4 ? smooth(0, 0.4, u) : 1 - smooth(0.4, 1, u);
    if (u >= 1) {
      this.blink = 0;
      if (this.blinkTwice) {
        this.blinkTwice = false;
        this.blinkU = -1;
        this.blinkT = 0.12;
      } else {
        this.blinkU = -1;
        this.blinkT = 2.2 + this.rand() * 3.4;
      }
    }
  }

  private runLayers(dt: number) {
    const self = this;
    for (const L of this.layers) {
      L.prev = L.u;
      L.u += dt;
      L.w = L.fading ? Math.max(0, L.w - dt / 0.28) : Math.min(1, L.w + dt / 0.06);
    }
    this.layers = this.layers.filter((L) => L.u < L.def.dur && !(L.fading && L.w <= 0));
    for (const L of this.layers) {
      const live = !L.fading;
      const ctx: ActionCtx = {
        u: L.u,
        prev: L.prev,
        w: L.w,
        at: (t) => live && L.prev < t && L.u >= t,
        every: (p, from = 0, to = Infinity) =>
          live && L.u >= from && L.u <= to && Math.floor(L.u / p) !== Math.floor(L.prev / p),
        add: (k, v) => {
          self.pose[k] = (self.pose[k] ?? 0) + v * L.w;
        },
        face: (k, v, s = 1) => {
          self.tgt[k] = lerp(self.tgt[k], v, clamp(s * L.w, 0, 1));
        },
      };
      L.def.run(ctx);
    }
  }

  private baseActions(): Record<string, ActionDef> {
    return {
      hop: {
        dur: 0.7,
        run: (c) => {
          const u = c.u / 0.7;
          c.add("y", Math.sin(Math.PI * smooth(0.1, 0.75, u)) * 0.22);
          c.add("sq", -0.08 * env(u, 0, 0.12, 0.12, 0.25) + 0.06 * env(u, 0.72, 0.8, 0.85, 1));
          c.face("happy", 1, env(u, 0.05, 0.2, 0.6, 0.95));
          c.face("mouthOpen", 0.5, env(u, 0.05, 0.2, 0.6, 0.95));
        },
      },
      sad: {
        dur: 1.9,
        run: (c) => {
          const k = env(c.u, 0, 0.25, 1.4, 1.9);
          c.add("headPitch", 0.32 * k);
          c.add("lean", 0.1 * k);
          c.add("sq", -0.04 * k);
          c.add("x", Math.sin(c.u * 38) * 0.02 * env(c.u, 0.2, 0.3, 0.6, 0.8));
          c.face("lidTop", 0.45, k);
          c.face("browTilt", -0.7, k);
          c.face("browY", 0.25, k);
          c.face("mouthSmile", -0.7, k);
          c.face("mouthSmirk", 0, k);
          c.face("mouthOpen", 0.05, k);
          c.face("lookY", -0.6, k);
          c.face("lookX", 0, k);
        },
      },
      evolve: {
        dur: 1.8,
        run: (c) => {
          const u = c.u;
          c.add("spinY", TAU * easeInOut(smooth(0.15, 1.25, u)));
          c.add("y", Math.sin(Math.PI * smooth(0.1, 1.4, u)) * 0.35);
          c.add("sq", -0.12 * env(u, 0, 0.12, 0.12, 0.3) + 0.1 * env(u, 1.35, 1.45, 1.5, 1.75));
          c.face("happy", 1, env(u, 0.2, 0.4, 1.3, 1.6));
          c.face("glow", 1, env(u, 0.2, 0.5, 1.2, 1.7));
          c.face("mouthOpen", 0.7, env(u, 0.2, 0.4, 1.3, 1.6));
          c.face("mouthSmile", 1, env(u, 0.2, 0.4, 1.3, 1.6));
          if (c.at(0.75)) {
            this.burst(this.center.clone(), this.theme.glow, 40, 2.6);
            this.glowFx.emit({ at: this.center.clone(), size: 3.2, sizeEnd: 4.4, life: 0.6, color: this.theme.glow, alpha: 0.55, shape: SHAPE.glow });
            this.glowFx.emit({ at: this.center.clone(), size: 0.6, sizeEnd: 5.5, life: 0.7, color: "#ffffff", colorEnd: this.theme.glow, alpha: 0.9, shape: SHAPE.ring });
          }
          if (c.every(0.06, 0.2, 1.3)) {
            const a = this.rand() * TAU;
            const r = (this.bounds.max.x - this.bounds.min.x) * 0.55;
            this.glowFx.emit({
              at: new THREE.Vector3(Math.cos(a) * r, this.bounds.min.y + this.rand() * (this.bounds.max.y - this.bounds.min.y), Math.sin(a) * r * 0.5),
              vel: new THREE.Vector3(0, 0.8, 0),
              life: 0.9, size: 0.14, sizeEnd: 0.02, color: "#ffffff", colorEnd: this.theme.spark, shape: SHAPE.star,
            });
          }
        },
      },
    };
  }
}
