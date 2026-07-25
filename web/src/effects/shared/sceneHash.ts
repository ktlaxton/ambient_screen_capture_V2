// Order-independent randomness for the shared scene (Epic 11, FR11 / architecture D3).
//
// Every effect window simulates the same scene independently, so any random value must be a pure
// function of (scene seed, element id, time key) — never drawn from a sequential RNG. Two windows
// evaluating particle #8471 at scene second 12 must agree without exchanging a single message, and
// a window that reloads mid-session must land on exactly the values its neighbours already have.
//
// `Math.random()` is therefore prohibited in effect modules; use these helpers instead.
//
// Implementation: a 32-bit integer avalanche (three xor-shift/multiply rounds, the well-known
// "xxhash-style" finalizer) over the three inputs. All arithmetic is `Math.imul`-based, so it is
// bit-exact and portable — no floating-point drift, no dependence on Math.sin precision (a common
// shader-hash trick that is NOT reproducible between CPU and GPU).

// Normalization uses the TOP 24 bits, not all 32. Reason: a shader computes this in float32,
// where values above 2^24 are not exactly representable — dividing a full 32-bit integer by 2^32
// rounds differently on GPU than on CPU (and the largest values round to exactly 1.0, breaking the
// [0,1) contract). 24 bits divided by 2^24 is exact in float32, so CPU and GPU agree bit-for-bit
// and the result is always strictly below 1. Ample resolution for placement randomness.
const HASH_BITS = 24;
const HASH_SCALE = 1 << HASH_BITS; // 2^24

/** Mixes one 32-bit value into the accumulator. Keep in lockstep with the GLSL twin. */
function mix(acc: number, value: number): number {
  let h = (acc ^ (value | 0)) | 0;
  h = Math.imul(h ^ (h >>> 16), 0x21f0aaad);
  h = Math.imul(h ^ (h >>> 15), 0x735a2d97);
  return (h ^ (h >>> 15)) | 0;
}

/**
 * Raw 32-bit hash of up to three integer inputs. Inputs are truncated to int32; pass integers
 * (element indices, quantized time keys), not floats.
 */
export function hash32(seed: number, elementId = 0, timeKey = 0): number {
  let h = mix(0x9e3779b9, seed);
  h = mix(h, elementId);
  h = mix(h, timeKey);
  return h;
}

/**
 * The workhorse: a stable value in [0, 1) for (seed, elementId, timeKey).
 *
 * `timeKey` is a *quantized* time index (e.g. a beat counter or `floor(sceneTime / period)`), not
 * raw scene time — hashing a continuously varying value would produce noise, not motion.
 */
export function sceneHash(seed: number, elementId = 0, timeKey = 0): number {
  // >>> 8 takes the top 24 bits of the unsigned 32-bit hash (see HASH_BITS).
  return (hash32(seed, elementId, timeKey) >>> 8) / HASH_SCALE;
}

/** Value in [min, max). */
export function sceneHashRange(
  seed: number,
  elementId: number,
  timeKey: number,
  min: number,
  max: number,
): number {
  return min + sceneHash(seed, elementId, timeKey) * (max - min);
}

/** Value in [-1, 1) — for symmetric offsets, drift directions, jitter. */
export function sceneHashSigned(seed: number, elementId = 0, timeKey = 0): number {
  return sceneHash(seed, elementId, timeKey) * 2 - 1;
}

/**
 * `count` independent values for one element — use a distinct `channel` per property so a
 * particle's size, hue and phase are uncorrelated. Cheaper to read than nesting hash calls.
 */
export function sceneHashChannel(
  seed: number,
  elementId: number,
  channel: number,
  timeKey = 0,
): number {
  // Fold the channel into the element id space; keeps the three-input signature stable.
  return sceneHash(seed, Math.imul(elementId, 0x2545f491) ^ channel, timeKey);
}

/** A point in the unit square for one element — the common "place a thing" case. */
export function sceneHashPoint(
  seed: number,
  elementId: number,
  timeKey = 0,
): { x: number; y: number } {
  return {
    x: sceneHashChannel(seed, elementId, 0, timeKey),
    y: sceneHashChannel(seed, elementId, 1, timeKey),
  };
}
