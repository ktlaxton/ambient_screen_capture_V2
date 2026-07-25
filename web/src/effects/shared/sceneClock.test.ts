import { describe, expect, it } from 'vitest';
import { SceneClock } from './sceneClock';

/** Controllable clock so extrapolation is testable without real time passing. */
function stub() {
  let now = 1000;
  const clock = new SceneClock(() => now);
  return {
    clock,
    advance(ms: number) {
      now += ms;
    },
    at() {
      return now;
    },
  };
}

describe('SceneClock', () => {
  it('reports engine time minus the era epoch', () => {
    const s = stub();
    s.clock.setEpoch(5000);
    s.clock.onEngineTime(5000);

    expect(s.clock.sceneTimeMs(s.at())).toBe(0);
    expect(s.clock.hasEngineTime).toBe(true);
  });

  it('extrapolates between payloads so motion stays smooth at any refresh rate', () => {
    const s = stub();
    s.clock.setEpoch(0);
    s.clock.onEngineTime(1000); // engine says 1000ms, arriving at local 1000

    s.advance(7); // a 144Hz window renders before the next 60Hz payload
    expect(s.clock.sceneTimeMs(s.at())).toBeCloseTo(1007, 9);

    s.advance(9);
    expect(s.clock.sceneTimeMs(s.at())).toBeCloseTo(1016, 9);
  });

  it('re-converges forward on the engine when the next payload lands', () => {
    const s = stub();
    s.clock.setEpoch(0);
    s.clock.onEngineTime(1000);
    s.advance(10);
    expect(s.clock.sceneTimeMs(s.at())).toBeCloseTo(1010, 9);

    s.clock.onEngineTime(1200); // engine ran further than local extrapolation assumed
    expect(s.clock.sceneTimeMs(s.at())).toBeCloseTo(1200, 9);
  });

  it('absorbs transport jitter instead of rewinding (effects would snap)', () => {
    const s = stub();
    s.clock.setEpoch(0);
    s.clock.onEngineTime(1000);
    s.advance(100); // extrapolation reaches 1100 while the payload is late
    const ahead = s.clock.sceneTimeMs(s.at());
    expect(ahead).toBeCloseTo(1100, 9);

    s.clock.onEngineTime(1050); // authoritative value is BEHIND what we already showed
    // Holds rather than stepping back — a brief plateau is invisible, a rewind is not.
    expect(s.clock.sceneTimeMs(s.at())).toBe(ahead);

    s.advance(60); // once the engine catches up, normal advance resumes
    expect(s.clock.sceneTimeMs(s.at())).toBeGreaterThan(ahead);
  });

  it('is monotonic across a long jittery payload stream', () => {
    const s = stub();
    s.clock.setEpoch(0);
    let engineT = 0;
    let previous = -1;
    // Payloads land early/late by up to 8ms while local time advances steadily.
    for (let i = 0; i < 400; i++) {
      engineT += 16;
      s.clock.onEngineTime(engineT + (i % 5) * 4 - 8);
      s.advance(16);
      const now = s.clock.sceneTimeMs(s.at());
      expect(now).toBeGreaterThanOrEqual(previous);
      previous = now;
    }
  });

  it('keeps advancing when the engine stops sending frames (idle screen)', () => {
    // The engine's idle detection can stop emitting for a static desktop; effects must not freeze.
    const s = stub();
    s.clock.setEpoch(0);
    s.clock.onEngineTime(2000);

    s.advance(5000);
    expect(s.clock.sceneTimeMs(s.at())).toBeCloseTo(7000, 9);
  });

  it('two windows ticking at different rates agree on scene time for the same payload', () => {
    // The whole point of FR9: identical scene time regardless of local refresh rate.
    let now = 0;
    const a = new SceneClock(() => now); // 60Hz window
    const b = new SceneClock(() => now); // 144Hz window
    a.setEpoch(0);
    b.setEpoch(0);

    now = 500;
    a.onEngineTime(10_000);
    b.onEngineTime(10_000);

    for (const localMs of [503, 507, 511, 523]) {
      now = localMs;
      expect(a.sceneTimeMs(localMs)).toBeCloseTo(b.sceneTimeMs(localMs), 9);
    }
  });

  it('never goes negative when the epoch is ahead of the last frame', () => {
    // A new era rebases the epoch to "now"; the previous payload can be slightly older.
    const s = stub();
    s.clock.onEngineTime(4000);
    s.clock.setEpoch(4200);

    expect(s.clock.sceneTimeMs(s.at())).toBe(0);
  });

  it('accepts a genuine restart (engine clock back to zero) rather than holding forever', () => {
    // Disable/enable restarts the processing Stopwatch; a large regression is real, not jitter,
    // so the clock follows it instead of freezing at the old value.
    const s = stub();
    s.clock.setEpoch(0);
    s.clock.onEngineTime(60_000); // pre-restart timestamp
    expect(s.clock.sceneTimeMs(s.at())).toBeCloseTo(60_000, 9);

    s.clock.onEngineTime(5); // post-restart: the clock began again
    expect(s.clock.sceneTimeMs(s.at())).toBeCloseTo(5, 9);
    expect(s.clock.sceneTimeMs(s.at())).toBeGreaterThanOrEqual(0);
  });

  it('accepts a new era rebasing scene time near zero (FR12)', () => {
    const s = stub();
    s.clock.setEpoch(0);
    s.clock.onEngineTime(45_000);
    expect(s.clock.sceneTimeMs(s.at())).toBeCloseTo(45_000, 9);

    s.clock.setEpoch(45_000); // topology change: the era restarts here
    expect(s.clock.sceneTimeMs(s.at())).toBeCloseTo(0, 9);
  });

  it('falls back to local elapsed time before any engine frame (previews, dev server)', () => {
    const s = stub();
    expect(s.clock.hasEngineTime).toBe(false);

    expect(s.clock.sceneTimeMs(s.at())).toBe(0); // first call establishes the baseline
    s.advance(250);
    expect(s.clock.sceneTimeMs(s.at())).toBeCloseTo(250, 9);
  });

  it('switches from the fallback to engine time once a frame arrives', () => {
    const s = stub();
    s.clock.sceneTimeMs(s.at());
    s.advance(100);
    expect(s.clock.sceneTimeMs(s.at())).toBeCloseTo(100, 9);

    s.clock.setEpoch(0);
    s.clock.onEngineTime(30_000);
    expect(s.clock.sceneTimeMs(s.at())).toBeCloseTo(30_000, 9);
  });

  it('exposes seconds for shader use', () => {
    const s = stub();
    s.clock.setEpoch(1000);
    s.clock.onEngineTime(3500);

    expect(s.clock.sceneTimeSeconds(s.at())).toBeCloseTo(2.5, 9);
  });

  it('ignores non-finite inputs instead of poisoning scene time', () => {
    const s = stub();
    s.clock.setEpoch(Number.NaN);
    s.clock.onEngineTime(Number.NaN);
    expect(s.clock.hasEngineTime).toBe(false);

    s.clock.onEngineTime(1000);
    s.clock.setEpoch(Number.POSITIVE_INFINITY);
    expect(Number.isFinite(s.clock.sceneTimeMs(s.at()))).toBe(true);
  });

  it('never goes negative when the epoch lands ahead of the newest payload', () => {
    const s = stub();
    s.clock.onEngineTime(4000);
    s.clock.setEpoch(9000); // era rebased well past this window's latest frame
    expect(s.clock.sceneTimeMs(s.at())).toBe(0);
  });

  it('a reloaded window rejoins its neighbours in sync from the next payload (NFR5)', () => {
    let now = 0;
    const survivor = new SceneClock(() => now);
    survivor.setEpoch(1000);
    survivor.onEngineTime(50_000);

    now = 60; // the reloaded window starts fresh and gets the same config + next frame
    const reloaded = new SceneClock(() => now);
    reloaded.setEpoch(1000);
    survivor.onEngineTime(50_016);
    reloaded.onEngineTime(50_016);

    expect(reloaded.sceneTimeMs(now)).toBeCloseTo(survivor.sceneTimeMs(now), 9);
  });
});
