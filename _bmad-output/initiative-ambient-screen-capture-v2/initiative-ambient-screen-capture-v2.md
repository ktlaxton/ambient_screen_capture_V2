---
type: initiative
title: "Unified Desktop-Space Effects — One Scene Across All Monitors"
sources:
  - _bmad-output/initiative-ambient-screen-capture-v2/archive-v6/epics.md
  - _bmad-output/initiative-ambient-screen-capture-v2/prd-ambient_screen_capture_V2-2026-07-24/prd-ambient_screen_capture_V2-2026-07-24.md
companions:
  - _bmad-output/initiative-ambient-screen-capture-v2/implementation-readiness-report-2026-07-24/implementation-readiness-report-2026-07-24.md
  - _bmad-output/initiative-ambient-screen-capture-v2/architecture-ambient_screen_capture_V2/architecture-ambient_screen_capture_V2.md
after: []
status: in-progress
risk: medium
---

# Unified Desktop-Space Effects — One Scene Across All Monitors

## Description

AmbientFx renders 11 effects; Edge Glow is position-aware, but the other 10 render an independent copy per monitor, so a multi-monitor desk shows several separate shows instead of one. This initiative makes every effect live in one desktop-space scene, with each monitor a viewport positioned exactly where the OS says it sits. It is a correctness fix to the product's core promise, not a new mode. Migrated from BMAD v6 (PRD and `epics.md`, 2026-07-24).

## Outcome

A user with any multi-monitor arrangement sees every effect as one continuous light scene wrapping the whole desk, while single-monitor users see no change.

## Requirements

- R1 (FR1): Every effect renders as a viewport into a single scene whose coordinate space is the virtual desktop bounding box (union of all active monitors, OS logical coordinates).
- R2 (FR2): Each monitor's viewport maps its OS position, resolution, orientation, and DPI scale into scene space; v1 acceptance in logical coordinates — no discontinuity at boundaries between monitors of differing resolution or DPI scale.
- R3 (FR3): Gaps and offsets between monitors occlude scene content — an element traversing a gap disappears at one edge and emerges on the far side with correct timing and trajectory; never teleports or duplicates.
- R4 (FR4): On a single monitor, the scene equals the monitor — rendering visually identical to current per-monitor output.
- R5 (FR5): Ambient/field effects (Plasma, Aurora, Nebula, Particles, Fire, Rain, Ripple) simulate in desktop space — one field/population/volume spanning the scene.
- R6 (FR6): Spectrum Bars and Waveform stretch as one instrument across the desktop's full width; each monitor shows its horizontal slice; bars anchor to the desktop bounding box bottom.
- R7 (FR7): Kaleidoscope centers its mandala on the desktop bounding box center and scales to the box (center may fall in a gap — partial petals per display).
- R8 (FR8): Effect parameters referencing screen colors keep the existing single-source rule — one source monitor's palette drives the whole scene.
- R9 (FR9): All effect viewports advance from a shared animation clock — identical scene time each frame within one-frame tolerance, including after pause/resume, monitor sleep, or effect-window reload.
- R10 (FR10): Audio-reactive state (bands, intensity, beat phase) is identical across viewports for a given scene time.
- R11 (FR11): Stochastic elements (particle spawns, ripple drops, ember placement) are consistent across viewports — boundary elements agreed by both adjacent viewports.
- R12 (FR12): Display changes re-derive scene space and re-map every viewport without app restart; scene state may reset on topology change but not on source-monitor switch.
- R13 (FR13): The existing engine re-sync path is the topology trigger; no new user action introduced.
- R14 (FR14): The Layout Simulator is the acceptance vehicle — every curated scenario renders each of the 10 effects with the unified scene; seam continuity visually verifiable in the composite window.
- R15 (FR15): The 10.5 headless render hook captures unified-scene output deterministically for the geometry layer, assertable in tests independent of GPU output.
- R16 (FR16): docs/SIMULATOR.md and the user guide gain a section describing unified rendering and known caveats.

## Constraints

- C1 (NFR1): Per-monitor render cost bounded by that monitor's pixel count; effects must not spend simulation work on desktop regions no viewport shows beyond what continuity requires.
- C2 (NFR2): Fidelity invariant — unification happens in effect/scene code fed by existing per-monitor payloads; any bridge contract changes mirrored in src/Engine/Bridge/.
- C3 (NFR3): Zero licensing/packaging impact — no change to Free/Premium entitlements, signed Release contents, or installer.
- C4 (NFR4): xUnit + Vitest suites stay green, with new coverage for viewport-mapping math and per-effect scene composition.
- C5 (NFR5): A failure in one effect window (render-process crash, reload) must not desynchronize or stall remaining viewports beyond that window's recovery.
- C6 (PRD Scope): Edge Glow, capture, `LedProjection`, licensing, packaging, and the single-source-monitor rule are not changed.

## Done when

- Continuity: any effect element crossing a monitor boundary appears geometrically continuous on the adjacent display, for every layout in the simulator's curated scenario library (PRD Goal 1).
- Synchrony: beat pulses, palette shifts, and animation time land on all displays within one frame of each other (PRD Goal 2).
- Single-monitor invariance: single-monitor golden frames captured before the change match frames after it, plus an owner visual spot-check (PRD Goal 3).
- Performance: no effect drops below its current frame rate on the same hardware; per-frame cost grows only with per-monitor pixels rendered (PRD Goal 4).

## Boundaries

- Must not change: Edge Glow behavior, RGB peripheral output (`LedProjection`), capture, licensing, packaging.
- Out of scope: new effects; bezel-width compensation beyond OS-reported geometry.
- Touch point: Layout Simulator — used as the acceptance vehicle; its internals are not modified.

## References

- prd — _bmad-output/initiative-ambient-screen-capture-v2/prd-ambient_screen_capture_V2-2026-07-24/prd-ambient_screen_capture_V2-2026-07-24.md
- architecture — _bmad-output/initiative-ambient-screen-capture-v2/architecture-ambient_screen_capture_V2/architecture-ambient_screen_capture_V2.md
- companion — _bmad-output/initiative-ambient-screen-capture-v2/implementation-readiness-report-2026-07-24/implementation-readiness-report-2026-07-24.md
- companion — _bmad-output/initiative-ambient-screen-capture-v2/archive-v6/epics.md (v6 breakdown, archived)

## Notes

- Open question: Bezel compensation — accept OS geometry as truth for v1, or offer a bezel-width adjustment later? (PRD OQ1)
- Open question: Physical-size-aware mapping instead of logical pixels as a later differentiator. (PRD OQ1b)
- Open question: Waveform/Bars on vertically stacked layouts — accept bounding-box behavior or special-case? (PRD OQ2; owner simulator review in story 6)
- Open question: Maximum desktop size where any effect's simulation cost scales badly. (PRD OQ3)
- Assumption: Current effective baseline is 60 fps per effect window (A1; fps baselines still pending owner capture).
- Assumption: Logical coordinates acceptable for v1 alignment (A2).
- Assumption: Bars/Waveform anchor to the desktop bounding box bottom (A3).
- Assumption: Kaleidoscope partial petals when its center falls in a gap are desired (A4).
- Assumption: < 1 s visible reflow on topology change is acceptable (A5).
- Assumption: OS geometry is truth for v1, no bezel compensation (A6).
- Decision: 2026-07-24 — not a go-live blocker; ships as the first launch-window auto-update (PRD Rollout).
