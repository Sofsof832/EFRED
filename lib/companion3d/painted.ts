// lib/companion3d/painted.ts
// "Painted" companions: 3D part meshes built from the character's own
// reference sheet (front / back / left / right views) and skinned with
// those same paintings. The fragment shader projects each view onto the
// surfaces that face it and blends between them, so every feather, facet
// and flame on screen is the original artwork — the geometry only gives it
// depth, light and motion.
//
// Faces stay alive on top of the painting: lids for blinking/winking/
// glaring, ^^ laughing eyes, eye shifts for looking around, glow, blush, a
// lens magnifier (Saqr's glasses) and an open laughing mouth with tongue
// (Dschinn) are all drawn in texture space inside the same shader.
//
// Regenerate the models with tools/companion3d (see its README).

import type { SkinDef } from "./skins";
import * as THREE from "three";
import { CompanionRig, type Theme } from "./rig";
import { Outliner } from "./kit";
import { toonMaterial, type ToonColors } from "./accessories";
import { FeatherFan, type FanStrip, type FeatherPaint, type FeatherShape, DEFAULT_SHAPE } from "./feathers";

// ── model data (generated offline from the reference sheets) ─────────────
export interface PaintedView {
  ox: number; oy: number; // placement in the atlas (px)
  cx: number; by: number; // view's centre line / ground line (px, crop space)
  scale: number;          // side views drawn slightly smaller than the front
  w: number; h: number;
}
export interface PaintedPartDef {
  id: string;
  type: "mesh" | "extrude_front" | "extrude_side";
  pivot: [number, number, number];
  parent?: string | null;
  outline?: boolean;
  mesh?: { lo: number[]; span: number[]; b64: string; wide: boolean };
  pts?: [number, number][];
  depth?: number;
  offset?: number;
  /** [quadratic curve along x, linear tilt along y, sweep back per |x|, yaw] */
  bend?: number[];
  bevel?: number;
  /** only shown by stages that ask for it (`show` in their look) */
  optional?: boolean;
}
export interface PaintedEye {
  cx: number; cy: number; rx: number; ry: number; tilt: number; // front-view px
  lid?: [number, number, number]; // lid colour (0..1 sRGB)
  lidAt?: number[];               // where the lid colour was sampled (build-time info)
  line?: [number, number, number];
}
export interface PaintedModel {
  name: string;
  S: number;      // front-view pixels per model unit
  height: number;
  parts: PaintedPartDef[];
  /** wings / tails as fans of loose feather strips (tools/companion3d/fans.py) */
  fans?: Record<string, FanStrip[]>;
  views: Partial<Record<"front" | "back" | "left" | "right", PaintedView>>;
  atlas: { w: number; h: number };
  eyes: PaintedEye[];
  face?: {
    blush?: { cx: number; cy: number; rx: number; ry: number }[];
    /** the grin, in front-view px: upper teeth edge `top` and lower lip
     *  `bottom` at the centre, both curving up to `corner` at cx ± rx */
    mouth?: { cx: number; rx: number; top: number; bottom: number; corner: number };
    lens?: { r: number };
  };
}

// ── evolution stages ────────────────────────────────────────────────────
// One reference sheet = one drawn stage. The other stages are derived from
// it: proportions (baby → grown-up) through one smooth space warp, part
// scales/turns, extra copies of painted parts (fuller wings, fanned tails),
// a colour grade, bigger baby eyes and per-stage surface effects. Every
// derived shape still carries the original painting.

/** Chibi ↔ grown-up proportions: above `neck` everything scales by `head`
 *  around the neck point, below it by `body` (`bodyY` for the height). All
 *  parts go through the same warp, so overlapping parts stay glued. */
export interface StageWarp {
  neck: number;
  head: number;
  body: number;
  bodyY?: number;
  band?: number;
}
/** make parts rounder: 0 = as drawn, 1 = the ellipsoid of their own bounds */
export type Roundness = Record<string, number>;
export interface PartLook {
  /** around the part's pivot, after the warp */
  scale?: number | [number, number, number];
  rot?: [number, number, number];
  /** Euler order for `rot` (default XYZ) — "ZYX" turns about y first, then z */
  rotOrder?: THREE.EulerOrder;
  move?: [number, number, number];
  hide?: boolean;
  /** show an optional part (extra wings, …) */
  show?: boolean;
  /** colour multiplier and extra glow for this part */
  tint?: [number, number, number];
  glow?: number;
  order?: number;
  /** paint this part from a horizontally narrower slice of the sheet below a
   *  height: [x factor, from y, to y] — a body whose folded wings opened */
  paintX?: [number, number, number];
}
/** an extra copy of a painted part (it follows the part's animation) */
export interface CopyLook extends PartLook {
  of: string;
  id?: string;
}
export interface StageLook {
  warp?: StageWarp;
  /** chubbier, rounder parts (baby stages) */
  round?: Roundness;
  parts?: Record<string, PartLook>;
  copies?: CopyLook[];
  /** saturation, brightness, contrast, lift towards white, hue turn (rad) */
  grade?: { sat?: number; bright?: number; contrast?: number; lift?: number; hue?: number };
  /** eye size, 1 = as drawn */
  eyes?: number;
  /** base emissive */
  glow?: number;
  /** surface effects: living fire, crystal glints, glowing light spots */
  fx?: { fire?: number; sparkle?: number; spots?: number };
  /** relief: the painting's own light and dark lines lift the surface a little (0 = flat, ~0.01 = fine relief) */
  bump?: number;
  sparkColor?: string;
}

const smoothstepN = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export class Warp {
  constructor(readonly w: StageWarp) {}
  private t(y: number) {
    const band = this.w.band ?? 0.12;
    return smoothstepN(this.w.neck - band, this.w.neck + band, y);
  }
  /** model-space point → warped point (in place) */
  point(v: THREE.Vector3) {
    const w = this.w;
    const by = w.bodyY ?? w.body;
    const t = this.t(v.y);
    const s = w.body + (w.head - w.body) * t;
    const yb = v.y * by, yh = w.neck * by + (v.y - w.neck) * w.head;
    return v.set(v.x * s, yb + (yh - yb) * t, v.z * s);
  }
  /** local size factor at a height (for rigid parts hanging off it) */
  scaleAt(y: number) {
    return this.w.body + (this.w.head - this.w.body) * this.t(y);
  }
}

const vec3Of = (s: number | [number, number, number] | undefined) =>
  typeof s === "number" ? new THREE.Vector3(s, s, s) : s ? new THREE.Vector3(...s) : new THREE.Vector3(1, 1, 1);

// The app/browser registers how atlas textures are obtained (expo-asset on
// native, an <img> on the web) — this module never touches the DOM itself.
type AtlasProvider = (kind: string) => THREE.Texture | null;
let atlasProvider: AtlasProvider = () => null;
export function setAtlasProvider(p: AtlasProvider) {
  atlasProvider = p;
}
export function getAtlas(kind: string) {
  return atlasProvider(kind);
}

// ── geometry ────────────────────────────────────────────────────────────
export function b64ToBytes(b64: string): Uint8Array {
  const g = globalThis as unknown as { atob?: (s: string) => string };
  if (typeof g.atob === "function") {
    const bin = g.atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  // tiny fallback decoder (Hermes has atob since RN 0.74, this is a safety net)
  const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const lut = new Int16Array(128).fill(-1);
  for (let i = 0; i < 64; i++) lut[A.charCodeAt(i)] = i;
  const clean = b64.replace(/[^A-Za-z0-9+/]/g, "");
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let o = 0;
  for (let i = 0; i + 3 < clean.length + 3; i += 4) {
    const a = lut[clean.charCodeAt(i)], b = lut[clean.charCodeAt(i + 1)];
    const c = lut[clean.charCodeAt(i + 2)] ?? -1, d = lut[clean.charCodeAt(i + 3)] ?? -1;
    if (a < 0 || b < 0) break;
    out[o++] = (a << 2) | (b >> 4);
    if (c >= 0 && o < out.length) out[o++] = ((b & 15) << 4) | (c >> 2);
    if (d >= 0 && o < out.length) out[o++] = ((c & 3) << 6) | d;
  }
  return out;
}

function meshGeometry(m: NonNullable<PaintedPartDef["mesh"]>) {
  const bytes = b64ToBytes(m.b64);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const nv = dv.getUint32(0, true), nf = dv.getUint32(4, true);
  const q = new Uint16Array(bytes.buffer.slice(bytes.byteOffset + 8, bytes.byteOffset + 8 + nv * 6));
  const pos = new Float32Array(nv * 3);
  for (let i = 0; i < nv; i++) {
    pos[i * 3] = m.lo[0] + (q[i * 3] / 65535) * m.span[0];
    pos[i * 3 + 1] = m.lo[1] + (q[i * 3 + 1] / 65535) * m.span[1];
    pos[i * 3 + 2] = m.lo[2] + (q[i * 3 + 2] / 65535) * m.span[2];
  }
  const io = 8 + nv * 6;
  const idx = m.wide
    ? new Uint32Array(bytes.buffer.slice(bytes.byteOffset + io, bytes.byteOffset + io + nf * 12))
    : new Uint16Array(bytes.buffer.slice(bytes.byteOffset + io, bytes.byteOffset + io + nf * 6));
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeVertexNormals();
  return g;
}

function extrudeGeometry(def: PaintedPartDef) {
  const pts = def.pts ?? [];
  const sh = new THREE.Shape(pts.map(([a, b]) => new THREE.Vector2(a, b)));
  const depth = def.depth ?? 0.05;
  const bevel = def.bevel ?? 0.02;
  const g = new THREE.ExtrudeGeometry(sh, {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel * 0.7,
    bevelSegments: 3,
    curveSegments: 4,
    steps: 1,
  });
  g.deleteAttribute("uv");
  const pos = g.attributes.position as THREE.BufferAttribute;
  const off = def.offset ?? 0;
  // flat card (front-view plane) — this is what the painting is glued to
  for (let i = 0; i < pos.count; i++) pos.setZ(i, off + pos.getZ(i) - depth / 2);
  g.computeVertexNormals();
  if (def.type === "extrude_side") {
    // a side-view painting shown face-on (spread wings): the card's x is the
    // side view's depth axis, so it samples the left view on both faces
    const n = pos.count;
    const rest = new Float32Array(n * 3), restN = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      rest[i * 3] = 0;
      rest[i * 3 + 1] = pos.getY(i);
      rest[i * 3 + 2] = pos.getX(i);
      restN[i * 3] = 1;
    }
    g.setAttribute("rest", new THREE.BufferAttribute(rest, 3));
    g.setAttribute("restN", new THREE.BufferAttribute(restN, 3));
  } else {
    g.setAttribute("rest", new THREE.BufferAttribute(new Float32Array(pos.array as ArrayLike<number>), 3));
    // a card is painted from the front on its front, from the back on its back — its thin rim
    // must not borrow the side drawings (that showed as ghost rectangles from the side)
    const nrm = g.attributes.normal as THREE.BufferAttribute;
    const rn = new Float32Array(nrm.count * 3);
    for (let i = 0; i < nrm.count; i++) rn[i * 3 + 2] = nrm.getZ(i) >= -0.3 ? 1 : -1;
    g.setAttribute("restN", new THREE.BufferAttribute(rn, 3));
  }
  // then shape it in 3D: curve, tilt, sweep back, turn
  const [bx, by, sweep = 0, yaw = 0] = (def.bend ?? [0, 0]) as number[];
  const piv = def.pivot ?? [0, 0, 0];
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const dx = x - piv[0], dy = y - piv[1];
    let nz = z + bx * dx * dx + by * dy - sweep * Math.abs(dx);
    // yaw around the pivot's vertical axis
    const rx = dx * cy + (nz - piv[2]) * sy;
    const rz = -dx * sy + (nz - piv[2]) * cy;
    nz = piv[2] + rz;
    pos.setXYZ(i, piv[0] + rx, y, nz);
  }
  pos.needsUpdate = true;
  g.computeVertexNormals();
  return g;
}

/**
 * A new flat shape skinned with a region of the sheet's front view — for
 * features a later stage grows (ear tufts, extra feathers). `map` takes a
 * point of the shape and returns the front-view model point to paint it with.
 */
/** which drawing of the sheet a card is painted from */
export type SheetView = "front" | "back" | "left" | "right";
/**
 * A flat card cut from a shape and painted from one view of the sheet.
 * `map` turns a shape point into the sheet point to paint it with:
 * (model x, model y) for front/back, (model z, model y) for left/right.
 */
export function paintedCardGeometry(
  shape: THREE.Shape,
  depth: number,
  map: (x: number, y: number) => [number, number],
  bevel = 0.01,
  view: SheetView = "front",
) {
  const g = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel * 0.7,
    bevelSegments: 2,
    curveSegments: 8,
  });
  g.deleteAttribute("uv");
  g.translate(0, 0, -depth / 2);
  g.computeVertexNormals();
  return withRest(g, (v) => {
    const [a, b] = map(v.x, v.y);
    if (view === "back") return [a, b, -0.3];
    if (view === "left") return [0.3, b, a];
    if (view === "right") return [-0.3, b, a];
    return [a, b, 0.3];
  }, () => (view === "back" ? [0, 0, -1] : view === "left" ? [1, 0, 0] : view === "right" ? [-1, 0, 0] : [0, 0, 1]));
}

/**
 * A sphere-ish blob skinned like the painting around a point of the sheet:
 * its front samples the front view, its sides the side views.
 */
export function paintedBlobGeometry(r: [number, number, number], at: [number, number, number], skin: [number, number, number], seg = 20) {
  const g = new THREE.SphereGeometry(1, seg, Math.round(seg * 0.7));
  g.deleteAttribute("uv");
  const nor = g.attributes.normal as THREE.BufferAttribute;
  const restOf = (v: THREE.Vector3) => [at[0] + v.x * skin[0], at[1] + v.y * skin[1], at[2] + v.z * skin[2]] as [number, number, number];
  withRest(g, restOf, (_v, i) => [nor.getX(i), nor.getY(i), nor.getZ(i)]);
  g.scale(r[0], r[1], r[2]);
  g.computeVertexNormals();
  return g;
}

function withRest(
  g: THREE.BufferGeometry,
  pos: (v: THREE.Vector3, i: number) => [number, number, number],
  nrm: (v: THREE.Vector3, i: number) => [number, number, number],
) {
  const p = g.attributes.position as THREE.BufferAttribute;
  const n = p.count;
  const rest = new Float32Array(n * 3), restN = new Float32Array(n * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(p, i);
    const a = pos(v, i), b = nrm(v, i);
    rest.set(a, i * 3);
    restN.set(b, i * 3);
  }
  g.setAttribute("rest", new THREE.BufferAttribute(rest, 3));
  g.setAttribute("restN", new THREE.BufferAttribute(restN, 3));
  return g;
}

// ── material ────────────────────────────────────────────────────────────
const MAX_EYES = 2;

export interface PaintedUniforms {
  [k: string]: THREE.IUniform;
}

/**
 * The painted vertex shader for a soft membrane (a moth wing): the same varyings, plus a depth that
 * follows the beat — the rim trails behind it, a slow ripple runs from the root to the edge. It runs
 * on the GPU (no per-frame work on the CPU) and tilts the normal along the ripple so the light follows.
 * uFlex = (rim lag in depth, ripple, shiver, 1 / reach of the patch).
 */
export const FLEX_VERTEX = /* glsl */ `
  attribute vec3 rest;
  attribute vec3 restN;
  varying vec3 vRest;
  varying vec3 vRestN;
  varying vec3 vN;
  varying vec3 vViewPos;
  uniform vec4 uFlex;
  uniform float uTime;
  void main() {
    vRest = rest;
    vRestN = restN;
    vec3 p = position;
    float rl = max(length(p.xy), 1e-4);
    float r = rl * uFlex.w;
    float ph = 5.2 * r - 1.7 * uTime + p.y * 2.4;
    float breathe = sin(1.1 * uTime);
    float sh = 31.0 * uTime + 9.0 * r;
    float dz = uFlex.x * r * r
      + uFlex.y * (0.045 * r * sin(ph) + 0.03 * r * r * breathe)
      + uFlex.z * 0.02 * r * sin(sh);
    float dzdr = 2.0 * uFlex.x * r
      + uFlex.y * (0.045 * (sin(ph) + 5.2 * r * cos(ph)) + 0.06 * r * breathe)
      + uFlex.z * 0.02 * (sin(sh) + 9.0 * r * cos(sh));
    vec2 g = p.xy * (uFlex.w / rl) * dzdr;
    g.y += uFlex.y * 0.045 * r * cos(ph) * 2.4;
    p.z += dz;
    vN = normalize(normalMatrix * normalize(normal - vec3(g, 0.0)));
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vViewPos = mv.xyz;
    gl_Position = projectionMatrix * mv;
  }`;

export function paintedMaterial(model: PaintedModel, tex: THREE.Texture, theme: Theme) {
  const v = model.views;
  const vec = (n: keyof PaintedModel["views"]) => {
    const w = v[n];
    return w ? new THREE.Vector4(w.ox, w.oy, w.cx, w.by) : new THREE.Vector4(0, 0, 0, 0);
  };
  const sc = (n: keyof PaintedModel["views"]) => v[n]?.scale ?? 1;
  const on = (n: keyof PaintedModel["views"]) => (v[n] ? 1 : 0);
  const eyes = model.eyes.slice(0, MAX_EYES);
  const eyeVec = eyes.map((e) => new THREE.Vector4(e.cx, e.cy, e.rx, e.ry));
  while (eyeVec.length < MAX_EYES) eyeVec.push(new THREE.Vector4(-999, -999, 1, 1));
  const lidCol = eyes.map((e) => new THREE.Vector3(...(e.lid ?? [0.5, 0.3, 0.3])));
  while (lidCol.length < MAX_EYES) lidCol.push(new THREE.Vector3());
  const lineCol = eyes.map((e) => new THREE.Vector3(...(e.line ?? [0.12, 0.06, 0.05])));
  while (lineCol.length < MAX_EYES) lineCol.push(new THREE.Vector3());
  const blush = model.face?.blush ?? [];
  const blushVec = blush.map((b) => new THREE.Vector4(b.cx, b.cy, b.rx, b.ry));
  while (blushVec.length < 2) blushVec.push(new THREE.Vector4(-999, -999, 1, 1));
  const mouth = model.face?.mouth;

  tex.colorSpace = THREE.NoColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;

  const uniforms: PaintedUniforms = {
    uAtlas: { value: tex },
    uAtlasSize: { value: new THREE.Vector2(model.atlas.w, model.atlas.h) },
    uS: { value: model.S },
    uVF: { value: vec("front") },
    uVB: { value: vec("back") },
    uVL: { value: vec("left") },
    uVR: { value: vec("right") },
    uVS: { value: new THREE.Vector4(sc("front"), sc("back"), sc("left"), sc("right")) },
    uVOn: { value: new THREE.Vector4(on("front"), on("back"), on("left"), on("right")) },
    uLight: { value: new THREE.Vector3(0.45, 0.65, 0.62).normalize() },
    uShade: { value: 0.2 },
    uRimColor: { value: new THREE.Color(theme.rim) },
    uRim: { value: 0.55 },
    uEmissive: { value: 0 },
    uEyes: { value: eyeVec },
    uEyeTilt: { value: new THREE.Vector2(eyes[0]?.tilt ?? 0, eyes[1]?.tilt ?? 0) },
    uLidCol: { value: lidCol },
    uLineCol: { value: lineCol },
    uLid: { value: new THREE.Vector2(0, 0) },        // closure per eye 0..1
    uLidTilt: { value: 0 },                           // + angry
    uHappy: { value: 0 },                             // ^^ closed arc
    uLook: { value: new THREE.Vector2(0, 0) },        // px offset of the eye content
    uGlow: { value: 0 },
    uGlowColor: { value: new THREE.Color(theme.glow) },
    uBlush: { value: 0 },
    uBlushPos: { value: blushVec },
    uMouth: { value: mouth ? new THREE.Vector4(mouth.cx, mouth.rx, mouth.top, mouth.bottom) : new THREE.Vector4(-999, 1, 0, 0) },
    uMouthCorner: { value: mouth?.corner ?? 0 },
    uMouthOpen: { value: 0 },
    uLens: { value: new THREE.Vector3(0, 1, 0) },     // radius px, magnification, on
    uFlash: { value: 0 },
    // evolution stage look
    uTint: { value: new THREE.Vector4(1, 1, 1, 0) },
    uGrade: { value: new THREE.Vector4(1, 1, 1, 0) },  // sat, bright, contrast, lift
    // Plus skins (skins.ts): the painting's light/dark mapped onto a
    // three-colour ramp; uDuo.w = how much (0 = off), .x = contrast, .y = brightness bias
    uDuoA: { value: new THREE.Color(0, 0, 0) },
    uDuoM: { value: new THREE.Color(0.5, 0.5, 0.5) },
    uDuoB: { value: new THREE.Color(1, 1, 1) },
    uDuo: { value: new THREE.Vector4(1, 0, 0, 0) },
    uHue: { value: 0 },
    uGlowBase: { value: 0 },
    uEyeBulge: { value: 1 },
    uTime: { value: 0 },
    uFire: { value: 0 },
    uSparkle: { value: 0 },
    uSpots: { value: 0 },
    uBump: { value: 0 },
    uSparkColor: { value: new THREE.Color(theme.spark) },
    uRemap: { value: new THREE.Vector4(1, 98, 99, 0) },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      attribute vec3 rest;
      attribute vec3 restN;
      varying vec3 vRest;
      varying vec3 vRestN;
      varying vec3 vN;
      varying vec3 vViewPos;
      void main() {
        vRest = rest;
        vRestN = restN;
        vN = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewPos = mv.xyz;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uAtlas;
      uniform vec2 uAtlasSize;
      uniform float uS;
      uniform vec4 uVF, uVB, uVL, uVR, uVS, uVOn;
      uniform vec3 uLight;
      uniform float uShade, uRim, uEmissive, uFlash;
      uniform vec3 uRimColor;
      uniform vec4 uEyes[${MAX_EYES}];
      uniform vec2 uEyeTilt;
      uniform vec3 uLidCol[${MAX_EYES}];
      uniform vec3 uLineCol[${MAX_EYES}];
      uniform vec2 uLid;
      uniform float uLidTilt, uHappy, uGlow, uBlush, uMouthCorner, uMouthOpen;
      uniform vec2 uLook;
      uniform vec3 uGlowColor;
      uniform vec4 uBlushPos[2];
      uniform vec4 uMouth;
      uniform vec3 uLens;
      uniform vec4 uTint, uGrade, uDuo;
      uniform vec3 uDuoA, uDuoM, uDuoB;
      uniform float uHue, uGlowBase, uEyeBulge, uTime, uFire, uSparkle, uSpots, uBump;
      uniform vec3 uSparkColor;
      uniform vec4 uRemap;
      varying vec3 vRest;
      varying vec3 vRestN;
      varying vec3 vN;
      varying vec3 vViewPos;

      vec4 atlasPx(vec4 V, vec2 px) {
        vec2 uv = vec2((V.x + px.x) / uAtlasSize.x, 1.0 - (V.y + px.y) / uAtlasSize.y);
        return texture2D(uAtlas, uv, -0.8);
      }
      // model-plane coords (a,b) of a view -> pixel in that view
      vec2 toPx(vec4 V, float scale, vec2 ab) {
        float s = uS / scale;
        return vec2(V.z + ab.x * s, V.w - ab.y * s);
      }
      vec4 frontAt(vec2 px) { return atlasPx(uVF, px); }
      float hash13(vec3 p) {
        p = fract(p * 0.1031);
        p += dot(p, p.zyx + 31.32);
        return fract((p.x + p.y) * p.z);
      }
      float vnoise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        float a = hash13(vec3(i, 1.0)), b = hash13(vec3(i + vec2(1.0, 0.0), 1.0));
        float c = hash13(vec3(i + vec2(0.0, 1.0), 1.0)), d = hash13(vec3(i + vec2(1.0, 1.0), 1.0));
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
      }
      float fbm(vec2 p) {
        float s = 0.0, a = 0.5;
        for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + 1.7; a *= 0.5; }
        return s;
      }
      vec3 hueTurn(vec3 c, float a) {
        const vec3 k = vec3(0.57735);
        float ca = cos(a);
        return c * ca + cross(k, c) * sin(a) + k * dot(k, c) * (1.0 - ca);
      }

      void main() {
        vec3 n = normalize(vRestN);
        vec3 rp = vRest;
        rp.x *= mix(uRemap.x, 1.0, smoothstep(uRemap.y, uRemap.z, vRest.y));
        vec2 pF = toPx(uVF, uVS.x, rp.xy);
        vec4 cF = frontAt(pF);
        vec4 cB = atlasPx(uVB, toPx(uVB, uVS.y, vec2(-rp.x, rp.y)));
        vec4 cL = atlasPx(uVL, toPx(uVL, uVS.z, vec2(-rp.z, rp.y)));
        vec4 cR = atlasPx(uVR, toPx(uVR, uVS.w, vec2(rp.z, rp.y)));
#ifdef CUT
        float cutA = 1.0;
        {
          // loose patches (feathers, membranes) are cut from the drawing's silhouette in rays, so a
          // patch also covers the gap between two feathers: that gap has to stay empty, not show
          // the (white) matte of the sheet. Each face is cut by the drawing that paints it.
          float qF = pow(max(n.z, 0.0), 4.0) * uVOn.x, qB = pow(max(-n.z, 0.0), 4.0) * uVOn.y;
          float qL = pow(max(n.x, 0.0), 4.0) * uVOn.z, qR = pow(max(-n.x, 0.0), 4.0) * uVOn.w;
          float aSurf = (cF.a * qF + cB.a * qB + cL.a * qL + cR.a * qR) / max(qF + qB + qL + qR, 1e-4);
          // a crisp edge that is still smooth: the cut is one pixel wide (alpha to coverage on a
          // multisampled canvas; on a plain one the same pixels are simply drawn or dropped)
          cutA = clamp((aSurf - 0.4) / max(fwidth(aSurf), 1e-3) + 0.5, 0.0, 1.0);
          if (cutA <= 0.0) discard;
        }
#endif
        // the front drawing is the most faithful one — it wins until ~50°
        float k = 4.0;
        float frontFacing = max(n.z, 0.0);
        float wF = pow(frontFacing, k) * cF.a * uVOn.x * 3.0 + 0.002;
        float wB = pow(max(-n.z, 0.0), k) * cB.a * uVOn.y;
        float wL = pow(max(n.x, 0.0), k) * cL.a * uVOn.z;
        float wR = pow(max(-n.x, 0.0), k) * cR.a * uVOn.w;

        // ── texture-space face overlays (front view only) ──
        float faceW = smoothstep(0.15, 0.45, n.z);
        vec3 front = cF.rgb;
        // where the eye overlays read the painting: bigger baby eyes are a
        // smooth radial magnification around each eye (no visible edge)
        vec2 pE = pF;
        if (faceW > 0.0 && uEyeBulge > 1.001) {
          for (int i = 0; i < ${MAX_EYES}; i++) {
            vec4 E = uEyes[i];
            float rr = length((pF - E.xy) / E.zw);
            if (rr < 1.7) {
              float f = mix(1.0 / uEyeBulge, 1.0, smoothstep(0.55, 1.7, rr));
              pE = E.xy + (pF - E.xy) * f;
            }
          }
          front = frontAt(pE).rgb;
        }
        if (faceW > 0.0) {
          // lens magnifier (Saqr's glasses) — zoom the eye area behind each lens
          for (int i = 0; i < ${MAX_EYES}; i++) {
            vec4 E = uEyes[i];
            float dl = length(pE - E.xy);
            if (uLens.z > 0.5 && dl < uLens.x) {
              vec2 q = E.xy + (pE - E.xy) / uLens.y;
              front = frontAt(q).rgb;
            }
          }
          // eyes: look shift, lids, ^^, glow
          for (int i = 0; i < ${MAX_EYES}; i++) {
            vec4 E = uEyes[i];
            float t = (i == 0) ? uEyeTilt.x : uEyeTilt.y;
            float side = (i == 0) ? -1.0 : 1.0;
            vec2 d = pE - E.xy;
            float ct = cos(-t), st = sin(-t);
            vec2 r = vec2(d.x * ct - d.y * st, d.x * st + d.y * ct) / E.zw;
            float rr = length(r);
            if (rr < 1.08) {
              float inside = 1.0 - smoothstep(0.96, 1.06, rr);
              // eye content follows the gaze a little
              if (rr < 0.95 && (uLook.x != 0.0 || uLook.y != 0.0)) {
                vec2 q = pE - uLook * (1.0 - rr);
                front = mix(front, frontAt(q).rgb, inside);
              }
              front += uGlowColor * uGlow * (1.0 - rr) * 0.9 * inside;
              // lid edge: y up is −r.y (pixels grow downward)
              float c = (i == 0) ? uLid.x : uLid.y;
              float yy = -r.y;
              float edge = 1.0 - 2.0 * c + uLidTilt * r.x * side * -0.9;
              float on = step(0.02, c);
              float lidMask = smoothstep(edge - 0.04, edge + 0.04, yy) * inside * on;
              float line = (1.0 - smoothstep(0.0, 0.11, abs(yy - edge))) * inside * on;
              // laughing: the whole eye shut, a curved ^ line across it
              float hm = smoothstep(0.0, 0.35, uHappy);
              float arc = 0.12 - 0.62 * r.x * r.x;
              lidMask = max(lidMask, inside * hm);
              line = max(line, (1.0 - smoothstep(0.0, 0.14, abs(yy - arc))) * inside * hm * (1.0 - smoothstep(0.8, 0.95, abs(r.x))));
              front = mix(front, uLidCol[i], lidMask);
              front = mix(front, uLineCol[i], line * 0.95);
            }
          }
          // blush
          for (int i = 0; i < 2; i++) {
            vec4 B = uBlushPos[i];
            vec2 d = (pF - B.xy) / B.zw;
            float m = 1.0 - smoothstep(0.3, 1.0, length(d));
            front = mix(front, vec3(1.0, 0.45, 0.6), m * uBlush * 0.45);
          }
          // laughing mouth: the jaw drops open under the upper teeth — dark
          // throat, a tongue, a fresh lip line; the chin is pushed down
          if (uMouthOpen > 0.0) {
            float nx = (pF.x - uMouth.x) / uMouth.y;
            if (abs(nx) < 1.0) {
              float b = 1.0 - nx * nx;
              float yU = mix(uMouthCorner, uMouth.z, b);
              float yL = mix(uMouthCorner, uMouth.w, b);
              float drop = uMouthOpen * (uMouth.w - uMouth.z) * 1.35 * pow(b, 0.75);
              float yN = yL + drop;
              float teeth = mix(yU, yL, 0.5);
              float y = pF.y;
              float R = 22.0;
              if (y > yN) front = frontAt(vec2(pF.x, y - drop * clamp(1.0 - (y - yN) / R, 0.0, 1.0))).rgb;
              float inM = smoothstep(teeth - 0.5, teeth + 0.7, y) * (1.0 - smoothstep(yN - 0.4, yN + 0.4, y));
              if (inM > 0.0 || abs(y - yN) < 2.0) {
                float v = clamp((y - teeth) / max(yN - teeth, 0.5), 0.0, 1.0);
                vec3 inner = mix(vec3(0.12, 0.025, 0.012), vec3(0.34, 0.06, 0.035), v);
                vec2 tq = vec2(nx / 0.62, (y - yN + drop * 0.08) / max(drop * 0.5, 0.6));
                float tongue = 1.0 - smoothstep(0.72, 1.0, length(tq));
                vec3 tc = mix(vec3(0.93, 0.42, 0.36), vec3(0.72, 0.22, 0.2), smoothstep(-0.9, 0.3, tq.y));
                tc *= 1.0 - 0.25 * (1.0 - smoothstep(0.0, 0.08, abs(nx)));
                inner = mix(inner, tc, tongue);
                front = mix(front, inner, inM);
                float lip = (1.0 - smoothstep(0.45, 1.5, abs(y - yN))) * smoothstep(0.0, 0.2, b);
                front = mix(front, vec3(0.24, 0.085, 0.02), lip * smoothstep(0.0, 0.25, uMouthOpen));
              }
            }
          }
        }
        cF.rgb = mix(cF.rgb, front, faceW);

        vec3 col = (cF.rgb * wF + cB.rgb * wB + cL.rgb * wL + cR.rgb * wR) / (wF + wB + wL + wR);
        float relief = dot(col, vec3(0.299, 0.587, 0.114));

        // ── evolution stage: colour grade ──
        if (uHue != 0.0) col = clamp(hueTurn(col, uHue), 0.0, 1.0);
        float lum = dot(col, vec3(0.299, 0.587, 0.114));
        col = mix(vec3(lum), col, uGrade.x);
        col = (col - 0.5) * uGrade.z + 0.5;
        col = mix(col * uGrade.y, vec3(1.0), uGrade.w);
        col *= uTint.rgb;
        if (uDuo.w > 0.0) {
          float dl = dot(col, vec3(0.299, 0.587, 0.114));
          dl = clamp((dl + uDuo.y - 0.5) * uDuo.x + 0.5, 0.0, 1.0);
          vec3 ramp = dl < 0.5 ? mix(uDuoA, uDuoM, dl * 2.0) : mix(uDuoM, uDuoB, (dl - 0.5) * 2.0);
          col = mix(col, ramp, uDuo.w);
        }

        // keep the face readable under the effects
        float faceKeep = 0.0;
        for (int i = 0; i < ${MAX_EYES}; i++) {
          vec4 E = uEyes[i];
          faceKeep = max(faceKeep, 1.0 - smoothstep(1.4, 3.2, length((pF - E.xy) / E.zw)));
        }
        faceKeep *= faceW;
        // living fire (the phoenix at its peak): flames run up the body
        if (uFire > 0.0) {
          vec2 q = vec2(vRest.x * 3.6 + vRest.z * 1.8, vRest.y * 2.4 - uTime * 1.5);
          float n1 = fbm(q);
          float n2 = fbm(q * 2.3 + vec2(4.1, -uTime * 0.9));
          float tongues = smoothstep(0.56, 0.82, n1 * 0.72 + n2 * 0.42);
          vec3 fc = mix(vec3(1.0, 0.36, 0.05), vec3(1.0, 0.93, 0.55), smoothstep(0.5, 0.95, n2));
          // strongest towards the silhouette and the wing/tail tips, calmer on the chest
          float edge = 0.45 + 0.55 * (1.0 - frontFacing);
          col = mix(col, col * 1.07 + fc * 0.06, uFire);
          col += fc * tongues * uFire * 0.75 * edge * (1.0 - faceKeep * 0.9);
        }
        // crystal glints that twinkle on and off
        if (uSparkle > 0.0) {
          vec3 g = vRest * 15.0;
          float h = hash13(floor(g));
          if (h > 0.84) {
            vec3 f = fract(g) - 0.5;
            float core = 1.0 - smoothstep(0.0, 0.11, length(f.xy));
            float rays = (1.0 - smoothstep(0.0, 0.025, abs(f.x))) * (1.0 - smoothstep(0.05, 0.36, abs(f.y)))
                       + (1.0 - smoothstep(0.0, 0.025, abs(f.y))) * (1.0 - smoothstep(0.05, 0.36, abs(f.x)));
            float tw = pow(0.5 + 0.5 * sin(uTime * (1.2 + h * 2.6) + h * 71.0), 9.0);
            col += uSparkColor * (core + rays * 0.7) * tw * uSparkle * 1.5 * (1.0 - faceKeep);
          }
        }
        // the light marks of the painting (moon spots, highlights) glow
        if (uSpots > 0.0) {
          float l2 = dot(col, vec3(0.299, 0.587, 0.114));
          float sp = smoothstep(0.66, 0.9, l2) * (1.0 - faceKeep);
          col += col * sp * uSpots * (0.7 + 0.3 * sin(uTime * 2.2 + vRest.x * 6.0 + vRest.y * 4.0));
        }

        // light: painted shading stays, a little real light adds depth
        vec3 N = normalize(vN);
        if (uBump > 0.0) {
          // fine relief from the painting: feather barbs, scales and folds catch the light
          vec3 sS = dFdx(vViewPos), sT = dFdy(vViewPos);
          vec3 r1 = cross(sT, N), r2 = cross(N, sS);
          float det = dot(sS, r1);
          vec2 dh = clamp(vec2(dFdx(relief), dFdy(relief)), -0.2, 0.2);
          vec3 grad = sign(det) * (dh.x * r1 + dh.y * r2);
          N = normalize(abs(det) * N - uBump * (1.0 - faceKeep) * grad);
        }
        float ndl = dot(N, normalize(uLight));
        float shade = mix(1.0 - uShade, 1.0 + uShade * 0.35, smoothstep(-0.5, 0.85, ndl));
        vec3 V = normalize(-vViewPos);
        float fres = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 3.0);
        // rim light only on the side silhouettes — not on caps or creases that
        // face up/down (those read as bright seams across the painting)
        fres *= mix(1.0, 0.2, smoothstep(0.4, 0.85, abs(N.y)));
        col = col * shade + uRimColor * fres * uRim + col * (uEmissive + uGlowBase + uTint.w) + vec3(uFlash);
#ifdef CUT
        gl_FragColor = vec4(col, cutA);
#else
        gl_FragColor = vec4(col, 1.0);
#endif
      }`,
  });
  return { mat, uniforms };
}

// ── rig ─────────────────────────────────────────────────────────────────
export interface BuiltPart {
  id: string;
  group: THREE.Group; // pivot
  mesh: THREE.Mesh;
}

/**
 * Builds the part hierarchy for a painted model. Each part's group sits at
 * its pivot (so it rotates around it); geometry keeps a `rest` copy of the
 * original positions/normals so the painting stays glued to the surface
 * whatever the part does.
 */
export function buildPaintedParts(
  model: PaintedModel,
  mat: THREE.Material,
  outlineMat: THREE.Material | null,
  warp: Warp | null = null,
  looks: Record<string, PartLook> = {},
  round: Roundness = {},
) {
  const parts: Record<string, BuiltPart> = {};
  /** warped rest pivot of every part (where its geometry is centred) */
  const pivots: Record<string, THREE.Vector3> = {};
  const inner: Record<string, THREE.Vector3> = {};
  const root = new THREE.Group();
  const v = new THREE.Vector3();
  for (const def of model.parts) {
    const geo = def.type === "mesh" ? meshGeometry(def.mesh!) : extrudeGeometry(def);
    if (!geo.getAttribute("rest")) {
      const pos = geo.attributes.position as THREE.BufferAttribute;
      const nor = geo.attributes.normal as THREE.BufferAttribute;
      geo.setAttribute("rest", new THREE.BufferAttribute(new Float32Array(pos.array as ArrayLike<number>), 3));
      geo.setAttribute("restN", new THREE.BufferAttribute(new Float32Array(nor.array as ArrayLike<number>), 3));
    }
    const look = looks[def.id] ?? {};
    const piv = new THREE.Vector3(...(def.pivot ?? [0, 0, 0]));
    const Pw = warp ? warp.point(piv.clone()) : piv.clone();
    const P = look.move ? Pw.clone().add(new THREE.Vector3(...look.move)) : Pw.clone();
    pivots[def.id] = Pw;
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const k = round[def.id] ?? 0;
    if (k > 0 && def.type === "mesh") {
      // rounder: every point moves towards the ellipsoid of the part's bounds
      geo.computeBoundingBox();
      const bb = geo.boundingBox!;
      const c = bb.getCenter(new THREE.Vector3());
      const r = bb.getSize(new THREE.Vector3()).multiplyScalar(0.5);
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).sub(c).divide(r);
        const len = Math.max(1e-6, v.length());
        v.multiplyScalar(1 - k + k / len).multiply(r).add(c);
        pos.setXYZ(i, v.x, v.y, v.z);
      }
      if (!warp) geo.computeVertexNormals();
    }
    if (warp && def.type === "mesh") {
      // the shape itself goes through the warp, so it stays glued to its neighbours
      for (let i = 0; i < pos.count; i++) {
        warp.point(v.fromBufferAttribute(pos, i));
        pos.setXYZ(i, v.x - Pw.x, v.y - Pw.y, v.z - Pw.z);
      }
      geo.computeVertexNormals();
    } else {
      // cards keep their shape and scale with the region they hang off
      const k = warp ? warp.scaleAt(piv.y) : 1;
      for (let i = 0; i < pos.count; i++) {
        pos.setXYZ(i, (pos.getX(i) - piv.x) * k, (pos.getY(i) - piv.y) * k, (pos.getZ(i) - piv.z) * k);
      }
    }
    pos.needsUpdate = true;
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    const sc = vec3Of(look.scale);
    mesh.scale.copy(sc);
    if (look.rot) mesh.rotation.set(look.rot[0], look.rot[1], look.rot[2], look.rotOrder ?? "XYZ");
    if (look.hide || (def.optional && !look.show)) mesh.visible = false;
    if (look.order) mesh.renderOrder = look.order;
    inner[def.id] = sc;
    if (outlineMat && def.outline !== false) {
      const o = new THREE.Mesh(geo, outlineMat);
      o.name = "outline";
      mesh.add(o);
    }
    const group = new THREE.Group();
    group.add(mesh);
    parts[def.id] = { id: def.id, group, mesh };
    const parent = def.parent ? parts[def.parent] : null;
    if (parent) {
      // children sit where the (possibly resized) parent puts them and
      // ride along with the parent's own move
      const rel = P.clone().sub(pivots[def.parent!]).multiply(inner[def.parent!]);
      group.position.copy(rel);
      parent.group.add(group);
    } else {
      group.position.copy(P);
      root.add(group);
    }
  }
  return { root, parts, pivots };
}

/** Common base for the painted characters. */
export abstract class PaintedRig extends CompanionRig {
  protected model: PaintedModel;
  protected uni!: PaintedUniforms;
  protected parts: Record<string, BuiltPart> = {};
  protected pivots: Record<string, THREE.Vector3> = {};
  protected copies: Record<string, THREE.Mesh> = {};
  protected body = new THREE.Group();
  protected look: StageLook;
  protected warp: Warp | null;
  protected baseMat: THREE.ShaderMaterial;
  private tintCache = new Map<string, THREE.ShaderMaterial>();
  private cutCache = new Map<THREE.ShaderMaterial, THREE.ShaderMaterial>();

  constructor(stage: number, model: PaintedModel, tex: THREE.Texture, look: StageLook = {}) {
    super(stage);
    this.model = model;
    this.look = look;
    // close to orthographic, like the sheet's views
    this.cameraFov = 16;
    this.cameraTilt = 0.05;
    const { mat, uniforms } = paintedMaterial(model, tex, this.themeFor());
    this.mats.track(mat);
    this.baseMat = mat;
    this.uni = uniforms;
    this.warp = look.warp ? new Warp(look.warp) : null;
    const built = buildPaintedParts(model, mat, null, this.warp, look.parts ?? {}, look.round ?? {});
    this.parts = built.parts;
    this.pivots = built.pivots;
    this.body.add(built.root);
    this.root.add(this.body);
    for (const [id, pl] of Object.entries(look.parts ?? {})) {
      if ((pl.tint || pl.glow || pl.paintX) && this.parts[id]) this.parts[id].mesh.material = this.tinted(pl.tint, pl.glow, pl.paintX);
    }
    for (const c of look.copies ?? []) this.addCopy(c);
    const g = look.grade ?? {};
    const u = this.uni;
    (u.uGrade.value as THREE.Vector4).set(g.sat ?? 1, g.bright ?? 1, g.contrast ?? 1, g.lift ?? 0);
    u.uHue.value = g.hue ?? 0;
    u.uEyeBulge.value = look.eyes ?? 1;
    u.uGlowBase.value = look.glow ?? 0;
    u.uFire.value = look.fx?.fire ?? 0;
    u.uSparkle.value = look.fx?.sparkle ?? 0;
    u.uSpots.value = look.fx?.spots ?? 0;
    u.uBump.value = look.bump ?? 0.01;
    if (look.sparkColor) (u.uSparkColor.value as THREE.Color).set(look.sparkColor);
    // the atlas texture belongs to the provider (shared, cached) — not disposed here
  }

  /** the painted material with its own colour multiplier/glow (shares everything else) */
  /** the painting on a soft membrane: the same look as `src`, a vertex shader that flexes the patch (see FLEX_VERTEX) */
  protected flexMaterial(src: THREE.ShaderMaterial = this.baseMat) {
    const m = new THREE.ShaderMaterial({
      uniforms: { ...src.uniforms, uFlex: { value: new THREE.Vector4(0, 0, 0, 1) } },
      vertexShader: FLEX_VERTEX,
      fragmentShader: src.fragmentShader,
      defines: { CUT: 1 },
      alphaToCoverage: true,
    });
    this.mats.track(m);
    return m;
  }

  /**
   * The same painting, but only where the drawing is. Loose patches (feathers, membranes) are cut
   * from the sheet's silhouette in rays and so also span the gap between two feathers — that
   * gap stays empty here (see CUT in the fragment shader) instead of showing the sheet's matte.
   */
  protected cutOf(src: THREE.ShaderMaterial = this.baseMat) {
    let m = this.cutCache.get(src);
    if (!m) {
      m = new THREE.ShaderMaterial({
        uniforms: { ...src.uniforms },
        vertexShader: src.vertexShader,
        fragmentShader: src.fragmentShader,
        defines: { CUT: 1 },
        alphaToCoverage: true,
      });
      this.mats.track(m);
      this.cutCache.set(src, m);
    }
    return m;
  }

  protected tinted(tint: [number, number, number] = [1, 1, 1], glow = 0, remap?: [number, number, number]) {
    const key = `${tint.join(",")}|${glow}|${remap?.join(",") ?? ""}`;
    let m = this.tintCache.get(key);
    if (!m) {
      const extra: Record<string, THREE.IUniform> = { uTint: { value: new THREE.Vector4(tint[0], tint[1], tint[2], glow) } };
      if (remap) extra.uRemap = { value: new THREE.Vector4(remap[0], remap[1], remap[2], 0) };
      m = new THREE.ShaderMaterial({
        uniforms: { ...this.baseMat.uniforms, ...extra },
        vertexShader: this.baseMat.vertexShader,
        fragmentShader: this.baseMat.fragmentShader,
      });
      this.mats.track(m);
      this.tintCache.set(key, m);
    }
    return m;
  }

  /** an extra copy of a painted part, riding on that part's animation */
  protected addCopy(c: CopyLook) {
    const src = this.parts[c.of];
    if (!src) return null;
    const m = new THREE.Mesh(src.mesh.geometry, c.tint || c.glow ? this.tinted(c.tint, c.glow) : src.mesh.material);
    m.frustumCulled = false;
    src.mesh.updateMatrix();
    const extra = new THREE.Matrix4().compose(
      new THREE.Vector3(...(c.move ?? [0, 0, 0])),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...(c.rot ?? [0, 0, 0]))),
      vec3Of(c.scale),
    );
    m.matrixAutoUpdate = false;
    m.matrix.multiplyMatrices(extra, src.mesh.matrix);
    if (c.hide) m.visible = false;
    if (c.order) m.renderOrder = c.order;
    src.group.add(m);
    this.copies[c.id ?? `${c.of}Copy${Object.keys(this.copies).length}`] = m;
    return m;
  }

  /**
   * A fan of loose feathers hanging on a part (a wing, the tail). The part's
   * own card keeps only the inner base; the strips carry the outer feathers
   * with the same painting. The fan follows the part's look (scale / turn).
   */
  protected addFan(
    partId: string,
    strips: FanStrip[],
    o: {
      zOf: (x: number, y: number) => number;
      shape?: Partial<FeatherShape>;
      paint?: FeatherPaint;
      tint?: [number, number, number];
      glow?: number;
      /** extra transform (a second, darker wing layer behind the first) */
      extra?: THREE.Matrix4;
      seed?: number;
    },
  ) {
    const def = this.model.parts.find((p) => p.id === partId)!;
    const piv = def.pivot ?? [0, 0, 0];
    const k = this.warp ? this.warp.scaleAt(piv[1]) : 1;
    const mat = this.cutOf(o.tint || o.glow ? this.tinted(o.tint, o.glow ?? 0) : this.baseMat);
    const paint: FeatherPaint = o.paint ?? { top: "front", bottom: "back" };
    const place = (x: number, y: number) => new THREE.Vector3((x - piv[0]) * k, (y - piv[1]) * k, -piv[2] * k);
    const fan = FeatherFan.fromStrips(strips, mat, { ...DEFAULT_SHAPE, ...(o.shape ?? {}) }, paint, place, o.zOf, k, o.seed ?? 1);
    const mesh = this.parts[partId].mesh;
    const root = fan.root;
    mesh.updateMatrix();
    if (o.extra) {
      root.matrixAutoUpdate = false;
      root.matrix.multiplyMatrices(o.extra, mesh.matrix);
    } else {
      root.position.copy(mesh.position);
      root.quaternion.copy(mesh.quaternion);
      root.scale.copy(mesh.scale);
    }
    this.parts[partId].group.add(root);
    return fan;
  }

  /** model-space point of the sheet (rest pose) → local point of a part's group */
  protected restToPart(partId: string, x: number, y: number, z: number) {
    const v = new THREE.Vector3(x, y, z);
    if (this.warp) this.warp.point(v);
    return v.sub(this.pivots[partId] ?? new THREE.Vector3());
  }
  /** an empty anchor on a part at a sheet (rest) position */
  protected anchor(partId: string, x: number, y: number, z: number) {
    const a = new THREE.Object3D();
    a.position.copy(this.restToPart(partId, x, y, z));
    this.parts[partId].group.add(a);
    return a;
  }
  /** size factor of the warp at a height (1 without a warp) */
  protected sizeAt(y: number) {
    return this.warp ? this.warp.scaleAt(y) : 1;
  }

  /** a mesh with the character's own painting (geometry needs rest/restN) */
  protected paintedMesh(geo: THREE.BufferGeometry, parent: THREE.Object3D, tint?: [number, number, number], glow = 0) {
    const m = new THREE.Mesh(geo, tint || glow ? this.tinted(tint, glow) : this.baseMat);
    m.frustumCulled = false;
    parent.add(m);
    return m;
  }

  private outliner: Outliner | null = null;
  /** the sheet-like dark outline for a modelled mesh (e.g. a feather) */
  protected outlineMesh(m: THREE.Mesh, t = 0.009) {
    this.outliner ??= new Outliner(this.mats, this.outlineColor(), t);
    this.outliner.add(m, { smooth: true, t });
  }
  /** painterly toon material for modelled accessories */
  protected toon(c: ToonColors, o: Parameters<typeof toonMaterial>[2] = {}) {
    return toonMaterial(this.mats, c, { rim: this.theme.rim, ...o });
  }
  /** add an accessory mesh with the sheet-like dark outline */
  protected accessory(geo: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D, outline = 0.009) {
    const m = new THREE.Mesh(geo, mat);
    m.frustumCulled = false;
    parent.add(m);
    if (outline > 0) {
      this.outliner ??= new Outliner(this.mats, this.outlineColor(), outline);
      this.outliner.add(m, { smooth: true, t: outline });
    }
    return m;
  }
  private skinBase: { rim: number; rimColor: THREE.Color; glow: number; sparkle: number; sparkColor: THREE.Color; hue: number } | null = null;
  override applySkin(def: SkinDef | null) {
    const u = this.uni;
    this.skinBase ??= {
      rim: u.uRim.value, rimColor: (u.uRimColor.value as THREE.Color).clone(), glow: u.uGlowBase.value,
      sparkle: u.uSparkle.value, sparkColor: (u.uSparkColor.value as THREE.Color).clone(), hue: u.uHue.value,
    };
    const b = this.skinBase;
    if (!def) {
      (u.uDuo.value as THREE.Vector4).set(1, 0, 0, 0);
      u.uRim.value = b.rim; (u.uRimColor.value as THREE.Color).copy(b.rimColor);
      u.uGlowBase.value = b.glow; u.uSparkle.value = b.sparkle; (u.uSparkColor.value as THREE.Color).copy(b.sparkColor);
      u.uHue.value = b.hue;
      return;
    }
    (u.uDuoA.value as THREE.Color).set(def.ramp[0]);
    (u.uDuoM.value as THREE.Color).set(def.ramp[1]);
    (u.uDuoB.value as THREE.Color).set(def.ramp[2]);
    // darker paintings (Anka's deep reds) are lifted so every figure fills the ramp
    const kindBias = this.kind === "anka" ? 0.16 : this.kind === "layla" ? -0.04 : 0;
    (u.uDuo.value as THREE.Vector4).set(def.contrast ?? 1.25, (def.bias ?? 0) + kindBias, 0, def.mix);
    u.uRim.value = def.rim; (u.uRimColor.value as THREE.Color).set(def.rimColor);
    u.uGlowBase.value = b.glow + (def.glow ?? 0);
    u.uSparkle.value = Math.max(b.sparkle, def.sparkle ?? 0);
    (u.uSparkColor.value as THREE.Color).set(def.sparkColor ?? "#FFFFFF");
    u.uHue.value = b.hue;
  }
  override skinHue(turn: number) {
    this.uni.uHue.value = (this.skinBase?.hue ?? 0) + turn;
  }
  override outfitAnchor() {
    const node = this.part("head");
    const shape = this.parts.head?.mesh;
    return node && shape ? { node, shape } : null;
  }
  protected abstract themeFor(): Theme;
  protected outlineColor(): THREE.ColorRepresentation {
    return "#1b0d14";
  }
  protected part(id: string) {
    return this.parts[id]?.group;
  }

  /** Map the shared expression state onto the shader overlays. */
  protected applyFace() {
    const e = this.e;
    const u = this.uni;
    const L = this.eyeLook(1), R = this.eyeLook(-1);
    // uEyes[0] is the screen-left eye = the character's RIGHT eye
    (u.uLid.value as THREE.Vector2).set(Math.min(1, R.top), Math.min(1, L.top));
    u.uLidTilt.value = e.lidTilt;
    u.uHappy.value = e.happy;
    (u.uLook.value as THREE.Vector2).set(-e.lookX * 3.2, e.lookY * 2.4);
    u.uGlow.value = e.glow;
    u.uBlush.value = e.blush;
    u.uMouthOpen.value = Math.max(0, e.mouthOpen - 0.15) * 1.2;
    u.uTime.value = this.t;
  }
}
