// Epic 11 seam test for Rain. Two halves:
//   1. the shader must consume SCENE space (string-level guard against a regression to vUv);
//   2. the streak field it derives must agree at a shared bezel (boundary harness).
//
// Rain is directional, so the VERTICAL pair is the case that matters most: a drop leaving the
// bottom of the upper monitor has to arrive at the top of the lower one, in the same column, with
// the same phase. The horizontal pair matters too — columns must line up rather than restart.
import { describe, expect, it } from 'vitest';
import { FRAGMENT_SHADER } from './shaders';
import {
  adjacentHorizontal,
  adjacentVertical,
  checkBoundaryAgreement,
  expectBoundaryAgreement,
  type SceneSampler,
} from '../shared/sceneBoundary';
import { sceneAspect, sceneUvFromLocalUv } from '../shared/sceneSpace';

/** Column grid density of the near layer (`cols = 90.0 * scale`, scale 1.0). */
const COLS = 90;
/** Vertical frequency of the fall phase (`fract(uv.y * 0.85 + ...)`). */
const FALL_FREQ = 0.85;

/**
 * Mirrors the fragment shader's streak-field position:
 *   vec2 sUv = sceneUvFromLocal(vUv);
 *   float x = sUv.x * sceneAspectRatio() * cols;  // -> column index = floor(x)
 *   float y = fract(sUv.y * 0.85 + uFall * speed + h2 * 7.31);
 * Returned as [column index, sub-column offset, fall coordinate]. The phase terms are
 * window-independent (uFall is shared scene time; h2 is keyed on the column index), so they are
 * dropped: if these three agree, the whole streak agrees.
 */
const streakField: SceneSampler = (view, u, v) => {
  const s = sceneUvFromLocalUv(view, u, v);
  const x = s.u * sceneAspect(view) * COLS;
  return [Math.floor(x), x - Math.floor(x), s.v * FALL_FREQ];
};

/** The pre-Epic-11 form, kept as a negative control: local uv + this monitor's aspect. */
const legacyStreakField: SceneSampler = (view, u, v) => {
  const x = u * (view.viewport.width / view.viewport.height) * COLS;
  return [Math.floor(x), x - Math.floor(x), v * FALL_FREQ];
};

describe('rain shader consumes scene space', () => {
  it('samples the streak layers at scene uv, not local uv', () => {
    expect(FRAGMENT_SHADER).toContain('sceneUvFromLocal(vUv)');
    expect(FRAGMENT_SHADER).toContain('rainLayer(sUv, aspect');
    expect(FRAGMENT_SHADER).not.toMatch(/rainLayer\(vUv/);
  });

  it('uses the whole-scene aspect so the column grid is not re-diced per monitor', () => {
    expect(FRAGMENT_SHADER).toContain('sceneAspectRatio()');
    expect(FRAGMENT_SHADER).not.toMatch(/aspect\s*=\s*uResolution\.x/);
  });

  it('washes the backdrop over the scene, so the gradient does not band at a bezel', () => {
    expect(FRAGMENT_SHADER).toContain('(1.0 - sUv.y * 0.6)');
  });

  it('keys the dither on the desktop pixel so it is continuous across a seam', () => {
    expect(FRAGMENT_SHADER).toContain('scenePixelFromLocal(vUv)');
    expect(FRAGMENT_SHADER).not.toContain('hash12(gl_FragCoord.xy');
  });
});

describe('rain streak continuity', () => {
  it('agrees at a shared horizontal bezel — the direction the streaks fall through', () => {
    expectBoundaryAgreement(adjacentVertical(), streakField);
  });

  it('a falling drop keeps its column and phase when it crosses a stacked bezel', () => {
    // Explicit form of the case above: the same desktop column, sampled from the monitor above
    // (its bottom row) and the monitor below (its top row), must be the same streak.
    const pair = adjacentVertical();
    for (const u of [0, 0.137, 0.5, 0.863, 1]) {
      const above = streakField(pair.a, u, 0) as number[];
      const below = streakField(pair.b, u, 1) as number[];
      expect(above[0]).toBe(below[0]); // same column index
      expect(below[2]).toBeCloseTo(above[2], 12); // same fall coordinate
    }
  });

  it('agrees at a shared vertical bezel (3-wide desk) so columns line up', () => {
    expectBoundaryAgreement(adjacentHorizontal(), streakField);
  });

  it('agrees with mixed monitor sizes and a negative desktop origin', () => {
    expectBoundaryAgreement(
      adjacentVertical({ width: 2560, height: 1440, originX: -2560, originY: -240 }),
      streakField,
    );
    expectBoundaryAgreement(
      adjacentHorizontal({ width: 2560, height: 1440, originX: -2560, originY: -240 }),
      streakField,
    );
  });

  it('the pre-migration form fails the same checks (proves the test has teeth)', () => {
    expect(checkBoundaryAgreement(adjacentVertical(), legacyStreakField).agrees).toBe(false);
    expect(checkBoundaryAgreement(adjacentHorizontal(), legacyStreakField).agrees).toBe(false);
  });
});
