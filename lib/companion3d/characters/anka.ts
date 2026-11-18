// lib/companion3d/characters/anka.ts
// Anka (العنقاء) — the phoenix, fed by 🔥, built after the character sheet:
// layered flame-shaped feathers everywhere, raised wings of coverts and
// long primaries (red → orange → yellow tips), an orange heart of chest
// feathers, an ornate crest of flame feathers over a gold diamond, big
// amber eyes, a golden hooked beak, feathered legs with golden talons and
// a long layered tail. Signature: "Feuer machen".

import * as THREE from "three";
import { CompanionRig, type ActionDef, type Theme } from "../rig";
import { Flame, FIRE, TaperTube, Outliner, shadedSphere, env, SHAPE, TAU, clamp, lerp, smooth } from "../kit";
import { ShaderEye, cardGeometry, Merger, cardMatrix, ellipsoidAt, downAlong, plumage, type CardOpts } from "../kit2";

const P = {
  maroon: "#6B0F0F", deep: "#8E1414", red: "#C81E1E", fire: "#E23A12", orange: "#F2650F",
  amber: "#F79A0E", gold: "#FBBF24", yellow: "#FDD65A", pale: "#FFEFAE",
  beak: "#F6B21E", beakTip: "#B45309", claw: "#4A2108",
  outline: "#4A0B04",
};

type Pal = typeof P;

const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

export class Anka extends CompanionRig {
  readonly kind = "anka" as const;
  readonly signature = "fire";
  readonly theme: Theme = { glow: "#FB923C", spark: "#FDE68A", rim: "#FDBA74", shadow: "#1c0806" };

  private m: number;
  private chick: boolean;
  private bodyG = new THREE.Group();
  private headG = new THREE.Group();
  private chest!: THREE.Mesh;
  private eyes: ShaderEye[] = [];
  private brows: { mesh: THREE.Mesh; side: 1 | -1; y0: number; base: number }[] = [];
  private beakUp = new THREE.Group();
  private beakLow = new THREE.Group();
  private beakTip = new THREE.Object3D();
  private crest = new THREE.Group();
  private crestFlame?: Flame;
  private wings: { pivot: THREE.Group; side: 1 | -1; flames: Flame[] }[] = [];
  private tail = new THREE.Group();
  private tailFlames: Flame[] = [];
  private fireLight = new THREE.PointLight(0xff8a2a, 0, 4, 2);
  private cardMat: THREE.MeshStandardMaterial;
  private ol: Outliner;
  private headR: [number, number, number];

  constructor(stage: number) {
    super(stage);
    this.chick = stage === 1;
    this.m = stage === 1 ? 0 : stage === 2 ? 0.55 : 1;
    this.ol = new Outliner(this.mats, P.outline, 0.014);
    this.cardMat = this.mats.skin(0xffffff, {
      vc: true, rough: 0.8, side: THREE.DoubleSide,
      emissive: "#F97316", emissiveIntensity: stage === 5 ? 0.22 : stage === 4 ? 0.08 : 0.03,
    });
    this.headR = this.chick ? [0.58, 0.56, 0.54] : [0.41, 0.39, 0.38];
    this.build();
    this.base = this.chick
      ? { ...this.base, lidTop: 0.04, lidTilt: 0, browTilt: 0, mouthSmile: 0.5, blush: 0 }
      : { ...this.base, lidTop: 0.1, lidTilt: 0.1, browTilt: 0.25, browY: 0, blush: 0 };
    this.fidgets = ["ruffle", "flap", "hop"];
    this.finish({ beak: 0, spread: stage >= 3 ? 1 : 0, flap: 0, blaze: 0, breathe: 0, puff: 0, crestUp: 0 });
  }

  // ── cards ──────────────────────────────────────────────────────────────
  private card(o: Partial<CardOpts> & { len: number; width: number }, pal: Pal = P) {
    const g = cardGeometry({
      profile: "feather", fold: 0.32, base: pal.red, tip: pal.yellow, mid: pal.orange,
      rib: pal.amber, ribW: 0.1, rim: pal.maroon, rimW: 0.16, segL: 7, segW: 2, ...o,
    });
    this.disposables.push(g);
    return g;
  }

  private build() {
    const { mats, ol, stage, m } = this;
    this.root.add(this.bodyG);
    this.fireLight.position.set(0, 1.2, 0.8);
    this.root.add(this.fireLight);
    const coreMat = mats.skin(0xffffff, { vc: true, rough: 0.6, emissive: "#F97316", emissiveIntensity: stage === 5 ? 0.15 : 0.02 });

    // ── body core + plumage ──
    const bodyC = this.chick ? v3(0, 0.6, 0) : v3(0, lerp(0.78, 0.86, m), 0);
    const bodyR = this.chick ? [0.56, 0.54, 0.52] : [lerp(0.36, 0.4, m), lerp(0.46, 0.52, m), lerp(0.34, 0.38, m)];
    const core = new THREE.Mesh(this.chick ? shadedSphere(P.fire, P.orange, P.amber, { front: 0.3 }) : shadedSphere(P.deep, P.red, P.fire, { front: 0.25 }), coreMat);
    core.scale.set(bodyR[0], bodyR[1], bodyR[2]);
    core.position.copy(bodyC);
    ol.add(core);
    this.bodyG.add(core);

    // chest: an orange/yellow heart of feathers, red-orange around it
    const heartCard = this.card({ len: 0.26, width: 0.26, profile: "scale", base: P.orange, mid: P.amber, tip: P.yellow, rim: P.fire, rimW: 0.22, fold: 0.18 });
    const heartCardBig = this.card({ len: 0.32, width: 0.3, profile: "feather", base: P.orange, mid: P.amber, tip: P.yellow, rim: P.fire, rimW: 0.2, fold: 0.22 });
    const sideCard = this.card({ len: 0.3, width: 0.26, profile: "scale", base: P.deep, mid: P.red, tip: P.fire, rimW: 0.2, fold: 0.18 });
    const chickCard = this.card({ len: 0.2, width: 0.17, profile: "round", base: P.orange, mid: P.amber, tip: P.yellow, rim: P.orange, fold: 0.2 });
    const chestM = new Merger();
    const rows = this.chick ? 5 : 5;
    const elTop = this.chick ? 0.1 : 0.95, elBot = this.chick ? -0.85 : -0.75;
    plumage(chestM, (row, az) => {
      if (this.chick) return chickCard;
      const el = elTop + (elBot - elTop) * (row / (rows - 1));
      const maxAz = 0.3 + 0.55 * smooth(-0.6, 0.6, el);
      return Math.abs(az) < maxAz ? (row > 3 ? heartCardBig : heartCard) : sideCard;
    }, {
      rx: bodyR[0] * 1.02, ry: bodyR[1] * 1.02, rz: bodyR[2] * 1.02, center: bodyC,
      elTop, elBottom: elBot, rows, azFrom: -1.45, azTo: 1.45,
      perRow: (r) => (this.chick ? 7 : 6) + (r % 2), tilt: 0.14, jitter: 0.04, seed: 11,
      scale: (r) => (this.chick ? 1.1 : 0.9 + r * 0.06),
    });
    // back + sides: darker red feathers
    plumage(chestM, sideCard, {
      rx: bodyR[0] * 1.02, ry: bodyR[1] * 1.02, rz: bodyR[2] * 1.02, center: bodyC,
      elTop: 0.85, elBottom: -0.5, rows: 3, azFrom: 1.5, azTo: TAU - 1.5,
      perRow: () => 5, tilt: 0.1, seed: 5, scale: () => 1.15,
    });
    this.chest = new THREE.Mesh(chestM.build(), this.cardMat);
    this.bodyG.add(this.chest);

    // ── head ──
    const [hx, hy, hz] = this.headR;
    if (this.chick) this.headG.position.copy(bodyC);
    else this.headG.position.set(0, bodyC.y + bodyR[1] * 1.28, 0.06);
    this.bodyG.add(this.headG);
    if (!this.chick) {
      const hg = shadedSphere(P.red, P.fire, P.orange, { top: 0.4, front: 0.5, w: 40, h: 30 });
      // warm amber mask around the eyes, like the sheet's face
      const cc = hg.attributes.color as THREE.BufferAttribute, pp = hg.attributes.position as THREE.BufferAttribute;
      const amber = new THREE.Color(P.amber), tmpc = new THREE.Color();
      for (let i = 0; i < pp.count; i++) {
        const x = pp.getX(i), y = pp.getY(i), z = pp.getZ(i);
        if (z <= 0) continue;
        const d = Math.min(Math.hypot(x - 0.42, y - 0.06), Math.hypot(x + 0.42, y - 0.06));
        const k = (1 - smooth(0.22, 0.42, d)) * 0.75;
        tmpc.setRGB(cc.getX(i), cc.getY(i), cc.getZ(i)).lerp(amber, k);
        cc.setXYZ(i, tmpc.r, tmpc.g, tmpc.b);
      }
      const head = new THREE.Mesh(hg, coreMat);
      head.scale.set(hx, hy, hz);
      ol.add(head);
      this.headG.add(head);
      const hm = new Merger();
      // neck ruff hides the seam between head and body
      const ruffCard = this.card({ len: 0.2, width: 0.16, base: P.red, mid: P.fire, tip: P.orange });
      plumage(hm, ruffCard, { rx: hx, ry: hy, rz: hz, center: v3(0, 0, 0), elTop: -0.35, elBottom: -0.75, rows: 2, azFrom: -2.6, azTo: 2.6, perRow: () => 9, tilt: 0.2, seed: 3 });
      // back of the head
      const backCard = this.card({ len: 0.18, width: 0.15, base: P.deep, mid: P.red, tip: P.fire });
      plumage(hm, backCard, { rx: hx, ry: hy, rz: hz, center: v3(0, 0, 0), elTop: 0.6, elBottom: -0.2, rows: 3, azFrom: 1.7, azTo: TAU - 1.7, perRow: () => 6, tilt: 0.15, seed: 4 });
      // crown: small feathers sweeping up and back towards the crest
      const crownCard = this.card({ len: 0.17, width: 0.15, profile: "flame", base: P.red, mid: P.fire, tip: P.orange, fold: 0.25 });
      plumage(hm, crownCard, { rx: hx, ry: hy, rz: hz, center: v3(0, 0, 0), elTop: 0.55, elBottom: 1.2, rows: 3, azFrom: -1.25, azTo: 1.25, perRow: (r) => 6 - r, tilt: 0.25, seed: 13, dirBias: v3(0, 2.2, -0.6) });
      // cheek tufts sweeping out and back
      for (const s of [1, -1] as const) {
        for (let i = 0; i < 3; i++) {
          const el = 0.0 - i * 0.22, az = s * (1.05 + i * 0.12);
          const { p, n } = ellipsoidAt(hx, hy, hz, az, el);
          const g = this.card({ len: 0.24 - i * 0.03, width: 0.15, base: P.fire, mid: P.orange, tip: P.yellow, sweep: -0.15 * s });
          hm.add(g, cardMatrix(p.addScaledVector(n, 0.01), n.clone().add(v3(0, 0, 0.6)).normalize(), v3(s, -0.25 - i * 0.2, -0.6), 1, 0, 0.35));
        }
      }
      // feathered "V" between the eyes down to the beak
      const vCard = this.card({ len: 0.16, width: 0.12, base: P.orange, mid: P.amber, tip: P.gold, rim: P.fire });
      for (const s of [1, -1] as const) {
        const { p, n } = ellipsoidAt(hx, hy, hz, s * 0.16, 0.28);
        hm.add(vCard, cardMatrix(p.addScaledVector(n, 0.012), n, v3(-s * 0.5, -1, 0.3), 1, 0, 0.1));
      }
      const headFeathers = new THREE.Mesh(hm.build(), this.cardMat);
      this.headG.add(headFeathers);
    }

    // ── eyes ──
    const eyeR = this.chick ? 0.18 : lerp(0.2, 0.19, m);
    const eAz = this.chick ? 0.36 : 0.42, eEl = this.chick ? 0.22 : 0.08;
    for (const s of [1, -1] as const) {
      const { p, n } = ellipsoidAt(hx, hy, hz, eAz * s, eEl);
      const eye = new ShaderEye(mats, {
        r: eyeR, up: 0.74, low: 0.62, outer: this.chick ? 0.04 : 0.12, inner: this.chick ? 0.02 : -0.04,
        sclera: "#FFF8EC", irisOuter: "#8A3A06", irisInner: "#FDB022", pupil: "#170703", lash: "#3B0904", lowerLine: "#B4410E",
        iris: 0.7, pupilR: 0.4, lashW: 0.15, wing: this.chick ? 0.1 : 0.22, curve: 0.3,
      }, s);
      eye.group.position.copy(p).addScaledVector(n, 0.004);
      eye.group.quaternion.setFromUnitVectors(v3(0, 0, 1), n.clone().add(v3(0, 0, 1.1)).normalize());
      this.headG.add(eye.group);
      this.eyes.push(eye);
      // feather brow (the chick has none — it stays round and sweet)
      if (this.chick) continue;
      const bg = this.card({ len: eyeR * 1.9, width: eyeR * 0.55, profile: "blade", base: P.maroon, mid: P.deep, tip: P.red, fold: 0.3, rib: undefined, rim: undefined });
      const brow = new THREE.Mesh(bg, this.cardMat);
      const bp = p.clone().addScaledVector(n, 0.02).add(v3(-s * eyeR * 0.85, eyeR * 1.05, 0));
      brow.position.copy(bp);
      brow.quaternion.copy(eye.group.quaternion);
      const base = -s * (Math.PI / 2 - 0.12);
      brow.rotateZ(base);
      this.headG.add(brow);
      this.brows.push({ mesh: brow, side: s, y0: bp.y, base });
    }

    // ── gold diamond on the forehead ──
    if (!this.chick) {
      const gold = mats.skin(P.gold, { rough: 0.25, metal: 0.65, emissive: P.amber, emissiveIntensity: 0.25 });
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(1, 0), gold);
      const fp = ellipsoidAt(hx, hy, hz, 0, 0.5);
      gem.position.copy(fp.p).addScaledVector(fp.n, 0.02);
      gem.scale.set(0.055, 0.085, 0.025);
      gem.lookAt(gem.position.clone().add(fp.n));
      const inner = new THREE.Mesh(new THREE.OctahedronGeometry(1, 0), mats.skin(P.orange, { rough: 0.2, emissive: P.orange, emissiveIntensity: 0.4 }));
      inner.scale.set(0.55, 0.55, 1.3);
      gem.add(inner);
      this.headG.add(gem);
    }

    // ── crest: ornate flame feathers ──
    {
      const cm = new Merger();
      const top = ellipsoidAt(hx, hy, hz, 0, this.chick ? 1.2 : 1.0);
      const base = top.p.clone().add(v3(0, -0.02, -0.02));
      const k = this.chick ? 0.6 : lerp(0.85, 1.2, m) * (stage >= 4 ? 1.12 : 1);
      // centre flame + inner flame
      cm.add(this.card({ len: 0.44 * k, width: 0.22 * k, profile: "flame", base: P.red, mid: P.orange, tip: P.yellow, rim: P.deep, fold: 0.35 }), cardMatrix(base, v3(0, 0.15, 1).normalize(), v3(0, 1, -0.15), 1, 0, 0));
      cm.add(this.card({ len: 0.26 * k, width: 0.12 * k, profile: "flame", base: P.amber, mid: P.gold, tip: P.pale, rim: P.orange, fold: 0.3 }), cardMatrix(base.clone().add(v3(0, 0.03, 0.03)), v3(0, 0.15, 1).normalize(), v3(0, 1, -0.1), 1, 0, 0));
      // side flames curling outward, then back
      const sides: [number, number, number][] = this.chick ? [[0.5, 0.3, 0]] : [[0.42, 0.36, 0.05], [0.95, 0.3, 0.02], [1.35, 0.24, -0.08]];
      for (const s of [1, -1] as const) {
        sides.forEach(([ang, len, dz], i) => {
          const g = this.card({ len: len * k, width: 0.15 * k, profile: "flame", base: P.red, mid: P.fire, tip: P.gold, rim: P.deep, sweep: 0.25 * s, fold: 0.3 });
          const at = base.clone().add(v3(s * (0.04 + i * 0.05), -0.02 - i * 0.04, dz));
          cm.add(g, cardMatrix(at, v3(s * 0.25, 0.2, 1).normalize(), v3(Math.sin(ang) * s, Math.cos(ang), -0.2), 1, 0, 0));
        });
      }
      // swept-back crest feathers (side view)
      if (!this.chick) {
        for (let i = 0; i < 3; i++) {
          const g = this.card({ len: (0.34 - i * 0.05) * k, width: 0.14 * k, profile: "flame", base: P.deep, mid: P.red, tip: P.orange, bend: 0.4 });
          cm.add(g, cardMatrix(base.clone().add(v3(0, -0.04 - i * 0.04, -0.08 - i * 0.07)), v3(1, 0, 0), v3(0, 0.75, -1), 1, 0, 0));
          cm.add(g, cardMatrix(base.clone().add(v3(0, -0.04 - i * 0.04, -0.08 - i * 0.07)), v3(-1, 0, 0), v3(0, 0.75, -1), 1, 0, 0));
        }
      }
      this.crest.add(new THREE.Mesh(cm.build(), this.cardMat));
      this.headG.add(this.crest);
      if (stage >= 4) {
        this.crestFlame = new Flame(mats, FIRE.warm, stage === 5 ? 0.34 : 0.22, 0.16, 4);
        this.crestFlame.group.position.copy(base).add(v3(0, 0.38 * k, -0.06));
        this.crestFlame.group.userData.noBounds = true;
        this.headG.add(this.crestFlame.group);
      }
    }

    // ── beak: golden, hooked ──
    {
      const beakMat = mats.skin(0xffffff, { vc: true, rough: 0.32 });
      const bl = this.chick ? 0.16 : 0.2;
      const up = new TaperTube(10, 10, (t) => bl * 0.42 * Math.pow(1 - t, 0.8) + 0.004, beakMat, 1.25);
      up.update([v3(0, 0.0, -0.03), v3(0, 0.0, bl * 0.42), v3(0, -bl * 0.25, bl * 0.78), v3(0, -bl * 0.62, bl * 0.82)]);
      up.paintAlong([[0, "#FFD666"], [0.5, P.beak], [1, P.beakTip]]);
      const low = new TaperTube(6, 8, (t) => bl * 0.26 * Math.pow(1 - t, 0.8) + 0.003, beakMat, 1.0);
      low.update([v3(0, -bl * 0.14, -0.02), v3(0, -bl * 0.26, bl * 0.34), v3(0, -bl * 0.34, bl * 0.52)]);
      low.paintAlong([[0, "#F5B021"], [1, "#C2620A"]]);
      ol.add(up.mesh, { scale: 1, t: 0.009 });
      ol.add(low.mesh, { scale: 1, t: 0.008 });
      this.beakUp.add(up.mesh);
      this.beakLow.add(low.mesh);
      this.disposables.push(up, low);
      const fr = ellipsoidAt(hx, hy, hz, 0, this.chick ? 0.02 : -0.14);
      const root = new THREE.Group();
      root.position.copy(fr.p).addScaledVector(fr.n, -0.02);
      root.add(this.beakUp, this.beakLow);
      this.beakTip.position.set(0, -bl * 0.3, bl * 0.9);
      root.add(this.beakTip);
      this.headG.add(root);
    }

    // ── wings ──
    const span = this.chick ? 0.38 : lerp(0.62, 1.05, m) * (stage >= 4 ? 1.1 : 1);
    for (const s of [1, -1] as const) {
      const wm = new Merger();
      this.buildWing(wm, s, span);
      const wing = new THREE.Mesh(wm.build(), this.cardMat);
      const pivot = new THREE.Group();
      pivot.position.set(s * (this.chick ? 0.46 : bodyR[0] * 0.8), this.chick ? 0.62 : bodyC.y + bodyR[1] * 0.55, -0.06);
      pivot.rotation.order = "YXZ";
      pivot.add(wing);
      const flames: Flame[] = [];
      if (stage >= 4) {
        for (let i = 0; i < (stage === 5 ? 3 : 2); i++) {
          const f = new Flame(mats, FIRE.warm, 0.22 + (stage === 5 ? 0.1 : 0), 0.14, 20 + i * 3 + s);
          f.group.position.set(s * span * (0.75 + i * 0.12), span * (0.5 + i * 0.05), 0.04);
          f.group.rotation.z = -s * 0.5;
          f.group.userData.noBounds = true;
          wing.add(f.group);
          flames.push(f);
        }
      }
      this.bodyG.add(pivot);
      this.wings.push({ pivot, side: s, flames });
    }

    // ── tail: long layered flame feathers ──
    {
      const tm = new Merger();
      const n = this.chick ? 3 : stage === 2 ? 5 : 7;
      const len = this.chick ? 0.28 : lerp(0.55, 0.95, m) * (stage >= 4 ? 1.1 : 1);
      const root = this.chick ? v3(0, 0.3, -0.45) : v3(0, bodyC.y - bodyR[1] * 0.55, -bodyR[2] * 0.7);
      const long = this.card({ len, width: 0.3, profile: "feather", base: P.red, mid: P.orange, tip: P.yellow, rim: P.maroon, bend: -0.25 });
      const short = this.card({ len: len * 0.6, width: 0.28, profile: "feather", base: P.deep, mid: P.red, tip: P.orange, rim: P.maroon });
      for (let i = 0; i < n; i++) {
        const f = (i / (n - 1)) * 2 - 1;
        const order = Math.abs(f); // outer feathers first, centre last (on top)
        void order;
        const dir = v3(Math.sin(f * 0.55), -1, -0.45);
        const sc = 1 - Math.abs(f) * 0.28;
        tm.add(long, cardMatrix(root.clone().add(v3(f * 0.06, 0, -Math.abs(f) * 0.02)), v3(f * 0.3, 0.2, 1).normalize(), dir, sc, 0, 0));
      }
      if (!this.chick) {
        for (let i = 0; i < 4; i++) {
          const f = i / 3 * 2 - 1;
          tm.add(short, cardMatrix(root.clone().add(v3(f * 0.08, 0.05, 0.02)), v3(f * 0.3, 0.3, 1).normalize(), v3(Math.sin(f * 0.6), -1, -0.3), 1, 0, 0));
        }
      }
      this.tail.add(new THREE.Mesh(tm.build(), this.cardMat));
      this.bodyG.add(this.tail);
      if (stage >= 3) {
        const tips = stage === 5 ? [-0.4, 0, 0.4] : [0];
        for (const f of tips) {
          const fl = new Flame(mats, FIRE.warm, stage === 5 ? 0.3 : 0.2, 0.14, 40 + f * 10);
          fl.group.position.copy(root).add(v3(Math.sin(f * 0.55) * len, -len * 0.92, -len * 0.42));
          fl.group.rotation.set(Math.PI - 0.4, 0, 0);
          fl.group.userData.noBounds = true;
          this.tail.add(fl.group);
          this.tailFlames.push(fl);
        }
      }
    }

    // ── legs: feathered thighs, golden talons ──
    {
      const fm = new Merger();
      const legM = new Merger();
      const thighCard = this.card({ len: 0.17, width: 0.14, base: P.deep, mid: P.red, tip: P.fire });
      const legTubes: TaperTube[] = [];
      const gold = mats.skin(0xffffff, { vc: true, rough: 0.45 });
      for (const s of [1, -1] as const) {
        const hip = this.chick ? v3(s * 0.2, 0.16, 0.18) : v3(s * 0.17, bodyC.y - bodyR[1] * 0.8, 0.05);
        if (!this.chick) {
          plumage(fm, thighCard, { rx: 0.13, ry: 0.15, rz: 0.13, center: hip, elTop: 0.6, elBottom: -0.6, rows: 3, azFrom: -2.6, azTo: 2.6, perRow: () => 6, tilt: 0.15, seed: 9 + s });
        }
        const foot = v3(s * (this.chick ? 0.2 : 0.19), 0.04, this.chick ? 0.24 : 0.12);
        const shank = new TaperTube(5, 8, (t) => 0.045 - t * 0.008, gold);
        shank.update([hip.clone().add(v3(0, -0.05, 0)), hip.clone().lerp(foot, 0.5), foot]);
        shank.paintAlong([[0, P.gold], [1, P.amber]]);
        legTubes.push(shank);
        for (const a of [-0.5, 0, 0.5, Math.PI]) {
          const back = a === Math.PI;
          const len = back ? 0.08 : 0.15;
          const d = v3(Math.sin(a), 0, Math.cos(a));
          const toe = new TaperTube(5, 6, (t) => 0.034 * (1 - t * 0.35), gold);
          toe.update([foot, foot.clone().addScaledVector(d, len * 0.5).add(v3(0, 0.012, 0)), foot.clone().addScaledVector(d, len)]);
          toe.paintAlong([[0, P.gold], [1, P.amber]]);
          legTubes.push(toe);
          const clawT = new TaperTube(6, 5, (t) => 0.024 * (1 - t) + 0.002, gold);
          const cb = foot.clone().addScaledVector(d, len);
          clawT.update([cb, cb.clone().addScaledVector(d, 0.045).add(v3(0, 0.008, 0)), cb.clone().addScaledVector(d, 0.07).add(v3(0, -0.035, 0))]);
          clawT.paintAlong([[0, "#7A3A0A"], [1, P.claw]]);
          legTubes.push(clawT);
        }
      }
      for (const t of legTubes) {
        legM.add(t.geo, new THREE.Matrix4());
        t.dispose();
      }
      const legs = new THREE.Mesh(legM.build(), gold);
      ol.add(legs, { scale: 1, t: 0.008 });
      this.bodyG.add(legs);
      if (fm.count) this.bodyG.add(new THREE.Mesh(fm.build(), this.cardMat));
    }
  }

  /** One wing as layered cards over a membrane: primaries, secondaries, coverts, marginals. */
  private buildWing(wm: Merger, s: 1 | -1, span: number) {
    const chick = this.chick;
    // leading edge rises steeply up and out (the sheet's raised wings); the
    // folded pose is a pivot rotation of this same geometry
    const edge = (t: number) => v3(s * span * 0.72 * t, span * 0.9 * Math.pow(t, 1.1), 0.02 * t);
    const F = this.card({ len: 1, width: 0.34, base: P.red, mid: P.orange, tip: P.gold, rim: P.maroon, rib: P.amber, rimW: 0.16 });
    const S = this.card({ len: 1, width: 0.38, base: P.red, mid: P.fire, tip: P.amber, rim: P.maroon, rimW: 0.14 });
    const Cv = this.card({ len: 1, width: 0.5, profile: "scale", base: P.deep, mid: P.red, tip: P.orange, rim: P.maroon, fold: 0.15 });
    const Mg = this.card({ len: 1, width: 0.62, profile: "round", base: P.maroon, mid: P.deep, tip: P.red, rim: P.maroon, fold: 0.15 });
    const face = v3(0, 0, 1);
    if (chick) {
      for (let i = 0; i < 4; i++) {
        const t = 0.15 + i * 0.25;
        wm.add(Cv, cardMatrix(edge(t), face, v3(s * (0.3 + t * 0.6), -1, 0), 0.26 - i * 0.02, 0, 0));
      }
      return;
    }
    const tips: THREE.Vector3[] = [];
    // primaries: fan from the wrist to the tip, outer ones point up and out
    const np = 8;
    for (let i = 0; i < np; i++) {
      const f = i / (np - 1);
      const t = 0.42 + f * 0.58;
      const ang = lerp(-0.85, 1.05, f); // radians from "straight out"
      const dir = v3(s * Math.cos(ang), Math.sin(ang), -0.04);
      const len = span * lerp(0.55, 0.78, Math.sin(f * Math.PI * 0.85));
      const at = edge(t).add(v3(0, 0, -0.03 - f * 0.004));
      wm.add(F, cardMatrix(at, face, dir, len, 0, 0.03));
      tips.push(at.clone().addScaledVector(dir.clone().normalize(), len * 0.92));
    }
    // secondaries: along the inner wing, hanging down-out
    const ns = 6;
    for (let i = ns - 1; i >= 0; i--) {
      const t = 0.04 + (i / (ns - 1)) * 0.4;
      const dir = v3(s * (0.25 + t * 0.9), -1, -0.04);
      const len = span * lerp(0.5, 0.56, t);
      const at = edge(t).add(v3(0, 0, -0.02));
      wm.add(S, cardMatrix(at, face, dir, len, 0, 0.03));
      tips.unshift(at.clone().addScaledVector(dir.clone().normalize(), len * 0.9));
    }
    // membrane behind the feathers so the wing reads as one solid shape
    const shape = new THREE.Shape();
    shape.moveTo(0, -0.05);
    for (let k = 0; k <= 10; k++) {
      const p = edge(k / 10);
      shape.lineTo(p.x, p.y);
    }
    for (let k = tips.length - 1; k >= 0; k--) shape.lineTo(tips[k].x * 0.96, tips[k].y * 0.96 + 0.02);
    shape.closePath();
    const mem = new THREE.ShapeGeometry(shape, 4);
    const cols = new Float32Array(mem.attributes.position.count * 3);
    const cm = new THREE.Color(P.fire), cd = new THREE.Color(P.deep);
    for (let k = 0; k < mem.attributes.position.count; k++) {
      const y = mem.attributes.position.getY(k);
      const c = cd.clone().lerp(cm, clamp(0.5 - y / span, 0, 1));
      cols.set([c.r, c.g, c.b], k * 3);
    }
    mem.setAttribute("color", new THREE.BufferAttribute(cols, 3));
    wm.add(mem, new THREE.Matrix4().makeTranslation(0, 0, -0.06));
    mem.dispose();
    // coverts over the inner half
    const nc = 9;
    for (let i = 0; i < nc; i++) {
      const t = 0.03 + (i / (nc - 1)) * 0.78;
      wm.add(Cv, cardMatrix(edge(t).add(v3(0, -0.03, 0.01)), face, v3(s * (0.3 + t * 0.9), -1, 0), span * 0.3, 0, 0.05));
    }
    // marginal coverts along the leading edge
    const nm = 10;
    for (let i = 0; i < nm; i++) {
      const t = 0.02 + (i / (nm - 1)) * 0.74;
      wm.add(Mg, cardMatrix(edge(t).add(v3(0, 0.02, 0.025)), face, v3(s * (0.45 + t), -1, 0), span * 0.17, 0, 0.06));
    }
  }

  // ── life ───────────────────────────────────────────────────────────────
  protected idle(t: number) {
    const p = this.pose;
    p.y += (Math.sin(t * Math.PI * 2 / 2.2) * 0.5 + 0.5) * (this.chick ? 0.03 : 0.016);
    p.breathe += Math.sin(t * 2.6);
    p.headRoll += Math.sin(t * 0.9) * 0.04;
    p.flap += this.stage >= 3 ? Math.sin(t * 2.0) * 0.07 : 0;
  }

  protected apply(t: number) {
    const p = this.pose, e = this.e;
    this.bodyG.rotation.set(p.lean, 0, p.roll);
    const br = 1 + p.breathe * 0.012 + p.puff * 0.1;
    this.chest.scale.set(br, 1 + p.breathe * 0.006, br);
    this.headG.rotation.set(p.headPitch - e.lookY * 0.14, p.headYaw + e.lookX * (this.chick ? 0.12 : 0.3), p.headRoll);
    for (const eye of this.eyes) eye.set(this.eyeLook(eye.side));
    for (const b of this.brows) {
      b.mesh.position.y = b.y0 + e.browY * 0.03 + b.side * e.browAsym * 0.025;
      b.mesh.rotation.z = b.base + b.side * e.browTilt * 0.3;
    }
    this.beakLow.rotation.x = p.beak * 0.6;
    this.beakUp.rotation.x = -p.beak * 0.12;
    this.crest.scale.setScalar(1 + p.blaze * 0.12 + p.crestUp * 0.08);
    this.crest.rotation.x = Math.sin(t * 2.3) * 0.02 - p.blaze * 0.05;
    if (this.crestFlame) {
      this.crestFlame.power = 1 + p.blaze * 0.8;
      this.crestFlame.update(t);
    }
    for (const w of this.wings) {
      const sp = clamp(p.spread, 0, 1.4);
      const flap = p.flap;
      // folded: down along the side, swept back; spread: the built pose
      const z = lerp(-1.75, 0, Math.min(1, sp)) + (sp > 1 ? (sp - 1) * 0.5 : 0) + flap;
      const y = lerp(-1.0, 0, Math.min(1, sp));
      const x = lerp(0.25, 0, Math.min(1, sp));
      w.pivot.rotation.set(x, w.side * y, w.side * z);
      for (const f of w.flames) {
        f.power = 1 + p.blaze * 0.6;
        f.update(t + w.side);
      }
    }
    this.tail.rotation.set(Math.sin(t * 1.6) * 0.03, Math.sin(t * 1.1) * 0.04, 0);
    for (const f of this.tailFlames) {
      f.power = 1 + p.blaze * 0.5;
      f.update(t);
    }
    this.fireLight.intensity = p.blaze * 9 * (0.85 + 0.15 * Math.sin(t * 31));
  }

  protected ambient(t: number, dt: number) {
    const rate = this.stage === 1 ? 2 : this.stage === 5 ? 10 : 4;
    if (Math.floor(t * rate) !== Math.floor((t - dt) * rate)) {
      const at = this.world(this.crest, v3((this.rand() - 0.5) * 0.3, this.chick ? 0.5 : 0.75, 0));
      this.glowFx.emit({ at, vel: v3(0, 0.7, 0), spread: 0.2, life: 0.9, size: 0.06, sizeEnd: 0.015, color: "#FFF1B8", colorEnd: "#F97316", shape: SHAPE.glow, swirl: 3 });
    }
  }

  // ── actions ────────────────────────────────────────────────────────────
  protected charActions(): Record<string, ActionDef> {
    return {
      fire: {
        dur: 3.3,
        run: (c) => {
          const u = c.u;
          const turn = env(u, 0.0, 0.55, 2.35, 2.9);
          const inhale = env(u, 0.05, 0.6, 0.62, 0.78);
          const blow = env(u, 0.66, 0.8, 2.05, 2.3);
          c.add("spinY", 0.95 * turn);
          c.add("lean", -0.18 * inhale + 0.16 * blow);
          c.add("headPitch", -0.28 * inhale + 0.12 * blow);
          c.add("puff", 1 * inhale);
          c.add("sq", 0.05 * inhale - 0.03 * blow);
          c.add("spread", 0.25 * inhale + 0.35 * blow);
          c.add("flap", Math.sin(u * 18) * 0.06 * blow);
          c.add("beak", 1 * blow + 0.25 * env(u, 2.5, 2.6, 2.8, 3.0));
          c.add("blaze", 1.3 * blow + 0.4 * inhale);
          c.add("x", Math.sin(u * 47) * 0.006 * blow);
          c.face("lidTop", 0, inhale);
          c.face("big", 1.12, inhale);
          c.face("browY", 0.4, inhale);
          c.face("lidTop", 0.28, blow);
          c.face("lidTilt", 0.35, blow);
          c.face("browTilt", 0.7, blow);
          c.face("browY", -0.3, blow);
          c.face("lookX", 0, blow);
          c.face("glow", 0.8, blow);
          const proud = env(u, 2.3, 2.5, 2.95, 3.3);
          c.face("happy", 1, proud);
          c.add("puff", 0.5 * proud);
          c.add("crestUp", proud);
          if (c.every(0.03, 0.08, 0.62)) {
            const tip = this.world(this.beakTip);
            const a = this.rand() * TAU;
            const from = tip.clone().add(v3(Math.cos(a) * 0.55, Math.sin(a) * 0.45, 0.25));
            this.glowFx.emit({ at: from, vel: tip.clone().sub(from).multiplyScalar(2.2), life: 0.42, size: 0.07, sizeEnd: 0.02, color: "#FFE9A8", colorEnd: "#FB923C", shape: SHAPE.star });
          }
          if (u > 0.7 && u < 2.15 && c.w > 0.5) {
            const tip = this.world(this.beakTip);
            const fwd = this.dir(this.beakTip.parent!, v3(0, 0.05, 1));
            fwd.z *= 0.35;
            fwd.normalize();
            for (let i = 0; i < 3; i++) {
              this.glowFx.emit({
                at: tip, vel: fwd.clone().multiplyScalar(2.1 + this.rand() * 0.6), spread: 0.3, jitter: 0.02,
                life: 0.6, size: 0.1, sizeEnd: 0.66, color: "#FFF1B0", colorMid: "#FF6A00", colorEnd: "#B42306", alpha: 0.62, drag: 1.5, gravity: 0.7,
              });
            }
            if (c.every(0.05)) {
              this.softFx.emit({ at: tip.clone().addScaledVector(fwd, 1.0), vel: fwd.clone().multiplyScalar(1.0).add(v3(0, 0.5, 0)), spread: 0.2, life: 1.0, size: 0.35, sizeEnd: 0.9, color: "#4B3B4F", colorEnd: "#2A2030", alpha: 0.26 });
            }
          }
          if (c.at(2.6)) {
            const tip = this.world(this.beakTip);
            for (let i = 0; i < 2; i++) this.softFx.emit({ at: tip, vel: v3(0.1 * (i - 0.5), 0.45, 0.15), life: 1.1, size: 0.12, sizeEnd: 0.45, color: "#8B7C8F", colorEnd: "#3B3340", alpha: 0.5 });
          }
        },
      },
      ruffle: {
        dur: 0.9,
        run: (c) => {
          const k = env(c.u, 0, 0.1, 0.6, 0.9);
          c.add("sq", Math.sin(c.u * 40) * 0.02 * k);
          c.add("roll", Math.sin(c.u * 34) * 0.035 * k);
          c.add("blaze", 0.4 * k);
          c.add("crestUp", k);
        },
      },
      flap: {
        dur: 1.3,
        run: (c) => {
          const k = env(c.u, 0, 0.15, 1.0, 1.3);
          c.add("spread", (this.stage >= 3 ? 0.15 : 0.9) * k);
          c.add("flap", Math.sin(c.u * 14) * 0.3 * k);
          c.add("y", Math.max(0, Math.sin(c.u * 14)) * 0.04 * k);
          c.add("beak", 0.25 * k);
        },
      },
    };
  }
}

void downAlong;
