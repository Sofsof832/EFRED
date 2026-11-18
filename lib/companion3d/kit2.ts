// lib/companion3d/kit2.ts
// Detail kit for the character-sheet versions of the companions:
//   - feather / leaf / flame "cards": pointed blades with a centre crease,
//     a gradient from base to tip, a lighter rib and a darker rim (that rim
//     is what gives every feather the crisp drawn edge of the sheets);
//   - Merger: bakes hundreds of cards into ONE mesh (one draw call);
//   - placement helpers to lay cards over a body like scales;
//   - facetedLathe: diamond-faceted low-poly shapes (Saqr);
//   - ShaderEye: almond eyes drawn in a fragment shader (lash line, glossy
//     iris, highlights, blink, squint, angry tilt, wink, ^^) — razor sharp
//     at any size, no textures.
// Like kit.ts: plain three.js, no textures/canvas, runs on expo-gl too.

import * as THREE from "three";
import { Mats, clamp, ramp, smooth, TAU, type EyeLook } from "./kit";

type CR = THREE.ColorRepresentation;

// ── cards ────────────────────────────────────────────────────────────────
export type CardProfile = "leaf" | "feather" | "flame" | "round" | "blade" | "scale";

export interface CardOpts {
  len: number;
  width: number;
  profile?: CardProfile;
  /** centre crease height as a fraction of the half width (V section) */
  fold?: number;
  /** curl along the length, towards −z (back) for positive values */
  bend?: number;
  /** sideways curve of the tip (x), as a fraction of the length */
  sweep?: number;
  segL?: number;
  segW?: number;
  base: CR;
  tip: CR;
  mid?: CR;
  /** midrib colour + relative width (0..1 of the half width) */
  rib?: CR;
  ribW?: number;
  /** rim colour (drawn edge) + relative width */
  rim?: CR;
  rimW?: number;
  /** extra emissive-ish brightness at the tip (multiplies tip colour) */
  tipBoost?: number;
}

function profileW(p: CardProfile, t: number) {
  switch (p) {
    case "leaf":
      return Math.pow(Math.sin(Math.PI * Math.pow(t, 0.85)), 0.72);
    case "feather":
      return (0.42 + 0.58 * smooth(0, 0.32, t)) * Math.pow(Math.max(0, 1 - t), 0.62);
    case "flame":
      return Math.pow(Math.sin(Math.PI * Math.min(1, t * 0.96)), 0.55) * Math.pow(Math.max(0, 1 - t), 0.35);
    case "round":
      return (0.55 + 0.45 * smooth(0, 0.3, t)) * Math.sqrt(Math.max(0, 1 - Math.pow(t, 3.2)));
    case "blade":
      return (0.5 + 0.5 * smooth(0, 0.2, t)) * Math.pow(Math.max(0, 1 - t), 0.85);
    case "scale":
      return (0.7 + 0.3 * smooth(0, 0.4, t)) * Math.pow(Math.max(0, 1 - Math.pow(t, 1.6)), 0.5);
  }
}

/** A single pointed card, base at the origin, tip along +y, face towards +z. */
export function cardGeometry(o: CardOpts) {
  const segL = o.segL ?? 7, segW = o.segW ?? 2;
  const prof = o.profile ?? "feather";
  const cols = 2 * segW + 1;
  const n = (segL + 1) * cols;
  const pos = new Float32Array(n * 3);
  const colr = new Float32Array(n * 3);
  const cBase = new THREE.Color(o.base), cTip = new THREE.Color(o.tip), cMid = o.mid != null ? new THREE.Color(o.mid) : null;
  const cRib = o.rib != null ? new THREE.Color(o.rib) : null, cRim = o.rim != null ? new THREE.Color(o.rim) : null;
  const ribW = o.ribW ?? 0.22, rimW = o.rimW ?? 0.18;
  const c = new THREE.Color();
  const half = o.width / 2;
  for (let i = 0; i <= segL; i++) {
    const t = i / segL;
    const w = profileW(prof, t) * half;
    const yb = t * o.len;
    const bend = (o.bend ?? 0) * t * t * o.len * 0.5;
    const sweep = (o.sweep ?? 0) * t * t * o.len;
    // colour along the length
    if (cMid) {
      if (t < 0.5) c.copy(cBase).lerp(cMid, t * 2);
      else c.copy(cMid).lerp(cTip, (t - 0.5) * 2);
    } else c.copy(cBase).lerp(cTip, Math.pow(t, 0.85));
    if (o.tipBoost) c.multiplyScalar(1 + o.tipBoost * smooth(0.6, 1, t));
    for (let j = 0; j < cols; j++) {
      const s = j / segW - 1; // −1..1
      const k = (i * cols + j) * 3;
      pos[k] = s * w + sweep;
      pos[k + 1] = yb;
      pos[k + 2] = (o.fold ?? 0.25) * (1 - Math.abs(s)) * w - bend;
      const cc = c.clone();
      if (cRib) cc.lerp(cRib, (1 - smooth(0, ribW, Math.abs(s))) * 0.85 * smooth(0.02, 0.2, t) * (1 - smooth(0.85, 1, t)));
      if (cRim) cc.lerp(cRim, smooth(1 - rimW, 1, Math.abs(s)) * 0.9 + smooth(0.9, 1, t) * 0.35);
      colr[k] = cc.r; colr[k + 1] = cc.g; colr[k + 2] = cc.b;
    }
  }
  const idx: number[] = [];
  for (let i = 0; i < segL; i++) {
    for (let j = 0; j < cols - 1; j++) {
      const a = i * cols + j, b = a + cols;
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.BufferAttribute(colr, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// ── merging ──────────────────────────────────────────────────────────────
/** Bake many (geometry, matrix) pairs into one indexed geometry. */
export class Merger {
  private pos: number[] = [];
  private nor: number[] = [];
  private col: number[] = [];
  private idx: number[] = [];
  private v = new THREE.Vector3();
  private nm = new THREE.Matrix3();
  get count() {
    return this.pos.length / 3;
  }
  add(g: THREE.BufferGeometry, m: THREE.Matrix4, tint?: THREE.Color) {
    const base = this.pos.length / 3;
    const P = g.attributes.position as THREE.BufferAttribute;
    if (!g.attributes.normal) g.computeVertexNormals();
    const N = g.attributes.normal as THREE.BufferAttribute;
    const C = g.attributes.color as THREE.BufferAttribute | undefined;
    this.nm.getNormalMatrix(m);
    for (let i = 0; i < P.count; i++) {
      this.v.fromBufferAttribute(P, i).applyMatrix4(m);
      this.pos.push(this.v.x, this.v.y, this.v.z);
      this.v.fromBufferAttribute(N, i).applyMatrix3(this.nm).normalize();
      this.nor.push(this.v.x, this.v.y, this.v.z);
      if (C) {
        let r = C.getX(i), gg = C.getY(i), b = C.getZ(i);
        if (tint) { r *= tint.r; gg *= tint.g; b *= tint.b; }
        this.col.push(r, gg, b);
      } else this.col.push(tint?.r ?? 1, tint?.g ?? 1, tint?.b ?? 1);
    }
    if (g.index) {
      const I = g.index;
      for (let i = 0; i < I.count; i++) this.idx.push(base + I.getX(i));
    } else for (let i = 0; i < P.count; i++) this.idx.push(base + i);
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

const tmpX = new THREE.Vector3(), tmpY = new THREE.Vector3(), tmpZ = new THREE.Vector3();

/**
 * Matrix placing a card at `p`, its face (+z) along `normal`, its tip (+y)
 * along `dir` (projected onto the tangent plane), rolled by `roll` around
 * the normal, uniformly scaled.
 */
export function cardMatrix(p: THREE.Vector3, normal: THREE.Vector3, dir: THREE.Vector3, scale = 1, roll = 0, tilt = 0) {
  tmpZ.copy(normal).normalize();
  tmpY.copy(dir).addScaledVector(tmpZ, -dir.dot(tmpZ));
  if (tmpY.lengthSq() < 1e-8) tmpY.set(0, 1, 0).addScaledVector(tmpZ, -tmpZ.y);
  tmpY.normalize();
  if (roll) tmpY.applyAxisAngle(tmpZ, roll);
  tmpX.crossVectors(tmpY, tmpZ).normalize();
  const m = new THREE.Matrix4().makeBasis(tmpX, tmpY, tmpZ);
  if (tilt) m.multiply(new THREE.Matrix4().makeRotationX(-tilt)); // lift the tip off the surface
  m.scale(new THREE.Vector3(scale, scale, scale));
  m.setPosition(p);
  return m;
}

/** Point + outward normal on an ellipsoid. az: 0 = +z (front), +π/2 = +x. el: −π/2 bottom … π/2 top. */
export function ellipsoidAt(rx: number, ry: number, rz: number, az: number, el: number, c = new THREE.Vector3()) {
  const ce = Math.cos(el);
  const p = new THREE.Vector3(rx * ce * Math.sin(az), ry * Math.sin(el), rz * ce * Math.cos(az)).add(c);
  const n = new THREE.Vector3(ce * Math.sin(az) / rx, Math.sin(el) / ry, ce * Math.cos(az) / rz).normalize();
  return { p, n };
}

/** Downward direction along a surface with normal n (for scale-like cards). */
export function downAlong(n: THREE.Vector3, bias = new THREE.Vector3()) {
  const d = new THREE.Vector3(0, -1, 0).add(bias);
  return d.addScaledVector(n, -d.dot(n)).normalize();
}

/**
 * Cover the part of an ellipsoid between two elevations with overlapping
 * cards, row by row (top rows first so lower rows sit on top), like scales
 * or plumage. colorAt can tint by position (e.g. a lighter chest).
 */
export function plumage(
  m: Merger,
  card: THREE.BufferGeometry | ((row: number, az: number) => THREE.BufferGeometry),
  o: {
    rx: number; ry: number; rz: number; center: THREE.Vector3;
    elTop: number; elBottom: number; rows: number;
    azFrom: number; azTo: number; perRow: (row: number) => number;
    lift?: number; tilt?: number; scale?: (row: number, az: number) => number;
    tint?: (p: THREE.Vector3, n: THREE.Vector3, row: number, az: number) => THREE.Color | undefined;
    dirBias?: THREE.Vector3; jitter?: number; seed?: number;
  }
) {
  let s = o.seed ?? 7;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let r = 0; r < o.rows; r++) {
    const f = o.rows === 1 ? 0 : r / (o.rows - 1);
    const el = o.elTop + (o.elBottom - o.elTop) * f;
    const nRow = o.perRow(r);
    const offset = r % 2 ? 0.5 : 0;
    for (let k = 0; k < nRow; k++) {
      const u = nRow === 1 ? 0.5 : (k + offset) / (nRow - (offset ? 0 : 1));
      const az = o.azFrom + (o.azTo - o.azFrom) * Math.min(1, u) + (rnd() - 0.5) * (o.jitter ?? 0);
      const { p, n } = ellipsoidAt(o.rx, o.ry, o.rz, az, el, o.center);
      p.addScaledVector(n, o.lift ?? 0.004);
      const dir = downAlong(n, o.dirBias);
      const sc = o.scale ? o.scale(r, az) : 1;
      const g = typeof card === "function" ? card(r, az) : card;
      m.add(g, cardMatrix(p, n, dir, sc, (rnd() - 0.5) * 0.12, o.tilt ?? 0.12), o.tint?.(p, n, r, az));
    }
  }
}

// ── faceted low-poly (Saqr) ──────────────────────────────────────────────
/**
 * Lathe a profile into a faceted shape. Every other ring is turned by half
 * a segment so the faces form a diamond lattice, like the sheet's
 * geometric feathers. colorAt picks a colour per face (by its centre).
 */
export function facetedLathe(
  profile: [number, number][], // [radius, y] from bottom to top
  segments: number,
  colorAt: (c: THREE.Vector3, n: THREE.Vector3, row: number, seg: number) => THREE.Color,
  o: { scaleZ?: number; scaleX?: number; twist?: boolean } = {}
) {
  const rings: THREE.Vector3[][] = profile.map(([r, y], i) => {
    const off = o.twist === false ? 0 : (i % 2) * 0.5;
    const ring: THREE.Vector3[] = [];
    for (let j = 0; j < segments; j++) {
      const a = ((j + off) / segments) * TAU;
      ring.push(new THREE.Vector3(Math.sin(a) * r * (o.scaleX ?? 1), y, Math.cos(a) * r * (o.scaleZ ?? 1)));
    }
    return ring;
  });
  const pos: number[] = [], col: number[] = [];
  const cen = new THREE.Vector3(), nrm = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  const tri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, row: number, seg: number) => {
    e1.subVectors(b, a);
    e2.subVectors(c, a);
    nrm.crossVectors(e1, e2);
    if (nrm.lengthSq() < 1e-12) return;
    nrm.normalize();
    cen.copy(a).add(b).add(c).multiplyScalar(1 / 3);
    const cc = colorAt(cen, nrm, row, seg);
    for (const v of [a, b, c]) {
      pos.push(v.x, v.y, v.z);
      col.push(cc.r, cc.g, cc.b);
    }
  };
  for (let i = 0; i < rings.length - 1; i++) {
    const A = rings[i], B = rings[i + 1];
    const shiftUp = (i % 2) === 0; // B is turned +half relative to A
    for (let j = 0; j < segments; j++) {
      const j1 = (j + 1) % segments;
      if (shiftUp) {
        tri(A[j], A[j1], B[j], i, j);
        tri(A[j1], B[j1], B[j], i, j);
      } else {
        tri(A[j], B[j1], B[j], i, j);
        tri(A[j], A[j1], B[j1], i, j);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals(); // non-indexed → flat per face
  return g;
}

/** Smooth egg/teardrop profile helper for facetedLathe: rows of [r, y]. */
export function eggProfile(h: number, rMax: number, rows: number, opts: { top?: number; bottom?: number; widest?: number } = {}) {
  const out: [number, number][] = [];
  const widest = opts.widest ?? 0.42;
  for (let i = 0; i <= rows; i++) {
    const t = i / rows;
    const k = t < widest ? Math.sin((t / widest) * Math.PI / 2) : Math.cos(((t - widest) / (1 - widest)) * Math.PI / 2);
    const r = rMax * Math.pow(Math.max(0, k), t < widest ? opts.bottom ?? 0.6 : opts.top ?? 0.75);
    out.push([Math.max(0.0005, r), t * h]);
  }
  return out;
}

// ── drawn eyes ───────────────────────────────────────────────────────────
export interface EyeStyle {
  /** eye half width (world units) — the patch is a bit larger */
  r: number;
  /** almond: upper bulge, lower bulge (in eye half-widths) */
  up?: number;
  low?: number;
  /** corner heights (eye half-widths): outer corner lift, inner corner drop */
  outer?: number;
  inner?: number;
  sclera?: CR;
  irisOuter: CR;
  irisInner: CR;
  pupil?: CR;
  lash?: CR;
  lowerLine?: CR;
  /** iris radius, pupil radius (fraction of iris) */
  iris?: number;
  pupilR?: number;
  slit?: boolean;
  /** upper lash line thickness + eyeliner wing length */
  lashW?: number;
  wing?: number;
  /** cartoon lashes at the outer corner (0..3) */
  lashes?: number;
  /** how much the patch curves (1 / radius in eye half-widths) */
  curve?: number;
  glow?: CR;
}

const EYE_VERT = `
  varying vec2 vP;
  uniform vec2 uHalf;
  uniform float uCurve;
  void main() {
    vP = position.xy / uHalf.x; // eye half-width units
    vec3 p = position;
    p.z -= (p.x * p.x + p.y * p.y) * uCurve;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }`;

const EYE_FRAG = `
  varying vec2 vP;
  uniform float uSide;
  uniform vec3 uSclera, uIrisO, uIrisI, uPupil, uLash, uLower, uGlowC;
  uniform float uUp, uLow, uOuter, uInner;
  uniform float uOpen, uLowLid, uTilt, uHappy, uGlow, uBig, uPupilScale;
  uniform vec2 uGaze;
  uniform float uIrisR, uPupilR, uSlit, uLashW, uWing, uLashes;

  float corner(float x) { return mix(-uInner, uOuter, (x + 1.0) * 0.5); }
  float upperL(float x) { return uUp * pow(max(0.0, 1.0 - x * x), 0.55) + corner(x); }
  float lowerL(float x) { return -uLow * pow(max(0.0, 1.0 - x * x), 0.75) + corner(x); }

  void main() {
    vec2 e = vec2(vP.x * uSide, vP.y);   // x: −1 inner corner … +1 outer corner
    float x = e.x, y = e.y;
    float aa = max(fwidth(y), 0.002) * 1.2;

    // lids
    float xi = clamp(x, -1.0, 1.0);
    float U0 = upperL(xi), L0 = lowerL(xi);
    float inner01 = 1.0 - (xi + 1.0) * 0.5;
    float Ue = mix(L0 + 0.03, U0, clamp(uOpen, 0.0, 1.0)) - uTilt * inner01 * uUp * 0.75;
    Ue = max(Ue, L0 + 0.02);
    float Le = mix(L0, Ue - 0.03, clamp(uLowLid, 0.0, 1.0) * 0.6);
    float inX = 1.0 - smoothstep(1.0 - aa, 1.0 + aa, abs(x));
    float inside = smoothstep(-aa, aa, Ue - y) * smoothstep(-aa, aa, y - Le) * inX;

    // sclera, darker under the upper lid
    vec3 col = uSclera * mix(1.0, 0.78, smoothstep(0.32, 0.0, Ue - y));

    // iris
    vec2 c = vec2(uGaze.x * 0.42, uGaze.y * 0.28 - 0.03);
    float R = uIrisR * uBig;
    vec2 d = e - c;
    float dist = length(d);
    float t = dist / R;
    vec3 iris = mix(uIrisI, uIrisO, smoothstep(0.25, 1.0, t));
    iris *= mix(1.0, 0.62, smoothstep(-0.1, 0.95, d.y / R));          // shade from the lid
    iris = mix(iris, uIrisI * 1.35, smoothstep(0.15, 0.95, -d.y / R) * 0.45); // glow at the bottom
    iris = mix(iris, uIrisO * 0.45, smoothstep(0.84, 1.0, t));         // dark limbal ring
    iris += uGlowC * uGlow * 0.9;
    float inIris = 1.0 - smoothstep(R - aa, R + aa, dist);
    col = mix(col, iris, inIris);
    // pupil (round or slit)
    vec2 pd = d / (R * uPupilR * uPupilScale);
    pd.x *= mix(1.0, 2.4, uSlit);
    float inPupil = 1.0 - smoothstep(1.0 - aa / (R * uPupilR), 1.0 + aa / (R * uPupilR), length(pd));
    col = mix(col, uPupil, inPupil);
    // highlights
    float h1 = 1.0 - smoothstep(0.26 * R - aa, 0.26 * R + aa, length(e - (c + vec2(-0.36, 0.36) * R)));
    float h2 = 1.0 - smoothstep(0.11 * R - aa, 0.11 * R + aa, length(e - (c + vec2(0.34, -0.32) * R)));
    col = mix(col, vec3(1.0), max(h1, h2 * 0.9) * inIris);

    float a = inside;

    // upper lash line (thicker towards the outer corner) + wing
    float lw = uLashW * (0.45 + 0.85 * smoothstep(-0.7, 1.0, x));
    float lash = smoothstep(-aa, aa, y - Ue + aa * 0.5) * (1.0 - smoothstep(lw - aa, lw + aa, y - Ue)) * inX;
    if (x > 0.7 && uWing > 0.0) {
      float u = (x - 0.7) / (0.3 + uWing);
      float yc = upperL(1.0) - 0.04 + (x - 0.85) * 0.55 + lw * 0.3;
      float th = uLashW * 0.9 * (1.0 - smoothstep(0.0, 1.0, u));
      float w = (1.0 - smoothstep(th - aa, th + aa, abs(y - yc))) * (1.0 - smoothstep(1.0 + uWing - aa, 1.0 + uWing + aa, x));
      lash = max(lash, w * step(0.7, x));
    }
    // cartoon lashes at the outer corner
    for (int i = 0; i < 3; i++) {
      if (float(i) >= uLashes) break;
      float fx = 0.45 + float(i) * 0.24;
      vec2 base = vec2(fx, upperL(fx) + lw * 0.6);
      vec2 dir = normalize(vec2(0.55 + float(i) * 0.25, 1.0));
      vec2 q = e - base;
      float along = dot(q, dir);
      float across = abs(q.x * dir.y - q.y * dir.x);
      float len = 0.32;
      float th = uLashW * 0.55 * (1.0 - clamp(along / len, 0.0, 1.0));
      float l = step(0.0, along) * (1.0 - smoothstep(len - aa, len + aa, along)) * (1.0 - smoothstep(th - aa, th + aa, across));
      lash = max(lash, l * clamp(uOpen * 1.4, 0.0, 1.0));
    }
    // lower lid line
    float lower = (1.0 - smoothstep(0.035 - aa, 0.035 + aa, abs(y - Le + 0.01))) * inX * 0.55;

    col = mix(col, uLower, lower * (1.0 - inside * 0.5));
    a = max(a, lower);
    col = mix(col, uLash, lash);
    a = max(a, lash);

    // ^^ happy arc replaces the open eye
    if (uHappy > 0.001) {
      float yArc = 0.12 + 0.42 * (1.0 - x * x) + corner(xi) * 0.5;
      float arc = (1.0 - smoothstep(uLashW * 0.85 - aa, uLashW * 0.85 + aa, abs(y - yArc))) * (1.0 - smoothstep(0.95 - aa, 0.95 + aa, abs(x)));
      col = mix(col, uLash, arc * uHappy);
      a = mix(a, arc, uHappy);
    }
    if (a < 0.01) discard;
    gl_FragColor = vec4(col, a);
    #include <colorspace_fragment>
  }`;

/** Drawn almond eye on a slightly curved patch (drop-in for kit.Eye). */
export class ShaderEye {
  readonly group = new THREE.Group();
  readonly mesh: THREE.Mesh;
  private u: Record<string, THREE.IUniform>;
  constructor(mats: Mats, readonly s: EyeStyle, readonly side: 1 | -1) {
    const r = s.r;
    const hx = r * (1.0 + (s.wing ?? 0.25) + 0.1), hy = r * 1.15;
    const g = new THREE.PlaneGeometry(hx * 2, hy * 2, 10, 6);
    const c = (v: CR | undefined, d: CR) => new THREE.Color(v ?? d);
    this.u = {
      uHalf: { value: new THREE.Vector2(r, r) },
      uCurve: { value: (s.curve ?? 0.25) / r },
      uSide: { value: side },
      uSclera: { value: c(s.sclera, "#FFFFFF") },
      uIrisO: { value: c(s.irisOuter, "#000") },
      uIrisI: { value: c(s.irisInner, "#fff") },
      uPupil: { value: c(s.pupil, "#0B0612") },
      uLash: { value: c(s.lash, "#120A16") },
      uLower: { value: c(s.lowerLine ?? s.lash, "#120A16") },
      uGlowC: { value: c(s.glow ?? s.irisInner, "#fff") },
      uUp: { value: s.up ?? 0.62 },
      uLow: { value: s.low ?? 0.48 },
      uOuter: { value: s.outer ?? 0.12 },
      uInner: { value: s.inner ?? 0.06 },
      uOpen: { value: 1 },
      uLowLid: { value: 0 },
      uTilt: { value: 0 },
      uHappy: { value: 0 },
      uGlow: { value: 0 },
      uBig: { value: 1 },
      uPupilScale: { value: 1 },
      uGaze: { value: new THREE.Vector2() },
      uIrisR: { value: s.iris ?? 0.58 },
      uPupilR: { value: s.pupilR ?? 0.42 },
      uSlit: { value: s.slit ? 1 : 0 },
      uLashW: { value: s.lashW ?? 0.12 },
      uWing: { value: s.wing ?? 0.2 },
      uLashes: { value: s.lashes ?? 0 },
    };
    const mat = mats.track(
      new THREE.ShaderMaterial({
        uniforms: this.u,
        vertexShader: EYE_VERT,
        fragmentShader: EYE_FRAG,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      })
    );
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.renderOrder = 4;
    this.group.add(this.mesh);
  }
  set(e: EyeLook) {
    const u = this.u;
    u.uOpen.value = 1 - clamp(e.top, 0, 1) * 1.02;
    u.uLowLid.value = clamp(e.bottom, 0, 1);
    u.uTilt.value = e.tilt;
    u.uHappy.value = smooth(0.3, 1, e.happy);
    u.uGlow.value = e.glow;
    u.uBig.value = e.big;
    u.uPupilScale.value = e.pupil;
    // mirror gaze for the side so +x always means "towards screen right"
    (u.uGaze.value as THREE.Vector2).set(clamp(e.lookX, -1, 1) * this.side, clamp(e.lookY, -1, 1));
  }
}

// ── misc shapes ──────────────────────────────────────────────────────────
/** Points of a planar spiral (for flame curls), in the XY plane. */
export function spiralPoints(r0: number, r1: number, turns: number, n: number, start = 0) {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const a = start + t * turns * TAU;
    const r = r0 + (r1 - r0) * t;
    pts.push(new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, 0));
  }
  return pts;
}

/** Colour ramp sampled by a normalised value (convenience re-export). */
export function shade(stops: [number, CR][]) {
  const r = ramp(stops);
  return (t: number) => r(clamp(t, 0, 1)).clone();
}

/**
 * Diamond-faceted lathe: the surface is tiled with rhombi (each split along
 * its vertical diagonal, so every diamond has a centre crease like a
 * stylised feather). colorAt gets each diamond's centre + normal.
 * profile rows must alternate offsets, so use an odd/even friendly count.
 */
export function diamondLathe(
  profile: [number, number][], // [radius, y], bottom → top
  segments: number,
  colorAt: (c: THREE.Vector3, n: THREE.Vector3, row: number, seg: number) => THREE.Color,
  o: { scaleX?: number; scaleZ?: number } = {}
) {
  const S = segments;
  const R = profile.length;
  const V = (k: number, j: number) => {
    const kk = Math.max(0, Math.min(R - 1, k));
    const [r, y] = profile[kk];
    const a = ((j + (k % 2 === 0 ? 0 : 0.5)) / S) * TAU;
    return new THREE.Vector3(Math.sin(a) * r * (o.scaleX ?? 1), y, Math.cos(a) * r * (o.scaleZ ?? 1));
  };
  const pos: number[] = [], col: number[] = [];
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), nn = new THREE.Vector3(), cc = new THREE.Vector3();
  const pushTri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, color: THREE.Color) => {
    e1.subVectors(b, a);
    e2.subVectors(c, a);
    nn.crossVectors(e1, e2);
    if (nn.lengthSq() < 1e-14) return;
    cc.copy(a).add(b).add(c).multiplyScalar(1 / 3);
    // outward = away from the lathe axis (or up/down at the caps)
    const out = new THREE.Vector3(cc.x, 0, cc.z);
    if (out.lengthSq() < 1e-8) out.set(0, cc.y > profile[R - 1][1] * 0.5 ? 1 : -1, 0);
    const flip = nn.dot(out) < 0;
    for (const v of flip ? [a, c, b] : [a, b, c]) {
      pos.push(v.x, v.y, v.z);
      col.push(color.r, color.g, color.b);
    }
  };
  // diamond with bottom at ring k (k may be −1 / R−1 at the caps)
  for (let k = -1; k < R - 1; k++) {
    for (let j = 0; j < S; j++) {
      const off = (((k % 2) + 2) % 2) === 0 ? 0 : 0.5;
      // ring k+1 has the opposite offset; its two vertices around this column
      const jl = off === 0 ? j - 1 : j, jr = off === 0 ? j : j + 1;
      const bottom = k >= 0 ? V(k, j) : null;
      const left = V(k + 1, jl), right = V(k + 1, jr);
      const top = k + 2 <= R - 1 ? V(k + 2, j) : null;
      const center = new THREE.Vector3().addVectors(left, right).multiplyScalar(0.5);
      const normal = new THREE.Vector3(center.x, 0, center.z).normalize();
      const color = colorAt(center, normal, k + 1, j);
      if (bottom && top) {
        pushTri(bottom, right, top, color);
        pushTri(bottom, top, left, color.clone().multiplyScalar(0.94));
      } else if (top) pushTri(left, right, top, color);
      else if (bottom) pushTri(bottom, right, left, color);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}
