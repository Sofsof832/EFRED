// lib/companion3d/feathers.ts
// Loose, layered feathers for the painted companions.
//
// A wing or a tail is a fan of strips. Every strip is a sector of the sheet's
// silhouette (measured offline by tools/companion3d/fans.py): two rays from a
// root point, an inner and an outer radius per ray. Here a strip grows into
// a rounded, slightly curled blade with a real thickness, and it is painted
// from the very same place of the sheet it was cut from — so from the front
// the wing is still the drawing, while from every other side it is a stack of
// curved feathers that can lift, fan out and trail behind one another.

import * as THREE from "three";
import type { SheetView } from "./painted";

export interface FanStrip {
  /** root of the feather in the sheet plane (model units) */
  ax: number;
  ay: number;
  /** angular span (rad, counter-clockwise from +x, y up) */
  a0: number;
  a1: number;
  /** outer / inner radius sampled evenly across the span (model units) */
  R: number[];
  I: number[];
  /** position in the fan */
  i: number;
}

export interface FeatherShape {
  /** half thickness at the spine (model units) */
  thick: number;
  /** how far the tip lifts out of the plane (model units, + towards the viewer) */
  curl: number;
  /** the edges sag below the spine by this much (a shallow roof) */
  roof: number;
  /** radial rows */
  rows?: number;
}

export const DEFAULT_SHAPE: FeatherShape = { thick: 0.012, curl: 0.03, roof: 0.006, rows: 9 };

/** which view paints a surface of a feather, and where in that view */
export interface FeatherPaint {
  top: SheetView;
  bottom: SheetView;
  /** a planar fan point → the point of the view's drawing (default: itself) */
  map?: (x: number, y: number) => [number, number];
}

const restOf = (view: SheetView, a: number, b: number): [number, number, number] =>
  view === "back" ? [a, b, -0.3] : view === "left" ? [0.3, b, a] : view === "right" ? [-0.3, b, a] : [a, b, 0.3];
const normalOf = (view: SheetView): [number, number, number] =>
  view === "back" ? [0, 0, -1] : view === "left" ? [1, 0, 0] : view === "right" ? [-1, 0, 0] : [0, 0, 1];

const lerpArr = (a: number[], t: number) => {
  const f = Math.min(Math.max(t, 0), 1) * (a.length - 1);
  const i = Math.min(Math.floor(f), a.length - 2);
  return a[i] + (a[i + 1] - a[i]) * (f - i);
};

/** mean direction of a strip */
export const stripDir = (s: FanStrip) => (s.a0 + s.a1) / 2;
/** tip length (largest outer radius) */
export const stripLen = (s: FanStrip) => Math.max(...s.R);

/**
 * One feather. The geometry lives in the strip's own frame: x along the
 * feather, y across, z out of the sheet plane — so a group turned about its
 * z axis by `stripDir(s)` puts it back where it was drawn. `zOf` bends the
 * whole fan (a cupped wing, a tail swept back) from the *planar* position.
 */
export function featherGeometry(
  s: FanStrip,
  shape: FeatherShape,
  paint: FeatherPaint,
  zOf: (x: number, y: number) => number = () => 0,
  k = 1,
): THREE.BufferGeometry {
  const nu = shape.rows ?? 9;
  const nq = Math.max(8, (s.R.length - 1) * 2);
  const th0 = stripDir(s);
  const cd = Math.cos(th0), sd = Math.sin(th0);
  const cols = nq + 1, rowsN = nu + 1;
  const n = cols * rowsN;
  const pos = new Float32Array(n * 2 * 3);
  const rest = new Float32Array(n * 2 * 3);
  const restN = new Float32Array(n * 2 * 3);
  const map = paint.map ?? ((x: number, y: number) => [x, y] as [number, number]);
  const z0 = zOf(s.ax, s.ay);
  const L = Math.max(...s.R);
  for (let iu = 0; iu < rowsN; iu++) {
    const u = iu / nu;
    // more rows towards the tip, where the outline bends most
    const uu = Math.pow(u, 0.85);
    for (let iq = 0; iq < cols; iq++) {
      const q = (iq / nq) * 2 - 1;
      const t = (q + 1) / 2;
      const th = s.a0 + (s.a1 - s.a0) * t;
      const R = lerpArr(s.R, t), I = Math.min(lerpArr(s.I, t), R * 0.98);
      const rho = I + (R - I) * uu;
      // planar offset from the root, in the sheet plane and in the strip's frame
      const dx = rho * Math.cos(th), dy = rho * Math.sin(th);
      const lx = dx * cd + dy * sd, ly = -dx * sd + dy * cd;
      const wx = s.ax + dx, wy = s.ay + dy;
      // rounded edges and tip: the profile closes to nothing at the sides and at the outer end
      const edge = Math.pow(Math.max(0, 1 - q * q), 0.55);
      const tipFall = Math.pow(Math.max(0, 1 - Math.pow(u, 3)), 0.5);
      const h = shape.thick * edge * tipFall;
      const along = rho / Math.max(L, 1e-6);
      const zc = zOf(wx, wy) - z0 + shape.curl * along * along - shape.roof * q * q;
      const a = iu * cols + iq;
      for (const side of [0, 1]) {
        const idx = (side * n + a) * 3;
        const sign = side === 0 ? 1 : -1;
        pos[idx] = lx * k;
        pos[idx + 1] = ly * k;
        pos[idx + 2] = (zc + sign * h) * k;
        const view = side === 0 ? paint.top : paint.bottom;
        const [pa, pb] = map(wx, wy);
        const r = restOf(view, pa, pb);
        rest[idx] = r[0]; rest[idx + 1] = r[1]; rest[idx + 2] = r[2];
        const nn = normalOf(view);
        restN[idx] = nn[0]; restN[idx + 1] = nn[1]; restN[idx + 2] = nn[2];
      }
    }
  }
  const index: number[] = [];
  for (const side of [0, 1]) {
    const o = side * n;
    for (let iu = 0; iu < nu; iu++) {
      for (let iq = 0; iq < nq; iq++) {
        const a = o + iu * cols + iq, b = a + 1, c = o + (iu + 1) * cols + iq, d = c + 1;
        // e_rho × e_theta = +z, so the upper surface is (a, c, b) / (b, c, d)
        if (side === 0) index.push(a, c, b, b, c, d);
        else index.push(a, b, c, b, d, c);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("rest", new THREE.BufferAttribute(rest, 3));
  g.setAttribute("restN", new THREE.BufferAttribute(restN, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

export interface BladeShape {
  thick: number;
  curl: number;
  roof: number;
  /** width at the root relative to the widest point (0 = a point) */
  base?: number;
  rows?: number;
  cols?: number;
}

/**
 * A single feather blade along +x (root at the origin): widest a third of
 * the way up, closing in a rounded tip, with a roof-shaped cross-section, a
 * curled tip and a real thickness. `map(across, along)` gives the point of
 * the sheet's drawing that paints each spot (the same as the flat cards did).
 */
export function bladeGeometry(
  len: number,
  halfW: number,
  shape: BladeShape,
  paint: { top: SheetView; bottom: SheetView; map: (across: number, along: number) => [number, number] },
  k = 1,
): THREE.BufferGeometry {
  const nu = shape.rows ?? 12, nq = shape.cols ?? 8;
  const cols = nq + 1, rowsN = nu + 1, n = cols * rowsN;
  const pos = new Float32Array(n * 2 * 3), rest = new Float32Array(n * 2 * 3), restN = new Float32Array(n * 2 * 3);
  const base = shape.base ?? 0.45;
  const sm = (a: number, b: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  for (let iu = 0; iu < rowsN; iu++) {
    const u = iu / nu;
    const c = u <= 0.55 ? 1 : Math.sqrt(Math.max(0, 1 - Math.pow((u - 0.55) / 0.45, 2)));
    const w = halfW * (base + (1 - base) * sm(0, 0.4, u)) * c;
    for (let iq = 0; iq < cols; iq++) {
      const q = (iq / nq) * 2 - 1;
      const across = q * w, along = u * len;
      const edge = Math.pow(Math.max(0, 1 - q * q), 0.55);
      const h = shape.thick * edge * Math.pow(Math.max(0, 1 - Math.pow(u, 3)), 0.5);
      const zc = shape.curl * u * u - shape.roof * q * q;
      const a = iu * cols + iq;
      for (const side of [0, 1]) {
        const idx = (side * n + a) * 3;
        pos[idx] = along * k;
        pos[idx + 1] = across * k;
        pos[idx + 2] = (zc + (side === 0 ? h : -h)) * k;
        const view = side === 0 ? paint.top : paint.bottom;
        const [pa, pb] = paint.map(across, along);
        const r = restOf(view, pa, pb);
        rest[idx] = r[0]; rest[idx + 1] = r[1]; rest[idx + 2] = r[2];
        const nn = normalOf(view);
        restN[idx] = nn[0]; restN[idx + 1] = nn[1]; restN[idx + 2] = nn[2];
      }
    }
  }
  const index: number[] = [];
  for (const side of [0, 1]) {
    const o = side * n;
    for (let iu = 0; iu < nu; iu++) {
      for (let iq = 0; iq < nq; iq++) {
        const a = o + iu * cols + iq, b = a + 1, c = o + (iu + 1) * cols + iq, d = c + 1;
        // x is along, y across: e_x × e_y = +z, the upper surface is (a, b, c)
        if (side === 0) index.push(a, c, b, b, c, d);
        else index.push(a, b, c, b, d, c);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("rest", new THREE.BufferAttribute(rest, 3));
  g.setAttribute("restN", new THREE.BufferAttribute(restN, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

/** a damped spring (critically-ish) for the trailing motion of a feather */
export class Spring {
  x = 0;
  v = 0;
  constructor(public k = 90, public c = 11) {}
  step(dt: number, target: number) {
    // sub-steps keep it stable at low frame rates
    const n = Math.max(1, Math.ceil(dt / (1 / 120)));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      this.v += (this.k * (target - this.x) - this.c * this.v) * h;
      this.x += this.v * h;
    }
    return this.x;
  }
}

export interface FanDrive {
  /** angular velocity of the wing / tail the fan hangs on, about z (in the sheet plane) and y (sweep), rad/s */
  velZ: number;
  velY?: number;
  /** extra fan opening (rad from the centre to the outer feathers) */
  open?: number;
  /** a slow, relaxed wave through the fan (0 = still) */
  wave?: number;
  /** a quick shiver (ruffled) */
  shiver?: number;
}

export interface FanFeather {
  group: THREE.Group;
  mesh: THREE.Mesh;
  strip: FanStrip | null;
  dir: number;
  len: number;
  /** -1 … 1 across the fan */
  pos: number;
  lift: Spring;
  turn: Spring;
  twist: Spring;
  phase: number;
  /** the feather's resting pose out of the fan plane: lift (tip towards +z) and twist about its own axis */
  restLift: number;
  restTwist: number;
}

/**
 * The feathers of one wing or tail: groups at their roots, a spring per
 * feather for lift / fan / twist. Add `root` to the part's pivot group.
 */
export class FeatherFan {
  readonly root = new THREE.Group();
  readonly feathers: FanFeather[] = [];
  /** how far the tips trail behind a beat (s) — tuned per character */
  trail = 0.09;
  fan = 1;

  constructor(readonly material: THREE.Material) {}

  /** one feather rooted at `at`, pointing along `dir` (rad in the sheet plane) */
  add(
    geo: THREE.BufferGeometry,
    at: THREE.Vector3,
    dir: number,
    len: number,
    pos: number,
    seed: number,
    strip?: FanStrip,
    rest: { lift?: number; twist?: number } = {},
  ) {
    const g = new THREE.Group();
    g.position.copy(at);
    g.rotation.set(rest.twist ?? 0, -(rest.lift ?? 0), dir, "ZYX");
    const mesh = new THREE.Mesh(geo, this.material);
    mesh.frustumCulled = false;
    g.add(mesh);
    this.root.add(g);
    const jitter = Math.abs(Math.sin(seed * 12.9898 + 78.233) * 43758.5453) % 1;
    const f: FanFeather = {
      group: g, mesh, strip: strip ?? null, dir, len, pos,
      lift: new Spring(70 + 40 * jitter, 9 + 3 * jitter),
      turn: new Spring(55, 8),
      twist: new Spring(80, 10),
      phase: jitter * 6.28,
      restLift: rest.lift ?? 0,
      restTwist: rest.twist ?? 0,
    };
    this.feathers.push(f);
    return f;
  }

  /** a fan cut from the sheet's silhouette (wings, tails) */
  static fromStrips(
    strips: FanStrip[],
    material: THREE.Material,
    shape: FeatherShape,
    paint: FeatherPaint,
    place: (x: number, y: number) => THREE.Vector3,
    zOf: (x: number, y: number) => number,
    k = 1,
    seed = 1,
  ) {
    const fan = new FeatherFan(material);
    const n = strips.length;
    strips.forEach((s, idx) => {
      const pv = place(s.ax, s.ay);
      const at = new THREE.Vector3(pv.x, pv.y, pv.z + zOf(s.ax, s.ay) * k + (idx % 2) * 0.004 * k);
      // each feather has its own thickness / curl, so the fan is not a stamp
      const jit = Math.abs(Math.sin((idx + 1) * 12.9898 + seed * 78.233) * 43758.5453) % 1;
      const sh: FeatherShape = { ...shape, curl: shape.curl * (0.7 + 0.6 * jit), thick: shape.thick * (0.85 + 0.3 * (1 - jit)) };
      fan.add(featherGeometry(s, sh, paint, zOf, k), at, stripDir(s), stripLen(s), n > 1 ? (idx / (n - 1)) * 2 - 1 : 0, seed * 31 + idx, s);
    });
    return fan;
  }

  /** the trailing motion, called every frame */
  update(t: number, dt: number, d: FanDrive) {
    const wave = d.wave ?? 0, shiver = d.shiver ?? 0, open = d.open ?? 0, velY = d.velY ?? 0;
    for (const f of this.feathers) {
      // long, outer feathers lag more
      const lag = 0.5 + 0.5 * Math.min(1.4, f.len);
      const w = Math.sin(t * 1.7 + f.phase + f.pos * 1.6);
      // in the sheet plane the tips trail behind the turning wing; out of it they float up and down.
      // The slow wave travels across the fan (neighbours move almost together), so a resting wing
      // never opens a gap between two feathers; only a beat or a shiver fans them apart.
      const turnT = -d.velZ * this.trail * lag + open * f.pos * this.fan + wave * 0.03 * Math.sin(t * 1.3 + f.pos * 1.4 + f.phase * 0.05) + shiver * 0.022 * Math.sin(t * 33 + f.phase * 2);
      const liftT = -velY * this.trail * lag + wave * 0.07 * w * lag + shiver * 0.05 * Math.sin(t * 38 + f.phase * 3);
      const twT = wave * 0.12 * Math.sin(t * 1.1 + f.phase * 1.7) + shiver * 0.06 * Math.sin(t * 41 + f.phase);
      // a feather never turns far: whatever drives the fan, the targets stay in a believable range
      const lift = f.lift.step(dt, Math.min(0.8, Math.max(-0.8, liftT)));
      const turn = f.turn.step(dt, Math.min(0.9, Math.max(-0.9, turnT)));
      const tw = f.twist.step(dt, Math.min(0.6, Math.max(-0.6, twT)));
      f.group.rotation.set(tw + f.restTwist, -(lift + f.restLift), f.dir + turn, "ZYX");
    }
  }
}

export interface FlexDrive {
  /** angular speed of the beat the membrane hangs on (rad/s, + = the tip swings back) */
  vel: number;
  /** a slow, relaxed ripple from the root to the rim (0 = still) */
  wave?: number;
  /** a quick shiver (flutter) */
  shiver?: number;
}

/**
 * A soft membrane (a moth wing): the patch keeps its plane, but its depth follows
 * the beat — the rim trails behind it and a slow ripple runs from the root to the
 * edge — so the wing is a loose sheet, not a stiff card. The flexing itself runs in
 * the vertex shader (painted.ts, FLEX_VERTEX); this drives its uniform and keeps the
 * one spring the rim lag needs. `material` is a ShaderMaterial with a `uFlex` uniform.
 */
export class Flex {
  private readonly lag = new Spring(48, 7);
  private readonly u: THREE.Vector4;
  /** how far the rim trails behind a beat (s) */
  trail = 0.12;
  /** reach of the membrane from its root (geometry units) */
  readonly reach: number;

  constructor(readonly mesh: THREE.Mesh, material: THREE.ShaderMaterial) {
    const pos = mesh.geometry.getAttribute("position") as THREE.BufferAttribute;
    let reach = 1e-6;
    for (let i = 0; i < pos.count; i++) reach = Math.max(reach, Math.hypot(pos.getX(i), pos.getY(i)));
    this.reach = reach;
    this.u = material.uniforms.uFlex.value as THREE.Vector4;
    this.u.set(0, 0, 0, 1 / reach);
    mesh.material = material;
  }

  update(_t: number, dt: number, d: FlexDrive) {
    const lag = dt > 0 ? this.lag.step(dt, Math.min(0.4, Math.max(-0.4, d.vel * this.trail * this.reach))) : this.lag.x;
    this.u.set(lag, d.wave ?? 0, d.shiver ?? 0, 1 / this.reach);
  }
}
