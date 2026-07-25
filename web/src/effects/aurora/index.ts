// Aurora (FR6): northern-lights curtains on a fullscreen triangle. The lower
// borders drift via fbm, rays shimmer with treble, bass swells the sway and
// sends a brightness surge traveling along each curtain. Curtain bases take
// their colors from the source monitor's relevant edge (via a zones x 1
// DataTexture, eased CPU-side); the tint param crossfades toward the classic
// teal-green/violet aurora palette. Single pass, no postprocessing.
import * as THREE from 'three';
import type { EffectParams, FramePayload, MonitorRelation, RGB } from '../../shared/bridge';
import type {
  EffectContext,
  EffectInstance,
  EffectModule,
  GlobalRenderSettings,
} from '../types';
import { paletteStops, readPaletteId, samplePalette } from '../shared/palettes';
import { bandAvg, clamp, easeFactor, readBoolean, readNumber } from '../shared/params';
import { createSceneUniforms, sceneViewOf, type SceneUniforms } from '../shared/sceneSpace';
import { SCENE_SPACE_CHUNK } from '../shared/sceneSpace.glsl';
import { sceneDelta } from '../shared/sceneTime';
import { FRAGMENT_SHADER, VERTEX_SHADER } from './shaders';

/**
 * Drift-phase surge per unit of eased bass (scene-time seconds). Bass used to *accelerate* the
 * integrated drift clock; the analytic form adds a bounded forward offset instead, so a beat
 * still shoves the curtains along and then relaxes, without the phase depending on history.
 * Sized from the old boost (up to +90% of a 0.1+0.45*sway base) so the swell reads the same.
 */
const DRIFT_SURGE = 0.4;

/**
 * Travel of the bass surge pulse along a curtain per unit of eased bass. The pulse repeats every
 * 1.0 of phase, so a value below 1 keeps a beat to a partial lap — it glides forward and eases
 * back rather than lapping the curtain, which is how the integrated version read at 0.55/s.
 */
const SURGE_TRAVEL = 0.55;

const DEFAULTS = {
  ribbons: 4,
  sway: 0.5,
  tint: 0.35,
  audioDrive: 0.5,
  screenColors: true,
  palette: 'aurora',
} as const;

/** The source edge whose colors feed the curtain bases, given monitor layout. */
function pickEdge(relation: MonitorRelation, frame: FramePayload): RGB[] {
  switch (relation) {
    case 'right':
      return frame.edges.right;
    case 'left':
      // Reversed so the colors nearest the source land on the adjoining side.
      return [...frame.edges.left].reverse();
    case 'above':
      return frame.edges.top;
    default:
      // 'below' and 'none': aurora bases sit at the bottom -> bottom edge.
      return frame.edges.bottom;
  }
}

/** Seed palette shown until the first engine frame arrives: dim teal -> violet. */
function seedPalette(out: Float32Array, zones: number): void {
  for (let i = 0; i < zones; i++) {
    const t = zones > 1 ? i / (zones - 1) : 0;
    out[i * 3 + 0] = (0.212 + (0.478 - 0.212) * t) * 0.55;
    out[i * 3 + 1] = (0.91 + (0.31 - 0.91) * t) * 0.55;
    out[i * 3 + 2] = (0.627 + (0.847 - 0.627) * t) * 0.55;
  }
}

interface AuroraUniforms extends SceneUniforms {
  uResolution: { value: THREE.Vector2 };
  uTime: { value: number };
  uDrift: { value: number };
  uRibbons: { value: number };
  uSway: { value: number };
  uTint: { value: number };
  uShimmer: { value: number };
  uSurge: { value: number };
  uSurgePhase: { value: number };
  uBrightness: { value: number };
  uEdge: { value: THREE.DataTexture };
  uDominant: { value: THREE.Vector3 };
  [uniform: string]: THREE.IUniform;
}

class AuroraInstance implements EffectInstance {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera();
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.ShaderMaterial;
  private readonly uniforms: AuroraUniforms;
  private readonly dprCap: number;
  private readonly relation: MonitorRelation;

  // Edge palette: eased current + frame targets (rgb packed 0..1) -> DataTexture.
  private zones = 8;
  private edgeCur: Float32Array;
  private edgeTarget: Float32Array;
  private edgeData: Uint8Array;
  private edgeTexture: THREE.DataTexture;
  private edgeDirty = true;

  private readonly dominantCur = new THREE.Vector3(0.2, 0.6, 0.5);
  private readonly dominantTarget = new THREE.Vector3(0.2, 0.6, 0.5);

  // Audio (targets set in onFrame, eased in render).
  private bassTarget = 0;
  private bassCur = 0;
  private trebleTarget = 0;
  private trebleCur = 0;

  // Params (sliders eased so live tweaks don't pop; ribbons is discrete).
  private ribbons: number = DEFAULTS.ribbons;
  private swayTarget: number = DEFAULTS.sway;
  private swayCur: number = DEFAULTS.sway;
  private tintTarget: number = DEFAULTS.tint;
  private tintCur: number = DEFAULTS.tint;
  private audioDrive: number = DEFAULTS.audioDrive;

  // Color source (Story 7.2): live screen edge colors vs a named fixed palette.
  private screenColors: boolean = DEFAULTS.screenColors;
  private paletteId: string = DEFAULTS.palette;

  // Globals.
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
    // Epic 11 (FR8): one palette for the whole scene. Picking the source edge per window (and
    // reversing it for monitors left of the source) would give the same scene column two
    // different curtain colors on either side of a bezel — a color seam. The curtain bases sit
    // at the bottom of the scene, so the scene-wide choice is the bottom edge, i.e. 'none'.
    this.relation = 'none';

    this.edgeCur = new Float32Array(this.zones * 3);
    this.edgeTarget = new Float32Array(this.zones * 3);
    seedPalette(this.edgeCur, this.zones);
    this.edgeTarget.set(this.edgeCur);
    this.edgeData = new Uint8Array(this.zones * 4);
    this.edgeTexture = this.createEdgeTexture();

    this.renderer = new THREE.WebGLRenderer({
      canvas: ctx.canvas,
      antialias: false,
      powerPreference: 'high-performance',
      alpha: false,
      stencil: false,
      depth: false,
    });

    this.uniforms = {
      uResolution: { value: new THREE.Vector2(1, 1) },
      uTime: { value: 0 },
      uDrift: { value: 0 },
      uRibbons: { value: this.ribbons },
      uSway: { value: this.swayCur },
      uTint: { value: this.tintCur },
      uShimmer: { value: 0 },
      uSurge: { value: 0 },
      uSurgePhase: { value: 0 },
      uBrightness: { value: this.brightnessCur },
      uEdge: { value: this.edgeTexture },
      uDominant: { value: this.dominantCur },
      // Where this window sits in the desktop-wide scene (Epic 11). Fixed for the instance's
      // lifetime: the host recreates the effect when the scene changes.
      ...createSceneUniforms(sceneViewOf(ctx)),
    };

    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: VERTEX_SHADER,
      fragmentShader: SCENE_SPACE_CHUNK + FRAGMENT_SHADER,
      defines: ctx.preview ? { PATH_OCTAVES: 2, DETAIL: 0 } : { PATH_OCTAVES: 4, DETAIL: 1 },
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
    mesh.frustumCulled = false; // no valid bounds in world space
    this.scene.add(mesh);

    this.cssWidth = ctx.canvas.clientWidth || ctx.canvas.width || 640;
    this.cssHeight = ctx.canvas.clientHeight || ctx.canvas.height || 360;
    this.resize(this.cssWidth, this.cssHeight);
  }

  private createEdgeTexture(): THREE.DataTexture {
    const tex = new THREE.DataTexture(
      this.edgeData,
      this.zones,
      1,
      THREE.RGBAFormat,
      THREE.UnsignedByteType,
    );
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearFilter;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.needsUpdate = true;
    return tex;
  }

  /** Zone count changed (engine setting): rebuild buffers + texture, snapping. */
  private rebuildEdge(zones: number): void {
    this.zones = zones;
    this.edgeCur = new Float32Array(zones * 3);
    this.edgeTarget = new Float32Array(zones * 3);
    this.edgeData = new Uint8Array(zones * 4);
    this.edgeTexture.dispose();
    this.edgeTexture = this.createEdgeTexture();
    this.uniforms.uEdge.value = this.edgeTexture;
  }

  /** Fixed-palette mode: curtain bases + dominant come from the named palette. */
  private refreshFixedTargets(): void {
    paletteStops(this.paletteId, this.zones, this.edgeTarget);
    const [r, g, b] = samplePalette(this.paletteId, 0.55);
    this.dominantTarget.set(r, g, b);
  }

  onFrame(frame: FramePayload): void {
    const edge = pickEdge(this.relation, frame);
    if (edge.length > 0 && edge.length !== this.zones) {
      this.rebuildEdge(edge.length);
      if (this.screenColors) {
        for (let i = 0; i < edge.length; i++) {
          this.edgeCur[i * 3 + 0] = edge[i][0] / 255;
          this.edgeCur[i * 3 + 1] = edge[i][1] / 255;
          this.edgeCur[i * 3 + 2] = edge[i][2] / 255;
        }
      } else {
        this.refreshFixedTargets();
        this.edgeCur.set(this.edgeTarget);
      }
      this.edgeDirty = true;
    }
    if (this.screenColors) {
      for (let i = 0; i < Math.min(edge.length, this.zones); i++) {
        this.edgeTarget[i * 3 + 0] = edge[i][0] / 255;
        this.edgeTarget[i * 3 + 1] = edge[i][1] / 255;
        this.edgeTarget[i * 3 + 2] = edge[i][2] / 255;
      }
      this.dominantTarget.set(
        frame.dominant[0] / 255,
        frame.dominant[1] / 255,
        frame.dominant[2] / 255,
      );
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

    // Audio easing: fast attack so beats land, slower release so surges bloom.
    this.bassCur += (this.bassTarget - this.bassCur) *
      easeFactor(dt, this.bassTarget > this.bassCur ? 0.06 : 0.3);
    this.trebleCur += (this.trebleTarget - this.trebleCur) * easeFactor(dt, 0.12);

    // Param + global easing.
    const kParam = easeFactor(dt, 0.15);
    this.swayCur += (this.swayTarget - this.swayCur) * kParam;
    this.tintCur += (this.tintTarget - this.tintCur) * kParam;
    this.intensityCur += (this.intensityTarget - this.intensityCur) * kParam;
    this.brightnessCur += (this.brightnessTarget - this.brightnessCur) * kParam;

    // Edge palette + dominant easing; re-upload the texture only when it moved.
    const kEdge = easeFactor(dt, 0.35);
    let maxDelta = 0;
    for (let i = 0; i < this.edgeCur.length; i++) {
      const d = (this.edgeTarget[i] - this.edgeCur[i]) * kEdge;
      this.edgeCur[i] += d;
      const ad = Math.abs(d);
      if (ad > maxDelta) maxDelta = ad;
    }
    if (maxDelta > 0.0012 || this.edgeDirty) {
      for (let i = 0; i < this.zones; i++) {
        this.edgeData[i * 4 + 0] = Math.round(clamp(this.edgeCur[i * 3 + 0], 0, 1) * 255);
        this.edgeData[i * 4 + 1] = Math.round(clamp(this.edgeCur[i * 3 + 1], 0, 1) * 255);
        this.edgeData[i * 4 + 2] = Math.round(clamp(this.edgeCur[i * 3 + 2], 0, 1) * 255);
        this.edgeData[i * 4 + 3] = 255;
      }
      this.edgeTexture.needsUpdate = true;
      this.edgeDirty = false;
    }
    this.dominantCur.lerp(this.dominantTarget, kEdge);

    // Motion phases are ANALYTIC, not integrated (architecture D1 / audit R1). They used to be
    // `drift += dt * speed * bassBoost` and `surgePhase += dt * (base + k * bass)`, whose values
    // depended on the whole history of frames and audio this particular window happened to see —
    // two monitors drifted apart permanently and a reloaded window restarted from zero. Now both
    // are pure functions of shared scene time plus a BOUNDED bass surge, so every window computes
    // the same phase and a reload rejoins exactly.
    const drive = this.audioDrive;
    // Rate factors use the CONFIG TARGETS, never the eased values. An analytic phase multiplies
    // ABSOLUTE scene time by its rate, so any change in the rate sweeps the phase by
    // (delta-rate x sceneSeconds) — minutes into a session an eased factor settling by 0.1 would
    // fling the field forward by tens of phase units. Targets come from the shared config, so they
    // are identical in every window and a reloaded window computes the same phase immediately.
    const motionRate = 0.15 + 0.85 * this.intensityTarget;
    const drift = sceneSeconds * (0.1 + 0.45 * this.swayTarget) * motionRate +
      DRIFT_SURGE * this.bassCur * drive;
    const surgePhase = sceneSeconds * 0.03 +
      SURGE_TRAVEL * this.bassCur * drive * this.intensityCur;

    this.uniforms.uTime.value = sceneSeconds;
    this.uniforms.uDrift.value = drift;
    this.uniforms.uRibbons.value = this.ribbons;
    this.uniforms.uSway.value = clamp(
      this.swayCur * (0.35 + 0.65 * this.intensityCur) * (1 + 1.1 * this.bassCur * drive),
      0,
      1.6,
    );
    this.uniforms.uTint.value = this.tintCur;
    this.uniforms.uShimmer.value = clamp(this.trebleCur * 1.8 * drive * this.intensityCur, 0, 1);
    this.uniforms.uSurge.value = clamp(
      this.bassCur * drive * (0.3 + 0.7 * this.intensityCur) * 1.4,
      0,
      1,
    );
    this.uniforms.uSurgePhase.value = surgePhase;
    this.uniforms.uBrightness.value = this.brightnessCur;

    if (this.cssWidth > 0 && this.cssHeight > 0) {
      this.renderer.render(this.scene, this.camera);
    }
  }

  setParams(params: EffectParams): void {
    this.ribbons = Math.round(clamp(readNumber(params, 'ribbons', DEFAULTS.ribbons), 2, 6));
    this.swayTarget = clamp(readNumber(params, 'sway', DEFAULTS.sway), 0, 1);
    this.tintTarget = clamp(readNumber(params, 'tint', DEFAULTS.tint), 0, 1);
    this.audioDrive = clamp(readNumber(params, 'audioDrive', DEFAULTS.audioDrive), 0, 1);

    const screen = readBoolean(params, 'screenColors', DEFAULTS.screenColors);
    const palette = readPaletteId(params, 'palette', DEFAULTS.palette);
    if (screen !== this.screenColors || palette !== this.paletteId) {
      this.screenColors = screen;
      this.paletteId = palette;
      if (!screen) this.refreshFixedTargets();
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
    this.uniforms.uResolution.value.set(width * dpr, height * dpr);
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.edgeTexture.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss(); // release the WebGL context now (gallery churns contexts; Chromium caps ~16)
  }
}

const aurora: EffectModule = {
  id: 'aurora',
  name: 'Aurora',
  description:
    'Northern-lights ribbons that ripple with bass and take their colors from the screen edges.',
  params: [
    { key: 'ribbons', label: 'Ribbons', type: 'range', min: 2, max: 6, step: 1, default: DEFAULTS.ribbons },
    { key: 'sway', label: 'Sway', type: 'range', min: 0, max: 1, step: 0.01, default: DEFAULTS.sway },
    { key: 'tint', label: 'Aurora tint', type: 'range', min: 0, max: 1, step: 0.01, default: DEFAULTS.tint },
    { key: 'audioDrive', label: 'Audio drive', type: 'range', min: 0, max: 1, step: 0.01, default: DEFAULTS.audioDrive },
    { key: 'screenColors', label: 'Screen colors', type: 'toggle', default: DEFAULTS.screenColors },
    { key: 'palette', label: 'Palette', type: 'palette', default: DEFAULTS.palette },
  ],
  create: (ctx: EffectContext): EffectInstance => new AuroraInstance(ctx),
};

export default aurora;
