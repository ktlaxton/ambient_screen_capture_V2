// Boundary-agreement harness (Epic 11, Goal 1 / architecture AC6).
//
// The seam invariant, stated testably: two windows whose monitors touch must compute the SAME
// value for the desktop column (or row) they share. If they do, an aurora ribbon crossing the
// bezel is continuous by construction; if they do not, it kinks — the single most visible failure
// this epic can produce.
//
// Every effect migrated in 11.4-11.6 gets a test built on this: express the effect's
// position-dependent math as a sampler over (view, localU, localV) and let the harness prove the
// shared edge agrees. It is deliberately effect-agnostic and GPU-free — the same reason the
// simulator's headless hook exists.

import { resolveSceneView, type SceneRect, type SceneView } from './sceneSpace';

/** A pair of adjacent viewports inside one scene, plus the edge they share. */
export interface AdjacentPair {
  a: SceneView;
  b: SceneView;
  /** 'horizontal' = side by side (shared vertical edge); 'vertical' = stacked. */
  orientation: 'horizontal' | 'vertical';
}

export interface AdjacentOptions {
  /** Per-monitor size. Defaults to 1920x1080. */
  width?: number;
  height?: number;
  /** Desktop origin of the first monitor. Negative values are normal and worth testing. */
  originX?: number;
  originY?: number;
  /** Physical gap between the two monitors in device px (FR3). 0 = touching. */
  gap?: number;
  seed?: number;
  epoch?: number;
}

function view(bounds: SceneRect, viewport: SceneRect, seed: number, epoch: number): SceneView {
  return resolveSceneView({
    monitorId: 'harness',
    effectId: 'harness',
    monitor: null,
    source: null,
    relation: 'none',
    scene: { bounds, viewport, seed, epoch },
  } as never);
}

/** Two monitors side by side in one scene (optionally with a gap between them). */
export function adjacentHorizontal(options: AdjacentOptions = {}): AdjacentPair {
  const { width = 1920, height = 1080, originX = 0, originY = 0, gap = 0, seed = 1234, epoch = 0 } = options;
  const bounds: SceneRect = { x: originX, y: originY, width: width * 2 + gap, height };
  return {
    a: view(bounds, { x: originX, y: originY, width, height }, seed, epoch),
    b: view(bounds, { x: originX + width + gap, y: originY, width, height }, seed, epoch),
    orientation: 'horizontal',
  };
}

/** Two monitors stacked in one scene (a above b, screen Y growing downward). */
export function adjacentVertical(options: AdjacentOptions = {}): AdjacentPair {
  const { width = 1920, height = 1080, originX = 0, originY = 0, gap = 0, seed = 1234, epoch = 0 } = options;
  const bounds: SceneRect = { x: originX, y: originY, width, height: height * 2 + gap };
  return {
    a: view(bounds, { x: originX, y: originY, width, height }, seed, epoch),
    b: view(bounds, { x: originX, y: originY + height + gap, width, height }, seed, epoch),
    orientation: 'vertical',
  };
}

/** Samples an effect's position-dependent value at a local UV of one viewport. */
export type SceneSampler = (view: SceneView, localU: number, localV: number) => number | number[];

export interface BoundaryCheckResult {
  agrees: boolean;
  /** Largest absolute difference found along the shared edge. */
  maxDelta: number;
  /** Where it occurred, as the position along the shared edge (0..1). */
  worstAt: number;
}

function asArray(v: number | number[]): number[] {
  return Array.isArray(v) ? v : [v];
}

/**
 * Walks the shared edge and compares what each viewport computes for it.
 *
 * With no gap the two viewports describe the *same* desktop line, so the values must match within
 * `tolerance`. With a gap they describe lines `gap` px apart — use {@link checkGapContinuity}
 * instead, which asserts the sampler is continuous rather than identical.
 *
 * @param samples how many points along the edge to compare (default 33, endpoints included).
 */
export function checkBoundaryAgreement(
  pair: AdjacentPair,
  sampler: SceneSampler,
  tolerance = 1e-9,
  samples = 33,
): BoundaryCheckResult {
  let maxDelta = 0;
  let worstAt = 0;

  for (let i = 0; i < samples; i++) {
    const s = samples === 1 ? 0.5 : i / (samples - 1);
    // Horizontal: a's right edge (u=1) meets b's left edge (u=0) at the same v.
    // Vertical: a is ABOVE b in screen space, so in Y-up local UV a's bottom (v=0)
    // meets b's top (v=1) at the same u.
    const va = pair.orientation === 'horizontal' ? sampler(pair.a, 1, s) : sampler(pair.a, s, 0);
    const vb = pair.orientation === 'horizontal' ? sampler(pair.b, 0, s) : sampler(pair.b, s, 1);

    const arrA = asArray(va);
    const arrB = asArray(vb);
    if (arrA.length !== arrB.length) {
      return { agrees: false, maxDelta: Number.POSITIVE_INFINITY, worstAt: s };
    }
    for (let k = 0; k < arrA.length; k++) {
      const d = Math.abs(arrA[k] - arrB[k]);
      if (d > maxDelta) {
        maxDelta = d;
        worstAt = s;
      }
    }
  }

  return { agrees: maxDelta <= tolerance, maxDelta, worstAt };
}

/**
 * Throwing form for use inside tests — reports exactly where a seam would appear.
 * Kept free of any test-framework import so this module stays plain runtime code.
 */
export function expectBoundaryAgreement(
  pair: AdjacentPair,
  sampler: SceneSampler,
  tolerance = 1e-9,
  samples = 33,
): void {
  const r = checkBoundaryAgreement(pair, sampler, tolerance, samples);
  if (!r.agrees) {
    throw new Error(
      `Seam mismatch on the shared ${pair.orientation === 'horizontal' ? 'vertical' : 'horizontal'} edge: ` +
        `max delta ${r.maxDelta.toExponential(3)} at ${(r.worstAt * 100).toFixed(1)}% along the edge ` +
        `(tolerance ${tolerance.toExponential(1)}). The two viewports disagree about the same desktop line.`,
    );
  }
}

/**
 * Gap case (FR3): the two edges are `gap` px apart, so values need not be equal — but the sampler
 * must stay continuous, i.e. the jump across the gap must be no worse than the change over the
 * same distance *inside* one viewport. Catches "content teleports/duplicates across the gap".
 */
export function checkGapContinuity(
  pair: AdjacentPair,
  sampler: SceneSampler,
  gapPx: number,
  slack = 4,
): BoundaryCheckResult {
  const horizontal = pair.orientation === 'horizontal';
  const span = horizontal ? pair.a.viewport.width : pair.a.viewport.height;
  // Local UV step covering the same pixel distance as the gap, inside viewport a.
  const step = Math.min(0.5, gapPx / Math.max(span, 1));

  let maxDelta = 0;
  let worstAt = 0;
  let agrees = true;

  for (let i = 0; i <= 16; i++) {
    const s = i / 16;
    const edgeA = horizontal ? sampler(pair.a, 1, s) : sampler(pair.a, s, 0);
    const edgeB = horizontal ? sampler(pair.b, 0, s) : sampler(pair.b, s, 1);
    const insideA = horizontal ? sampler(pair.a, 1 - step, s) : sampler(pair.a, s, step);

    const across = asArray(edgeA).map((v, k) => Math.abs(v - asArray(edgeB)[k]));
    const internal = asArray(edgeA).map((v, k) => Math.abs(v - asArray(insideA)[k]));

    for (let k = 0; k < across.length; k++) {
      if (across[k] > maxDelta) {
        maxDelta = across[k];
        worstAt = s;
      }
      // Compared point-by-point on purpose: judging a global max jump against a global max
      // internal variation would let one steep spot license a big jump somewhere else.
      if (across[k] > internal[k] * slack + 1e-9) {
        agrees = false;
      }
    }
  }

  return { agrees, maxDelta, worstAt };
}
