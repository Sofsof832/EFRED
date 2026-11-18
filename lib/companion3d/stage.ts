// lib/companion3d/stage.ts
// Scene, camera, lights and ground shadow around one companion. Renderer-
// agnostic: the browser passes a normal WebGLRenderer, the app one created
// on an expo-gl context (components/Companion3D.tsx).

import * as THREE from "three";
import type { CompanionKind, CompanionRig, Mood, Reaction } from "./rig";
import { createRig } from "./characters";
import { col, damp } from "./kit";

import { Outfit, attachOutfit, isOutfitId, type OutfitId } from "./outfits";
import { SkinFx, skinDef } from "./skins";
export interface StageOptions {
  /** drawing-buffer size in physical pixels */
  width: number;
  height: number;
  /**
   * How much bigger the GL view is than the character's own box — the
   * character fills 1/margin of the view, the rest is room for fire,
   * hearts and bursts. 1.6 = view is 1.6× the box.
   */
  margin?: number;
}

const FOV = 26;

export class CompanionStage {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 80);
  rig: CompanionRig | null = null;
  private outfit: Outfit | null = null;
  private outfitId: OutfitId | null = null;
  private skin: SkinFx | null = null;
  private skinId: string | null = null;
  private shadow: THREE.Mesh;
  private shadowMat: THREE.ShaderMaterial;
  private rim: THREE.DirectionalLight;
  private margin: number;
  private w: number;
  private h: number;
  private camTarget = new THREE.Vector3();
  private camDist = 6;
  private lean = 0;

  constructor(readonly renderer: THREE.WebGLRenderer, opts: StageOptions) {
    this.w = opts.width;
    this.h = opts.height;
    this.margin = opts.margin ?? 1.6;
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    const hemi = new THREE.HemisphereLight(0xfff8f0, 0x463c5c, 1.55);
    const key = new THREE.DirectionalLight(0xffffff, 2.45);
    key.position.set(2.2, 3.6, 4.6);
    const fill = new THREE.DirectionalLight(0xd8ccff, 0.55);
    fill.position.set(-3.5, 0.6, 2.4);
    this.rim = new THREE.DirectionalLight(0xffffff, 2.2);
    this.rim.position.set(-2.6, 2.4, -3.8);
    const rim2 = new THREE.DirectionalLight(0xffffff, 0.8);
    rim2.position.set(3, 1.2, -3);
    this.scene.add(hemi, key, fill, this.rim, rim2);

    this.shadowMat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: col("#12051f") }, uAlpha: { value: 0.42 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        uniform vec3 uColor; uniform float uAlpha; varying vec2 vUv;
        void main(){
          float d = length(vUv - 0.5) * 2.0;
          float a = (1.0 - smoothstep(0.0, 1.0, d));
          gl_FragColor = vec4(uColor, a * a * uAlpha);
          #include <colorspace_fragment>
        }`,
      transparent: true,
      depthWrite: false,
    });
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.shadowMat);
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.renderOrder = -1;
    this.scene.add(this.shadow);
    this.resize(opts.width, opts.height);
  }

  setCompanion(kind: CompanionKind, stage: number) {
    const prev = this.rig;
    const mood = prev?.mood ?? "idle";
    this.outfit?.dispose();
    this.outfit = null;
    this.skin?.dispose(false);
    this.skin = null;
    if (prev) prev.dispose();
    const rig = createRig(kind, stage);
    rig.setMood(mood);
    this.rig = rig;
    this.scene.add(rig.root, rig.fx);
    this.rim.color.set(rig.theme.rim);
    this.shadowMat.uniforms.uColor.value = col(rig.theme.shadow);
    this.frameCamera();
    this.pxScale = this.h / 2 / Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const sd = skinDef(this.skinId);
    if (sd) this.skin = new SkinFx(sd, rig);
    if (this.outfitId) this.outfit = attachOutfit(rig, this.outfitId);
    return rig;
  }

  /** Plus skin for the whole figure (skins.ts); null/unknown id = original look. Survives setCompanion. */
  setSkin(id: string | null | undefined) {
    const sd = skinDef(id);
    if ((sd?.id ?? null) === this.skinId) return;
    this.skinId = sd?.id ?? null;
    this.skin?.dispose();
    this.skin = sd && this.rig ? new SkinFx(sd, this.rig) : null;
  }

  /** Plus outfit on the head (outfits.ts); null/unknown id removes it. Survives setCompanion. */
  setOutfit(id: string | null | undefined) {
    const next = isOutfitId(id) ? id : null;
    if (next === this.outfitId) return;
    this.outfitId = next;
    this.outfit?.dispose();
    this.outfit = next && this.rig ? attachOutfit(this.rig, next) : null;
  }

  private frameCamera() {
    const rig = this.rig;
    if (!rig) return;
    const b = rig.bounds;
    const size = new THREE.Vector3();
    b.getSize(size);
    const aspect = this.w / Math.max(1, this.h);
    // fit "contain" like the PNG art did: height, or width on wide poses
    const need = Math.max(size.y, size.x / aspect) * 1.02;
    const fill = 1 / this.margin;
    const visH = need / fill;
    const fov = rig.cameraFov ?? FOV;
    if (this.camera.fov !== fov) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    this.camDist = visH / (2 * Math.tan(THREE.MathUtils.degToRad(fov / 2)));
    this.camTarget.set((b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, 0);
    const sw = Math.max(size.x, size.z) * 1.15;
    this.shadow.scale.set(sw, sw * 0.55, 1);
    this.shadow.position.set(this.camTarget.x, Math.min(0.002, b.min.y + 0.002), 0);
    this.placeCamera();
  }

  private placeCamera() {
    const d = this.camDist;
    const tilt = this.rig?.cameraTilt ?? 0.12;
    this.camera.position.set(this.camTarget.x, this.camTarget.y + d * Math.sin(tilt), d * Math.cos(tilt));
    this.camera.lookAt(this.camTarget);
    this.camera.updateMatrixWorld();
  }

  get viewWidth() {
    return this.w;
  }
  get viewHeight() {
    return this.h;
  }

  resize(width: number, height: number) {
    this.w = width;
    this.h = height;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
    this.frameCamera();
    const scale = height / 2 / Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    if (this.rig) {
      this.rig.glowFx.setScale(scale);
      this.rig.softFx.setScale(scale);
    }
    this.pxScale = scale;
  }
  private pxScale = 400;

  frame(dt: number) {
    const rig = this.rig;
    if (rig) {
      rig.glowFx.setScale(this.pxScale);
      rig.softFx.setScale(this.pxScale);
      rig.update(dt);
      this.outfit?.tick(dt);
      this.skin?.tick(dt);
      const lift = Math.max(0, rig.root.position.y);
      const s = 1 / (1 + lift * 1.6);
      this.shadow.scale.x = Math.abs(this.shadow.scale.x);
      this.shadowMat.uniforms.uAlpha.value = 0.42 * s * (rig.kind === "dschinn" || (rig.kind === "layla" && rig.stage > 1) ? 0.6 : 1);
      this.shadow.position.x = this.camTarget.x + rig.root.position.x;
      this.shadow.position.z = rig.root.position.z;
      // camera leans a hair towards where the character leans in
      this.lean = damp(this.lean, rig.root.position.z, 4, dt);
    }
    this.renderer.render(this.scene, this.camera);
  }

  // ── input (coordinates normalised to the character box, −1..1, y up) ──
  pointerMove(nx: number, ny: number) {
    if (this.rig) this.rig.pointer = { x: nx, y: ny };
  }
  pointerLeave() {
    if (this.rig) this.rig.pointer = null;
  }
  dragStart() {
    this.rig?.dragStart();
  }
  dragBy(dxBoxWidths: number) {
    this.rig?.dragBy(dxBoxWidths);
  }
  dragEnd() {
    this.rig?.dragEnd();
  }
  tap() {
    this.rig?.tap();
  }
  react(kind: Reaction) {
    this.rig?.react(kind);
  }
  play(action: string) {
    return this.rig?.play(action) ?? false;
  }
  setMood(m: Mood) {
    this.rig?.setMood(m);
  }
  dispose() {
    this.outfit?.dispose();
    this.outfit = null;
    this.skin?.dispose(false);
    this.skin = null;
    this.rig?.dispose();
    this.rig = null;
    this.shadow.geometry.dispose();
    this.shadowMat.dispose();
  }
}
