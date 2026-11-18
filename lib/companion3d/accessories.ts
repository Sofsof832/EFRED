// lib/companion3d/accessories.ts
// Things a companion earns on its way up — crowns, circlets, gems, a magic
// lamp, a sun halo, a moon tiara. They are modelled (not painted), so they
// get a painterly toon shader that matches the sheets: soft two-tone light,
// a bright brush-stroke highlight, warm rim light and a dark outline.

import * as THREE from "three";
import { Mats, TAU, crescentShape, starShape } from "./kit";

export interface ToonColors {
  base: string;
  shade: string;
  light: string;
  spec?: string;
}
export const GOLD: ToonColors = { base: "#F4B731", shade: "#9C5A10", light: "#FFE68C", spec: "#FFFCEB" };
export const ROSE_GOLD: ToonColors = { base: "#F3B08F", shade: "#9A5446", light: "#FFE3D2", spec: "#FFFFFF" };
export const SILVER: ToonColors = { base: "#DCE3F5", shade: "#7B83A6", light: "#FFFFFF", spec: "#FFFFFF" };
export const RUBY: ToonColors = { base: "#E11D48", shade: "#6E0723", light: "#FF8FA8", spec: "#FFFFFF" };
export const SAPPHIRE: ToonColors = { base: "#2F7BF5", shade: "#0E2A78", light: "#9CC8FF", spec: "#FFFFFF" };
export const TEAL_GEM: ToonColors = { base: "#2DD4BF", shade: "#0B5D5A", light: "#B6FFF4", spec: "#FFFFFF" };
export const AMETHYST: ToonColors = { base: "#A78BFA", shade: "#4C1D95", light: "#E9DDFF", spec: "#FFFFFF" };
export const MOON: ToonColors = { base: "#F4F1FF", shade: "#A59BD6", light: "#FFFFFF", spec: "#FFFFFF" };

const LIGHT = new THREE.Vector3(0.45, 0.65, 0.62).normalize();

/** Painterly toon surface for modelled accessories. */
export function toonMaterial(
  mats: Mats,
  c: ToonColors,
  o: { gloss?: number; rim?: string; rimK?: number; glow?: number; side?: THREE.Side; flat?: boolean } = {},
) {
  return mats.track(
    new THREE.ShaderMaterial({
      uniforms: {
        uBase: { value: new THREE.Color(c.base) },
        uShade: { value: new THREE.Color(c.shade) },
        uLight: { value: new THREE.Color(c.light) },
        uSpec: { value: new THREE.Color(c.spec ?? "#ffffff") },
        uRimC: { value: new THREE.Color(o.rim ?? c.light) },
        uRimK: { value: o.rimK ?? 0.45 },
        uGloss: { value: o.gloss ?? 40 },
        uGlow: { value: o.glow ?? 0 },
        uL: { value: LIGHT.clone() },
      },
      vertexShader: /* glsl */ `
        varying vec3 vN;
        varying vec3 vV;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vV = -mv.xyz;
          vN = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uBase, uShade, uLight, uSpec, uRimC, uL;
        uniform float uRimK, uGloss, uGlow;
        varying vec3 vN;
        varying vec3 vV;
        void main() {
          vec3 N = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0);
          vec3 V = normalize(vV);
          float w = dot(N, uL) * 0.5 + 0.5;
          vec3 c = mix(uShade, uBase, smoothstep(0.22, 0.62, w));
          c = mix(c, uLight, smoothstep(0.7, 0.97, w) * 0.75);
          vec3 H = normalize(uL + V);
          float sp = pow(max(dot(N, H), 0.0), uGloss);
          c += uSpec * smoothstep(0.3, 0.62, sp) * 0.85;
          float fres = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 3.0);
          c += uRimC * fres * uRimK;
          c += uBase * uGlow;
          if (!gl_FrontFacing) c *= 0.62;
          gl_FragColor = vec4(c, 1.0);
        }`,
      side: o.side ?? THREE.FrontSide,
    }),
  );
}

/** flat-shaded copy (cut gems, crystal) */
export function faceted(g: THREE.BufferGeometry) {
  const f = g.index ? g.toNonIndexed() : g;
  f.computeVertexNormals();
  return f;
}

/** a cut gem, pointing along +z (towards the viewer) */
export function gemGeometry(r = 0.05, long = 1.25) {
  const g = new THREE.OctahedronGeometry(r, 0);
  g.scale(1, long, 0.62);
  return faceted(g);
}

/** a teardrop gem (pendants, circlets) */
export function dropGemGeometry(r = 0.05) {
  const pts: THREE.Vector2[] = [];
  const n = 8;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const y = -r * 1.5 + t * r * 2.6;
    const rad = Math.sin(Math.PI * Math.pow(t, 0.7)) * r * (t < 0.55 ? 1 : 1 - (t - 0.55) * 1.4);
    pts.push(new THREE.Vector2(Math.max(0.0001, rad), y));
  }
  const g = new THREE.LatheGeometry(pts, 7);
  g.scale(1, 1, 0.55);
  return faceted(g);
}

export interface HugOpts {
  /** band height at the front (y up), with `tilt` it rises/falls around the head */
  y: number;
  tilt?: number;
  height: number | ((a: number) => number);
  /** gap between the surface and the band */
  offset?: number;
  thick?: number;
  /** lean the top outwards (crowns flare) */
  flare?: number;
  seg?: number;
  /** angular range (radians, 0 = front) */
  from?: number;
  to?: number;
}

/**
 * A band that hugs a mesh (head bands, crowns): rays are cast from outside
 * towards the mesh's vertical axis, so it follows the actual painted shape.
 * Returned geometry is in `space`'s local coordinates.
 */
export function hugBand(target: THREE.Object3D, space: THREE.Object3D, o: HugOpts) {
  const seg = o.seg ?? 48;
  const from = o.from ?? -Math.PI, to = o.to ?? Math.PI;
  const full = Math.abs(to - from - TAU) < 1e-6;
  const ray = new THREE.Raycaster();
  target.updateWorldMatrix(true, true);
  space.updateWorldMatrix(true, false);
  const box = new THREE.Box3().setFromObject(target);
  const c = box.getCenter(new THREE.Vector3());
  const R = box.getSize(new THREE.Vector3()).length() + 1;
  const outer: THREE.Vector3[] = [], top: THREE.Vector3[] = [];
  const off = o.offset ?? 0.012, th = o.thick ?? 0.02;
  const hFn = typeof o.height === "number" ? () => o.height as number : o.height;
  let last: THREE.Vector3 | null = null;
  const n = full ? seg : seg + 1;
  for (let i = 0; i < n; i++) {
    const a = from + ((to - from) * i) / seg;
    const d = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
    const y = o.y + (o.tilt ?? 0) * (1 - Math.cos(a)) * 0.5;
    ray.set(new THREE.Vector3(c.x + d.x * R, y, c.z + d.z * R), d.clone().negate());
    const hit = ray.intersectObject(target, true).find((h) => (h.object as THREE.Mesh).isMesh && h.object.name !== "outline");
    const p = hit ? hit.point.clone() : last ? last.clone() : new THREE.Vector3(c.x + d.x * 0.3, y, c.z + d.z * 0.3);
    last = p;
    const b = p.clone().addScaledVector(d, off);
    const h = hFn(a);
    const t = b.clone().add(new THREE.Vector3(0, h, 0)).addScaledVector(d, (o.flare ?? 0) * h);
    outer.push(space.worldToLocal(b));
    top.push(space.worldToLocal(t));
  }
  // closed band with thickness: outer, top rim, inner, bottom rim
  const pos: number[] = [];
  const idx: number[] = [];
  const centre = space.worldToLocal(c.clone());
  const inward = (p: THREE.Vector3) => {
    const d = new THREE.Vector3(centre.x - p.x, 0, centre.z - p.z).normalize();
    return p.clone().addScaledVector(d, th);
  };
  const rings = [outer, top, top.map(inward), outer.map(inward)];
  for (const r of rings) for (const p of r) pos.push(p.x, p.y, p.z);
  const m = outer.length;
  for (let k = 0; k < 4; k++) {
    const A = k * m, B = ((k + 1) % 4) * m;
    for (let i = 0; i < (full ? m : m - 1); i++) {
      const j = (i + 1) % m;
      idx.push(A + i, A + j, B + i, A + j, B + j, B + i);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return { geometry: g, outer, top, centre };
}

/** crown spikes: `n` peaks around the band (front peak tallest) */
export function crownProfile(n: number, base: number, spike: number, frontBoost = 0.35) {
  return (a: number) => {
    const k = Math.pow(Math.abs(Math.cos((a * n) / 2)), 3);
    const front = 1 + frontBoost * Math.max(0, Math.cos(a)) ** 4;
    return base + spike * k * front;
  };
}

/** angles of the crown tips of `crownProfile(n, …)` (0 = the front tip) */
export function crownTips(n: number) {
  const out: number[] = [];
  for (let k = 0; k < n; k++) {
    let a = (TAU * k) / n;
    if (a > Math.PI) a -= TAU;
    out.push(a);
  }
  return out;
}

/** Aladdin-style oil lamp, spout towards +x, about 0.42 long */
export function lampGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  // squat body
  const body: THREE.Vector2[] = [];
  for (let i = 0; i <= 14; i++) {
    const t = i / 14;
    const a = t * Math.PI;
    body.push(new THREE.Vector2(Math.max(0.002, Math.sin(a) * 0.13 * (1 - 0.15 * t)), -Math.cos(a) * 0.07));
  }
  const b = new THREE.LatheGeometry(body, 22);
  b.scale(1.25, 1, 1);
  parts.push(b);
  // foot
  const foot = new THREE.CylinderGeometry(0.05, 0.065, 0.035, 18);
  foot.translate(0, -0.085, 0);
  parts.push(foot);
  // lid + knob
  const lid = new THREE.SphereGeometry(0.06, 16, 8, 0, TAU, 0, Math.PI / 2);
  lid.scale(1, 0.7, 1);
  lid.translate(0, 0.055, 0);
  parts.push(lid);
  const knob = new THREE.SphereGeometry(0.022, 12, 8);
  knob.translate(0, 0.105, 0);
  parts.push(knob);
  // spout: a tapering curved tube
  const sp = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.12, 0.0, 0),
    new THREE.Vector3(0.2, 0.025, 0),
    new THREE.Vector3(0.27, 0.06, 0),
    new THREE.Vector3(0.31, 0.1, 0),
  ]);
  const tube = new THREE.TubeGeometry(sp, 12, 0.03, 10, false);
  const tp = tube.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < tp.count; i++) {
    // taper towards the tip
    const v = new THREE.Vector3().fromBufferAttribute(tp, i);
    const t = Math.min(1, Math.max(0, (v.x - 0.12) / 0.2));
    const cpt = sp.getPoint(t);
    const k = 1 - t * 0.55;
    tp.setXYZ(i, cpt.x + (v.x - cpt.x) * k, cpt.y + (v.y - cpt.y) * k, cpt.z + (v.z - cpt.z) * k);
  }
  tube.computeVertexNormals();
  parts.push(tube);
  // handle
  const handle = new THREE.TorusGeometry(0.06, 0.016, 8, 18, Math.PI * 1.25);
  handle.rotateZ(Math.PI * 0.62);
  handle.translate(-0.16, 0.02, 0);
  parts.push(handle);
  return parts;
}

/** sun halo: a ring with long and short rays (flat, faces +z) */
export function sunHaloGeometry(r = 0.55, rays = 16) {
  const sh = new THREE.Shape();
  const n = rays * 2;
  for (let i = 0; i <= n * 4; i++) {
    const a = (i / (n * 4)) * TAU;
    const ray = i % 4 === 0 ? (Math.floor(i / 4) % 2 === 0 ? 1.42 : 1.22) : 1.0;
    const rr = r * (i % 4 === 0 ? ray : 1.0);
    const x = Math.sin(a) * rr, y = Math.cos(a) * rr;
    if (i === 0) sh.moveTo(x, y);
    else sh.lineTo(x, y);
  }
  const hole = new THREE.Path();
  for (let i = 0; i <= 48; i++) {
    const a = (i / 48) * TAU;
    const x = Math.sin(a) * r * 0.78, y = Math.cos(a) * r * 0.78;
    if (i === 0) hole.moveTo(x, y);
    else hole.lineTo(x, y);
  }
  sh.holes.push(hole);
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.02, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.008, bevelSegments: 2, curveSegments: 4 });
  g.translate(0, 0, -0.01);
  return g;
}

/** soft additive disc for glows behind accessories */
export function glowDisc(mats: Mats, color: string, r: number, alpha = 0.6) {
  const m = mats.track(
    new THREE.ShaderMaterial({
      uniforms: { uC: { value: new THREE.Color(color) }, uA: { value: alpha } },
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform vec3 uC; uniform float uA; varying vec2 vUv;
        void main() { float d = length(vUv - 0.5) * 2.0; float a = pow(max(0.0, 1.0 - d), 2.2) * uA; gl_FragColor = vec4(uC * a, a); }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(r * 2, r * 2), m);
  mesh.userData.noBounds = true;
  return mesh;
}

/** soft light rays (additive, faces +z) — sun halos, holy light */
export function raysDisc(mats: Mats, color: string, r: number, rays = 12, alpha = 0.55) {
  const m = mats.track(
    new THREE.ShaderMaterial({
      uniforms: { uC: { value: new THREE.Color(color) }, uA: { value: alpha }, uN: { value: rays }, uT: { value: 0 } },
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform vec3 uC; uniform float uA, uN, uT; varying vec2 vUv;
        void main() {
          vec2 p = (vUv - 0.5) * 2.0;
          float d = length(p);
          float a = atan(p.y, p.x);
          float ray = pow(max(0.0, cos(a * uN + uT)), 10.0) + 0.6 * pow(max(0.0, cos(a * uN * 0.5 + 1.3 - uT * 0.7)), 18.0);
          float fall = smoothstep(1.0, 0.25, d) * smoothstep(0.18, 0.42, d);
          float core = pow(max(0.0, 1.0 - d), 3.0) * 0.6;
          float al = (ray * fall + core) * uA;
          gl_FragColor = vec4(uC * al, al);
        }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(r * 2, r * 2), m);
  mesh.userData.noBounds = true;
  return mesh;
}

/** crescent moon (tiaras), faces +z */
export function crescentGeometry(r = 0.1, depth = 0.025) {
  const g = new THREE.ExtrudeGeometry(crescentShape(r, 0.8, 0.42), { depth, bevelEnabled: true, bevelThickness: depth * 0.5, bevelSize: depth * 0.4, bevelSegments: 2, curveSegments: 10 });
  g.translate(0, 0, -depth / 2);
  return g;
}

/** a small five-point star (gems on tiaras) */
export function starGeometry(r = 0.04, depth = 0.015) {
  const g = new THREE.ExtrudeGeometry(starShape(r, 0.45), { depth, bevelEnabled: true, bevelThickness: depth * 0.6, bevelSize: depth * 0.5, bevelSegments: 1 });
  g.translate(0, 0, -depth / 2);
  return g;
}

/** flame-shaped blade (gold crest crowns), base at 0, tip at +y */
export function flameBladeGeometry(w = 0.08, h = 0.3, curl = 0.25, depth = 0.025) {
  const sh = new THREE.Shape();
  sh.moveTo(-w, 0);
  sh.bezierCurveTo(-w * 1.15, h * 0.35, -w * 0.4, h * 0.55, curl * w, h);
  sh.bezierCurveTo(w * 0.35, h * 0.62, w * 1.1, h * 0.4, w, 0);
  sh.quadraticCurveTo(0, -w * 0.35, -w, 0);
  const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: true, bevelThickness: depth * 0.5, bevelSize: depth * 0.45, bevelSegments: 2, curveSegments: 8 });
  g.translate(0, 0, -depth / 2);
  return g;
}
