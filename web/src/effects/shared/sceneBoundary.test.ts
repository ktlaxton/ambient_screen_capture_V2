import { describe, expect, it } from 'vitest';
import {
  adjacentHorizontal,
  adjacentVertical,
  checkBoundaryAgreement,
  checkGapContinuity,
  expectBoundaryAgreement,
  type SceneSampler,
} from './sceneBoundary';
import { sceneAspect, sceneUvFromLocalUv } from './sceneSpace';
import { sceneHash } from './sceneHash';

/** A correctly migrated effect: samples a field in SCENE uv. */
const sceneField: SceneSampler = (view, u, v) => {
  const s = sceneUvFromLocalUv(view, u, v);
  return Math.sin(s.u * 12.9) * Math.cos(s.v * 7.3);
};

/** The bug this epic removes: the same field sampled in LOCAL uv, so each monitor repeats it. */
const perMonitorField: SceneSampler = (_view, u, v) => Math.sin(u * 12.9) * Math.cos(v * 7.3);

describe('adjacent pair construction', () => {
  it('builds two touching viewports inside one scene', () => {
    const { a, b } = adjacentHorizontal();
    expect(a.bounds).toEqual({ x: 0, y: 0, width: 3840, height: 1080 });
    expect(a.bounds).toEqual(b.bounds);
    expect(a.viewport.x).toBe(0);
    expect(b.viewport.x).toBe(1920);
    expect(a.identity).toBe(false);
  });

  it('honours gaps, negative origins and custom sizes', () => {
    const { a, b } = adjacentHorizontal({ width: 2560, height: 1440, originX: -2560, gap: 200 });
    expect(a.bounds).toEqual({ x: -2560, y: 0, width: 5320, height: 1440 });
    expect(a.viewport.x).toBe(-2560);
    expect(b.viewport.x).toBe(200);
  });

  it('stacks vertically with a above b in screen space', () => {
    const { a, b } = adjacentVertical();
    expect(a.bounds).toEqual({ x: 0, y: 0, width: 1920, height: 2160 });
    expect(a.viewport.y).toBe(0);
    expect(b.viewport.y).toBe(1080);
  });
});

describe('checkBoundaryAgreement', () => {
  it('passes for a field sampled in scene space (the migrated form)', () => {
    const r = checkBoundaryAgreement(adjacentHorizontal(), sceneField);
    expect(r.agrees).toBe(true);
    expect(r.maxDelta).toBeLessThan(1e-12);
  });

  it('FAILS for a field sampled per monitor — the seam this epic removes', () => {
    const r = checkBoundaryAgreement(adjacentHorizontal(), perMonitorField);
    expect(r.agrees).toBe(false);
    expect(r.maxDelta).toBeGreaterThan(0.1);
  });

  it('detects a vertical seam too', () => {
    expect(checkBoundaryAgreement(adjacentVertical(), sceneField).agrees).toBe(true);
    expect(checkBoundaryAgreement(adjacentVertical(), perMonitorField).agrees).toBe(false);
  });

  it('holds at negative desktop origins and mixed monitor sizes', () => {
    const pair = adjacentHorizontal({ originX: -3840, originY: -1080 });
    expect(checkBoundaryAgreement(pair, sceneField).agrees).toBe(true);
  });

  it('compares multi-channel samplers element-wise (e.g. an rgb triple)', () => {
    const rgb: SceneSampler = (view, u, v) => {
      const s = sceneUvFromLocalUv(view, u, v);
      return [s.u, s.v, s.u * s.v];
    };
    expect(checkBoundaryAgreement(adjacentHorizontal(), rgb).agrees).toBe(true);

    const localRgb: SceneSampler = (_v, u, v) => [u, v, u * v];
    expect(checkBoundaryAgreement(adjacentHorizontal(), localRgb).agrees).toBe(false);
  });

  it('flags samplers that disagree about their own shape', () => {
    const ragged: SceneSampler = (view, u) => (view.viewport.x === 0 ? [u] : [u, u]);
    const r = checkBoundaryAgreement(adjacentHorizontal(), ragged);
    expect(r.agrees).toBe(false);
    expect(r.maxDelta).toBe(Number.POSITIVE_INFINITY);
  });

  it('agrees on hashed per-element values, since both windows share the era seed', () => {
    // A stochastic effect done right: element identity comes from scene position, not from a
    // per-window sequence, so both viewports pick the same value for the boundary element.
    const hashedField: SceneSampler = (view, u, v) => {
      const s = sceneUvFromLocalUv(view, u, v);
      const cell = Math.round(s.u * 1000); // stable element id derived from scene position
      return sceneHash(view.seed, cell, 0);
    };
    expect(checkBoundaryAgreement(adjacentHorizontal(), hashedField).agrees).toBe(true);
  });

  it('catches an effect that uses the monitor aspect instead of the scene aspect', () => {
    const sceneAspectField: SceneSampler = (view, u, v) => {
      const s = sceneUvFromLocalUv(view, u, v);
      return Math.sin(s.u * sceneAspect(view) * 3);
    };
    expect(checkBoundaryAgreement(adjacentHorizontal(), sceneAspectField).agrees).toBe(true);

    const monitorAspectField: SceneSampler = (view, u, v) => {
      const s = sceneUvFromLocalUv(view, u, v);
      const monitorAspect = view.viewport.width / view.viewport.height;
      // Correct scene position, but a per-monitor scale: still continuous in position, so this
      // particular formula agrees at the seam — the harness only claims to catch positional
      // disagreement. Documented so migrations do not over-trust it.
      return Math.sin(s.u * monitorAspect * 3);
    };
    expect(checkBoundaryAgreement(adjacentHorizontal(), monitorAspectField).agrees).toBe(true);
  });

  it('expectBoundaryAgreement throws with a diagnostic naming the edge and the delta', () => {
    expect(() => expectBoundaryAgreement(adjacentHorizontal(), perMonitorField)).toThrow(
      /Seam mismatch on the shared vertical edge.*max delta/s,
    );
    expect(() => expectBoundaryAgreement(adjacentVertical(), perMonitorField)).toThrow(
      /shared horizontal edge/,
    );
    expect(() => expectBoundaryAgreement(adjacentHorizontal(), sceneField)).not.toThrow();
  });
});

describe('checkGapContinuity (FR3)', () => {
  it('accepts a smooth field across a physical gap', () => {
    const gap = 200;
    const pair = adjacentHorizontal({ gap });
    // Values differ across the gap (it is real desktop distance) but must not jump.
    const r = checkGapContinuity(pair, sceneField, gap);
    expect(r.agrees).toBe(true);
  });

  it('rejects a field that teleports across the gap', () => {
    const gap = 200;
    const pair = adjacentHorizontal({ gap });
    const teleporting: SceneSampler = (view, u, v) => {
      const s = sceneUvFromLocalUv(view, u, v);
      // Discontinuous jump exactly where the gap sits.
      return s.u < 0.5 ? 0 : 100;
    };
    expect(checkGapContinuity(pair, teleporting, gap).agrees).toBe(false);
  });

  it('rejects per-monitor content that restarts across the gap', () => {
    const gap = 200;
    // A per-monitor ramp is the classic duplication signature: each monitor runs 0..1, so the
    // value plunges from 1 back to 0 across the gap — far more than it changes over the same
    // distance inside a viewport.
    const perMonitorRamp: SceneSampler = (_view, u) => u;
    expect(checkGapContinuity(adjacentHorizontal({ gap }), perMonitorRamp, gap).agrees).toBe(false);
  });

  it('documented limitation: a high-frequency per-monitor field can slip past the gap check', () => {
    // `perMonitorField` oscillates so fast that its variation *inside* one viewport over the gap
    // distance exceeds the jump across the gap, so the continuity heuristic accepts it. Gap
    // continuity is a smoothness check, not a duplication detector — duplication is caught by
    // checkBoundaryAgreement on a touching pair, which every migration also runs.
    const gap = 200;
    expect(checkGapContinuity(adjacentHorizontal({ gap }), perMonitorField, gap).agrees).toBe(true);
    expect(checkBoundaryAgreement(adjacentHorizontal(), perMonitorField).agrees).toBe(false);
  });
});
