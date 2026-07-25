// GLSL twin of sceneSpace.ts (Epic 11). Prepend SCENE_SPACE_GLSL to any fragment shader that
// samples the shared desktop-space scene, declare the uniforms via SCENE_UNIFORM_DECLS (three
// injects values from sceneUniformValues()), then sample fields at sceneUvFromLocal(vUv)
// instead of vUv.
//
// THE Y-FLIP AND NORMALIZATION LIVE HERE AND NOWHERE ELSE. An effect that hand-rolls the
// mapping will drift from its neighbours by exactly the amount a reviewer cannot see.
//
// Keep algebraically identical to sceneUvFromLocalUv() in sceneSpace.ts — sceneSpace.test.ts
// guards the pairing.

/** Uniform declarations the chunk needs. Effects add these to their ShaderMaterial uniforms. */
export const SCENE_UNIFORM_DECLS = /* glsl */ `
uniform vec4 uSceneBounds;   // x, y, width, height — virtual-desktop px, Y down
uniform vec4 uSceneViewport; // x, y, width, height — this window's rect inside the scene
`;

/**
 * Scene helpers. Depends on the uniforms above.
 *
 * sceneUvFromLocal(localUv): local render UV (Y up, 0..1 across this canvas) -> scene UV
 *   (Y up, 0..1 across the whole desktop). Identity when viewport == bounds.
 * sceneAspectRatio(): width/height of the WHOLE scene — use it wherever an effect used to
 *   use the canvas aspect, or a desk-wide shape will be squashed per monitor.
 * scenePixelFromLocal(localUv): virtual-desktop pixel (Y down) for CPU-parity math in shaders.
 */
export const SCENE_SPACE_GLSL = /* glsl */ `
vec2 scenePixelFromLocal(vec2 localUv) {
  return uSceneViewport.xy + vec2(localUv.x, 1.0 - localUv.y) * uSceneViewport.zw;
}

vec2 sceneUvFromLocal(vec2 localUv) {
  vec2 px = scenePixelFromLocal(localUv);
  vec2 n = (px - uSceneBounds.xy) / max(uSceneBounds.zw, vec2(1.0));
  return vec2(n.x, 1.0 - n.y);
}

float sceneAspectRatio() {
  return uSceneBounds.z / max(uSceneBounds.w, 1.0);
}
`;

/** Convenience: declarations + helpers, in the order a shader needs them. */
export const SCENE_SPACE_CHUNK = `${SCENE_UNIFORM_DECLS}\n${SCENE_SPACE_GLSL}`;
