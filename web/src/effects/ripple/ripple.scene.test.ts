// Epic 11 seam + determinism test for Ripple. Ripple is the hardest determinism case in the
// epic: a ring is a discrete event, so two windows do not merely have to agree on a continuous
// field, they have to agree on WHICH beats produced rings, WHERE those rings landed and WHEN.
//
// Four things are covered:
//   1. the shader consumes SCENE space (string-level guard against a regression to vUv);
//   2. the ring field agrees at a shared bezel, and a ring straddling one is symmetric;
//   3. no Math.random() survives in the module;
//   4. two instances with different viewports and DIFFERENT RENDER CADENCES, fed the same payload
//      sequence, produce identical ring sets (the R5 guarantee).
import { describe, expect, it, vi } from 'vitest';
// Source text of the module, for the "no banned API" guard (audit R4 / sceneHash.ts contract).
import RIPPLE_SOURCE from './index.ts?raw';
import { FRAGMENT_SHADER } from './shaders';
import {
  adjacentHorizontal,
  adjacentVertical,
  checkBoundaryAgreement,
  expectBoundaryAgreement,
  type SceneSampler,
} from '../shared/sceneBoundary';
import { sceneAspect, sceneUvFromLocalUv, type SceneView } from '../shared/sceneSpace';
import { sceneHash } from '../shared/sceneHash';
import type { FramePayload, RGB, ScenePayload } from '../../shared/bridge';
import type { RippleRingState } from './index';

// ---------------------------------------------------------------------------------------------
// Scene-space geometry (GPU-free, mirrors the shader)
// ---------------------------------------------------------------------------------------------

/**
 * Mirrors the fragment shader's field-position math:
 *   vec2 sUv = sceneUvFromLocal(vUv);
 *   vec2 p = (sUv - 0.5) * vec2(sceneAspectRatio(), 1.0);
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

/** Distance from a ring centre, i.e. the `d` the crest envelope is built from. */
function ringDistance(center: [number, number]): SceneSampler {
  return (view, u, v) => {
    const [x, y] = fieldPosition(view, u, v) as number[];
    return Math.hypot(x - center[0], y - center[1]);
  };
}

// ---------------------------------------------------------------------------------------------
// Instance harness (three mocked out, same approach as effects/smoke.test.ts)
// ---------------------------------------------------------------------------------------------

vi.mock('three', () => {
  class Vec {
    x = 0; y = 0; z = 0; w = 0;
    constructor(x = 0, y = 0, z = 0, w = 0) { this.x = x; this.y = y; this.z = z; this.w = w; }
    set(x = 0, y = 0, z = 0, w = 0) { this.x = x; this.y = y; this.z = z; this.w = w; return this; }
  }
  class DataTexture {
    needsUpdate = false;
    magFilter = 0; minFilter = 0; wrapS = 0; wrapT = 0; generateMipmaps = false;
    constructor(public data?: unknown) {}
    dispose() {}
  }
  class BufferAttribute { constructor(public array?: unknown, public itemSize?: number) {} }
  class BufferGeometry { setAttribute() { return this; } dispose() {} }
  class ShaderMaterial {
    uniforms: Record<string, { value: unknown }>;
    constructor(opts: { uniforms?: Record<string, { value: unknown }> } = {}) {
      this.uniforms = opts.uniforms ?? {};
    }
    dispose() {}
  }
  class Object3D { frustumCulled = true; add() { return this; } }
  class Mesh extends Object3D { constructor(public geometry?: unknown, public material?: unknown) { super(); } }
  class WebGLRenderer {
    constructor(public opts?: unknown) {}
    setPixelRatio() {} setSize() {} render() {} dispose() {} forceContextLoss() {}
  }
  return {
    Vector2: Vec, Vector4: Vec,
    DataTexture, BufferAttribute, BufferGeometry, ShaderMaterial,
    Mesh, Scene: Object3D, OrthographicCamera: Object3D, WebGLRenderer,
    RGBAFormat: 1023, UnsignedByteType: 1009, LinearFilter: 1006, ClampToEdgeWrapping: 1001,
  };
});

// Imported AFTER the three mock so the module picks up the stubs (type-only imports are erased,
// so importing RippleRingState statically cannot defeat the mock ordering).
const ripple = (await import('./index')).default;

/** The narrow test-only accessor RippleInstance exposes (documented as such in index.ts). */
interface RingProbe {
  ringStates(): readonly RippleRingState[];
}

const SEED = 987654;
const EPOCH_MS = 50_000; // non-zero on purpose: scene time is (frame.t - epoch)

function scenePayload(view: SceneView): ScenePayload {
  return { bounds: view.bounds, viewport: view.viewport, seed: SEED, epoch: EPOCH_MS };
}

function makeInstance(view: SceneView) {
  const canvas = document.createElement('canvas');
  canvas.width = view.viewport.width;
  canvas.height = view.viewport.height;
  const instance = ripple.create({
    canvas,
    preview: false, // preview mode deliberately uses the render clock; the real path uses payloads
    windowConfig: {
      monitorId: 'harness',
      effectId: 'ripple',
      monitor: null,
      source: null,
      relation: 'left', // would have flipped the palette pre-FR8; must no longer matter
      scene: scenePayload(view),
    },
  });
  instance.setGlobals({ intensity: 1, brightness: 1 });
  return instance;
}

function edge(n: number): RGB[] {
  return Array.from({ length: n }, (_, i) => [40 + i * 10, 80, 200 - i * 12] as RGB);
}

/** A payload on the scene clock: `sceneMs` scene-milliseconds after the era began. */
function frameAt(sceneMs: number, bass: number): FramePayload {
  return {
    t: EPOCH_MS + sceneMs,
    edges: { top: edge(8), bottom: edge(8), left: edge(8), right: edge(8) },
    dominant: [120, 80, 200],
    audio: {
      intensity: 0.4 + 0.5 * bass,
      bands: Array.from({ length: 12 }, (_, i) => (i < 3 ? bass : 0.15)),
    },
  };
}

const PAYLOAD_STEP_MS = 16;
const TIMELINE_MS = 2400;

/**
 * Two beat patterns, both on the payload grid (16 ms, i.e. the engine's stream):
 *  - 'kick'  — one loud payload every 500 ms: exercises ordinary spawning;
 *  - 'burst' — loud/quiet alternating every payload, so onsets arrive every 32 ms: FASTER than
 *              MIN_SPAWN_GAP_S, which is the only situation where the refractory gate actually
 *              decides anything. A gate clocked by local dt drops different onsets (and stamps
 *              the survivors at different times) depending on the render cadence — exactly the
 *              R5 bug — so the determinism test must include this pattern to have teeth.
 */
type BeatPattern = 'kick' | 'burst';

function payloadTimeline(pattern: BeatPattern = 'kick'): FramePayload[] {
  const out: FramePayload[] = [];
  for (let ms = 0; ms <= TIMELINE_MS; ms += PAYLOAD_STEP_MS) {
    const loud =
      pattern === 'kick'
        ? ms % 500 < PAYLOAD_STEP_MS && ms > 0
        : (ms / PAYLOAD_STEP_MS) % 2 === 1;
    out.push(frameAt(ms, loud ? 0.95 : 0.08));
  }
  return out;
}

/**
 * Drives an instance through the payload timeline while rendering on its own cadence, then
 * renders both at exactly `TIMELINE_MS` so the two snapshots describe the same instant.
 */
function drive(
  instance: ReturnType<typeof makeInstance>,
  renderStepMs: number,
  pattern: BeatPattern = 'kick',
): void {
  const payloads = payloadTimeline(pattern);
  let nextRender = 0;
  for (const frame of payloads) {
    const sceneMs = frame.t - EPOCH_MS;
    while (nextRender <= sceneMs) {
      instance.render(nextRender, renderStepMs);
      nextRender += renderStepMs;
    }
    instance.onFrame(frame);
  }
  instance.render(TIMELINE_MS, renderStepMs);
}

function probe(instance: unknown): readonly RippleRingState[] {
  return (instance as RingProbe).ringStates();
}

// ---------------------------------------------------------------------------------------------

describe('ripple shader consumes scene space', () => {
  it('samples the field at scene uv, not local uv', () => {
    expect(FRAGMENT_SHADER).toContain('sceneUvFromLocal(vUv)');
    expect(FRAGMENT_SHADER).toContain('(sUv - 0.5)');
  });

  it('uses the whole-scene aspect so rings are round on the desk, not per monitor', () => {
    expect(FRAGMENT_SHADER).toContain('sceneAspectRatio()');
    expect(FRAGMENT_SHADER).not.toMatch(/aspect\s*=\s*uResolution\.x/);
  });

  it('keys the dither on the desktop pixel so it is continuous across a seam', () => {
    expect(FRAGMENT_SHADER).toContain('scenePixelFromLocal(vUv)');
    expect(FRAGMENT_SHADER).not.toContain('hash12(gl_FragCoord.xy');
  });
});

describe('ripple uses no forbidden randomness', () => {
  it('has no Math.random() left in the module (R4: placement is hashed)', () => {
    expect(RIPPLE_SOURCE).not.toContain('Math.random');
    expect(RIPPLE_SOURCE).toContain('sceneHash(');
  });
});

describe('ripple ring field continuity', () => {
  it('agrees at a shared vertical bezel (3-wide desk)', () => {
    expectBoundaryAgreement(adjacentHorizontal(), fieldPosition);
  });

  it('agrees at a shared horizontal bezel (stacked desk)', () => {
    expectBoundaryAgreement(adjacentVertical(), fieldPosition);
  });

  it('agrees on the distance to a ring centre spanning the bezel', () => {
    // Ring parked on the shared edge: both windows must compute the same crest distance for it.
    expectBoundaryAgreement(adjacentHorizontal(), ringDistance([0, 0]));
    expectBoundaryAgreement(
      adjacentHorizontal({ width: 2560, height: 1440, originX: -2560, originY: -240 }),
      ringDistance([0.31, -0.12]),
    );
  });

  it('the pre-migration form fails the same check (proves the test has teeth)', () => {
    expect(checkBoundaryAgreement(adjacentHorizontal(), legacyFieldPosition).agrees).toBe(false);
  });
});

describe('ripple ring geometry is circular in scene space', () => {
  it('a ring centred on a bezel spans both viewports symmetrically', () => {
    const pair = adjacentHorizontal();
    // The bezel is the horizontal midpoint of the scene, i.e. scene uv 0.5 -> p.x = 0.
    const center: [number, number] = [0, 0];
    const dist = ringDistance(center);

    // Mirror pairs: `offset` of the way in from a's right edge vs from b's left edge, same v.
    for (const offset of [0.05, 0.2, 0.5, 0.9]) {
      for (const v of [0.15, 0.5, 0.85]) {
        const left = dist(pair.a, 1 - offset, v) as number;
        const right = dist(pair.b, offset, v) as number;
        expect(right).toBeCloseTo(left, 12);
      }
    }
  });

  it('equal desktop distances give equal ring distances in both axes (not squashed)', () => {
    const pair = adjacentHorizontal(); // 3840x1080 scene -> aspect 3.5555
    const view = pair.a;
    const aspect = sceneAspect(view);
    // Step 108 desktop px right, and 108 desktop px up, from the scene centre.
    const [cx, cy] = fieldPosition(view, 1, 0.5) as number[]; // scene centre (a's right edge)
    const stepPx = 108;
    const dx = (fieldPosition(view, 1 - stepPx / view.viewport.width, 0.5) as number[])[0] - cx;
    const dy = (fieldPosition(view, 1, 0.5 + stepPx / view.viewport.height) as number[])[1] - cy;
    expect(Math.abs(dx)).toBeCloseTo(Math.abs(dy), 12);
    expect(aspect).toBeCloseTo(3840 / 1080, 12);
  });
});

describe('ripple ring set is deterministic across windows (R5)', () => {
  for (const pattern of ['kick', 'burst'] as const) {
    it(`two viewports fed the same "${pattern}" payloads agree despite different render cadences`, () => {
      const pair = adjacentHorizontal({ seed: SEED, epoch: EPOCH_MS });
      const a = makeInstance(pair.a);
      const b = makeInstance(pair.b);

      drive(a, 16, pattern); // ~60 Hz window
      drive(b, 7, pattern);  // ~144 Hz window on the next monitor

      const ringsA = probe(a);
      const ringsB = probe(b);

      expect(ringsA.length).toBeGreaterThan(1); // the timeline really did spawn rings
      expect(ringsB).toEqual(ringsA);

      a.dispose();
      b.dispose();
    });
  }

  it('an instance that renders no frames still tracks the payload stream', () => {
    // Ring state is analytic in (sceneTime - spawnSceneSeconds), so what matters is the payload
    // sequence, not how many frames this window drew — including zero frames until the end.
    const pair = adjacentVertical({ seed: SEED, epoch: EPOCH_MS });
    const early = makeInstance(pair.a);
    const late = makeInstance(pair.a);

    const payloads = payloadTimeline();
    for (const frame of payloads) {
      early.render(frame.t - EPOCH_MS, 16);
      early.onFrame(frame);
      late.onFrame(frame); // never rendered until the very end
    }
    early.render(TIMELINE_MS, 16);
    late.render(TIMELINE_MS, 16);

    expect(probe(late)).toEqual(probe(early));

    early.dispose();
    late.dispose();
  });

  it('a window RELOADED mid-session rejoins its neighbours exactly (NFR5)', () => {
    // The real crash-recovery case, and the one that caught a genuine bug: a reloaded window is a
    // brand-new instance that has seen NONE of the earlier payloads. If ring identity came from a
    // per-instance counter it would restart at 0 and place every ring wrongly, forever. Identity is
    // derived from the shared spawn time instead, so the rings it spawns after joining match.
    const pair = adjacentVertical({ seed: SEED, epoch: EPOCH_MS });
    const survivor = makeInstance(pair.a);
    const payloads = payloadTimeline();
    const joinAt = Math.floor(payloads.length / 2);

    // The survivor sees the whole stream; the reloaded window is created halfway through and only
    // ever sees payloads from that point on.
    let reloaded: ReturnType<typeof makeInstance> | null = null;
    payloads.forEach((frame, i) => {
      const sceneMs = frame.t - EPOCH_MS;
      survivor.render(sceneMs, 16);
      survivor.onFrame(frame);
      if (i === joinAt) reloaded = makeInstance(pair.a);
      if (reloaded !== null && i >= joinAt) {
        reloaded.render(sceneMs, 16);
        reloaded.onFrame(frame);
      }
    });
    survivor.render(TIMELINE_MS, 16);
    reloaded!.render(TIMELINE_MS, 16);

    const after = probe(reloaded!).filter((r) => r.spawnSceneSeconds > 0);
    expect(after.length).toBeGreaterThan(0); // it really did spawn rings after joining

    // Every ring the reloaded window spawned must match the survivor's ring of the same identity.
    const byIndex = new Map(probe(survivor).map((r) => [r.index, r]));
    for (const ring of after) {
      const reference = byIndex.get(ring.index);
      expect(reference, `survivor is missing ring ${ring.index}`).toBeDefined();
      expect(ring.x).toBeCloseTo(reference!.x, 12);
      expect(ring.y).toBeCloseTo(reference!.y, 12);
      expect(ring.spawnSceneSeconds).toBeCloseTo(reference!.spawnSceneSeconds, 12);
    }

    survivor.dispose();
    reloaded!.dispose();
  });

  it('ring centres come from the scene seed and ring index, spread over the whole desk', () => {
    const pair = adjacentHorizontal({ seed: SEED, epoch: EPOCH_MS });
    const a = makeInstance(pair.a);
    drive(a, 16);
    const rings = probe(a);
    const aspect = sceneAspect(pair.a);

    // Centres live in SCENE aspect units, inside the middle 80% of the desk.
    for (const r of rings) {
      expect(Math.abs(r.x)).toBeLessThanOrEqual(aspect * 0.4 + 1e-9);
      expect(Math.abs(r.y)).toBeLessThanOrEqual(0.4 + 1e-9);
      expect(r.radius).toBeGreaterThan(0);
      expect(r.amplitude).toBeGreaterThan(0);
    }
    // Placement must be desk-wide, not silently re-centred per monitor (this window's half covers
    // p.x in [-aspect/2, 0]). Asserted over the hash's whole index range rather than the handful of
    // rings one timeline happens to spawn — otherwise the test depends on which few indices came up.
    const xs: number[] = [];
    for (let index = 0; index < 200; index++) {
      xs.push((sceneHash(SEED, index, 0) - 0.5) * 0.8 * aspect);
    }
    expect(xs.some((x) => x > 0)).toBe(true); // lands on the far monitor
    expect(xs.some((x) => x < 0)).toBe(true); // and on this one
    expect(Math.max(...xs)).toBeGreaterThan(aspect * 0.2); // genuinely spread, not clustered mid-desk

    a.dispose();
  });

  it('spawn times are on the payload clock, not the render clock', () => {
    // Feed payloads with NO renders at all, then render once: rings must already exist with
    // spawn times inside the payload timeline.
    const pair = adjacentHorizontal({ seed: SEED, epoch: EPOCH_MS });
    const a = makeInstance(pair.a);
    for (const frame of payloadTimeline()) a.onFrame(frame);
    a.render(TIMELINE_MS, 16);

    const rings = probe(a);
    expect(rings.length).toBeGreaterThan(0);
    for (const r of rings) {
      expect(r.spawnSceneSeconds).toBeGreaterThan(0);
      expect(r.spawnSceneSeconds).toBeLessThanOrEqual(TIMELINE_MS / 1000);
    }

    a.dispose();
  });
});
