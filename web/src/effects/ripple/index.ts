// Ripple (Story 7.1): water ripples pulsed by audio peaks. A CPU-side onset
// detector (bass rising sharply over its slow average) spawns rings into a
// fixed slot pool; colors map through the shared LUT (screen colors or fixed palette).
//
// Epic 11: the water is ONE desktop-wide surface. Rings are placed in scene space and each
// window draws the part of the scene it covers, so a ring crosses a bezel as a single arc.
// Two properties make that work without any cross-window messaging:
//   * WHERE a ring lands is `sceneHash(seed, ringIndex, channel)` — order-independent (R4);
//   * WHICH beats spawn rings, and WHEN, is a pure function of the shared payload sequence
//     clocked on scene time — never on this window's frame rate (R5);
//   * ring radius/amplitude are analytic functions of `sceneTime - spawnSceneSeconds`, so a
//     window that reloads mid-ring lands on exactly the state its neighbours are already in (R1).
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
import { createSceneUniforms, sceneAspect, sceneViewOf } from '../shared/sceneSpace';
import { SCENE_SPACE_CHUNK } from '../shared/sceneSpace.glsl';
import { sceneHash } from '../shared/sceneHash';
import { sceneDelta } from '../shared/sceneTime';
import { FRAGMENT_SHADER, VERTEX_SHADER } from './shaders';

const DEFAULTS = {
  sensitivity: 0.6,
  speed: 0.5,
  ringWidth: 0.45,
  decay: 0.5,
  screenColors: true,
  palette: 'ocean',
} as const;

const MAX_RIPPLES = 8;
const PREVIEW_RIPPLES = 5;
const MIN_SPAWN_GAP_S = 0.12; // refractory period so one beat = one ring
/** Wavefront radius a ring is born with (aspect units) — was the old `slot.radius = 0.02`. */
const SPAWN_RADIUS = 0.02;
/** Below this amplitude a ring is retired (matches the old per-frame cutoff). */
const MIN_AMPLITUDE = 0.01;
/** Drop points stay inside the middle 80% of the scene, as they did of the window before. */
const PLACEMENT_SPREAD = 0.8;
/** Hash channels for a ring's placement (distinct channels ⇒ uncorrelated x and y). */
const CHANNEL_X = 0;
const CHANNEL_Y = 1;

interface Ripple {
  /** Monotonic ring id: the hash key for its position and the owner of its pool slot. */
  index: number;
  /** Scene seconds the ring was born. All of its state is a function of the age from this. */
  spawnSceneSeconds: number;
  /** Amplitude at birth; the live amplitude decays analytically from it. */
  strength: number;
  /** Centre in scene "aspect units" — the same space the shader's `p` lives in. */
  x: number;
  y: number;
  active: boolean;
}

/**
 * TEST-ONLY (Epic 11 determinism tests): a read-only view of one live ring. Exposed via
 * {@link RippleInstance.ringStates} purely so the seam tests can compare two instances' ring
 * sets without reaching into private fields. Nothing in the application reads it.
 */
export interface RippleRingState {
  readonly index: number;
  readonly x: number;
  readonly y: number;
  readonly spawnSceneSeconds: number;
  readonly strength: number;
  /** Radius/amplitude as of the most recent render (analytic, so recomputable at any time). */
  readonly radius: number;
  readonly amplitude: number;
}

class RippleInstance implements EffectInstance {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera();
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.ShaderMaterial;
  private readonly palette: THREE.DataTexture;
  private readonly lutData: Uint8Array;
  private readonly dprCap: number;
  private readonly mirror: boolean;
  private readonly slots: number;
  private readonly preview: boolean;

  /** Scene placement, fixed for this instance's lifetime (the host recreates it on a change). */
  private readonly seed: number;
  private readonly epochMs: number;
  /** Aspect of the WHOLE desktop — rings must be round on the desk, not on each monitor. */
  private readonly sceneAspectRatio: number;

  private readonly stopsCur = new Float32Array(STOP_COUNT * 3);
  private readonly stopsTarget = new Float32Array(STOP_COUNT * 3);
  private lutDirty = true;

  private readonly ripples: Ripple[];
  private readonly rippleVecs: THREE.Vector4[];

  // Onset detection state (bass vs its slow-moving average), advanced by the payload sequence.
  private bassSlow = 0;
  private prevBass = 0;
  private pendingSpawn = 0;
  /** Scene seconds of the last spawn; -Infinity so the very first beat is never gated. */
  private lastSpawnSceneSeconds = Number.NEGATIVE_INFINITY;
  private lastPayloadSceneSeconds: number | null = null;

  private swellTarget = 0;
  private swellCur = 0;

  private sensitivity: number = DEFAULTS.sensitivity;
  private speed: number = DEFAULTS.speed;
  private ringWidthTarget: number = DEFAULTS.ringWidth;
  private ringWidthCur: number = DEFAULTS.ringWidth;
  private decay: number = DEFAULTS.decay;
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
    this.preview = ctx.preview;
    // Epic 11 (FR8): one water surface for the whole scene. The old per-window mirror flipped the
    // gradient for monitors left of the source, which in a unified scene would paint the same
    // crest two different colors on either side of a bezel — a color seam.
    this.mirror = false;
    this.slots = ctx.preview ? PREVIEW_RIPPLES : MAX_RIPPLES;

    const view = sceneViewOf(ctx);
    this.seed = view.seed;
    this.epochMs = view.epoch;
    this.sceneAspectRatio = sceneAspect(view);

    this.ripples = Array.from({ length: this.slots }, () => ({
      index: -1,
      spawnSceneSeconds: 0,
      strength: 0,
      x: 0,
      y: 0,
      active: false,
    }));
    this.rippleVecs = Array.from({ length: this.slots }, () => new THREE.Vector4(0, 0, 0, 0));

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
        uRipples: { value: this.rippleVecs },
        uRingWidth: { value: this.ringWidthCur },
        uSwell: { value: 0 },
        uBrightness: { value: this.brightnessCur },
        uPalette: { value: this.palette },
        // Where this window sits in the desktop-wide scene (Epic 11).
        ...createSceneUniforms(view),
      },
      vertexShader: VERTEX_SHADER,
      fragmentShader: SCENE_SPACE_CHUNK + FRAGMENT_SHADER,
      defines: { RIPPLES: this.slots },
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

  /**
   * Scene seconds carried by a frame payload — the clock ring spawns are stamped with (R5).
   *
   * `sceneTime = (frame.t - epoch) / 1000` is exactly what the host's SceneClock hands render()
   * (it extrapolates forward from this same pair), so ages computed against it are correct, and
   * every window derives it from the SAME payload and the SAME epoch: the ring set cannot depend
   * on how often a particular window happens to render.
   *
   * Gallery previews are the one exception: they get engine payloads but are rendered from a local
   * rAF timestamp, two unrelated clocks. There is only one preview canvas, so agreement is
   * meaningless there — stamp rings with the render clock instead so the animation stays visible.
   */
  private payloadSceneSeconds(t: number): number {
    if (this.preview) return this.lastSceneSeconds ?? 0;
    if (!Number.isFinite(t)) return this.lastPayloadSceneSeconds ?? 0;
    return (t - this.epochMs) / 1000;
  }

  /** A new scene era rebases scene time (FR12); stale spawn timestamps would gate every beat. */
  private resetEraState(): void {
    this.pendingSpawn = 0;
    this.lastSpawnSceneSeconds = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < this.slots; i++) {
      this.ripples[i].active = false;
      this.rippleVecs[i].set(0, 0, 0, 0);
    }
  }

  onFrame(frame: FramePayload): void {
    if (this.screenColors) {
      computeStops(frame.edges, frame.dominant, this.mirror, this.stopsTarget);
    }
    const bands = frame.audio.bands;
    const bass = clamp(bandAvg(bands, 0, 0.3), 0, 1);
    this.swellTarget = clamp(frame.audio.intensity, 0, 1);

    // R5: onset detection AND the refractory gate live here, driven by the payload sequence and
    // the payload's scene time. Both were previously advanced by render()'s local dt, so a 60 Hz
    // and a 144 Hz window could disagree about which beats produced rings.
    const now = this.payloadSceneSeconds(frame.t);
    if (this.lastPayloadSceneSeconds !== null && now < this.lastPayloadSceneSeconds) {
      this.resetEraState();
    }
    const dt = sceneDelta(this.lastPayloadSceneSeconds, now);
    this.lastPayloadSceneSeconds = now;

    this.bassSlow += (this.prevBass - this.bassSlow) * easeFactor(dt, 0.6);

    // Onset: bass jumping over its slow average by more than the (inverted)
    // sensitivity threshold queues a spawn; the gate below does the actual spawning.
    const jump = bass - Math.max(this.bassSlow, this.prevBass);
    const threshold = 0.3 - 0.25 * this.sensitivity;
    if (jump > threshold) {
      this.pendingSpawn = Math.max(this.pendingSpawn, clamp(jump * 2.5, 0.35, 1));
    }
    this.prevBass = bass;

    // Spawn queued onsets (refractory-gated, scaled by global intensity). The strength uses the
    // intensity TARGET, not the eased value: the eased value depends on when this window last
    // rendered, and a ring's amplitude is fixed at birth, so the difference would be permanent.
    if (this.pendingSpawn > 0 && now - this.lastSpawnSceneSeconds >= MIN_SPAWN_GAP_S) {
      this.spawn(this.pendingSpawn * (0.3 + 0.7 * this.intensityTarget), now);
      this.pendingSpawn = 0;
      this.lastSpawnSceneSeconds = now;
    }
  }

  private spawn(strength: number, spawnSceneSeconds: number): void {
    // Ring identity is derived from the SHARED spawn time, never from a per-instance counter.
    // A counter is session state: a window that reloads mid-session would restart at 0 and draw
    // ring N of the stream at ring 0's position, forever out of step with its neighbours. Bucketing
    // the spawn time by the refractory gap yields an integer that is monotonic (consecutive spawns
    // are at least one gap apart, so their buckets differ), identical in every window, and the same
    // after a reload — which is what makes both the position hash and the slot round-robin agree.
    const index = Math.floor(spawnSceneSeconds / MIN_SPAWN_GAP_S);
    // Round-robin over the pool derived from the ring id, so the slot a ring occupies is as
    // deterministic as the ring itself.
    const slotIdx = index % this.slots;
    const slot = this.ripples[slotIdx];

    // R4: drop point from the shared seed and the ring id, biased toward the middle of the
    // SCENE (not of this window) — the same ring lands on the same desktop pixel everywhere,
    // and a window that never sees the ring simply has nothing to draw.
    const hx = sceneHash(this.seed, index, CHANNEL_X);
    const hy = sceneHash(this.seed, index, CHANNEL_Y);

    slot.index = index;
    slot.spawnSceneSeconds = spawnSceneSeconds;
    slot.strength = strength;
    slot.x = (hx - 0.5) * PLACEMENT_SPREAD * this.sceneAspectRatio;
    slot.y = (hy - 0.5) * PLACEMENT_SPREAD;
    slot.active = true;
    this.rippleVecs[slotIdx].set(slot.x, slot.y, SPAWN_RADIUS, strength);
  }

  /**
   * R1: ring geometry is a closed form of age, not an integral over the frames this window
   * happened to draw. `radius` grows linearly at the param speed and `amplitude` decays
   * exponentially — the exact curves the old per-frame update approximated, so the look is
   * unchanged, but any window (including one that just reloaded) computes the same values.
   */
  private updateRings(sceneSeconds: number): void {
    const expand = (0.12 + 0.55 * this.speed) * (0.25 + 0.75 * this.intensityTarget);
    const decayRate = 0.5 + 2.2 * this.decay;
    const maxRadius = this.sceneAspectRatio * 1.6;

    for (let i = 0; i < this.slots; i++) {
      const r = this.ripples[i];
      const vec = this.rippleVecs[i];
      if (!r.active) {
        vec.w = 0;
        continue;
      }
      const age = sceneSeconds - r.spawnSceneSeconds;
      if (age < 0) {
        // Stamped a hair in the future (payload arrived ahead of this window's clock). Hold it
        // back rather than retiring it — it becomes visible when scene time reaches it.
        vec.w = 0;
        continue;
      }
      const radius = SPAWN_RADIUS + age * expand;
      const amplitude = r.strength * Math.exp(-age * decayRate);
      if (amplitude < MIN_AMPLITUDE || radius > maxRadius) {
        r.active = false;
        vec.w = 0;
        continue;
      }
      vec.set(r.x, r.y, radius, amplitude);
    }
  }

  render(timeMs: number, _dtMs: number): void {
    // Epic 11: everything eases on SHARED scene time, not this window's local dt, so two monitors
    // walk identical trajectories and anything derived from an eased value matches at the bezel.
    const sceneSeconds = timeMs / 1000;
    const dt = sceneDelta(this.lastSceneSeconds, sceneSeconds);
    this.lastSceneSeconds = sceneSeconds;

    this.swellCur += (this.swellTarget - this.swellCur) * easeFactor(dt, 0.35);

    const kParam = easeFactor(dt, 0.15);
    this.ringWidthCur += (this.ringWidthTarget - this.ringWidthCur) * kParam;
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

    this.updateRings(sceneSeconds);

    const u = this.material.uniforms;
    u.uTime.value = sceneSeconds;
    u.uRingWidth.value = this.ringWidthCur;
    u.uSwell.value = clamp(this.swellCur * this.intensityCur, 0, 1);
    u.uBrightness.value = this.brightnessCur;

    if (this.cssWidth > 0 && this.cssHeight > 0) {
      this.renderer.render(this.scene, this.camera);
    }
  }

  /** TEST-ONLY: snapshot of the live rings (see {@link RippleRingState}). */
  ringStates(): readonly RippleRingState[] {
    const out: RippleRingState[] = [];
    for (let i = 0; i < this.slots; i++) {
      const r = this.ripples[i];
      if (!r.active) continue;
      const vec = this.rippleVecs[i];
      out.push({
        index: r.index,
        x: r.x,
        y: r.y,
        spawnSceneSeconds: r.spawnSceneSeconds,
        strength: r.strength,
        radius: vec.z,
        amplitude: vec.w,
      });
    }
    return out.sort((a, b) => a.index - b.index);
  }

  setParams(params: EffectParams): void {
    this.sensitivity = clamp(readNumber(params, 'sensitivity', DEFAULTS.sensitivity), 0, 1);
    this.speed = clamp(readNumber(params, 'speed', DEFAULTS.speed), 0, 1);
    this.ringWidthTarget = clamp(readNumber(params, 'ringWidth', DEFAULTS.ringWidth), 0, 1);
    this.decay = clamp(readNumber(params, 'decay', DEFAULTS.decay), 0, 1);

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

const ripple: EffectModule = {
  id: 'ripple',
  name: 'Ripple',
  description: 'Dark water where every beat drops an expanding ring of screen-colored light.',
  params: [
    { key: 'sensitivity', label: 'Beat sensitivity', type: 'range', min: 0, max: 1, step: 0.01, default: DEFAULTS.sensitivity },
    { key: 'speed', label: 'Ripple speed', type: 'range', min: 0, max: 1, step: 0.01, default: DEFAULTS.speed },
    { key: 'ringWidth', label: 'Ring width', type: 'range', min: 0, max: 1, step: 0.01, default: DEFAULTS.ringWidth },
    { key: 'decay', label: 'Decay', type: 'range', min: 0, max: 1, step: 0.01, default: DEFAULTS.decay },
    { key: 'screenColors', label: 'Screen colors', type: 'toggle', default: DEFAULTS.screenColors },
    { key: 'palette', label: 'Palette', type: 'palette', default: DEFAULTS.palette },
  ],
  create: (ctx: EffectContext): EffectInstance => new RippleInstance(ctx),
};

export default ripple;
