// Epic 11 seam test for Kaleidoscope. Four things must hold for ONE desk-wide mandala (FR7):
//   1. the shader folds SCENE space, not local uv (string-level guard against a regression);
//   2. the polar coordinate agrees at a shared bezel (boundary harness);
//   3. the hub lands on the desktop bounding box CENTER — for a 2-wide desk that is the bezel
//      itself, so both windows see radius 0 at the same desktop point;
//   4. PRD A4: when the center falls in a GAP, neither monitor contains the hub and both show
//      radius growing away from the gap. That is the desired "one scene" reading, not a bug.
import { describe, expect, it } from 'vitest';
// Source text as a string (vite `?raw`) — lets the accumulator/banned-API guard read the real
// file without pulling in node types.
import indexSource from './index.ts?raw';
import { FRAGMENT_SHADER } from './shaders';
import {
  adjacentHorizontal,
  adjacentVertical,
  checkBoundaryAgreement,
  expectBoundaryAgreement,
  type SceneSampler,
} from '../shared/sceneBoundary';
import { sceneAspect, sceneUvFromLocalUv, type SceneView } from '../shared/sceneSpace';

/** Must match FIT_REF_DIAG in shaders.ts: length(vec2(16/9, 1)) * 0.5. */
/** Must equal the shader constant: length(vec2(16/9, 1)) * 0.5 — the 16:9 half-diagonal the
 *  mandala was authored against, so a 16:9 single monitor gets fit == 1 exactly. */
const FIT_REF_DIAG = Math.hypot(16 / 9, 1) * 0.5;

/**
 * TS mirror of the fragment shader's polar setup:
 *   vec2 sUv = sceneUvFromLocal(vUv);
 *   float aspect = sceneAspectRatio();
 *   vec2 halfBox = vec2(aspect, 1.0) * 0.5;
 *   float fit = FIT_REF_DIAG / max(length(halfBox), 1e-4);
 *   vec2 p = (sUv - 0.5) * vec2(aspect, 1.0) * fit;
 * Everything after this (fold, zoom, fbm) is a pure function of p, so proving p agrees proves the
 * whole mandala agrees.
 */
function mandalaPoint(view: SceneView, u: number, v: number): [number, number] {
  const s = sceneUvFromLocalUv(view, u, v);
  const aspect = sceneAspect(view);
  const fit = FIT_REF_DIAG / Math.max(Math.hypot(aspect * 0.5, 0.5), 1e-4);
  return [(s.u - 0.5) * aspect * fit, (s.v - 0.5) * fit];
}

const polarPoint: SceneSampler = (view, u, v) => mandalaPoint(view, u, v);

/** Radius from the mandala hub — the quantity the rings, core glow and vignette all read. */
function radiusAt(view: SceneView, u: number, v: number): number {
  const [x, y] = mandalaPoint(view, u, v);
  return Math.hypot(x, y);
}

/** The pre-migration form, kept as a negative control: local uv + this monitor's aspect. */
const legacyPolarPoint: SceneSampler = (view, u, v) => {
  const aspect = view.viewport.width / view.viewport.height;
  return [(u - 0.5) * aspect, v - 0.5];
};

/** Smallest radius found on a viewport, plus the local uv where it occurred. */
function minRadius(view: SceneView, steps = 64): { r: number; u: number; v: number } {
  let best = { r: Number.POSITIVE_INFINITY, u: 0, v: 0 };
  for (let i = 0; i <= steps; i++) {
    for (let j = 0; j <= steps; j++) {
      const u = i / steps;
      const v = j / steps;
      const r = radiusAt(view, u, v);
      if (r < best.r) best = { r, u, v };
    }
  }
  return best;
}

describe('kaleidoscope box-fit constant', () => {
  it('the shader literal really is the 16:9 half-diagonal', () => {
    // Guards the exact defect a review caught: the shader carried 1.0183502 while the value it
    // documented is 1.01986443, so `fit` was 0.9985 instead of 1 and a plain 16:9 single monitor
    // was silently re-scaled — breaking FR4 invariance. Deriving the expected value here (rather
    // than restating the literal) is what makes this assertion able to fail.
    const literal = /const float FIT_REF_DIAG = ([0-9.]+);/.exec(FRAGMENT_SHADER)?.[1];
    expect(literal).toBeDefined();
    expect(Number(literal)).toBeCloseTo(Math.hypot(16 / 9, 1) * 0.5, 7);
  });

  it('a 16:9 single monitor gets fit == 1, so the mandala is framed as authored (FR4)', () => {
    const identity: SceneView = {
      bounds: { x: 0, y: 0, width: 1920, height: 1080 },
      viewport: { x: 0, y: 0, width: 1920, height: 1080 },
      seed: 1,
      epoch: 0,
      identity: true,
    };
    // radius at a corner equals FIT_REF_DIAG exactly when fit == 1.
    expect(radiusAt(identity, 1, 1)).toBeCloseTo(Math.hypot(16 / 9, 1) * 0.5, 6);
  });
});

describe('kaleidoscope shader folds scene space', () => {
  it('takes the polar origin from scene uv, not local uv', () => {
    expect(FRAGMENT_SHADER).toContain('sceneUvFromLocal(vUv)');
    expect(FRAGMENT_SHADER).toContain('(sUv - 0.5)');
    expect(FRAGMENT_SHADER).not.toMatch(/vec2 p = \(vUv - 0\.5\)/);
  });

  it('uses the whole-scene aspect so petals are round across the desk', () => {
    expect(FRAGMENT_SHADER).toContain('sceneAspectRatio()');
    expect(FRAGMENT_SHADER).not.toMatch(/aspect\s*=\s*uResolution\.x/);
  });

  it('keys the dither on the desktop pixel so it is continuous across a seam', () => {
    expect(FRAGMENT_SHADER).toContain('scenePixelFromLocal(vUv)');
    expect(FRAGMENT_SHADER).not.toContain('hash12(gl_FragCoord.xy');
  });
});

describe('kaleidoscope phases are analytic (audit R1)', () => {
  it('integrates neither the spin angle nor the flow time', () => {
    // `this.` qualified so the prose in the migration comment (which quotes the old form) does
    // not trip the guard.
    expect(indexSource).not.toMatch(/this\.spinAngle\s*\+=/);
    expect(indexSource).not.toMatch(/this\.flowTime\s*\+=/);
    expect(indexSource).toContain('sceneSeconds * (0.02 + 0.5 * this.spinSpeed)');
    expect(indexSource).toContain('sceneSeconds * (0.2 + 0.6 * this.spinSpeed)');
  });

  it('bounds the audio contribution to spin by a named constant', () => {
    expect(indexSource).toMatch(/const SPIN_SURGE = [\d.]+;/);
    expect(indexSource).toContain('SPIN_SURGE * pulse');
  });

  it('reads no wall clock and no randomness', () => {
    expect(indexSource).not.toMatch(/Math\.random|Date\.now|performance\.now|THREE\.Clock/);
  });

  it('eases on shared scene time, not the local frame delta', () => {
    expect(indexSource).toContain('sceneDelta(this.lastSceneSeconds, sceneSeconds)');
    expect(indexSource).not.toMatch(/clamp\(dtMs/);
  });

  it('drops the per-window LUT mirror (FR8)', () => {
    expect(indexSource).not.toMatch(/relation === 'left'/);
  });
});

describe('kaleidoscope mandala continuity', () => {
  it('agrees at a shared vertical bezel (2-wide desk)', () => {
    expectBoundaryAgreement(adjacentHorizontal(), polarPoint);
  });

  it('agrees at a shared horizontal bezel (stacked desk)', () => {
    expectBoundaryAgreement(adjacentVertical(), polarPoint);
  });

  it('agrees with mixed monitor sizes and a negative desktop origin', () => {
    expectBoundaryAgreement(
      adjacentHorizontal({ width: 2560, height: 1440, originX: -2560, originY: -240 }),
      polarPoint,
    );
  });

  it('the pre-migration form fails the same check (proves the test has teeth)', () => {
    expect(checkBoundaryAgreement(adjacentHorizontal(), legacyPolarPoint).agrees).toBe(false);
  });
});

describe('kaleidoscope hub sits at the desktop bounding box center (FR7)', () => {
  it('puts radius 0 on the shared bezel of a 2-wide desk, seen by both windows', () => {
    const pair = adjacentHorizontal();
    // The box center of two touching 1920x1080 monitors is exactly the bezel, mid-height.
    expect(radiusAt(pair.a, 1, 0.5)).toBeCloseTo(0, 12);
    expect(radiusAt(pair.b, 0, 0.5)).toBeCloseTo(0, 12);
  });

  it('gives each window exactly half the mandala, not a copy of the whole one', () => {
    const pair = adjacentHorizontal();
    // Left monitor spans x in [-halfWidth, 0] of mandala space, right monitor the mirror image.
    expect(mandalaPoint(pair.a, 0, 0.5)[0]).toBeLessThan(0);
    expect(mandalaPoint(pair.a, 1, 0.5)[0]).toBeCloseTo(0, 12);
    expect(mandalaPoint(pair.b, 1, 0.5)[0]).toBeGreaterThan(0);
    // ...and the two outer edges are equidistant from the hub: one mandala, centered.
    expect(radiusAt(pair.a, 0, 0.5)).toBeCloseTo(radiusAt(pair.b, 1, 0.5), 12);
  });

  it('centers on the box even when the monitors are stacked', () => {
    const pair = adjacentVertical();
    expect(radiusAt(pair.a, 0.5, 0)).toBeCloseTo(0, 12);
    expect(radiusAt(pair.b, 0.5, 1)).toBeCloseTo(0, 12);
  });

  it('fits the mandala to the box: the desk corner lands at the authored corner radius', () => {
    // A single 16:9 monitor is the identity case and must be unchanged (FR4, fit == 1); a wide
    // desk reaches the SAME corner radius, i.e. the mandala grew to the desk instead of staying
    // monitor-sized and leaving the outer monitors in shadow.
    const wide = adjacentHorizontal();
    const tall = adjacentVertical({ width: 2560, height: 1440, originX: -100, originY: -2880 });
    expect(radiusAt(wide.a, 0, 1)).toBeCloseTo(FIT_REF_DIAG, 6);
    expect(radiusAt(tall.b, 1, 0)).toBeCloseTo(FIT_REF_DIAG, 6);
  });
});

describe('kaleidoscope A4: center falling inside a gap', () => {
  const GAP = 400;
  const pair = adjacentHorizontal({ gap: GAP });

  it('places the box center inside the physical gap', () => {
    const centerX = pair.a.bounds.x + pair.a.bounds.width / 2;
    const gapStart = pair.a.viewport.x + pair.a.viewport.width;
    expect(centerX).toBeGreaterThan(gapStart);
    expect(centerX).toBeLessThan(pair.b.viewport.x);
  });

  it('leaves the hub on neither monitor — both show only partial petals', () => {
    const a = minRadius(pair.a);
    const b = minRadius(pair.b);
    expect(a.r).toBeGreaterThan(0);
    expect(b.r).toBeGreaterThan(0);
  });

  it('has the radius minimum at the inner edge and growing away from the gap', () => {
    const a = minRadius(pair.a);
    const b = minRadius(pair.b);
    // Closest point to the hub is the edge facing the gap, at mid-height.
    expect(a.u).toBeCloseTo(1, 6);
    expect(a.v).toBeCloseTo(0.5, 6);
    expect(b.u).toBeCloseTo(0, 6);
    expect(b.v).toBeCloseTo(0.5, 6);
    // Monotone growth away from the gap along the center row.
    expect(radiusAt(pair.a, 0.5, 0.5)).toBeGreaterThan(radiusAt(pair.a, 1, 0.5));
    expect(radiusAt(pair.a, 0, 0.5)).toBeGreaterThan(radiusAt(pair.a, 0.5, 0.5));
    expect(radiusAt(pair.b, 0.5, 0.5)).toBeGreaterThan(radiusAt(pair.b, 0, 0.5));
    expect(radiusAt(pair.b, 1, 0.5)).toBeGreaterThan(radiusAt(pair.b, 0.5, 0.5));
    // Symmetric desk: the two inner edges are the same distance from the hub.
    expect(a.r).toBeCloseTo(b.r, 12);
  });

  it('stays continuous across the gap rather than duplicating content', () => {
    // Same criterion the other effects use for FR3: the jump across the gap is no worse than the
    // change over the same distance inside one viewport.
    const [ax] = mandalaPoint(pair.a, 1, 0.5);
    const [bx] = mandalaPoint(pair.b, 0, 0.5);
    const inside = mandalaPoint(pair.a, 1 - GAP / pair.a.viewport.width, 0.5)[0];
    expect(Math.abs(bx - ax)).toBeCloseTo(Math.abs(ax - inside), 9);
  });
});
