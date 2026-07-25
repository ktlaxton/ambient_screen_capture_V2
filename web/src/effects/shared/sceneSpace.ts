// Shared desktop-space scene math (Epic 11, FR1-FR4). Every effect renders a viewport into
// ONE scene spanning the whole virtual desktop, so a field sampled here lines up with the same
// field sampled in the window on the next monitor.
//
// THIS FILE AND sceneSpace.glsl.ts ARE THE ONLY PLACE scene coordinates are transformed.
// Effects must not roll their own mapping or Y-flip — that is how seams appear.
//
// Two coordinate spaces, deliberately distinct:
//   * scene space  — virtual-desktop device pixels, Y DOWN, origin at desktop (0,0),
//                    negative coordinates normal. Exactly what the engine sends.
//   * scene UV     — bounds-normalized 0..1, Y UP (WebGL convention). What shaders sample.
//
// Pure functions, no three.js, no DOM: unit-testable and reusable by the CPU side of an effect.
import type { SceneRect, ScenePayload, WindowConfigPayload } from '../../shared/bridge';

export type { SceneRect } from '../../shared/bridge';

/** Resolved scene placement for one window — always usable, even with no engine payload. */
export interface SceneView {
  /** The scene's coordinate space (union of all monitors). */
  bounds: SceneRect;
  /** This window's rect inside `bounds`. */
  viewport: SceneRect;
  /** Shared per-era randomness seed (0 when unknown). */
  seed: number;
  /** Frame-timebase ms the current era began (0 when unknown). */
  epoch: number;
  /**
   * True when viewport === bounds, i.e. the scene is exactly this monitor: every transform
   * below is the identity and the effect renders precisely as it did before Epic 11.
   * Single-monitor setups and payload-less previews both land here (FR4).
   */
  identity: boolean;
}

function isUsableRect(r: SceneRect | null | undefined): r is SceneRect {
  return (
    r !== null &&
    r !== undefined &&
    Number.isFinite(r.x) &&
    Number.isFinite(r.y) &&
    Number.isFinite(r.width) &&
    Number.isFinite(r.height) &&
    r.width > 0 &&
    r.height > 0
  );
}

function sameRect(a: SceneRect, b: SceneRect): boolean {
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}

/** A unit viewport, used when nothing at all is known (gallery previews, dev server). */
function unitView(): SceneView {
  const rect: SceneRect = { x: 0, y: 0, width: 1, height: 1 };
  return { bounds: rect, viewport: { ...rect }, seed: 0, epoch: 0, identity: true };
}

/**
 * Builds the scene view from an engine payload, degrading gracefully:
 *   1. valid `scene` block            → use it (rects must be finite and positive-area)
 *   2. no scene but a monitor rect    → bounds = viewport = this monitor (identity)
 *   3. nothing usable                 → unit viewport (identity)
 * Cases 2 and 3 reproduce today's per-monitor rendering exactly, which is what makes the
 * absent-payload path safe rather than a second code path (architecture: fallback rule).
 */
export function resolveSceneView(cfg: WindowConfigPayload | null | undefined): SceneView {
  const scene: ScenePayload | null | undefined = cfg?.scene;
  const monitor = cfg?.monitor;
  const monitorRect: SceneRect | null = isUsableRect(monitor as SceneRect | null | undefined)
    ? { x: monitor!.x, y: monitor!.y, width: monitor!.width, height: monitor!.height }
    : null;

  if (scene && isUsableRect(scene.bounds) && isUsableRect(scene.viewport)) {
    return {
      bounds: { ...scene.bounds },
      viewport: { ...scene.viewport },
      seed: Number.isFinite(scene.seed) ? scene.seed : 0,
      epoch: Number.isFinite(scene.epoch) ? scene.epoch : 0,
      identity: sameRect(scene.bounds, scene.viewport),
    };
  }

  if (monitorRect !== null) {
    return {
      bounds: { ...monitorRect },
      viewport: { ...monitorRect },
      // A scene block may exist but be degenerate; keep whatever seed/epoch it carried.
      seed: scene && Number.isFinite(scene.seed) ? scene.seed : 0,
      epoch: scene && Number.isFinite(scene.epoch) ? scene.epoch : 0,
      identity: true,
    };
  }

  return unitView();
}

/**
 * The one way an effect gets its scene view: honour the host-provided view when there is one
 * (the effect window always supplies it), else derive it from the payload (gallery previews).
 * Takes a structural type rather than EffectContext so this module stays dependency-free.
 */
export function sceneViewOf(ctx: {
  scene?: SceneView | null;
  windowConfig: WindowConfigPayload | null;
}): SceneView {
  return ctx.scene ?? resolveSceneView(ctx.windowConfig);
}

/**
 * Maps this window's local render UV (0..1 across the canvas, Y UP as WebGL delivers it) to
 * scene UV (0..1 across the whole desktop, Y UP). The identity case returns its input.
 * MUST stay algebraically identical to `sceneUvFromLocal` in sceneSpace.glsl.ts.
 */
export function sceneUvFromLocalUv(view: SceneView, u: number, v: number): { u: number; v: number } {
  const { bounds, viewport } = view;
  // max(...,1) mirrors the GLSL twin exactly (it clamps the same way), so sub-pixel bounds can
  // never make the two sides disagree.
  const w = Math.max(bounds.width, 1);
  const h = Math.max(bounds.height, 1);
  // Local Y-up UV -> virtual-desktop pixel (Y down).
  const px = viewport.x + u * viewport.width;
  const py = viewport.y + (1 - v) * viewport.height;
  // Desktop pixel -> bounds-normalized, back to Y up.
  return { u: (px - bounds.x) / w, v: 1 - (py - bounds.y) / h };
}

/** Scene-space pixel for a local UV — for CPU-side element placement (particles, rings).
 *  Named to match its GLSL twin `scenePixelFromLocal`. */
export function scenePixelFromLocalUv(view: SceneView, u: number, v: number): { x: number; y: number } {
  const { viewport } = view;
  return { x: viewport.x + u * viewport.width, y: viewport.y + (1 - v) * viewport.height };
}

/** Scene UV of a scene-space pixel (Y-up UV, Y-down pixel). Inverse of the above. */
export function sceneUvFromScenePixel(view: SceneView, x: number, y: number): { u: number; v: number } {
  const { bounds } = view;
  const w = Math.max(bounds.width, 1);
  const h = Math.max(bounds.height, 1);
  return { u: (x - bounds.x) / w, v: 1 - (y - bounds.y) / h };
}

/** Whole-scene aspect ratio (width / height) — the aspect a desk-wide composition must use. */
export function sceneAspect(view: SceneView): number {
  const { bounds } = view;
  return bounds.height > 0 ? bounds.width / bounds.height : 1;
}

/** This viewport's fraction of the scene: [uMin, vMin, uMax, vMax] in scene UV (Y up). */
export function viewportUvExtent(view: SceneView): [number, number, number, number] {
  const a = sceneUvFromLocalUv(view, 0, 0);
  const b = sceneUvFromLocalUv(view, 1, 1);
  return [Math.min(a.u, b.u), Math.min(a.v, b.v), Math.max(a.u, b.u), Math.max(a.v, b.v)];
}

/** Uniform payload for the GLSL chunk: vec4(x, y, width, height) per rect. */
export interface SceneUniformValues {
  uSceneBounds: [number, number, number, number];
  uSceneViewport: [number, number, number, number];
}

/** Values for the uniforms declared by sceneSpace.glsl.ts. Effects declare, hosts supply. */
export function sceneUniformValues(view: SceneView): SceneUniformValues {
  const { bounds, viewport } = view;
  return {
    // Bounds are DIVIDED by in both implementations, so both clamp them the same way.
    uSceneBounds: [bounds.x, bounds.y, Math.max(bounds.width, 1), Math.max(bounds.height, 1)],
    // Viewport extents are only ever MULTIPLIED by — clamping them here would make the shader
    // disagree with sceneUvFromLocalUv for sub-pixel viewports. Pass them through untouched.
    uSceneViewport: [viewport.x, viewport.y, viewport.width, viewport.height],
  };
}

/** A three.js-shaped uniform slot without importing three (keeps this module dependency-free). */
interface UniformSlot {
  value: number[];
}

/** The two scene uniform slots, ready to spread into a ShaderMaterial's `uniforms`. */
export interface SceneUniforms {
  uSceneBounds: UniformSlot;
  uSceneViewport: UniformSlot;
}

/**
 * Creates the scene uniform slots for a material. Effects spread these into their `uniforms`
 * and never build the vec4s themselves:
 *
 *   const sceneU = createSceneUniforms(view);
 *   new THREE.ShaderMaterial({ uniforms: { ...mine, ...sceneU }, fragmentShader: SCENE_SPACE_CHUNK + src });
 *
 * three accepts a 4-number array for a `vec4` uniform (uniform4fv), so no three types are needed.
 */
export function createSceneUniforms(view: SceneView): SceneUniforms {
  const v = sceneUniformValues(view);
  return {
    uSceneBounds: { value: [...v.uSceneBounds] },
    uSceneViewport: { value: [...v.uSceneViewport] },
  };
}

/** Refreshes existing slots in place (mutate, never replace — architecture: uniform patterns). */
export function updateSceneUniforms(uniforms: SceneUniforms, view: SceneView): void {
  const v = sceneUniformValues(view);
  const b = uniforms.uSceneBounds.value;
  const p = uniforms.uSceneViewport.value;
  for (let i = 0; i < 4; i++) {
    b[i] = v.uSceneBounds[i];
    p[i] = v.uSceneViewport[i];
  }
}

/** True when two views differ in any way an effect would need to re-read (host change detection). */
export function sceneViewChanged(a: SceneView | null, b: SceneView | null): boolean {
  if (a === null || b === null) return a !== b;
  return (
    !sameRect(a.bounds, b.bounds) ||
    !sameRect(a.viewport, b.viewport) ||
    a.seed !== b.seed ||
    a.epoch !== b.epoch
  );
}
