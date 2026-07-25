// Epic 11 seam test for Aurora. Two halves:
//   1. the shader must consume SCENE space (string-level guard against a regression to vUv);
//   2. the curtain coordinates it derives must agree at a shared bezel (boundary harness).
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
 * Mirrors the fragment shader's curtain coordinates:
 *   vec2 sUv = sceneUvFromLocal(vUv);
 *   float x = sUv.x * sceneAspectRatio();   // feeds the path fbm, rays and starfield
 *   float dy = sUv.y - path;                // vertical profile, so sUv.y must agree too
 * The per-curtain seeds and amplitudes are window-independent, so agreeing on (x, sUv.y) is
 * what makes a curtain cross a bezel unbroken.
 */
const curtainPosition: SceneSampler = (view, u, v) => {
  const s = sceneUvFromLocalUv(view, u, v);
  return [s.u * sceneAspect(view), s.v];
};

/** The pre-Epic-11 form, kept as a negative control: local uv + this monitor's aspect. */
const legacyCurtainPosition: SceneSampler = (view, u, v) => {
  const aspect = view.viewport.width / view.viewport.height;
  return [u * aspect, v];
};

describe('aurora shader consumes scene space', () => {
  it('derives the curtain coordinates from scene uv, not local uv', () => {
    expect(FRAGMENT_SHADER).toContain('sceneUvFromLocal(vUv)');
    expect(FRAGMENT_SHADER).toContain('float x = sUv.x * aspect');
    expect(FRAGMENT_SHADER).toContain('float dy = sUv.y - path');
  });

  it('uses the whole-scene aspect so the curtains are not squashed per monitor', () => {
    expect(FRAGMENT_SHADER).toContain('sceneAspectRatio()');
    expect(FRAGMENT_SHADER).not.toMatch(/aspect\s*=\s*uResolution\.x/);
  });

  it('samples the edge palette and the surge pulse in scene x (one palette per FR8)', () => {
    expect(FRAGMENT_SHADER).toContain('clamp(sUv.x +');
    expect(FRAGMENT_SHADER).toContain('fract(sUv.x * 0.5');
  });

  it('keys the dither on the desktop pixel so it is continuous across a seam', () => {
    expect(FRAGMENT_SHADER).toContain('scenePixelFromLocal(vUv)');
    expect(FRAGMENT_SHADER).not.toContain('hash12(gl_FragCoord.xy');
  });
});

describe('aurora curtain continuity', () => {
  it('agrees at a shared vertical bezel (3-wide desk)', () => {
    expectBoundaryAgreement(adjacentHorizontal(), curtainPosition);
  });

  it('agrees at a shared horizontal bezel (stacked desk)', () => {
    expectBoundaryAgreement(adjacentVertical(), curtainPosition);
  });

  it('agrees with mixed monitor sizes and a negative desktop origin', () => {
    expectBoundaryAgreement(
      adjacentHorizontal({ width: 2560, height: 1440, originX: -2560, originY: -240 }),
      curtainPosition,
    );
  });

  it('the pre-migration form fails the same check (proves the test has teeth)', () => {
    expect(checkBoundaryAgreement(adjacentHorizontal(), legacyCurtainPosition).agrees).toBe(false);
  });
});
