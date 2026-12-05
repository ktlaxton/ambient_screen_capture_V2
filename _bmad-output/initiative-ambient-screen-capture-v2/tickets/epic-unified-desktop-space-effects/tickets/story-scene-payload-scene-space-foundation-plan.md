---
ticket: 2
status: done
type: feature
route: full
risk: low
v6_key: "11-2-scene-payload-scene-space-foundation"
---

**Traces:** R1, R2, R3, R4, R12, R13

# Story 11.2: Scene Payload & Scene-Space Foundation

Status: review

## Story

As a developer,
I want every effect window to receive its position within the desktop-space scene and consume it through shared helpers,
so that all later migrations use one verified coordinate model.

## Acceptance Criteria

1. **Given** the engine composes a `WindowConfigPayload`, **When** it is pushed, **Then** it carries an optional `scene` block `{bounds, viewport, seed, epoch}` in OS logical coordinates, defined in `EngineMessages.cs` and mirrored in `bridge.ts` in the same commit **And** xUnit covers bounds computation across the curated topologies (negative coords, gaps, portrait, mixed-DPI).
2. **Given** a topology change fires the existing `MonitorsChanged` re-sync, **Then** every window receives a recomputed scene block with a regenerated seed and rebased epoch — no new trigger, no app restart (FR12–13). **And** switching the source monitor (no topology change) does NOT regenerate the seed or rebase the epoch — scene state survives a source switch, verified by test (FR12's non-reset rule).
3. **Given** `web/src/effects/shared/sceneSpace.ts` + `sceneSpace.glsl.ts`, **Then** they are the only home of scene↔local transforms and the Y-flip; the runtime injects `uSceneBounds`/`uSceneViewport` uniforms **And** Vitest covers the transform math including gap and negative-origin cases.
4. **Given** a payload with no `scene` block (tests, dev server, stale engine), **Then** the runtime synthesizes `bounds = viewport` and all transforms are identity — verified by test (FR4's degenerate case).
5. **Given** the full suites, **Then** xUnit + Vitest are green and no effect's rendered output changes yet (golden frames from 11.1 still match).

## Tasks / Subtasks

- [x] Task 1: C# scene payload (AC: 1)
  - [x] `ScenePayload` + `SceneRect` in `src/Engine/Bridge/EngineMessages.cs`; optional `Scene` on `WindowConfigPayload`
  - [x] New pure `src/Engine/Services/SceneLayout.cs` — `ComputeBounds` (union of positive-area monitors) + `RectOf`
  - [x] `EngineCoordinator.BuildWindowConfigFor` includes `Scene = BuildScenePayload(monitor)` — every push path inherits it
  - [x] xUnit `Signal/SceneLayoutTests.cs` (14 tests): 3-wide/negative origin, gapped, vertical stack, portrait-flanked, mixed resolutions, diagonal, six-grid, degenerate/null inputs, single-monitor identity
- [x] Task 2: Scene era rules (AC: 2)
  - [x] `_sceneSeed`/`_sceneEpochMs` fields + `BeginNewSceneEra()`; called ONLY from `HandleMonitorsChangedOnUi` (before any windowConfig push)
  - [x] Epoch sourced from the frame timebase via `_latestFrameMs`, tracked in the existing `OnFrameReady` (no new coupling, no interface change)
  - [x] `StopPipeline()` resets epoch + latest-frame to 0 (the processing Stopwatch restarts at 0 on the next Start)
  - [x] xUnit `Coordinator/SceneEraTests.cs` (7 tests): bounds+viewport content, all windows share one era, non-zero seed, **source switch preserves seed/epoch**, topology change re-seeds and recomputes bounds, topology change re-seeds even when this window's own rect is unchanged, camelCase JSON round-trip
- [x] Task 3: TS mirror + shared scene helpers (AC: 3, 4)
  - [x] `SceneRect`/`ScenePayload` mirrored in `web/src/shared/bridge.ts`; `scene?: ScenePayload | null` on `WindowConfigPayload` (additive, optional — same commit as the C# DTO)
  - [x] `web/src/effects/shared/sceneSpace.ts` — `SceneView`, `resolveSceneView` (3-tier fallback), `sceneViewOf`, `sceneUvFromLocalUv`, scene-pixel helpers, `sceneAspect`, `viewportUvExtent`, `sceneUniformValues`, `sceneViewChanged`
  - [x] `web/src/effects/shared/sceneSpace.glsl.ts` — `SCENE_UNIFORM_DECLS` + `SCENE_SPACE_GLSL` (`sceneUvFromLocal`, `scenePixelFromLocal`, `sceneAspectRatio`); the ONLY GLSL home of the Y-flip/normalization
  - [x] Host injection: `EffectContext.scene?: SceneView` (optional → no construction site breaks), resolved once in `EffectHost` and passed at `create()`
  - [x] Vitest `sceneSpace.test.ts` (20 tests): identity for identity views (incl. negative origin), 3-wide middle-third mapping, **shared-boundary agreement**, gap-as-unsampled-scene, vertical stack Y-up banding, pixel round-trip, aspect/extent/uniform values, change detection, fallback tiers, non-finite payload survival, GLSL/TS pairing guard
- [x] Task 4: Regression proof (AC: 5)
  - [x] `npx tsc -b` clean; Vitest 281 → **301** (+20); xUnit 548 → **569** (+21)
  - [x] Re-rendered all 10 Story 11.1 goldens through the headless hook: **10/10 byte-identical** → no rendered-output change

## Dev Notes

### What the code actually looked like (read before editing)

- `WindowConfigPayload` (`src/Engine/Bridge/EngineMessages.cs:122`) already carried `Monitor`/`Source`/`Relation`; the scene block is purely additive beside them. Bridge JSON is `JsonSerializerDefaults.Web` (camelCase, case-insensitive) via `BridgeJson` — no attribute work needed.
- **Every** windowConfig push funnels through `EngineCoordinator.BuildWindowConfigFor` (used by `BuildSpecs` :347, the source-switch path :482, `PushWindowConfigs` :989, and `BuildWindowConfigForId` :1006), so adding the scene there covered all four paths at once. The unknown-monitor fallback in `BuildWindowConfigForId` deliberately leaves `Scene` null → web identity fallback.
- `HandleMonitorsChangedOnUi` refreshes `_monitors` then re-pushes; `BeginNewSceneEra()` is called immediately after the refresh so the new era is in place before `BuildSpecs`/`PushWindowConfigs` run.
- **Frame timebase:** `FramePayload.T` comes from a `Stopwatch` in `DataProcessingService` (`:429`, started `:136`) that **restarts at 0 on each pipeline start** (Start is idempotent while running, so only a real stop→start restarts it). Hence `StopPipeline` resets the epoch to 0; otherwise `sceneTime` would go negative after a disable/enable cycle. `ApplyEnabledState` must NOT rebase — it runs on source switches too (`:418`).
- **Effects receive context only at `create()`** (`EffectHost.swapTo` → `module.create({canvas, windowConfig, preview})`); there is no central runtime owning materials — each effect owns its own renderer/`ShaderMaterial`. See deviation D1 below.

### Deviation D1 — how "the runtime injects the uniforms" was realized

The architecture assumed a shared runtime that owns materials and can push uniforms. This codebase has no such object: `EffectHost` owns the *instance*, and each effect owns its renderer and uniforms. Implemented in the same spirit via one shared path instead of per-effect parsing:

- the host resolves the `SceneView` **once** and hands it to every effect via `EffectContext.scene`;
- `sceneUniformValues(view)` produces the exact `uSceneBounds`/`uSceneViewport` vec4s;
- `SCENE_UNIFORM_DECLS` + `SCENE_SPACE_GLSL` supply the declarations and the single transform implementation.

Effects declare and consume; they never compute the mapping. No effect consumes them yet (11.4–11.6), which is why rendered output is unchanged. `EffectContext.scene` is optional so gallery previews and existing tests keep compiling.

### Deviation D2 — extra fix beyond the ACs (required for FR12 to work end-to-end)

`EffectHost.handleWindowConfig` recreated the instance only when the relation, source rect, or **this** monitor's rect changed. A monitor appearing elsewhere on the desk changes the scene bounds and the era's seed/epoch while leaving all three of those identical — the effect would have kept sampling a stale desktop with no visible trigger. `sceneViewChanged(prevScene, next)` is now part of `layoutChanged`. Covered by `SceneEraTests.TopologyChange_ReSeeds_EvenWhenThisWindowsOwnRectIsUnchanged` on the engine side; the host-side behaviour is exercised by the existing host tests plus the new change-detection unit tests.

### Conventions established (binding on 11.3–11.6)

- **Scene space** = virtual-desktop device px, Y **down**, negative origins valid (identical to `MonitorInfo`). **Scene UV** = bounds-normalized 0..1, Y **up**. The flip happens once, in `sceneUvFromLocalUv` / `sceneUvFromLocal`.
- Effects must obtain their view with `sceneViewOf(ctx)` and must not read `ctx.windowConfig.scene` directly.
- `identity === true` (single monitor, or any payload-less path) makes every transform the identity — FR4 is structural, not a branch.
- `seed === 0` / `epoch === 0` mean "unknown"; the engine never emits seed 0 (`NewSceneSeed` starts at 1).

### Project Structure Notes

Matches the architecture's delta tree exactly, with one addition it did not name: `src/Engine/Services/SceneLayout.cs` (pure bounds math), placed beside `MonitorLayout.cs` and tested beside `MonitorLayoutTests.cs` in `tests/Engine.Tests/Signal/`. No new packages; no changes to capture, licensing, packaging, simulator internals, or any effect module.

### References

- [Source: _bmad-output/initiative-ambient-screen-capture-v2/archive-v6/epics.md#Story 11.2] — ACs
- [Source: _bmad-output/initiative-ambient-screen-capture-v2/architecture-ambient_screen_capture_V2/architecture-ambient_screen_capture_V2.md#Core Architectural Decisions] — D2/D3/D4; [#Implementation Patterns] — coordinate/time conventions, bridge evolution + fallback rule
- [Source: docs/epic11-determinism-audit.md] — Story 11.1's map of today's time flow and the effect contract
- Code: `src/Engine/Bridge/EngineMessages.cs`, `src/Engine/Services/{SceneLayout,EngineCoordinator}.cs`, `web/src/shared/bridge.ts`, `web/src/effects/shared/sceneSpace*.ts`, `web/src/effects/types.ts`, `web/src/effect-host/host.ts`

## Dev Agent Record

### Agent Model Used

claude-fable-5 (main thread; the first subagent attempt was terminated by a session limit before writing any code — working tree was verified clean before restarting)

### Debug Log References

- `dotnet build src/Engine -c Debug` → succeeded (1 pre-existing WFAC010 manifest warning, unrelated)
- `npx tsc -b` → one real error caught and fixed: unused `ZERO_RECT` const in `sceneSpace.ts` (TS6133)
- `npx vitest run` → 14 files, 301 tests passed
- `dotnet test -c Debug` → 569 passed, 0 failed
- Golden re-render (10 fixtures through `--simulator-render`) → 10/10 hashes identical to `tests/goldens/epic11-baseline/goldens/`

### Review Cycle 1 — findings fixed (adversarial review, 2026-07-25)

Verdict was CHANGES-REQUESTED (0 critical; the transform math and the core era rule were independently verified correct). All findings addressed:

- **major — epoch race in `StopPipeline`.** `_latestFrameMs` was zeroed *before* `_processing.Stop()`, so an in-flight frame could rewrite it after the reset; a topology change soon after the next start would then set the epoch to a stale multi-second value while the Stopwatch was back near 0. **Fixed** by removing era mutation from `StopPipeline` entirely and rebasing on the genuine stopped→started transition in `ApplyEnabledState` (where `Stop()` has already joined the tick loop, so nothing can write afterwards).
- **major — a source switch could mutate the era.** Switching to a missing/empty monitor id takes the "enabled but no usable source" branch, which calls `StopPipeline` — which used to zero the epoch — while live windows were still receiving pushes. That is precisely the reset FR12 forbids. **Fixed** by the same change; new test `SourceSwitchToAMissingMonitor_LeavesTheEraAlone` asserts every scene block pushed on that path carries the untouched seed/epoch.
- **major — AC3 "the runtime injects the uniforms".** `sceneUniformValues` had no non-test caller, leaving each effect to wire the uniforms itself. **Mitigated** with `createSceneUniforms(view)` / `updateSceneUniforms(uniforms, view)` — spread-in slots that mutate in place, so an effect's wiring is one spread plus one update call and the vec4 construction stays in one place. A true host-side injection remains impossible here because effects own their materials (deviation D1); this is the closest faithful realization.
- **minor — TS/GLSL clamp asymmetry.** TS divided by the raw extent while GLSL divided by `max(extent,1)`. **Fixed**: TS now clamps identically, with a test covering sub-pixel bounds.
- **minor — typo'd public helper** `scenedPixelFromLocalUv` → **`scenePixelFromLocalUv`** (matches its GLSL twin) before 11.3–11.6 bind to it.
- **minor — inaccurate comment** claiming tier 1 clamped bounds; reworded to what it actually does.
- **minor — missing tests.** Added: mixed-DPI topology (`ComputeBounds_MixedDpi_UsesTheDeviceRectsWindowsReports`), disable→enable epoch rebase (`DisableThenEnable_RebasesTheEpochToZero_MatchingTheRestartedFrameClock`), source-switch-to-missing-monitor, uniform slot create/update-in-place, sub-pixel clamp.
- **minor — File List** now records `web/tsconfig.tsbuildinfo` (tracked build artifact touched by `tsc -b`).
- Not changed: the reviewer's note that architecture text says "logical pixels" while the DTO says virtual-desktop device rects. Windows reports scaled (logical) rects in the shared desktop space, so these are the same numbers in practice and all ratio math is unaffected; the DTO comment states the concrete truth. Flagged for 11.3+ wording consistency rather than a code change.

### Review Cycle 2 — verification pass caught three real problems with my own fixes

A second independent verifier returned STILL-BROKEN. It was right on all three counts:

- **My clamp "fix" introduced the very divergence it was meant to remove.** `sceneUniformValues` clamped `uSceneViewport.zw` to `max(...,1)` while TS multiplied by the raw viewport extent, so for a sub-pixel viewport the shader computed 1.0 where TS computed 0.5 — the opposite direction from the original finding. **Fixed properly:** bounds are *divided* by, so both sides clamp them; viewport extents are only *multiplied* by, so neither clamps them. Now covered by a test that **ports the GLSL line-for-line into TS and asserts both agree** on the exact fixture that diverged — a real algebraic guard rather than the string match the verifier (correctly) dismissed as toothless.
- **Both of my new epoch tests were vacuous.** No test in the suite raises `FrameReady`, so `_latestFrameMs` was always 0, every epoch was 0, and "epoch preserved" asserted `0 == 0`. The verifier proved it by restoring the pre-fix code and watching them pass. **Fixed** with a `GiveTheEraANonZeroEpoch` helper (raise `FrameReady` with `T = 5000`, then fire a topology change so the era begins at 5000) plus a new `SourceSwitch_WhileFramesFlow_PreservesANonZeroEra`. **Verified the hard way:** I reverted the production fix and re-ran — `SourceSwitchToAMissingMonitor_LeavesTheEraAlone` now **FAILS** against pre-fix code (1 failed / 9 passed), then restored and confirmed green. The guard has teeth.
  - Honest note: `DisableThenEnable_RebasesTheEpochToZero…` and `SourceSwitch_WhileFramesFlow…` pass under both old and new code — the valid-source path was never broken, and a disable/enable cycle lands on epoch 0 either way. They lock correct behaviour rather than discriminating implementations; only the missing-monitor test guards the actual defect.
- **An over-strong comment.** It claimed `Stop()` joins the tick loop; the wait is bounded at 500 ms and skipped when called from the tick thread. **Reworded** to state exactly that.

**Final verification:** xUnit **573** passed (548 baseline, +25), Vitest **304** passed (281 baseline, +23), `tsc -b` clean, goldens **10/10 byte-identical**, no effect module touched.

### Completion Notes List

- All 5 ACs met. Test deltas: xUnit +21 (548→569), Vitest +20 (281→301); zero pre-existing tests modified.
- **No rendered-output change proven**, not assumed: the 11.1 goldens re-rendered byte-identically after every change in this story.
- Two documented deviations: **D1** — "runtime injects uniforms" realized through `EffectContext.scene` + `sceneUniformValues` + the GLSL chunk, because no central material-owning runtime exists in this codebase; **D2** — added scene-change detection to the host's instance-recreation trigger, an out-of-AC fix without which a third monitor appearing elsewhere would leave this window sampling a stale scene.
- Epoch semantics are tied to the processing `Stopwatch`, which restarts at 0 per pipeline start; `StopPipeline` resets the epoch to match. **11.3's `sceneClock` must tolerate `frame.t < epoch`** (clamp `sceneTime` at 0) for the brief window between a new era and the next frame.
- Deliberately NOT done here (belongs to 11.3): `sceneClock.ts`, `sceneHash.ts`, the boundary-agreement harness, and any effect migration.

### File List

**Modified**
- `src/Engine/Bridge/EngineMessages.cs` — `ScenePayload`, `SceneRect`, `WindowConfigPayload.Scene`
- `src/Engine/Services/EngineCoordinator.cs` — scene fields, `BuildScenePayload`, `BeginNewSceneEra`, `NewSceneSeed`, era rebase in `HandleMonitorsChangedOnUi`, epoch reset in `StopPipeline`, frame-time tracking in `OnFrameReady`
- `web/src/shared/bridge.ts` — `SceneRect`, `ScenePayload`, optional `scene` on `WindowConfigPayload`
- `web/src/effects/types.ts` — `EffectContext.scene?: SceneView`
- `web/src/effect-host/host.ts` — resolves/stores the scene view, passes it at `create()`, scene-aware recreation trigger

**Added**
- `src/Engine/Services/SceneLayout.cs`
- `tests/Engine.Tests/Signal/SceneLayoutTests.cs` (14 tests)
- `tests/Engine.Tests/Coordinator/SceneEraTests.cs` (7 tests)
- `web/src/effects/shared/sceneSpace.ts`
- `web/src/effects/shared/sceneSpace.glsl.ts`
- `web/src/effects/shared/sceneSpace.test.ts` (22 tests)

**Touched build artifact**
- `web/tsconfig.tsbuildinfo` (tracked; rewritten by `tsc -b`)

**Final counts:** xUnit 548 → **573** (+25) · Vitest 281 → **304** (+23) · goldens 10/10 identical

## Criteria from epics.md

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
