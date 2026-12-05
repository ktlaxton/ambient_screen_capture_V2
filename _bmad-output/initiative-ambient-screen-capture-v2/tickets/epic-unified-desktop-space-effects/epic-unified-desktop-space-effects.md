---
type: epic
title: "One Scene Across All Monitors — Unified Desktop-Space Effects"
parent: initiative-ambient-screen-capture-v2
covers: [R1, R2, R3, R4, R5, R6, R7, R8, R9, R10, R11, R12, R13, R14, R15, R16]
sources:
  - _bmad-output/initiative-ambient-screen-capture-v2/archive-v6/epics.md
companions:
  - _bmad-output/initiative-ambient-screen-capture-v2/architecture-ambient_screen_capture_V2/architecture-ambient_screen_capture_V2.md
after: []
status: in-progress
risk: medium
---

# One Scene Across All Monitors — Unified Desktop-Space Effects

## Description

Every AmbientFx effect except Edge Glow becomes a viewport into one desktop-space scene. Stories follow the architecture's dependency chain: foundation (stories 1-3: audit and baseline, scene payload, clock and hash helpers), migration waves grouped by effect mechanics (stories 4-6), and closing validation (story 7). Every story leaves the suites green and single-monitor output unchanged. Epic 11 in the project's numbering; migrated from BMAD v6.

## Outcome

A user with any multi-monitor arrangement sees every effect as one continuous light scene wrapping the whole desk; single-monitor users see zero change.

## Requirements

- R1 (parent R1): Every effect renders as a viewport into a single scene whose coordinate space is the virtual desktop bounding box (union of all active monitors, OS logical coordinates).
- R2 (parent R2): Each monitor's viewport maps its OS position, resolution, orientation, and DPI scale into scene space; v1 acceptance in logical coordinates — no discontinuity at boundaries between monitors of differing resolution or DPI scale.
- R3 (parent R3): Gaps and offsets between monitors occlude scene content — an element traversing a gap disappears at one edge and emerges on the far side with correct timing and trajectory; never teleports or duplicates.
- R4 (parent R4): On a single monitor, the scene equals the monitor — rendering visually identical to current per-monitor output.
- R5 (parent R5): Ambient/field effects (Plasma, Aurora, Nebula, Particles, Fire, Rain, Ripple) simulate in desktop space — one field/population/volume spanning the scene.
- R6 (parent R6): Spectrum Bars and Waveform stretch as one instrument across the desktop's full width; each monitor shows its horizontal slice; bars anchor to the desktop bounding box bottom.
- R7 (parent R7): Kaleidoscope centers its mandala on the desktop bounding box center and scales to the box (center may fall in a gap — partial petals per display).
- R8 (parent R8): Effect parameters referencing screen colors keep the existing single-source rule — one source monitor's palette drives the whole scene.
- R9 (parent R9): All effect viewports advance from a shared animation clock — identical scene time each frame within one-frame tolerance, including after pause/resume, monitor sleep, or effect-window reload.
- R10 (parent R10): Audio-reactive state (bands, intensity, beat phase) is identical across viewports for a given scene time.
- R11 (parent R11): Stochastic elements (particle spawns, ripple drops, ember placement) are consistent across viewports — boundary elements agreed by both adjacent viewports.
- R12 (parent R12): Display changes re-derive scene space and re-map every viewport without app restart; scene state may reset on topology change but not on source-monitor switch.
- R13 (parent R13): The existing engine re-sync path is the topology trigger; no new user action introduced.
- R14 (parent R14): The Layout Simulator is the acceptance vehicle — every curated scenario renders each of the 10 effects with the unified scene; seam continuity visually verifiable in the composite window.
- R15 (parent R15): The 10.5 headless render hook captures unified-scene output deterministically for the geometry layer, assertable in tests independent of GPU output.
- R16 (parent R16): docs/SIMULATOR.md and the user guide gain a section describing unified rendering and known caveats.

## Constraints

- C1 (parent C1): Per-monitor render cost bounded by that monitor's pixel count.
- C2 (parent C2): Unification happens in effect/scene code; bridge contract changes mirrored in src/Engine/Bridge/.
- C3 (parent C3): Zero licensing/packaging impact.
- C4 (parent C4): xUnit + Vitest stay green, with new coverage for viewport-mapping math and per-effect scene composition.
- C5 (parent C5): One effect window's failure must not desynchronize or stall the others.
- C6 (parent C6): Edge Glow, capture, `LedProjection`, licensing, packaging, and the single-source rule unchanged.
- C7 (architecture AR1-AR3): Effect state is analytic or bounded-window; scene time comes from the engine clock; randomness comes from the shared `sceneHash`. `Math.random`, `THREE.Clock`, `Date.now`, and `performance.now` are banned in effect modules.
- C8 (architecture AR5): Scene coordinates are consumed only through the shared `sceneSpace` helpers.

## Done when

- Every curated simulator scenario shows all 10 effects as one continuous scene across monitor boundaries, owner-verified (R1-R7, R14).
- Clock, audio, and stochastic state agree across viewports within one frame; a reloaded window rejoins in sync (R9-R11, C5).
- Single-monitor golden frames match the pre-change baseline; no effect drops below its fps baseline (R4, C1).
- The banned-API test guards `web/src/effects/`; xUnit and Vitest are green (C4, C7).
- `docs/SIMULATOR.md` and the README document unified rendering and its caveats (R16).

## Boundaries

- Must not change: Edge Glow, capture, `LedProjection`, licensing/entitlements, simulator internals, Velopack packaging (architecture AR8).
- No new dependencies.

## References

- parent — _bmad-output/initiative-ambient-screen-capture-v2/initiative-ambient-screen-capture-v2.md, section Requirements
- architecture — _bmad-output/initiative-ambient-screen-capture-v2/architecture-ambient_screen_capture_V2/architecture-ambient_screen_capture_V2.md
- companion — _bmad-output/initiative-ambient-screen-capture-v2/tickets/epic-unified-desktop-space-effects/EPIC-11-OWNER-VERIFICATION.md (owner verification checklist for stories 4-7)
- companion — docs/epic11-determinism-audit.md (story 1 audit report)

## Notes

- Decision: 2026-12-05 — migrated to BMAD v7 with stories 4-7 still in-review; owner visual verification continues under v7 (EPIC-11-OWNER-VERIFICATION.md).
- Open question: fps baselines (PRD A1) are still pending owner capture; story 4-6 fps comparisons wait on them.
