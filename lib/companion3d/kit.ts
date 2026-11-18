// lib/companion3d/kit.ts
// Building blocks for the 3D companions (see lib/companion3d/README.md).
// Everything here is plain three.js with NO image textures, canvases or DOM —
// the same code runs in a browser (WebGL canvas) and inside the app through
// expo-gl, where there is no Image/canvas to load textures from. Colour comes
// from vertex colours and materials, soft particles from a fragment shader.

import * as THREE from "three";

// ── math ─────────────────────────────────────────────────────────────────
export const TAU = Math.PI * 2;
export const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (e0: number, e1: number, x: number) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};
/** 0 → rises a..b → holds → falls c..d → 0 */
export const env = (u: number, a: number, b: number, c: number, d: number) => smooth(a, b, u) * (1 - smooth(c, d, u));
/** Frame-rate independent exponential approach. */
export const damp = (cur: number, target: number, lambda: number, dt: number) => lerp(cur, target, 1 - Math.exp(-lambda * dt));
/** Smooth pseudo-noise in [-1, 1] — a few incommensurate sines. */
export const noise = (t: number, seed = 0) =>
  Math.sin(t * 1.31 + seed) * 0.5 + Math.sin(t * 2.17 + seed * 1.7) * 0.3 + Math.sin(t * 3.73 + seed * 2.3) * 0.2;
export const easeOutBack = (x: number) => {
  const c1 = 1.70158, c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
};
export const easeInOut = (x: number) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2);
/** Deterministic PRNG so every companion looks the same on every device. */
export function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return (s % 100000) / 100000;
  };
}

// ── colour ───────────────────────────────────────────────────────────────
export const col = (c: THREE.ColorRepresentation) => new THREE.Color(c);

/** Gradient stops [t, colour] → colour at t (t clamped to the stop range). */
export function ramp(stops: [number, THREE.ColorRepresentation][]) {
  const cs = stops.map(([t, c]) => [t, col(c)] as [number, THREE.Color]);
  const out = new THREE.Color();
  return (t: number) => {
    if (t <= cs[0][0]) return out.copy(cs[0][1]);
    for (let i = 1; i < cs.length; i++) {
      if (t <= cs[i][0]) {
        const [t0, c0] = cs[i - 1];
        const [t1, c1] = cs[i];
        return out.copy(c0).lerp(c1, (t - t0) / (t1 - t0));
      }
    }
    return out.copy(cs[cs.length - 1][1]);
  };
}

/** Paint per-vertex colours from position/normal (geometry-local space). */
export function paint(
  geo: THREE.BufferGeometry,
  fn: (p: THREE.Vector3, n: THREE.Vector3) => THREE.Color
) {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  if (!geo.attributes.normal) geo.computeVertexNormals();
  const nor = geo.attributes.normal as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const p = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    n.fromBufferAttribute(nor, i);
    const c = fn(p, n);
    colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return geo;
}

/** Vertical gradient over the geometry's own bounding box (0 = bottom). */
export function paintY(geo: THREE.BufferGeometry, stops: [number, THREE.ColorRepresentation][]) {
  geo.computeBoundingBox();
  const bb = geo.boundingBox!;
  const r = ramp(stops);
  return paint(geo, (p) => r((p.y - bb.min.y) / Math.max(1e-6, bb.max.y - bb.min.y)));
}

/** Front/back gradient by normal: facing +z ("belly") vs. facing away. */
export function paintFront(
  geo: THREE.BufferGeometry,
  back: THREE.ColorRepresentation,
  front: THREE.ColorRepresentation,
  opts: { from?: number; to?: number; yBias?: number; top?: THREE.ColorRepresentation } = {}
) {
  const cb = col(back), cf = col(front), ct = opts.top != null ? col(opts.top) : null;
  const out = new THREE.Color();
  const from = opts.from ?? 0.15, to = opts.to ?? 0.75, yBias = opts.yBias ?? 0;
  geo.computeBoundingBox();
  const bb = geo.boundingBox!;
  return paint(geo, (p, n) => {
    const k = smooth(from, to, n.z + n.y * yBias);
    out.copy(cb).lerp(cf, k);
    if (ct) {
      const ty = (p.y - bb.min.y) / Math.max(1e-6, bb.max.y - bb.min.y);
      out.lerp(ct, smooth(0.55, 1, ty) * 0.55 * (1 - k));
    }
    return out;
  });
}

// ── materials ────────────────────────────────────────────────────────────
// One registry per companion instance so dispose() frees everything.
export class Mats {
  private list: THREE.Material[] = [];
  track<T extends THREE.Material>(m: T): T {
    this.list.push(m);
    return m;
  }
  /** Painted-toy surface: soft standard shading, vertex colours optional. */
  skin(color: THREE.ColorRepresentation, o: { rough?: number; metal?: number; emissive?: THREE.ColorRepresentation; emissiveIntensity?: number; vc?: boolean; side?: THREE.Side; transparent?: boolean; opacity?: number; flat?: boolean } = {}) {
    return this.track(
      new THREE.MeshStandardMaterial({
        color: o.vc ? 0xffffff : color,
        vertexColors: !!o.vc,
        roughness: o.rough ?? 0.58,
        metalness: o.metal ?? 0,
        emissive: o.emissive ?? 0x000000,
        emissiveIntensity: o.emissiveIntensity ?? 1,
        side: o.side ?? THREE.FrontSide,
        transparent: !!o.transparent,
        opacity: o.opacity ?? 1,
        flatShading: !!o.flat,
      })
    );
  }
  /** Unlit colour — mouths, flames, glows. */
  basic(color: THREE.ColorRepresentation, o: { vc?: boolean; transparent?: boolean; opacity?: number; additive?: boolean; side?: THREE.Side; depthWrite?: boolean; offset?: number } = {}) {
    const m = this.track(
      new THREE.MeshBasicMaterial({
        color: o.vc ? 0xffffff : color,
        vertexColors: !!o.vc,
        transparent: !!o.transparent || !!o.additive,
        opacity: o.opacity ?? 1,
        blending: o.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
        side: o.side ?? THREE.FrontSide,
        depthWrite: o.depthWrite ?? !(o.transparent || o.additive),
      })
    );
    if (o.offset) {
      m.polygonOffset = true;
      m.polygonOffsetFactor = -o.offset;
      m.polygonOffsetUnits = -o.offset;
    }
    return m;
  }
  /** Inverted-hull outline: back faces pushed out along the normal. */
  outline(color: THREE.ColorRepresentation, thickness: number) {
    return this.track(
      new THREE.ShaderMaterial({
        uniforms: { uColor: { value: col(color) }, uThick: { value: thickness } },
        vertexShader: `
          uniform float uThick;
          void main() {
            vec3 p = position + normal * uThick;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
          }`,
        fragmentShader: `
          uniform vec3 uColor;
          void main() {
            gl_FragColor = vec4(uColor, 1.0);
            #include <colorspace_fragment>
          }`,
        side: THREE.BackSide,
      })
    );
  }
  dispose() {
    for (const m of this.list) m.dispose();
    this.list = [];
  }
}

// ── geometry ─────────────────────────────────────────────────────────────

/** Average normals of coincident vertices — gives faceted/extruded meshes a
 *  gap-free outline hull without changing how the mesh itself is shaded. */
export function smoothNormalsCopy(src: THREE.BufferGeometry) {
  const geo = src.clone();
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const nor = geo.attributes.normal as THREE.BufferAttribute;
  const acc = new Map<string, THREE.Vector3>();
  const key = (i: number) => `${pos.getX(i).toFixed(3)},${pos.getY(i).toFixed(3)},${pos.getZ(i).toFixed(3)}`;
  const n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    const k = key(i);
    n.fromBufferAttribute(nor, i);
    const a = acc.get(k);
    if (a) a.add(n);
    else acc.set(k, n.clone());
  }
  for (let i = 0; i < pos.count; i++) {
    const a = acc.get(key(i))!;
    const v = a.clone().normalize();
    nor.setXYZ(i, v.x, v.y, v.z);
  }
  nor.needsUpdate = true;
  return geo;
}

/** Faceted ("crystal") version of a geometry: per-face normals, no shared vertices. */
export function facet(src: THREE.BufferGeometry) {
  const g = src.index ? src.toNonIndexed() : src.clone();
  g.computeVertexNormals();
  return g;
}

/** Attach an outline hull to a mesh (shares or smooth-copies the geometry). */
export function outlineMesh(mesh: THREE.Mesh, mat: THREE.Material, smoothCopy = false) {
  const geo = smoothCopy ? smoothNormalsCopy(mesh.geometry as THREE.BufferGeometry) : (mesh.geometry as THREE.BufferGeometry);
  const o = new THREE.Mesh(geo, mat);
  o.name = "outline";
  o.raycast = () => {};
  mesh.add(o);
  return o;
}

/** Teardrop flame profile, base at y=0, tip at y=1. */
export function flameGeometry(seg = 10) {
  const pts: THREE.Vector2[] = [];
  const n = 16;
  for (let i = 0; i <= n; i++) {
    const y = i / n;
    const r = 0.5 * Math.pow(Math.sin(Math.PI * y), 0.6) * Math.pow(1 - y, 0.8);
    pts.push(new THREE.Vector2(Math.max(0.0001, r), y));
  }
  pts[0].x = 0.0001;
  return new THREE.LatheGeometry(pts, seg);
}

export function heartShape(s = 1) {
  const sh = new THREE.Shape();
  sh.moveTo(0, -0.55 * s);
  sh.bezierCurveTo(-0.15 * s, -0.4 * s, -0.62 * s, -0.12 * s, -0.55 * s, 0.18 * s);
  sh.bezierCurveTo(-0.48 * s, 0.5 * s, -0.08 * s, 0.52 * s, 0, 0.25 * s);
  sh.bezierCurveTo(0.08 * s, 0.52 * s, 0.48 * s, 0.5 * s, 0.55 * s, 0.18 * s);
  sh.bezierCurveTo(0.62 * s, -0.12 * s, 0.15 * s, -0.4 * s, 0, -0.55 * s);
  return sh;
}

export function heartGeometry(size = 0.2, depth = 0.08) {
  const g = new THREE.ExtrudeGeometry(heartShape(size), {
    depth,
    bevelEnabled: true,
    bevelThickness: depth * 0.6,
    bevelSize: size * 0.12,
    bevelSegments: 3,
    curveSegments: 14,
  });
  g.center();
  return g;
}

/** 4-point "glint" star as a flat shape. */
export function starShape(r = 1, inner = 0.28) {
  const sh = new THREE.Shape();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + Math.PI / 2;
    const rr = i % 2 === 0 ? r : r * inner;
    const x = Math.cos(a) * rr, y = Math.sin(a) * rr;
    if (i === 0) sh.moveTo(x, y);
    else sh.lineTo(x, y);
  }
  sh.closePath();
  return sh;
}

/** Crescent moon (lit side on the left, opening to the right). */
export function crescentShape(r = 1, cut = 0.82, off = 0.45) {
  const d = off * r, r2 = cut * r;
  const xi = (r * r - r2 * r2 + d * d) / (2 * d);
  const yi = Math.sqrt(Math.max(0, r * r - xi * xi));
  const tTop = Math.atan2(yi, xi), tBot = TAU - tTop;
  const fTop = Math.atan2(yi, xi - d), fBot = Math.atan2(-yi, xi - d) + TAU;
  const sh = new THREE.Shape();
  const n = 24;
  for (let i = 0; i <= n; i++) {
    const a = tTop + ((tBot - tTop) * i) / n;
    const x = Math.cos(a) * r, y = Math.sin(a) * r;
    if (i === 0) sh.moveTo(x, y);
    else sh.lineTo(x, y);
  }
  for (let i = 1; i < n; i++) {
    const a = fBot + ((fTop - fBot) * i) / n;
    sh.lineTo(d + Math.cos(a) * r2, Math.sin(a) * r2);
  }
  sh.closePath();
  return sh;
}

/**
 * A tube along a CatmullRom curve whose radius follows `radius(t)`, rebuilt
 * in place whenever `update(points)` is called — tails, smoke, horns.
 */
export class TaperTube {
  readonly geo = new THREE.BufferGeometry();
  readonly mesh: THREE.Mesh;
  private pos: Float32Array;
  private nor: Float32Array;
  private readonly rings: number;
  constructor(
    readonly segs: number,
    readonly radial: number,
    readonly radius: (t: number) => number,
    mat: THREE.Material,
    readonly squash = 1 // radial y/x ratio (flat ribbons < 1)
  ) {
    this.rings = segs + 1;
    const vCount = this.rings * (radial + 1) + 2;
    this.pos = new Float32Array(vCount * 3);
    this.nor = new Float32Array(vCount * 3);
    const idx: number[] = [];
    for (let i = 0; i < segs; i++) {
      for (let j = 0; j < radial; j++) {
        const a = i * (radial + 1) + j;
        const b = (i + 1) * (radial + 1) + j;
        idx.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
    const c0 = this.rings * (radial + 1);
    const c1 = c0 + 1;
    for (let j = 0; j < radial; j++) {
      idx.push(c0, j + 1, j);
      const last = segs * (radial + 1);
      idx.push(c1, last + j, last + j + 1);
    }
    this.geo.setIndex(idx);
    this.geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute("normal", new THREE.BufferAttribute(this.nor, 3));
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
  }
  private curve = new THREE.CatmullRomCurve3([new THREE.Vector3(), new THREE.Vector3(0, 1, 0)]);
  private centers: THREE.Vector3[] = [];
  private tmpT = new THREE.Vector3();
  private N = new THREE.Vector3();
  private B = new THREE.Vector3();
  private q = new THREE.Quaternion();
  private prevT = new THREE.Vector3();
  /** Rebuild along new control points (cheap enough to call every frame). */
  update(points: THREE.Vector3[]) {
    this.curve.points = points;
    const { segs, radial, pos, nor } = this;
    const C = this.centers;
    while (C.length <= segs) C.push(new THREE.Vector3());
    // ring centres (parametric, no arc-length remap — fine for these short curves)
    for (let i = 0; i <= segs; i++) this.curve.getPoint(i / segs, C[i]);
    for (let i = 0; i <= segs; i++) {
      // tangent by central difference of the samples we already have
      const a = C[Math.max(0, i - 1)], b = C[Math.min(segs, i + 1)];
      this.tmpT.subVectors(b, a);
      if (this.tmpT.lengthSq() < 1e-12) this.tmpT.copy(this.prevT.lengthSq() ? this.prevT : new THREE.Vector3(0, 1, 0));
      this.tmpT.normalize();
      if (i === 0) {
        const ref = Math.abs(this.tmpT.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
        this.N.crossVectors(this.tmpT, ref).normalize();
      } else {
        this.q.setFromUnitVectors(this.prevT, this.tmpT);
        this.N.applyQuaternion(this.q).normalize();
      }
      this.prevT.copy(this.tmpT);
      this.B.crossVectors(this.tmpT, this.N).normalize();
      const P = C[i];
      const r = this.radius(i / segs);
      for (let j = 0; j <= radial; j++) {
        const ang = (j / radial) * TAU;
        const cx = Math.cos(ang), cy = Math.sin(ang) * this.squash;
        const nx = this.N.x * cx + this.B.x * cy;
        const ny = this.N.y * cx + this.B.y * cy;
        const nz = this.N.z * cx + this.B.z * cy;
        const k = (i * (radial + 1) + j) * 3;
        pos[k] = P.x + nx * r;
        pos[k + 1] = P.y + ny * r;
        pos[k + 2] = P.z + nz * r;
        const l = Math.hypot(nx, ny, nz) || 1;
        nor[k] = nx / l; nor[k + 1] = ny / l; nor[k + 2] = nz / l;
      }
      if (i === 0 || i === segs) {
        const k = (this.rings * (radial + 1) + (i === 0 ? 0 : 1)) * 3;
        pos[k] = P.x; pos[k + 1] = P.y; pos[k + 2] = P.z;
        const sgn = i === 0 ? -1 : 1;
        nor[k] = this.tmpT.x * sgn; nor[k + 1] = this.tmpT.y * sgn; nor[k + 2] = this.tmpT.z * sgn;
      }
    }
    (this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.normal as THREE.BufferAttribute).needsUpdate = true;
  }
  /** Point along the last laid-out curve (t 0..1), no allocation. */
  pointAt(t: number, out: THREE.Vector3) {
    return this.curve.getPoint(t, out);
  }
  /** Vertex colours along the tube (t = 0 at the root). Call after update(). */
  paintAlong(stops: [number, THREE.ColorRepresentation][]) {
    const r = ramp(stops);
    const count = (this.geo.attributes.position as THREE.BufferAttribute).count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i <= this.segs; i++) {
      const c = r(i / this.segs);
      for (let j = 0; j <= this.radial; j++) {
        const k = (i * (this.radial + 1) + j) * 3;
        colors[k] = c.r; colors[k + 1] = c.g; colors[k + 2] = c.b;
      }
    }
    const c0 = r(0), c1 = r(1);
    const k0 = this.rings * (this.radial + 1) * 3;
    colors[k0] = c0.r; colors[k0 + 1] = c0.g; colors[k0 + 2] = c0.b;
    colors[k0 + 3] = c1.r; colors[k0 + 4] = c1.g; colors[k0 + 5] = c1.b;
    this.geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  }
  dispose() {
    this.geo.dispose();
  }
}

/** Point on the front of an ellipsoid (radii rx,ry,rz) at (x, y) + its normal. */
export function onEllipsoid(rx: number, ry: number, rz: number, x: number, y: number) {
  const k = 1 - (x / rx) ** 2 - (y / ry) ** 2;
  const z = rz * Math.sqrt(Math.max(0, k));
  const n = new THREE.Vector3(x / (rx * rx), y / (ry * ry), z / (rz * rz)).normalize();
  return { p: new THREE.Vector3(x, y, z), n };
}

const Z = new THREE.Vector3(0, 0, 1);
/** Orient an object so its +z points along `n`. */
export function faceAlong(o: THREE.Object3D, n: THREE.Vector3) {
  o.quaternion.setFromUnitVectors(Z, n.clone().normalize());
  return o;
}

/** Flat 2D shape wrapped onto a unit sphere (child of a scaled sphere). */
export function decalOnSphere(shape: THREE.Shape, cx: number, cy: number, sx: number, sy: number, lift = 0.006, seg = 16) {
  const g = new THREE.ShapeGeometry(shape, seg);
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = cx + pos.getX(i) * sx;
    const y = cy + pos.getY(i) * sy;
    const z = Math.sqrt(Math.max(0, 1 - x * x - y * y));
    const k = 1 + lift;
    pos.setXYZ(i, x * k, y * k, z * k);
  }
  pos.needsUpdate = true;
  g.computeVertexNormals();
  return g;
}

export function ellipseShape(rx: number, ry: number) {
  const sh = new THREE.Shape();
  sh.absellipse(0, 0, rx, ry, 0, TAU, false, 0);
  return sh;
}

// ── eyes ─────────────────────────────────────────────────────────────────
export interface EyeLook {
  top: number;      // upper lid closure 0..1
  bottom: number;   // lower lid closure 0..1
  tilt: number;     // + = angry (inner corner down)
  lookX: number;
  lookY: number;
  happy: number;    // 0..1 → "^^" arc
  glow: number;     // 0..1 iris glow
  big: number;      // 1 = normal, >1 magnified (glasses)
  pupil: number;    // pupil scale (1 normal, <1 tiny = shocked/sly)
}

export interface EyeOpts {
  r: number;
  iris: THREE.ColorRepresentation;
  irisDark?: THREE.ColorRepresentation;
  pupil?: THREE.ColorRepresentation;
  lid: THREE.ColorRepresentation;
  lidLow?: THREE.ColorRepresentation; // lower lid colour (defaults to lid)
  irisSize?: number;   // angular radius (rad)
  pupilSize?: number;  // angular radius (rad)
  slit?: boolean;      // vertical pupil
  scale?: [number, number, number];
  outline?: THREE.Material;
  lash?: THREE.ColorRepresentation; // lash line on the upper lid
  lashes?: number;     // number of cartoon lashes (0 = none)
  sclera?: THREE.ColorRepresentation;
  glowColor?: THREE.ColorRepresentation;
}

/**
 * One cartoon eye: glossy eyeball, iris/pupil caps that slide over the
 * ball to look around, upper/lower lid shells that rotate shut (blink, sly,
 * angry tilt, squint) and a "^^" arc for laughing.
 */
export class Eye {
  readonly group = new THREE.Group();     // placed on the face
  readonly ball = new THREE.Group();      // scaled eyeball space
  private gaze = new THREE.Group();
  private upper = new THREE.Group();
  private lower = new THREE.Group();
  private arc: THREE.Mesh;
  private irisMat: THREE.MeshStandardMaterial;
  private pupilMesh: THREE.Mesh;
  private shine = new THREE.Group();
  readonly side: number;
  constructor(mats: Mats, readonly o: EyeOpts, side: 1 | -1) {
    this.side = side;
    const r = o.r;
    const sc = o.scale ?? [1, 1.12, 0.62];
    this.ball.scale.set(sc[0], sc[1], sc[2]);
    this.group.add(this.ball);

    const white = new THREE.Mesh(new THREE.SphereGeometry(r, 28, 20), mats.skin(o.sclera ?? 0xffffff, { rough: 0.18 }));
    this.ball.add(white);
    if (o.outline) outlineMesh(white, o.outline);

    // iris + pupil as caps on the ball surface, built facing +z
    const irisA = o.irisSize ?? 0.62;
    const irisGeo = new THREE.SphereGeometry(r * 1.004, 28, 8, 0, TAU, 0, irisA);
    irisGeo.rotateX(Math.PI / 2);
    const irisDark = o.irisDark ?? new THREE.Color(o.iris as THREE.ColorRepresentation).multiplyScalar(0.55);
    paint(irisGeo, (p) => {
      // darker rim, brighter lower half — classic anime/cartoon iris
      const rr = Math.hypot(p.x, p.y) / (r * Math.sin(irisA));
      const c = col(o.iris).lerp(col(irisDark), smooth(0.55, 1, rr) * 0.9);
      c.lerp(col(0xffffff), smooth(0.1, -0.9, p.y / r) * 0.25 * (1 - smooth(0.6, 1, rr)));
      return c;
    });
    this.irisMat = mats.skin(0xffffff, { vc: true, rough: 0.2, emissive: o.glowColor ?? o.iris, emissiveIntensity: 0 });
    const iris = new THREE.Mesh(irisGeo, this.irisMat);
    const pupA = o.pupilSize ?? 0.3;
    const pupGeo = new THREE.SphereGeometry(r * 1.008, 24, 6, 0, TAU, 0, pupA);
    pupGeo.rotateX(Math.PI / 2);
    this.pupilMesh = new THREE.Mesh(pupGeo, mats.skin(o.pupil ?? 0x140a1c, { rough: 0.15 }));
    if (o.slit) this.pupilMesh.scale.set(0.45, 1.25, 1);
    this.gaze.add(iris, this.pupilMesh);
    this.ball.add(this.gaze);

    // highlights stay put (they belong to the light, not the gaze)
    const hlMat = mats.basic(0xffffff);
    const hl1 = new THREE.Mesh(new THREE.SphereGeometry(r * 0.2, 12, 8), hlMat);
    hl1.position.set(-r * 0.3, r * 0.34, r * 0.83);
    hl1.scale.set(1, 1, 0.35);
    const hl2 = new THREE.Mesh(new THREE.SphereGeometry(r * 0.09, 10, 6), hlMat);
    hl2.position.set(r * 0.28, -r * 0.28, r * 0.88);
    hl2.scale.set(1, 1, 0.35);
    this.shine.add(hl1, hl2);
    this.ball.add(this.shine);

    // lids
    const lidMat = mats.skin(o.lid, { rough: 0.6 });
    const lowMat = o.lidLow != null ? mats.skin(o.lidLow, { rough: 0.6 }) : lidMat;
    const up = new THREE.Mesh(new THREE.SphereGeometry(r * 1.06, 28, 12, 0, TAU, 0, Math.PI / 2), lidMat);
    const lo = new THREE.Mesh(new THREE.SphereGeometry(r * 1.05, 28, 12, 0, TAU, Math.PI / 2, Math.PI / 2), lowMat);
    this.upper.add(up);
    this.lower.add(lo);
    if (o.lash) {
      const lashMat = mats.basic(o.lash);
      // lash line = half torus along the upper lid's rim (front half)
      const tor = new THREE.TorusGeometry(r * 1.07, r * 0.075, 6, 24, Math.PI);
      tor.rotateX(Math.PI / 2); // upper half arc → front half of the lid rim (XZ plane, z ≥ 0)
      const lash = new THREE.Mesh(tor, lashMat);
      this.upper.add(lash);
      const n = o.lashes ?? 0;
      const Y = new THREE.Vector3(0, 1, 0);
      for (let i = 0; i < n; i++) {
        // fan towards the outer corner (side > 0 → +x is outer)
        const a = (Math.PI / 2) * (0.25 + (0.6 * i) / Math.max(1, n - 1)) * side;
        const lg = new THREE.ConeGeometry(r * 0.09, r * 0.5, 6);
        lg.translate(0, r * 0.25, 0);
        const l = new THREE.Mesh(lg, lashMat);
        const dir = new THREE.Vector3(Math.sin(a), -0.35, Math.cos(a)).normalize();
        l.position.set(Math.sin(a) * r * 1.06, 0, Math.cos(a) * r * 1.06);
        l.quaternion.setFromUnitVectors(Y, dir);
        this.upper.add(l);
      }
    }
    this.upper.rotation.order = "ZYX";
    this.lower.rotation.order = "ZYX";
    this.ball.add(this.upper, this.lower);

    // "^^" arc, drawn in face space (not squashed with the ball)
    const arcGeo = new THREE.TorusGeometry(r * 0.62, r * 0.13, 8, 20, Math.PI);
    this.arc = new THREE.Mesh(arcGeo, mats.basic(o.pupil ?? 0x1a0d22));
    this.arc.position.set(0, -r * 0.18, r * sc[2] * 0.78);
    this.arc.scale.setScalar(0.001);
    this.group.add(this.arc);
    this.set({ top: 0.12, bottom: 0.08, tilt: 0, lookX: 0, lookY: 0, happy: 0, glow: 0, big: 1, pupil: 1 });
  }
  set(e: EyeLook) {
    const top = clamp(e.top, 0, 1), bottom = clamp(e.bottom, 0, 1);
    // upper lid: −π/2 = tucked away behind the ball, +π/2 = fully shut
    this.upper.rotation.set(-Math.PI / 2 + top * Math.PI * 1.02, 0, e.tilt * this.side);
    this.lower.rotation.set(Math.PI / 2 - bottom * Math.PI, 0, -e.tilt * 0.35 * this.side);
    this.gaze.rotation.set(-e.lookY * 0.38, e.lookX * 0.5, 0);
    this.pupilMesh.scale.setScalar(e.pupil);
    if (this.o.slit) this.pupilMesh.scale.set(0.45 * e.pupil, 1.25 * e.pupil, 1);
    this.irisMat.emissiveIntensity = e.glow * 1.6;
    const h = clamp(e.happy, 0, 1);
    const sc = this.o.scale ?? [1, 1.12, 0.62];
    this.ball.scale.set(sc[0] * e.big, sc[1] * e.big * (1 - h * 0.97), sc[2] * e.big);
    this.ball.visible = h < 0.98;
    const as = smooth(0.35, 1, h);
    this.arc.scale.set(as, as * 0.9, as);
  }
}

// ── mouth ────────────────────────────────────────────────────────────────
export interface MouthShape {
  open: number;   // 0 closed line … 1 wide open
  smile: number;  // −1 frown … 1 big smile
  smirk: number;  // 0 … 1 one-sided (right corner up, fang side)
  width: number;  // multiplier
}

/**
 * Cartoon mouth drawn as strips between an upper and lower lip curve,
 * wrapped onto the (unit-sphere space of a) face surface. Every shape —
 * smile line, open laugh, sly smirk, "o" — is the same topology, so it
 * morphs smoothly instead of swapping meshes.
 */
export class Mouth {
  readonly group = new THREE.Group();
  private N = 22;
  private cavity: THREE.Mesh;
  private tongue: THREE.Mesh;
  private teeth: THREE.Mesh;
  private fang?: THREE.Mesh;
  private lowTeeth?: THREE.Mesh;
  private U: number[] = [];
  private L: number[] = [];
  constructor(
    mats: Mats,
    readonly o: {
      x: number; y: number;    // centre in unit-sphere coords of the parent surface
      halfW: number;           // half width (unit coords, x)
      sy: number;              // y scale correction (parent sx/sy)
      depth?: number;          // how deep it opens (unit coords)
      cavity?: THREE.ColorRepresentation;
      tongue?: THREE.ColorRepresentation;
      fang?: boolean;
      teeth?: boolean;
      lowerTeeth?: boolean;
      line?: number;           // closed line thickness
    }
  ) {
    const strip = (n: number) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(new Float32Array((n + 1) * 2 * 3), 3));
      const idx: number[] = [];
      for (let i = 0; i < n; i++) idx.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2);
      g.setIndex(idx);
      return g;
    };
    this.cavity = new THREE.Mesh(strip(this.N), mats.basic(o.cavity ?? 0x3b0a1e, { offset: 2 }));
    this.tongue = new THREE.Mesh(strip(this.N), mats.basic(o.tongue ?? 0xf472b6, { offset: 3 }));
    this.teeth = new THREE.Mesh(strip(this.N), mats.basic(0xffffff, { offset: 3 }));
    for (const m of [this.cavity, this.tongue, this.teeth]) {
      m.frustumCulled = false;
      this.group.add(m);
    }
    if (o.lowerTeeth) {
      this.lowTeeth = new THREE.Mesh(strip(this.N), mats.basic(0xf4f1ea, { offset: 3 }));
      this.lowTeeth.frustumCulled = false;
      this.group.add(this.lowTeeth);
    }
    this.teeth.visible = o.teeth !== false;
    if (o.fang) {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(9), 3));
      this.fang = new THREE.Mesh(g, mats.basic(0xffffff, { offset: 4, side: THREE.DoubleSide }));
      this.fang.frustumCulled = false;
      this.group.add(this.fang);
    }
    this.set({ open: 0, smile: 0.5, smirk: 0, width: 1 });
  }
  private wrap(attr: THREE.BufferAttribute, i: number, x: number, y: number, lift: number) {
    const X = this.o.x + x, Y = this.o.y + y * this.o.sy;
    const z = Math.sqrt(Math.max(0, 1 - X * X - Y * Y)) * (1 + lift);
    attr.setXYZ(i, X * (1 + lift), Y * (1 + lift), z);
  }
  set(s: MouthShape) {
    const { N } = this;
    const hw = this.o.halfW * s.width * (1 - s.open * 0.12);
    const depth = this.o.depth ?? hw * 0.9;
    const line = this.o.line ?? hw * 0.09;
    for (let i = 0; i <= N; i++) {
      const v = (i / N) * 2 - 1; // −1 … 1 across
      const lift = (s.smile * 0.32 * v * v + s.smirk * 0.42 * Math.max(0, v) * Math.abs(v) - s.smirk * 0.08 * Math.max(0, -v)) * hw;
      const bow = s.open * 0.06 * hw * (1 - v * v);
      const u = lift + bow;
      const gap = line * (0.45 + 0.55 * Math.sqrt(1 - v * v)) + s.open * depth * Math.sqrt(Math.max(0, 1 - v * v)) * (1 - 0.15 * s.smile * v * v);
      this.U[i] = u;
      this.L[i] = u - gap;
    }
    const cav = this.cavity.geometry.attributes.position as THREE.BufferAttribute;
    const ton = this.tongue.geometry.attributes.position as THREE.BufferAttribute;
    const tee = this.teeth.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i <= N; i++) {
      const v = (i / N) * 2 - 1;
      const x = v * hw;
      this.wrap(cav, 2 * i, x, this.U[i], 0.006);
      this.wrap(cav, 2 * i + 1, x, this.L[i], 0.006);
      // tongue: bottom of the cavity, only once the mouth is open
      const tv = clamp(Math.abs(v) / 0.7, 0, 1);
      const th = Math.max(0, s.open - 0.15) * depth * 0.5 * Math.sqrt(Math.max(0, 1 - tv * tv));
      const lt = this.L[i] + Math.min(th, (this.U[i] - this.L[i]) * 0.55);
      this.wrap(ton, 2 * i, x * 0.95, lt, 0.008);
      this.wrap(ton, 2 * i + 1, x * 0.95, this.L[i] + 0.0005, 0.008);
      // teeth: a strip under the upper lip
      const ev = clamp(Math.abs(v) / 0.75, 0, 1);
      const eh = Math.min((this.U[i] - this.L[i]) * 0.3, depth * 0.16) * smooth(0.12, 0.45, s.open) * Math.sqrt(Math.max(0, 1 - ev * ev));
      this.wrap(tee, 2 * i, x * 0.92, this.U[i] - 0.0005, 0.009);
      this.wrap(tee, 2 * i + 1, x * 0.92, this.U[i] - eh, 0.009);
    }
    cav.needsUpdate = ton.needsUpdate = tee.needsUpdate = true;
    if (this.lowTeeth) {
      const lt = this.lowTeeth.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i <= N; i++) {
        const v = (i / N) * 2 - 1;
        const x = v * hw;
        const ev = clamp(Math.abs(v) / 0.7, 0, 1);
        const eh = Math.min((this.U[i] - this.L[i]) * 0.26, depth * 0.13) * smooth(0.2, 0.5, s.open) * Math.sqrt(Math.max(0, 1 - ev * ev));
        this.wrap(lt, 2 * i, x * 0.88, this.L[i] + eh, 0.0095);
        this.wrap(lt, 2 * i + 1, x * 0.88, this.L[i] + 0.0005, 0.0095);
      }
      lt.needsUpdate = true;
    }
    if (this.fang) {
      const i = Math.round(N * 0.73);
      const v = (i / N) * 2 - 1;
      const x = v * hw;
      const fw = hw * 0.13, fh = hw * 0.3 * (0.6 + 0.4 * (1 - s.open));
      const f = this.fang.geometry.attributes.position as THREE.BufferAttribute;
      this.wrap(f, 0, x - fw, this.U[i] + 0.002, 0.011);
      this.wrap(f, 1, x, this.U[i] - fh, 0.011);
      this.wrap(f, 2, x + fw, this.U[i] + 0.002 + s.smirk * 0.01, 0.011);
      f.needsUpdate = true;
      this.fang.visible = s.smirk > 0.15 || s.open > 0.3;
    }
  }
}

// ── soft particles (fire, smoke, sparkles, tears) ───────────────────────
export const SHAPE = { glow: 0, star: 1, drop: 2, ring: 3 } as const;

interface P {
  alive: boolean;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  age: number; life: number;
  s0: number; s1: number;
  c0: THREE.Color; c1: THREE.Color; c2: THREE.Color | null;
  a0: number;
  drag: number; grav: number; shape: number;
  swirl: number;
}

export interface EmitOpts {
  at: THREE.Vector3;
  vel?: THREE.Vector3;
  spread?: number;   // random velocity jitter
  jitter?: number;   // random position jitter
  life?: number;
  size?: number;
  sizeEnd?: number;
  color?: THREE.ColorRepresentation;
  colorMid?: THREE.ColorRepresentation;
  colorEnd?: THREE.ColorRepresentation;
  alpha?: number;
  drag?: number;
  gravity?: number;
  shape?: number;
  swirl?: number;
  count?: number;
}

export class Particles {
  readonly points: THREE.Points;
  private ps: P[] = [];
  private pos: Float32Array;
  private colr: Float32Array;
  private size: Float32Array;
  private alpha: Float32Array;
  private shape: Float32Array;
  private mat: THREE.ShaderMaterial;
  private rand = rng(7);
  constructor(readonly max: number, additive: boolean) {
    this.pos = new Float32Array(max * 3);
    this.colr = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.alpha = new Float32Array(max);
    this.shape = new Float32Array(max);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute("pcolor", new THREE.BufferAttribute(this.colr, 3));
    g.setAttribute("psize", new THREE.BufferAttribute(this.size, 1));
    g.setAttribute("palpha", new THREE.BufferAttribute(this.alpha, 1));
    g.setAttribute("pshape", new THREE.BufferAttribute(this.shape, 1));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 400 } },
      vertexShader: `
        attribute vec3 pcolor; attribute float psize; attribute float palpha; attribute float pshape;
        uniform float uScale;
        varying vec3 vColor; varying float vAlpha; varying float vShape;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = psize * uScale / max(0.1, -mv.z);
          gl_Position = projectionMatrix * mv;
          vColor = pcolor; vAlpha = palpha; vShape = pshape;
        }`,
      fragmentShader: `
        varying vec3 vColor; varying float vAlpha; varying float vShape;
        void main() {
          vec2 p = gl_PointCoord - 0.5;
          float d = length(p) * 2.0;
          float a;
          if (vShape < 0.5) {
            a = 1.0 - smoothstep(0.0, 1.0, d);
            a *= a;
          } else if (vShape < 1.5) {
            vec2 q = abs(p) * 2.0;
            float s = max(0.0, 1.0 - (q.x * 7.0 + q.y)) + max(0.0, 1.0 - (q.y * 7.0 + q.x));
            a = clamp(s + (1.0 - smoothstep(0.0, 0.35, d)), 0.0, 1.0);
          } else if (vShape < 2.5) {
            a = 1.0 - smoothstep(0.7, 1.0, d);
          } else {
            a = smoothstep(0.55, 0.75, d) * (1.0 - smoothstep(0.85, 1.0, d));
          }
          if (a * vAlpha < 0.004) discard;
          gl_FragColor = vec4(vColor, a * vAlpha);
          #include <colorspace_fragment>
        }`,
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 20 : 10;
    for (let i = 0; i < max; i++) {
      this.ps.push({ alive: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 0, life: 1, s0: 0, s1: 0, c0: new THREE.Color(), c1: new THREE.Color(), c2: null, a0: 1, drag: 0, grav: 0, shape: 0, swirl: 0 });
    }
  }
  setScale(pixelsPerUnitAtDist1: number) {
    this.mat.uniforms.uScale.value = pixelsPerUnitAtDist1;
  }
  emit(o: EmitOpts) {
    const n = o.count ?? 1;
    for (let k = 0; k < n; k++) {
      const p = this.ps.find((q) => !q.alive);
      if (!p) return;
      const j = o.jitter ?? 0, s = o.spread ?? 0, r = this.rand;
      p.alive = true;
      p.x = o.at.x + (r() - 0.5) * 2 * j;
      p.y = o.at.y + (r() - 0.5) * 2 * j;
      p.z = o.at.z + (r() - 0.5) * 2 * j;
      p.vx = (o.vel?.x ?? 0) + (r() - 0.5) * 2 * s;
      p.vy = (o.vel?.y ?? 0) + (r() - 0.5) * 2 * s;
      p.vz = (o.vel?.z ?? 0) + (r() - 0.5) * 2 * s;
      p.age = 0;
      p.life = (o.life ?? 1) * (0.75 + r() * 0.5);
      p.s0 = (o.size ?? 0.1) * (0.8 + r() * 0.4);
      p.s1 = (o.sizeEnd ?? o.size ?? 0.1) * (0.8 + r() * 0.4);
      p.c0.set(o.color ?? 0xffffff);
      p.c1.set(o.colorEnd ?? o.color ?? 0xffffff);
      p.c2 = o.colorMid != null ? new THREE.Color(o.colorMid) : null;
      p.a0 = o.alpha ?? 1;
      p.drag = o.drag ?? 0;
      p.grav = o.gravity ?? 0;
      p.shape = o.shape ?? SHAPE.glow;
      p.swirl = (o.swirl ?? 0) * (r() - 0.5) * 2;
    }
  }
  get active() {
    return this.ps.some((p) => p.alive);
  }
  private idleFrames = 0;
  private col = new THREE.Color();
  update(dt: number) {
    if (!this.active) {
      // nothing alive: clear once, then skip the loop and the GPU uploads
      if (this.idleFrames++ > 1) return;
    } else this.idleFrames = 0;
    const c = this.col;
    for (let i = 0; i < this.max; i++) {
      const p = this.ps[i];
      if (p.alive) {
        p.age += dt;
        if (p.age >= p.life) p.alive = false;
      }
      if (!p.alive) {
        this.alpha[i] = 0;
        this.size[i] = 0;
        continue;
      }
      const k = Math.exp(-p.drag * dt);
      p.vx *= k; p.vy *= k; p.vz *= k;
      p.vy += p.grav * dt;
      if (p.swirl) {
        const a = p.swirl * dt;
        const vx = p.vx * Math.cos(a) - p.vz * Math.sin(a);
        p.vz = p.vx * Math.sin(a) + p.vz * Math.cos(a);
        p.vx = vx;
      }
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const u = p.age / p.life;
      this.pos[i * 3] = p.x; this.pos[i * 3 + 1] = p.y; this.pos[i * 3 + 2] = p.z;
      if (p.c2) {
        if (u < 0.5) c.copy(p.c0).lerp(p.c2, u * 2);
        else c.copy(p.c2).lerp(p.c1, (u - 0.5) * 2);
      } else c.copy(p.c0).lerp(p.c1, u);
      this.colr[i * 3] = c.r; this.colr[i * 3 + 1] = c.g; this.colr[i * 3 + 2] = c.b;
      this.size[i] = lerp(p.s0, p.s1, u);
      this.alpha[i] = p.a0 * smooth(0, 0.08, u) * (1 - smooth(0.6, 1, u));
      this.shape[i] = p.shape;
    }
    const g = this.points.geometry;
    (g.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.pcolor as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.psize as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.palpha as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.pshape as THREE.BufferAttribute).needsUpdate = true;
  }
  clear() {
    for (const p of this.ps) p.alive = false;
  }
  dispose() {
    this.points.geometry.dispose();
    this.mat.dispose();
  }
}

// ── flames ───────────────────────────────────────────────────────────────
export const FIRE = {
  warm: [[0, "#FFF8D6"], [0.3, "#FFD84A"], [0.6, "#FF8A1F"], [1, "#E5321A"]] as [number, string][],
  gold: [[0, "#FFFBEA"], [0.3, "#FDE68A"], [0.65, "#F59E0B"], [1, "#D97706"]] as [number, string][],
  lime: [[0, "#F7FEE7"], [0.3, "#D9F99D"], [0.6, "#A3E635"], [1, "#4D7C0F"]] as [number, string][],
  ice: [[0, "#F0FDFA"], [0.35, "#99F6E4"], [0.7, "#2DD4BF"], [1, "#0F766E"]] as [number, string][],
};

/** A flickering two-layer flame (outer + bright core), base at the origin. */
export class Flame {
  readonly group = new THREE.Group();
  private outer: THREE.Mesh;
  private core: THREE.Mesh;
  private seed: number;
  power = 1;
  constructor(mats: Mats, stops: [number, string][], readonly h: number, readonly w: number, seed = 0, geo?: THREE.BufferGeometry) {
    const g = geo ?? flameGeometry(10);
    const og = g.clone();
    paintY(og, stops);
    const cg = g.clone();
    paintY(cg, [[0, stops[0][1]], [0.5, stops[1][1]], [1, stops[2][1]]]);
    this.outer = new THREE.Mesh(og, mats.basic(0xffffff, { vc: true, transparent: true, opacity: 0.92 }));
    this.core = new THREE.Mesh(cg, mats.basic(0xffffff, { vc: true, transparent: true, opacity: 0.95 }));
    this.core.position.set(0, 0.02 * h, 0.04 * w);
    this.outer.renderOrder = 5;
    this.core.renderOrder = 6;
    this.group.add(this.outer, this.core);
    this.seed = seed;
    this.update(0);
  }
  update(t: number) {
    const n1 = noise(t * 3.1, this.seed), n2 = noise(t * 4.3, this.seed + 3);
    const p = this.power;
    const hh = this.h * p * (1 + 0.16 * n1);
    const ww = this.w * Math.sqrt(Math.max(0.01, p)) * (1 - 0.07 * n1);
    this.outer.scale.set(ww, hh, ww);
    this.core.scale.set(ww * 0.55, hh * 0.62, ww * 0.55);
    this.group.rotation.z = 0.13 * n2;
    this.group.rotation.x = 0.06 * noise(t * 2.3, this.seed + 7);
    this.group.visible = p > 0.02;
  }
}

/** Outlines with a constant WORLD thickness regardless of each mesh's scale. */
export class Outliner {
  private cache = new Map<string, THREE.Material>();
  constructor(private mats: Mats, private color: THREE.ColorRepresentation, private worldT = 0.016) {}
  add(mesh: THREE.Mesh, o: { smooth?: boolean; t?: number; scale?: number } = {}) {
    const s = o.scale ?? ((Math.abs(mesh.scale.x) + Math.abs(mesh.scale.y) + Math.abs(mesh.scale.z)) / 3 || 1);
    const th = (o.t ?? this.worldT) / s;
    const key = th.toFixed(5);
    let m = this.cache.get(key);
    if (!m) {
      m = this.mats.outline(this.color, th);
      this.cache.set(key, m);
    }
    return outlineMesh(mesh, m, !!o.smooth);
  }
}

/** Unit sphere with a vertex-colour "fur" shading: lighter on top/front. */
export function shadedSphere(
  dark: THREE.ColorRepresentation,
  mid: THREE.ColorRepresentation,
  light: THREE.ColorRepresentation,
  o: { w?: number; h?: number; front?: number; top?: number } = {}
) {
  const g = new THREE.SphereGeometry(1, o.w ?? 36, o.h ?? 26);
  const r = ramp([[0, dark], [0.5, mid], [1, light]]);
  const fz = o.front ?? 0.35, ty = o.top ?? 0.65;
  return paint(g, (_p, n) => r(clamp(0.5 + n.y * ty * 0.5 + n.z * fz * 0.5, 0, 1)));
}

/** A cylinder spanning two points (straps, cape edges, staffs). */
export function rod(a: THREE.Vector3, b: THREE.Vector3, radius: number, mat: THREE.Material, seg = 10) {
  const len = a.distanceTo(b);
  const g = new THREE.CylinderGeometry(radius, radius, len, seg, 1);
  const m = new THREE.Mesh(g, mat);
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  return m;
}

/** Open cylinder segment with soft cloth folds — capes, robes, collars. */
export function clothGeometry(rTop: number, rBot: number, h: number, thetaStart: number, thetaLen: number, folds = 7, depth = 0.035, hSeg = 8) {
  const g = new THREE.CylinderGeometry(rTop, rBot, h, 48, hSeg, true, thetaStart, thetaLen);
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const th = Math.atan2(x, z);
    const fy = (h / 2 - y) / h; // 0 top … 1 bottom
    const r = Math.hypot(x, z) + depth * Math.sin(th * folds) * fy;
    pos.setXYZ(i, Math.sin(th) * r, y, Math.cos(th) * r);
  }
  g.computeVertexNormals();
  g.translate(0, -h / 2, 0);
  return g;
}

/**
 * Feathered wing outline (root at the origin, span along +x, y up), with a
 * scalloped trailing edge. mirror = −1 builds the right-hand wing.
 */
export function featherWingShape(mirror: 1 | -1, span = 1, chord = 1, feathers = 5) {
  const P = (x: number, y: number) => new THREE.Vector2(x * span * mirror, y * chord);
  const sh = new THREE.Shape();
  const a = P(0, 0.12);
  sh.moveTo(a.x, a.y);
  const b1 = P(0.3, 0.36), b2 = P(0.72, 0.38), b3 = P(1.02, 0.16);
  sh.bezierCurveTo(b1.x, b1.y, b2.x, b2.y, b3.x, b3.y);
  const t0 = P(1.14, -0.02), n0 = P(0.92, -0.08);
  sh.quadraticCurveTo(t0.x, t0.y, n0.x, n0.y);
  for (let i = 0; i < feathers; i++) {
    const f = i / Math.max(1, feathers - 1);
    const tip = P(1.0 - f * 0.78, -0.24 - Math.sin(f * Math.PI * 0.85) * 0.28);
    const notch = P(0.84 - f * 0.78, -0.15 - Math.sin((f + 0.12) * Math.PI * 0.8) * 0.17);
    sh.quadraticCurveTo(tip.x, tip.y, notch.x, notch.y);
  }
  const e = P(0, -0.16);
  sh.lineTo(e.x, e.y);
  sh.lineTo(a.x, a.y);
  return sh;
}

/** Thick, bevelled slab from a shape (wings, plates), centred on z = 0. */
export function slab(shape: THREE.Shape, depth = 0.05, bevel = 0.025, curveSegments = 10) {
  const g = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel * 0.9,
    bevelSegments: 2,
    curveSegments,
  });
  g.translate(0, 0, -depth / 2);
  g.computeVertexNormals();
  return g;
}
