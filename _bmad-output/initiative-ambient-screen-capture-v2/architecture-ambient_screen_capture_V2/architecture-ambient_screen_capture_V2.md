---
type: architecture
title: "Architecture Decision Document"
created: 2026-07-24
stepsCompleted: [1, 2, 3, 4, 5, 6, 7, 8]
lastStep: 8
status: 'complete'
completedAt: '2026-07-24'
inputDocuments:
  - _bmad-output/initiative-ambient-screen-capture-v2/prd-ambient_screen_capture_V2-2026-07-24/prd-ambient_screen_capture_V2-2026-07-24.md
  - _bmad-output/initiative-ambient-screen-capture-v2/prd-ambient_screen_capture_V2-2026-07-24/addendum.md
  - _bmad-output/initiative-ambient-screen-capture-v2/prd-ambient_screen_capture_V2-2026-07-24/.decision-log.md
  - docs/archive/REBUILD_PRD_AND_ARCHITECTURE.md
  - docs/SIMULATOR.md
  - docs/archive/epics-1-10/epic-10-layout-simulator.md
  - docs/_build/research/web-stack.md
  - docs/_build/research/webview2.md
  - docs/_build/research/wgc-d3d11.md (skimmed — capture unchanged in this feature)
  - docs/archive/mvp-2025/architecture/tech-stack.md (confirmed stale; superseded by REBUILD_PRD_AND_ARCHITECTURE.md)
workflowType: 'architecture'
project_name: 'ambient_screen_capture_V2'
user_name: 'Ktlax'
date: '2026-07-24'
---

# Architecture Decision Document

_This document builds collaboratively through step-by-step discovery. Sections are appended as we work through each architectural decision together._

## Project Context Analysis

### Requirements Overview

**Functional Requirements (16 FRs, 5 groups):**

- **Group A — Desktop-space scene model (FR1–FR4):** Architecturally, this introduces a new shared coordinate-space concept ("scene space" = virtual desktop bounding box, logical coordinates for v1) that every effect and every viewport must consume. FR4 makes single-monitor a strict degenerate case — the scene model must collapse to identity, not branch to legacy code.
- **Group B — Per-effect unification (FR5–FR8):** All 10 effects re-derive their composition from scene space: 7 field effects simulate in desktop space; Bars/Waveform become one desk-wide instrument; Kaleidoscope centers on the bounding box. This is a ×10 migration of effect-local geometry code — the architecture must make the per-effect change small and uniform (a shared "scene context" the runtime hands each effect), or the migration cost explodes.
- **Group C — Cross-window synchronization (FR9–FR11):** The engine becomes the single time authority (FR9); audio state is already engine-broadcast (FR10, nearly free); stochastic consistency (FR11) is the open mechanism fork — master-scene+slice vs. deterministic replication — deliberately deferred to this document.
- **Group D — Topology response (FR12–FR13):** Rides the existing `MonitorsChanged` → coordinator re-sync path; scene-space re-derivation attaches to an existing seam, no new trigger.
- **Group E — Validation (FR14–FR16):** The Layout Simulator's curated scenarios are the acceptance matrix; the headless render hook must capture unified-scene geometry deterministically, which constrains the design to keep viewport mapping GPU-free and pure.

**Non-Functional Requirements:**

- **NFR1 (bounded cost):** render cost ∝ per-monitor pixels; simulation must not scale with desktop area beyond continuity needs — rules out naive "render the whole desktop everywhere."
- **NFR2 (fidelity invariant):** unification lives in effect/scene code fed by existing per-monitor payloads; bridge changes mirrored in `src/Engine/Bridge/`.
- **NFR3:** zero licensing/packaging impact. **NFR4:** suites stay green, new coverage for viewport math. **NFR5:** one window's crash/reload must not stall or desync the rest — sync design must be stateless-recoverable (a reloaded window must rejoin the scene from the next payload, not from accumulated state).

**Scale & Complexity:**

- Primary domain: Windows desktop GPU rendering — C#/WPF engine + N WebView2/WebGL (Three.js r184) effect windows
- Complexity level: medium (single subsystem, high algorithmic subtlety in cross-window determinism)
- Estimated architectural components touched: ~6 (effect runtime, 10 effect modules, bridge payload, coordinator config push, simulator surfaces, headless render hook)

### Technical Constraints & Dependencies

- **No shared GL context across windows** — each effect window is an independent WebView2/WebGL context; "one scene" must be achieved by construction (shared inputs → identical state) or by authority (one renderer, sliced output). WebView2's high-bandwidth escape hatch (`CreateSharedBuffer`) exists but current per-frame traffic is ~2 KB JSON — staying on the JSON bridge is the default.
- **Per-window vsync:** `setAnimationLoop` runs at each monitor's compositor rate; mixed-Hz desks (60/144) get different frame counts per second. The shared clock must therefore be *engine timestamps in the frame payload*, not frame counting.
- **Bridge threading:** all `PostWebMessageAsJson` calls marshal to the WPF dispatcher thread; messages are in-order per window but cross-window simultaneity is not guaranteed by the transport — "within one frame" (Goal 2) tolerance absorbs this, but the design should not require tighter cross-window ordering.
- **Existing seams to reuse:** `MonitorLayout.ComputeRelation` / `WindowConfigPayload` (per-window geometry), `EngineCoordinator` re-sync path (topology), `SimulatorEffectSurface`/`IEffectSurfaceHost` (simulator parity), effects `manifest.json` + `Effect` module interface (per-effect migration surface).
- **Stack facts (verified research):** Three.js r184 (WebGL2-only, `three/addons`), Vite 8 multi-page build → `src/Engine/wwwroot`, effects run as `ShaderMaterial` fullscreen-triangle passes with uniforms mutated in place — scene-space migration is largely a uniforms/coordinate-convention change per effect.
- **Brownfield guardrails carried forward:** fidelity invariant (simulator swaps seams, never forks pipeline), Release build must strip nothing new (feature is production code, unlike Epic 10), Free/Premium untouched.

### Cross-Cutting Concerns Identified

1. **Engine-authoritative scene time** — replaces per-window `THREE.Clock` everywhere; affects runtime, all 10 effects, pause/resume/reload paths (NFR5), and the simulator.
2. **Deterministic simulation discipline** — whatever FR11 mechanism wins, stochastic code (particle spawns, ripple drops, embers) must become reproducible functions of (seed, scene time, geometry); this is a coding-standard for every current and future effect.
3. **Scene-geometry distribution** — every window needs the full desktop bounding box + its own viewport rect (a `WindowConfigPayload` extension), re-pushed on every topology change; C# DTO and TS type must move in lockstep.
4. **Degenerate-case identity** — single-monitor output must be pixel-stable across the migration (golden-frame regression via the headless hook).
5. **Performance budget enforcement** — per-effect scene-space cost rules (e.g., particles culled to viewport + margin, sims at bounded resolution independent of desktop size) need to be stated once, architecturally, not re-derived per effect.

## Starter Template Evaluation

### Primary Technology Domain

Windows desktop GPU rendering — brownfield extension of the existing AmbientFx codebase. **No starter template applies and none was evaluated**: the foundation is the shipped product.

### Selected Foundation: the existing AmbientFx codebase

**Rationale:** This feature modifies the effect-rendering subsystem of a feature-complete, monetized product. Every architectural decision a starter would make (language, build, testing, structure) is already made, shipped, and verified. Introducing new scaffolding or dependencies would violate NFR3 (zero packaging impact) for no benefit.

**Foundation decisions fixed in place (not revisitable in this feature):**

- **Language & Runtime:** C# 12 / .NET 8 (`net8.0-windows10.0.22621.0`, x64) engine; TypeScript 6 web layer
- **Rendering:** Three.js r184 (WebGL2, `ShaderMaterial` fullscreen-triangle runtime, one canvas per WebView2 window)
- **Build Tooling:** Vite 8 multi-page (`control.html` + `effects.html`) → `src/Engine/wwwroot`, served via WebView2 virtual-host mapping; MSBuild/`dotnet` for the engine; Velopack for Release packaging
- **Testing:** xUnit + Moq (engine), Vitest 4 + happy-dom (web); simulator headless render hook for deterministic geometry assertions
- **Code Organization:** `src/Engine/` (Capture/Processing/Hosting/Bridge/Services/Simulator), `web/src/` (control/effects/shared) — new scene code slots into `web/src/effects/shared/` and `src/Engine/Bridge/`
- **Bridge:** typed JSON envelope over `PostWebMessageAsJson` / `postMessage`; DTOs defined in C# and mirrored in `bridge.ts` — the contract this feature extends (never forks)

**New dependencies required by this feature: none.** The scene model, sync, and per-effect migration are all expressible in the existing stack.

**Note:** No initialization story exists for this feature; implementation begins directly in the existing repo.

## Core Architectural Decisions

### Decision Priority Analysis

**Critical decisions (block implementation):** D1 scene realization model, D2 scene clock, D3 stochastic mechanism, D4 geometry distribution — all resolved below.
**Deferred decisions:** physical-unit mapping (PRD OQ1b — v1 ships logical coordinates; the scene-space abstraction below keeps the upgrade localized to one transform); bezel compensation (PRD OQ1, post-v1).

### D1 — Scene realization: Deterministic replication *(over master-scene + slice)*

Every effect window computes scene state as a **pure function of (scene time, scene seed, scene geometry, audio payload)** and renders only its own viewport. No pixels cross any boundary; windows never communicate with each other.

- **Rationale:** No shared GL context exists across WebView2 windows, so master-scene requires pixel transport (`CreateSharedBuffer` at desktop-resolution × 60 fps) — violating the system's founding "tiny bridge, never frames" principle and concentrating failure in one renderer. Replication instead exploits what the effects already are: procedural shader passes and stateless GPU particles, where identical inputs *guarantee* identical output. Continuity across bezels holds by construction: adjacent windows sample the same field at adjacent scene coordinates.
- **Consequence — the determinism rule (binding for all current and future effects):** an effect's visual state must be **analytic** (recomputable from `(sceneTime, seed, geometry, audio)` alone) or **bounded-window** (derived from a fixed window of recent shared payloads, e.g. beat history for ripple rings). Open-ended accumulated state (ping-pong sim buffers that never forget) is prohibited in scene-spanning effects — replicas would diverge and NFR5 recovery would break. Implementation must audit each of the 10 effects against this rule; any accumulator found is refactored to analytic/bounded form.
- **Affects:** all 10 effect modules, effect runtime, simulator surfaces (which become plain additional replicas — FR14 parity is automatic).

### D2 — Scene clock: Extrapolated engine time

`FramePayload.t` (engine monotonic ms — already in the contract) is the sole time authority. Each window keeps `sceneTime = lastPayload.t + (performance.now() − receivedAt)`, re-converging on every payload (~60 Hz). Per-window `THREE.Clock` is removed from effect logic (retained only for render-loop bookkeeping like FPS throttling).

- **Rationale:** per-window `rAF` runs at each monitor's own compositor rate (60/144 mixed desks); frame counting can never agree. Extrapolation gives smooth motion at any refresh rate with worst-case cross-window divergence ≈ one payload interval — inside Goal 2's one-frame tolerance. Pause/resume/reload need no special handling: the next payload restores truth (NFR5).
- **Affects:** effect runtime (`EffectRuntime`), all effects (uniform `uSceneTime`), simulator.

### D3 — Stochastic consistency: Engine seed + stateless hash

The engine adds a `sceneSeed` (per session, regenerated on topology change) to the config payload. Every random quantity in every effect is computed as `hash(seed, elementId, timeKey)` — no sequential RNGs anywhere in scene-spanning code. Beat-derived events (ripple drops) are computed deterministically from the shared audio payload each window already receives byte-identically.

- **Rationale:** hash-based randomness is order-independent — any window evaluates any element at any time and agrees with every other window, with zero coordination. It is also directly unit-testable as pure functions (NFR4) and already the house style (10.1's synthetic patterns are pure functions of `(x, y, frameIndex)`).
- **Affects:** effects with stochastic elements (particles, ripple, fire embers, rain, nebula stars); a shared GLSL/TS hash utility in `web/src/effects/shared/`.

### D4 — Scene geometry distribution: `WindowConfigPayload` extension

`WindowConfigPayload` gains `scene: { bounds: Rect, viewport: Rect, seed: number }` — desktop bounding box and this window's rect, **logical (OS virtual-desktop) coordinates** per PRD A2. Defined once in C# (`src/Engine/Bridge/`), mirrored in `bridge.ts`, re-pushed through the existing `MonitorsChanged` → coordinator re-sync path (FR12/13 need no new trigger). Single-monitor: `bounds == viewport`, and the scene→local transform is identity — FR4's degenerate case is structural, not special-cased.

- **Rationale:** rides the exact seam Edge Glow's relation data already uses; keeps the v1 logical-mapping decision in one place (a future physical-unit upgrade changes only how the engine computes `bounds`/`viewport`, not the effect code).
- **Affects:** `src/Engine/Bridge/`, `EngineCoordinator` config push, `bridge.ts`, effect runtime.

### Decision Impact Analysis

**Implementation sequence implied:** (1) D4 payload extension + scene transform in the runtime → (2) D2 clock swap → (3) D3 hash utility → (4) per-effect migration under the D1 determinism rule (audit accumulators first) → (5) golden-frame verification.
**Cross-component dependencies:** D1 depends on D2+D3 (replication is only sound if time and randomness agree); D2/D3 both ride D4's payload work; the simulator inherits everything through `IEffectSurfaceHost` with no additional design.

## Implementation Patterns & Consistency Rules

### Critical Conflict Points Identified

Seven areas where implementing agents could silently diverge: coordinate conventions, time units/precision, the hash function, uniform naming, bridge DTO evolution, determinism enforcement, and fallback behavior.

### Coordinate Conventions (the #1 divergence risk)

- **Scene space** = OS virtual-desktop **logical pixels, Y-down, origin at desktop (0,0)** — exactly what `MonitorInfo`/`WindowConfigPayload` already carry. Negative coordinates are valid. No normalization at the payload level.
- **Shader scene UV** = `(scenePx − bounds.min) / bounds.size`, **Y-up** (WebGL convention). The Y-flip and normalization happen in **one place** — the shared GLSL helper — never per-effect.
- Rule: an effect module may only consume scene coordinates through the shared helper's functions (`sceneUvFromLocal(vUv)`, `sceneAspect()`, etc.). Hand-rolled transforms are a review-blocking defect.

### Time & Precision Pattern

- `sceneTime` is **seconds (float64 in TS, float uniform in GLSL) since `sceneEpoch`**, where `sceneEpoch` is set by the engine at session start and **rebased on every config push** (topology change). Payload `t` stays ms — conversion happens once in the runtime.
- Rationale: raw ms-since-boot in a float32 uniform loses sub-frame precision within hours; an epoch-rebased value stays small. All periodic effects must tolerate epoch rebase (they already reset on topology change per FR12).
- Prohibited in effect code: `Date.now()`, `performance.now()`, `THREE.Clock` — scene time arrives only via the runtime.

### Randomness Pattern

- **One hash implementation**, defined twice, verified identical: `web/src/effects/shared/sceneHash.ts` (TS) and a matching GLSL chunk. Signature: `hash(seed: uint, elementId: uint, timeKey: uint) → float [0,1)`. A Vitest parity test evaluates both on a fixture table.
- `Math.random()` is prohibited in effect modules (enforced by lint rule / grep test). Element IDs are stable indices (particle index, LED index, ring index), never insertion order.

### Uniform & Naming Pattern

- Scene uniforms, identical names in every effect: `uSceneBounds` (vec4 x,y,w,h), `uSceneViewport` (vec4), `uSceneTime` (float, seconds), `uSceneSeed` (uint/float). The runtime injects them; effects declare but never set them.
- New shared files live in `web/src/effects/shared/` (`sceneSpace.ts`, `sceneSpace.glsl.ts`, `sceneHash.ts`); C# side in `src/Engine/Bridge/ScenePayload.cs`. camelCase JSON, PascalCase C#, camelCase TS — per existing bridge convention.

### Bridge Evolution Pattern

- `scene` block is an **additive, optional** field on `WindowConfigPayload` — v1 consumers that don't read it are unaffected; the TS type marks it optional. C# DTO and `bridge.ts` change in the **same commit**, mirrored field-for-field (standing Epic 7/8 guardrail).
- **Fallback rule:** if `scene` is absent (stale engine, tests, dev server), the runtime synthesizes `bounds = viewport` — identity transform, today's per-monitor behavior. Fallback is the degenerate case, not a second code path.

### Determinism Enforcement Pattern

- Per-effect migration checklist (applies to all 10, verified in review): no `Math.random`/`Date.now`/`THREE.Clock`; no unbounded accumulated state (ping-pong buffers must be refactored to analytic or bounded-window form); all stochastic values via `sceneHash`; all geometry via `sceneSpace` helpers.
- **Replication test pattern:** for each migrated effect, a Vitest test computes the effect's uniform state for two adjacent synthetic viewports at the same `sceneTime` and asserts boundary agreement (shared-edge values equal). This is the unit-level proxy for Goal 1's visual continuity.

### Performance Pattern (NFR1 enforcement)

- Simulation work scales with **viewport pixels + fixed margin**, never desktop area: particles evaluated in the vertex shader are cheap everywhere, but any CPU-side per-element loop must cull to `viewport + margin` before iterating. Sim-texture resolution (if any bounded-window effect keeps one) is capped at a constant independent of desktop size.

### Enforcement Guidelines

**All AI agents MUST:** consume scene data only via the shared helpers; keep C#/TS payload mirrors in lockstep in the same commit; add the boundary-agreement test with every effect migration; leave Edge Glow, capture, licensing, and the bridge envelope untouched.
**Verification:** lint/grep test for prohibited APIs in `web/src/effects/`; the parity fixture test; golden single-monitor frames via the simulator headless hook before/after each migration.

**Anti-patterns:** per-effect coordinate math ("I'll just flip Y here"); frame-count-based animation; seeding from window identity (breaks replication); special-casing single-monitor instead of relying on identity transform.

## Project Structure & Boundaries

### Delta Project Tree (NEW / UPDATE against the existing repo)

```
src/Engine/
  Bridge/
    EngineMessages.cs                UPDATE — WindowConfigPayload gains optional ScenePayload
                                     (bounds, viewport, seed, epoch); serializer untouched
  (EngineCoordinator.cs)             UPDATE — compute scene bounds from MonitorLayout; include
                                     ScenePayload in every window config push; regenerate seed +
                                     rebase epoch on topology change (existing re-sync path)

web/src/
  shared/
    bridge.ts                        UPDATE — mirror ScenePayload on WindowConfigPayload (optional)
  effects/
    shared/
      sceneSpace.ts                  NEW — scene rect math, local↔scene transforms, identity
                                     fallback when scene payload absent (pure, unit-tested)
      sceneSpace.glsl.ts             NEW — GLSL chunk: scene uniforms + sceneUvFromLocal(),
                                     the ONLY place Y-flip/normalization happens
      sceneHash.ts                   NEW — hash(seed, elementId, timeKey) TS + GLSL twins,
                                     parity-fixture tested
      sceneClock.ts                  NEW — extrapolated engine clock (payload.t → sceneTime
                                     seconds since epoch)
      sceneSpace.test.ts             NEW — viewport math, identity degenerate case
      sceneHash.test.ts              NEW — TS/GLSL parity fixtures
      sceneBoundary.test.ts          NEW — adjacent-viewport boundary-agreement harness
                                     (shared by all 10 effect migration tests)
    runtime (effects entry)          UPDATE — inject uScene* uniforms; remove THREE.Clock from
                                     effect-visible time; wire sceneClock
    plasma/    aurora/    nebula/    UPDATE ×10 — shaders.ts samples fields in scene UV;
    particles/ fire/      rain/                  index.ts consumes sceneSpace/sceneHash;
    ripple/    audio-bars/                       stochastic elements keyed by stable ids
    waveform/  kaleidoscope/
    edge-glow/                       UNTOUCHED — reference behavior

docs/
  SIMULATOR.md                       UPDATE — unified-rendering note (FR16)
  (user guide)                       UPDATE — unified-rendering section (FR16)
```

No new top-level directories, no new packages, no build-config changes. Simulator code: **zero planned changes** — `SimulatorEffectSurface` receives the same extended payload through the same factory seam.

### Architectural Boundaries

- **Bridge boundary (C# ⇄ TS):** the only cross-language surface touched is the optional `scene` block on `WindowConfigPayload`. Envelope, commands, and `frame` payload are unchanged. Mirrors move in the same commit.
- **Engine boundary:** the engine computes *geometry and identity* (bounds, viewport, seed, epoch) and remains ignorant of effect internals. No effect logic in C#.
- **Runtime ⇄ effect boundary:** the runtime owns time (`sceneClock`) and uniform injection; effects own only their field/composition math expressed in scene UV. Effects never touch the bridge, wall clocks, or window identity.
- **Untouchable surfaces:** Edge Glow, capture, `LedProjection`, licensing/entitlements, simulator internals, Velopack packaging.

### Requirements → Structure Mapping

| Requirement | Lands in |
|---|---|
| FR1–FR4 scene model | `sceneSpace.ts` / `.glsl.ts`, `EngineMessages.cs`, coordinator push |
| FR5 field effects | 7 effect dirs (shaders in scene UV) |
| FR6 Bars/Waveform desk-wide | `audio-bars/`, `waveform/` (frequency/time axis over scene width) |
| FR7 Kaleidoscope | `kaleidoscope/` (center = scene bounds center) |
| FR8 palette single-source | unchanged (`frame` payload already global) |
| FR9–FR11 sync | `sceneClock.ts`, `sceneHash.ts`, seed/epoch in coordinator |
| FR12–FR13 topology | existing re-sync path + seed/epoch regeneration |
| FR14–FR15 validation | simulator scenarios (no code change) + `sceneBoundary.test.ts` + headless-hook golden frames |
| FR16 docs | `docs/SIMULATOR.md`, user guide |

### Data Flow

`MonitorLayout` → coordinator computes `ScenePayload` → config push (per window, on start + topology change) → runtime stores scene rect + seeds `sceneClock`/uniforms → per `frame` payload: clock re-converges, audio uniforms update → shaders sample shared fields at scene UV → each window draws only its viewport. Reload/crash: window reinitializes from the next config/frame pair — no session state.

## Architecture Validation Results

### Coherence Validation ✅

**Decision Compatibility:** D1 (replication) is only sound given D2 (shared time) + D3 (shared randomness), and both ride D4's payload — the dependency chain is explicit and acyclic. No decision contradicts the foundation constraints (no shared GL context, tiny bridge, UI-thread marshaling). The extrapolated clock's worst-case cross-window divergence (≈ one payload interval, ~16 ms) sits inside Goal 2's one-frame tolerance.

**Pattern Consistency:** The patterns operationalize the decisions one-for-one — coordinate/time/hash conventions make D1's purity achievable; the fallback rule makes FR4's degenerate case structural; the boundary-agreement test makes Goal 1 unit-checkable.

**Structure Alignment:** All new code lands in existing homes (`effects/shared/`, `Bridge/`); no boundary is crossed that wasn't already a seam. Simulator parity requires zero simulator changes — validated against the fidelity invariant.

### Requirements Coverage Validation ✅

**FR coverage:** FR1–FR4 → D4 + `sceneSpace`; FR5–FR7 → per-effect migration under D1; FR8 → already-global `frame` payload (no change); FR9–FR11 → D2 + D3; FR12–FR13 → existing re-sync + seed/epoch regeneration; FR14–FR15 → simulator scenarios + boundary tests + headless hook; FR16 → docs updates. **All 16 FRs have architectural support.**

**NFR coverage:** NFR1 → performance pattern (viewport-bounded work); NFR2 → additive optional payload, same-commit mirroring; NFR3 → no new packages/packaging changes; NFR4 → four new test files + per-effect tests; NFR5 → stateless-by-construction recovery (a reloaded window rejoins from the next config/frame pair).

### Gap Analysis Results

**Critical gaps: none.**

**Important gaps (become the first implementation stories, not architecture rework):**
1. **The per-effect determinism audit has not been executed.** D1's rule covers both outcomes (analytic or bounded-window refactor), but whether plasma/ripple/fire actually carry accumulated ping-pong state is unverified against the real shaders. Until audited, the per-effect migration effort is a range, not a number. → *First implementation story.*
2. **Performance baseline (PRD A1) unmeasured.** Goal 4's counter-metric needs today's fps recorded per effect before any migration lands. → *Part of the first story.*

**Minor gaps:** pixel-level effect regression is not automatable (the headless hook captures deterministic geometry, not GPU output — by design); single-monitor GPU invariance relies on the boundary tests + owner spot-check, per PRD Goal 3. Bars/Waveform readability on vertical stacks (PRD A3) is deferred to simulator visual review, as the PRD intends.

### Architecture Completeness Checklist

**Requirements Analysis:** [x] context analyzed · [x] scale/complexity assessed · [x] constraints identified · [x] cross-cutting concerns mapped
**Architectural Decisions:** [x] critical decisions documented (versions per foundation) · [x] stack fully specified · [x] integration patterns defined · [x] performance addressed
**Implementation Patterns:** [x] naming · [x] structure · [x] communication · [x] process patterns documented
**Project Structure:** [x] delta tree defined · [x] boundaries established · [x] integration points mapped · [x] requirements→structure mapping complete

### Architecture Readiness Assessment

**Overall Status: READY FOR IMPLEMENTATION** (all 16 items verified; no critical gaps — the two important gaps are sequenced as the first implementation work)
**Confidence Level: high** — the design leans on mechanisms already proven in this codebase (payload-driven uniforms, pure-function determinism, existing re-sync seam)

**Key strengths:** replication exploits what the effects already are; single-monitor invariance is structural; the simulator validates for free; zero new dependencies.
**Future enhancement areas:** physical-unit mapping (OQ1b) isolated to one transform; bezel compensation; CI golden-image suite when regression risk grows.

### Implementation Handoff

**AI Agent guidelines:** follow the decisions exactly; consume scene data only via shared helpers; mirror payloads same-commit; never touch Edge Glow, capture, licensing, or the simulator.
**First implementation priority:** the determinism audit of all 10 effects + per-effect fps baseline capture — it converts the two important gaps into facts before any migration begins.
