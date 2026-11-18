// components/Companion3D.tsx
// The 3D companion (lib/companion3d) inside an expo-gl view.
//
// Rendered by components/Companion.tsx when a screen opts in with
// `render3d` — never directly. Companion.tsx keeps the painted PNG as the
// fallback for every case where 3D can't or shouldn't run:
//   - binaries built before expo-gl was added (an OTA update must not crash
//     them, so the native module is probed BEFORE expo-gl is required),
//   - GL/three init errors (onError → back to the PNG),
//   - "Reduce Motion", share cards (view-shot can't capture GL), tiny sizes.
//
// Performance: the render loop only runs while the screen is focused and
// the app is in the foreground, drops to ~30 fps when nothing is happening
// (idle breathing doesn't need 60) and the GL view is pointerEvents="none" —
// touches go to the box-sized wrapper, so a 3D companion inside a card
// never steals the card's own onPress unless `interactive` is set.

import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef } from "react";
import { AppState, PanResponder, Platform, View, type GestureResponderEvent } from "react-native";
import { NavigationContext } from "@react-navigation/native";
import type { CompanionStage, CompanionType } from "../lib/companions";
import type { CompanionStage as Stage3D } from "../lib/companion3d/stage";
import type { Mood, Reaction } from "../lib/companion3d/rig";

// ── capability probe ──────────────────────────────────────────────────────
// undefined = not probed yet, null = unavailable, else the expo-gl module.
let glModule: { GLView: React.ComponentType<any> & { destroyContextAsync?: (gl: unknown) => Promise<boolean> } } | null | undefined;

export function companion3DSupported(): boolean {
  if (glModule !== undefined) return glModule !== null;
  try {
    if (Platform.OS !== "web") {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const core = require("expo-modules-core");
      if (!core.requireOptionalNativeModule?.("ExponentGLObjectManager")) {
        glModule = null;
        return false;
      }
    }
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    glModule = require("expo-gl");
  } catch {
    glModule = null;
  }
  return glModule != null;
}

// ── painted-model textures ────────────────────────────────────────────────
// The sheet-based characters (lib/companion3d/painted.ts) are skinned with
// one atlas PNG each. On native the file is decoded by expo-gl itself
// (texImage2D accepts { localUri }), on the web by an <img>. Cached for the
// app's lifetime and shared by every 3D view.
/* eslint-disable @typescript-eslint/no-var-requires */
const ATLAS_MODULES: Partial<Record<CompanionType, number>> = {
  anka: require("../assets/companions3d/anka.png"),
  dschinn: require("../assets/companions3d/dschinn.png"),
  saqr: require("../assets/companions3d/saqr.png"),
  layla: require("../assets/companions3d/layla.png"),
};

// Stills of the same models, drawn offline with the stage's own camera (margin
// 1.6, idle pose, tools/companion3d) — shown in the GL view's place until the
// first 3D frame, so the swap from picture to live model can't be seen.
export const COMPANION_3D_STILLS: Partial<Record<CompanionType, Record<CompanionStage, number>>> = {
  anka: {
    1: require("../assets/companions3d/stills/anka_1.webp"),
    2: require("../assets/companions3d/stills/anka_2.webp"),
    3: require("../assets/companions3d/stills/anka_3.webp"),
    4: require("../assets/companions3d/stills/anka_4.webp"),
    5: require("../assets/companions3d/stills/anka_5.webp"),
  },
  dschinn: {
    1: require("../assets/companions3d/stills/dschinn_1.webp"),
    2: require("../assets/companions3d/stills/dschinn_2.webp"),
    3: require("../assets/companions3d/stills/dschinn_3.webp"),
    4: require("../assets/companions3d/stills/dschinn_4.webp"),
    5: require("../assets/companions3d/stills/dschinn_5.webp"),
  },
  saqr: {
    1: require("../assets/companions3d/stills/saqr_1.webp"),
    2: require("../assets/companions3d/stills/saqr_2.webp"),
    3: require("../assets/companions3d/stills/saqr_3.webp"),
    4: require("../assets/companions3d/stills/saqr_4.webp"),
    5: require("../assets/companions3d/stills/saqr_5.webp"),
  },
  layla: {
    1: require("../assets/companions3d/stills/layla_1.webp"),
    2: require("../assets/companions3d/stills/layla_2.webp"),
    3: require("../assets/companions3d/stills/layla_3.webp"),
    4: require("../assets/companions3d/stills/layla_4.webp"),
    5: require("../assets/companions3d/stills/layla_5.webp"),
  },
};
/** the GL view's size for a character box (Companion3D's default margin) */
export const COMPANION_3D_MARGIN = 1.6;
/* eslint-enable @typescript-eslint/no-var-requires */
const atlasCache: Partial<Record<CompanionType, import("three").Texture>> = {};
const atlasLoading: Partial<Record<CompanionType, Promise<void>>> = {};
let providerSet = false;

function ensureAtlas(kind: CompanionType): Promise<void> {
  if (atlasCache[kind] || !ATLAS_MODULES[kind]) return Promise.resolve();
  if (atlasLoading[kind]) return atlasLoading[kind]!;
  const job = (async () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const THREE = require("three") as typeof import("three");
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { Asset } = require("expo-asset") as typeof import("expo-asset");
    const asset = Asset.fromModule(ATLAS_MODULES[kind]!);
    await asset.downloadAsync();
    if (Platform.OS === "web") {
      atlasCache[kind] = await new THREE.TextureLoader().loadAsync(asset.localUri ?? asset.uri);
    } else {
      const tex = new THREE.Texture();
      const uri = asset.localUri ?? asset.uri;
      // three hands image.data straight to gl.texImage2D/texSubImage2D for
      // data textures — expo-gl loads the file natively from the localUri
      tex.image = { data: { localUri: uri }, width: asset.width ?? 1, height: asset.height ?? 1 } as unknown as HTMLImageElement;
      (tex as unknown as { isDataTexture: boolean }).isDataTexture = true;
      tex.flipY = true;
      tex.needsUpdate = true;
      atlasCache[kind] = tex;
    }
  })().catch((e) => {
    if (__DEV__) console.warn("[Companion3D] atlas failed, using the procedural model:", e);
  });
  atlasLoading[kind] = job;
  return job;
}

function installAtlasProvider() {
  if (providerSet) return;
  providerSet = true;
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { setAtlasProvider } = require("../lib/companion3d/painted") as typeof import("../lib/companion3d/painted");
  setAtlasProvider((k) => atlasCache[k as CompanionType] ?? null);
}

export interface Companion3DHandle {
  react: (kind: Reaction) => void;
  play: (action: string) => boolean;
}

interface Props {
  type: CompanionType;
  stage: CompanionStage;
  /** the character's box (same box the PNG used) */
  size: number;
  /** GL view = size × margin, the extra room is for fire/hearts/bursts */
  margin?: number;
  mood?: Mood;
  /** tap → signature move, horizontal drag → turn the character */
  interactive?: boolean;
  /** seconds between automatic signature moves (0 = only on tap/win) */
  autoSignature?: number;
  /** Plus outfit on the head (lib/companion3d/outfits.ts ids); null = none */
  outfit?: string | null;
  /** Plus skin for the whole figure (lib/companion3d/skins.ts ids); null = original */
  skin?: string | null;
  onTap?: () => void;
  onReady?: () => void;
  onError?: (e: unknown) => void;
}

type GL = WebGL2RenderingContext & {
  drawingBufferWidth: number;
  drawingBufferHeight: number;
  endFrameEXP?: () => void;
  canvas?: unknown;
};

const now = () => (typeof performance !== "undefined" && performance.now ? performance.now() : Date.now());

export const Companion3D = forwardRef<Companion3DHandle, Props>(function Companion3D(
  { type, stage, size, margin = COMPANION_3D_MARGIN, mood = "idle", interactive = false, autoSignature = 0, outfit = null, skin = null, onTap, onReady, onError },
  ref
) {
  const stageRef = useRef<Stage3D | null>(null);
  const rendererRef = useRef<{ dispose(): void } | null>(null);
  const glRef = useRef<GL | null>(null);
  const rafRef = useRef<number | null>(null);
  const loopRef = useRef<(() => void) | null>(null);
  const activeRef = useRef(true);
  const unmounted = useRef(false);
  const pending = useRef<Reaction[]>([]);
  const dragging = useRef(false);
  const latest = useRef({ type, stage, mood, autoSignature, outfit, skin, onReady, onError, onTap });
  latest.current = { type, stage, mood, autoSignature, outfit, skin, onReady, onError, onTap };
  // outfit changes apply to the running stage (and survive a companion swap)
  useEffect(() => {
    stageRef.current?.setSkin(skin);
    stageRef.current?.setOutfit(outfit);
  }, [outfit, skin]); // eslint-disable-line react-hooks/exhaustive-deps
  const glSize = Math.round(size * margin);

  const kick = useCallback(() => {
    if (rafRef.current == null && loopRef.current && activeRef.current && !unmounted.current) {
      rafRef.current = requestAnimationFrame(loopRef.current);
    }
  }, []);

  useImperativeHandle(ref, () => ({
    react: (kind) => {
      const s = stageRef.current;
      if (s) {
        s.react(kind);
        kick();
      } else pending.current.push(kind);
    },
    play: (action) => {
      const ok = stageRef.current?.play(action) ?? false;
      kick();
      return ok;
    },
  }), [kick]);

  // character / stage / mood changes
  useEffect(() => {
    let cancelled = false;
    ensureAtlas(type).then(() => {
      const s = stageRef.current;
      if (cancelled || !s?.rig) return;
      if (s.rig.kind !== type || s.rig.stage !== stage) {
        s.setCompanion(type, stage);
        if (s.rig) s.rig.autoplay.signatureEvery = latest.current.autoSignature;
        kick();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [type, stage, kick]);
  useEffect(() => {
    stageRef.current?.setMood(mood);
  }, [mood]);
  useEffect(() => {
    const r = stageRef.current?.rig;
    if (r) r.autoplay.signatureEvery = autoSignature;
  }, [autoSignature]);

  // pause while the screen is blurred or the app is in the background
  const nav = React.useContext(NavigationContext);
  useEffect(() => {
    let focused = nav ? nav.isFocused() : true;
    let appActive = AppState.currentState === "active" || AppState.currentState == null;
    const update = () => {
      activeRef.current = focused && appActive;
      if (activeRef.current) kick();
    };
    const subs: (() => void)[] = [];
    if (nav) {
      subs.push(nav.addListener("focus", () => { focused = true; update(); }));
      subs.push(nav.addListener("blur", () => { focused = false; update(); }));
    }
    const as = AppState.addEventListener("change", (st) => { appActive = st === "active"; update(); });
    update();
    return () => {
      subs.forEach((u) => u());
      as.remove();
    };
  }, [nav, kick]);

  // teardown — deferred one tick so a StrictMode-style unmount/remount of
  // effects (same native view, onContextCreate is NOT called again) keeps
  // its stage instead of disposing it under a still-mounted GLView
  const disposeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    unmounted.current = false;
    if (disposeTimer.current) {
      clearTimeout(disposeTimer.current);
      disposeTimer.current = null;
      kick();
    }
    return () => {
      unmounted.current = true;
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
      disposeTimer.current = setTimeout(() => {
        disposeTimer.current = null;
        try {
          stageRef.current?.dispose();
          rendererRef.current?.dispose();
        } catch {
          // context may already be gone
        }
        stageRef.current = null;
        rendererRef.current = null;
        const gl = glRef.current;
        glRef.current = null;
        if (gl && Platform.OS !== "web") glModule?.GLView.destroyContextAsync?.(gl).catch(() => {});
      }, 0);
    };
  }, [kick]);

  const onContextCreate = useCallback((gl: GL) => {
    if (unmounted.current) return;
    installAtlasProvider();
    ensureAtlas(latest.current.type).then(() => startStage(gl));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const startStage = useCallback((gl: GL) => {
    if (unmounted.current) return;
    try {
      // three + the companion code load on first use only, not at app start
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const THREE = require("three") as typeof import("three");
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { CompanionStage } = require("../lib/companion3d/stage") as typeof import("../lib/companion3d/stage");
      const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
      let canvas: unknown = gl.canvas;
      if (!canvas || Platform.OS !== "web") {
        // expo-gl has no DOM canvas — three only needs this much of one
        canvas = {
          width: w, height: h, clientWidth: w, clientHeight: h, style: {},
          addEventListener: () => {}, removeEventListener: () => {},
          getContext: () => gl,
        };
        // expo-gl only implements UNPACK_FLIP_Y / UNPACK_ALIGNMENT and logs
        // a warning for every other pixelStorei three issues on reset — we
        // upload no image textures, so the rest can be dropped silently.
        const pixelStorei = gl.pixelStorei.bind(gl);
        (gl as unknown as { pixelStorei: (p: number, v: number | boolean) => void }).pixelStorei = (p, v) => {
          if (p === gl.UNPACK_FLIP_Y_WEBGL || p === gl.UNPACK_ALIGNMENT) pixelStorei(p, v as never);
        };
      }
      const renderer = new THREE.WebGLRenderer({
        canvas: canvas as HTMLCanvasElement,
        context: gl as WebGL2RenderingContext,
        antialias: true,
        alpha: true,
        premultipliedAlpha: true,
      });
      renderer.setPixelRatio(1);
      const st = new CompanionStage(renderer, { width: w, height: h, margin });
      const L = latest.current;
      st.setCompanion(L.type, L.stage);
      st.setSkin(L.skin);
      st.setOutfit(L.outfit);
      st.setMood(L.mood);
      if (st.rig) st.rig.autoplay.signatureEvery = L.autoSignature;
      stageRef.current = st;
      rendererRef.current = renderer;
      glRef.current = gl;
      for (const k of pending.current.splice(0)) st.react(k);

      let last = now();
      let first = true;
      const loop = () => {
        rafRef.current = null;
        if (unmounted.current || !activeRef.current) return; // kick() resumes
        rafRef.current = requestAnimationFrame(loop);
        const t = now();
        const dt = (t - last) / 1000;
        const rig = st.rig;
        const calm = !!rig && !rig.busy && !dragging.current && !rig.glowFx.active && !rig.softFx.active && rig.pointer == null;
        if (calm && dt < 1 / 32) return; // ~30 fps while just idling
        last = t;
        if (gl.drawingBufferWidth !== st.viewWidth || gl.drawingBufferHeight !== st.viewHeight) {
          st.resize(gl.drawingBufferWidth, gl.drawingBufferHeight);
        }
        st.frame(dt);
        gl.endFrameEXP?.();
        if (first) {
          first = false;
          latest.current.onReady?.();
        }
      };
      loopRef.current = loop;
      kick();
    } catch (e) {
      if (__DEV__) console.warn("[Companion3D] falling back to 2D:", e);
      latest.current.onError?.(e);
    }
  }, [margin, kick]);

  // ── touch: tap → signature, horizontal drag → turn, finger → eyes ──
  const toNorm = useCallback((e: GestureResponderEvent) => {
    const { locationX, locationY } = e.nativeEvent;
    return { x: (locationX / size) * 2 - 1, y: -((locationY / size) * 2 - 1) };
  }, [size]);
  const pan = useMemo(() => {
    let moved = false;
    let lastDx = 0;
    return PanResponder.create({
      onStartShouldSetPanResponder: () => interactive,
      onMoveShouldSetPanResponder: (_e, g) => interactive && Math.abs(g.dx) > 8 && Math.abs(g.dx) > Math.abs(g.dy) * 1.2,
      onPanResponderGrant: (e) => {
        moved = false;
        lastDx = 0;
        const p = toNorm(e);
        stageRef.current?.pointerMove(p.x, p.y);
        kick();
      },
      onPanResponderMove: (e, g) => {
        const s = stageRef.current;
        if (!s) return;
        if (!moved && Math.abs(g.dx) > 8) {
          moved = true;
          dragging.current = true;
          s.dragStart();
        }
        if (moved) {
          s.dragBy((g.dx - lastDx) / size);
          lastDx = g.dx;
        }
        const p = toNorm(e);
        s.pointerMove(p.x, p.y);
      },
      onPanResponderRelease: () => {
        const s = stageRef.current;
        if (moved) s?.dragEnd();
        else {
          s?.tap();
          latest.current.onTap?.();
        }
        dragging.current = false;
        s?.pointerLeave();
        kick();
      },
      onPanResponderTerminate: () => {
        if (moved) stageRef.current?.dragEnd();
        dragging.current = false;
        stageRef.current?.pointerLeave();
      },
      onPanResponderTerminationRequest: () => !moved,
    });
  }, [interactive, size, toNorm, kick]);

  const GLView = glModule?.GLView;
  if (!GLView) return null;
  return (
    <View
      style={{ width: size, height: size }}
      pointerEvents={interactive ? "auto" : "none"}
      {...(interactive ? pan.panHandlers : {})}
    >
      <GLView
        pointerEvents="none"
        msaaSamples={4}
        onContextCreate={onContextCreate}
        style={{ position: "absolute", width: glSize, height: glSize, left: (size - glSize) / 2, top: (size - glSize) / 2, backgroundColor: "transparent" }}
      />
    </View>
  );
});
