---
type: prd
title: "Unified Desktop-Space Effects — One Scene Across All Monitors"
status: final
created: 2026-07-24
updated: 2026-07-24
---

# Unified Desktop-Space Effects — One Scene Across All Monitors

## Problem & Vision

AmbientFx renders 11 effects. **Edge Glow** is position-aware: it projects the source monitor's
edge colors onto neighboring displays using the real desktop geometry, so a multi-monitor desk reads
as one lighting system. The other **10 effects do not**: Plasma, Aurora, Particles, Nebula, Fire,
Rain, Spectrum Bars, Waveform, Kaleidoscope, and Ripple each render an independent copy per monitor.
On any desk with more than one display, the product's headline promise — ambient light that wraps
your whole workspace — breaks: three monitors show three separate aurora shows instead of one sky.

**Vision:** every effect lives in **one desktop-space scene**. Each monitor is a viewport into that
scene, positioned exactly where the OS says it sits — sizes, offsets, gaps, portrait rotation,
mixed DPI all respected. An aurora ribbon flows off monitor 1's right edge and arrives on monitor
2's left edge where and when it should. Physical gaps between displays swallow the content that
passes "behind" them, exactly as a window frame occludes the sky.

This is a correctness fix to the product's core promise, not a new mode: unified rendering
**replaces** per-monitor rendering outright. There is no toggle, and Free/Premium gating is
unchanged — whatever tier renders effects on multiple monitors today gets them unified. (Comparable
products retain a per-monitor mode alongside span; the owner has deliberately chosen
replace-not-toggle, revisited only if beta feedback demands independent rendering.)

## Market Context

No comparable product delivers this. Wallpaper Engine's spanned mode only works when monitors form
a perfect rectangle; its developers call mixed-size spanning "fundamentally unfixable" and punt to
hand-nudged per-monitor offsets. Lively Wallpaper spans a single window across the bounding box with
the same mixed-DPI seams and no alignment tooling. Ambient-light products (Hue Sync, Govee
DreamView, SignalRGB Screen Ambience) all capture **one monitor** and mirror or extend its palette —
none treat a multi-monitor desk as one spatial lighting canvas (SignalRGB's dual-screen ambience is
an open user request). The proven mental model comes from NVIDIA Surround/AMD Eyefinity (bezel
correction: scene content hides behind physical gaps) and Resolume (one composition, per-output
slices). Users' top "feels fake" complaints, in order: content duplicated per screen, lines jumping
at the bezel, different apparent scale on mixed-DPI monitors, and animation phase drift — precisely
the four failures this PRD eliminates (FR3, FR2, Goal 2). Seamless unified effects are therefore a
genuine differentiator, not table stakes.

## Goals & Success Criteria

1. **Continuity:** any effect element (ribbon, particle, flame, ring, raindrop) crossing a monitor
   boundary appears geometrically continuous — correct position, scale, and travel direction — on
   the adjacent display, for every layout in the simulator's curated scenario library (3-wide,
   L-shape, vertical stack, portrait-flanked, mixed-DPI, gapped, six-grid).
2. **Synchrony:** no visible phase drift between monitors — beat pulses, palette shifts, and
   animation time land on all displays within one frame of each other.
3. **Single-monitor invariance:** on a one-monitor setup, every effect is visually indistinguishable
   from today's rendering. (Counter-metric guard: this feature must not change what solo users see.)
   Verified via the FR15 headless hook: for the deterministic geometry layer, single-monitor golden
   frames captured before the change must match frames captured after it, plus an owner visual
   spot-check for GPU output.
4. **Performance counter-metric:** no effect drops below its current frame rate on the same
   hardware; per-frame cost does not grow with desktop size, only with per-monitor pixels rendered.
   [ASSUMPTION: current effective target is 60 fps per effect window — confirm baseline.]

## Scope

**In scope:** on-screen rendering for all 10 non-unified effects. Edge Glow is the reference
behavior and is untouched. RGB peripheral output already projects positionally (`LedProjection`,
Epic 8) and is likewise untouched, but must remain consistent with the unified on-screen scene.

**Out of scope:** new effects; bezel-width compensation beyond OS-reported geometry (see Open
Questions); changes to capture, licensing, packaging, or the single-source-monitor rule.

## Feature Group A — Desktop-Space Scene Model

- **FR1.** Every effect renders as a viewport into a single scene whose coordinate space is the
  virtual desktop bounding box (union of all active monitors, OS coordinates).
- **FR2.** Each monitor's viewport maps its OS position, resolution, orientation, and DPI scale
  into scene space. **v1 acceptance is defined in logical coordinates:** a scene element's logical
  desktop position renders at that position on whichever monitor contains it, with no discontinuity
  at boundaries between monitors of differing resolution or DPI scale. [ASSUMPTION: logical
  coordinates (which fold in DPI scaling) are an acceptable proxy for physical alignment in v1;
  physical-unit mapping is the possible upgrade — Open Question 1b.]
- **FR3.** Gaps and offsets between monitors occlude scene content: an element traversing a gap
  disappears at one edge and emerges on the far side with correct timing and trajectory — never
  teleports or duplicates.
- **FR4.** On a single monitor, the scene equals the monitor: rendering is visually identical to
  the current per-monitor output (Goal 3).

## Feature Group B — Per-Effect Unification

All 10 effects span the full desktop scene, including the three whose composition is per-screen
today:

- **FR5.** Ambient/field effects (Plasma, Aurora, Nebula, Particles, Fire, Rain, Ripple) simulate
  in desktop space: one plasma field, one particle population, one rain volume, one fire bed along
  the bottom of the desktop bounding box, ripple rings that expand across displays from their
  spawn point.
- **FR6.** **Spectrum Bars** and **Waveform** stretch as one instrument across the desktop's full
  width: the frequency axis / time axis spans all monitors left-to-right; each monitor shows its
  horizontal slice. [ASSUMPTION: vertical anchoring stays per today's composition (bars rise from
  the bottom edge of the desktop bounding box); monitors at different heights show the slice that
  intersects them.]
- **FR7.** **Kaleidoscope** centers its mandala on the desktop bounding box center and scales to
  the box. [ASSUMPTION: when the geometric center falls in a gap between monitors, the effect still
  centers there — partial petals on each display are the desired "one scene" reading.]
- **FR8.** Effect parameters that reference screen colors keep the existing single-source rule:
  the one source monitor's palette drives the whole scene, as today.

## Feature Group C — Cross-Window Synchronization

- **FR9.** All effect viewports advance from a shared animation clock: identical scene time each
  frame, within one frame tolerance (Goal 2), including after pause/resume, monitor sleep, or an
  effect window reload.
- **FR10.** Audio-reactive state (bands, intensity, beat phase) is identical across viewports for
  a given scene time — a bass hit blooms everywhere simultaneously.
- **FR11.** Stochastic elements (particle spawns, ripple drops, ember placement) are consistent
  across viewports: an element near a boundary is agreed upon by both adjacent viewports.
  (Capability requirement — the mechanism, e.g. shared seed + deterministic simulation vs. a
  primary-window authority, is an architecture decision; see addendum.)

## Feature Group D — Topology Response

- **FR12.** Display changes (add/remove monitor, resolution/orientation change, rearrangement)
  re-derive the scene space and re-map every viewport without restarting the app. Rule: scene state
  (e.g., particle positions) may reset on a topology change but must not reset on a source-monitor
  switch. [ASSUMPTION: a visible < 1 s reflow on topology change is acceptable.]
- **FR13.** The existing engine re-sync path is the trigger; no new user action is introduced.

## Feature Group E — Validation & Simulator Acceptance

- **FR14.** The Layout Simulator is the acceptance vehicle: every curated scenario renders each of
  the 10 effects with the unified scene, and seam continuity is visually verifiable in the
  composite window (which now previews exactly what real hardware would show).
- **FR15.** The 10.5 headless render hook captures unified-scene output deterministically, so seam
  correctness for synthetic content is assertable in tests for at least the geometry layer
  (viewport mapping), independent of GPU output.
- **FR16.** `docs/SIMULATOR.md` and the user guide gain a short section describing unified
  rendering and any known fidelity caveats.

## Non-Functional Requirements

- **NFR1. Performance:** per-monitor render cost stays bounded by that monitor's pixel count;
  effects must not spend simulation work on desktop regions no viewport shows, beyond what continuity
  requires (e.g. particles in gaps must exist logically but not render).
- **NFR2. Fidelity invariant (carried from Epic 10):** unification happens in effect/scene code
  fed by the existing per-monitor `WindowConfigPayload` relations; any bridge contract changes are
  mirrored in `src/Engine/Bridge/` per the standing guardrail.
- **NFR3. Zero licensing/packaging impact:** no change to Free/Premium entitlements, the signed
  Release build contents, or the installer.
- **NFR4. Test suites stay green:** xUnit + Vitest, with new coverage for viewport-mapping math
  and per-effect scene composition.
- **NFR5. Robustness:** a failure in one effect window (render-process crash, reload) must not
  desynchronize or stall the remaining viewports beyond that window's recovery.

## Rollout & Release

**Decided (owner, 2026-07-24): not a go-live blocker.** The go-live checklist (Story 9.4 /
RELEASE-CHECKLIST.md) executes on the current build; unified effects ship as the first
launch-window update via the existing Velopack auto-update channel.

## Open Questions

1. Bezel compensation: OS geometry treats adjacent monitors as truly adjacent (0-px gap) even
   though physical bezels add centimeters. Do we offer an optional bezel-width fudge later, or
   accept OS geometry as truth for v1? [ASSUMPTION: OS geometry is truth for v1; a
   Surround-style visual alignment tool is a candidate follow-up.]
1b. Physical-size-aware mapping: research says mixed-DPI scale mismatch is the #1 seam complaint
   in comparable products, and none solve it. The simulator's real-monitor size catalog already
   holds physical dimensions — mapping the scene in physical units instead of logical pixels is a
   feasible differentiator. Decide at architecture whether v1 maps logical (FR2 assumption) or
   physical. [Elevated from FR2's assumption after market research.]
2. Waveform/Bars on stacked (vertical) layouts: spanning "left-to-right" across a vertical stack
   degenerates to per-monitor width. Accept the bounding-box behavior, or special-case?
   [ASSUMPTION: bounding-box behavior accepted; simulator scenarios will show whether it reads well.]
3. Is there a maximum desktop size (six-grid, high-res) where any effect's simulation cost scales
   badly? To be answered by a spike during architecture.

## Assumptions Index

All inline `[ASSUMPTION]` tags, for the finalize sweep and downstream phases. None are
phase-blockers; each has an owner and revisit condition in the decision log.

| # | Location | Assumption | Resolved by |
|---|----------|------------|-------------|
| A1 | Goal 4 | Current effective baseline is 60 fps per effect window | Architecture (measure) |
| A2 | FR2 / OQ1b | Logical coordinates acceptable for v1 alignment; physical-unit mapping is the upgrade path | Architecture decision |
| A3 | FR6 | Bars/Waveform anchor to the desktop bounding box bottom; monitors show their intersecting slice | Simulator visual check |
| A4 | FR7 | Kaleidoscope center may fall in a gap; partial petals per display is desired | Simulator visual check |
| A5 | FR12 | < 1 s visible reflow on topology change is acceptable | Owner, first build |
| A6 | OQ1 | OS geometry is truth for v1 (no bezel compensation) | Post-v1 feedback |
