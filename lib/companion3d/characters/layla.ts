// lib/companion3d/characters/layla.ts
// Layla (ليلى) — the moon moth, fed by 🤝, built after the character sheet:
// an owl-like moth made of leaves — leaf antennae, a body of layered pointed
// leaves that ends in a skirt of long leaves, a glowing crescent on the
// forehead, big lashed violet eyes, four translucent leaf wings with moon
// symbols and star dots. Stage 1 is the moon larva. Signature: "charmant".

import * as THREE from "three";
import { CompanionRig, type ActionDef, type Theme } from "../rig";
import {
  Mouth, TaperTube, Outliner, shadedSphere, decalOnSphere, ellipseShape, heartGeometry, crescentShape,
  env, smooth, easeOutBack, SHAPE, TAU, clamp, lerp,
} from "../kit";
import { ShaderEye, cardGeometry, Merger, cardMatrix, ellipsoidAt, plumage, type CardOpts } from "../kit2";

const P = {
  ink: "#2E1065", deep: "#4C1D95", violet: "#6D28D9", purple: "#7C3AED", mid: "#9B7BF0",
  lav: "#B9A2F7", light: "#D2C3FB", pale: "#E9DFFF", white: "#F6F1FF",
  moon: "#F4EEFF", blush: "#F9A8D4", heart: "#F472B6",
  outline: "#250C55",
};

const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

interface Heart {
  mesh: THREE.Mesh;
  age: number;
  life: number;
  vel: THREE.Vector3;
  spin: number;
  size: number;
}

export class Layla extends CompanionRig {
  readonly kind = "layla" as const;
  readonly signature = "charm";
  readonly theme: Theme = { glow: "#C4B5FD", spark: "#F4EEFF", rim: "#DDD6FE", shadow: "#0d0520" };

  private larva: boolean;
  private m: number;
  private bodyG = new THREE.Group();
  private headG = new THREE.Group();
  private eyes: ShaderEye[] = [];
  private eyeAnchors: THREE.Object3D[] = [];
  private mouth!: Mouth;
  private blushMat!: THREE.MeshBasicMaterial;
  private wings: { pivot: THREE.Group; side: 1 | -1; hind: boolean }[] = [];
  private antennae: { pivot: THREE.Group; side: 1 | -1 }[] = [];
  private skirt?: THREE.Mesh;
  private larvaTube?: TaperTube;
  private larvaPts = [0, 1, 2, 3, 4].map(() => new THREE.Vector3());
  private hearts: Heart[] = [];
  private heartGeo = heartGeometry(0.13, 0.05);
  private heartMat: THREE.MeshStandardMaterial;
  private glowMats: THREE.MeshStandardMaterial[] = [];
  private leafMat: THREE.MeshStandardMaterial;
  private wingMat: THREE.MeshStandardMaterial;
  private ol: Outliner;
  private headR: [number, number, number];
  private bodyY = 0.78;

  constructor(stage: number) {
    super(stage);
    this.larva = stage === 1;
    this.m = stage <= 2 ? 0.45 : 1;
    this.ol = new Outliner(this.mats, P.outline, 0.013);
    this.heartMat = this.mats.skin(P.heart, { rough: 0.3, emissive: "#EC4899", emissiveIntensity: 0.35 });
    this.leafMat = this.mats.skin(0xffffff, { vc: true, rough: 0.7, side: THREE.DoubleSide, emissive: P.purple, emissiveIntensity: 0.06 });
    this.wingMat = this.mats.skin(0xffffff, {
      vc: true, rough: 0.45, side: THREE.DoubleSide, transparent: true, opacity: 0.9,
      emissive: P.violet, emissiveIntensity: 0.16 + Math.max(0, stage - 3) * 0.08,
    });
    this.disposables.push(this.heartGeo);
    this.headR = this.larva ? [0.36, 0.34, 0.33] : stage === 2 ? [0.44, 0.42, 0.4] : [0.38, 0.36, 0.34];
    this.build();
    this.base = { ...this.base, lidTop: 0.06, mouthSmile: 0.7, mouthOpen: 0.02, blush: 0.4, browY: 0.1 };
    this.fidgets = this.larva ? ["wiggle", "shy"] : ["flutter", "shy", "twirl"];
    this.finish({ flap: 0, flapFast: 0, breathe: 0, wiggle: 0, antenna: 0 });
  }

  private card(o: Partial<CardOpts> & { len: number; width: number }) {
    const g = cardGeometry({ profile: "leaf", fold: 0.28, base: P.violet, mid: P.mid, tip: P.light, rib: P.pale, ribW: 0.12, rim: P.deep, rimW: 0.14, segL: 8, segW: 2, ...o });
    this.disposables.push(g);
    return g;
  }

  // ── build ──────────────────────────────────────────────────────────────
  private build() {
    const { mats, ol, stage, m } = this;
    const coreMat = mats.skin(0xffffff, { vc: true, rough: 0.6, emissive: P.purple, emissiveIntensity: 0.05 });
    this.root.add(this.bodyG);
    const [hx, hy, hz] = this.headR;

    if (this.larva) {
      // moon larva: glossy segmented body with little leaf tufts on its back
      const glossy = mats.skin(0xffffff, { vc: true, rough: 0.32, emissive: P.purple, emissiveIntensity: 0.08 });
      this.larvaTube = new TaperTube(26, 12, (t) => (0.1 + 0.15 * t) * (1 + 0.12 * Math.cos(t * Math.PI * 9)) + 0.01, glossy);
      this.layLarva(0, 0);
      this.larvaTube.paintAlong([[0, P.deep], [0.6, P.purple], [1, P.mid]]);
      ol.add(this.larvaTube.mesh, { scale: 1, t: 0.013 });
      this.bodyG.add(this.larvaTube.mesh);
      this.disposables.push(this.larvaTube);
      const tm = new Merger();
      const tuft = this.card({ len: 0.16, width: 0.1, base: P.purple, mid: P.lav, tip: P.pale });
      for (const [x, y, z] of [[0.46, 0.2, -0.27], [0.3, 0.24, -0.14], [0.14, 0.27, -0.03]] as [number, number, number][]) {
        for (const s of [1, -1]) tm.add(tuft, cardMatrix(v3(x, y, z + s * 0.04), v3(0, 0.3, 1).normalize(), v3(0.3, 1, s * 0.6), 1, 0, 0));
      }
      this.bodyG.add(new THREE.Mesh(tm.build(), this.leafMat));
      this.headG.position.set(-0.12, 0.6, 0.28);
    } else {
      // body core + layered leaves
      const bodyC = v3(0, lerp(0.62, 0.78, m), 0);
      this.bodyY = bodyC.y;
      const bR = [lerp(0.4, 0.33, m), lerp(0.42, 0.5, m), lerp(0.38, 0.3, m)];
      const core = new THREE.Mesh(shadedSphere(P.deep, P.purple, P.mid), coreMat);
      core.scale.set(bR[0], bR[1], bR[2]);
      core.position.copy(bodyC);
      this.bodyG.add(core);
      const lm = new Merger();
      const centre = this.card({ len: 0.26, width: 0.2, base: P.mid, mid: P.light, tip: P.pale, rim: P.purple });
      const side = this.card({ len: 0.28, width: 0.2, base: P.deep, mid: P.violet, tip: P.lav, rim: P.ink });
      plumage(lm, (row, az) => (Math.abs(az) < 0.32 + row * 0.04 ? centre : side), {
        rx: bR[0] * 1.03, ry: bR[1] * 1.03, rz: bR[2] * 1.03, center: bodyC,
        elTop: 0.95, elBottom: -0.55, rows: 5, azFrom: -1.6, azTo: 1.6, perRow: (r) => 6 + (r % 2), tilt: 0.12, seed: 21, scale: (r) => 0.9 + r * 0.07,
      });
      plumage(lm, side, { rx: bR[0] * 1.03, ry: bR[1] * 1.03, rz: bR[2] * 1.03, center: bodyC, elTop: 0.8, elBottom: -0.5, rows: 3, azFrom: 1.6, azTo: TAU - 1.6, perRow: () => 5, tilt: 0.1, seed: 22, scale: () => 1.1 });
      this.bodyG.add(new THREE.Mesh(lm.build(), this.leafMat));
      // skirt: long leaves hanging down from the body
      const sm = new Merger();
      const n = stage === 2 ? 5 : 7;
      const long = this.card({ len: lerp(0.36, 0.62, m), width: 0.22, base: P.violet, mid: P.mid, tip: P.lav, rim: P.ink, bend: -0.2 });
      for (let i = 0; i < n; i++) {
        const f = i / (n - 1) * 2 - 1;
        const az = f * 1.1;
        const root = v3(Math.sin(az) * bR[0] * 0.75, bodyC.y - bR[1] * 0.72, Math.cos(az) * bR[2] * 0.75);
        sm.add(long, cardMatrix(root, v3(Math.sin(az), 0, Math.cos(az)), v3(Math.sin(az) * 0.35, -1, 0.05), 1 - Math.abs(f) * 0.22, 0, 0.05));
      }
      for (let i = 0; i < n - 2; i++) {
        const f = (i / (n - 3)) * 2 - 1;
        const az = Math.PI + f * 0.9;
        const root = v3(Math.sin(az) * bR[0] * 0.7, bodyC.y - bR[1] * 0.65, Math.cos(az) * bR[2] * 0.7);
        sm.add(long, cardMatrix(root, v3(Math.sin(az), 0, Math.cos(az)), v3(Math.sin(az) * 0.3, -1, -0.1), 0.9, 0, 0.05));
      }
      this.skirt = new THREE.Mesh(sm.build(), this.leafMat);
      this.bodyG.add(this.skirt);
      this.headG.position.set(0, bodyC.y + bR[1] * 1.08, 0.04);
    }
    this.bodyG.add(this.headG);

    // ── head ──
    const head = new THREE.Mesh(shadedSphere(P.violet, P.mid, P.light, { w: 40, h: 30, top: 0.45, front: 0.45 }), coreMat);
    head.scale.set(hx, hy, hz);
    ol.add(head);
    this.headG.add(head);
    const hm = new Merger();
    const tuftC = this.card({ len: 0.2, width: 0.16, base: P.mid, mid: P.lav, tip: P.pale, rim: P.violet });
    const tuftD = this.card({ len: 0.22, width: 0.17, base: P.violet, mid: P.mid, tip: P.light, rim: P.deep });
    // ruff below the face
    plumage(hm, tuftC, { rx: hx, ry: hy, rz: hz, center: v3(0, 0, 0), elTop: -0.45, elBottom: -0.85, rows: 2, azFrom: -2.4, azTo: 2.4, perRow: () => 9, tilt: 0.25, seed: 31 });
    // cheek tufts sweeping out and down
    for (const s of [1, -1] as const) {
      for (let i = 0; i < 3; i++) {
        const { p, n } = ellipsoidAt(hx, hy, hz, s * (1.0 + i * 0.18), -0.05 - i * 0.18);
        hm.add(i % 2 ? tuftD : tuftC, cardMatrix(p.addScaledVector(n, 0.01), n.clone().add(v3(0, 0, 0.5)).normalize(), v3(s, -0.5 - i * 0.2, -0.3), 0.8 - i * 0.1, 0, 0.18));
      }
    }
    // little tufts on top + back of the head
    plumage(hm, tuftD, { rx: hx, ry: hy, rz: hz, center: v3(0, 0, 0), elTop: 0.35, elBottom: -0.3, rows: 3, azFrom: 1.7, azTo: TAU - 1.7, perRow: () => 6, tilt: 0.15, seed: 33 });
    for (const s of [1, -1, 0] as const) {
      const { p, n } = ellipsoidAt(hx, hy, hz, s * 0.32, 0.95);
      hm.add(tuftC, cardMatrix(p, n.clone().add(v3(0, 0, 0.8)).normalize(), v3(s * 0.35, 1, 0), 0.8, 0, 0.1));
    }
    this.headG.add(new THREE.Mesh(hm.build(), this.leafMat));

    // ── eyes: big, violet, lashed ──
    const eyeR = this.larva ? 0.15 : stage === 2 ? 0.18 : 0.165;
    const eAz = this.larva ? 0.36 : 0.4, eEl = 0.04;
    for (const s of [1, -1] as const) {
      const { p, n } = ellipsoidAt(hx, hy, hz, eAz * s, eEl);
      const eye = new ShaderEye(mats, {
        r: eyeR, up: 0.78, low: 0.66, outer: 0.1, inner: 0.0,
        sclera: "#FBF8FF", irisOuter: "#3B0E8C", irisInner: "#A78BFA", pupil: "#12052A", lash: "#1E0846", lowerLine: "#6D4FC4",
        iris: 0.74, pupilR: 0.4, lashW: 0.15, wing: 0.3, lashes: 2, curve: 0.3, glow: P.light,
      }, s);
      eye.group.position.copy(p).addScaledVector(n, 0.004);
      eye.group.quaternion.setFromUnitVectors(v3(0, 0, 1), n.clone().add(v3(0, 0, 1.2)).normalize());
      this.headG.add(eye.group);
      this.eyes.push(eye);
      const anchor = new THREE.Object3D();
      anchor.position.copy(p).addScaledVector(n, 0.03);
      this.headG.add(anchor);
      this.eyeAnchors.push(anchor);
    }
    // tiny pointed "beak" between the eyes, small smile below it
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.09, 8), mats.skin(P.deep, { rough: 0.4 }));
    const bp = ellipsoidAt(hx, hy, hz, 0, -0.18);
    beak.position.copy(bp.p).addScaledVector(bp.n, 0.02);
    beak.rotation.x = Math.PI + 0.45;
    this.headG.add(beak);
    this.mouth = new Mouth(mats, { x: 0, y: -0.52, halfW: 0.18, sy: hx / hy, depth: 0.28, line: 0.045, cavity: "#3B1150", tongue: P.blush, teeth: false });
    head.add(this.mouth.group);
    this.blushMat = mats.basic(P.blush, { transparent: true, opacity: 0.4, offset: 1 });
    for (const s of [1, -1] as const) head.add(new THREE.Mesh(decalOnSphere(ellipseShape(1, 1), 0.62 * s, -0.3, 0.09 / hx, 0.05 / hy, 0.006), this.blushMat));

    // ── forehead crescent + dot ──
    {
      const moonMat = mats.skin(P.moon, { rough: 0.3, emissive: P.pale, emissiveIntensity: 0.8 });
      this.glowMats.push(moonMat);
      const fp = ellipsoidAt(hx, hy, hz, 0, 0.42);
      const cres = new THREE.Mesh(new THREE.ExtrudeGeometry(crescentShape(0.075), { depth: 0.012, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.005, bevelSegments: 2 }), moonMat);
      cres.position.copy(fp.p).addScaledVector(fp.n, 0.006);
      cres.lookAt(cres.position.clone().add(fp.n));
      cres.rotateZ(-Math.PI / 2); // opening upward like the sheet
      this.headG.add(cres);
      const dot = new THREE.Mesh(new THREE.SphereGeometry(0.018, 10, 8), moonMat);
      const dp = ellipsoidAt(hx, hy, hz, 0, 0.66);
      dot.position.copy(dp.p).addScaledVector(dp.n, 0.008);
      this.headG.add(dot);
    }

    // ── leaf antennae ──
    {
      const len = this.larva ? 0.3 : stage === 2 ? 0.42 : 0.56;
      const leaf = this.card({ len, width: len * 0.42, base: P.mid, mid: P.lav, tip: P.light, rib: P.white, ribW: 0.1, rim: P.violet, rimW: 0.12, fold: 0.22, bend: 0.25, segL: 10 });
      for (const s of [1, -1] as const) {
        const pivot = new THREE.Group();
        const { p } = ellipsoidAt(hx, hy, hz, s * 0.3, 0.85);
        pivot.position.copy(p);
        const mesh = new THREE.Mesh(leaf, this.leafMat);
        // stand up, face forward, lean outward
        mesh.rotation.set(-0.15, 0, -s * 0.42);
        pivot.add(mesh);
        // little curled stalk
        const stalk = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.012, 6, 12, Math.PI * 1.3), mats.skin(P.violet, { rough: 0.5 }));
        stalk.rotation.set(0, Math.PI / 2, 0);
        stalk.position.set(0, -0.01, 0);
        pivot.add(stalk);
        this.headG.add(pivot);
        this.antennae.push({ pivot, side: s });
      }
    }

    // ── wings: four translucent leaves with moon symbols ──
    if (!this.larva) {
      const size = stage === 2 ? 0.7 : stage === 3 ? 1.22 : stage === 4 ? 1.36 : 1.5;
      const moonMat = mats.skin("#FFFFFF", { rough: 0.3, emissive: "#F3ECFF", emissiveIntensity: 1.2, side: THREE.DoubleSide });
      this.glowMats.push(moonMat);
      const fore = this.wingCard(size, 0.56);
      const hind = this.wingCard(size * 0.7, 0.5);
      for (const isHind of stage >= 3 ? [false, true] : [false]) {
        for (const s of [1, -1] as const) {
          const wing = new THREE.Mesh(isHind ? hind : fore, this.wingMat);
          const L = isHind ? size * 0.7 : size;
          // symbols: crescent on the forewing, full moon on the hindwing, star dots on both
          const sym = isHind
            ? new THREE.Mesh(new THREE.CircleGeometry(0.06 * L, 20), moonMat)
            : new THREE.Mesh(new THREE.ShapeGeometry(crescentShape(0.115 * L), 16), moonMat);
          sym.position.set(0, L * (isHind ? 0.5 : 0.58), 0.012);
          if (!isHind) sym.rotation.z = Math.PI / 2 + 0.3;
          wing.add(sym);
          const symB = sym.clone();
          symB.position.z = -0.012;
          wing.add(symB);
          const dots = stage === 5 ? 6 : 3;
          for (let i = 0; i < dots; i++) {
            const d = new THREE.Mesh(new THREE.CircleGeometry(0.012 * L * (i === 0 ? 1.4 : 1), 10), moonMat);
            d.position.set((i % 2 ? 0.08 : -0.06) * L, L * (0.3 + i * 0.1), 0.012);
            wing.add(d);
          }
          const pivot = new THREE.Group();
          pivot.position.set(s * 0.1, (isHind ? -0.12 : 0.02) + this.bodyY + 0.15, -0.2);
          pivot.rotation.order = "YXZ";
          pivot.add(wing);
          // base angle: forewings up and out, hindwings down and out
          wing.rotation.set(0, 0, isHind ? -s * 2.2 : -s * 0.75);
          this.bodyG.add(pivot);
          this.wings.push({ pivot, side: s, hind: isHind });
        }
      }
    }

    // stage 5 tiara crescent
    if (stage === 5) {
      const silver = mats.skin("#EDE7FF", { rough: 0.2, metal: 0.7 });
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.016, 8, 32, Math.PI), silver);
      band.position.set(0, hy * 0.62, 0.08);
      band.rotation.x = -0.45;
      this.headG.add(band);
    }

    // heart pool (world-space fx)
    for (let i = 0; i < 8; i++) {
      const mh = new THREE.Mesh(this.heartGeo, this.heartMat);
      mh.visible = false;
      this.fx.add(mh);
      this.hearts.push({ mesh: mh, age: 1, life: 1, vel: new THREE.Vector3(), spin: 0, size: 1 });
    }
  }

  /** Leaf wing: violet root, lighter tip, pale rim and vein. */
  private wingCard(len: number, w: number) {
    return this.card({
      len, width: len * w, profile: "leaf", fold: 0.06, segL: 12, segW: 4,
      base: P.violet, mid: P.purple, tip: P.mid, rib: P.lav, ribW: 0.06, rim: P.light, rimW: 0.1,
    });
  }

  private layLarva(t: number, wig: number) {
    const Pp = this.larvaPts;
    const w = Math.sin(t * 2.4) * 0.03 + wig * Math.sin(t * 14) * 0.05;
    Pp[0].set(0.56, 0.11 + Math.max(0, w), -0.32);
    Pp[1].set(0.34, 0.13 + Math.max(0, -w) * 1.5, -0.16 + Math.sin(t * 1.3) * 0.03);
    Pp[2].set(0.1, 0.15 + Math.max(0, w), -0.0);
    Pp[3].set(-0.06, 0.27, 0.14);
    Pp[4].set(-0.11, 0.46, 0.24);
    this.larvaTube!.update(Pp);
  }

  // ── life ───────────────────────────────────────────────────────────────
  protected idle(t: number) {
    const p = this.pose;
    if (this.larva) {
      p.headRoll += Math.sin(t * 1.4) * 0.08;
      p.headPitch += Math.sin(t * 2.4) * 0.04;
    } else {
      p.y += Math.sin(t * Math.PI * 2 / 3) * 0.03 + 0.05;
      p.roll += Math.sin(t * Math.PI * 2 / 3 + 0.5) * 0.03;
      p.headRoll += Math.sin(t * 1.2) * 0.06;
      p.flap += Math.sin(t * 2.2) * 0.5 + 0.5;
    }
    p.breathe += Math.sin(t * 2.3);
  }

  protected apply(t: number) {
    const p = this.pose, e = this.e;
    this.bodyG.rotation.set(p.lean, 0, p.roll);
    this.headG.rotation.set(p.headPitch - e.lookY * 0.14, p.headYaw + e.lookX * 0.3, p.headRoll);
    for (const eye of this.eyes) eye.set(this.eyeLook(eye.side));
    this.mouth.set({ open: e.mouthOpen, smile: e.mouthSmile, smirk: e.mouthSmirk, width: e.mouthWidth });
    this.blushMat.opacity = clamp(e.blush, 0, 1) * 0.6;
    if (this.larvaTube) this.layLarva(t, p.wiggle);
    if (this.skirt) this.skirt.rotation.set(Math.sin(t * 1.7) * 0.03, 0, Math.sin(t * 1.3) * 0.02);
    for (const a of this.antennae) {
      const sway = Math.sin(t * 2 + a.side) * 0.05 + p.antenna * 0.15 * Math.sin(t * 9);
      a.pivot.rotation.set(sway * 0.5, 0, a.side * sway);
    }
    const fast = clamp(p.flapFast, 0, 1);
    for (const w of this.wings) {
      const slow = p.flap * 0.22;
      const quick = (Math.sin(t * 30) * 0.5 + 0.5) * 0.8 * fast;
      const open = 0.15 + lerp(slow, quick, fast);
      // hinge around the body axis: wings sweep back as they fold
      w.pivot.rotation.set(0, -w.side * open, 0);
    }
    for (const mm of this.glowMats) mm.emissiveIntensity = 0.7 + Math.sin(t * 1.8) * 0.2 + e.glow * 0.6;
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
    if (this.stage >= 4 && Math.floor(t * 3) !== Math.floor((t - dt) * 3)) {
      const a = this.rand() * TAU;
      this.glowFx.emit({ at: v3(Math.cos(a) * 1.0, 0.5 + this.rand() * 1.3, Math.sin(a) * 0.3 - 0.2), life: 1.2, size: 0.12, sizeEnd: 0.0, color: "#FFFFFF", colorEnd: P.moon, shape: SHAPE.star });
    }
  }

  // ── actions ────────────────────────────────────────────────────────────
  protected charActions(): Record<string, ActionDef> {
    return {
      charm: {
        dur: 3.3,
        run: (c) => {
          const u = c.u;
          const k = env(u, 0.0, 0.35, 2.5, 3.2);
          c.add("headRoll", 0.26 * k);
          c.add("headPitch", 0.06 * k);
          c.add("roll", Math.sin(u * 4) * 0.05 * k);
          c.add("y", 0.06 * env(u, 0.8, 1.2, 2.2, 2.8));
          c.face("blush", 1, k);
          c.face("mouthSmile", 1, k);
          c.face("mouthOpen", 0.1, k);
          c.face("lookX", 0, k);
          c.face("lookY", 0.05, k);
          // lash flutter, then the wink
          const flutter = env(u, 0.12, 0.16, 0.36, 0.4) * (Math.sin(u * 60) * 0.5 + 0.5);
          c.face("lidTop", 0.75 * flutter, flutter > 0 ? 1 : 0);
          const wink = env(u, 0.5, 0.62, 0.95, 1.1);
          c.face("winkL", 1, wink);
          c.face("mouthSmirk", 0.45, wink);
          c.add("flapFast", env(u, 0.85, 1.0, 2.0, 2.4));
          c.add("antenna", env(u, 0.6, 0.8, 2.2, 2.6));
          c.add("wiggle", env(u, 0.85, 1.0, 2.0, 2.4));
          if (c.at(0.64)) {
            const at = this.world(this.eyeAnchors[1]).add(v3(0.05, 0.06, 0.05));
            this.glowFx.emit({ at, size: 0.42, sizeEnd: 0.05, life: 0.55, color: "#FFFFFF", colorEnd: P.moon, shape: SHAPE.star });
            this.glowFx.emit({ at, size: 0.5, sizeEnd: 0.2, life: 0.35, color: P.light, alpha: 0.6 });
          }
          if (c.every(0.15, 0.8, 1.7)) {
            const side = Math.floor(u / 0.15) % 2 === 0 ? 1 : -1;
            const from = this.world(this.headG, v3(side * 0.36, 0.24, 0.12));
            this.spawnHeart(from, v3(side * (0.35 + this.rand() * 0.5), 0.95 + this.rand() * 0.4, 0.2), 0.75 + this.rand() * 0.4);
          }
        },
      },
      flutter: {
        dur: 1.3,
        run: (c) => {
          const k = env(c.u, 0, 0.15, 0.9, 1.3);
          c.add("flapFast", k);
          c.add("y", 0.05 * k);
        },
      },
      shy: {
        dur: 1.6,
        run: (c) => {
          const k = env(c.u, 0, 0.25, 1.1, 1.6);
          c.face("blush", 1, k);
          c.face("lookX", -0.7, k);
          c.face("lookY", -0.4, k);
          c.face("lidTop", 0.35, k);
          c.add("headRoll", -0.15 * k);
          c.add("headPitch", 0.1 * k);
        },
      },
      twirl: {
        dur: 1.6,
        run: (c) => {
          c.add("spinY", TAU * smooth(0.1, 1.3, c.u));
          c.add("flapFast", env(c.u, 0, 0.2, 1.1, 1.5));
          c.face("happy", 1, env(c.u, 0.1, 0.3, 1.1, 1.5));
        },
      },
      wiggle: {
        dur: 1.5,
        run: (c) => {
          const k = env(c.u, 0, 0.2, 1.1, 1.5);
          c.add("wiggle", k);
          c.face("happy", 1, k);
          c.face("mouthOpen", 0.3, k);
        },
      },
    };
  }
}
