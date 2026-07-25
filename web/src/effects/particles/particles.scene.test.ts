// Epic 11 seam test for Particle Field. Four things must hold for one desktop-wide population:
//   1. the population is a pure function of the scene seed (no Math.random anywhere);
//   2. two windows of the same scene build the SAME particles, a different seed a different set;
//   3. the shader remaps scene clip space into the window (string-level guard against regression);
//   4. the scene->window mapping agrees at a shared bezel (boundary harness).
import { describe, expect, it } from 'vitest';
// Source text as a string (vite `?raw`) — lets the banned-API guard read the real files without
// pulling in node types.
import indexSource from './index.ts?raw';
import shadersSource from './shaders.ts?raw';
import populationSource from './population.ts?raw';
import { BG_FRAGMENT, POINTS_VERTEX } from './shaders';
import {
  buildParticleAttributes,
  flowPhaseOffset,
  populationAreaScale,
  MAX_AREA_SCALE,
} from './population';
import {
  adjacentHorizontal,
  adjacentVertical,
  checkBoundaryAgreement,
  expectBoundaryAgreement,
  type SceneSampler,
} from '../shared/sceneBoundary';
import { sceneUvFromLocalUv, viewportUvExtent, type SceneView } from '../shared/sceneSpace';

const SOURCES: Record<string, string> = {
  'index.ts': indexSource,
  'shaders.ts': shadersSource,
  'population.ts': populationSource,
};
const sourceOf = (file: string): string => SOURCES[file];

/**
 * CPU twin of the vertex shader's scene->window remap:
 *   vec2 sceneUv = (clip.xy / clip.w) * 0.5 + 0.5;
 *   vec2 localNdc = ((sceneUv - uvMin) / uvSize) * 2.0 - 1.0;
 * Expressed as scene UV (which is scene NDC scaled to 0..1) so the harness can compare what two
 * viewports believe about the same desktop column.
 */
const sceneNdc: SceneSampler = (view, u, v) => {
  const s = sceneUvFromLocalUv(view, u, v);
  return [s.u * 2 - 1, s.v * 2 - 1];
};

/** The pre-migration form: every window projected into its own NDC, ignoring the desk. */
const legacyNdc: SceneSampler = (_view, u, v) => [u * 2 - 1, v * 2 - 1];

/** The shader's remap, run forwards: a scene UV -> this window's local NDC. */
function localNdcFromSceneUv(view: SceneView, su: number, sv: number): [number, number] {
  const [uMin, vMin, uMax, vMax] = viewportUvExtent(view);
  const sizeU = Math.max(uMax - uMin, 1e-6);
  const sizeV = Math.max(vMax - vMin, 1e-6);
  return [((su - uMin) / sizeU) * 2 - 1, ((sv - vMin) / sizeV) * 2 - 1];
}

describe('particles population determinism (audit R2/R3)', () => {
  it('is identical for two different viewports of the same scene', () => {
    const pair = adjacentHorizontal({ seed: 987_654 });
    // Both windows build the WHOLE desktop's population, so the arrays must match element for
    // element — this is the check that used to fail by construction (Math.random per window).
    const a = buildParticleAttributes(512, pair.a.seed);
    const b = buildParticleAttributes(512, pair.b.seed);
    expect(Array.from(b.position)).toEqual(Array.from(a.position));
    expect(Array.from(b.seed)).toEqual(Array.from(a.seed));
    expect(Array.from(b.props)).toEqual(Array.from(a.props));
  });

  it('is reproducible across rebuilds (a reloaded window rejoins the same field)', () => {
    const a = buildParticleAttributes(256, 42);
    const b = buildParticleAttributes(256, 42);
    expect(Array.from(b.position)).toEqual(Array.from(a.position));
  });

  it('is a different population for a different seed', () => {
    const a = buildParticleAttributes(256, 1);
    const b = buildParticleAttributes(256, 2);
    expect(Array.from(b.position)).not.toEqual(Array.from(a.position));
    expect(Array.from(b.props)).not.toEqual(Array.from(a.props));
  });

  it('a prefix of a larger population matches the smaller one (density changes are stable)', () => {
    // Attributes are indexed by particle index alone, so raising Density must not reshuffle the
    // motes already on screen.
    const small = buildParticleAttributes(64, 7);
    const large = buildParticleAttributes(256, 7);
    expect(Array.from(large.position.subarray(0, 64 * 3))).toEqual(Array.from(small.position));
  });

  it('keeps the pre-migration attribute ranges', () => {
    const { position, seed, props } = buildParticleAttributes(4096, 3);
    for (const p of position) expect(p).toBeGreaterThanOrEqual(-1), expect(p).toBeLessThan(1);
    for (const s of seed) expect(s).toBeGreaterThanOrEqual(0), expect(s).toBeLessThan(1);
    for (let i = 0; i < 4096; i++) {
      expect(props[i * 4]).toBeGreaterThanOrEqual(0.45);
      expect(props[i * 4]).toBeLessThan(0.45 + 1.15);
    }
  });

  it('gives uncorrelated channels (size and hue jitter must not co-vary)', () => {
    const n = 4096;
    const { props } = buildParticleAttributes(n, 11);
    let sum = 0;
    for (let i = 0; i < n; i++) sum += (props[i * 4 + 1] - 0.5) * (props[i * 4 + 3] - 0.5);
    expect(Math.abs(sum / n)).toBeLessThan(0.01);
  });

  it('derives the flow phase from the seed, inside the wrap range', () => {
    const wrap = 200 * Math.PI;
    expect(flowPhaseOffset(5, wrap)).toBe(flowPhaseOffset(5, wrap));
    expect(flowPhaseOffset(5, wrap)).not.toBe(flowPhaseOffset(6, wrap));
    expect(flowPhaseOffset(5, wrap)).toBeGreaterThanOrEqual(0);
    expect(flowPhaseOffset(5, wrap)).toBeLessThan(wrap);
  });

  it('has no Math.random left anywhere in the effect', () => {
    for (const file of ['index.ts', 'shaders.ts', 'population.ts']) {
      expect(sourceOf(file).match(/Math\.random/)).toBe(null);
    }
  });

  it('drives both motion clocks from scene time, not an accumulator', () => {
    const src = sourceOf('index.ts');
    expect(src).not.toMatch(/this\.flowTime\s*=/);
    expect(src).not.toMatch(/this\.driftTime\s*\+=/);
    expect(src).toContain('sceneDelta(');
  });
});

describe('particles population density on a large desk (NFR1)', () => {
  it('is unscaled for a single monitor (FR4 identity)', () => {
    expect(populationAreaScale(1920 * 1080, 1920 * 1080)).toBe(1);
  });

  it('scales with desktop area so the desk does not look sparse', () => {
    expect(populationAreaScale(1920 * 1080 * 2, 1920 * 1080)).toBeCloseTo(2);
  });

  it('caps the scale so per-window vertex work stays bounded', () => {
    expect(populationAreaScale(1920 * 1080 * 6, 1920 * 1080)).toBe(MAX_AREA_SCALE);
  });

  it('never shrinks the population below the single-monitor count', () => {
    expect(populationAreaScale(1920 * 1080, 3840 * 2160)).toBe(1);
    expect(populationAreaScale(0, 0)).toBe(1);
  });
});

describe('particles shader consumes scene space', () => {
  it('remaps the shared scene projection into this window instead of using it raw', () => {
    expect(POINTS_VERTEX).toContain('sceneViewportUv()');
    expect(POINTS_VERTEX).toContain('gl_Position = vec4(localNdc * w, clip.z, w)');
    expect(POINTS_VERTEX).not.toMatch(/gl_Position\s*=\s*projectionMatrix \* mv/);
  });

  it('scales sprite size by the window zoom so motes match across a bezel', () => {
    expect(POINTS_VERTEX).toContain('uPointScale * zoom');
  });

  it('dropped the per-window mirror (FR8)', () => {
    expect(POINTS_VERTEX).not.toContain('uFlip');
  });

  it('draws the backdrop vignette in scene space', () => {
    expect(BG_FRAGMENT).toContain('sceneUvFromLocal(vUv)');
    expect(BG_FRAGMENT).toContain('sceneAspectRatio()');
    expect(BG_FRAGMENT).toContain('scenePixelFromLocal(vUv)');
  });
});

describe('particles scene->clip mapping', () => {
  it('agrees at a shared vertical bezel', () => {
    expectBoundaryAgreement(adjacentHorizontal(), sceneNdc);
  });

  it('agrees at a shared horizontal bezel (stacked desk)', () => {
    expectBoundaryAgreement(adjacentVertical(), sceneNdc);
  });

  it('agrees with mixed sizes and a negative desktop origin', () => {
    expectBoundaryAgreement(
      adjacentHorizontal({ width: 2560, height: 1440, originX: -2560, originY: -240 }),
      sceneNdc,
    );
  });

  it('the pre-migration form fails the same check (proves the test has teeth)', () => {
    expect(checkBoundaryAgreement(adjacentHorizontal(), legacyNdc).agrees).toBe(false);
  });

  it('round-trips: a scene position maps back to the local NDC it came from', () => {
    const pair = adjacentVertical();
    for (const view of [pair.a, pair.b]) {
      for (const [u, v] of [[0, 0], [0.5, 0.5], [1, 1], [0.25, 0.75]] as const) {
        const s = sceneUvFromLocalUv(view, u, v);
        const [nx, ny] = localNdcFromSceneUv(view, s.u, s.v);
        expect(nx).toBeCloseTo(u * 2 - 1, 10);
        expect(ny).toBeCloseTo(v * 2 - 1, 10);
      }
    }
  });

  it('puts a particle outside this viewport outside clip space (that is the culling)', () => {
    const pair = adjacentHorizontal();
    // A point in the middle of monitor B, evaluated by monitor A's window.
    const s = sceneUvFromLocalUv(pair.b, 0.5, 0.5);
    const [nx] = localNdcFromSceneUv(pair.a, s.u, s.v);
    expect(Math.abs(nx)).toBeGreaterThan(1);
  });
});
