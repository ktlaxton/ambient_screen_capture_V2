// GLSL twin of sceneHash.ts (Epic 11, D3).
//
// WHEN YOU NEED THIS — and when you do not:
//
// Most shaders do NOT need a seeded hash. Procedural noise sampled at *scene* coordinates is
// already consistent across windows: same input position, same GPU, same output. Migrating a
// shader to `sceneUvFromLocal()` is usually the whole job.
//
// Reach for this only when a shader must reproduce a value that the CPU side also computes for the
// same element, or when a per-element random must be stable across an effect restart.
//
// REQUIRES GLSL ES 3.0 (`glslVersion: THREE.GLSL3` on the ShaderMaterial) — the integer
// avalanche needs `uint` and bitwise operators, which GLSL ES 1.00 does not have. If an effect is
// still on GLSL1 syntax, compute the value in TS with sceneHash.ts and upload it as a uniform or
// attribute (which is what the migrated effects do).
//
// Keep the mix rounds identical to sceneHash.ts — sceneHash.test.ts ports this algebra back into
// TS and asserts the two agree bit-for-bit.

export const SCENE_HASH_GLSL3 = /* glsl */ `
uint sceneMix(uint acc, uint value) {
  uint h = acc ^ value;
  h ^= h >> 16u; h *= 0x21f0aaadu;
  h ^= h >> 15u; h *= 0x735a2d97u;
  h ^= h >> 15u;
  return h;
}

uint sceneHash32(uint seed, uint elementId, uint timeKey) {
  uint h = sceneMix(0x9e3779b9u, seed);
  h = sceneMix(h, elementId);
  h = sceneMix(h, timeKey);
  return h;
}

/** [0,1), matching sceneHash() in sceneHash.ts.
 *  Top 24 bits / 2^24: exactly representable in float32, so this agrees with the CPU
 *  bit-for-bit and can never round up to 1.0 (which a /2^32 form does for large hashes). */
float sceneHash(uint seed, uint elementId, uint timeKey) {
  return float(sceneHash32(seed, elementId, timeKey) >> 8u) / 16777216.0;
}

/** [-1,1), matching sceneHashSigned(). */
float sceneHashSigned(uint seed, uint elementId, uint timeKey) {
  return sceneHash(seed, elementId, timeKey) * 2.0 - 1.0;
}
`;

/** Uniform declaration for the era seed, when a shader hashes on its own. */
export const SCENE_SEED_UNIFORM_DECL = /* glsl */ `
uniform uint uSceneSeed;
`;
