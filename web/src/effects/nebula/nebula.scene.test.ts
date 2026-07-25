// Epic 11 seam test for Nebula. Two halves:
//   1. the shader must consume SCENE space (string-level guard against a regression to vUv);
//   2. the field position it derives must agree at a shared bezel (boundary harness).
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

/**
 * Mirrors the fragment shader's field-position math:
 *   vec2 sUv = sceneUvFromLocal(vUv);
 *   vec2 p = (sUv - 0.5) * vec2(sceneAspectRatio(), 1.0) * uScale;
 * uScale is window-independent (and the starfield grid uses the same expression), so a unit
 * scale suffices to prove both the clouds and the stars line up.
 */
const fieldPosition: SceneSampler = (view, u, v) => {
  const s = sceneUvFromLocalUv(view, u, v);
  const aspect = sceneAspect(view);
  return [(s.u - 0.5) * aspect, s.v - 0.5];
};

/** The pre-Epic-11 form, kept as a negative control: local uv + this monitor's aspect. */
const legacyFieldPosition: SceneSampler = (view, u, v) => {
  const aspect = view.viewport.width / view.viewport.height;
  return [(u - 0.5) * aspect, v - 0.5];
};

describe('nebula shader consumes scene space', () => {
  it('samples the clouds and the starfield at scene uv, not local uv', () => {
    expect(FRAGMENT_SHADER).toContain('sceneUvFromLocal(vUv)');
    expect(FRAGMENT_SHADER).toContain('(sUv - 0.5) * vec2(aspect, 1.0) * uScale');
    expect(FRAGMENT_SHADER).toContain('(sUv - 0.5) * vec2(aspect, 1.0) * 42.0');
  });

  it('uses the whole-scene aspect so the field is not squashed per monitor', () => {
    expect(FRAGMENT_SHADER).toContain('sceneAspectRatio()');
    expect(FRAGMENT_SHADER).not.toMatch(/aspect\s*=\s*uResolution\.x/);
  });

  it('keys the dither on the desktop pixel so it is continuous across a seam', () => {
    expect(FRAGMENT_SHADER).toContain('scenePixelFromLocal(vUv)');
    expect(FRAGMENT_SHADER).not.toContain('hash12(gl_FragCoord.xy');
  });
});

describe('nebula field continuity', () => {
  it('agrees at a shared vertical bezel (3-wide desk)', () => {
    expectBoundaryAgreement(adjacentHorizontal(), fieldPosition);
  });

  it('agrees at a shared horizontal bezel (stacked desk)', () => {
    expectBoundaryAgreement(adjacentVertical(), fieldPosition);
  });

  it('agrees with mixed monitor sizes and a negative desktop origin', () => {
    expectBoundaryAgreement(
      adjacentHorizontal({ width: 2560, height: 1440, originX: -2560, originY: -240 }),
      fieldPosition,
    );
  });

  it('the pre-migration form fails the same check (proves the test has teeth)', () => {
    expect(checkBoundaryAgreement(adjacentHorizontal(), legacyFieldPosition).agrees).toBe(false);
  });
});
