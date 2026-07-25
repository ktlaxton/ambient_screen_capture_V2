// Nebula (Story 7.1): domain-warped color clouds torn into filaments by a
// ridged fbm octave, behind a treble-flared starfield. Colors ride the shared
// 256x1 LUT — built from the screen's edge colors (screen mode) or a named
// palette (fixed mode). Bass swells the drift; treble flares the stars.
import * as THREE from 'three';
import type { EffectParams, FramePayload } from '../../shared/bridge';
import type {
  EffectContext,
  EffectInstance,
  EffectModule,
  GlobalRenderSettings,
} from '../types';
import {
  LUT_SIZE,
  STOP_COUNT,
  bakeLut,
  computeStops,
  createPaletteTexture,
  seedStops,
  stopsFromPalette,
} from '../shared/screenLut';
import { readPaletteId } from '../shared/palettes';
import { bandAvg, clamp, easeFactor, readBoolean, readNumber } from '../shared/params';
import { createSceneUniforms, sceneViewOf } from '../shared/sceneSpace';
import { SCENE_SPACE_CHUNK } from '../shared/sceneSpace.glsl';
import { sceneDelta } from '../shared/sceneTime';
import { FRAGMENT_SHADER, VERTEX_SHADER } from './shaders';

/**
 * Drift-phase surge per unit of eased bass (scene-time seconds). Bass used to *accelerate* an
 * integrated clock; the analytic form adds a bounded forward offset instead, so a beat still
 * pushes the clouds along and then relaxes, without the phase depending on history. Sized from
 * the old boost (up to +50% of a 0.05+1.2*speed base) so the swell reads the same.
 */
const DRIFT_SURGE = 0.4;

const DEFAULTS = {
  scale: 1.6,
  drift: 0.3,
  stars: 0.6,
  audioDrive: 0.5,
  screenColors: true,
  palette: 'cool',
} as const;

class NebulaInstance implements EffectInstance {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera();
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.ShaderMaterial;
  private readonly palette: THREE.DataTexture;
  private readonly lutData: Uint8Array;
  private readonly dprCap: number;
  private readonly mirror: boolean;

  private readonly stopsCur = new Float32Array(STOP_COUNT * 3);
  private readonly stopsTarget = new Float32Array(STOP_COUNT * 3);
  private lutDirty = true;

  private bassTarget = 0;
  private bassCur = 0;
  private trebleTarget = 0;
  private trebleCur = 0;

  private scaleTarget: number = DEFAULTS.scale;
  private scaleCur: number = DEFAULTS.scale;
  private driftSpeed: number = DEFAULTS.drift;
  private starsTarget: number = DEFAULTS.stars;
  private starsCur: number = DEFAULTS.stars;
  private audioDrive: number = DEFAULTS.audioDrive;
  private screenColors: boolean = DEFAULTS.screenColors;
  private paletteId: string = DEFAULTS.palette;

  private intensityTarget = 1;
  private intensityCur = 1;
  private brightnessTarget = 1;
  private brightnessCur = 1;

  /** Previous frame's scene seconds — drives shared-clock easing (see sceneTime.ts). */
  private lastSceneSeconds: number | null = null;
  private cssWidth: number;
  private cssHeight: number;

  constructor(ctx: EffectContext) {
    this.dprCap = ctx.preview ? 1 : 1.5;
    // Epic 11 (FR8): one palette for the whole scene. The old per-window mirror flipped the
    // gradient for monitors left of the source, which in a unified scene would render the same
    // field value as two different colors on either side of a bezel — a color seam.
    this.mirror = false;

    seedStops(this.stopsCur);
    this.stopsTarget.set(this.stopsCur);
    this.lutData = new Uint8Array(LUT_SIZE * 4);
    bakeLut(this.stopsCur, this.lutData);
    this.palette = createPaletteTexture(this.lutData);

    this.renderer = new THREE.WebGLRenderer({
      canvas: ctx.canvas,
      antialias: false,
      powerPreference: 'high-performance',
      alpha: false,
      stencil: false,
      depth: false,
    });

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uResolution: { value: new THREE.Vector2(1, 1) },
        uTime: { value: 0 },
        uDrift: { value: 0 },
        uScale: { value: this.scaleCur },
        uStars: { value: this.starsCur },
        uShimmer: { value: 0 },
        uBrightness: { value: this.brightnessCur },
        uPalette: { value: this.palette },
        // Where this window sits in the desktop-wide scene (Epic 11). Fixed for the instance's
        // lifetime: the host recreates the effect when the scene changes.
        ...createSceneUniforms(sceneViewOf(ctx)),
      },
      vertexShader: VERTEX_SHADER,
      fragmentShader: SCENE_SPACE_CHUNK + FRAGMENT_SHADER,
      defines: { OCTAVES: ctx.preview ? 3 : 5 },
      depthTest: false,
      depthWrite: false,
    });

    // Fullscreen triangle: 3 NDC vertices, overshoots and gets clipped.
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3),
    );
    const mesh = new THREE.Mesh(this.geometry, this.material);
    mesh.frustumCulled = false;
    this.scene.add(mesh);

    this.cssWidth = ctx.canvas.clientWidth || ctx.canvas.width || 640;
    this.cssHeight = ctx.canvas.clientHeight || ctx.canvas.height || 360;
    this.resize(this.cssWidth, this.cssHeight);
  }

  onFrame(frame: FramePayload): void {
    if (this.screenColors) {
      computeStops(frame.edges, frame.dominant, this.mirror, this.stopsTarget);
    }
    const bands = frame.audio.bands;
    this.bassTarget = clamp(bandAvg(bands, 0, 0.25) * (0.5 + 0.5 * frame.audio.intensity), 0, 1);
    this.trebleTarget = clamp(bandAvg(bands, 0.75, 1), 0, 1);
  }

  render(timeMs: number, _dtMs: number): void {
    // Epic 11: everything eases on SHARED scene time, not this window's local dt, so two monitors
    // walk identical trajectories and anything derived from an eased value matches at the bezel.
    const sceneSeconds = timeMs / 1000;
    const dt = sceneDelta(this.lastSceneSeconds, sceneSeconds);
    this.lastSceneSeconds = sceneSeconds;

    this.bassCur += (this.bassTarget - this.bassCur) *
      easeFactor(dt, this.bassTarget > this.bassCur ? 0.08 : 0.35);
    this.trebleCur += (this.trebleTarget - this.trebleCur) * easeFactor(dt, 0.12);

    const kParam = easeFactor(dt, 0.15);
    this.scaleCur += (this.scaleTarget - this.scaleCur) * kParam;
    this.starsCur += (this.starsTarget - this.starsCur) * kParam;
    this.intensityCur += (this.intensityTarget - this.intensityCur) * kParam;
    this.brightnessCur += (this.brightnessTarget - this.brightnessCur) * kParam;

    // Palette stop easing; rebake the LUT only while it moves.
    const kStops = easeFactor(dt, 0.5);
    let maxDelta = 0;
    for (let i = 0; i < this.stopsCur.length; i++) {
      const d = (this.stopsTarget[i] - this.stopsCur[i]) * kStops;
      this.stopsCur[i] += d;
      const ad = Math.abs(d);
      if (ad > maxDelta) maxDelta = ad;
    }
    if (maxDelta > 0.0008 || this.lutDirty) {
      bakeLut(this.stopsCur, this.lutData);
      this.palette.needsUpdate = true;
      this.lutDirty = false;
    }

    // Drift phase is ANALYTIC, not integrated (architecture D1 / audit R1). It used to be
    // `driftTime += dt * speed * boost`, whose value depended on the whole history of frames and
    // audio this particular window happened to see — two monitors drifted apart permanently and a
    // reloaded window restarted from zero. Now it is a pure function of shared scene time plus a
    // BOUNDED bass surge, so every window computes the same phase and a reload rejoins exactly.
    // Rate factors use the CONFIG TARGETS, never the eased values. An analytic phase multiplies
    // ABSOLUTE scene time by its rate, so any change in the rate sweeps the phase by
    // (delta-rate x sceneSeconds) — minutes into a session an eased factor settling by 0.1 would
    // fling the field forward by tens of phase units. Targets come from the shared config, so they
    // are identical in every window and a reloaded window computes the same phase immediately.
    const motionRate = 0.15 + 0.85 * this.intensityTarget;
    const baseDrift = sceneSeconds * (0.05 + 1.2 * this.driftSpeed) * motionRate;
    const surge = DRIFT_SURGE * this.bassCur * this.audioDrive * this.intensityCur;

    const u = this.material.uniforms;
    u.uTime.value = sceneSeconds;
    u.uDrift.value = baseDrift + surge;
    u.uScale.value = this.scaleCur;
    u.uStars.value = this.starsCur;
    u.uShimmer.value = clamp(this.trebleCur * 1.6 * this.audioDrive * this.intensityCur, 0, 1);
    u.uBrightness.value = this.brightnessCur;

    if (this.cssWidth > 0 && this.cssHeight > 0) {
      this.renderer.render(this.scene, this.camera);
    }
  }

  setParams(params: EffectParams): void {
    this.scaleTarget = clamp(readNumber(params, 'scale', DEFAULTS.scale), 0.5, 3);
    this.driftSpeed = clamp(readNumber(params, 'drift', DEFAULTS.drift), 0, 1);
    this.starsTarget = clamp(readNumber(params, 'stars', DEFAULTS.stars), 0, 1);
    this.audioDrive = clamp(readNumber(params, 'audioDrive', DEFAULTS.audioDrive), 0, 1);

    const screen = readBoolean(params, 'screenColors', DEFAULTS.screenColors);
    const palette = readPaletteId(params, 'palette', DEFAULTS.palette);
    if (screen !== this.screenColors || palette !== this.paletteId) {
      this.screenColors = screen;
      this.paletteId = palette;
      if (!screen) stopsFromPalette(palette, this.stopsTarget);
    }
  }

  setGlobals(globals: GlobalRenderSettings): void {
    this.intensityTarget = clamp(globals.intensity, 0, 1);
    this.brightnessTarget = clamp(globals.brightness, 0, 1);
  }

  resize(width: number, height: number): void {
    this.cssWidth = width;
    this.cssHeight = height;
    if (width <= 0 || height <= 0) return;
    const dpr = Math.min(
      typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
      this.dprCap,
    );
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height, false);
    (this.material.uniforms.uResolution.value as THREE.Vector2).set(width * dpr, height * dpr);
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.palette.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss(); // release the WebGL context now (gallery churns contexts; Chromium caps ~16)
  }
}

const nebula: EffectModule = {
  id: 'nebula',
  name: 'Nebula',
  description: 'Deep-space color clouds torn into glowing filaments, with stars that flare to the music.',
  params: [
    { key: 'scale', label: 'Scale', type: 'range', min: 0.5, max: 3, step: 0.05, default: DEFAULTS.scale },
    { key: 'drift', label: 'Drift speed', type: 'range', min: 0, max: 1, step: 0.01, default: DEFAULTS.drift },
    { key: 'stars', label: 'Stars', type: 'range', min: 0, max: 1, step: 0.01, default: DEFAULTS.stars },
    { key: 'audioDrive', label: 'Audio drive', type: 'range', min: 0, max: 1, step: 0.01, default: DEFAULTS.audioDrive },
    { key: 'screenColors', label: 'Screen colors', type: 'toggle', default: DEFAULTS.screenColors },
    { key: 'palette', label: 'Palette', type: 'palette', default: DEFAULTS.palette },
  ],
  create: (ctx: EffectContext): EffectInstance => new NebulaInstance(ctx),
};

export default nebula;
