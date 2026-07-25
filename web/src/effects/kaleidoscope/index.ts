// Kaleidoscope (Story 7.1): an N-fold symmetric mandala folded from a
// domain-warped noise field, colored through the shared LUT (screen colors or
// fixed palette). Bass pumps the core glow and spin speed; segments, spin and
// zoom are tunable.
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
 * Spin-phase surge in radians per unit of bass pulse. The old clock multiplied the spin *rate*
 * by (1 + 0.8·pulse), so a beat's contribution depended on the whole history of frames this
 * window happened to see. The analytic form adds a bounded forward offset instead: a beat still
 * kicks the mandala around and then relaxes, but the angle never depends on history — so two
 * monitors agree and a reloaded window rejoins exactly (audit R1 / architecture D1).
 * 0.35 rad ≈ 20°, about what the old rate boost bought over a beat's ~0.5 s bloom.
 */
const SPIN_SURGE = 0.35;

/** Spin is only ever fed to atan/mod, so wrapping keeps float precision good over long eras. */
const TWO_PI = Math.PI * 2;

const DEFAULTS = {
  segments: 6,
  spin: 0.35,
  zoom: 0.4,
  audioDrive: 0.5,
  screenColors: true,
  palette: 'sunset',
} as const;

class KaleidoscopeInstance implements EffectInstance {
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

  private segments: number = DEFAULTS.segments;
  private spinSpeed: number = DEFAULTS.spin;
  private zoomTarget: number = DEFAULTS.zoom;
  private zoomCur: number = DEFAULTS.zoom;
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
    // Epic 11 (FR8): one mandala for the whole scene. The old per-window mirror flipped the LUT
    // for monitors left of the source, which would paint the two halves of the SAME mandala in
    // different colors either side of a bezel — a seam in the one thing this epic must unify.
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
        uSpin: { value: 0 },
        uFlow: { value: 0 },
        uSegments: { value: this.segments },
        uZoom: { value: this.zoomCur },
        uPulse: { value: 0 },
        uBrightness: { value: this.brightnessCur },
        uPalette: { value: this.palette },
        // Where this window sits in the desktop-wide scene (Epic 11). Fixed for the instance's
        // lifetime: the host recreates the effect when the scene changes.
        ...createSceneUniforms(sceneViewOf(ctx)),
      },
      vertexShader: VERTEX_SHADER,
      fragmentShader: SCENE_SPACE_CHUNK + FRAGMENT_SHADER,
      defines: { OCTAVES: ctx.preview ? 3 : 4 },
      depthTest: false,
      depthWrite: false,
    });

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
  }

  render(timeMs: number, _dtMs: number): void {
    // Epic 11: everything eases on SHARED scene time, not this window's local dt, so two monitors
    // walk identical trajectories and anything derived from an eased value matches at the bezel.
    const sceneSeconds = timeMs / 1000;
    const dt = sceneDelta(this.lastSceneSeconds, sceneSeconds);
    this.lastSceneSeconds = sceneSeconds;

    this.bassCur += (this.bassTarget - this.bassCur) *
      easeFactor(dt, this.bassTarget > this.bassCur ? 0.06 : 0.3);

    const kParam = easeFactor(dt, 0.15);
    this.zoomCur += (this.zoomTarget - this.zoomCur) * kParam;
    this.intensityCur += (this.intensityTarget - this.intensityCur) * kParam;
    this.brightnessCur += (this.brightnessTarget - this.brightnessCur) * kParam;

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

    const pulse = clamp(this.bassCur * this.audioDrive * this.intensityCur, 0, 1);
    // Rate factors use the CONFIG TARGETS, never the eased values. An analytic phase multiplies
    // ABSOLUTE scene time by its rate, so any change in the rate sweeps the phase by
    // (delta-rate x sceneSeconds) — minutes into a session an eased factor settling by 0.1 would
    // fling the field forward by tens of phase units. Targets come from the shared config, so they
    // are identical in every window and a reloaded window computes the same phase immediately.
    const motionRate = 0.15 + 0.85 * this.intensityTarget;

    // Both phases are ANALYTIC, not integrated (audit R1). They used to be
    // `spinAngle += dt · rate · (1 + 0.8·pulse)` and `flowTime += dt · rate`, whose values
    // depended on the frames and audio this particular window happened to see: two monitors drifted
    // out of phase permanently — visible here as two mandalas rotated differently — and a reloaded
    // window restarted from zero. Now both are pure functions of shared scene time, so every window
    // computes the same mandala and a reload rejoins exactly.
    const spin = sceneSeconds * (0.02 + 0.5 * this.spinSpeed) * motionRate + SPIN_SURGE * pulse;
    // Flow had no audio term before Epic 11 and keeps none — adding a surge here would change the
    // effect's audio character rather than preserve it. It stays unwrapped because the fbm domain
    // offset it feeds has no period to wrap to; scene time rebases per era, keeping it small.
    const flow = sceneSeconds * (0.2 + 0.6 * this.spinSpeed) * motionRate;

    const u = this.material.uniforms;
    u.uTime.value = sceneSeconds;
    // Wrapped, not clamped: the mandala's rotation is periodic, so mod 2pi is invisible.
    u.uSpin.value = spin - Math.floor(spin / TWO_PI) * TWO_PI;
    u.uFlow.value = flow;
    u.uSegments.value = this.segments;
    u.uZoom.value = this.zoomCur + 0.25 * pulse; // bass pumps the zoom
    u.uPulse.value = pulse;
    u.uBrightness.value = this.brightnessCur;

    if (this.cssWidth > 0 && this.cssHeight > 0) {
      this.renderer.render(this.scene, this.camera);
    }
  }

  setParams(params: EffectParams): void {
    this.segments = Math.round(clamp(readNumber(params, 'segments', DEFAULTS.segments), 3, 12));
    this.spinSpeed = clamp(readNumber(params, 'spin', DEFAULTS.spin), 0, 1);
    this.zoomTarget = clamp(readNumber(params, 'zoom', DEFAULTS.zoom), 0, 1);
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

const kaleidoscope: EffectModule = {
  id: 'kaleidoscope',
  name: 'Kaleidoscope',
  description: 'A spinning mandala of mirrored color that pumps and blooms with the bass.',
  params: [
    { key: 'segments', label: 'Segments', type: 'range', min: 3, max: 12, step: 1, default: DEFAULTS.segments },
    { key: 'spin', label: 'Spin speed', type: 'range', min: 0, max: 1, step: 0.01, default: DEFAULTS.spin },
    { key: 'zoom', label: 'Zoom', type: 'range', min: 0, max: 1, step: 0.01, default: DEFAULTS.zoom },
    { key: 'audioDrive', label: 'Audio drive', type: 'range', min: 0, max: 1, step: 0.01, default: DEFAULTS.audioDrive },
    { key: 'screenColors', label: 'Screen colors', type: 'toggle', default: DEFAULTS.screenColors },
    { key: 'palette', label: 'Palette', type: 'palette', default: DEFAULTS.palette },
  ],
  create: (ctx: EffectContext): EffectInstance => new KaleidoscopeInstance(ctx),
};

export default kaleidoscope;
