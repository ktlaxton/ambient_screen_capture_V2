// Epic 11 seam test for Waveform (FR6 — desk-wide instrument). Three halves:
//   1. the shader must consume SCENE space (string-level guard against a regression to vUv);
//   2. the trace position it derives must agree at a shared bezel (boundary harness);
//   3. FR6 proper: the time axis is SPREAD across the desk (each monitor = one slice), and the
//      trace is centered on the scene's vertical center so it survives a horizontal bezel.
import { describe, expect, it } from 'vitest';
import { FRAGMENT_SHADER } from './shaders';
import {
  adjacentHorizontal,
  adjacentVertical,
  checkBoundaryAgreement,
  expectBoundaryAgreement,
  type SceneSampler,
} from '../shared/sceneBoundary';
import { sceneUvFromLocalUv, type SceneRect, type SceneView } from '../shared/sceneSpace';

const AMP = 0.7; // the default amplitude; window-independent, so any fixed value works

/**
 * Stand-in for the curve texture lookup + idle ripple in `curveAt(x)`. What matters for the seam
 * is that it is a pure function of the axis coordinate: two windows that agree on x agree on the
 * trace. Shaped like the real thing (0..1, wiggly) so a mis-mapped axis shows up as a difference.
 */
function curveAt(x: number): number {
  const v = 0.5 + 0.42 * Math.sin(x * 11.3) * Math.cos(x * 3.1 + 0.7);
  return v + 0.012 * Math.sin(x * 21 + 1.3) * (1 - v);
}

/**
 * TS mirror of the fragment shader's trace math:
 *   vec2 sUv = sceneUvFromLocal(vUv);
 *   float c = curveAt(sUv.x);
 *   float yLine = 0.5 + (c - 0.5) * uAmp * 0.9;
 *   float d = abs(sUv.y - yLine);
 */
function trace(view: SceneView, u: number, v: number): { x: number; yLine: number; d: number } {
  const s = sceneUvFromLocalUv(view, u, v);
  const yLine = 0.5 + (curveAt(s.u) - 0.5) * AMP * 0.9;
  return { x: s.u, yLine, d: Math.abs(s.v - yLine) };
}

const traceSampler: SceneSampler = (view, u, v) => {
  const t = trace(view, u, v);
  return [t.x, t.yLine, t.d];
};

/** The pre-Epic-11 form, kept as a negative control: local uv, window-centered trace. */
const legacyTraceSampler: SceneSampler = (_view, u, v) => {
  const yLine = 0.5 + (curveAt(u) - 0.5) * AMP * 0.9;
  return [u, yLine, Math.abs(v - yLine)];
};

/** Faint center baseline: `exp(-abs(sUv.y - 0.5) / 0.0035) * 0.06`. */
function centerLine(sceneV: number): number {
  return Math.exp(-Math.abs(sceneV - 0.5) / 0.0035);
}

function viewOf(bounds: SceneRect, viewport: SceneRect): SceneView {
  return { bounds, viewport, seed: 0, epoch: 0, identity: false };
}

/** Three 1920x1080 monitors side by side; index 0..2 left to right. */
function threeWide(which: 0 | 1 | 2): SceneView {
  const bounds: SceneRect = { x: 0, y: 0, width: 1920 * 3, height: 1080 };
  return viewOf(bounds, { x: 1920 * which, y: 0, width: 1920, height: 1080 });
}

describe('waveform shader consumes scene space', () => {
  it('samples the curve at scene uv, not local uv', () => {
    expect(FRAGMENT_SHADER).toContain('sceneUvFromLocal(vUv)');
    expect(FRAGMENT_SHADER).toContain('curveAt(sUv.x)');
    expect(FRAGMENT_SHADER).not.toContain('curveAt(vUv.x)');
  });

  it('measures distance to the trace from the scene center line', () => {
    expect(FRAGMENT_SHADER).toContain('abs(sUv.y - yLine)');
    expect(FRAGMENT_SHADER).toContain('abs(sUv.y - 0.5)');
    expect(FRAGMENT_SHADER).not.toContain('abs(vUv.y');
  });

  it('keys the dither on the desktop pixel so it is continuous across a seam', () => {
    expect(FRAGMENT_SHADER).toContain('scenePixelFromLocal(vUv)');
    expect(FRAGMENT_SHADER).not.toContain('hash12(gl_FragCoord.xy');
  });
});

describe('waveform trace continuity', () => {
  it('agrees at a shared vertical bezel (3-wide desk)', () => {
    expectBoundaryAgreement(adjacentHorizontal(), traceSampler);
  });

  it('agrees at a shared horizontal bezel (stacked desk)', () => {
    expectBoundaryAgreement(adjacentVertical(), traceSampler);
  });

  it('agrees with mixed monitor sizes and a negative desktop origin', () => {
    expectBoundaryAgreement(
      adjacentHorizontal({ width: 2560, height: 1440, originX: -2560, originY: -240 }),
      traceSampler,
    );
  });

  it('the pre-migration form fails the same check (proves the test has teeth)', () => {
    expect(checkBoundaryAgreement(adjacentHorizontal(), legacyTraceSampler).agrees).toBe(false);
  });
});

describe('waveform is ONE scope spread across the desk (FR6)', () => {
  it('gives the middle monitor of a 3-wide desk the middle third of the time axis', () => {
    const mid = threeWide(1);
    expect(trace(mid, 0, 0.5).x).toBeCloseTo(1 / 3, 9);
    expect(trace(mid, 1, 0.5).x).toBeCloseTo(2 / 3, 9);
  });

  it('does not duplicate the trace: the three monitors cover disjoint, contiguous thirds', () => {
    const spans = ([0, 1, 2] as const).map((i) => {
      const v = threeWide(i);
      return [trace(v, 0, 0.5).x, trace(v, 1, 0.5).x] as const;
    });
    expect(spans[0]).toEqual([0, 1 / 3]);
    expect(spans[1][0]).toBeCloseTo(1 / 3, 9);
    expect(spans[2][1]).toBeCloseTo(1, 9);
    // A duplicated (per-window) scope would give every monitor the full 0..1 axis.
    for (const [a, b] of spans) expect(b - a).toBeCloseTo(1 / 3, 6);
  });

  it('keeps the mapping when monitor widths differ', () => {
    const bounds: SceneRect = { x: 0, y: 0, width: 3840, height: 1080 };
    const narrow = viewOf(bounds, { x: 0, y: 0, width: 1280, height: 1080 });
    const wide = viewOf(bounds, { x: 1280, y: 0, width: 2560, height: 1080 });
    expect(trace(narrow, 1, 0.5).x).toBeCloseTo(trace(wide, 0, 0.5).x, 12);
    expect(trace(narrow, 1, 0.5).x).toBeCloseTo(1 / 3, 12);
  });
});

describe('waveform centers on the scene, not the window', () => {
  // Two 1080p monitors stacked: the scene center line falls exactly on their shared bezel.
  const bounds: SceneRect = { x: 0, y: 0, width: 1920, height: 2160 };
  const top = viewOf(bounds, { x: 0, y: 0, width: 1920, height: 1080 });
  const bottom = viewOf(bounds, { x: 0, y: 1080, width: 1920, height: 1080 });

  it('both monitors place the center line on the shared edge, not mid-screen', () => {
    // Top monitor's bottom edge and bottom monitor's top edge are the same desktop row.
    expect(centerLine(sceneUvFromLocalUv(top, 0.5, 0).v)).toBeCloseTo(1, 9);
    expect(centerLine(sceneUvFromLocalUv(bottom, 0.5, 1).v)).toBeCloseTo(1, 9);
    // Each window's own mid-screen row carries no baseline any more.
    expect(centerLine(sceneUvFromLocalUv(top, 0.5, 0.5).v)).toBeLessThan(1e-12);
    expect(centerLine(sceneUvFromLocalUv(bottom, 0.5, 0.5).v)).toBeLessThan(1e-12);
  });

  it('the trace is continuous across the horizontal bezel', () => {
    for (let i = 0; i <= 16; i++) {
      const u = i / 16;
      expect(trace(top, u, 0).d).toBeCloseTo(trace(bottom, u, 1).d, 12);
    }
  });
});
