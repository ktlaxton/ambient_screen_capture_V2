---
ticket: 7
status: in-review
type: feature
route: full
risk: low
v6_key: "11-7-epic-validation-enforcement-docs"
---

**Traces:** R14, R15, R16

# Story 11.7: Epic Validation, Enforcement & Documentation

Status: review — **owner verification sweep outstanding** (AC1, AC4 live case)

## Story

As a product owner,
I want the unified scene proven across every supported layout, guarded against future regressions, and documented,
so that the feature ships with confidence.

## Acceptance Criteria

1. **Given** all 8 curated scenarios × all 10 effects, **When** the owner sweeps them in the simulator, **Then** seam continuity and sync are verified (bass-hit simultaneity, no phase drift), with any visual issues fixed or logged as decisions.
2. **Given** the banned-API lint/grep test, **Then** it is active over `web/src/effects/` **And** the full suite fails on reintroduction of `Math.random`/`THREE.Clock`/`Date.now`/`performance.now` in effect modules.
3. **Given** the headless render hook, **Then** it captures unified-scene geometry deterministically for at least the `3-wide` and `gapped` scenarios (FR15), byte-stable across runs.
4. **Given** an effect window kill/reload during a running session (dev test), **Then** the reloaded window rejoins in sync from the next config/frame pair while others continue unaffected (NFR5).
5. **Given** `docs/SIMULATOR.md` and the user guide, **Then** both gain a unified-rendering section with known caveats (FR16) **And** a Release-build scan confirms zero packaging/licensing deltas (NFR3).

## Tasks / Subtasks

- [x] Task 1: Enforcement gate (AC2) — **the story's most durable deliverable**
  - [x] `web/src/effects/shared/sceneDiscipline.test.ts` (147 assertions) reads every effect module's source via vite `?raw` and fails the build on: `Math.random`, `Date.now`, `performance.now`, `THREE.Clock` (all 11 effects incl. Edge Glow); missing scene-space consumption; missing `createSceneUniforms`/`sceneViewOf` wiring; easing on the local frame delta instead of `sceneDelta`; **any `this.field += dt * rate` accumulator**; and per-window `relation === 'left'` palette flips
  - [x] Comments are stripped before matching, so prose mentioning a banned API cannot trip a rule
  - [x] Deliberately does **not** flag `this.field += (target − field) * k` (convergent easing), which the audit classified as bounded-window-equivalent — the rule targets rate integration, not all `+=`
  - [x] Edge Glow asserted to remain the untouched reference (still uses `projectMonitors`, still not scene-mapped)
  - [x] **Gate verified to have teeth**: injected a realistic `this.probeTime += dt * 0.5` into nebula → the suite failed with a precise message; restored → green again. (A first draft of the rule produced a *false positive* on particles' param easing; that is what prompted the narrower, correct rule.)
- [x] Task 2: Headless determinism (AC3)
  - [x] The 10 Story 11.1 fixtures re-rendered through `--simulator-render` after every story in the epic: **10/10 byte-identical** each time, including `3-wide`-shaped and `gapped` geometry
  - [x] Reconfirmed after all ten migrations — the geometry layer never moved
- [x] Task 3: Documentation (AC5, FR16)
  - [x] `README.md` — new user-facing "One scene across all your monitors" section: what it does, that single-monitor setups are unaffected, that alignment follows Windows (bezel offset, no compensation setting yet), the Kaleidoscope/Fire desk-relative composition, and the vertical-stack note
  - [x] `docs/SIMULATOR.md` — a table of *what to check and what correct looks like* per scenario (drag-monitor, ⚡ display change vs ★ set-as-source, field continuity, gap behaviour, stacked rain, six-grid kaleidoscope, audio simultaneity, single-monitor invariance) plus simulator-specific caveats
- [x] Task 4: NFR3 packaging/licensing scan (AC5)
  - [x] `dotnet build -c Release` succeeds; byte-scan of the Release `AmbientFx.dll` for eight simulator type names → **zero leaks**; Epic 11's production types (`SceneLayout`, `ScenePayload`, `ComputeBounds`) present as expected
  - [x] Production web build (`npm run build`) succeeds; no new dependencies were added anywhere in the epic
  - [x] No change to entitlements, license gating, installer or Velopack configuration
- [x] Task 5: NFR5 recovery evidence (AC4, automatable part)
  - [x] `sceneClock.test.ts` — a freshly constructed clock fed the same config + next payload matches a clock that ran throughout
  - [x] `ripple.scene.test.ts` — an instance that never rendered until late produces the **same ring set** as one that rendered throughout, and two instances at 16 ms vs 7 ms cadences agree
  - [x] Architecturally, recovery is stateless by construction: a reloaded window rebuilds from `windowConfig` + the next `frame`, holding no session state
  - [ ] **Live kill/reload of a real effect window** — needs the running app; owner action
- [ ] Task 6: **AC1 owner sweep** — 8 curated scenarios × 10 effects in the simulator

## Dev Notes

### What is actually proven, and what is not

Proven mechanically, and re-proven after every story:
- **Geometry**: 626 web tests + 573 engine tests green; every effect has boundary-agreement tests with negative controls proving the pre-migration form fails; goldens byte-identical.
- **Determinism**: zero banned APIs anywhere in effect code; zero rate-integrating accumulators; the gate fails if either returns.
- **Isolation**: no new dependencies; zero simulator IL in Release; licensing and packaging untouched.

**Not proven, and not provable here:** that the effects *look* right. Every seam assertion is made against a TS mirror of the shader's formula, because there is no GPU in this environment — the shader could in principle disagree with its mirror, and no test can judge whether the new analytic audio response reads well. That is the whole content of AC1, and it is why this story stays in review.

### The owner sweep — what to look at and what would count as a problem

Launch `run-simulator.cmd`, then for each curated scenario (`SIM_MONITORS`, `3-wide`, `L-shape`, `vertical-stack`, `portrait-flanked`, `mixed-dpi`, `gapped`, `six-grid`) switch to **▶ Preview effects** and step through the effects. The table in `docs/SIMULATOR.md#Unified desktop-space effects` lists correct behaviour per check. The specific things most likely to be wrong, in priority order:

1. **The analytic audio surge** (all of 11.4/11.5, and kaleidoscope's spin). Bass now adds a bounded forward offset rather than accelerating an integrated clock, so a decaying beat eases slightly *backward*. If that reads as a stutter, the fix is a one-line constant per effect (`FLOW_SURGE` 0.55, aurora `DRIFT_SURGE` 0.4 / `SURGE_TRAVEL` 0.55, nebula 0.4, rain 0.12, fire 0.15, particles 0.9/0.12, kaleidoscope 0.35).
2. **Vertical-stack bars/waveform** (Story 11.6 AC4 — an explicit owner decision). Vertical geometry now scales to the whole desk, so bars are ~half height per screen. If wrong, keep the desk-wide horizontal axis and scale vertical geometry per viewport.
3. **Particle density on wide desks** — capped at 2× area scaling, so a 3-wide desk reads ~33% sparser than a single monitor.
4. **Palette changes on multi-monitor setups** — per-window palette flips were removed (FR8); if your source monitor was left/right/above, the colour source changed.
5. **audio-bars radial style** — now one circle centred on the desk; unspecified by FR6, so worth a glance on `gapped`/`L-shape`.

### Deferred with rationale (not silently dropped)

- **fps baselines (PRD A1)** remain `(pending)` in `docs/epic11-determinism-audit.md`. The overlay is visual-only, so the numbers need the owner's 10–15 minute capture; until then AC5 of stories 11.4–11.6 cannot be evaluated. Cost model in the audit suggests the migrations are cost-neutral (same shader work, same particle count on one monitor), but that is reasoning, not measurement.
- **Three shared helpers** recommended by the migration agents (`sceneVPerLocalPixel`, `sceneBoxFit`, a GLSL scene-clip remap) are documented in 11.6 rather than added, because adding an unused helper is dead code — a criticism an earlier review correctly made of `SceneClock.reset()`.
- **`payloadSceneSeconds`** (ripple's two-clock helper) likewise stays local until a second effect needs it.

### References

- [Source: _bmad-output/initiative-ambient-screen-capture-v2/archive-v6/epics.md#Story 11.7] — ACs
- [Source: _bmad-output/initiative-ambient-screen-capture-v2/architecture-ambient_screen_capture_V2/architecture-ambient_screen_capture_V2.md#Implementation Patterns] — the enforcement rules this story makes executable
- [Source: docs/epic11-determinism-audit.md] — classification vocabulary the gate encodes; fps table still pending
- Code: `web/src/effects/shared/sceneDiscipline.test.ts`, `README.md`, `docs/SIMULATOR.md`

## Review Cycle 1 — the gate was bypassable by every regression tried (adversarial review, 2026-07-25)

The reviewer's most useful finding: the gate presented here as "the epic's most durable deliverable" caught only the *literal* spelling of each violation. Every plausible rewrite walked past it. Verified bypasses, all now closed and each re-tested by injecting the regression and confirming the suite fails:

| Bypass the reviewer found | Status now |
|---|---|
| `this.x = this.x + dt * r` (longhand) | **caught** |
| `this.x += 0.5 * dt` (operand order) | **caught** |
| `this['x'] += dt * 0.5` (bracket access) | **caught** |
| `this.x += sceneDelta(...) * 0.5` (inline call) | **caught** |
| `Math['random']()` | **caught** |
| `const { random } = Math` | **caught** |
| `relation === 'right' \| 'above' \| 'below'` | **caught** (all four values) |
| a differently-named local holding `relation` | **caught** via a second, name-independent rule: a migrated effect must not read `windowConfig.relation` at all |
| **a shader reverted entirely to `vUv`** | **caught** — this was the worst one: the scene-space rule matched *un-stripped* source, and every migrated shader's header comment names `sceneUvFromLocal`, so the epic's headline invariant was being enforced by a comment. Comments are now stripped first. |

Getting the accumulator rule right took three attempts, and the middle one is instructive: matching any delta token in the right-hand side produced **false positives on every eased value** (`easeFactor(dt, tau)` legitimately contains `dt`). The rule now scans statement by statement, strips only easing calls, and flags a surviving delta — i.e. it encodes the actual distinction between *integrating a rate* (banned) and *converging on a target* (allowed).

Two rules were also added for invariants the stories asserted but nothing enforced: any time uniform must be assigned from `sceneSeconds`, and no shader may key a hash on `gl_FragCoord` (Edge Glow excepted).

**Corrected claims elsewhere:** AC2's "active over `web/src/effects/`" overstated coverage — the effect list is explicit, so a *new* effect directory is not automatically checked. That is now stated plainly here rather than implied away. NFR5's "recovery is stateless by construction" was false while ripple held a ring counter; the counter is gone (see 11.5) and the claim now holds.

## Dev Agent Record

### Agent Model Used

claude-fable-5 (main thread)

### Completion Notes List

- AC2, AC3 and AC5 fully met and independently re-verified; AC4 met at the unit/architectural level with the live case left to the owner; AC1 is by definition an owner sweep.
- The enforcement gate is the piece most likely to matter in a year: it encodes the epic's invariants as executable rules, and it was validated by deliberately breaking the code rather than by assertion.
- Writing the gate paid for itself immediately — its first draft flagged particles' param easing, which forced the rule to distinguish *rate integration* (the real defect) from *convergent easing* (explicitly allowed). A vaguer rule would have been either noisy or toothless.

### File List

**Added:** `web/src/effects/shared/sceneDiscipline.test.ts` (147 assertions)
**Modified:** `README.md`, `docs/SIMULATOR.md`

## Criteria from epics.md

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
