// lib/companion3d/characters/saqr.ts
// Saqr (الصقر) — the faceted ice-teal falcon, fed by 💯, built after the
// character sheet: egg-shaped body of diamond facets, light chevron chest
// and heart bib, dark cap over a light face with stern cyan eyes under
// heavy brows, dark hooked beak, folded faceted wings with a dark edge,
// teal talons with dark claws. Signature: "Brille anziehen".

import * as THREE from "three";
import { CompanionRig, type ActionDef, type Theme } from "../rig";
import { Outliner, TaperTube, env, smooth, easeInOut, easeOutBack, SHAPE, TAU, clamp, lerp } from "../kit";
import { ShaderEye, facetedLathe, diamondLathe, eggProfile } from "../kit2";

const P = {
  deep: "#0B4851", dark: "#106470", teal: "#16939C", mid: "#25AAB1", soft: "#52C2C4",
  light: "#9BE2E0", pale: "#CDF2F0", white: "#F2FDFC",
  beak: "#0F3B42", beakHi: "#2E7A82", claw: "#10222A",
  outline: "#05262C",
};

function hash(a: number, b: number) {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
const C = (h: string) => new THREE.Color(h);
const vary = (c: THREE.Color, k: number, amt = 0.07) => c.clone().multiplyScalar(1 - amt + k * amt * 2);

const EYE_AZ = 0.43, EYE_EL = 0.12;

export class Saqr extends CompanionRig {
  readonly kind = "saqr" as const;
  readonly signature = "glasses";
  readonly theme: Theme = { glow: "#5EEAD4", spark: "#E0FFFA", rim: "#B5F5EE", shadow: "#03161a" };

  private m: number; // maturity 0 (hatchling) … 1 (sheet)
  private bodyG = new THREE.Group();
  private headG = new THREE.Group();
  private bodyMesh!: THREE.Mesh;
  private eyes: ShaderEye[] = [];
  private brows: { mesh: THREE.Mesh; side: 1 | -1; base: THREE.Euler; y0: number }[] = [];
  private wings: { pivot: THREE.Group; side: 1 | -1; tip: THREE.Object3D }[] = [];
  private glasses = new THREE.Group();
  private glassAnchor = new THREE.Object3D();
  private glint!: THREE.Mesh;
  private lensMat!: THREE.MeshStandardMaterial;
  private eyeAnchors: THREE.Object3D[] = [];
  private ol: Outliner;
  private headC = new THREE.Vector3();
  private headR = 0.4;

  constructor(stage: number) {
    super(stage);
    this.m = stage === 1 ? 0 : stage === 2 ? 0.55 : 1;
    this.ol = new Outliner(this.mats, P.outline, 0.014);
    this.blinkDur = 0.22;
    this.build();
    const stern = this.m;
    this.base = { ...this.base, lidTop: 0.12 + 0.12 * stern, lidBottom: 0.1, lidTilt: 0.1 + 0.32 * stern, browTilt: 0.2 + 0.45 * stern, browY: -0.1 * stern, mouthSmile: 0.2 };
    this.fidgets = ["headTurn", "ruffle", "tilt"];
    this.finish({ wingLift: 0, glassesT: 0, glassesShow: 0, glint: -1, spread: stage === 5 ? 1 : 0, ruffle: 0, breathe: 0 });
  }

  // ── build ──────────────────────────────────────────────────────────────
  private build() {
    const { mats, ol, m, stage } = this;
    const facetMat = mats.skin(0xffffff, { vc: true, rough: 0.62, metal: 0.0, emissive: P.light, emissiveIntensity: stage >= 4 ? 0.06 + (stage - 4) * 0.08 : 0.03 });
    this.root.add(this.bodyG);
    this.bodyG.add(this.headG);

    // proportions: hatchling is rounder with a bigger head
    const bodyH = lerp(0.92, 1.3, m), bodyR = 0.6, y0 = lerp(0.1, 0.14, m);
    this.headR = lerp(0.44, 0.4, m);
    const bodyTop = y0 + bodyH;

    // ── body: faceted egg (head dome sits in its top), chevron chest ──
    const prof: [number, number][] = [];
    const bodyRows = 14;
    for (let i = 0; i <= bodyRows; i++) {
      const t = i / bodyRows;
      // widest low (0.38), narrows to the head's width at the top instead of to a point
      const k = t < 0.38 ? Math.sin((t / 0.38) * Math.PI / 2) : Math.cos(((t - 0.38) / 0.62) * Math.PI / 2 * 0.86);
      const r = bodyR * Math.pow(Math.max(0, k), t < 0.38 ? 0.55 : 0.8);
      prof.push([Math.max(0.0005, r), t * bodyH]);
    }
    const body = diamondLathe(prof, 26, (c, n, row, seg) => {
      const yy = c.y / bodyH, xx = c.x / bodyR;
      const k = hash(row, seg);
      const ax = Math.abs(xx);
      if (n.z > 0.15) {
        const edge = 0.36 + 1.25 * ax; // the V: light above this line
        if (yy > edge && yy < 0.99) {
          const band = Math.floor((yy - 1.25 * ax - 0.36) * 8);
          return vary(C(band % 2 === 0 ? P.pale : P.light), k, 0.04);
        }
        if (yy > edge - 0.12 && yy < 0.99) return vary(C(P.soft), k, 0.05);
        if (yy < 0.2) return vary(C(P.deep), k);
        return vary(C(k > 0.5 ? P.teal : P.mid), k, 0.05);
      }
      if (n.z < -0.35) return vary(C(yy > 0.55 ? P.dark : P.deep), k);
      if (yy < 0.2) return vary(C(P.deep), k);
      return vary(C(k > 0.66 ? P.mid : k > 0.33 ? P.teal : P.dark), k, 0.05);
    }, { scaleZ: 0.82 });
    this.bodyMesh = new THREE.Mesh(body, facetMat);
    this.bodyMesh.position.y = y0;
    ol.add(this.bodyMesh, { smooth: true, scale: 1 });
    this.bodyG.add(this.bodyMesh);

    // ── head: faceted dome, dark cap over a light face ──
    const hr = this.headR;
    this.headC.set(0, bodyTop - hr * 0.42, 0.02);
    this.headG.position.copy(this.headC);
    const headProf: [number, number][] = [];
    const rows = 12;
    for (let i = 0; i <= rows; i++) {
      const a = -Math.PI / 2 + (i / rows) * Math.PI;
      headProf.push([Math.max(0.0005, Math.cos(a) * hr), Math.sin(a) * hr * 1.16]);
    }
    const head = diamondLathe(headProf, 20, (c, _n, row, seg) => {
      const az = Math.atan2(c.x, c.z), el = Math.asin(clamp(c.y / (hr * 1.16), -1, 1));
      const aaz = Math.abs(az);
      const k = hash(row + 40, seg);
      const de = Math.hypot(aaz - EYE_AZ, (el - EYE_EL) * 1.15);
      if (aaz > 1.3 || el > 0.62) return vary(C(seg % 3 === 0 ? P.teal : P.dark), k); // cap with streaks
      if (de < 0.4) return vary(C(m < 0.5 ? P.white : P.pale), k, 0.03); // around the eyes
      if (aaz < 0.15 && el > 0.12) return vary(C(P.soft), k, 0.04); // forehead stripe
      if (el < -0.28 && aaz < 0.55) return vary(C(P.white), k, 0.03); // heart bib
      if (el < -0.05 && aaz >= 0.22 && aaz < 0.7) return vary(C(P.teal), k); // malar stripe
      if (el > 0.4) return vary(C(P.dark), k);
      return vary(C(P.mid), k);
    }, { scaleZ: 0.95, scaleX: 1.04 });
    const headMesh = new THREE.Mesh(head, facetMat);
    ol.add(headMesh, { smooth: true, scale: 1 });
    this.headG.add(headMesh);

    // ── eyes: stern almonds ──
    const eyeR = lerp(0.17, 0.155, m);
    for (const s of [1, -1] as const) {
      const az = EYE_AZ * s, el = EYE_EL;
      const n = new THREE.Vector3(Math.cos(el) * Math.sin(az) * 1.04, Math.sin(el), Math.cos(el) * Math.cos(az) * 0.95).normalize();
      const p = new THREE.Vector3(Math.cos(el) * Math.sin(az) * hr * 1.04, Math.sin(el) * hr * 1.16, Math.cos(el) * Math.cos(az) * hr * 0.95);
      const eye = new ShaderEye(mats, {
        r: eyeR, up: lerp(0.66, 0.5, m), low: lerp(0.6, 0.56, m), outer: lerp(0.08, 0.16, m), inner: lerp(0.0, -0.06, m),
        sclera: "#FFFFFF", irisOuter: "#0E7490", irisInner: "#5CE1F2", pupil: "#071318", lash: "#08252B", lowerLine: "#2A6E74",
        iris: lerp(0.62, 0.56, m), pupilR: 0.45, lashW: lerp(0.12, 0.17, m), wing: 0.12, curve: 0.3,
      }, s);
      eye.group.position.copy(p).addScaledVector(n, 0.004);
      eye.group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n.clone().add(new THREE.Vector3(0, 0, 0.9)).normalize());
      this.headG.add(eye.group);
      this.eyes.push(eye);
      const anchor = new THREE.Object3D();
      anchor.position.copy(p).addScaledVector(n, 0.03);
      this.headG.add(anchor);
      this.eyeAnchors.push(anchor);
      // heavy brow ridge (faceted), inner end lower → stern
      const bg = new THREE.OctahedronGeometry(1, 0);
      const brow = new THREE.Mesh(bg, mats.skin(P.deep, { rough: 0.45, flat: true }));
      brow.scale.set(eyeR * 1.05, eyeR * lerp(0.2, 0.28, m), eyeR * 0.32);
      const bp = p.clone().addScaledVector(n, eyeR * 0.02).add(new THREE.Vector3(0.0, eyeR * 0.92, 0));
      brow.position.copy(bp);
      const base = new THREE.Euler(0.1, s * 0.35, s * 0.38 * (0.5 + 0.5 * m));
      brow.rotation.copy(base);
      ol.add(brow, { scale: 1, t: 0.008 });
      this.headG.add(brow);
      this.brows.push({ mesh: brow, side: s, base, y0: bp.y });
    }

    // ── beak: dark teal, hooked ──
    const beakMat = mats.skin(0xffffff, { vc: true, rough: 0.28, metal: 0.1 });
    const bl = lerp(0.14, 0.2, m);
    const upper = new TaperTube(10, 8, (t) => bl * 0.38 * Math.pow(1 - t, 0.85) + 0.004, beakMat, 1.35);
    upper.update([
      new THREE.Vector3(0, 0.0, -0.02),
      new THREE.Vector3(0, 0.0, bl * 0.45),
      new THREE.Vector3(0, -bl * 0.3, bl * 0.82),
      new THREE.Vector3(0, -bl * 0.78, bl * 0.86),
    ]);
    upper.paintAlong([[0, P.beakHi], [0.45, "#1B5A62"], [1, P.beak]]);
    const lower = new TaperTube(6, 6, (t) => bl * 0.22 * Math.pow(1 - t, 0.8) + 0.003, beakMat, 1.0);
    lower.update([new THREE.Vector3(0, -bl * 0.18, 0), new THREE.Vector3(0, -bl * 0.32, bl * 0.4), new THREE.Vector3(0, -bl * 0.42, bl * 0.58)]);
    lower.paintAlong([[0, "#1B5A62"], [1, P.beak]]);
    const beak = new THREE.Group();
    beak.add(upper.mesh, lower.mesh);
    beak.position.set(0, -hr * 0.12, hr * 0.86);
    ol.add(upper.mesh, { scale: 1, t: 0.008 });
    this.headG.add(beak);
    this.disposables.push(upper, lower);

    // ── wings: faceted ellipses with a dark leading edge ──
    const wl = lerp(0.66, 1.08, m) * (stage === 5 ? 1.12 : 1);
    for (const s of [1, -1] as const) {
      const wprof = eggProfile(wl, wl * 0.31, 12, { widest: 0.32, top: 0.85, bottom: 0.45 });
      const wg = diamondLathe(wprof, 12, (c, n, row, seg) => {
        const t = c.y / wl;
        const k = hash(row + 80, seg + s * 7);
        const outward = n.x * s;
        if (outward < -0.3) return vary(C(P.dark), k);
        if (t > 0.86) return vary(C(P.deep), k);
        if (t < 0.22) return vary(C(seg % 2 ? P.light : P.soft), k, 0.04);
        const band = (row + seg) % 3;
        return vary(C(band === 0 ? P.teal : band === 1 ? P.mid : P.soft), k, 0.05);
      }, { scaleX: 0.42 });
      // point down from the shoulder
      wg.rotateZ(Math.PI);
      const wing = new THREE.Mesh(wg, facetMat);
      ol.add(wing, { smooth: true, scale: 1, t: 0.022 });
      const pivot = new THREE.Group();
      pivot.position.set(bodyR * 0.8 * s, y0 + bodyH * 0.86, -0.04);
      pivot.rotation.order = "YXZ";
      pivot.add(wing);
      const tip = new THREE.Object3D();
      tip.position.set(0, -wl * 0.95, 0);
      wing.add(tip);
      this.bodyG.add(pivot);
      this.wings.push({ pivot, side: s, tip });
    }

    // ── tail wedge ──
    const tg = facetedLathe([[0.0005, 0], [0.14, 0.1], [0.12, 0.35], [0.0005, 0.42]], 5, (_c, _n, row, seg) => vary(C(P.deep), hash(row + 9, seg)), { scaleZ: 0.4, twist: false });
    const tail = new THREE.Mesh(tg, facetMat);
    tail.position.set(0, y0 + 0.12, -bodyR * 0.62);
    tail.rotation.set(-2.5, 0, 0);
    ol.add(tail, { smooth: true, scale: 1, t: 0.01 });
    this.bodyG.add(tail);

    // ── legs + talons: short, strong, dark claws ──
    const legMat = mats.skin(0xffffff, { vc: true, rough: 0.5 });
    const clawMat = mats.skin(P.claw, { rough: 0.25 });
    for (const s of [1, -1] as const) {
      const legG = facetedLathe([[0.075, 0], [0.08, 0.06], [0.095, y0 + 0.1]], 7, (_c, _n, row, seg) => vary(C(P.teal), hash(row + 30, seg)), { twist: true });
      const leg = new THREE.Mesh(legG, legMat);
      leg.position.set(0.17 * s, 0.02, 0.1);
      ol.add(leg, { smooth: true, scale: 1, t: 0.008 });
      this.bodyG.add(leg);
      for (const a of [-0.45, 0, 0.45, Math.PI]) {
        const back = a === Math.PI;
        const len = back ? 0.1 : 0.16;
        const toe = new TaperTube(5, 6, (t) => 0.04 * (1 - t * 0.4), legMat);
        const dir = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
        const root = new THREE.Vector3(0.17 * s, 0.04, 0.1);
        toe.update([root, root.clone().addScaledVector(dir, len * 0.5).add(new THREE.Vector3(0, 0.012, 0)), root.clone().addScaledVector(dir, len)]);
        toe.paintAlong([[0, P.teal], [1, P.mid]]);
        this.bodyG.add(toe.mesh);
        this.disposables.push(toe);
        const claw = new TaperTube(6, 5, (t) => 0.026 * (1 - t) + 0.002, clawMat);
        const cb = root.clone().addScaledVector(dir, len);
        claw.update([cb, cb.clone().addScaledVector(dir, 0.05).add(new THREE.Vector3(0, 0.01, 0)), cb.clone().addScaledVector(dir, 0.08).add(new THREE.Vector3(0, -0.04, 0))]);
        this.bodyG.add(claw.mesh);
        this.disposables.push(claw);
      }
    }

    // ── stage 4+: glowing crystal shards on the chest ──
    if (stage >= 4) {
      const shard = mats.skin(P.white, { rough: 0.1, metal: 0.2, emissive: "#9FF7EE", emissiveIntensity: stage === 5 ? 0.9 : 0.5 });
      const spots: [number, number][] = [[0, 0.62], [-0.12, 0.74], [0.12, 0.74], [-0.2, 0.86], [0.2, 0.86]];
      for (const [x, yy] of spots) {
        const y = y0 + bodyH * yy;
        const rAt = bodyR * 0.95;
        const sh = new THREE.Mesh(new THREE.OctahedronGeometry(0.05, 0), shard);
        sh.position.set(x, y, Math.sqrt(Math.max(0, rAt * rAt - x * x)) * 0.84 + 0.02);
        sh.scale.set(0.7, 1.4, 0.4);
        this.bodyG.add(sh);
      }
    }

    // ── glasses (hidden until the signature) ──
    const frame = mats.skin("#0F1D24", { rough: 0.3, metal: 0.4 });
    const gold = mats.skin("#F5B82E", { rough: 0.25, metal: 0.7 });
    const fm = stage >= 4 ? gold : frame;
    this.lensMat = mats.skin("#CFFAFE", { rough: 0.05, metal: 0.3, transparent: true, opacity: 0.25, emissive: "#E0FFFF", emissiveIntensity: 0 });
    const lr = eyeR * 1.3;
    const lensX = Math.sin(EYE_AZ) * hr * 1.04;
    for (const s of [1, -1] as const) {
      const rim = new THREE.Mesh(new THREE.TorusGeometry(lr, 0.016, 8, 32), fm);
      rim.position.x = lensX * s;
      const lens = new THREE.Mesh(new THREE.CircleGeometry(lr, 28), this.lensMat);
      lens.position.set(lensX * s, 0, -0.004);
      lens.renderOrder = 8;
      const temple = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.36, 6), fm);
      temple.rotation.x = Math.PI / 2;
      temple.position.set((lensX + lr) * s, 0.02, -0.18);
      this.glasses.add(rim, lens, temple);
    }
    const bridge = new THREE.Mesh(new THREE.TorusGeometry(Math.max(0.01, lensX - lr + 0.005), 0.013, 6, 12, Math.PI), fm);
    bridge.position.y = 0.015;
    this.glasses.add(bridge);
    this.glint = new THREE.Mesh(new THREE.PlaneGeometry(0.035, lr * 1.6), mats.basic(0xffffff, { additive: true, transparent: true, opacity: 0.9 }));
    this.glint.rotation.z = -0.7;
    this.glint.renderOrder = 9;
    this.glasses.add(this.glint);
    this.glasses.userData.noBounds = true;
    this.glasses.visible = false;
    this.glassAnchor.position.set(0, Math.sin(EYE_EL) * hr * 1.16 + 0.01, Math.cos(EYE_AZ) * hr * 0.95 + 0.07);
    this.headG.add(this.glassAnchor);
    this.bodyG.add(this.glasses);
  }

  // ── life ───────────────────────────────────────────────────────────────
  protected idle(t: number) {
    const p = this.pose;
    p.breathe += Math.sin(t * 2.2);
    p.y += (Math.sin(t * Math.PI * 2 / 3.4) * 0.5 + 0.5) * 0.01;
    // the periodic "sizing you up" head tilt
    const ph = (t % 5.2) / 5.2;
    p.headRoll += smooth(0.62, 0.68, ph) * (1 - smooth(0.82, 0.88, ph)) * 0.18;
    if (this.stage === 5) p.y += 0.02;
  }

  private tmpA = new THREE.Vector3();
  private tmpB = new THREE.Vector3();
  private qA = new THREE.Quaternion();
  protected apply(t: number) {
    const p = this.pose, e = this.e;
    this.bodyG.rotation.set(p.lean, 0, p.roll);
    const b = 1 + p.breathe * 0.01 + p.ruffle * 0.05;
    this.bodyMesh.scale.set(b, 1, b);
    this.headG.rotation.set(p.headPitch - e.lookY * 0.1, p.headYaw + e.lookX * 0.32, p.headRoll);
    for (const eye of this.eyes) eye.set(this.eyeLook(eye.side));
    for (const br of this.brows) {
      br.mesh.position.y = br.y0 + e.browY * 0.03 + br.side * e.browAsym * 0.03;
      br.mesh.rotation.set(br.base.x, br.base.y, br.side * (0.12 + e.browTilt * 0.45) - br.side * e.browAsym * 0.25);
    }
    for (const w of this.wings) {
      const sp = clamp(p.spread, 0, 1.3);
      const lift = w.side > 0 ? clamp(p.wingLift, 0, 1) : 0;
      // folded: hangs along the side; spread: out to the side and up
      let z = lerp(-0.06, 1.45, sp) + Math.sin(t * 2.1 + w.side) * (sp > 0.5 ? 0.06 : 0.01) + p.ruffle * 0.06 * Math.sin(t * 30);
      let y = lerp(-0.18, -0.05, sp);
      let x = lerp(0.05, 0, sp);
      z = lerp(z, 1.0, lift);
      y = lerp(y, 1.2, lift);
      x = lerp(x, -0.5, lift);
      w.pivot.rotation.set(x, w.side * y, w.side * z);
    }

    // glasses travel from the wing tip to the face
    const show = clamp(p.glassesShow, 0, 1.2);
    this.glasses.visible = show > 0.01;
    if (this.glasses.visible) {
      this.bodyG.updateMatrixWorld(true);
      const k = clamp(p.glassesT, 0, 1);
      this.bodyG.worldToLocal(this.wings[0].tip.getWorldPosition(this.tmpA));
      this.bodyG.worldToLocal(this.glassAnchor.getWorldPosition(this.tmpB));
      this.glasses.position.lerpVectors(this.tmpA, this.tmpB, easeInOut(k));
      this.glasses.position.y += Math.sin(Math.PI * k) * 0.15;
      this.qA.setFromEuler(new THREE.Euler(0.4, -1.1, 0.6));
      this.glasses.quaternion.slerpQuaternions(this.qA, this.headG.quaternion, easeInOut(k));
      this.glasses.scale.setScalar(show);
      const g = p.glint;
      this.glint.visible = g > -0.95 && g < 0.95;
      this.glint.position.set(g * 0.42, -g * 0.08, 0.012);
      this.lensMat.emissiveIntensity = Math.max(0, 1 - Math.abs(g) * 2) * 0.8;
    }
  }

  protected ambient(t: number, dt: number) {
    const rate = this.stage === 5 ? 6 : this.stage >= 3 ? 2.5 : 1;
    if (Math.floor(t * rate) !== Math.floor((t - dt) * rate)) {
      const a = this.rand() * TAU;
      const at = this.world(this.bodyG, new THREE.Vector3(Math.cos(a) * 0.42, 0.35 + this.rand() * 1.1, Math.abs(Math.sin(a)) * 0.4));
      this.glowFx.emit({ at, life: 0.7, size: 0.12, sizeEnd: 0.0, color: "#FFFFFF", colorEnd: "#5EEAD4", shape: SHAPE.star });
    }
    if (this.stage === 5 && Math.floor(t * 4) !== Math.floor((t - dt) * 4)) {
      this.softFx.emit({ at: new THREE.Vector3((this.rand() - 0.5) * 0.9, 0.05, (this.rand() - 0.5) * 0.4), vel: new THREE.Vector3(0, 0.12, 0.1), spread: 0.08, life: 1.6, size: 0.35, sizeEnd: 0.7, color: "#CCFBF1", colorEnd: "#5EEAD4", alpha: 0.2 });
    }
  }

  // ── actions ────────────────────────────────────────────────────────────
  protected charActions(): Record<string, ActionDef> {
    return {
      glasses: {
        dur: 4.8,
        run: (c) => {
          const u = c.u;
          c.add("wingLift", env(u, 0.0, 0.55, 1.05, 1.5));
          c.add("glassesShow", easeOutBack(smooth(0.15, 0.45, u)) * (1 - smooth(4.05, 4.35, u)) + 0.12 * env(u, 1.1, 1.18, 1.18, 1.32));
          c.add("glassesT", smooth(0.55, 1.15, u));
          c.add("glint", u < 1.35 ? -1 : u > 1.95 ? 1 : lerp(-1, 1, (u - 1.35) / 0.6));
          const look = env(u, 1.3, 1.8, 3.8, 4.3);
          c.add("z", 0.3 * look);
          c.add("lean", 0.08 * look);
          c.add("headRoll", 0.16 * look);
          c.add("headPitch", Math.sin(Math.PI * 2 * smooth(2.3, 3.5, u)) * 0.12 * look);
          c.face("big", 1.2, env(u, 1.15, 1.35, 4.0, 4.3));
          c.face("browAsym", 0.9, look);
          c.face("browTilt", 0.15, look);
          c.face("lidTilt", 0.05, look);
          c.face("lidTop", 0.12, look);
          c.face("lookX", 0, look);
          c.face("lookY", 0, look);
          if (c.at(1.17)) for (const a of this.eyeAnchors) this.burst(this.world(a), "#CFFAFE", 5, 0.6);
          if (c.at(4.15)) this.burst(this.world(this.glassAnchor), "#99F6E4", 18, 1.2);
          c.face("happy", 1, env(u, 4.2, 4.35, 4.55, 4.8));
        },
      },
      headTurn: {
        dur: 2.2,
        run: (c) => {
          const k = env(c.u, 0, 0.35, 1.5, 2.0);
          const side = Math.floor(this.t * 0.37) % 2 === 0 ? 1 : -1;
          c.add("headYaw", 0.7 * side * k);
          c.face("lookX", 0.8 * side, k);
        },
      },
      ruffle: {
        dur: 1.0,
        run: (c) => {
          const k = env(c.u, 0, 0.15, 0.6, 1.0);
          c.add("ruffle", k);
          c.add("roll", Math.sin(c.u * 36) * 0.03 * k);
          c.face("lidTop", 0.6, k);
        },
      },
      tilt: {
        dur: 1.4,
        run: (c) => {
          const k = env(c.u, 0, 0.2, 0.9, 1.3);
          c.add("headRoll", -0.3 * k);
          c.face("big", 1.08, k);
          c.face("browAsym", -0.6, k);
        },
      },
    };
  }
}
