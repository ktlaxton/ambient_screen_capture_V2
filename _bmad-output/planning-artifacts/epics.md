---
stepsCompleted: [1, 2, 3, 4]
status: complete
completedAt: '2026-07-24'
inputDocuments:
  - _bmad-output/planning-artifacts/prds/prd-ambeint_screen_capture_V2-2026-07-24/prd.md
  - _bmad-output/planning-artifacts/prds/prd-ambeint_screen_capture_V2-2026-07-24/addendum.md
  - _bmad-output/planning-artifacts/architecture.md
  - docs/SIMULATOR.md (supporting context)
  - docs/stories/epic-10-layout-simulator.md (supporting context)
---

# Unified Desktop-Space Effects (Epic 11) - Epic Breakdown

## Overview

This document provides the complete epic and story breakdown for the Unified Desktop-Space Effects feature, decomposing the requirements from the PRD and Architecture into implementable stories. No UX document exists for this feature (no new UI is shipped).

## Requirements Inventory

### Functional Requirements

FR1: Every effect renders as a viewport into a single scene whose coordinate space is the virtual desktop bounding box (union of all active monitors, OS logical coordinates).
FR2: Each monitor's viewport maps its OS position, resolution, orientation, and DPI scale into scene space; v1 acceptance in logical coordinates — no discontinuity at boundaries between monitors of differing resolution or DPI scale.
FR3: Gaps and offsets between monitors occlude scene content — an element traversing a gap disappears at one edge and emerges on the far side with correct timing and trajectory; never teleports or duplicates.
FR4: On a single monitor, the scene equals the monitor — rendering visually identical to current per-monitor output.
FR5: Ambient/field effects (Plasma, Aurora, Nebula, Particles, Fire, Rain, Ripple) simulate in desktop space — one field/population/volume spanning the scene.
FR6: Spectrum Bars and Waveform stretch as one instrument across the desktop's full width; each monitor shows its horizontal slice; bars anchor to the desktop bounding box bottom.
FR7: Kaleidoscope centers its mandala on the desktop bounding box center and scales to the box (center may fall in a gap — partial petals per display).
FR8: Effect parameters referencing screen colors keep the existing single-source rule — one source monitor's palette drives the whole scene.
FR9: All effect viewports advance from a shared animation clock — identical scene time each frame within one-frame tolerance, including after pause/resume, monitor sleep, or effect-window reload.
FR10: Audio-reactive state (bands, intensity, beat phase) is identical across viewports for a given scene time.
FR11: Stochastic elements (particle spawns, ripple drops, ember placement) are consistent across viewports — boundary elements agreed by both adjacent viewports.
FR12: Display changes re-derive scene space and re-map every viewport without app restart; scene state may reset on topology change but not on source-monitor switch.
FR13: The existing engine re-sync path is the topology trigger; no new user action introduced.
FR14: The Layout Simulator is the acceptance vehicle — every curated scenario renders each of the 10 effects with the unified scene; seam continuity visually verifiable in the composite window.
FR15: The 10.5 headless render hook captures unified-scene output deterministically for the geometry layer, assertable in tests independent of GPU output.
FR16: docs/SIMULATOR.md and the user guide gain a section describing unified rendering and known caveats.

### NonFunctional Requirements

NFR1: Per-monitor render cost bounded by that monitor's pixel count; effects must not spend simulation work on desktop regions no viewport shows beyond what continuity requires.
NFR2: Fidelity invariant — unification happens in effect/scene code fed by existing per-monitor payloads; any bridge contract changes mirrored in src/Engine/Bridge/.
NFR3: Zero licensing/packaging impact — no change to Free/Premium entitlements, signed Release contents, or installer.
NFR4: xUnit + Vitest suites stay green, with new coverage for viewport-mapping math and per-effect scene composition.
NFR5: A failure in one effect window (render-process crash, reload) must not desynchronize or stall remaining viewports beyond that window's recovery.

### Additional Requirements

From Architecture (binding decisions and constraints that shape stories):

- AR1 (D1): Deterministic replication — every window computes scene state as a pure function of (scene time, scene seed, scene geometry, audio payload) and renders only its viewport. Determinism rule: effect state must be analytic or bounded-window; unbounded accumulators (ping-pong sims) are prohibited and must be refactored.
- AR2 (D2): Extrapolated engine clock — sceneTime (seconds since engine-set sceneEpoch, rebased on topology change) derived from FramePayload.t; THREE.Clock/Date.now/performance.now banned from effect logic.
- AR3 (D3): Engine-distributed sceneSeed + one stateless hash(seed, elementId, timeKey) implemented as TS + GLSL twins with parity fixtures; Math.random banned in effect modules.
- AR4 (D4): WindowConfigPayload gains an optional scene block {bounds, viewport, seed, epoch} in logical coordinates, mirrored C#↔TS in the same commit, re-pushed via the existing MonitorsChanged re-sync; absent scene block → identity fallback (bounds = viewport).
- AR5 (patterns): Scene coordinates consumed ONLY via shared helpers (sceneSpace.ts / sceneSpace.glsl.ts — the single home of Y-flip/normalization); uniforms named uSceneBounds/uSceneViewport/uSceneTime/uSceneSeed; runtime injects, effects never set them.
- AR6 (testing): Boundary-agreement test harness — adjacent synthetic viewports at same sceneTime must agree on shared-edge values; per-effect migration adds this test. Lint/grep test enforces banned APIs in web/src/effects/.
- AR7 (validation gaps → first story): per-effect determinism audit (identify accumulators in the 10 effects) and per-effect fps baseline capture must precede any migration.
- AR8 (untouchables): Edge Glow, capture, LedProjection, licensing/entitlements, simulator internals, Velopack packaging are not modified. No new dependencies; no starter/init story.
- AR9 (structure): New shared files land in web/src/effects/shared/ (sceneSpace, sceneSpace.glsl, sceneHash, sceneClock + tests); C# changes in src/Engine/Bridge/EngineMessages.cs and EngineCoordinator config push.

### UX Design Requirements

None — this feature ships no new UI (unified rendering replaces per-monitor behavior with no toggle; PRD decision).

### FR Coverage Map

- FR1–FR4 (scene model): Epic 11 — foundation stories (scene payload, sceneSpace helpers, identity fallback)
- FR5 (7 field effects): Epic 11 — effect-migration stories
- FR6 (Bars/Waveform desk-wide): Epic 11 — effect-migration stories
- FR7 (Kaleidoscope desktop-centered): Epic 11 — effect-migration stories
- FR8 (single-source palette): Epic 11 — preserved by construction, asserted in migration ACs
- FR9–FR11 (clock/audio/stochastic sync): Epic 11 — foundation stories (sceneClock, sceneHash)
- FR12–FR13 (topology response): Epic 11 — foundation stories (coordinator re-push, seed/epoch regeneration)
- FR14–FR15 (simulator acceptance + headless hook): Epic 11 — validation story + per-migration ACs
- FR16 (docs): Epic 11 — closing validation/docs story

## Epic List

### Epic 11: One Scene Across All Monitors — Unified Desktop-Space Effects

After this epic, a user with any multi-monitor arrangement sees every AmbientFx effect as **one continuous light scene wrapping their whole desk** — an aurora ribbon crosses the bezel where and when it should, a bass hit blooms everywhere at once, and the desk delivers the product's core promise. Single-monitor users see zero change. No comparable product does this; it becomes AmbientFx's headline differentiator.

**FRs covered:** FR1–FR16 (all)
**User outcome:** the complete unified experience, shipped as one launch-window auto-update
**Implementation notes:** stories are ordered along the architecture's dependency chain — foundation (audit + baseline → scene payload → clock/hash helpers) before the per-effect migrations, with validation woven through; every story leaves the suite green and single-monitor output unchanged, so the epic is shippable at any story boundary after the foundation. Single epic by design: fully validated architecture, one core component, no risk boundary that would justify a split (numbering continues the project sequence after Epic 10).

## Epic 11: One Scene Across All Monitors — Unified Desktop-Space Effects

After this epic, a user with any multi-monitor arrangement sees every AmbientFx effect as one continuous light scene wrapping their whole desk. Single-monitor users see zero change. Stories follow the architecture's dependency chain: foundation (11.1–11.3), migration waves grouped by effect mechanics (11.4–11.6), closing validation (11.7).

### Story 11.1: Determinism Audit & Performance Baseline

As a developer,
I want a verified audit of all 10 effects' state models and a recorded performance baseline,
So that migration work starts from facts — not assumptions — and the epic's counter-metrics are measurable.

**Acceptance Criteria:**

**Given** the 10 non-Edge-Glow effect modules
**When** the audit completes
**Then** a written report classifies each effect as analytic, bounded-window, or accumulator (with file:line evidence for any accumulator, `Math.random`, `THREE.Clock`, `Date.now`, or `performance.now` usage)
**And** names the refactor approach for each violation.

**Given** each effect running on the current build
**When** baselines are captured
**Then** per-effect fps (via the existing FPS instrumentation) is recorded for 1080p and 4K single-monitor cases in the report (resolves PRD A1).

**Given** the simulator headless hook
**When** pre-change golden frames are captured for the deterministic geometry layer (single-monitor, fixed frame index, each effect's scenario)
**Then** they are committed as the FR4/Goal 3 regression reference.

**Given** the audit report
**Then** it is saved under `docs/` (dev-facing)
**And** no production code changes ship in this story.

### Story 11.2: Scene Payload & Scene-Space Foundation

As a developer,
I want every effect window to receive its position within the desktop-space scene and consume it through shared helpers,
So that all later migrations use one verified coordinate model. *(FR1–FR4, FR12–FR13; AR4, AR5, AR9)*

**Acceptance Criteria:**

**Given** the engine composes a `WindowConfigPayload`
**When** it is pushed
**Then** it carries an optional `scene` block `{bounds, viewport, seed, epoch}` in OS logical coordinates, defined in `EngineMessages.cs` and mirrored in `bridge.ts` in the same commit
**And** xUnit covers bounds computation across the curated topologies (negative coords, gaps, portrait, mixed-DPI).

**Given** a topology change fires the existing `MonitorsChanged` re-sync
**Then** every window receives a recomputed scene block with a regenerated seed and rebased epoch — no new trigger, no app restart (FR12–13).
**And** switching the source monitor (no topology change) does NOT regenerate the seed or rebase the epoch — scene state survives a source switch, verified by test (FR12's non-reset rule).

**Given** `web/src/effects/shared/sceneSpace.ts` + `sceneSpace.glsl.ts`
**Then** they are the only home of scene↔local transforms and the Y-flip; the runtime injects `uSceneBounds`/`uSceneViewport` uniforms
**And** Vitest covers the transform math including gap and negative-origin cases.

**Given** a payload with no `scene` block (tests, dev server, stale engine)
**Then** the runtime synthesizes `bounds = viewport` and all transforms are identity — verified by test (FR4's degenerate case).

**Given** the full suites
**Then** xUnit + Vitest are green and no effect's rendered output changes yet (golden frames from 11.1 still match).

### Story 11.3: Shared Clock, Hash & Boundary-Agreement Harness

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

### Story 11.4: Continuous Field Effects Span the Desk (Plasma, Aurora, Nebula, Rain)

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

### Story 11.5: Particle & Event Effects Span the Desk (Particles, Fire, Ripple)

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

### Story 11.6: Desk-Wide Instruments (Spectrum Bars, Waveform, Kaleidoscope)

As a multi-monitor user,
I want the spectrum, waveform, and kaleidoscope composed across my entire desk — one giant instrument, one mandala centered on the whole layout,
So that even screen-composed effects read as one scene. *(FR6, FR7)*

**Acceptance Criteria:**

**Given** Spectrum Bars
**Then** the frequency axis spans the scene's full width anchored to its bottom edge; each monitor renders its horizontal slice; verified on `3-wide` and `mixed-dpi` scenarios and by boundary test.

**Given** Waveform
**Then** the time axis spans the scene width with each monitor showing its slice, same verification.

**Given** Kaleidoscope
**Then** the mandala centers on the scene bounds center and scales to the box — including when the center falls in a gap (partial petals per display, PRD A4) — verified on `gapped` and `L-shape` scenarios.

**Given** vertical-stack scenarios
**Then** Bars/Waveform bounding-box behavior is owner-reviewed in the simulator (resolves PRD A3/OQ2 visually); outcome recorded in the story.

**Given** single-monitor and fps checks
**Then** baseline-identical output and no fps regression; boundary tests pass for all three.

### Story 11.7: Epic Validation, Enforcement & Documentation

As a product owner,
I want the unified scene proven across every supported layout, guarded against future regressions, and documented,
So that the feature ships with confidence. *(FR14–FR16; AR6 enforcement)*

**Acceptance Criteria:**

**Given** all 8 curated scenarios × all 10 effects
**When** the owner sweeps them in the simulator
**Then** seam continuity and sync are verified (bass-hit simultaneity, no phase drift), with any visual issues fixed or logged as decisions.

**Given** the banned-API lint/grep test
**Then** it is active over `web/src/effects/`
**And** the full suite fails on reintroduction of `Math.random`/`THREE.Clock`/`Date.now`/`performance.now` in effect modules.

**Given** the headless render hook
**Then** it captures unified-scene geometry deterministically for at least the `3-wide` and `gapped` scenarios (FR15), byte-stable across runs.

**Given** an effect window kill/reload during a running session (dev test)
**Then** the reloaded window rejoins in sync from the next config/frame pair while others continue unaffected (NFR5).

**Given** `docs/SIMULATOR.md` and the user guide
**Then** both gain a unified-rendering section with known caveats (FR16)
**And** a Release-build scan confirms zero packaging/licensing deltas (NFR3).
