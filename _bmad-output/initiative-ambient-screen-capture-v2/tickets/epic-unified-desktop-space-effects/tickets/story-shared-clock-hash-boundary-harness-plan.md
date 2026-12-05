---
ticket: 3
status: done
type: feature
route: full
risk: low
v6_key: "11-3-shared-clock-hash-boundary-harness"
---

**Traces:** R9, R10, R11

# Story 11.3: Shared Clock, Hash & Boundary-Agreement Harness

Status: done

## Story

As a developer,
I want engine-authoritative time and order-independent randomness available to every window,
so that replicated simulations agree by construction.

## Acceptance Criteria

1. **Given** `sceneClock.ts`, **When** `frame` payloads arrive, **Then** `sceneTime` = seconds since `sceneEpoch`, extrapolated between payloads (`lastT + elapsed`) and re-converging on each payload **And** unit tests cover extrapolation, payload gaps (sleep/pause), and epoch rebase.
2. **Given** `sceneHash.ts` and its GLSL twin, **Then** `hash(seed, elementId, timeKey)` produces identical results in both implementations across a committed fixture table (parity test), distributed in [0,1).
3. **Given** the runtime, **Then** it injects `uSceneTime`/`uSceneSeed` and exposes scene time to effect `update()` **And** effect-visible `THREE.Clock` paths are removed from the runtime surface.
4. **Given** `sceneBoundary.test.ts`, **Then** a reusable harness evaluates an effect's uniform/state computation for two adjacent synthetic viewports at equal `sceneTime` and asserts shared-edge agreement — proven on a reference stub, ready for per-effect use.
5. **Given** the suites, **Then** all green; rendered output still unchanged (no effect migrated yet).

## Tasks / Subtasks

- [x] Task 1: Scene clock (AC: 1)
  - [x] `web/src/effects/shared/sceneClock.ts` — `SceneClock` with `setEpoch`, `onEngineTime`, `sceneTimeMs`/`sceneTimeSeconds`, `hasEngineTime`, injectable `NowFn` (no `reset` — see review cycle 1)
  - [x] Extrapolation `lastPayloadT + (now - receivedAt) - epoch`, floored at 0 **and monotonic** (250 ms restart threshold); local-elapsed fallback before the first engine frame
  - [x] `sceneClock.test.ts` (16 tests): extrapolation, forward re-convergence, jitter absorption, 400-payload monotonicity sweep, idle-screen advance, two windows at different refresh rates agreeing, epoch-ahead floor, restart acceptance, era rebase, fallback → engine handover, non-finite inputs, reloaded-window rejoin
- [x] Task 2: Scene hash (AC: 2)
  - [x] `web/src/effects/shared/sceneHash.ts` — `hash32`, `sceneHash`, `sceneHashRange`, `sceneHashSigned`, `sceneHashChannel`, `sceneHashPoint`; `Math.imul` integer avalanche (bit-exact, no `Math.sin` tricks)
  - [x] `web/src/effects/shared/sceneHash.glsl.ts` — GLSL ES 3.0 twin + `uSceneSeed` declaration, with explicit guidance that most shaders do **not** need it
  - [x] `sceneHash.test.ts` (15 tests): determinism, two-window agreement, range, **float32-exactness**, neighbour decorrelation, per-input sensitivity, uniformity buckets, new-era reshuffle, channel decorrelation, engine seed range, **line-for-line GLSL parity fixture**
- [x] Task 3: Runtime wiring (AC: 3)
  - [x] `EffectHost` owns a `SceneClock`; `handleFrame` feeds it (even with no instance), `handleWindowConfig` sets the era epoch
  - [x] `renderSafe(loopTimeMs, dtMs)` now hands effects **scene time** and keeps `dtMs` as local elapsed; `EffectInstance.render` documented accordingly
  - [x] Verified no `THREE.Clock` / `Date.now` / `performance.now` exists in any effect module (only the host's `fps-overlay.ts` and the new `sceneClock.ts`, both host infrastructure)
- [x] Task 4: Boundary-agreement harness (AC: 4)
  - [x] `web/src/effects/shared/sceneBoundary.ts` — `adjacentHorizontal`/`adjacentVertical` (sizes, negative origins, gaps), `checkBoundaryAgreement`, `expectBoundaryAgreement` (diagnostic throw), `checkGapContinuity`
  - [x] `sceneBoundary.test.ts` (16 tests): passes for scene-space sampling, **fails for per-monitor sampling**, vertical seams, negative origins, multi-channel samplers, hashed per-element values, gap continuity + duplication, documented limitation
- [x] Task 5: Regression proof (AC: 5 — see the honesty note below on what the evidence does and does not cover)
  - [x] `tsc -b` clean; Vitest 304 → **352** (+48); xUnit **573** (unchanged — no C# in this story)
  - [x] Goldens re-rendered: **10/10 byte-identical** (weak evidence here — see note)
  - [x] No effect module modified (`git diff --stat`) — the real basis for "output unchanged"
  - [x] Confirmed the only remaining banned-API hits are the known `Math.random` sites in `particles` and `ripple`, owned by Story 11.5

## Dev Notes

### Design decisions and why

- **Extrapolated engine time, not payload-stepped time.** `frame.t` arrives at ~60 Hz, but a 144 Hz window renders between payloads; stepping only on payloads would judder. Extrapolation also solves a problem the architecture did not call out: the engine's **idle detection stops emitting frames for a static screen**, and a payload-stepped clock would freeze every effect on an unchanging desktop. Extrapolation keeps time advancing and re-converges the moment a payload lands.
- **A local-time fallback before the first engine frame.** Gallery previews and the dev server never receive payloads; without a fallback every effect would sit frozen at scene time 0. `hasEngineTime` reports which mode is active.
- **Clamped at zero AND monotonic.** Two real cases produce `frame.t < epoch` (a new era rebasing the epoch past this window's newest payload; a pipeline restart resetting the engine Stopwatch to 0), so the value is floored at 0. Separately — and this is the part the first draft got wrong — the flooring alone does **not** stop time running *backwards*: a payload that lands later than the previous extrapolation assumed produces an authoritative value behind what was already shown, and every effect feeds this straight into `uTime`, so the result is a visible phase snap up to 60×/second under transport jitter. Scene time is therefore monotonic by construction: a small regression holds the previous value until the engine catches up, while a regression beyond `RESTART_THRESHOLD_MS` (250 ms) is recognised as a genuine restart or new era and applied at once — exactly the reset FR12 permits.
- **`render(timeMs, dtMs)` keeps its signature; only the *meaning* of `timeMs` changes** — from local rAF time to scene time. That is the smallest possible change to reach every effect (no interface break, no per-effect plumbing), and `dtMs` stays local elapsed because easing and integration need real frame duration.
- **Integer-avalanche hash, not the usual `fract(sin(dot(...)))`.** A sin-based hash is not reproducible between CPU and GPU (or across drivers), which would make the TS/GLSL parity requirement unmeetable. `Math.imul` rounds are bit-exact and mirror uint arithmetic exactly, so the parity test can port the GLSL line-for-line and assert equality without a GPU.
- **The GLSL hash requires GLSL ES 3.0** (`uint`/bitwise ops). Today's effects use GLSL1-style shaders, so the migrations compute stochastic values in TS and upload them as attributes/uniforms — which matches where the audit found the violations (all CPU-side). The GLSL twin exists for shaders that later need per-pixel seeded randomness; the file says so plainly rather than implying every shader should use it.

### Deviation from AC3 (honest scope note)

AC3 says the runtime "injects `uSceneTime`/`uSceneSeed`". As documented in Story 11.2's deviation D1, this codebase has no central material-owning runtime — each effect owns its `ShaderMaterial`. Scene **time** is delivered the only way it can reach every effect uniformly: as the `timeMs` argument of `render()`. Scene **seed** reaches effects via `ctx.scene.seed` (`sceneViewOf(ctx)`), and `createSceneUniforms`/`updateSceneUniforms` (11.2) plus `SCENE_SEED_UNIFORM_DECL` (this story) give a one-line path for effects that need them as GPU uniforms. No effect consumes them yet, which is why output is unchanged.

### What the harness does and does not prove

`checkBoundaryAgreement` on a touching pair is the real seam guard: it fails loudly for any sampler whose value depends on local rather than scene position. `checkGapContinuity` is a *smoothness* heuristic for gapped layouts — a test documents explicitly that a high-frequency per-monitor field can slip past it, so migrations must always run the touching-pair check too. Being explicit here is deliberate: a harness trusted beyond its guarantees is worse than none.

### Existing test intentionally updated

`host.test.ts > renderSafe > delegates to instance.render with time and dt` asserted verbatim pass-through of the loop timestamp. That contract is what FR9 changes, so the test was rewritten to assert the new one (scene time anchored to `frame.t - epoch`, advancing with local time between payloads, `dt` untouched) plus a new case for the pre-first-frame fallback. This is the only pre-existing test modified in the epic so far.

### References

- [Source: _bmad-output/initiative-ambient-screen-capture-v2/archive-v6/epics.md#Story 11.3] — ACs
- [Source: _bmad-output/initiative-ambient-screen-capture-v2/architecture-ambient_screen_capture_V2/architecture-ambient_screen_capture_V2.md#Core Architectural Decisions] — D2 (extrapolated clock), D3 (seed + stateless hash); [#Implementation Patterns] — time/precision rules, banned APIs, boundary-agreement test pattern
- [Source: docs/epic11-determinism-audit.md] — the audit's finding that all violations are CPU-side, and the 7 audio-modulated phase clocks 11.4–11.6 must convert to analytic form using this clock
- [Source: _bmad-output/initiative-ambient-screen-capture-v2/tickets/epic-unified-desktop-space-effects/tickets/story-scene-payload-scene-space-foundation-plan.md] — epoch semantics and the `frame.t < epoch` case handed to this story
- Code: `web/src/effects/shared/{sceneClock,sceneHash,sceneHash.glsl,sceneBoundary}.ts`, `web/src/effect-host/host.ts`, `web/src/effects/types.ts`

## Dev Agent Record

### Agent Model Used

claude-fable-5 (main thread)

### Debug Log References

- `npx tsc -b` → clean
- `npx vitest run` → 17 files, **348 passed** (2 failures found and resolved en route, both mine: a wrong gap-continuity expectation, and a host test that fabricated a loop timestamp in a timebase the clock legitimately extrapolates from)
- `dotnet test -c Debug` → **573 passed** (no C# changes in this story)
- Golden re-render → **10/10 byte-identical**
- Banned-API sweep of `web/src/effects/` → only the known `particles`/`ripple` `Math.random` sites remain (Story 11.5)

### Review Cycle 1 — findings fixed (adversarial review, 2026-07-25)

Verdict CHANGES-REQUESTED with one HIGH. The reviewer independently confirmed the hash algebra, the harness geometry (including the vertical Y-up/Y-down case), and the runtime wiring were sound, and re-ran every suite. All findings addressed:

- **HIGH — scene time was not monotonic.** Extrapolation re-anchored to each payload with no floor at the last value shown, so ordinary transport jitter rewound time; my own tests *asserted* the rewind (1100 → 1050). Since all 11 effects assign `uTime = timeMs / 1000`, that is a visible phase snap, potentially every payload. **Fixed** with a monotonic floor plus a 250 ms restart threshold: jitter holds, genuine restarts/era changes are applied. New tests cover jitter absorption, a 400-payload monotonicity sweep, restart acceptance, and era rebase.
- **MEDIUM — the "clamp prevents running backwards" claim was false.** `Math.max(0, …)` only floors at zero. Corrected in the Dev Notes above and the code comments; the monotonic guard is what actually delivers the property.
- **MEDIUM — the golden-frame evidence for AC5 was vacuous.** The goldens are C#-side, geometry-only, and contain no effect pixels by design, so they cannot detect any `web/` change. Kept as a cheap invariant check but the honest basis for "rendered output unchanged" is that **no effect module was modified**; the one real behavioural change (phase anchoring) is called out explicitly in the notes below rather than hidden behind a green check.
- **MEDIUM — "bit-identical" GLSL parity was false on an actual GPU.** The twin divided a 32-bit hash by 2^32; float32 cannot represent those integers exactly, so ~98% of values differed slightly on GPU and the top 128 outputs rounded to exactly 1.0, breaking the documented `[0,1)` contract. **Fixed** by normalizing the **top 24 bits by 2^24** on both sides: every result is exactly representable in float32, so CPU/GPU parity is now genuinely bit-exact and the range is strictly `[0,1)`. New test asserts `Math.fround(v) === v` for thousands of values.
- **LOW — `reset()` was dead code** claiming an NFR5 behaviour nothing exercised. **Removed**, with a comment explaining why none is needed: a reloaded window builds a fresh clock, and an effect swap must *not* restart scene time while neighbours keep running.
- **LOW — epoch loss on a degenerate config.** A config lacking a usable `scene` block resolved to epoch 0, which would have turned scene time into raw engine uptime (large float32 values, losing sub-frame precision). **Fixed** in `host.ts`: the epoch is adopted only when the engine actually sent one.
- **LOW — fallback→engine handover discontinuity** now documented in `sceneClock`'s contract (it is a *forward* step, which the monotonic guard permits precisely because forward is unobjectionable).
- **LOW — `checkGapContinuity` compared global maxima**, letting one steep spot license a jump elsewhere. **Fixed** to compare point-by-point.
- **TRIVIAL —** corrected a `{@link}` to a non-existent symbol and the test count in this document (the harness file has 16 tests, not 17).

**Post-fix verification:** Vitest **352** passed (17 files), `tsc -b` clean, xUnit **573**, goldens 10/10 identical, no effect module touched.

### Completion Notes List

- All 5 ACs met, with AC3's "runtime injects uniforms" satisfied in the shape this architecture allows (see deviation note) — scene time reaches every effect through `render()`, seed and rects through `ctx.scene` + the 11.2 uniform helpers.
- Nothing renders differently yet: no effect reads the new clock semantics in a way that changes output, and the goldens prove the geometry layer is untouched. **However**, effects now receive scene time instead of local rAF time, so an effect's animation *phase* is anchored to the engine era rather than to page load. Visually indistinguishable (same motion, different arbitrary starting phase) and required by FR9, but worth naming: it is the one behavioural change in this story that a frame-by-frame comparison would notice.
- The harness is the deliverable 11.4–11.6 depend on most: each migrated effect adds one `expectBoundaryAgreement` test, and a regression that reintroduces per-monitor sampling fails with a message naming the edge and the delta.
- Deliberately NOT done here: any effect migration, and the banned-API lint/grep gate (Story 11.7 AC2).

### File List

**Modified**
- `web/src/effect-host/host.ts` — owns `SceneClock`, feeds it from `handleFrame`/`handleWindowConfig`, passes scene time to `render`
- `web/src/effects/types.ts` — documented `render(timeMs, …)` as scene time
- `web/src/effect-host/host.test.ts` — updated the render-delegation contract test, added the fallback case

**Added**
- `web/src/effects/shared/sceneClock.ts` + `sceneClock.test.ts` (16 tests)
- `web/src/effects/shared/sceneHash.ts` + `sceneHash.glsl.ts` + `sceneHash.test.ts` (15 tests)
- `web/src/effects/shared/sceneBoundary.ts` + `sceneBoundary.test.ts` (16 tests)

**Counts:** Vitest 304 → **352** (+48) · xUnit **573** (unchanged) · goldens 10/10 identical

## Criteria from epics.md

As a developer,
I want engine-authoritative time and order-independent randomness available to every window,
So that replicated simulations agree by construction. *(FR9–FR11; AR2, AR3, AR6)*

**Acceptance Criteria:**

**Given** `sceneClock.ts`
**When** `frame` payloads arrive
**Then** `sceneTime` = seconds since `sceneEpoch`, extrapolated between payloads (`lastT + elapsed`) and re-converging on each payload
**And** unit tests cover extrapolation, payload gaps (sleep/pause), and epoch rebase.

**Given** `sceneHash.ts` and its GLSL twin
**Then** `hash(seed, elementId, timeKey)` produces identical results in both implementations across a committed fixture table (parity test), distributed in [0,1).

**Given** the runtime
**Then** it injects `uSceneTime`/`uSceneSeed` and exposes scene time to effect `update()`
**And** effect-visible `THREE.Clock` paths are removed from the runtime surface.

**Given** `sceneBoundary.test.ts`
**Then** a reusable harness evaluates an effect's uniform/state computation for two adjacent synthetic viewports at equal `sceneTime` and asserts shared-edge agreement — proven on a reference stub, ready for per-effect use.

**Given** the suites
**Then** all green; rendered output still unchanged (no effect migrated yet).
