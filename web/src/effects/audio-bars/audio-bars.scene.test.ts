// Epic 11 seam test for Spectrum Bars (FR6 — desk-wide instrument). Three halves:
//   1. the shader must consume SCENE space (string-level guard against a regression to vUv);
//   2. the bar-axis coordinate it derives must agree at a shared bezel (boundary harness);
//   3. FR6 proper: the spectrum is SPREAD across the desk (each monitor = one slice), and the
//      baseline is anchored to the desktop bounding box, not redrawn per monitor.
import { describe, expect, it } from 'vitest';
import { FRAGMENT_SHADER } from './shaders';
import {
  adjacentHorizontal,
  adjacentVertical,
  checkBoundaryAgreement,
  expectBoundaryAgreement,
  type SceneSampler,
} from '../shared/sceneBoundary';
import { sceneAspect, sceneUvFromLocalUv, type SceneRect, type SceneView } from '../shared/sceneSpace';

// Must match shaders.ts.
const BASELINE = 0.32;
const MAXH = 0.52;
const BARS = 32; // the default barCount

/**
 * TS mirror of the shader's bar-axis + baseline math:
 *   vec2 sUv = sceneUvFromLocal(vUv);
 *   vec2 p   = vec2(sUv.x * sceneAspectRatio(), sUv.y);
 *   x0 = aspect*0.05; cellW = aspect*0.90/uBarCount;
 *   pf = vec2(p.x, p.y - BASELINE);  fi = floor((pf.x - x0) / cellW)
 * Returns the *unfloored* index so the harness sees a continuous quantity, plus the height above
 * the scene baseline. The kick zoom is a window-independent scalar, so unit values suffice.
 */
function barAxis(view: SceneView, u: number, v: number): { index: number; pfY: number } {
  const s = sceneUvFromLocalUv(view, u, v);
  const aspect = sceneAspect(view);
  const x = s.u * aspect;
  const x0 = aspect * 0.05;
  const cellW = (aspect * 0.9) / BARS;
  return { index: (x - x0) / cellW, pfY: s.v - BASELINE };
}

const barSampler: SceneSampler = (view, u, v) => {
  const a = barAxis(view, u, v);
  return [a.index, a.pfY];
};

/** The pre-Epic-11 form, kept as a negative control: local uv + this monitor's aspect. */
const legacyBarSampler: SceneSampler = (view, u, v) => {
  const aspect = view.viewport.width / view.viewport.height;
  const x = u * aspect;
  const x0 = aspect * 0.05;
  const cellW = (aspect * 0.9) / BARS;
  return [(x - x0) / cellW, v - BASELINE];
};

/** Baseline hairline strength: `exp(-abs(pf.y) * 240.0)` in renderBars. */
function baselineGlow(pfY: number): number {
  return Math.exp(-Math.abs(pfY) * 240);
}

/** A viewport inside a scene, built directly (the harness only makes adjacent pairs). */
function viewOf(bounds: SceneRect, viewport: SceneRect): SceneView {
  return { bounds, viewport, seed: 0, epoch: 0, identity: false };
}

/** Three 1920x1080 monitors side by side; index 0..2 left to right. */
function threeWide(which: 0 | 1 | 2): SceneView {
  const bounds: SceneRect = { x: 0, y: 0, width: 1920 * 3, height: 1080 };
  return viewOf(bounds, { x: 1920 * which, y: 0, width: 1920, height: 1080 });
}

describe('audio-bars shader consumes scene space', () => {
  it('lays the spectrum out on scene uv, not local uv', () => {
    expect(FRAGMENT_SHADER).toContain('sceneUvFromLocal(vUv)');
    expect(FRAGMENT_SHADER).toContain('vec2(sUv.x * aspect, sUv.y)');
    expect(FRAGMENT_SHADER).not.toContain('vec2(vUv.x * uAspect, vUv.y)');
  });

  it('uses the whole-scene aspect, so the strip is not re-fitted per monitor', () => {
    expect(FRAGMENT_SHADER).toContain('sceneAspectRatio()');
    expect(FRAGMENT_SHADER).not.toContain('uniform float uAspect');
  });

  it('keys the dither on the desktop pixel so it is continuous across a seam', () => {
    expect(FRAGMENT_SHADER).toContain('scenePixelFromLocal(vUv)');
    expect(FRAGMENT_SHADER).not.toContain('hash12(gl_FragCoord.xy');
  });

  it('scales pixel-sized AA through the scene, since positions are scene units now', () => {
    expect(FRAGMENT_SHADER).toContain('float sceneVPerPixel()');
    expect(FRAGMENT_SHADER).not.toContain('1.6 / uRes.y');
  });
});

describe('audio-bars axis continuity', () => {
  it('agrees at a shared vertical bezel (3-wide desk)', () => {
    expectBoundaryAgreement(adjacentHorizontal(), barSampler);
  });

  it('agrees at a shared horizontal bezel (stacked desk)', () => {
    expectBoundaryAgreement(adjacentVertical(), barSampler);
  });

  it('agrees with mixed monitor sizes and a negative desktop origin', () => {
    expectBoundaryAgreement(
      adjacentHorizontal({ width: 2560, height: 1440, originX: -2560, originY: -240 }),
      barSampler,
    );
  });

  it('the pre-migration form fails the same check (proves the test has teeth)', () => {
    expect(checkBoundaryAgreement(adjacentHorizontal(), legacyBarSampler).agrees).toBe(false);
  });
});

describe('audio-bars is ONE instrument spread across the desk (FR6)', () => {
  it('gives the middle monitor of a 3-wide desk the middle third of the frequency axis', () => {
    const mid = threeWide(1);
    const left = barAxis(mid, 0, 0.5).index;
    const right = barAxis(mid, 1, 0.5).index;

    // Scene u 1/3..2/3 maps into the 5%..95% strip: (u - 0.05)/0.90 * BARS.
    expect(left).toBeCloseTo(((1 / 3 - 0.05) / 0.9) * BARS, 6);
    expect(right).toBeCloseTo(((2 / 3 - 0.05) / 0.9) * BARS, 6);
    // i.e. roughly bars BARS/3 .. 2*BARS/3 — the middle third, not a whole spectrum.
    expect(left).toBeGreaterThan(BARS / 3 - 2);
    expect(left).toBeLessThan(BARS / 3 + 2);
    expect(right).toBeGreaterThan((2 * BARS) / 3 - 2);
    expect(right).toBeLessThan((2 * BARS) / 3 + 2);
  });

  it('does not duplicate the spectrum: the three monitors cover disjoint index ranges', () => {
    const ranges = ([0, 1, 2] as const).map((i) => {
      const v = threeWide(i);
      return [barAxis(v, 0, 0.5).index, barAxis(v, 1, 0.5).index] as const;
    });
    expect(ranges[0][1]).toBeLessThanOrEqual(ranges[1][0] + 1e-9);
    expect(ranges[1][1]).toBeLessThanOrEqual(ranges[2][0] + 1e-9);
    // And together they span the whole configured bar count (bars 0..BARS live inside the strip).
    expect(ranges[0][0]).toBeLessThan(0);
    expect(ranges[2][1]).toBeGreaterThan(BARS);
  });

  it('keeps the same axis mapping when the monitors have different widths', () => {
    // 1280 + 2560 desk: the narrow left monitor owns the first 1280/3840 of the axis.
    const bounds: SceneRect = { x: 0, y: 0, width: 3840, height: 1080 };
    const narrow = viewOf(bounds, { x: 0, y: 0, width: 1280, height: 1080 });
    const wide = viewOf(bounds, { x: 1280, y: 0, width: 2560, height: 1080 });
    expect(barAxis(narrow, 1, 0.5).index).toBeCloseTo(barAxis(wide, 0, 0.5).index, 9);
    expect(barAxis(narrow, 1, 0.5).index).toBeCloseTo(((1 / 3 - 0.05) / 0.9) * BARS, 6);
  });
});

describe('audio-bars anchors to the desktop bounding box bottom (PRD A3)', () => {
  // Two 1080p monitors stacked: `top` is the upper one, `bottom` holds the scene baseline.
  const bounds: SceneRect = { x: 0, y: 0, width: 1920, height: 2160 };
  const top = viewOf(bounds, { x: 0, y: 0, width: 1920, height: 1080 });
  const bottom = viewOf(bounds, { x: 0, y: 1080, width: 1920, height: 1080 });

  it('the monitor above the anchor edge never draws a baseline', () => {
    for (let i = 0; i <= 16; i++) {
      const { pfY } = barAxis(top, 0.5, i / 16);
      // Its whole surface is above the scene baseline...
      expect(pfY).toBeGreaterThan(0);
      // ...so the hairline term is numerically dead there.
      expect(baselineGlow(pfY)).toBeLessThan(1e-12);
    }
  });

  it('the bottom monitor does draw it, at the scene baseline row', () => {
    // Scene v = BASELINE sits at local v = 2*BASELINE - 1 + 1 = 0.64 of the lower monitor.
    const atBaseline = barAxis(bottom, 0.5, 0.64);
    expect(atBaseline.pfY).toBeCloseTo(0, 12);
    expect(baselineGlow(atBaseline.pfY)).toBeCloseTo(1, 6);
  });

  it('only the upper part of tall bars reaches the upper monitor', () => {
    const lowest = barAxis(top, 0.5, 0).pfY; // its bottom edge, in scene-baseline units
    // A quiet bar (20% of full height) stays entirely below this monitor; a full bar shows.
    expect(0.2 * MAXH).toBeLessThan(lowest);
    expect(MAXH).toBeGreaterThan(lowest);
  });
});
