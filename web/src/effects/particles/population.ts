// Deterministic particle population (Epic 11, FR5/FR11 — audit R2/R3).
//
// Before Epic 11 every window built its own population from a local RNG, so two monitors
// showed two completely different fields of motes. That was the most visible per-monitor
// divergence in the product: with the unified scene the population is ONE desktop-wide set, so
// the attributes must be a pure function of (scene seed, particle index) — every window derives
// the same particle #8471, and a window that reloads mid-session rejoins the same field.
//
// Kept in its own module (no three.js import) so the determinism is unit-testable without a GPU.
import { sceneHash, sceneHashChannel } from '../shared/sceneHash';

/**
 * One hash channel per attribute component. The channel is folded into the element id inside
 * `sceneHashChannel`, so distinct channels give uncorrelated values for the same particle —
 * which is why size, band affinity and hue jitter don't visibly co-vary.
 *
 * Channels are part of the *visual identity* of a seed: renumbering them reshuffles every
 * particle. Append new ones, never reorder.
 */
export const CHANNEL = {
  posX: 0,
  posY: 1,
  posZ: 2,
  seedX: 3,
  seedY: 4,
  seedZ: 5,
  seedW: 6,
  /** size factor (gamma-shaped: many small, few large) */
  propSize: 7,
  /** band affinity */
  propBand: 8,
  /** palette coord (dominant-blend bias) */
  propPalette: 9,
  /** hue jitter */
  propHue: 10,
} as const;

/**
 * Element id for the scene-wide flow-phase offset (audit R3). Far above any particle index so it
 * can never collide with a per-particle channel, which is folded into the same id space.
 */
export const FLOW_PHASE_ELEMENT_ID = 0x5f10_0000;

/** The three static attribute arrays of the point cloud. */
export interface ParticleAttributes {
  /** count*3 — home position in unit cube [-1,1], scaled by uBounds in the vertex shader. */
  position: Float32Array;
  /** count*4 — drift dir / speed / domain offset / phase. */
  seed: Float32Array;
  /** count*4 — size factor, band affinity, palette coord, hue jitter. */
  props: Float32Array;
}

/**
 * Builds the population for `count` particles from the shared scene seed.
 *
 * Identical output for the same (count, seed) on every window, every process and every reload —
 * that is the whole point. Note the arrays are indexed by particle index alone: a window does NOT
 * build "its" particles, it builds the desktop-wide set and lets clip-space culling drop the ones
 * outside its viewport (see POINTS_VERTEX).
 */
export function buildParticleAttributes(count: number, seed: number): ParticleAttributes {
  const position = new Float32Array(count * 3);
  const sceneSeed = new Float32Array(count * 4);
  const props = new Float32Array(count * 4);

  for (let i = 0; i < count; i++) {
    position[i * 3] = sceneHashChannel(seed, i, CHANNEL.posX) * 2 - 1;
    position[i * 3 + 1] = sceneHashChannel(seed, i, CHANNEL.posY) * 2 - 1;
    position[i * 3 + 2] = sceneHashChannel(seed, i, CHANNEL.posZ) * 2 - 1;

    sceneSeed[i * 4] = sceneHashChannel(seed, i, CHANNEL.seedX);
    sceneSeed[i * 4 + 1] = sceneHashChannel(seed, i, CHANNEL.seedY);
    sceneSeed[i * 4 + 2] = sceneHashChannel(seed, i, CHANNEL.seedZ);
    sceneSeed[i * 4 + 3] = sceneHashChannel(seed, i, CHANNEL.seedW);

    // Same distributions as before the migration, only the source of randomness changed.
    props[i * 4] = 0.45 + 1.15 * Math.pow(sceneHashChannel(seed, i, CHANNEL.propSize), 1.6);
    props[i * 4 + 1] = sceneHashChannel(seed, i, CHANNEL.propBand);
    props[i * 4 + 2] = sceneHashChannel(seed, i, CHANNEL.propPalette);
    props[i * 4 + 3] = sceneHashChannel(seed, i, CHANNEL.propHue);
  }

  return { position, seed: sceneSeed, props };
}

/**
 * Scene-wide starting offset of the swirl phase (audit R3). Was a local random multiple of
 * FLOW_WRAP, i.e. a different swirl in every window; now one value the whole desktop shares.
 */
export function flowPhaseOffset(seed: number, flowWrap: number): number {
  return sceneHash(seed, FLOW_PHASE_ELEMENT_ID, 0) * flowWrap;
}

/**
 * How many particles the desktop-wide population needs.
 *
 * The pre-Epic-11 count filled ONE monitor. Spread unchanged over a 3-monitor desk it would look
 * three times sparser, so the count scales with the desktop's area relative to this window's
 * viewport — but capped (NFR1: per-window vertex work must not grow with desktop size, and every
 * window shades every particle). The cap trades a little sparseness on very wide desks for a hard
 * bound on cost. `1` for a single monitor, so FR4 (identity view renders exactly as before) holds.
 */
export const MAX_AREA_SCALE = 2;

export function populationAreaScale(
  sceneArea: number,
  viewportArea: number,
  maxScale = MAX_AREA_SCALE,
): number {
  if (!(sceneArea > 0) || !(viewportArea > 0)) return 1;
  return Math.min(maxScale, Math.max(1, sceneArea / viewportArea));
}
