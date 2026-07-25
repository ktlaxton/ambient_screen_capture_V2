// Epic 11 seam test for Fire. Three halves (the third is what makes fire special):
//   1. the shader must consume SCENE space (string-level guard against a regression to vUv);
//   2. the flame field must agree at a shared bezel (boundary harness);
//   3. per FR5 there must be ONE fire bed along the bottom of the DESKTOP bounding box — a monitor
//      that is not at the bottom shows the upper flames, or nothing, never its own bed.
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

/** Flame ceiling as a fraction of scene height: `0.22 + 0.78 * uHeight * (0.75 + 0.45 * uHeat)`. */
function ceilY(height: number, heat = 0): number {
  return 0.22 + 0.78 * height * (0.75 + 0.45 * heat);
}

/**
 * Mirrors the fragment shader's flame-field position and bed falloff:
 *   vec2 sUv = sceneUvFromLocal(vUv);
 *   vec2 p = vec2(sUv.x * sceneAspectRatio() * 3.0, sUv.y * 3.0);
 *   float falloff = sUv.y / ceilY;
 * Returned as [p.x, p.y, falloff]. The scroll/turbulence terms are window-independent (uRise is
 * shared scene time), so agreement here means the flames themselves agree.
 */
const flameField: SceneSampler = (view, u, v) => {
  const s = sceneUvFromLocalUv(view, u, v);
  return [s.u * sceneAspect(view) * 3, s.v * 3, s.v / ceilY(1)];
};

/** Ember grid cell — the element index every window must hash identically. */
const emberCell: SceneSampler = (view, u, v) => {
  const s = sceneUvFromLocalUv(view, u, v);
  return [Math.floor(s.u * sceneAspect(view) * 26), Math.floor(s.v * 18)];
};

/** The pre-Epic-11 form, kept as a negative control: local uv + this monitor's aspect. */
const legacyFlameField: SceneSampler = (view, u, v) => {
  const aspect = view.viewport.width / view.viewport.height;
  return [u * aspect * 3, v * 3, v / ceilY(1)];
};

describe('fire shader consumes scene space', () => {
  it('builds the flame field from scene uv, not local uv', () => {
    expect(FRAGMENT_SHADER).toContain('sceneUvFromLocal(vUv)');
    expect(FRAGMENT_SHADER).toContain('vec2 p = vec2(sUv.x * aspect * 3.0, sUv.y * 3.0)');
  });

  it('uses the whole-scene aspect so the flames are not squashed per monitor', () => {
    expect(FRAGMENT_SHADER).toContain('sceneAspectRatio()');
    expect(FRAGMENT_SHADER).not.toMatch(/aspect\s*=\s*uResolution\.x/);
  });

  it('measures the bed falloff, sway and embers against the scene, never the viewport', () => {
    expect(FRAGMENT_SHADER).toContain('float falloff = sUv.y / max(ceilY, 1e-3)');
    expect(FRAGMENT_SHADER).toContain('* uTurbulence * 1.6 * sUv.y');
    expect(FRAGMENT_SHADER).toContain('sUv.x * aspect * 26.0, sUv.y * 18.0');
    expect(FRAGMENT_SHADER).toContain('smoothstep(0.15, 0.95, sUv.y)');
    // No vUv left except as the argument to the scene helpers.
    expect(FRAGMENT_SHADER).not.toMatch(/vUv\.(x|y)/);
  });

  it('keys the dither on the desktop pixel so it is continuous across a seam', () => {
    expect(FRAGMENT_SHADER).toContain('scenePixelFromLocal(vUv)');
    expect(FRAGMENT_SHADER).not.toContain('hash12(gl_FragCoord.xy');
  });
});

describe('fire flame continuity', () => {
  it('agrees at a shared vertical bezel (3-wide desk)', () => {
    expectBoundaryAgreement(adjacentHorizontal(), flameField);
  });

  it('agrees at a shared horizontal bezel (stacked desk)', () => {
    expectBoundaryAgreement(adjacentVertical(), flameField);
  });

  it('agrees with mixed monitor sizes and a negative desktop origin', () => {
    expectBoundaryAgreement(
      adjacentHorizontal({ width: 2560, height: 1440, originX: -2560, originY: -240 }),
      flameField,
    );
  });

  it('hands the same ember cell to both sides of a bezel', () => {
    expectBoundaryAgreement(adjacentHorizontal(), emberCell);
    expectBoundaryAgreement(adjacentVertical(), emberCell);
  });

  it('the pre-migration form fails the same check (proves the test has teeth)', () => {
    expect(checkBoundaryAgreement(adjacentHorizontal(), legacyFlameField).agrees).toBe(false);
    expect(checkBoundaryAgreement(adjacentVertical(), legacyFlameField).agrees).toBe(false);
  });
});

describe('fire bed is desktop-wide (FR5)', () => {
  const stacked = adjacentVertical();
  const bottom = stacked.b; // screen Y grows downward, so b is the LOWER monitor
  const top = stacked.a;

  it('puts the bed at the bottom of the desktop, not at each viewport bottom', () => {
    // Lower monitor's bottom row is scene y = 0: the bed lives there.
    expect(sceneUvFromLocalUv(bottom, 0.5, 0).v).toBeCloseTo(0, 12);
    // Upper monitor's bottom row is halfway up the desktop — no bed of its own.
    expect(sceneUvFromLocalUv(top, 0.5, 0).v).toBeCloseTo(0.5, 12);
  });

  it('shows the upper monitor only the upper flames', () => {
    // falloff < 1 = inside the flame envelope. Along the bottom edge of the upper monitor the
    // flames are already fading; along its top edge they are out entirely.
    const tall = ceilY(1, 1); // tallest possible ceiling: 0.22 + 0.78 * 1.2 = 1.156 of scene height
    expect(sceneUvFromLocalUv(top, 0.5, 0).v / tall).toBeLessThan(1);
    const bed = sceneUvFromLocalUv(bottom, 0.5, 0).v / tall;
    expect(bed).toBeLessThan(sceneUvFromLocalUv(top, 0.5, 0).v / tall);
  });

  it('leaves the upper monitor dark when the flames do not reach it', () => {
    // A modest height with no heat: ceiling ≈ 0.40 of the desktop — short of the upper monitor,
    // which therefore renders as dark backdrop instead of a second fire.
    const low = ceilY(0.3);
    expect(low).toBeLessThan(0.5);
    for (const v of [0, 0.5, 1]) {
      expect(sceneUvFromLocalUv(top, 0.5, v).v / low).toBeGreaterThan(1);
    }
  });
});
