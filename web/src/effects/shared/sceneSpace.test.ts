import { describe, expect, it } from 'vitest';
import type { WindowConfigPayload } from '../../shared/bridge';
import {
  resolveSceneView,
  sceneAspect,
  sceneUniformValues,
  sceneUvFromLocalUv,
  sceneUvFromScenePixel,
  sceneViewChanged,
  sceneViewOf,
  scenePixelFromLocalUv,
  createSceneUniforms,
  updateSceneUniforms,
  viewportUvExtent,
  type SceneView,
} from './sceneSpace';
import { SCENE_SPACE_GLSL, SCENE_UNIFORM_DECLS } from './sceneSpace.glsl';

const monitor = (x: number, y: number, width: number, height: number, id = 'M') => ({
  id,
  name: id,
  x,
  y,
  width,
  height,
  isPrimary: false,
});

function cfg(partial: Partial<WindowConfigPayload>): WindowConfigPayload {
  return {
    monitorId: 'M',
    effectId: 'plasma',
    monitor: null,
    source: null,
    relation: 'none',
    ...partial,
  } as WindowConfigPayload;
}

/** 3-wide desk, 1920x1080 each: scene 5760x1080, middle monitor is our viewport. */
const threeWideMiddle: SceneView = {
  bounds: { x: 0, y: 0, width: 5760, height: 1080 },
  viewport: { x: 1920, y: 0, width: 1920, height: 1080 },
  seed: 42,
  epoch: 1000,
  identity: false,
};

describe('resolveSceneView', () => {
  it('uses the engine scene block when it is valid', () => {
    const view = resolveSceneView(
      cfg({
        monitor: monitor(1920, 0, 1920, 1080),
        scene: {
          bounds: { x: 0, y: 0, width: 5760, height: 1080 },
          viewport: { x: 1920, y: 0, width: 1920, height: 1080 },
          seed: 7,
          epoch: 250,
        },
      }),
    );
    expect(view.bounds.width).toBe(5760);
    expect(view.viewport.x).toBe(1920);
    expect(view.seed).toBe(7);
    expect(view.epoch).toBe(250);
    expect(view.identity).toBe(false);
  });

  it('reports identity when the scene is exactly this monitor (single-monitor desk, FR4)', () => {
    const rect = { x: 0, y: 0, width: 2560, height: 1440 };
    const view = resolveSceneView(
      cfg({ monitor: monitor(0, 0, 2560, 1440), scene: { bounds: rect, viewport: { ...rect }, seed: 3, epoch: 0 } }),
    );
    expect(view.identity).toBe(true);
  });

  it('falls back to bounds = viewport = monitor rect when the scene block is absent', () => {
    const view = resolveSceneView(cfg({ monitor: monitor(-1920, 120, 1920, 1080) }));
    expect(view.bounds).toEqual({ x: -1920, y: 120, width: 1920, height: 1080 });
    expect(view.viewport).toEqual(view.bounds);
    expect(view.identity).toBe(true);
    expect(view.seed).toBe(0);
  });

  it('falls back to a unit identity view with no payload at all (gallery preview)', () => {
    for (const c of [null, undefined, cfg({})]) {
      const view = resolveSceneView(c as WindowConfigPayload | null);
      expect(view.identity).toBe(true);
      expect(view.bounds.width).toBeGreaterThan(0);
      expect(view.bounds.height).toBeGreaterThan(0);
    }
  });

  it('ignores a degenerate scene block but keeps its seed/epoch', () => {
    const view = resolveSceneView(
      cfg({
        monitor: monitor(0, 0, 1920, 1080),
        scene: { bounds: { x: 0, y: 0, width: 0, height: 0 }, viewport: { x: 0, y: 0, width: 0, height: 0 }, seed: 9, epoch: 5 },
      }),
    );
    expect(view.bounds).toEqual({ x: 0, y: 0, width: 1920, height: 1080 });
    expect(view.identity).toBe(true);
    expect(view.seed).toBe(9);
    expect(view.epoch).toBe(5);
  });

  it('survives non-finite numbers in the payload', () => {
    const view = resolveSceneView(
      cfg({
        monitor: monitor(0, 0, 1920, 1080),
        scene: {
          bounds: { x: 0, y: 0, width: Number.NaN, height: 1080 },
          viewport: { x: 0, y: 0, width: 1920, height: 1080 },
          seed: Number.NaN,
          epoch: Number.POSITIVE_INFINITY,
        },
      }),
    );
    expect(view.identity).toBe(true);
    expect(view.seed).toBe(0);
    expect(view.epoch).toBe(0);
  });
});

describe('sceneUvFromLocalUv', () => {
  it('is the identity transform for an identity view (single-monitor invariance, FR4)', () => {
    const rect = { x: 0, y: 0, width: 1920, height: 1080 };
    const view: SceneView = { bounds: rect, viewport: { ...rect }, seed: 1, epoch: 0, identity: true };
    for (const [u, v] of [
      [0, 0],
      [1, 1],
      [0.5, 0.5],
      [0.25, 0.75],
    ]) {
      const out = sceneUvFromLocalUv(view, u, v);
      expect(out.u).toBeCloseTo(u, 10);
      expect(out.v).toBeCloseTo(v, 10);
    }
  });

  it('is the identity transform even when the identity view sits at a negative origin', () => {
    const rect = { x: -3840, y: -1080, width: 1920, height: 1080 };
    const view: SceneView = { bounds: rect, viewport: { ...rect }, seed: 1, epoch: 0, identity: true };
    const out = sceneUvFromLocalUv(view, 0.3, 0.8);
    expect(out.u).toBeCloseTo(0.3, 10);
    expect(out.v).toBeCloseTo(0.8, 10);
  });

  it('maps the middle monitor of a 3-wide desk into the middle third of the scene', () => {
    expect(sceneUvFromLocalUv(threeWideMiddle, 0, 0.5).u).toBeCloseTo(1 / 3, 10);
    expect(sceneUvFromLocalUv(threeWideMiddle, 1, 0.5).u).toBeCloseTo(2 / 3, 10);
    // Full-height monitor: V still spans the whole scene.
    expect(sceneUvFromLocalUv(threeWideMiddle, 0.5, 0).v).toBeCloseTo(0, 10);
    expect(sceneUvFromLocalUv(threeWideMiddle, 0.5, 1).v).toBeCloseTo(1, 10);
  });

  it('agrees at a shared boundary — the seam continuity invariant (Goal 1)', () => {
    const left: SceneView = { ...threeWideMiddle, viewport: { x: 0, y: 0, width: 1920, height: 1080 } };
    const middle = threeWideMiddle;
    // Left window's right edge and middle window's left edge are the same desktop column.
    const a = sceneUvFromLocalUv(left, 1, 0.42);
    const b = sceneUvFromLocalUv(middle, 0, 0.42);
    expect(a.u).toBeCloseTo(b.u, 10);
    expect(a.v).toBeCloseTo(b.v, 10);
  });

  it('leaves a gap between monitors as unsampled scene (FR3: content passes behind it)', () => {
    // Two 1920 monitors with a 200px gap: scene 4040 wide.
    const bounds = { x: 0, y: 0, width: 4040, height: 1080 };
    const leftView: SceneView = { bounds, viewport: { x: 0, y: 0, width: 1920, height: 1080 }, seed: 1, epoch: 0, identity: false };
    const rightView: SceneView = { bounds, viewport: { x: 2120, y: 0, width: 1920, height: 1080 }, seed: 1, epoch: 0, identity: false };
    const leftEdge = sceneUvFromLocalUv(leftView, 1, 0.5).u;
    const rightEdge = sceneUvFromLocalUv(rightView, 0, 0.5).u;
    expect(leftEdge).toBeCloseTo(1920 / 4040, 10);
    expect(rightEdge).toBeCloseTo(2120 / 4040, 10);
    // The gap is a real, un-rendered slice of the scene — not a discontinuity in the mapping.
    expect(rightEdge - leftEdge).toBeCloseTo(200 / 4040, 10);
  });

  it('maps a vertically-offset monitor to its own band of scene V (Y-down input, Y-up UV)', () => {
    // Stacked: top monitor y=0, bottom y=1080; scene 1920x2160.
    const bounds = { x: 0, y: 0, width: 1920, height: 2160 };
    const top: SceneView = { bounds, viewport: { x: 0, y: 0, width: 1920, height: 1080 }, seed: 1, epoch: 0, identity: false };
    const bottom: SceneView = { bounds, viewport: { x: 0, y: 1080, width: 1920, height: 1080 }, seed: 1, epoch: 0, identity: false };
    // Y up: the TOP monitor occupies the UPPER half of scene V (0.5..1).
    expect(sceneUvFromLocalUv(top, 0.5, 1).v).toBeCloseTo(1, 10);
    expect(sceneUvFromLocalUv(top, 0.5, 0).v).toBeCloseTo(0.5, 10);
    expect(sceneUvFromLocalUv(bottom, 0.5, 1).v).toBeCloseTo(0.5, 10);
    expect(sceneUvFromLocalUv(bottom, 0.5, 0).v).toBeCloseTo(0, 10);
  });

  it('round-trips through scene pixels', () => {
    const px = scenePixelFromLocalUv(threeWideMiddle, 0.25, 0.75);
    expect(px).toEqual({ x: 1920 + 480, y: 270 });
    const uv = sceneUvFromScenePixel(threeWideMiddle, px.x, px.y);
    const direct = sceneUvFromLocalUv(threeWideMiddle, 0.25, 0.75);
    expect(uv.u).toBeCloseTo(direct.u, 10);
    expect(uv.v).toBeCloseTo(direct.v, 10);
  });
});

describe('scene helpers', () => {
  it('reports the whole-scene aspect, not the monitor aspect', () => {
    expect(sceneAspect(threeWideMiddle)).toBeCloseTo(5760 / 1080, 10);
  });

  it('reports this viewport extent inside the scene', () => {
    const [u0, v0, u1, v1] = viewportUvExtent(threeWideMiddle);
    expect(u0).toBeCloseTo(1 / 3, 10);
    expect(u1).toBeCloseTo(2 / 3, 10);
    expect(v0).toBeCloseTo(0, 10);
    expect(v1).toBeCloseTo(1, 10);
  });

  it('produces vec4 uniform values, clamping degenerate extents to 1', () => {
    expect(sceneUniformValues(threeWideMiddle)).toEqual({
      uSceneBounds: [0, 0, 5760, 1080],
      uSceneViewport: [1920, 0, 1920, 1080],
    });
    const zero: SceneView = {
      bounds: { x: 5, y: 6, width: 0, height: 0 },
      viewport: { x: 5, y: 6, width: 0, height: 0 },
      seed: 0,
      epoch: 0,
      identity: true,
    };
    // Bounds are divided by, so they clamp; the viewport is only multiplied by, so it must NOT
    // clamp — clamping it would make the shader disagree with sceneUvFromLocalUv.
    expect(sceneUniformValues(zero).uSceneBounds).toEqual([5, 6, 1, 1]);
    expect(sceneUniformValues(zero).uSceneViewport).toEqual([5, 6, 0, 0]);
  });

  it('keeps the shader and the TS transform in agreement for sub-pixel rects', () => {
    // Evaluates the GLSL algebra in TS against sceneUvFromLocalUv on the exact fixture that
    // previously diverged (a clamped uSceneViewport made the shader compute 1.0 vs TS 0.5).
    const tiny: SceneView = {
      bounds: { x: 0, y: 0, width: 0.5, height: 0.5 },
      viewport: { x: 0, y: 0, width: 0.5, height: 0.5 },
      seed: 1,
      epoch: 0,
      identity: true,
    };
    const { uSceneBounds: B, uSceneViewport: V } = sceneUniformValues(tiny);
    /** Line-for-line port of sceneUvFromLocal() in sceneSpace.glsl.ts. */
    const glslSceneUvFromLocal = (u: number, v: number) => {
      const pxX = V[0] + u * V[2];
      const pxY = V[1] + (1 - v) * V[3];
      const nx = (pxX - B[0]) / Math.max(B[2], 1);
      const ny = (pxY - B[1]) / Math.max(B[3], 1);
      return { u: nx, v: 1 - ny };
    };
    for (const [u, v] of [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
      [0.37, 0.61],
    ]) {
      const ts = sceneUvFromLocalUv(tiny, u, v);
      const gl = glslSceneUvFromLocal(u, v);
      expect(gl.u).toBeCloseTo(ts.u, 12);
      expect(gl.v).toBeCloseTo(ts.v, 12);
    }
  });

  it('detects the changes a host must recreate an effect for', () => {
    expect(sceneViewChanged(threeWideMiddle, { ...threeWideMiddle })).toBe(false);
    expect(sceneViewChanged(threeWideMiddle, { ...threeWideMiddle, seed: 43 })).toBe(true);
    expect(sceneViewChanged(threeWideMiddle, { ...threeWideMiddle, epoch: 2000 })).toBe(true);
    expect(
      sceneViewChanged(threeWideMiddle, {
        ...threeWideMiddle,
        bounds: { x: 0, y: 0, width: 7680, height: 1080 },
      }),
    ).toBe(true);
    expect(sceneViewChanged(null, threeWideMiddle)).toBe(true);
    expect(sceneViewChanged(null, null)).toBe(false);
  });

  it('creates spreadable uniform slots and refreshes them in place', () => {
    const u = createSceneUniforms(threeWideMiddle);
    expect(u.uSceneBounds.value).toEqual([0, 0, 5760, 1080]);
    expect(u.uSceneViewport.value).toEqual([1920, 0, 1920, 1080]);

    const boundsRef = u.uSceneBounds.value;
    updateSceneUniforms(u, {
      ...threeWideMiddle,
      bounds: { x: -1920, y: 0, width: 7680, height: 1080 },
      viewport: { x: -1920, y: 0, width: 1920, height: 1080 },
    });
    // Mutated in place: replacing the array would break three's program cache / GC behaviour.
    expect(u.uSceneBounds.value).toBe(boundsRef);
    expect(u.uSceneBounds.value).toEqual([-1920, 0, 7680, 1080]);
    expect(u.uSceneViewport.value).toEqual([-1920, 0, 1920, 1080]);
  });

  it('sub-pixel bounds clamp identically on both sides of the TS/GLSL pair', () => {
    // Both implementations divide by max(extent, 1); this asserts the TS side really does.
    const tiny: SceneView = {
      bounds: { x: 0, y: 0, width: 0.5, height: 0.5 },
      viewport: { x: 0, y: 0, width: 0.5, height: 0.5 },
      seed: 1,
      epoch: 0,
      identity: true,
    };
    // Far corner: u=1 lands 0.5px right of the origin, v=0 lands 0.5px below it. Dividing by
    // max(extent,1) yields 0.5 for both; dividing by the raw 0.5 extent would yield 1.0 / 0.0.
    const far = sceneUvFromLocalUv(tiny, 1, 0);
    expect(far.u).toBeCloseTo(0.5, 10);
    expect(far.v).toBeCloseTo(0.5, 10);
    // Origin corner is unaffected by the clamp (zero offset), so it stays exact.
    const origin = sceneUvFromLocalUv(tiny, 0, 1);
    expect(origin.u).toBeCloseTo(0, 10);
    expect(origin.v).toBeCloseTo(1, 10);
  });

  it('sceneViewOf prefers a host-supplied view and falls back to the payload', () => {
    expect(sceneViewOf({ scene: threeWideMiddle, windowConfig: null })).toBe(threeWideMiddle);
    const derived = sceneViewOf({ windowConfig: cfg({ monitor: monitor(0, 0, 1280, 720) }) });
    expect(derived.bounds.width).toBe(1280);
    expect(derived.identity).toBe(true);
  });
});

describe('GLSL twin', () => {
  it('declares exactly the uniforms sceneUniformValues supplies', () => {
    for (const name of ['uSceneBounds', 'uSceneViewport']) {
      expect(SCENE_UNIFORM_DECLS).toContain(`uniform vec4 ${name}`);
    }
  });

  it('keeps the transform in one place and matches the TS algebra', () => {
    // Guard against editing one side of the pair: the GLSL must derive the desktop pixel from
    // the viewport with a Y flip, normalize by bounds, and flip back — same as sceneUvFromLocalUv.
    const glsl = SCENE_SPACE_GLSL.replace(/\s+/g, ' ');
    expect(glsl).toContain('uSceneViewport.xy + vec2(localUv.x, 1.0 - localUv.y) * uSceneViewport.zw');
    expect(glsl).toContain('(px - uSceneBounds.xy) / max(uSceneBounds.zw, vec2(1.0))');
    expect(glsl).toContain('return vec2(n.x, 1.0 - n.y);');
    expect(glsl).toContain('uSceneBounds.z / max(uSceneBounds.w, 1.0)');
  });
});
