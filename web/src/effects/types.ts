// The effect-module contract (FR6/NFR8): adding an effect = one self-contained
// folder under src/effects/<id>/ + a registry/manifest entry. No engine changes.
import type { EffectParams, FramePayload, WindowConfigPayload } from '../shared/bridge';
import type { SceneView } from './shared/sceneSpace';

/** Render-time globals every effect must respect. */
export interface GlobalRenderSettings {
  /** 0..1 master effect intensity (motion/reactivity scale). */
  intensity: number;
  /** 0..1 output brightness multiplier. */
  brightness: number;
}

/** Declarative parameter definition — the control UI auto-generates controls from these.
 *  'color' defaults/values are '#rrggbb' hex strings; 'palette' defaults/values are
 *  palette ids from effects/shared/palettes (the UI renders swatches from that registry). */
export interface ParamDef {
  key: string;
  label: string;
  type: 'range' | 'select' | 'toggle' | 'color' | 'palette';
  /** range only */
  min?: number;
  max?: number;
  step?: number;
  /** select only */
  options?: { value: string; label: string }[];
  default: number | string | boolean;
}

export interface EffectContext {
  canvas: HTMLCanvasElement;
  /** Monitor/layout info; null in gallery previews and browser dev. */
  windowConfig: WindowConfigPayload | null;
  /** True when rendering as a small gallery preview — prefer cheaper quality settings. */
  preview: boolean;
  /**
   * This window's placement in the shared desktop-space scene (Epic 11). Supplied by the effect
   * host; omitted by gallery previews. Effects must read it via `sceneViewOf(ctx)` from
   * effects/shared/sceneSpace, which falls back to an identity view when it is absent.
   */
  scene?: SceneView | null;
}

export interface EffectInstance {
  /** Latest engine data (called up to MaxFps; store it, don't render here). */
  onFrame(frame: FramePayload): void;
  /**
   * Render one frame. Called from the host's rAF loop (already FPS-capped).
   *
   * `timeMs` is **scene time** (Epic 11): engine-authoritative milliseconds since the current
   * scene era began, identical across every effect window within one frame. Use it for anything
   * position- or phase-related so monitors stay in step; never read a wall clock yourself.
   * `dtMs` is this window's real elapsed time since its previous render (clamped), for easing.
   */
  render(timeMs: number, dtMs: number): void;
  setParams(params: EffectParams): void;
  setGlobals(globals: GlobalRenderSettings): void;
  /** CSS pixel size; implementations handle devicePixelRatio themselves. */
  resize(width: number, height: number): void;
  dispose(): void;
}

export interface EffectModule {
  id: string;
  name: string;
  description: string;
  params: ParamDef[];
  create(ctx: EffectContext): EffectInstance;
}

/** Helper: defaults extracted from a module's param definitions. */
export function defaultParamsOf(module: EffectModule): EffectParams {
  const out: EffectParams = {};
  for (const def of module.params) out[def.key] = def.default;
  return out;
}
