// lib/companion3d/characters/dschinn.ts
// Dschinn (الجني) — the golden flame genie, fed by 😂, built after the
// character sheet: curling flame hair, long pointed ears with gold hoops,
// thick dark arched brows over brown almond eyes, a wide toothy grin and a
// little goatee, a muscular chest with crossed arms and stacked bracelets,
// flame swirls at the sides, a swirling smoke tail and floating golden orbs.
// Signature: "Lachen".

import * as THREE from "three";
import { CompanionRig, type ActionDef, type Theme } from "../rig";
import { Mouth, TaperTube, Outliner, shadedSphere, paint, paintY, flameGeometry, env, SHAPE, TAU, lerp, clamp } from "../kit";
import { ShaderEye } from "../kit2";

const P = {
  brown: "#8A3310", dark: "#C2560B", orange: "#EC7A0D", amber: "#F5980E", gold: "#FBB91F", light: "#FCD15C", pale: "#FEEDB0",
  brow: "#3A1606", metal: "#D9A21B", metalDark: "#8A5A0C",
  outline: "#5A2205",
};

const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

type ArmPose = { elbow: THREE.Vector3; wrist: THREE.Vector3 };
const POSE = {
  cross: (s: number): ArmPose => ({ elbow: v3(s * 0.4, 0.88, 0.24), wrist: v3(-s * 0.2, s > 0 ? 0.98 : 0.92, s > 0 ? 0.42 : 0.37) }),
  belly: (s: number): ArmPose => ({ elbow: v3(s * 0.46, 0.86, 0.12), wrist: v3(s * 0.14, 0.76, 0.36) }),
  up: (s: number): ArmPose => ({ elbow: v3(s * 0.58, 1.08, 0.06), wrist: v3(s * 0.62, 1.36, 0.14) }),
  wipe: (s: number): ArmPose => ({ elbow: v3(s * 0.42, 1.12, 0.3), wrist: v3(s * 0.2, 1.56, 0.42) }),
  snap: (s: number): ArmPose => ({ elbow: v3(s * 0.62, 1.22, 0.14), wrist: v3(s * 0.66, 1.55, 0.24) }),
};

interface Arm {
  side: 1 | -1;
  upper: TaperTube;
  fore: TaperTube;
  hand: THREE.Mesh;
  bracelets: THREE.Group;
  shoulder: THREE.Vector3;
  elbow: THREE.Vector3;
  wrist: THREE.Vector3;
}

interface Strand {
  tube: TaperTube;
  base: THREE.Vector3;
  pts: THREE.Vector3[];
  rest: THREE.Vector3[];
  phase: number;
}

export class Dschinn extends CompanionRig {
  readonly kind = "dschinn" as const;
  readonly signature = "laugh";
  readonly theme: Theme = { glow: "#FCD34D", spark: "#FEF3C7", rim: "#FDE68A", shadow: "#1d1004" };

  private m: number;
  private k: number; // overall size factor of the body (sprite is small)
  private bodyG = new THREE.Group();
  private chest = new THREE.Group();
  private neck = new THREE.Group();
  private headG = new THREE.Group();
  private eyes: ShaderEye[] = [];
  private eyeAnchors: THREE.Object3D[] = [];
  private brows: { tube: TaperTube; side: 1 | -1; pts: THREE.Vector3[] }[] = [];
  private mouth!: Mouth;
  private arms: Arm[] = [];
  private restPose: (s: number) => ArmPose;
  private strands: Strand[] = [];
  private swirls: { tube: TaperTube; pts: THREE.Vector3[]; rest: THREE.Vector3[]; phase: number }[] = [];
  private smoke!: TaperTube;
  private smokePts = [0, 1, 2, 3, 4, 5, 6].map(() => new THREE.Vector3());
  private orbs: { mesh: THREE.Mesh; r: number; y: number; a: number; speed: number }[] = [];
  private skinMat: THREE.MeshStandardMaterial;
  private flameMat: THREE.MeshStandardMaterial;
  private ol: Outliner;

  constructor(stage: number) {
    super(stage);
    this.m = stage === 1 ? 0 : stage === 2 ? 0.5 : 1;
    this.k = lerp(0.72, 1, this.m);
    this.restPose = stage <= 2 ? POSE.up : POSE.cross;
    this.ol = new Outliner(this.mats, P.outline, 0.014);
    this.skinMat = this.mats.skin(0xffffff, { vc: true, rough: 0.5, emissive: P.amber, emissiveIntensity: 0.1 });
    this.flameMat = this.mats.skin(0xffffff, { vc: true, rough: 0.45, emissive: P.amber, emissiveIntensity: 0.28 + Math.max(0, stage - 3) * 0.08 });
    this.build();
    this.base = { ...this.base, lidTop: 0.08, lidBottom: 0.18, mouthSmile: 1, mouthOpen: 0.42, mouthWidth: 1.05, browY: 0.2, browTilt: 0.15, blush: 0 };
    this.fidgets = ["wink", "snap", "chuckle"];
    this.finish({ breathe: 0, belly: 0, wipe: 0, snapArm: 0, browLift: 0 });
  }

  private ell(rx: number, ry: number, rz: number, at: THREE.Vector3, cols: [string, string, string] = [P.dark, P.amber, P.light], o: { top?: number; front?: number } = {}) {
    const m = new THREE.Mesh(shadedSphere(cols[0], cols[1], cols[2], { top: o.top ?? 0.5, front: o.front ?? 0.35 }), this.skinMat);
    m.scale.set(rx, ry, rz);
    m.position.copy(at);
    return m;
  }

  // ── build ──────────────────────────────────────────────────────────────
  private build() {
    const { mats, ol, stage, m, k } = this;
    this.root.add(this.bodyG);
    this.bodyG.scale.setScalar(k);
    this.bodyG.position.y = 0.06;

    // torso: chest, pecs, shoulders, belly
    this.bodyG.add(this.chest);
    const chestCore = this.ell(0.42, 0.34, 0.3, v3(0, 1.04, 0));
    ol.add(chestCore);
    this.chest.add(chestCore);
    for (const s of [1, -1] as const) {
      const pec = this.ell(0.22, 0.12, 0.075, v3(s * 0.15, 1.12, 0.22), [P.amber, P.gold, P.light], { front: 0.45 });
      pec.rotation.z = s * 0.12;
      this.chest.add(pec);
      const delt = this.ell(0.17, 0.16, 0.16, v3(s * 0.43, 1.2, 0.0));
      ol.add(delt);
      this.chest.add(delt);
    }
    const belly = this.ell(0.3, 0.26, 0.25, v3(0, 0.78, 0.02), [P.dark, P.amber, P.gold]);
    this.chest.add(belly);

    // smoke tail
    this.smoke = new TaperTube(24, 14, (t) => (0.3 * Math.pow(1 - t, 0.72) + 0.016) * (1 + 0.1 * Math.sin(t * 10)), this.flameMat);
    this.laySmoke(0);
    this.smoke.paintAlong([[0, P.amber], [0.35, P.gold], [0.75, P.light], [1, P.pale]]);
    ol.add(this.smoke.mesh, { scale: 1, t: 0.012 });
    this.bodyG.add(this.smoke.mesh);
    this.disposables.push(this.smoke);

    // flame swirls at the shoulders and hips: tongues that rise outward and curl back in
    const swirlAt: [THREE.Vector3, number, number, number][] = [
      [v3(0.5, 0.98, -0.08), 1, 0.3, 0.0],
      [v3(-0.5, 0.98, -0.08), -1, 0.3, 1.3],
      [v3(0.36, 0.56, -0.02), 1, 0.22, 2.1],
      [v3(-0.36, 0.56, -0.02), -1, 0.22, 0.7],
    ];
    if (stage >= 2) {
      for (const [at, s, r, ph] of swirlAt) {
        const pts = [
          at.clone(),
          at.clone().add(v3(s * r * 0.55, r * 0.35, -0.02)),
          at.clone().add(v3(s * r * 0.85, r * 0.95, -0.04)),
          at.clone().add(v3(s * r * 0.55, r * 1.35, -0.05)),
          at.clone().add(v3(s * r * 0.2, r * 1.2, -0.05)),
          at.clone().add(v3(s * r * 0.3, r * 0.9, -0.05)),
        ];
        const rest = pts.map((p) => p.clone());
        const tube = new TaperTube(18, 10, (t) => r * 0.34 * Math.pow(1 - t, 0.7) + 0.008, this.flameMat, 0.75);
        tube.update(pts);
        tube.paintAlong([[0, P.orange], [0.5, P.gold], [1, P.pale]]);
        ol.add(tube.mesh, { scale: 1, t: 0.01 });
        this.bodyG.add(tube.mesh);
        this.disposables.push(tube);
        this.swirls.push({ tube, pts, rest, phase: ph });
      }
    }

    // arms
    const armMatV = this.skinMat;
    for (const s of [1, -1] as const) {
      const shoulder = v3(s * 0.46, 1.17, 0.02);
      const upper = new TaperTube(10, 12, (t) => 0.105 + 0.03 * Math.sin(Math.PI * Math.min(1, t * 1.3)) - t * 0.02, armMatV);
      const fore = new TaperTube(10, 12, (t) => 0.095 + 0.022 * Math.sin(Math.PI * Math.min(1, t * 1.6)) - t * 0.03, armMatV);
      const hand = this.ell(0.085, 0.075, 0.07, v3(0, 0, 0), [P.amber, P.gold, P.light]);
      const bracelets = new THREE.Group();
      const gold = mats.skin(P.metal, { rough: 0.3, metal: 0.7 });
      const goldD = mats.skin(P.metalDark, { rough: 0.35, metal: 0.6 });
      for (let i = 0; i < 3; i++) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.016, 8, 22), i === 1 ? goldD : gold);
        ring.position.y = (i - 1) * 0.034;
        ring.rotation.x = Math.PI / 2;
        bracelets.add(ring);
      }
      if (stage === 1) bracelets.visible = false;
      ol.add(upper.mesh, { scale: 1, t: 0.012 });
      ol.add(fore.mesh, { scale: 1, t: 0.012 });
      this.bodyG.add(upper.mesh, fore.mesh, hand, bracelets);
      this.disposables.push(upper, fore);
      const pose = this.restPose(s);
      const arm: Arm = { side: s, upper, fore, hand, bracelets, shoulder, elbow: pose.elbow.clone(), wrist: pose.wrist.clone() };
      this.layArm(arm);
      upper.paintAlong([[0, P.amber], [1, P.gold]]);
      fore.paintAlong([[0, P.gold], [1, P.amber]]);
      this.arms.push(arm);
    }

    // neck + head
    this.neck.position.set(0, 1.36, 0.0);
    this.bodyG.add(this.neck);
    const neckM = this.ell(0.14, 0.14, 0.13, v3(0, 0.0, 0.0));
    this.neck.add(neckM);
    this.headG.position.set(0, 0.3, 0.04);
    this.neck.add(this.headG);
    const headScale = lerp(1.22, 1, m);
    this.headG.scale.setScalar(headScale);
    const skull = this.ell(0.36, 0.37, 0.34, v3(0, 0.02, 0), [P.dark, P.amber, P.light], { top: 0.55, front: 0.4 });
    ol.add(skull);
    this.headG.add(skull);
    const jaw = this.ell(0.27, 0.19, 0.25, v3(0, -0.16, 0.09), [P.dark, P.amber, P.gold], { front: 0.5 });
    ol.add(jaw);
    this.headG.add(jaw);
    for (const s of [1, -1] as const) {
      const cheek = this.ell(0.085, 0.07, 0.07, v3(s * 0.21, -0.07, 0.25), [P.amber, P.gold, P.light], { front: 0.7 });
      this.headG.add(cheek);
    }
    const nose = this.ell(0.07, 0.055, 0.06, v3(0, -0.02, 0.35), [P.amber, P.gold, P.light], { front: 0.6 });
    ol.add(nose, { t: 0.008 });
    this.headG.add(nose);
    for (const s of [1, -1] as const) {
      const nostril = new THREE.Mesh(new THREE.SphereGeometry(0.015, 8, 6), mats.skin(P.brown, { rough: 0.8 }));
      nostril.position.set(s * 0.035, -0.045, 0.39);
      this.headG.add(nostril);
    }

    // mouth: wide grin with both rows of teeth (on the jaw)
    this.mouth = new Mouth(mats, { x: 0, y: 0.16, halfW: 0.8, sy: 0.27 / 0.19, depth: 0.78, line: 0.8 * 0.1, teeth: true, lowerTeeth: true, cavity: "#4A1405", tongue: "#E2604A" });
    jaw.add(this.mouth.group);

    // goatee
    const goatee = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.13, 10), mats.skin(P.brow, { rough: 0.7 }));
    goatee.position.set(0, -0.36, 0.22);
    goatee.rotation.x = Math.PI - 0.35;
    if (stage === 1) goatee.visible = false;
    this.headG.add(goatee);

    // eyes
    const eyeR = lerp(0.115, 0.105, m);
    for (const s of [1, -1] as const) {
      const az = s * 0.42, el = 0.12;
      const n = v3(Math.cos(el) * Math.sin(az) / 0.36, Math.sin(el) / 0.37, Math.cos(el) * Math.cos(az) / 0.34).normalize();
      const p = v3(Math.cos(el) * Math.sin(az) * 0.36, Math.sin(el) * 0.37 + 0.02, Math.cos(el) * Math.cos(az) * 0.34);
      const eye = new ShaderEye(mats, {
        r: eyeR, up: 0.6, low: 0.52, outer: 0.1, inner: 0.02,
        sclera: "#FFFBF2", irisOuter: "#5A2508", irisInner: "#C9772A", pupil: "#170802", lash: "#2B1003", lowerLine: "#8A4413",
        iris: 0.62, pupilR: 0.42, lashW: 0.2, wing: 0.18, curve: 0.3,
      }, s);
      eye.group.position.copy(p).addScaledVector(n, 0.004);
      eye.group.quaternion.setFromUnitVectors(v3(0, 0, 1), n.clone().add(v3(0, 0, 1.1)).normalize());
      this.headG.add(eye.group);
      this.eyes.push(eye);
      const anchor = new THREE.Object3D();
      anchor.position.copy(p).addScaledVector(n, 0.03).add(v3(s * 0.07, -0.05, 0));
      this.headG.add(anchor);
      this.eyeAnchors.push(anchor);
      // thick arched brow
      const brow = new TaperTube(10, 8, (t) => 0.04 * Math.pow(Math.sin(Math.PI * t), 0.55) + 0.006, mats.skin(P.brow, { rough: 0.6 }), 0.7);
      const pts = [v3(0, 0, 0), v3(0, 0, 0), v3(0, 0, 0), v3(0, 0, 0)];
      const entry = { tube: brow, side: s, pts };
      this.layBrow(entry, 0.2, 0.15, 0);
      this.headG.add(brow.mesh);
      this.disposables.push(brow);
      this.brows.push(entry);
    }

    // ears + gold hoops
    for (const s of [1, -1] as const) {
      const eg = new THREE.ConeGeometry(0.09, lerp(0.26, 0.38, m), 14);
      eg.translate(0, lerp(0.13, 0.19, m), 0);
      paint(eg, (p) => new THREE.Color(P.amber).lerp(new THREE.Color(P.light), clamp(p.y / 0.38, 0, 1)));
      const ear = new THREE.Mesh(eg, this.skinMat);
      ear.scale.set(1, 1, 0.45);
      ear.position.set(s * 0.34, 0.02, -0.02);
      ear.rotation.set(-0.25, 0, -s * (Math.PI / 2 - 0.55));
      ol.add(ear, { scale: 0.7 });
      const inner = new THREE.Mesh(new THREE.ConeGeometry(0.05, lerp(0.17, 0.25, m), 10), mats.skin(P.dark, { rough: 0.7 }));
      inner.geometry.translate(0, lerp(0.09, 0.13, m), 0);
      inner.scale.set(1, 1, 0.3);
      inner.position.set(0, 0.02, 0.025);
      ear.add(inner);
      this.headG.add(ear);
      if (stage >= 2) {
        const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.012, 8, 20), mats.skin(P.metal, { rough: 0.25, metal: 0.75 }));
        hoop.position.set(s * 0.36, -0.12, 0.02);
        hoop.rotation.y = Math.PI / 2 - 0.3 * s;
        this.headG.add(hoop);
      }
    }

    // flame hair: one flame mass with curling tongues rising from the scalp
    {
      const fg = flameGeometry(14);
      paintY(fg, [[0, P.orange], [0.45, P.gold], [0.85, P.light], [1, P.pale]]);
      const mass = new THREE.Mesh(fg, this.flameMat);
      const hk0 = lerp(0.85, 1, m) * (stage >= 4 ? 1.12 : 1);
      mass.scale.set(0.62 * hk0, 0.62 * hk0, 0.5 * hk0);
      mass.position.set(0.0, 0.2, -0.04);
      mass.rotation.z = -0.12;
      ol.add(mass, { scale: 0.6, t: 0.01 });
      this.headG.add(mass);
    }
    const hairDefs: [number, number, number, number, number][] = [
      // [x, z, height, lean(x), curl dir]
      [0.04, -0.02, 0.7, 0.16, 1],
      [-0.14, 0.04, 0.42, -0.22, -1],
      [0.18, 0.05, 0.38, 0.26, 1],
      [-0.06, -0.14, 0.5, -0.1, -1],
      [-0.26, -0.04, 0.26, -0.28, -1],
      [0.27, -0.03, 0.24, 0.3, 1],
    ];
    const hk = lerp(0.85, 1, m) * (stage >= 4 ? 1.12 : 1);
    hairDefs.forEach(([x, z, h, lean, curl], i) => {
      const base = v3(x, 0.3, z);
      const H = h * hk;
      const pts = [
        base.clone(),
        base.clone().add(v3(lean * 0.3, H * 0.35, 0.02)),
        base.clone().add(v3(lean * 0.7, H * 0.68, -0.02)),
        base.clone().add(v3(lean + curl * 0.04, H * 0.92, -0.04)),
        base.clone().add(v3(lean + curl * (i === 0 ? 0.16 : 0.08), H * (i === 0 ? 0.98 : 1.0), -0.06)),
        base.clone().add(v3(lean + curl * (i === 0 ? 0.17 : 0.1), H * (i === 0 ? 0.86 : 1.02), -0.06)),
      ];
      const rest = pts.map((p) => p.clone());
      const r0 = (i === 0 ? 0.15 : 0.1) * hk;
      const tube = new TaperTube(18, 12, (t) => r0 * Math.pow(1 - t, 0.75) * (1 + 0.25 * Math.sin(Math.PI * Math.min(1, t * 2))) + 0.006, this.flameMat);
      tube.update(pts);
      tube.paintAlong([[0, P.orange], [0.45, P.gold], [0.8, P.light], [1, P.pale]]);
      ol.add(tube.mesh, { scale: 1, t: 0.01 });
      this.headG.add(tube.mesh);
      this.disposables.push(tube);
      this.strands.push({ tube, base, pts, rest, phase: i * 1.37 });
    });

    // stage 5: golden crown in the flames
    if (stage === 5) {
      const gold = mats.skin(P.metal, { rough: 0.25, metal: 0.75 });
      const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.25, 0.12, 28, 1, true), gold);
      crown.position.set(0, 0.32, 0.0);
      crown.rotation.x = -0.12;
      crown.add(new THREE.Mesh(crown.geometry, mats.skin(P.metalDark, { rough: 0.4, metal: 0.5, side: THREE.BackSide })));
      for (let i = 0; i < 5; i++) {
        const a = ((i - 2) / 5) * TAU * 0.5;
        const spike = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.13, 8), gold);
        spike.position.set(Math.sin(a) * 0.26, 0.11, Math.cos(a) * 0.26);
        crown.add(spike);
      }
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.045, 0), mats.skin("#DC2626", { rough: 0.1, emissive: "#F97316", emissiveIntensity: 0.6 }));
      gem.position.set(0, 0.0, 0.27);
      gem.scale.set(1, 1.3, 0.6);
      crown.add(gem);
      ol.add(crown, { scale: 1, t: 0.01 });
      this.headG.add(crown);
    }

    // floating orbs
    const orbMat = mats.skin(P.gold, { rough: 0.3, emissive: P.amber, emissiveIntensity: 0.6 });
    const nOrbs = stage === 1 ? 2 : stage === 5 ? 9 : stage >= 3 ? 6 : 4;
    for (let i = 0; i < nOrbs; i++) {
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.035 + (i % 3) * 0.01, 12, 10), orbMat);
      mesh.userData.noBounds = true;
      this.bodyG.add(mesh);
      this.orbs.push({ mesh, r: 0.62 + (i % 3) * 0.1, y: 0.5 + (i * 0.37) % 1.4, a: (i / nOrbs) * TAU, speed: 0.25 + (i % 4) * 0.06 });
    }
  }

  private layArm(a: Arm) {
    const s = a.shoulder, e = a.elbow, w = a.wrist;
    a.upper.update([s, s.clone().lerp(e, 0.5).add(v3(0, 0, 0.02)), e]);
    const ext = w.clone().add(w.clone().sub(e).normalize().multiplyScalar(0.06));
    a.fore.update([e, e.clone().lerp(w, 0.5), w, ext]);
    a.hand.position.copy(w).add(w.clone().sub(e).normalize().multiplyScalar(0.1));
    a.bracelets.position.copy(e.clone().lerp(w, 0.78));
    a.bracelets.quaternion.setFromUnitVectors(v3(0, 1, 0), w.clone().sub(e).normalize());
  }

  private layBrow(b: { tube: TaperTube; side: 1 | -1; pts: THREE.Vector3[] }, lift: number, tilt: number, asym: number) {
    const s = b.side;
    const y = 0.21 + lift * 0.05 + s * asym * 0.03;
    const ti = tilt * 0.07; // + tilt lowers the inner end (angry/cheeky)
    b.pts[0].set(s * 0.05, y - 0.03 - ti, 0.325);
    b.pts[1].set(s * 0.13, y + 0.035 - ti * 0.4, 0.315);
    b.pts[2].set(s * 0.22, y + 0.04, 0.28);
    b.pts[3].set(s * 0.3, y - 0.02, 0.21);
    b.tube.update(b.pts);
  }

  private laySmoke(t: number) {
    const Pp = this.smokePts;
    const w = Math.sin(t * 1.7) * 0.06, w2 = Math.cos(t * 1.3) * 0.05;
    Pp[0].set(0, 0.86, 0);
    Pp[1].set(0.02 + w * 0.3, 0.6, 0.03);
    Pp[2].set(0.14 + w * 0.6, 0.38, -0.02);
    Pp[3].set(0.3 + w, 0.2, -0.12 + w2);
    Pp[4].set(0.26 + w, 0.06, -0.3 + w2);
    Pp[5].set(0.06 + w * 0.8, 0.08, -0.32 + w2);
    Pp[6].set(-0.02 + w * 0.6, 0.2, -0.22 + w2);
    this.smoke.update(Pp);
  }

  // ── life ───────────────────────────────────────────────────────────────
  protected idle(t: number) {
    const p = this.pose;
    p.y += Math.sin(t * Math.PI * 2 / 2.8) * 0.045 + 0.08;
    p.roll += Math.sin(t * Math.PI * 2 / 2.8 + 0.8) * 0.035;
    p.headRoll += Math.sin(t * 1.1 + 0.4) * 0.06;
    p.breathe += Math.sin(t * 2.6);
  }

  protected apply(t: number) {
    const p = this.pose, e = this.e;
    this.bodyG.rotation.set(p.lean, 0, p.roll);
    this.chest.scale.set(1 + p.breathe * 0.012, 1 + p.breathe * 0.008, 1 + p.breathe * 0.012);
    this.neck.rotation.set(p.headPitch - e.lookY * 0.12, p.headYaw + e.lookX * 0.3, p.headRoll);
    for (const eye of this.eyes) eye.set(this.eyeLook(eye.side));
    for (const b of this.brows) this.layBrow(b, e.browY + p.browLift, e.browTilt, e.browAsym);
    this.mouth.set({ open: e.mouthOpen, smile: e.mouthSmile, smirk: e.mouthSmirk, width: e.mouthWidth });

    // arms: rest → belly (laugh) → wipe a tear / snap
    const belly = clamp(p.belly, 0, 1), wipe = clamp(p.wipe, 0, 1), snap = clamp(p.snapArm, 0, 1);
    const pat = Math.sin(t * 26) * 0.025 * belly;
    for (const a of this.arms) {
      const r = this.restPose(a.side), b = POSE.belly(a.side);
      a.elbow.copy(r.elbow).lerp(b.elbow, belly);
      a.wrist.copy(r.wrist).lerp(b.wrist, belly);
      a.wrist.y += pat * a.side;
      if (a.side < 0 && wipe > 0) {
        const w = POSE.wipe(a.side);
        a.elbow.lerp(w.elbow, wipe);
        a.wrist.lerp(w.wrist, wipe);
      }
      if (a.side > 0 && snap > 0) {
        const w = POSE.snap(a.side);
        a.elbow.lerp(w.elbow, snap);
        a.wrist.lerp(w.wrist, snap);
      }
      this.layArm(a);
    }
    // hair flickers like flames
    for (const s of this.strands) {
      for (let i = 1; i < s.pts.length; i++) {
        const f = i / (s.pts.length - 1);
        s.pts[i].copy(s.rest[i]).add(v3(Math.sin(t * 3.1 + s.phase + i) * 0.025 * f, Math.sin(t * 4.3 + s.phase) * 0.02 * f, Math.cos(t * 2.7 + s.phase) * 0.015 * f));
      }
      s.tube.update(s.pts);
    }
    for (const sw of this.swirls) {
      for (let i = 1; i < sw.pts.length; i++) {
        const f = i / (sw.pts.length - 1);
        sw.pts[i].copy(sw.rest[i]).add(v3(Math.sin(t * 2.2 + sw.phase + i) * 0.02 * f, Math.cos(t * 2.6 + sw.phase) * 0.02 * f, 0));
      }
      sw.tube.update(sw.pts);
    }
    this.laySmoke(t);
    for (const o of this.orbs) {
      const a = o.a + t * o.speed;
      o.mesh.position.set(Math.cos(a) * o.r, o.y + Math.sin(t * 1.6 + o.a) * 0.06, Math.sin(a) * o.r * 0.6);
    }
  }

  protected ambient(t: number, dt: number) {
    if (Math.floor(t * 5) !== Math.floor((t - dt) * 5)) {
      const at = this.world(this.bodyG, this.smokePts[4].clone());
      this.glowFx.emit({ at, vel: v3(0, 0.35, 0), spread: 0.15, life: 1.1, size: 0.08, sizeEnd: 0.02, color: "#FFF7D6", colorEnd: "#FBBF24", shape: SHAPE.star });
    }
  }

  // ── actions ────────────────────────────────────────────────────────────
  protected charActions(): Record<string, ActionDef> {
    return {
      laugh: {
        dur: 3.1,
        run: (c) => {
          const u = c.u;
          const k = env(u, 0.0, 0.3, 2.3, 2.65);
          const shake = Math.abs(Math.sin(u * Math.PI * 4.4));
          c.add("headPitch", -0.36 * k + 0.08 * env(u, 0, 0.12, 0.12, 0.3));
          c.add("lean", -0.1 * k);
          c.add("y", shake * 0.07 * k);
          c.add("sq", (shake - 0.5) * 0.05 * k);
          c.add("headRoll", Math.sin(u * 9) * 0.05 * k);
          c.add("belly", k);
          c.add("browLift", 0.5 * k);
          c.face("happy", 1, k);
          c.face("mouthOpen", 1, k);
          c.face("mouthSmile", 1, k);
          c.face("mouthWidth", 1.1, k);
          c.face("browTilt", -0.3, k);
          const wipe = env(u, 2.35, 2.6, 2.8, 3.05);
          c.add("wipe", wipe);
          c.add("headRoll", -0.12 * wipe);
          c.face("winkR", 1, wipe);
          c.face("mouthOpen", 0.35, wipe);
          if (c.every(0.11, 0.35, 2.2)) {
            const side = Math.floor(u / 0.11) % 2 === 0 ? 0 : 1;
            const s = side === 0 ? 1 : -1;
            const out = this.dir(this.headG, v3(s * 1.1, 0.9, 0.5)).multiplyScalar(1.15);
            this.softFx.emit({ at: this.world(this.eyeAnchors[side]), vel: out, spread: 0.18, life: 0.8, size: 0.075, sizeEnd: 0.05, color: "#BFE3FF", colorEnd: "#7CC4FF", gravity: -4.2, shape: SHAPE.drop, alpha: 0.95 });
          }
          if (c.every(0.23, 0.3, 2.2)) {
            const h = this.world(this.headG, v3((this.rand() - 0.5) * 0.9, 0.6, 0.1));
            this.glowFx.emit({ at: h, vel: v3((this.rand() - 0.5) * 0.6, 0.9, 0.2), life: 0.7, size: 0.13, sizeEnd: 0.03, color: "#FFFBEA", colorEnd: "#FBBF24", shape: SHAPE.star });
          }
        },
      },
      wink: {
        dur: 1.2,
        run: (c) => {
          const k = env(c.u, 0, 0.12, 0.7, 1.0);
          c.face("winkR", 1, k);
          c.face("mouthSmirk", 0.6, k);
          c.face("browAsym", 0.6, k);
          c.add("headRoll", -0.12 * k);
          if (c.at(0.18)) this.burst(this.world(this.eyeAnchors[1]), "#FDE68A", 5, 0.6);
        },
      },
      snap: {
        dur: 1.3,
        run: (c) => {
          c.add("snapArm", env(c.u, 0, 0.25, 0.9, 1.25));
          if (c.at(0.5)) this.burst(this.world(this.arms[0].hand), "#FDE68A", 12, 1.1);
          c.face("mouthOpen", 0.6, env(c.u, 0.4, 0.55, 0.9, 1.2));
        },
      },
      chuckle: {
        dur: 1.4,
        run: (c) => {
          const k = env(c.u, 0, 0.15, 1.0, 1.4);
          c.face("happy", 1, k);
          c.face("mouthOpen", 0.7, k);
          c.add("y", Math.abs(Math.sin(c.u * 20)) * 0.025 * k);
          c.add("belly", 0.5 * k);
        },
      },
    };
  }
}
