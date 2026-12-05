---
ticket: 4
status: in-review
type: feature
route: full
risk: low
v6_key: "11-4-continuous-field-effects"
---

**Traces:** R2, R3, R5, R8

# Story 11.4: Continuous Field Effects Span the Desk (Plasma, Aurora, Nebula, Rain)

Status: review — **owner visual verification outstanding** (AC1, AC3)

## Story

As a multi-monitor user,
I want plasma clouds, aurora ribbons, nebula filaments, and rain to flow across my whole desk as one scene,
so that adjacent monitors show one continuous phenomenon.

## Acceptance Criteria

1. **Given** any curated simulator scenario, **When** each of the four effects runs, **Then** its field is sampled in scene UV via the shared helpers — features crossing a boundary continue with correct position, scale, and trajectory, and gap-traversing elements occlude (FR3) — **owner-verified in the simulator composite**.
2. **Given** the boundary harness, **Then** each of the four effects has a passing adjacent-viewport agreement test.
3. **Given** a single monitor, **Then** each effect's output is visually indistinguishable from baseline (11.1 golden frames for geometry; **owner spot-check for GPU look**).
4. **Given** the 11.1 audit findings for these effects, **Then** any flagged accumulator/banned API is refactored to analytic or bounded-window form per the determinism rule; screen-palette inputs still come solely from the single source monitor (FR8).
5. **Given** the fps baseline, **Then** none of the four effects drops below its recorded baseline on equivalent hardware/resolution.

## Tasks / Subtasks

- [x] Task 1: Plasma (reference migration — the pattern the other nine follow)
  - [x] Fragment shader prefixed with `SCENE_SPACE_CHUNK`; field sampled at `sceneUvFromLocal(vUv)`; `sceneAspectRatio()` replaces the per-monitor aspect; dither re-keyed to `scenePixelFromLocal(vUv)`
  - [x] `...createSceneUniforms(sceneViewOf(ctx))`; uniforms interface `extends SceneUniforms`
  - [x] Accumulator → analytic: `flowTime += dt·(0.06+1.7·speed)·motion·boost` became `sceneSeconds·(0.06+1.7·speed)·motion + FLOW_SURGE·bass·drive·intensity` (`FLOW_SURGE = 0.55`)
  - [x] All easing on `sceneDelta(...)`; `uTime = sceneSeconds`
  - [x] Per-window palette mirror disabled (FR8)
  - [x] `plasma.scene.test.ts` (7 tests) incl. a negative control proving the pre-migration form fails
- [x] Task 2: Aurora — two accumulators (`drift`, `surgePhase`) → analytic (`DRIFT_SURGE = 0.4`, `SURGE_TRAVEL = 0.55`); curtain path, ray filaments, starfield, sky gradient and edge-palette lookup all in scene uv; relation-aware source-edge selection replaced with a single scene-wide palette (FR8). `aurora.scene.test.ts` (8 tests)
- [x] Task 3: Nebula — `driftTime` → analytic (`DRIFT_SURGE = 0.4`); cloud field + starfield grid in scene uv; mirror disabled. `nebula.scene.test.ts` (7 tests)
- [x] Task 4: Rain — `fallTime` → analytic (`FALL_SURGE = 0.12`); **both axes made desktop-global**: `floor(sUv.x·sceneAspect·cols)` is a desktop column index so a streak straddles a vertical bezel with the same tint and hashed speed, and the fall phase is a desktop row so a drop leaving the bottom of the upper monitor arrives at the top of the lower one in the same column at the same instant. `rain.scene.test.ts` (11 tests, incl. an explicit stacked-bezel continuity case at five x positions)
- [x] Task 5: Verification
  - [x] Boundary tests green for all four (AC2)
  - [x] Golden frames: 10/10 byte-identical (geometry layer)
  - [x] Suites: Vitest 352 → 479 across the epic's remaining stories; `tsc -b` clean; xUnit 573
  - [ ] **AC1 + AC3 owner visual verification in the simulator** — cannot be satisfied without eyes on a GPU
  - [ ] **AC5 fps comparison** — blocked on the Story 11.1 owner fps capture (baseline table is still `(pending)`)

## Dev Notes

### The one design decision worth arguing about

Every one of these four had a **motion accumulator**: a stored phase advanced each frame by `dt × rate`, where the rate itself was modulated by eased audio. That shape is unusable in a replicated scene — its value depends on the entire history of frames *this* window rendered, so two monitors drift apart permanently and a reloaded window restarts from zero.

The analytic replacement is `phase = sceneSeconds × baseRate × motion + SURGE × easedAudio × drive × intensity`. It is a pure function of shared inputs, so all windows agree and a reload rejoins exactly.

**What this costs, honestly:** bass used to *accelerate* the clock, which is an integral — the phase kept whatever ground a beat gained. The bounded form adds a forward *offset* instead, so as a beat decays the phase eases slightly **backward**. On a sustained beat the motion still surges; on a decaying one there is a gentle retreat that did not exist before. Each effect's surge constant was sized to keep the surge readable without making that retreat obvious, but this is the single most likely place for the owner to say "that reads wrong", and it is why AC1/AC3 need real eyes.

### Other deliberate behaviour changes

- **Per-window palette flips removed (FR8).** Plasma, nebula and rain mirrored their gradient for monitors left of the source; aurora went further and picked a *different source edge* per relation. In a unified scene that renders the same field value as two different colours either side of a bezel — a colour seam. One palette now serves the whole scene. Multi-monitor users whose source sat left/right/above will see a different colour source than before.
- **Scene aspect, not monitor aspect.** Field geometry uses `sceneAspectRatio()`; otherwise a desk-wide field is squashed differently on each monitor and the seam reappears as a scale discontinuity.
- **Rain on a stacked desk** becomes an isotropic zoom of the field (the streak field now spans twice the height), so streaks read longer per screen. Flagged for the owner's judgement.
- **Dither keyed on the desktop pixel** rather than `gl_FragCoord`, so even the 1-LSB banding-breaker is continuous across a seam.

### Testing approach and its limits

Each effect's test has three parts: string guards that the shader consumes scene space (cheap regression insurance), boundary-agreement assertions on a TS mirror of the shader's field-position formula, and a **negative control** proving the pre-migration local-uv form fails the same check — without that third part the tests would prove only that the harness runs.

What they cannot prove: that the *shader* computes what the TS mirror says it does (no GPU in CI), or that the result looks right. Hence AC1/AC3.

### References

- [Source: _bmad-output/initiative-ambient-screen-capture-v2/archive-v6/epics.md#Story 11.4] — ACs
- [Source: docs/epic11-determinism-audit.md] — item R1 and the per-effect accumulator inventory this story discharges
- [Source: _bmad-output/initiative-ambient-screen-capture-v2/architecture-ambient_screen_capture_V2/architecture-ambient_screen_capture_V2.md#Core Architectural Decisions] — D1 determinism rule; [#Implementation Patterns] — coordinate/uniform conventions
- Code: `web/src/effects/{plasma,aurora,nebula,rain}/`

## Review Cycle 1 — the analytic-phase bug (adversarial review, 2026-07-25)

**CRITICAL, and it was in six of the seven converted effects — not the zero the stories implied.**

The analytic form multiplies **absolute** scene time by a rate: `phase = sceneSeconds × rate + surge`. Every migration built its rate from *eased* values (`motion = 0.15 + 0.85 × intensityCur`, aurora also `swayCur`, particles also `flowCur`). That is a latent bomb: when an eased value settles, the phase jumps by `Δrate × sceneSeconds`, which grows without bound as the session runs.

The reviewer quantified it: a 0.1 change in `intensityCur` moves `motion` by 0.085, so at ten minutes of scene time plasma's phase jumps ≈ **33 units — about 55 seconds of flow in a half-second ease**, sixty times larger than the `FLOW_SURGE = 0.55` it had been carefully bounded to. Rain was worst at ≈ 41 *wraps* of a phase that wraps at 1.0. It would fire on every intensity-slider move **and on every window reload** (`intensityCur` starts at 1 and eases toward the real target while neighbours are already settled) — so the reload transient was a total decorrelation of the field, precisely the failure the epic exists to prevent.

Worse, fire's story and code comment claimed to have *avoided* this by using `heightTarget` instead of the eased value. It fixed one of two eased factors and left `motion` in place — the comment documenting the hazard sat two lines above the hazard.

**Fix (applied to all seven: plasma, aurora, nebula, rain, fire, kaleidoscope, particles):** rate factors now use **config targets** (`intensityTarget`, `swayTarget`, `flowTarget`), never eased values. Targets come from the shared config payload, so they are identical in every window and a reloaded window computes the correct rate immediately. Each site carries a comment explaining why.

**Residual, accepted and documented:** changing a *speed* setting still steps the phase, because any rate change multiplies absolute time. That step is now identical in every window (no seam) and happens only while the user is actively dragging a slider. The architecturally complete fix — integrate phase once engine-side and ship it in the frame payload — is named in the audit as R1's fallback and remains available if the owner finds slider-drag stepping objectionable.

**Also corrected:** an era rebase (topology change) resets scene time toward 0, so every analytic phase snaps back to its t=0 state where the old accumulators continued smoothly. Consistent across windows and permitted by FR12, but it was undocumented; it is a thing to look for in the owner sweep.

## Dev Agent Record

### Agent Model Used

claude-fable-5 — plasma migrated in the main thread as the reference; aurora/nebula and rain delegated to parallel subagents with the plasma diff as the worked example

### Completion Notes List

- All four effects migrated; AC2 and AC4 fully met, AC1/AC3/AC5 pending owner action (visual verification and the fps baseline capture).
- Every accumulator named in the audit for these effects is gone, verified by the Story 11.7 enforcement gate (which fails the build on `this.field += dt * rate`).
- The surge constants are the main tuning surface if the owner finds the audio response wrong: plasma 0.55, aurora 0.4/0.55, nebula 0.4, rain 0.12. They are named module constants with comments, so adjusting them is a one-line change per effect.

### File List

**Modified:** `web/src/effects/plasma/{index.ts,shaders.ts}`, `web/src/effects/aurora/{index.ts,shaders.ts}`, `web/src/effects/nebula/{index.ts,shaders.ts}`, `web/src/effects/rain/{index.ts,shaders.ts}`
**Added:** `plasma/plasma.scene.test.ts` (7), `aurora/aurora.scene.test.ts` (8), `nebula/nebula.scene.test.ts` (7), `rain/rain.scene.test.ts` (11)

## Criteria from epics.md

As a multi-monitor user,
I want plasma clouds, aurora ribbons, nebula filaments, and rain to flow across my whole desk as one scene,
So that adjacent monitors show one continuous phenomenon. *(FR5 subset; FR2, FR3, FR8)*

**Acceptance Criteria:**

**Given** any curated simulator scenario
**When** each of the four effects runs
**Then** its field is sampled in scene UV via the shared helpers — features crossing a boundary continue with correct position, scale, and trajectory, and gap-traversing elements occlude (FR3) — owner-verified in the simulator composite.

**Given** the boundary harness
**Then** each of the four effects has a passing adjacent-viewport agreement test.

**Given** a single monitor
**Then** each effect's output is visually indistinguishable from baseline (11.1 golden frames for geometry; owner spot-check for GPU look).

**Given** the 11.1 audit findings for these effects
**Then** any flagged accumulator/banned API is refactored to analytic or bounded-window form per the determinism rule
**And** screen-palette inputs still come solely from the single source monitor (FR8).

**Given** the fps baseline
**Then** none of the four effects drops below its recorded baseline on equivalent hardware/resolution.
