---
ticket: 5
status: in-review
type: feature
route: full
risk: low
v6_key: "11-5-particle-event-effects"
---

**Traces:** R5, R11

# Story 11.5: Particle & Event Effects Span the Desk (Particles, Fire, Ripple)

Status: review — **owner visual verification outstanding** (AC1–AC3, AC5)

## Story

As a multi-monitor user,
I want one particle population drifting across all my screens, one fire bed along the desk's bottom, and beat-ripples expanding across displays,
so that discrete elements read as shared objects, not per-monitor copies.

## Acceptance Criteria

1. **Given** the particle field, **Then** one desk-wide population exists in scene space with stable element IDs; a particle near a boundary is rendered consistently by both adjacent viewports (boundary test + simulator verification); per-window work remains bounded by viewport + margin (NFR1).
2. **Given** fire, **Then** one flame bed spans the scene's bottom edge with embers seeded via `sceneHash`; continuity verified across a horizontal boundary.
3. **Given** ripple, **Then** beat-triggered rings derive spawn time/position deterministically from the shared audio payload + `sceneHash`, and a ring spawned on one monitor expands correctly onto its neighbours.
4. **Given** audit findings for these effects, **Then** accumulators/banned APIs are refactored per the determinism rule; boundary tests pass for all three.
5. **Given** single-monitor and fps checks, **Then** baseline-identical output and no fps regression, as in 11.4.

## Tasks / Subtasks

- [x] Task 1: Particles — deterministic population (audit R2/R3, the epic's most visible divergence)
  - [x] New `population.ts` (three.js-free, unit-testable) builds every attribute from `sceneHashChannel(seed, particleIndex, channel)` with a documented 11-channel table — replacing 8 `Math.random()` calls that gave **every window a different population**
  - [x] Flow phase offset: `sceneHash(seed, FLOW_PHASE_ELEMENT_ID, 0) × FLOW_WRAP` replaces `Math.random() × FLOW_WRAP`
  - [x] Both accumulators → analytic with the `FLOW_WRAP` precision-safety wrap preserved on the analytic value (`FLOW_SURGE = 0.9`, `DRIFT_SURGE = 0.12`)
  - [x] Scene→clip remap in the **vertex** shader: the camera is built with the scene aspect, then each particle's scene clip position is remapped into this window's clip space from `uSceneBounds`/`uSceneViewport`; off-viewport particles fall outside clip space (free culling), and `gl_PointSize` is corrected so sprite pixel size is desk-consistent
  - [x] Density: population scales with desktop area, capped at 2× (single monitor = unchanged count, exact FR4; a 3-wide desk is ~33% sparser — a deliberate NFR1 trade since every window shades every particle)
  - [x] `particles.scene.test.ts` (23 tests): identical population across viewports, reproducibility, seed sensitivity, prefix stability under density change, channel decorrelation, no `Math.random` in source, boundary agreement on the scene→clip mapping + legacy negative control, off-viewport culling
- [x] Task 2: Fire — one desktop-wide bed (FR5)
  - [x] `riseTime` → analytic (`RISE_SURGE = 0.15`); the bed is defined solely by `sUv.y / ceilY`, so scene y = 0 (bottom of the **desktop** box) is the only place flames originate
  - [x] A monitor above the flame envelope shows flame tips or nothing — never its own bed; asserted numerically
  - [x] Embers hash on a **scene-space** grid cell, so a spark keeps its identity and position across a bezel
  - [x] `fire.scene.test.ts` (10 tests) incl. a dedicated "bed is desktop-wide" block
- [x] Task 3: Ripple — deterministic beat events (audit R4/R5, the hardest case)
  - [x] Spawn **position**: `sceneHash(seed, ringIndex, 0|1)` mapped into scene aspect units, replacing `Math.random()`
  - [x] Spawn **timing**: the whole decision moved from `render()` into `onFrame()` and is clocked by `payloadSceneSeconds = (frame.t − epoch)/1000` — the same quantity the host's clock extrapolates from. The refractory gate and onset easing are in scene seconds, so **two windows rendering at different cadences agree on which beats spawn rings**
  - [x] Ring state analytic: rings store `spawnSceneSeconds`; `radius = 0.02 + age·expand` and `amp = strength·exp(−age·decay)` are closed forms of the old integrations, so a reloading window lands on its neighbours' exact ring state
  - [x] Test-only `ringStates()` accessor (documented, not on `EffectInstance`)
  - [x] `ripple.scene.test.ts` (15 tests): two instances driven at **16 ms vs 7 ms** scene cadences agree on the ring set for both a 2 Hz kick and a burst pattern with onsets faster than the refractory gap; a never-rendered instance matches one that ran throughout; bezel-centred ring symmetry. **Mutation-verified:** re-clocking the gate on the render clock fails 4 of these tests
- [x] Task 4: Verification — boundary tests green (AC4); goldens 10/10 identical; `tsc -b` clean; suites green
  - [ ] **AC1–AC3 owner visual verification**; **AC5 fps** blocked on the 11.1 owner capture

## Dev Notes

### Why ripple was the hard one

Position determinism is easy (hash it). Timing is not. The onset detector already ran on the shared payload, but its refractory gate was clocked by **local** `dt`, so a 144 Hz window and a 60 Hz window could disagree about whether a beat fell inside the gap — producing *different rings on different monitors*, not merely offset ones.

The fix moves the decision to the payload: spawn timing is derived from `frame.t − epoch`, a value every window computes identically from data every window receives. Ring identity is a monotonic index, so ring *n* has the same position, birth time and strength everywhere. The proof is the cadence test — two instances stepped at deliberately mismatched rates must produce identical ring sets, and it fails if the gate is moved back onto the render clock.

### The two-clock subtlety (worth carrying forward)

There are two related time sources: the **payload** clock (`frame.t − epoch`, available in `onFrame`) and the **render** clock (`sceneClock`'s extrapolation, available in `render`). They agree by construction — the render clock extrapolates forward from the latest payload — but only the payload clock is available at the moment a *discrete event* must be stamped. Any future event-spawning effect needs the same pattern.

**Recommended follow-up (not done, to avoid dead code):** promote `payloadSceneSeconds(view, frame.t)` into `shared/sceneTime.ts` when a second effect needs it, with the gallery-preview caveat documented alongside.

### Deliberate behaviour changes

- **Particle density on wide desks.** The population is now one desk-wide set rather than one copy per monitor. Uncapped area scaling would multiply per-window vertex work (every window shades every particle), so scaling is capped at 2×: a 3-wide desk reads ~33% sparser than a single monitor. Owner call whether to raise the cap.
- **Ripple amplitude** uses the intensity *target* rather than the eased value, because a ring's amplitude is fixed at birth and the eased value depends on when this window last rendered — that divergence would be permanent, not transient.
- **Analytic ring state** means changing speed/decay mid-ring retroactively adjusts live rings instead of only future ones (the same trade every R1 conversion makes).
- **Ripple/particles vignettes are desk-wide**, so a single monitor inside a wide scene may sit entirely within the bright centre — intended per FR5, but worth an owner glance.
- **Gallery previews** are the documented exception in ripple: previews receive engine payloads but render from a local clock, so preview rings are stamped with the render clock. Determinism is meaningless for one canvas; real effect windows (including the simulator) always take the payload path.

### References

- [Source: _bmad-output/initiative-ambient-screen-capture-v2/archive-v6/epics.md#Story 11.5] — ACs
- [Source: docs/epic11-determinism-audit.md] — R1–R5, the plans this story discharges
- [Source: _bmad-output/initiative-ambient-screen-capture-v2/architecture-ambient_screen_capture_V2/architecture-ambient_screen_capture_V2.md] — D1 (determinism rule), D3 (seed + stateless hash)
- Code: `web/src/effects/{particles,fire,ripple}/`

## Review Cycle 1 — findings fixed (adversarial review of 11.4–11.7, 2026-07-25)

The review found four **critical** defects across the migrations. Two were in this story:

- **CRITICAL — ripple's ring identity was per-instance session state.** `private ringIndex = 0` keyed the position hash, so a genuinely reloaded window restarted at 0 and drew ring *N* of the stream at ring *0*'s position — permanently out of step, never resynchronising. The reviewer proved it with a throwaway test. **Fixed:** identity is now `floor(spawnSceneSeconds / MIN_SPAWN_GAP_S)` — derived from shared payload time, monotonic (consecutive spawns are ≥ one gap apart so buckets differ), collision-free for the slot round-robin, and identical after a reload. This falsified 11.5's "a reloading window lands on its neighbours' exact ring state" and 11.7's "holds no session state"; both are now true.
- **CRITICAL — the one automated NFR5 proof tested the wrong thing.** The test named "a window that joins mid-timeline…" fed the "late" instance **every** payload from t=0; it merely never rendered. **Fixed:** renamed to what it actually checks, and added `a window RELOADED mid-session rejoins its neighbours exactly` — a genuinely new instance created halfway through that only ever sees payloads from that point, asserting its rings match the survivor's by identity. That test fails against the old `ringIndex` code, which is what makes it worth having.
- **MAJOR — AC1's NFR1 claim was false.** "Per-window work remains bounded by viewport + margin" is not what was built: every window vertex-shades the whole desktop population (clip-space culling happens *after* the vertex shader), and area scaling deliberately raises the count up to 2×. **Corrected honestly:** per-window vertex cost roughly doubles on a multi-monitor desk versus pre-Epic-11, capped at 2×. The cap bounds the regression rather than removing it; whether that is acceptable is an owner call once the fps baseline exists.
- **MAJOR — an undocumented single-monitor behaviour change.** Ripple's `bassSlow` easing moved from `render()` (render dt) to `onFrame()` (payload dt, 3–5× larger), so `easeFactor` converges differently and the onset detector fires on a slightly different set of beats. This is *required* by the R5 fix but changes single-monitor output, so AC5's "baseline-identical" does not hold for ripple. Now recorded here rather than discovered later.
- Also fixed (finding 3, shared with 11.4/11.6): the eased-value × absolute-`sceneSeconds` bug in particles' `motionScale`/`flowCur` — see the 11.4 review section for the full explanation.

## Dev Agent Record

### Agent Model Used

claude-fable-5 (parallel subagents per effect, integrated and verified in the main thread)

### Completion Notes List

- The single most valuable fix in the epic lands here: **particles previously generated a different population in every window**, so a "shared" particle field was never shared at all. It is now byte-identical across windows and reloads.
- Ripple's cadence test is the strongest determinism evidence in the epic — it fails if the implementation regresses to local-clock gating, which was verified by mutation rather than assumed.
- Integration found two small type errors from concurrent work (a stale type name in ripple's test, an unused import) — fixed in the main thread.

### File List

**Modified:** `web/src/effects/particles/{index.ts,shaders.ts}`, `web/src/effects/fire/{index.ts,shaders.ts}`, `web/src/effects/ripple/{index.ts,shaders.ts}`
**Added:** `particles/population.ts`, `particles/particles.scene.test.ts` (23), `fire/fire.scene.test.ts` (10), `ripple/ripple.scene.test.ts` (15)

## Criteria from epics.md

As a multi-monitor user,
I want one particle population drifting across all my screens, one fire bed along the desk's bottom, and beat-ripples expanding across displays,
So that discrete elements read as shared objects, not per-monitor copies. *(FR5 subset; FR11)*

**Acceptance Criteria:**

**Given** the particle field
**Then** one desk-wide population exists in scene space with stable element IDs; a particle near a boundary is rendered consistently by both adjacent viewports (boundary test + simulator verification)
**And** per-window work remains bounded by viewport + margin (NFR1).

**Given** fire
**Then** one flame bed spans the scene's bottom edge with embers seeded via `sceneHash`; continuity verified across a horizontal boundary.

**Given** ripple
**Then** beat-triggered rings derive spawn time/position deterministically from the shared audio payload + `sceneHash`
**And** a ring spawned on one monitor expands correctly onto its neighbors.

**Given** audit findings for these effects
**Then** accumulators/banned APIs are refactored per the determinism rule; boundary tests pass for all three.

**Given** single-monitor and fps checks
**Then** baseline-identical output and no fps regression, as in 11.4.
