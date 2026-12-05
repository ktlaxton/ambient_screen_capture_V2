---
ticket: 1
status: done
type: chore
route: full
risk: low
baseline_revision: fa1a58614b3323a9cca78ad2bbafd7d3d59c0d69
v6_key: "11-1-determinism-audit-performance-baseline"
---

**Traces:** R4, R15

# Story 11.1: Determinism Audit & Performance Baseline

Status: review

<!-- Note: Validation is optional. Run validate-create-story for quality check before dev-story. -->

## Story

As a developer,
I want a verified audit of all 10 effects' state models and a recorded performance baseline,
so that migration work starts from facts — not assumptions — and the epic's counter-metrics are measurable.

## Acceptance Criteria

1. **Given** the 10 non-Edge-Glow effect modules, **When** the audit completes, **Then** a written report classifies each effect as analytic, bounded-window, or accumulator (with file:line evidence for any accumulator, `Math.random`, `THREE.Clock`, `Date.now`, or `performance.now` usage) **And** names the refactor approach for each violation.
2. **Given** each effect running on the current build, **When** baselines are captured, **Then** per-effect fps (via the existing FPS instrumentation) is recorded for 1080p and 4K single-monitor cases in the report (resolves PRD A1).
3. **Given** the simulator headless hook, **When** pre-change golden frames are captured for the deterministic geometry layer (single-monitor, fixed frame index, each effect's scenario), **Then** they are committed as the FR4/Goal 3 regression reference.
4. **Given** the audit report, **Then** it is saved under `docs/` (dev-facing) **And** no production code changes ship in this story.

## Tasks / Subtasks

- [x] Task 1: Static determinism audit of all 10 effect modules (AC: 1)
  - [x] For each of `plasma`, `aurora`, `nebula`, `rain`, `particles`, `fire`, `ripple`, `audio-bars`, `waveform`, `kaleidoscope` under `web/src/effects/`: read `index.ts` + `shaders.ts` fully; classify state model (analytic / bounded-window / accumulator); record every banned-API hit with file:line
  - [x] Verify the pre-scan findings below (particles, ripple) and sweep for anything the grep missed (e.g., seeded RNG helpers, module-level mutable state, `flowTime`-style phase randomization, CPU-side per-frame attribute writes)
  - [x] Confirm the "no render-target accumulators" finding (no `WebGLRenderTarget`/`setRenderTarget` in `web/src/effects/` — see Dev Notes) and state it explicitly in the report
  - [x] Audit `web/src/effect-host/` time flow: document that `loop.ts` derives `timeMs` from per-window rAF (the D2 replacement target) and where `render(timeMs, dtMs)` enters each effect
  - [x] For every violation, name the concrete refactor per architecture D1/D3 (e.g., particles' init-time `Math.random` seeding → `sceneHash(seed, particleIndex, k)`; ripple spawn x/y → hash of beat index; particles' `flowTime` random phase → seed-derived constant)
- [x] Task 2: Per-effect fps baseline capture (AC: 2) — methodology documented; **numeric capture = owner pending** (see Completion Notes)
  - [x] Use the existing FPS instrumentation (`web/src/effect-host/fps-overlay.ts`) on a real effect window; if simulator viewports are more practical, note methodology — but capture on the machine's real display path where possible *(overlay is visual-only: value is neither logged nor exposed via any payload — cannot be read programmatically; precise owner-runnable methodology written into the report instead)*
  - [x] Record fps for each of the 10 effects at 1080p and at 4K (or the machine's max; note actual resolution), uncapped or at the configured `maxFps` ceiling — record which *(table scaffolded in report with all cells marked "(pending)" — NO numbers fabricated; owner capture pending)*
  - [x] Tabulate in the report: effect × resolution × fps × capture conditions (GPU, driver, sim vs real window) *(table + conditions checklist in report, awaiting owner-measured values)*
- [x] Task 3: Golden-frame regression reference (AC: 3)
  - [x] Use `AmbientFx.exe --simulator-render <scenario> [--out <dir>]` (Story 10.5 hook; Debug build via `run-simulator.ps1 -NoBuild` conventions) to render single-monitor scenarios at a fixed frame index
  - [x] Capture one deterministic composite per effect configuration the hook supports; verify byte-stability across two runs before committing *(two full runs, 10/10 byte-identical via `cmp`)*
  - [x] Commit the goldens + a small README stating regeneration command and their role as the FR4/Goal 3 pre-change reference (suggested location: `tests/goldens/epic11-baseline/` or alongside existing test fixtures — match repo conventions found during implementation) *(placed at `tests/goldens/epic11-baseline/`; files staged in working tree — per session instructions no git commit was made)*
  - [x] IMPORTANT: the hook captures deterministic synthetic content + real `MonitorLayout.ComputeRelation` relations — NOT GPU effect pixels (10.5 completion notes). State this limitation in the README; GPU-look invariance remains an owner spot-check per PRD Goal 3.
- [x] Task 4: Write and place the audit report (AC: 1, 2, 4)
  - [x] Save as `docs/epic11-determinism-audit.md` with sections: per-effect classification table, violations with file:line, refactor plan per effect, fps baseline table, golden-frame inventory + regeneration instructions
  - [x] Confirm zero production-code diffs in this story (git status should show only the report, goldens, and any test-fixture README)

## Dev Notes

### Why this story exists (architecture mandate)

The architecture's validation section names two gaps that MUST become facts before any migration lands: (1) whether any of the 10 effects carries accumulated state that violates the D1 determinism rule, and (2) today's per-effect fps (PRD A1 assumption). This story converts both to evidence. It ships **no production code** — its outputs are a report, committed goldens, and certainty.

### Pre-scan findings (verify, then build on — do not re-discover from scratch)

A repo grep during story creation found (verify these are still accurate):

- `web/src/effects/particles/index.ts:107-114` — `Math.random()` seeds position/seed/props attributes at init (per-window divergence: every window gets a DIFFERENT particle population today). `:202` — `private flowTime = Math.random() * FLOW_WRAP` (random phase per window).
- `web/src/effects/ripple/index.ts:175-176` — `Math.random()` for ring spawn x/y (per-window divergence: rings spawn in different places on each monitor).
- **No hits** for `WebGLRenderTarget`/`setRenderTarget` anywhere in `web/src/effects/` — i.e., NO ping-pong/accumulator sims exist. Plasma/aurora/nebula/fire/rain/waveform/bars/kaleidoscope appear to be pure procedural `ShaderMaterial` passes (uniforms-driven). If the full read confirms this, the D1 "accumulator refactor" risk is CLOSED and the report should say so prominently.
- **No hits** for `THREE.Clock`/`Date.now`/`performance.now` inside `web/src/effects/` — time enters effects only via `render(timeMs, dtMs)` from the host loop. (`performance.now` in `web/src/effect-host/fps-overlay.ts:35,45` is host instrumentation, not effect logic — allowed, note it in the report.)

### Time architecture today (the D2 target — document, don't change)

- `web/src/effects/types.ts` — the `Effect` contract: `render(timeMs: number, dtMs: number)` (line 41); "Render-time globals every effect must respect" (line 5).
- `web/src/effect-host/loop.ts` — rAF-driven loop with accumulator-based FPS cap (comment at line 3); `requestAnimationFrame` at lines 69/87 → `timeMs` is per-window compositor time, NOT shared. This is precisely what Story 11.3's `sceneClock` replaces. The audit report should map exactly where `timeMs` originates and every consumer.
- `web/src/effect-host/host.ts:108-111` — `renderSafe(timeMs, dtMs)` wraps `instance.render(...)`.

### Constraints (binding, from architecture)

- **Untouchables:** Edge Glow (`web/src/effects/edge-glow/`) is the reference behavior — audit it only to confirm compliance, never modify. Capture, `LedProjection`, licensing, simulator internals, packaging: out of scope.
- **No new dependencies.** No web research required — the stack is pinned (Three.js r184, Vite 8, Vitest 4 per `docs/_build/research/web-stack.md`, verified 2026-06); this story adds no libraries.
- **Classification vocabulary (use exactly):** *analytic* = output recomputable from `(sceneTime, seed, geometry, audio)` alone; *bounded-window* = derived from a fixed window of recent shared payloads (e.g., beat history); *accumulator* = open-ended state that never forgets (prohibited; needs refactor plan).
- The audit's refactor plans must reference the shared utilities the next stories create: `sceneHash(seed, elementId, timeKey)` (11.3), `sceneSpace` helpers (11.2) — plan against them, do not implement them here.

### Simulator / headless hook usage

- Launch: `run-simulator.cmd` (builds Debug + `--simulator`); headless: `AmbientFx.exe --simulator-render <scenario-name-or-path> [--out <dir>]` — deterministic, GPU-free, fixed frame index; presets/curated scenarios are interchangeable scenario JSON (schema v2). [Source: docs/SIMULATOR.md#Automation hook]
- Per-effect scenarios: scenario v2 supports top-level `activeEffectId` and per-monitor `effect` — author 10 tiny single-monitor scenario files (one per effect) if none exist, as *test fixtures* (not product code; keep them under the goldens/fixtures folder, NOT in the shipped scenario library).

### Project Structure Notes

- Report → `docs/epic11-determinism-audit.md` (dev-facing docs live in `docs/`; precedent: `docs/SIMULATOR.md`).
- Goldens + fixtures → follow existing test-asset conventions (inspect `tests/` layout first); nothing under `src/Engine/wwwroot` (build output) and nothing behind `SIMULATOR_ENABLED` needs changing.
- Story tracking: this file lives at `_bmad-output/initiative-ambient-screen-capture-v2/tickets/epic-unified-desktop-space-effects/tickets/story-determinism-audit-performance-baseline-plan.md`; sprint status key `11-1-determinism-audit-performance-baseline`.

### Testing standards summary

- No new production tests required (no production code). Byte-stability of goldens must be demonstrated (run hook twice, diff) — that check can be a small script or a documented manual step in the report.
- Suites must remain green: run full xUnit (Debug, includes simulator tests — 544 at last count) + Vitest before finishing, proving the story changed nothing.

### References

- [Source: _bmad-output/initiative-ambient-screen-capture-v2/archive-v6/epics.md#Story 11.1] — story + ACs (canonical)
- [Source: _bmad-output/initiative-ambient-screen-capture-v2/architecture-ambient_screen_capture_V2/architecture-ambient_screen_capture_V2.md#Architecture Validation Results] — the two gaps this story closes; [#Core Architectural Decisions] — D1 determinism rule, D3 hash plan; [#Implementation Patterns & Consistency Rules] — banned APIs, classification rules
- [Source: _bmad-output/initiative-ambient-screen-capture-v2/prd-ambient_screen_capture_V2-2026-07-24/prd-ambient_screen_capture_V2-2026-07-24.md#Goals & Success Criteria] — Goal 3 (golden frames), Goal 4 + A1 (fps baseline)
- [Source: docs/SIMULATOR.md#Automation hook (headless render)] — `--simulator-render` usage and its geometry-not-GPU limitation
- [Source: docs/archive/epics-1-10/epic-10-layout-simulator.md] — fidelity invariant context; 10.5 render-hook completion notes
- Code: `web/src/effects/*` (10 modules, `index.ts` + `shaders.ts` each), `web/src/effects/types.ts:41`, `web/src/effect-host/loop.ts`, `web/src/effect-host/fps-overlay.ts`, `web/src/effects/registry.ts`, `web/src/effects/manifest.json`

## Dev Agent Record

### Agent Model Used

claude-fable-5 (subagent)

### Debug Log References

- Debug build: `dotnet build src/Engine -c Debug` — succeeded (first run; a later incidental rebuild triggered by `dotnet test` hit MSB3026/MSB3027 because a leftover Debug `AmbientFx.exe` (PID 3892, running since 20:45, repo `bin\Debug` path — a stale dev-session instance, not an installed copy) locked the output; it was stopped and the test run repeated clean).
- Golden capture: `AmbientFx.exe --simulator-render tests/goldens/epic11-baseline/fixtures/effect-<id>.json --out <dir>` run twice per fixture; `cmp` across runs: 10/10 byte-identical.
- Suites: `dotnet test tests/Engine.Tests -c Debug` → 548 passed / 0 failed / 0 skipped. `npm test` (web/, Vitest) → 281 passed (13 files) / 0 failed.
- `git status --porcelain` after all work: only `docs/epic11-determinism-audit.md`, `tests/goldens/`, and `_bmad-output/` (story tracking) are new; the pre-existing `docs/index.md` modification predates this story (present in the session's starting snapshot) and was not touched.

### Completion Notes List

- Ultimate context engine analysis completed - comprehensive developer guide created (2026-07-24). Pre-scan already located the likely-complete violation set (particles + ripple) and confirmed zero render-target accumulators — the audit's job is to verify exhaustively and put it in writing.
- AC1 DONE. All 10 `index.ts` + supporting `spectrum.ts` read in full; all `shaders.ts` swept. Pre-scan verified accurate and complete for banned APIs: `Math.random` only in `particles/index.ts:107-114,202` and `ripple/index.ts:175-176`; zero `THREE.Clock`/`Date.now`/`performance.now` in effects; zero `WebGLRenderTarget`/`setRenderTarget` anywhere in `web/src/effects/` (D1 render-target-accumulator risk CLOSED). NEW finding beyond the pre-scan: 7 effects (plasma, aurora, nebula, rain, fire, kaleidoscope, particles) carry CPU-side audio-modulated motion-clock integrators (`phase += dt·f(easedAudio)`) — path-dependent, never-forgetting, per-window divergent → classified **accumulator** and given refactor plan R1 (analytic phase from sceneTime + bounded audio term). Ripple + audio-bars = bounded-window; waveform = analytic. Convergent IIR easing (all effects, incl. Edge Glow reference) is bounded-window-equivalent and needs no refactor. Full evidence + R1–R6 refactor plans in `docs/epic11-determinism-audit.md`.
- AC2 PARTIAL — **owner capture pending** (flagged for review). The FPS instrumentation is a visual overlay only (`?fps=1`); the measured value is not logged and not in any status/bridge payload, so real-display numbers cannot be captured from this environment. Report contains the full per-effect table scaffold (all cells "(pending)"), a precise 5-step owner methodology (240-fps cap, `&fps=1` on the effects.html URL per `WebViewHelpers.cs:33`, both resolutions, conditions to record). No numbers were fabricated.
- AC3 DONE. 10 scenario-v2 single-monitor fixtures authored under `tests/goldens/epic11-baseline/fixtures/` (test assets, not shipped library); 10 goldens rendered via the Story 10.5 headless hook at frame 0; byte-stability proven across two independent runs; README documents regeneration/verification and states explicitly that the hook captures synthetic content + real `ComputeRelation` relations, NOT GPU effect pixels (hence 10 goldens = 3 unique bitmaps, one per pattern). Files are in the working tree; git commit intentionally NOT made (session instruction — commit is an owner/review step).
- AC4 DONE. Report at `docs/epic11-determinism-audit.md`; zero production-code diffs (audit-only story); both suites green.

### File List

- `docs/epic11-determinism-audit.md` (new — audit report)
- `tests/goldens/epic11-baseline/README.md` (new)
- `tests/goldens/epic11-baseline/fixtures/effect-{plasma,aurora,nebula,rain,particles,fire,ripple,audio-bars,waveform,kaleidoscope}.json` (new — 10 test fixtures)
- `tests/goldens/epic11-baseline/goldens/epic11-{plasma,aurora,nebula,rain,particles,fire,ripple,audio-bars,waveform,kaleidoscope}.png` (new — 10 goldens)
- `_bmad-output/initiative-ambient-screen-capture-v2/tickets/epic-unified-desktop-space-effects/tickets/story-determinism-audit-performance-baseline-plan.md` (this story: checkboxes, Dev Agent Record, Status)
- `_bmad-output/initiative-ambient-screen-capture-v2/archive-v6/sprint-status.yaml` (status: ready-for-dev → in-progress → review)

### Change Log

- 2026-07-24: Story 11.1 executed (audit-only, zero production diffs). Determinism audit report + R1–R6 refactor plans written; 10 golden frames + fixtures + README committed to working tree; fps baseline methodology documented (numeric capture owner-pending); xUnit 548 green, Vitest 281 green. Status → review.

## Criteria from epics.md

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
