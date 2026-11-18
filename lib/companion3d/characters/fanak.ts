// lib/companion3d/characters/fanak.ts
// Fanak (الفنك) — the cheeky fennec fox, fed by 😈. Signature: "böse
// angucken" — ears flatten, eyes narrow into a lime glare, smirk with a
// fang, slow lean towards the player, fox-fire flares … then a wink and a
// grin ("just kidding"). Trickster, never scary.

import * as THREE from "three";
import { CompanionRig, type ActionDef, type Theme } from "../rig";
import { ShaderEye, cardGeometry, Merger, cardMatrix, ellipsoidAt, plumage } from "../kit2";
import {
  Mouth, Flame, FIRE, TaperTube, Outliner, shadedSphere, paint, ramp,
  onEllipsoid, faceAlong, decalOnSphere, ellipseShape, env, smooth, SHAPE, TAU, clamp, clothGeometry,
} from "../kit";

const C = {
  furDark: "#86103F", fur: "#B8195C", furLight: "#E0367D",
  cream: "#FCE3EE", creamShade: "#E7B3CA",
  innerEar: "#F8B4CF",
  nose: "#33081F",
  brow: "#5E0C33",
  outline: "#33061D",
  lime: "#A3E635", limeLight: "#D9F99D", limeDark: "#4D7C0F",
  plum: "#4A044E", plumDeep: "#24022A",
  hornBase: "#C4B5FD", hornTip: "#5B21B6",
  blush: "#FB7185",
};

const HEAD = { rx: 0.62, ry: 0.53, rz: 0.52 };

export class Fanak extends CompanionRig {
  readonly kind = "fanak" as const;
  readonly signature = "glare";
  readonly theme: Theme = { glow: "#A3E635", spark: "#D9F99D", rim: "#F5A3E0", shadow: "#16040f" };

  private bodyG = new THREE.Group();
  private chest!: THREE.Mesh;
  private neck = new THREE.Group();
  private headG = new THREE.Group();
  private headMesh: THREE.Mesh | null = null;
  override outfitAnchor() {
    return this.headMesh ? { node: this.headG, shape: this.headMesh } : null;
  }
  private eyes: ShaderEye[] = [];
  private brows: { pivot: THREE.Object3D; mesh: THREE.Mesh; side: 1 | -1 }[] = [];
  private mouth!: Mouth;
  private blushMat!: THREE.MeshBasicMaterial;
  private ears: { pivot: THREE.Group; side: 1 | -1 }[] = [];
  private tail!: TaperTube;
  private tailPts = [0, 1, 2, 3, 4].map(() => new THREE.Vector3());
  private tailFlame?: Flame;
  private pawFlames: { f: Flame; anchor: THREE.Object3D }[] = [];
  private diamondMat?: THREE.MeshStandardMaterial;
  private cape?: THREE.Group;
  private eyeAnchors: THREE.Object3D[] = [];
  private ol: Outliner;

  constructor(stage: number) {
    super(stage);
    this.ol = new Outliner(this.mats, C.outline, 0.017);
    this.build();
    this.base = stage === 1
      ? { ...this.base, lidTop: 0.1, mouthSmile: 0.75, mouthSmirk: 0.35, mouthOpen: 0.05, blush: 0.55, browY: 0.12 }
      : { ...this.base, lidTop: 0.33, lidBottom: 0.12, lidTilt: 0.1, mouthSmile: 0.5, mouthSmirk: 0.85, mouthOpen: 0.03, browTilt: 0.28, browAsym: 0.4, blush: 0.45, pupil: 0.92 };
    this.fidgets = ["earFlick", "tailSwish", "snicker"];
    this.finish({ earL: 0, earR: 0, earBack: 0, tailSwish: 0, tailFire: 0, breathe: 0 });
  }

  // ── build ──────────────────────────────────────────────────────────────
  private build() {
    const { mats, ol, stage } = this;
    const fur = mats.skin(0xffffff, { vc: true, rough: 0.66 });
    const cream = mats.skin(0xffffff, { vc: true, rough: 0.7 });
    this.root.add(this.bodyG);

    // body (sitting)
    const body = new THREE.Mesh(shadedSphere(C.furDark, C.fur, C.furLight, { front: 0.3 }), fur);
    body.scale.set(0.46, 0.48, 0.42);
    body.position.set(0, 0.49, 0);
    ol.add(body);
    this.bodyG.add(body);

    const chestGeo = shadedSphere(C.creamShade, C.cream, "#FFF6FA", { top: 0.4, front: 0.6 });
    this.chest = new THREE.Mesh(chestGeo, cream);
    this.chest.scale.set(0.24, 0.29, 0.13);
    this.chest.position.set(0, 0.52, 0.33);
    this.bodyG.add(this.chest);

    for (const s of [1, -1] as const) {
      const haunch = new THREE.Mesh(shadedSphere(C.furDark, C.fur, C.furLight), fur);
      haunch.scale.set(0.19, 0.16, 0.25);
      haunch.position.set(0.29 * s, 0.16, 0.06);
      ol.add(haunch);
      const foot = new THREE.Mesh(shadedSphere(C.furDark, C.fur, C.furLight), fur);
      foot.scale.set(0.11, 0.065, 0.16);
      foot.position.set(0.31 * s, 0.055, 0.26);
      ol.add(foot);
      const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.2, 6, 14), fur);
      paint(leg.geometry, () => new THREE.Color(C.fur));
      leg.position.set(0.14 * s, 0.21, 0.29);
      ol.add(leg, { scale: 1 });
      const paw = new THREE.Mesh(shadedSphere(C.creamShade, C.cream, "#FFF6FA"), cream);
      paw.scale.set(0.09, 0.065, 0.105);
      paw.position.set(0.14 * s, 0.06, 0.34);
      ol.add(paw);
      this.bodyG.add(haunch, foot, leg, paw);
      if (stage >= 5) {
        for (const at of [paw, foot]) {
          const anchor = new THREE.Object3D();
          anchor.position.copy(at.position).add(new THREE.Vector3(0, 0.05, 0));
          this.bodyG.add(anchor);
          const f = new Flame(mats, FIRE.lime, at === paw ? 0.17 : 0.14, 0.13, s * 3 + (at === paw ? 1 : 2));
          f.group.userData.noBounds = true;
          anchor.add(f.group);
          this.pawFlames.push({ f, anchor });
        }
      }
    }

    // neck + head
    this.neck.position.set(0, 0.9, 0.02);
    this.bodyG.add(this.neck);
    this.headG.position.set(0, 0.38, 0.04);
    this.neck.add(this.headG);
    const head = new THREE.Mesh(shadedSphere(C.furDark, C.fur, C.furLight, { top: 0.7, front: 0.25, w: 44, h: 32 }), fur);
    head.scale.set(HEAD.rx, HEAD.ry, HEAD.rz);
    ol.add(head);
    this.headG.add(head);
    this.headMesh = head;

    // snout / cream lower face
    const mask = new THREE.Mesh(shadedSphere(C.creamShade, C.cream, "#FFFFFF", { top: 0.3, front: 0.7 }), cream);
    mask.scale.set(0.37, 0.25, 0.33);
    mask.position.set(0, -0.15, 0.27);
    this.headG.add(mask);
    const nose = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), mats.skin(C.nose, { rough: 0.22 }));
    nose.scale.set(0.066, 0.046, 0.05);
    nose.position.set(0, -0.058, 0.596);
    this.headG.add(nose);
    this.mouth = new Mouth(mats, { x: 0, y: -0.28, halfW: 0.42, sy: 0.37 / 0.25, depth: 0.36, line: 0.42 * 0.2, fang: true, cavity: "#3A0718", tongue: "#F472B6" });
    mask.add(this.mouth.group);

    // fur tufts: cheeks fanning out, a crown of spiky fur, chest fluff
    {
      const furCard = mats.skin(0xffffff, { vc: true, rough: 0.7, side: THREE.DoubleSide });
      const tm = new Merger();
      const cheekCard = cardGeometry({ len: 0.24, width: 0.13, profile: "blade", fold: 0.3, base: C.fur, mid: C.furLight, tip: C.furLight, rim: C.furDark, rimW: 0.2 });
      const creamCard = cardGeometry({ len: 0.2, width: 0.13, profile: "blade", fold: 0.3, base: C.cream, mid: C.cream, tip: "#FFFFFF", rim: C.creamShade, rimW: 0.25 });
      this.disposables.push(cheekCard, creamCard);
      for (const s of [1, -1] as const) {
        for (let i = 0; i < 3; i++) {
          const { p, n } = ellipsoidAt(HEAD.rx, HEAD.ry, HEAD.rz, s * (1.25 + i * 0.12), -0.15 - i * 0.16);
          tm.add(i === 2 ? creamCard : cheekCard, cardMatrix(p.addScaledVector(n, 0.005), n.clone().add(new THREE.Vector3(0, 0, 0.4)).normalize(), new THREE.Vector3(s, -0.35 - i * 0.25, -0.1), 1.05 - i * 0.08, 0, 0.35));
        }
      }
      plumage(tm, cheekCard, { rx: HEAD.rx, ry: HEAD.ry, rz: HEAD.rz, center: new THREE.Vector3(0, 0, 0), elTop: 1.05, elBottom: 0.7, rows: 2, azFrom: -0.7, azTo: 0.7, perRow: (r) => 4 - r, tilt: 0.3, seed: 41, dirBias: new THREE.Vector3(0, 2.4, -0.5), scale: () => 0.75 });
      this.headG.add(new THREE.Mesh(tm.build(), furCard));
      const cm = new Merger();
      plumage(cm, creamCard, { rx: 0.24, ry: 0.29, rz: 0.13, center: new THREE.Vector3(0, 0.52, 0.33), elTop: 0.9, elBottom: 0.1, rows: 2, azFrom: -0.7, azTo: 0.7, perRow: () => 4, tilt: 0.2, seed: 43, scale: () => 0.9 });
      this.bodyG.add(new THREE.Mesh(cm.build(), furCard));
    }

    // eyes + brows + blush
    for (const s of [1, -1] as const) {
      const { p, n } = onEllipsoid(HEAD.rx, HEAD.ry, HEAD.rz, 0.215 * s, 0.065);
      const fwd = n.clone().add(new THREE.Vector3(0, 0, 1.3)).normalize();
      const eye = new ShaderEye(mats, {
        r: 0.145, up: 0.66, low: 0.5, outer: 0.2, inner: -0.02,
        sclera: "#FFF6FA", irisOuter: "#3F6212", irisInner: "#C6F36B", pupil: "#14060F", lash: "#2A0618", lowerLine: "#8A1A4A",
        iris: 0.66, pupilR: 0.5, slit: true, lashW: 0.17, wing: 0.3, curve: 0.3, glow: C.lime,
      }, s);
      eye.group.position.copy(p).addScaledVector(n, 0.004);
      faceAlong(eye.group, fwd);
      this.headG.add(eye.group);
      this.eyes.push(eye);
      const anchor = new THREE.Object3D();
      anchor.position.copy(p).addScaledVector(n, 0.02);
      this.headG.add(anchor);
      this.eyeAnchors.push(anchor);

      const b = onEllipsoid(HEAD.rx, HEAD.ry, HEAD.rz, 0.225 * s, 0.255);
      const pivot = new THREE.Object3D();
      pivot.position.copy(b.p).addScaledVector(b.n, 0.005);
      faceAlong(pivot, b.n.clone().add(new THREE.Vector3(0, 0, 0.6)).normalize());
      const browGeo = new THREE.CapsuleGeometry(0.032, 0.13, 4, 8);
      browGeo.rotateZ(Math.PI / 2);
      const brow = new THREE.Mesh(browGeo, mats.skin(C.brow, { rough: 0.5 }));
      brow.scale.set(1, 1, 0.55);
      pivot.add(brow);
      this.headG.add(pivot);
      this.brows.push({ pivot, mesh: brow, side: s });
    }
    this.blushMat = mats.basic(C.blush, { transparent: true, opacity: 0.4, offset: 1 });
    for (const s of [1, -1] as const) {
      const g = decalOnSphere(ellipseShape(1, 1), 0.62 * s, -0.22, 0.13 / HEAD.rx, 0.07 / HEAD.ry, 0.006);
      const m = new THREE.Mesh(g, this.blushMat);
      head.add(m);
    }

    // ears
    for (const s of [1, -1] as const) {
      const pivot = new THREE.Group();
      pivot.position.set(0.31 * s, 0.32, -0.03);
      const eg = new THREE.ConeGeometry(0.27, 0.88, 28, 1);
      eg.translate(0, 0.44, 0);
      const r = ramp([[0, C.fur], [0.75, C.fur], [1, C.furDark]]);
      paint(eg, (p) => r(p.y / 0.88));
      const ear = new THREE.Mesh(eg, fur);
      ear.scale.set(1, 1, 0.36);
      ol.add(ear, { scale: 0.7 });
      const ig = new THREE.ConeGeometry(0.175, 0.64, 24, 1);
      ig.translate(0, 0.32, 0);
      const ri = ramp([[0, "#FCD3E3"], [1, C.innerEar]]);
      paint(ig, (p) => ri(p.y / 0.64));
      const inner = new THREE.Mesh(ig, cream);
      inner.scale.set(1, 1, 0.22);
      inner.position.set(0, 0.03, 0.06);
      pivot.add(ear, inner);
      this.headG.add(pivot);
      this.ears.push({ pivot, side: s });
    }

    // horns (stage 3+)
    if (stage >= 3) {
      const k = stage === 3 ? 0.72 : stage === 4 ? 0.95 : 1.25;
      const hornMat = mats.skin(0xffffff, { vc: true, rough: 0.32 });
      for (const s of [1, -1] as const) {
        const tube = new TaperTube(16, 10, (t) => 0.058 * k * Math.pow(1 - t, 0.85) + 0.003, hornMat);
        const b = new THREE.Vector3(0.13 * s, 0.43, 0.14);
        tube.update([
          b,
          b.clone().add(new THREE.Vector3(0.04 * s * k, 0.14 * k, -0.02 * k)),
          b.clone().add(new THREE.Vector3(0.13 * s * k, 0.25 * k, -0.1 * k)),
          b.clone().add(new THREE.Vector3(0.1 * s * k, 0.38 * k, -0.2 * k)),
        ]);
        tube.paintAlong([[0, C.hornBase], [1, C.hornTip]]);
        ol.add(tube.mesh, { scale: 1, t: 0.012 });
        this.headG.add(tube.mesh);
        this.disposables.push(tube);
      }
    }

    // neckerchief (stage 3)
    if (stage === 3) {
      const lime = mats.skin(C.lime, { rough: 0.45 });
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.045, 10, 32), lime);
      ring.rotation.x = Math.PI / 2 - 0.25;
      ring.position.set(0, 0.0, 0.03);
      ol.add(ring, { scale: 1, t: 0.012 });
      const tri = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.22, 3), lime);
      tri.rotation.set(Math.PI, 0, 0);
      tri.scale.set(1, 1, 0.35);
      tri.position.set(0, -0.11, 0.27);
      ol.add(tri, { scale: 0.8, t: 0.012 });
      this.neck.add(ring, tri);
    }

    // cape + collar (stage 4+): hangs behind, peeks out at the sides,
    // dark plum with lime edges like the painted art
    if (stage >= 4) {
      this.cape = new THREE.Group();
      this.cape.position.set(0, 0.92, -0.05);
      const t0 = Math.PI * 0.53, tl = Math.PI * 0.94;
      const cg = clothGeometry(0.42, 0.95, 0.9, t0, tl, 7, 0.045, 18);
      const trim = (main: string) => {
        const g = cg.clone();
        const cm = new THREE.Color(main), cl = new THREE.Color(C.lime);
        return paint(g, (p) => (p.y < -0.84 ? cl : cm));
      };
      const outer = new THREE.Mesh(trim(C.plum), mats.skin(0xffffff, { vc: true, rough: 0.85 }));
      const inner = new THREE.Mesh(trim("#7A1F86"), mats.skin(0xffffff, { vc: true, rough: 0.75, side: THREE.BackSide }));
      this.cape.add(outer, inner);
      const collarG = clothGeometry(0.66, 0.3, 0.52, Math.PI * 0.47, Math.PI * 1.06, 6, 0.025);
      collarG.translate(0, 0.52, 0);
      const collar = new THREE.Mesh(collarG, mats.skin(C.plum, { rough: 0.8 }));
      const collarIn = new THREE.Mesh(collarG, mats.skin(C.lime, { rough: 0.5, side: THREE.BackSide, emissive: C.lime, emissiveIntensity: 0.2 }));
      collar.position.set(0, -0.04, -0.02);
      collarIn.position.copy(collar.position);
      this.cape.add(collar, collarIn);
      this.bodyG.add(this.cape);
    }

    // forehead diamond (stage 5)
    if (stage >= 5) {
      this.diamondMat = mats.skin(C.lime, { rough: 0.15, emissive: C.lime, emissiveIntensity: 0.9 });
      const d = new THREE.Mesh(new THREE.OctahedronGeometry(0.06, 0), this.diamondMat);
      d.scale.set(0.8, 1.3, 0.5);
      d.position.set(0, 0.29, 0.44);
      ol.add(d, { t: 0.01 });
      this.headG.add(d);
    }

    // tail
    const tailMat = mats.skin(0xffffff, { vc: true, rough: 0.66 });
    this.tail = new TaperTube(20, 12, (t) => 0.2 * Math.pow(Math.sin(Math.PI * (0.12 + 0.88 * t)), 0.5) * (1 - 0.3 * t) + 0.012, tailMat);
    this.layTail(0, 0);
    this.tail.paintAlong([[0, C.furDark], [0.5, C.fur], [0.82, C.furLight], [1, stage >= 2 ? C.limeLight : "#F9C6DA"]]);
    ol.add(this.tail.mesh, { scale: 1, smooth: false });
    this.bodyG.add(this.tail.mesh);
    this.disposables.push(this.tail);
    if (stage >= 2) {
      const h = [0, 0, 0.24, 0.28, 0.32, 0.46][stage];
      this.tailFlame = new Flame(mats, FIRE.lime, h, h * 0.62, 11);
      this.tailFlame.group.userData.noBounds = true;
      this.bodyG.add(this.tailFlame.group);
    }
  }

  private layTail(t: number, swish: number) {
    const P = this.tailPts;
    P[0].set(0.14, 0.22, -0.3);
    P[1].set(0.5, 0.2, -0.36);
    P[2].set(0.8, 0.45, -0.3);
    P[3].set(0.83, 0.82, -0.2);
    P[4].set(0.7, 1.06, -0.12);
    for (let i = 1; i < 5; i++) {
      const w = i / 4;
      const ph = t * 1.9 - i * 0.55;
      P[i].x += (Math.sin(ph) * 0.05 + swish * 0.22 * Math.sin(t * 9 - i * 0.7)) * w;
      P[i].z += Math.cos(ph * 0.8) * 0.04 * w;
      P[i].y += Math.sin(ph * 0.7 + 1) * 0.025 * w;
    }
    this.tail.update(P);
  }

  // ── life ───────────────────────────────────────────────────────────────
  protected idle(t: number) {
    const p = this.pose;
    p.roll += Math.sin(t * Math.PI) * 0.045;
    p.headRoll += Math.sin(t * Math.PI + 0.7) * 0.06;
    p.y += (Math.sin(t * Math.PI * 2) * 0.5 + 0.5) * 0.012;
    p.breathe += Math.sin(t * 2.4);
  }

  protected apply(t: number) {
    const p = this.pose, e = this.e;
    this.bodyG.rotation.set(p.lean, 0, p.roll);
    this.chest.scale.set(0.3 * (1 + p.breathe * 0.012), 0.36 * (1 + p.breathe * 0.02), 0.15);
    this.neck.rotation.set(p.headPitch, p.headYaw + e.lookX * 0.24, p.headRoll - e.lookX * 0.04);
    this.headG.rotation.x = -e.lookY * 0.12;

    for (const eye of this.eyes) eye.set(this.eyeLook(eye.side));
    for (const b of this.brows) {
      b.mesh.position.y = e.browY * 0.045 + b.side * e.browAsym * 0.032;
      b.mesh.rotation.z = b.side * (0.08 + e.browTilt * 0.55) - b.side * e.browAsym * 0.12;
    }
    this.mouth.set({ open: e.mouthOpen, smile: e.mouthSmile, smirk: e.mouthSmirk, width: e.mouthWidth });
    this.blushMat.opacity = clamp(e.blush, 0, 1) * 0.5;

    for (const ear of this.ears) {
      const tw = ear.side > 0 ? p.earL : p.earR;
      const flick = Math.sin(t * 1.3 + ear.side) * 0.03;
      ear.pivot.rotation.set(-0.06 - p.earBack * 0.85, 0, -ear.side * (0.36 + p.earBack * 0.45 + tw * 0.35 + flick));
    }

    this.layTail(t, p.tailSwish);
    if (this.tailFlame) {
      const tip = this.tailPts[4];
      this.tailFlame.group.position.copy(tip);
      this.tailFlame.group.rotation.set(0, 0, -0.2);
      this.tailFlame.power = 1 + p.tailFire;
      this.tailFlame.update(t);
    }
    for (const pf of this.pawFlames) {
      pf.f.power = 1 + p.tailFire * 0.7;
      pf.f.update(t + pf.anchor.position.x * 3);
    }
    if (this.diamondMat) this.diamondMat.emissiveIntensity = 0.7 + Math.sin(t * 3) * 0.3 + e.glow;
    if (this.cape) this.cape.rotation.x = 0.04 - p.lean * 0.5 - Math.max(0, p.z) * 0.25 + Math.sin(t * 1.4) * 0.02;
  }

  protected ambient(t: number) {
    const e = this.e;
    if (e.glow > 0.04) {
      for (const a of this.eyeAnchors) {
        this.glowFx.emit({ at: this.world(a), size: 0.34 * e.glow, sizeEnd: 0.3 * e.glow, life: 0.07, color: C.lime, alpha: 0.7 * e.glow });
      }
    }
    if (this.tailFlame && Math.floor(t * 7) !== Math.floor((t - 1 / 60) * 7)) {
      const at = this.world(this.bodyG, this.tailPts[4].clone().add(new THREE.Vector3(0, 0.1 * (this.tailFlame.power), 0)));
      this.glowFx.emit({ at, vel: new THREE.Vector3(0, 0.55, 0), spread: 0.15, life: 0.7, size: 0.06, sizeEnd: 0.01, color: C.limeLight, colorEnd: C.lime, shape: SHAPE.star });
    }
  }

  // ── actions ────────────────────────────────────────────────────────────
  protected charActions(): Record<string, ActionDef> {
    return {
      glare: {
        dur: 3.5,
        run: (c) => {
          const u = c.u;
          const k = env(u, 0.05, 0.45, 2.35, 2.6);
          const lean = env(u, 0.35, 1.7, 2.3, 2.6);
          c.add("earBack", 1 * k);
          c.add("headPitch", 0.2 * k);
          c.add("headRoll", -0.1 * k);
          c.add("roll", -this.pose.roll * k);
          c.add("lean", 0.1 * k + 0.08 * lean);
          c.add("z", 0.42 * lean);
          c.add("y", -0.03 * k);
          c.add("tailFire", 1.5 * k);
          c.add("tailSwish", 0.4 * k);
          c.face("lidTop", 0.5, k);
          c.face("lidTilt", 0.5, k);
          c.face("lidBottom", 0.24, k);
          c.face("browTilt", 1, k);
          c.face("browY", -0.5, k);
          c.face("browAsym", 0, k);
          c.face("glow", 1, k);
          c.face("pupil", 0.5, k);
          c.face("mouthSmirk", 1, k);
          c.face("mouthSmile", 0.3, k);
          c.face("mouthOpen", 0.06, k);
          c.face("lookX", 0, k);
          c.face("lookY", 0.05, k);
          c.face("blush", 0, k);
          // "just kidding": wink + grin, ears pop up
          const r = env(u, 2.45, 2.62, 3.0, 3.4);
          c.face("winkR", 1, r);
          c.face("mouthOpen", 0.6, r);
          c.face("mouthSmile", 1, r);
          c.face("mouthSmirk", 0.25, r);
          c.face("blush", 0.8, r);
          c.add("y", 0.1 * Math.sin(Math.PI * smooth(2.45, 2.9, u)));
          c.add("earL", 0.6 * r);
          if (c.at(0.55)) for (const a of this.eyeAnchors) this.burst(this.world(a), C.lime, 6, 0.7);
          if (c.every(0.045, 0.35, 2.35)) {
            const a = this.rand() * TAU;
            const at = new THREE.Vector3(Math.cos(a) * 0.55, 0.05 + this.rand() * 0.3, Math.sin(a) * 0.35 + this.root.position.z);
            this.softFx.emit({ at, vel: new THREE.Vector3(0, 0.45, 0), spread: 0.08, life: 1.3, size: 0.32, sizeEnd: 0.8, color: "#5B0A5E", colorEnd: "#2A0330", alpha: 0.42 });
          }
        },
      },
      earFlick: {
        dur: 0.7,
        run: (c) => {
          const side = Math.floor(this.t) % 2 === 0;
          const v = Math.sin(Math.PI * smooth(0, 0.25, c.u)) - 0.6 * Math.sin(Math.PI * smooth(0.25, 0.5, c.u));
          c.add(side ? "earL" : "earR", v);
        },
      },
      tailSwish: {
        dur: 1.4,
        run: (c) => {
          c.add("tailSwish", env(c.u, 0, 0.2, 1.0, 1.4));
          c.face("lookX", 0.7, env(c.u, 0, 0.2, 0.9, 1.3));
        },
      },
      snicker: {
        dur: 1.5,
        run: (c) => {
          const k = env(c.u, 0, 0.15, 1.15, 1.5);
          c.face("happy", 1, k);
          c.face("mouthOpen", 0.45, k);
          c.face("mouthSmile", 1, k);
          c.add("y", Math.abs(Math.sin(c.u * 22)) * 0.025 * k);
          c.add("headRoll", 0.12 * k);
          c.add("headPitch", -0.08 * k);
        },
      },
    };
  }
}

