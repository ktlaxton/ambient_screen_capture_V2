// The one clock every effect window runs on (Epic 11, FR9 / architecture D2).
//
// Problem: each effect window is its own WebView2 with its own requestAnimationFrame, ticking at
// its own monitor's refresh rate (60 / 144 / 165 Hz on the same desk). Frame *counting* can never
// agree, so any animation driven by local rAF time drifts between monitors — one of the four
// "feels fake" failures this epic exists to remove.
//
// Solution: the engine is the single time authority. Every `frame` payload carries `t` (engine
// monotonic ms) and every `windowConfig` carries the scene era's `epoch`. Scene time is
//
//     sceneTimeMs = (lastPayload.t + elapsedSinceThatPayloadArrived) - epoch
//
// Extrapolating between payloads matters for two reasons: it stays smooth at any refresh rate,
// and it keeps advancing when the engine's idle detection stops emitting frames for a static
// screen — without it, effects would freeze on an unchanging desktop.
//
// This is host infrastructure, so it is the one place allowed to read a wall clock; effect
// modules must never call performance.now()/Date.now() themselves.

/** Injectable for tests; defaults to the same timebase requestAnimationFrame uses. */
export type NowFn = () => number;

const defaultNow: NowFn = () =>
  typeof performance !== 'undefined' ? performance.now() : Date.now();

/**
 * A backwards step larger than this is a genuine restart — a new scene era, or the engine's
 * processing Stopwatch starting over — and is honoured immediately. Anything smaller is transport
 * jitter (a payload arriving later than the previous extrapolation assumed) and is absorbed rather
 * than shown, because effects feed scene time straight into their phase math: a small rewind is a
 * visible snap, whereas holding time still for a frame or two is invisible.
 */
const RESTART_THRESHOLD_MS = 250;

export class SceneClock {
  private epochMs = 0;
  /** Latest engine timestamp, and the local time it landed. Null until the first frame. */
  private lastPayloadT: number | null = null;
  private lastPayloadAt = 0;
  /** Local-time baseline for the no-payload fallback (keeps previews animating). */
  private fallbackOrigin: number | null = null;
  /** Last value handed out — the monotonic floor (see RESTART_THRESHOLD_MS). */
  private lastOutMs = 0;

  constructor(private readonly now: NowFn = defaultNow) {}

  /** True once the engine has supplied at least one frame timestamp. */
  get hasEngineTime(): boolean {
    return this.lastPayloadT !== null;
  }

  /**
   * Adopts the scene era's epoch. Called on every windowConfig; a topology change rebases it so
   * all windows restart scene time together (FR12).
   */
  setEpoch(epochMs: number): void {
    this.epochMs = Number.isFinite(epochMs) ? epochMs : 0;
  }

  /** Feeds an engine frame timestamp (ms, engine monotonic). Ignores non-finite values. */
  onEngineTime(t: number): void {
    if (!Number.isFinite(t)) return;
    this.lastPayloadT = t;
    this.lastPayloadAt = this.now();
  }

  /**
   * Scene time in milliseconds for this instant.
   *
   * @param nowMs optional local timestamp (pass the rAF timestamp — same timebase as `now`).
   *
   * Guarantees:
   *  - **never negative** — a fresh era can carry an epoch slightly ahead of this window's newest
   *    payload, and a pipeline restart resets the engine clock to zero;
   *  - **never steps backwards on jitter** — a payload that lands later than the previous
   *    extrapolation assumed would otherwise rewind time and snap every effect's phase. Small
   *    regressions hold the previous value until the engine catches up; a regression bigger than
   *    {@link RESTART_THRESHOLD_MS} is treated as a deliberate restart and applied at once (a new
   *    era resetting scene state is exactly what FR12 permits).
   *
   * With no engine time yet (gallery preview, dev server, the moment before the first frame) it
   * falls back to local elapsed time from the first call, so effects animate instead of freezing.
   * The first payload then moves time *forward* to engine truth — a forward step, which is why the
   * handover is unobjectionable while a backward one would not be.
   */
  sceneTimeMs(nowMs?: number): number {
    const local = nowMs !== undefined && Number.isFinite(nowMs) ? nowMs : this.now();
    let candidate: number;

    if (this.lastPayloadT === null) {
      if (this.fallbackOrigin === null) this.fallbackOrigin = local;
      candidate = Math.max(0, local - this.fallbackOrigin);
    } else {
      const extrapolated = this.lastPayloadT + Math.max(0, local - this.lastPayloadAt);
      candidate = Math.max(0, extrapolated - this.epochMs);
    }

    if (candidate > this.lastOutMs || candidate + RESTART_THRESHOLD_MS < this.lastOutMs) {
      this.lastOutMs = candidate; // normal advance, or a genuine restart/era change
    }
    return this.lastOutMs; // small regression: hold until the engine catches up
  }

  /** Scene time in seconds — the unit shaders and effect math use. */
  sceneTimeSeconds(nowMs?: number): number {
    return this.sceneTimeMs(nowMs) / 1000;
  }

}

// Note: there is deliberately no reset() — a reloaded effect window constructs a fresh clock, and
// an effect swap must NOT restart scene time (the other windows keep running). Recovery is
// stateless because the next payload re-establishes truth on its own (NFR5).
