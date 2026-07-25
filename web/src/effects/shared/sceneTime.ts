// Scene-time bookkeeping shared by every migrated effect (Epic 11, FR9/FR11).
//
// Effects receive scene time (ms) as render()'s first argument. Two things they all need from it,
// implemented once here so ten effects cannot drift:
//
//  1. `sceneSeconds` — the value shaders want.
//  2. `sceneDelta` — the elapsed *scene* time since the previous render.
//
// Why easing must run on scene delta rather than the local dt the loop reports: a value eased with
// local dt converges at the same rate in wall-clock terms but its per-step trajectory depends on
// this window's frame rate, so two monitors ease through slightly different intermediate values.
// Anything derived from an eased quantity (a flow phase, a warp amplitude) would then differ across
// a bezel. Easing on shared scene delta makes every window walk the same trajectory.

/** Largest scene step an effect will integrate; a hitch or a resumed window must not explode a sim. */
const MAX_STEP_S = 0.1;

export class SceneTimeTracker {
  private lastSeconds: number | null = null;

  /**
   * Scene seconds for this frame, and the clamped scene-time delta since the previous frame.
   *
   * A new era rebases scene time toward zero (FR12), which would otherwise present as a large
   * negative delta; that is reported as `0` and flagged via `eraRestarted` so an effect can reseed
   * anything it caches. The first frame also reports delta `0`.
   */
  step(sceneTimeMs: number): { seconds: number; delta: number; eraRestarted: boolean } {
    const seconds = Number.isFinite(sceneTimeMs) ? sceneTimeMs / 1000 : 0;
    if (this.lastSeconds === null) {
      this.lastSeconds = seconds;
      return { seconds, delta: 0, eraRestarted: false };
    }
    const raw = seconds - this.lastSeconds;
    this.lastSeconds = seconds;
    if (raw < 0) return { seconds, delta: 0, eraRestarted: true };
    return { seconds, delta: Math.min(raw, MAX_STEP_S), eraRestarted: false };
  }
}

/**
 * Functional form for effects that keep their own previous value.
 * @returns the clamped, non-negative scene delta in seconds.
 */
export function sceneDelta(previousSeconds: number | null, seconds: number): number {
  if (previousSeconds === null) return 0;
  const raw = seconds - previousSeconds;
  if (raw < 0) return 0; // era rebase
  return Math.min(raw, MAX_STEP_S);
}
