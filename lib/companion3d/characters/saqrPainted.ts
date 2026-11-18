// lib/companion3d/characters/saqrPainted.ts
// Saqr from his reference sheet: the faceted teal falcon, painted with the
// sheet's own front/back/side views. Signature "Brille anziehen": a pair of
// glasses sparkles into existence, flies onto his face, the lenses really
// magnify his eyes, he leans in and gives you a long, sceptical look.

import * as THREE from "three";
import type { ActionDef, Theme } from "../rig";
import { PaintedRig, paintedCardGeometry, type StageLook } from "../painted";
import { FeatherFan, bladeGeometry, type BladeShape } from "../feathers";
import model from "../models/saqr";
import { env, smooth, easeInOut, easeOutBack, SHAPE, TAU, clamp, lerp } from "../kit";
import { GOLD, raysDisc } from "../accessories";

// Evolution (the sheet is stage 3, "Spiegelfalke") — every stage has its own build and temper:
// 1 Spiegelküken   – a pale fluff ball with huge eyes; curious, tilts his head at everything
// 2 Klarblick      – a chunky, chesty youngster; alert, snaps his head round
// 3 Spiegelfalke   – the sheet
// 4 Wahrheitsseher – broad and calm, eagle-owl ear tufts, glinting facets; wise half-closed eyes
// 5 Sonnenfalke    – his wings open wide, a golden sun ring behind him; majestic
export const SAQR_LOOKS: Record<number, StageLook> = {
  1: {
    warp: { neck: 1.3, head: 1.22, body: 0.9, bodyY: 0.62, band: 0.22 },
    round: { body: 0.85, wingL: 0.2, wingR: 0.2 },
    parts: { tail: { hide: true }, feet: { scale: 0.8 }, beak: { scale: 0.78 }, wingL: { scale: 0.86 }, wingR: { scale: 0.86 } },
    grade: { lift: 0.15, sat: 0.72, bright: 1.05 },
    eyes: 1.4,
  },
  2: {
    warp: { neck: 1.3, head: 1.06, body: 1.14, bodyY: 0.86, band: 0.2 },
    round: { body: 0.42, wingL: 0.25, wingR: 0.25 },
    parts: { tail: { scale: 0.75 }, feet: { scale: 1.05 } },
    grade: { lift: 0.05, sat: 0.9, bright: 1.02 },
    eyes: 1.13,
  },
  3: {},
  4: {
    warp: { neck: 1.3, head: 1.0, body: 1.1, bodyY: 1.03, band: 0.2 },
    grade: { sat: 1.06, contrast: 1.04 },
    fx: { sparkle: 0.7 },
    sparkColor: "#E6FFFB",
    glow: 0.03,
  },
  5: {
    warp: { neck: 1.3, head: 1.0, body: 1.36, bodyY: 1.04, band: 0.2 },
    parts: {
      // with the wings open his chest shows: painted from the middle of the sheet
      body: { paintX: [0.66, 1.12, 1.36] },
      // his folded wings give way to the same two wings opened, the tail to a fan (buildOpenWings)
      wingL: { hide: true },
      wingR: { hide: true },
      tail: { hide: true },
    },
    grade: { sat: 1.08, contrast: 1.05, bright: 1.03 },
    fx: { sparkle: 1 },
    sparkColor: "#FFF4C8",
    glow: 0.05,
  },
};

const THEME: Theme = { glow: "#5EEAD4", spark: "#E0FFFA", rim: "#8FF3E6", shadow: "#03161a" };

export class SaqrPainted extends PaintedRig {
  readonly kind = "saqr" as const;
  readonly signature = "glasses";
  readonly theme = THEME;
  private glasses = new THREE.Group();
  private headProxy: THREE.Mesh | null = null;
  /** Saqr has no separate head part: outfits sit on an invisible box around the head (from the eyes up). */
  override outfitAnchor() {
    const body = this.parts.body;
    if (!body || this.eyeW.length < 2) return null;
    if (!this.headProxy) {
      body.mesh.geometry.computeBoundingBox();
      const bb = body.mesh.geometry.boundingBox!;
      const mid = this.eyeW[0].clone().add(this.eyeW[1]).multiplyScalar(0.5);
      const w = Math.abs(this.eyeW[1].x - this.eyeW[0].x) * 2.5;
      const h = Math.max(0.05, (bb.max.y - mid.y) * 2);
      const d = (bb.max.z - bb.min.z) * 0.62;
      const proxy = new THREE.Mesh(new THREE.BoxGeometry(w, h, d));
      proxy.position.set(mid.x, bb.max.y - h / 2, (bb.max.z + bb.min.z) / 2);
      proxy.visible = false;
      proxy.userData.noBounds = true;
      body.group.add(proxy);
      this.headProxy = proxy;
      this.disposables.push(proxy.geometry);
    }
    return { node: body.group, shape: this.headProxy };
  }
  private glint!: THREE.Mesh;
  private lensMat!: THREE.MeshStandardMaterial;
  private faceZ = 0.45;
  private eyeW: THREE.Vector3[] = [];

  private halo: THREE.Group | null = null;
  private openWings: THREE.Group[] = [];
  private wingFans: { fan: FeatherFan; side: number; pz: number; py: number }[] = [];
  private tailFan: FeatherFan | null = null;
  private qTmp = new THREE.Quaternion();

  constructor(stage: number, tex: THREE.Texture) {
    super(stage, model, tex, SAQR_LOOKS[stage] ?? {});
    this.blinkDur = 0.24;
    this.base = { ...this.base, lidTop: 0, lidBottom: 0, mouthSmile: 0, blush: 0 };
    this.buildGlasses();
    if (stage >= 4) this.buildTufts(stage >= 5);
    if (stage >= 5) {
      this.buildOpenWings();
      this.buildHalo();
    }
    // temper per stage
    this.fidgets = [
      ["curiousTilt", "hopHop", "fluffBall"],
      ["owlTurn", "puffChest", "hopHop"],
      ["owlTurn", "fluff", "tilt"],
      ["wiseNod", "owlTurn", "tilt"],
      ["wingSpread", "wiseNod", "owlTurn"],
    ][stage - 1];
    if (stage === 4) this.base = { ...this.base, lidTop: 0.16 };
    this.finish({ glassesT: 0, glassesShow: 0, glint: -1, fluff: 0, breathe: 0, lens: 0, wingOpen: 0 });
    if (this.openWings.length) {
      // frame him on his body: the open wings count with 3/4 of their reach, so the
      // Sonnenfalke stays bigger than the Wahrheitsseher and the tips still fit the margin
      const wb = new THREE.Box3();
      for (const g of this.openWings) wb.expandByObject(g);
      const c = wb.getCenter(new THREE.Vector3()), sz = wb.getSize(new THREE.Vector3()).multiplyScalar(0.75);
      this.bounds.union(new THREE.Box3().setFromCenterAndSize(c, sz));
      this.bounds.getCenter(this.center);
    }
  }
  protected themeFor() {
    return THEME;
  }

  /** stage 4+: ear tufts like an eagle-owl's, cut from his own painted facets */
  private buildTufts(sunlit: boolean) {
    const body = this.part("body")!;
    const tuft = (w: number, h: number, curl: number) => {
      const sh = new THREE.Shape();
      sh.moveTo(-w, 0);
      sh.bezierCurveTo(-w * 1.05, h * 0.45, -w * 0.25, h * 0.75, curl, h);
      sh.bezierCurveTo(w * 0.55, h * 0.62, w * 1.05, h * 0.3, w, 0);
      sh.quadraticCurveTo(0, -w * 0.4, -w, 0);
      return sh;
    };
    for (const side of [-1, 1]) {
      const feathers: [number, number, number, number, number][] = [
        // width, height, lean, x offset, z — one tuft per side
        [0.085, 0.32, 0.45, 0.02, 0],
      ];
      for (const [w, h, lean, dx, dz] of feathers) {
        const sx = side * (0.17 + dx * 0.6);
        // paint it with the facets of the upper head
        const geo = paintedCardGeometry(tuft(w, h, side * w * 0.6), 0.016, (x, y) => [sx + x * 0.9, 1.62 + y * 0.6], 0.006, "back");
        const m = this.paintedMesh(geo, body, sunlit ? [1.08, 1.05, 0.92] : undefined, sunlit ? 0.06 : 0.02);
        m.position.copy(this.restToPart("body", side * (0.26 + dx), 1.8 - dx * 0.5, -0.04 + dz));
        m.rotation.set(-0.1, 0, -side * lean);
        m.scale.setScalar(this.sizeAt(1.8));
      }
    }
  }

  /**
   * stage 5: his own two wings, opened. A fan of flight feathers, a row of
   * coverts and the leading edge — every feather a curved, rounded blade with
   * a real thickness, painted with the facets of his folded wing from the side
   * drawing of the sheet, and each one hanging loose on its own spring.
   */
  private buildOpenWings() {
    const body = this.part("body")!;
    // [position along the arm 0..1, direction (rad from outward, up is +), length, half width]
    const FLIGHT: [number, number, number, number][] = [
      [1.0, 1.02, 0.76, 0.082],
      [0.98, 0.66, 0.82, 0.088],
      [0.93, 0.28, 0.80, 0.094],
      [0.82, -0.12, 0.70, 0.1],
      [0.64, -0.5, 0.6, 0.105],
      [0.44, -0.86, 0.52, 0.11],
      [0.22, -1.2, 0.46, 0.11],
    ];
    const COVERT: [number, number, number, number][] = [
      [0.94, 0.05, 0.34, 0.1],
      [0.76, -0.36, 0.32, 0.11],
      [0.56, -0.72, 0.3, 0.115],
      [0.36, -1.06, 0.28, 0.115],
      [0.16, -1.36, 0.26, 0.11],
    ];
    const wrist = new THREE.Vector2(0.46, 0.5);
    // the folded wing in the side drawing runs from the shoulder (z .10, y 1.28) to the tip (z -.42, y .22)
    const AX = new THREE.Vector2(-0.52, -1.06).normalize(), PERP = new THREE.Vector2(0.9, -0.44);
    const paint = (lane: number, len: number, from: number, to: number) => (x: number, y: number): [number, number] => {
      const s = lerp(from, to, clamp(y / len, 0, 1)) * 1.18;
      return [0.1 + AX.x * s + PERP.x * (x + lane), 1.28 + AX.y * s + PERP.y * (x + lane)];
    };
    const flight: BladeShape = { thick: 0.016, curl: 0.07, roof: 0.012, base: 0.5 };
    const covert: BladeShape = { thick: 0.014, curl: 0.04, roof: 0.01, base: 0.55 };
    for (const side of [-1, 1]) {
      const g = new THREE.Group();
      g.position.copy(this.restToPart("body", side * 0.38, 1.3, -0.14));
      g.scale.setScalar(this.sizeAt(1.3));
      body.add(g);
      const view = side > 0 ? "left" : "right";
      const fan = new FeatherFan(this.baseMat);
      fan.root.scale.x = side;
      g.add(fan.root);
      const feather = (spec: [number, number, number, number], z: number, lane: number, from: number, to: number, sh: BladeShape, idx: number, pos: number) => {
        const [t, ang, len, w] = spec;
        const geo = bladeGeometry(len, w * 1.05, sh, { top: view, bottom: view, map: paint(lane, len, from, to) });
        const f = fan.add(geo, new THREE.Vector3(wrist.x * t, wrist.y * t, z), ang, len, pos, (side + 2) * 17 + idx);
        this.outlineMesh(f.mesh, 0.0055);
      };
      FLIGHT.forEach((f, i) => feather(f, -0.012 * i, (i % 3 - 1) * 0.06, 0.25, 1.0, flight, i, (i / (FLIGHT.length - 1)) * 2 - 1));
      COVERT.forEach((f, i) => feather(f, 0.03 + 0.004 * i, (i % 2) * 0.05 - 0.02, 0.0, 0.42, covert, 20 + i, (i / (COVERT.length - 1)) * 2 - 1));
      // leading edge over the arm (a still blade, a little darker)
      const armGeo = bladeGeometry(wrist.length() + 0.1, 0.058, { thick: 0.016, curl: 0.0, roof: 0.006, base: 0.9 }, { top: view, bottom: view, map: paint(0.16, wrist.length() + 0.1, 0.15, 0.5) });
      const arm = new THREE.Mesh(armGeo, this.tinted([0.8, 0.9, 0.93], 0));
      arm.frustumCulled = false;
      arm.position.set(-0.02, -0.02, 0.055);
      arm.rotation.z = Math.atan2(wrist.y, wrist.x);
      fan.root.add(arm);
      this.outlineMesh(arm, 0.0055);
      g.userData.noBounds = true;
      this.openWings.push(g);
      this.wingFans.push({ fan, side, pz: 0, py: 0 });
    }
    // with the wings open the tail shows: seven long feathers of the same painting in a shallow bowl, the
    // tips kicked up a little, and a skirt of short coverts over the roots — so it reads as a tail from
    // every side and grows out from under the body, not as a flat card stuck on it
    const tail = new THREE.Group();
    tail.position.copy(this.restToPart("body", 0, 0.7, -0.25));
    tail.rotation.x = 0.55;
    body.add(tail);
    const tailFan = new FeatherFan(this.baseMat);
    tail.add(tailFan.root);
    const TAIL: [number, number, number][] = [
      [-0.9, 0.6, 0.082], [-0.6, 0.68, 0.088], [-0.3, 0.75, 0.094], [0, 0.8, 0.098], [0.3, 0.75, 0.094], [0.6, 0.68, 0.088], [0.9, 0.6, 0.082],
    ];
    const COVERTS: [number, number, number][] = [[-0.8, 0.36, 0.09], [-0.4, 0.4, 0.095], [0, 0.42, 0.1], [0.4, 0.4, 0.095], [0.8, 0.36, 0.09]];
    const tailShape: BladeShape = { thick: 0.016, curl: -0.1, roof: 0.014, base: 0.5 };
    const covertShape: BladeShape = { thick: 0.014, curl: -0.04, roof: 0.012, base: 0.6 };
    TAIL.forEach(([a, len, w], i) => {
      const geo = bladeGeometry(len, w * 1.05, tailShape, { top: "back", bottom: "back", map: (x, y) => [x * 0.9 + a * 0.12, 0.98 - y * 0.8] });
      const f = tailFan.add(
        geo,
        new THREE.Vector3(0, 0, -Math.abs(a) * 0.04 - i * 0.002),
        -Math.PI / 2 + a * 0.5,
        len,
        (i / (TAIL.length - 1)) * 2 - 1,
        90 + i,
        undefined,
        { lift: -0.32 * Math.pow(Math.abs(a), 1.3) - 0.05, twist: a * 0.1 },
      );
      this.outlineMesh(f.mesh, 0.0055);
    });
    COVERTS.forEach(([a, len, w], i) => {
      const geo = bladeGeometry(len, w * 1.05, covertShape, { top: "back", bottom: "back", map: (x, y) => [x * 0.9 + a * 0.1, 0.98 - y * 0.8] });
      const f = tailFan.add(
        geo,
        new THREE.Vector3(0, 0, 0.03 + i * 0.002),
        -Math.PI / 2 + a * 0.6,
        len,
        (i / (COVERTS.length - 1)) * 2 - 1,
        120 + i,
        undefined,
        { lift: -0.12 * Math.abs(a), twist: a * 0.06 },
      );
      this.outlineMesh(f.mesh, 0.0055);
    });
    this.tailFan = tailFan;
  }

  /** stage 5: a golden sun ring behind his head with slow light rays */
  private buildHalo() {
    const halo = new THREE.Group();
    halo.position.copy(this.restToPart("body", 0, 1.7, -0.5));
    const rays = raysDisc(this.mats, "#FFE08A", 1.35, 12, 0.6);
    rays.position.z = -0.04;
    halo.add(rays);
    const ring = this.accessory(new THREE.TorusGeometry(0.74, 0.024, 10, 96), this.toon({ ...GOLD, light: "#FFF1B8" }, { gloss: 50, glow: 0.22 }), halo, 0.007);
    ring.userData.noBounds = true;
    halo.userData.noBounds = true;
    this.part("body")!.add(halo);
    this.halo = halo;
  }

  protected outlineColor() {
    return "#062a2c";
  }

  private buildGlasses() {
    const S = model.S, F = model.views.front!;
    const toModel = (px: number, py: number) => new THREE.Vector2((px - F.cx) / S, (F.by - py) / S);
    // find the face surface in front of each eye (rest pose)
    const body = this.parts.body.mesh;
    body.updateMatrixWorld(true);
    const ray = new THREE.Raycaster();
    const eyes = model.eyes.map((e) => toModel(e.cx, e.cy));
    for (const p0 of eyes) {
      const p = this.restToPart("body", p0.x, p0.y, 0.3);
      ray.set(new THREE.Vector3(p.x, p.y, 3), new THREE.Vector3(0, 0, -1));
      const hit = ray.intersectObject(body, false)[0];
      const z = hit ? hit.point.z : 0.42;
      this.eyeW.push(new THREE.Vector3(p.x, p.y, z));
    }
    this.faceZ = Math.max(...this.eyeW.map((v) => v.z));
    const gold = this.mats.skin("#F5B82E", { rough: 0.25, metal: 0.75 });
    const dark = this.mats.skin("#10232a", { rough: 0.3, metal: 0.4 });
    const frame = this.stage >= 4 ? gold : dark;
    this.lensMat = this.mats.skin("#CFFAFE", { rough: 0.05, metal: 0.2, transparent: true, opacity: 0.18, emissive: "#E0FFFF", emissiveIntensity: 0 });
    const lr = (model.eyes[0].rx / S) * 1.25 * this.sizeAt(eyes[0].y) * (this.look.eyes ?? 1);
    const mid = this.eyeW[0].clone().add(this.eyeW[1]).multiplyScalar(0.5);
    for (const e of this.eyeW) {
      const rim = new THREE.Mesh(new THREE.TorusGeometry(lr, 0.016, 10, 40), frame);
      rim.position.set(e.x - mid.x, e.y - mid.y, 0);
      const lens = new THREE.Mesh(new THREE.CircleGeometry(lr, 32), this.lensMat);
      lens.position.copy(rim.position);
      lens.renderOrder = 8;
      const temple = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.38, 6), frame);
      temple.rotation.x = Math.PI / 2;
      temple.position.set(e.x - mid.x + Math.sign(e.x - mid.x) * lr, 0.02, -0.19);
      this.glasses.add(rim, lens, temple);
    }
    const gap = Math.abs(this.eyeW[1].x - this.eyeW[0].x) - 2 * lr;
    const bridge = new THREE.Mesh(new THREE.TorusGeometry(Math.max(0.02, gap / 2 + 0.01), 0.013, 6, 14, Math.PI), frame);
    bridge.position.y = 0.012;
    this.glasses.add(bridge);
    this.glint = new THREE.Mesh(new THREE.PlaneGeometry(0.03, lr * 1.7), this.mats.basic(0xffffff, { additive: true, transparent: true, opacity: 0.85 }));
    this.glint.rotation.z = -0.7;
    this.glint.renderOrder = 9;
    this.glasses.add(this.glint);
    this.glasses.userData.noBounds = true;
    this.glasses.userData.rest = new THREE.Vector3(mid.x, mid.y + 0.01, this.faceZ + 0.06);
    this.glasses.visible = false;
    this.part("body")!.add(this.glasses);
  }

  protected idle(t: number) {
    const p = this.pose;
    const st = this.stage;
    p.breathe += Math.sin(t * (st === 1 ? 3.2 : 2.2));
    if (st === 1) {
      // the chick: a soft bounce and a head that never stops wondering
      p.y += Math.abs(Math.sin(t * 2.6)) * 0.025;
      p.sq += (Math.abs(Math.sin(t * 2.6)) - 0.5) * 0.02;
      p.headRoll += Math.sin(t * 0.9) * 0.1;
    } else {
      p.y += (Math.sin(t * Math.PI * 2 / 3.4) * 0.5 + 0.5) * 0.008;
      // the periodic "sizing you up" tilt
      const ph = (t % 4.6) / 4.6;
      p.headRoll += smooth(0.62, 0.68, ph) * (1 - smooth(0.82, 0.88, ph)) * 0.09;
    }
    if (st === 2) p.lean -= 0.03; // chest out
    if (st >= 4) p.headPitch -= 0.04; // head held high
    if (st === 5) p.wingOpen += Math.sin(t * 1.3) * 0.5;
  }

  protected apply(t: number, dt = 0) {
    const p = this.pose, e = this.e;
    const body = this.part("body")!;
    // owls turn from the hips: whole upper body, feet stay planted
    body.rotation.set(p.lean + p.headPitch * 0.6 - e.lookY * 0.05, p.headYaw + e.lookX * 0.22, p.roll + p.headRoll);
    const b = 1 + p.breathe * 0.008 + p.fluff * 0.05;
    body.scale.set(b, 1 + p.breathe * 0.004, b);
    const tail = this.part("tail");
    if (tail) tail.rotation.x = Math.sin(t * 1.3) * 0.03 - p.fluff * 0.1;
    if (this.stage === 5) {
      // open wings sway like they hold him up in the warm air, swept a little back
      this.openWings.forEach((g, i) => {
        const side = i === 0 ? -1 : 1;
        g.rotation.set(0, side * 0.32, side * (0.04 + p.wingOpen * 0.05));
      });
      // the feathers trail every beat of the wing and breathe in a slow wave
      for (const w of this.wingFans) {
        const g = this.openWings[w.side < 0 ? 0 : 1];
        const vz = dt > 0 ? (g.rotation.z - w.pz) / dt : 0;
        const vy = dt > 0 ? (g.rotation.y - w.py) / dt : 0;
        w.pz = g.rotation.z;
        w.py = g.rotation.y;
        // the fan is mirrored on the left: its own frame turns the other way
        w.fan.update(t, dt, { velZ: clamp(w.side * vz, -8, 8), velY: clamp(-w.side * vy, -8, 8), open: p.wingOpen * 0.03, wave: 1, shiver: p.fluff });
      }
      this.tailFan?.update(t, dt, { velZ: 0, wave: 0.8, shiver: p.fluff });
    } else {
      const f = p.fluff * 0.06;
      this.part("wingL")!.rotation.z = f;
      this.part("wingR")!.rotation.z = -f;
    }
    this.applyFace();
    if (this.halo) {
      // the sun ring always faces the viewer, however he is turned
      this.halo.parent!.updateWorldMatrix(true, false);
      this.halo.parent!.getWorldQuaternion(this.qTmp).invert();
      this.halo.quaternion.copy(this.qTmp);
      const rays = this.halo.children[0] as THREE.Mesh;
      ((rays.material as THREE.ShaderMaterial).uniforms.uT.value as number) = t * 0.35;
    }
    const u = this.uni;
    const lens = clamp(p.lens, 0, 1);
    (u.uLens.value as THREE.Vector3).set((model.eyes[0].rx * 1.25) | 0, lerp(1, 1.3, lens), lens > 0.02 ? 1 : 0);

    // glasses flight: from above the head down onto the face
    const show = clamp(p.glassesShow, 0, 1.25);
    this.glasses.visible = show > 0.01;
    if (this.glasses.visible) {
      const rest = this.glasses.userData.rest as THREE.Vector3;
      const k = easeInOut(clamp(p.glassesT, 0, 1));
      const from = rest.clone().add(new THREE.Vector3(0.55, 0.75, 0.25));
      this.glasses.position.lerpVectors(from, rest, k);
      this.glasses.rotation.set((1 - k) * 0.9, (1 - k) * -1.6, (1 - k) * 0.5);
      this.glasses.scale.setScalar(show);
      const g = p.glint;
      this.glint.visible = g > -0.95 && g < 0.95;
      this.glint.position.set(g * 0.4, -g * 0.06, 0.012);
      this.lensMat.emissiveIntensity = Math.max(0, 1 - Math.abs(g) * 2) * 0.7;
    }
  }

  protected ambient(t: number, dt: number) {
    const rate = 1.5 + this.stage * 0.8;
    if (Math.floor(t * rate) !== Math.floor((t - dt) * rate)) {
      const a = this.rand() * TAU;
      const at = this.world(this.body, new THREE.Vector3(Math.cos(a) * 0.5, 0.4 + this.rand() * 1.3, Math.abs(Math.sin(a)) * 0.3 + 0.1));
      this.glowFx.emit({ at, life: 0.7, size: 0.1 + this.stage * 0.012, sizeEnd: 0, color: "#FFFFFF", colorEnd: "#5EEAD4", shape: SHAPE.star });
    }
  }

  protected charActions(): Record<string, ActionDef> {
    return {
      glasses: {
        dur: 5.0,
        run: (c) => {
          const u = c.u;
          c.add("glassesShow", easeOutBack(smooth(0.05, 0.4, u)) * (1 - smooth(4.2, 4.5, u)) + 0.12 * env(u, 1.0, 1.08, 1.08, 1.25));
          c.add("glassesT", smooth(0.25, 1.05, u));
          c.add("glint", u < 1.35 ? -1 : u > 1.95 ? 1 : lerp(-1, 1, (u - 1.35) / 0.6));
          c.add("lens", smooth(1.0, 1.3, u) * (1 - smooth(4.1, 4.35, u)));
          const look = env(u, 1.25, 1.75, 3.9, 4.4);
          c.add("z", 0.22 * look);
          c.add("lean", 0.05 * look);
          c.add("headRoll", 0.1 * look);
          c.add("headPitch", Math.sin(Math.PI * 2 * smooth(2.3, 3.5, u)) * 0.06 * look);
          c.face("lookX", 0, look);
          c.face("lookY", 0, look);
          // one eye narrows a little: the sceptical look
          c.face("winkL", 0.28, look);
          if (c.at(0.1)) {
            const at = this.world(this.glasses.parent!, (this.glasses.userData.rest as THREE.Vector3).clone().add(new THREE.Vector3(0.55, 0.75, 0.25)));
            this.burst(at, "#CFFAFE", 14, 0.9);
          }
          if (c.at(1.06)) for (const e of this.eyeW) this.burst(this.world(this.part("body")!, e.clone().add(new THREE.Vector3(0, 0, 0.08))), "#E0FFFA", 6, 0.6);
          if (c.at(4.3)) this.burst(this.world(this.part("body")!, (this.glasses.userData.rest as THREE.Vector3).clone()), "#99F6E4", 18, 1.2);
          c.face("happy", 0.0, 1);
        },
      },
      curiousTilt: {
        dur: 2.4,
        run: (c) => {
          const a = env(c.u, 0, 0.25, 0.8, 1.05), b = env(c.u, 1.1, 1.35, 1.95, 2.3);
          c.add("headRoll", 0.15 * a - 0.15 * b);
          c.add("y", 0.025 * (a + b));
          c.face("lookY", 0.25, a + b);
          c.face("lidTop", 0, 1);
        },
      },
      hopHop: {
        dur: 1.3,
        run: (c) => {
          for (const [a, b] of [[0.05, 0.45], [0.55, 0.95]] as const) {
            const u = clamp((c.u - a) / (b - a), 0, 1);
            const h = Math.sin(Math.PI * u);
            c.add("y", h * 0.11);
            c.add("sq", (u > 0 && u < 1 ? (h > 0.85 ? 0.05 : -0.04) : 0) * (1 - h * 0.6));
          }
        },
      },
      fluffBall: {
        dur: 1.6,
        run: (c) => {
          const k = env(c.u, 0, 0.3, 1.1, 1.6);
          c.add("fluff", 1.6 * k);
          c.add("sq", -0.05 * k);
          c.face("lidTop", 0.55, k);
          c.face("happy", 0.6, env(c.u, 0.35, 0.5, 1.0, 1.2));
        },
      },
      puffChest: {
        dur: 1.6,
        run: (c) => {
          const k = env(c.u, 0, 0.3, 1.1, 1.6);
          c.add("fluff", 1.0 * k);
          c.add("lean", -0.07 * k);
          c.add("headPitch", -0.08 * k);
          c.face("lidTop", 0.2, k);
        },
      },
      wiseNod: {
        dur: 1.8,
        run: (c) => {
          const k = env(c.u, 0, 0.2, 1.4, 1.8);
          c.add("headPitch", Math.sin(Math.PI * smooth(0.3, 1.2, c.u)) * 0.14);
          c.face("lidTop", 0.45, k);
        },
      },
      wingSpread: {
        dur: 2.2,
        run: (c) => {
          const k = env(c.u, 0, 0.5, 1.5, 2.2);
          c.add("wingOpen", 3.5 * k);
          c.add("y", 0.05 * k);
          if (c.at(0.55)) this.burst(this.world(this.part("body")!, new THREE.Vector3(0, 1.7, 0)), "#FFE08A", 18, 1.3);
        },
      },
      owlTurn: {
        dur: 2.2,
        run: (c) => {
          const k = env(c.u, 0, 0.4, 1.5, 2.0);
          const side = Math.floor(this.t * 0.37) % 2 === 0 ? 1 : -1;
          c.add("headYaw", 0.55 * side * k);
          c.face("lookX", 0.8 * side, k);
        },
      },
      fluff: {
        dur: 1.0,
        run: (c) => {
          const k = env(c.u, 0, 0.15, 0.6, 1.0);
          c.add("fluff", k);
          c.add("roll", Math.sin(c.u * 36) * 0.02 * k);
          c.face("lidTop", 0.7, k);
        },
      },
      tilt: {
        dur: 1.4,
        run: (c) => {
          const k = env(c.u, 0, 0.2, 0.9, 1.3);
          c.add("headRoll", -0.18 * k);
          c.face("winkR", 0.3, k);
        },
      },
    };
  }
}
