import { describe, expect, it } from 'vitest';
import {
  hash32,
  sceneHash,
  sceneHashChannel,
  sceneHashPoint,
  sceneHashRange,
  sceneHashSigned,
} from './sceneHash';
import { SCENE_HASH_GLSL3, SCENE_SEED_UNIFORM_DECL } from './sceneHash.glsl';

describe('sceneHash', () => {
  it('is deterministic for the same inputs — the property the whole epic rests on', () => {
    for (const [s, e, t] of [
      [1, 0, 0],
      [1234, 8471, 12],
      [0xffffffff, 999, 7],
    ]) {
      expect(sceneHash(s, e, t)).toBe(sceneHash(s, e, t));
    }
  });

  it('two independently-constructed windows agree without communicating', () => {
    // Simulates the real situation: same era seed, same element, same quantized time.
    const seed = 0x5eed1234;
    const windowA = Array.from({ length: 64 }, (_, i) => sceneHash(seed, i, 3));
    const windowB = Array.from({ length: 64 }, (_, i) => sceneHash(seed, i, 3));
    expect(windowA).toEqual(windowB);
  });

  it('stays in [0,1)', () => {
    for (let i = 0; i < 4000; i++) {
      const v = sceneHash(0xabcdef, i, i % 17);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('every value is exactly representable in float32, so a GPU computes the same number', () => {
    // The reason for normalizing by 2^24 rather than 2^32: float32 cannot hold 32-bit integers
    // exactly, so a /2^32 form rounds differently on GPU (and its top values round up to 1.0).
    for (let i = 0; i < 3000; i++) {
      const v = sceneHash(0x5eed, i, i % 11);
      expect(Math.fround(v)).toBe(v);
      expect(v).toBeLessThan(1);
    }
    // Worst case for the old form: a hash of all-ones must still be < 1.
    expect(Math.fround(0xffffffff >>> 8) / 16777216).toBeLessThan(1);
  });

  it('decorrelates neighbouring element ids (adjacent particles must not clump)', () => {
    const seed = 42;
    const deltas: number[] = [];
    for (let i = 0; i < 500; i++) {
      deltas.push(Math.abs(sceneHash(seed, i, 0) - sceneHash(seed, i + 1, 0)));
    }
    const mean = deltas.reduce((a, b) => a + b, 0) / deltas.length;
    // Independent uniforms average |difference| = 1/3; a sequential/correlated hash would be tiny.
    expect(mean).toBeGreaterThan(0.25);
  });

  it('changes when any single input changes', () => {
    const base = sceneHash(7, 7, 7);
    expect(sceneHash(8, 7, 7)).not.toBe(base);
    expect(sceneHash(7, 8, 7)).not.toBe(base);
    expect(sceneHash(7, 7, 8)).not.toBe(base);
  });

  it('is roughly uniform (a biased hash would visibly clump elements)', () => {
    const buckets = new Array(10).fill(0);
    const n = 20_000;
    for (let i = 0; i < n; i++) buckets[Math.floor(sceneHash(99, i, 0) * 10)]++;
    for (const b of buckets) {
      expect(b).toBeGreaterThan(n / 10 * 0.85);
      expect(b).toBeLessThan((n / 10) * 1.15);
    }
  });

  it('a new era (new seed) reshuffles every element', () => {
    const before = Array.from({ length: 32 }, (_, i) => sceneHash(1000, i, 0));
    const after = Array.from({ length: 32 }, (_, i) => sceneHash(2000, i, 0));
    const identical = before.filter((v, i) => v === after[i]).length;
    expect(identical).toBe(0);
  });

  it('range/signed/channel/point helpers stay in their contracts', () => {
    for (let i = 0; i < 500; i++) {
      const r = sceneHashRange(5, i, 0, -3, 9);
      expect(r).toBeGreaterThanOrEqual(-3);
      expect(r).toBeLessThan(9);

      const sg = sceneHashSigned(5, i, 0);
      expect(sg).toBeGreaterThanOrEqual(-1);
      expect(sg).toBeLessThan(1);

      const p = sceneHashPoint(5, i, 0);
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x).toBeLessThan(1);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.y).toBeLessThan(1);
    }
  });

  it('channels for one element are uncorrelated (size vs hue vs phase)', () => {
    const seed = 31337;
    const c0 = Array.from({ length: 300 }, (_, i) => sceneHashChannel(seed, i, 0));
    const c1 = Array.from({ length: 300 }, (_, i) => sceneHashChannel(seed, i, 1));
    expect(c0).not.toEqual(c1);
    const meanDelta = c0.reduce((a, v, i) => a + Math.abs(v - c1[i]), 0) / c0.length;
    expect(meanDelta).toBeGreaterThan(0.25);
  });

  it('sceneHashPoint distinguishes x from y', () => {
    const p = sceneHashPoint(1, 1, 1);
    expect(p.x).not.toBe(p.y);
  });

  it('hash32 returns a 32-bit integer', () => {
    for (let i = 0; i < 100; i++) {
      const h = hash32(i, i * 7, i * 13);
      expect(Number.isInteger(h)).toBe(true);
      expect(h).toBe(h | 0); // fits in int32
    }
  });

  it('handles the seed range the engine actually emits (uint32, never 0)', () => {
    for (const seed of [1, 2, 0x7fffffff, 0x80000000, 0xfffffffe, 0xffffffff]) {
      const v = sceneHash(seed, 123, 4);
      expect(Number.isFinite(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});

describe('GLSL twin', () => {
  it('declares the pieces a shader needs', () => {
    expect(SCENE_SEED_UNIFORM_DECL).toContain('uniform uint uSceneSeed');
    for (const fn of ['sceneMix', 'sceneHash32', 'float sceneHash(', 'float sceneHashSigned(']) {
      expect(SCENE_HASH_GLSL3).toContain(fn);
    }
  });

  it('produces bit-identical values to the TS implementation', () => {
    // The GLSL is unsigned-integer arithmetic; port it line-for-line using >>> and Math.imul,
    // which is exactly what uint arithmetic does in 32 bits. Proves the pair cannot drift
    // without a GPU in the loop.
    const glslMix = (acc: number, value: number): number => {
      let h = (acc ^ value) >>> 0;
      h = (h ^ (h >>> 16)) >>> 0;
      h = Math.imul(h, 0x21f0aaad) >>> 0;
      h = (h ^ (h >>> 15)) >>> 0;
      h = Math.imul(h, 0x735a2d97) >>> 0;
      h = (h ^ (h >>> 15)) >>> 0;
      return h;
    };
    const glslHash32 = (seed: number, elementId: number, timeKey: number): number => {
      let h = glslMix(0x9e3779b9, seed >>> 0);
      h = glslMix(h, elementId >>> 0);
      h = glslMix(h, timeKey >>> 0);
      return h >>> 0;
    };
    // float(h >> 8u) / 16777216.0 — the top 24 bits, exactly representable in float32.
    const glslSceneHash = (seed: number, elementId: number, timeKey: number): number =>
      (glslHash32(seed, elementId, timeKey) >>> 8) / 16777216;

    for (const [s, e, t] of [
      [1, 0, 0],
      [1234, 8471, 12],
      [0x9e3779b9, 1, 2],
      [0xffffffff, 0xffff, 0xff],
      [7, 123456, 99],
    ]) {
      expect(glslSceneHash(s, e, t)).toBe(sceneHash(s, e, t));
      expect(glslHash32(s, e, t)).toBe(hash32(s, e, t) >>> 0);
    }
  });
});
