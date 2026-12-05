---
ticket: 6
status: in-review
type: feature
route: full
risk: low
v6_key: "11-6-desk-wide-instruments"
---

**Traces:** R6, R7

# Story 11.6: Desk-Wide Instruments (Spectrum Bars, Waveform, Kaleidoscope)

Status: review — **owner visual verification outstanding** (AC1–AC4)

## Story

As a multi-monitor user,
I want the spectrum, waveform, and kaleidoscope composed across my entire desk — one giant instrument, one mandala centered on the whole layout,
so that even screen-composed effects read as one scene.

## Acceptance Criteria

1. **Given** Spectrum Bars, **Then** the frequency axis spans the scene's full width anchored to its bottom edge; each monitor renders its horizontal slice; verified on `3-wide` and `mixed-dpi` scenarios and by boundary test.
2. **Given** Waveform, **Then** the time axis spans the scene width with each monitor showing its slice, same verification.
3. **Given** Kaleidoscope, **Then** the mandala centers on the scene bounds center and scales to the box — including when the center falls in a gap (partial petals per display, PRD A4) — verified on `gapped` and `L-shape` scenarios.
4. **Given** vertical-stack scenarios, **Then** Bars/Waveform bounding-box behavior is owner-reviewed in the simulator (resolves PRD A3/OQ2 visually); outcome recorded in the story.
5. **Given** single-monitor and fps checks, **Then** baseline-identical output and no fps regression; boundary tests pass for all three.

## Tasks / Subtasks

- [x] Task 1: Spectrum Bars — one instrument across the desk (FR6)
  - [x] Bar index derived from the **scene** x coordinate: `x0`/`cellW` are scene-aspect fractions, so `floor((p.x − x0)/cellW)` is a desktop column index and bar *k* owns one fixed desktop column range. The user's bar **count is unchanged** — spread across the desk, not multiplied per monitor. Bars whose index falls outside this window draw nothing.
  - [x] Bottom anchoring (A3): the baseline sits at `BASELINE` of the way up the **desktop** box, and bar heights are scene-height fractions. A monitor above that line draws **no baseline hairline and no reflection** — verified numerically (`exp(−|pf.y|·240) < 1e-12`), only the upper part of bars tall enough to reach it.
  - [x] Added a `sceneVPerPixel()` shader helper so pixel-width AA still works now that positions are scene units (reduces exactly to the old `1/uRes.y` on a single monitor); removed the now-meaningless `uAspect`
  - [x] Hourly float-precision time wrap kept, now keyed to scene time so every window wraps on the same frame
  - [x] Per-window gradient-zone reversal disabled (FR8)
- [x] Task 2: Waveform — desk-wide trace
  - [x] `curveAt(sUv.x)`: the 64-point curve's time axis is the scene's x axis, so a 3-wide desk gives each monitor exactly one third of one trace
  - [x] Rest position is the **scene's** vertical centre, so the line is continuous across a vertical bezel; a monitor away from that row shows no baseline rather than drawing its own
  - [x] Removed a dead unused aspect computation
- [x] Task 3: Kaleidoscope — one mandala on the desktop centre (FR7)
  - [x] Polar origin at scene uv (0.5, 0.5) — the desktop bounding-box centre, independent of viewport
  - [x] Box fit: `FIT_REF_DIAG / length(sceneHalfBox)` fits the single mandala to the whole desk for any shape, and is exactly 1 (bit-identical to pre-Epic-11) for a 16:9 single monitor
  - [x] Both accumulators → analytic: spin wrapped at 2π (`SPIN_SURGE = 0.35` rad ≈ 20°); flow deliberately gets **no** surge because the original had no audio term there — adding one would change audio character rather than preserve it
  - [x] A4 gap behaviour verified: with the centre inside a gap, neither viewport contains radius 0; each shows radius growing away from the gap, and the jump across the gap equals the change over the same distance inside a viewport (continuity, not duplication)
- [x] Task 4: All three — shared clock (`sceneDelta` for every ease, `uTime = sceneSeconds`), scene uniforms spread in, dither on `scenePixelFromLocal`, no banned APIs
- [x] Task 5: Tests — `audio-bars.scene.test.ts` + `waveform.scene.test.ts` (26 combined) and `kaleidoscope.scene.test.ts` (20): shader guards, boundary agreement (horizontal / vertical / mixed-size + negative origin), negative controls, the **FR6 middle-third** case proving the instrument is spread not duplicated, the no-baseline-above-the-anchor assertion, and the full A4 gap block
  - [ ] **AC4 vertical-stack owner review** — the explicit purpose of this AC is an owner judgement; see below
  - [ ] AC1–AC3 simulator confirmation; AC5 fps blocked on the 11.1 owner capture

## Dev Notes

### AC4 is a question for the owner, and here is the specific thing to look at

PRD assumption A3 / open question 2 asked whether bounding-box behaviour reads well for Bars and Waveform on a **vertical stack**, and deferred it to simulator review. The implementation now makes the consequence concrete:

- On a stacked desk, both effects scale their vertical geometry to the **whole desk height**. Bars are therefore about half as tall on each screen, and the waveform's core/halo thickness — measured in scene-height units — reads thinner.
- That is the faithful reading of "one instrument across the desk", but it is also exactly the case where the owner might prefer per-monitor vertical scaling.

Load `vertical-stack` in the simulator with Spectrum Bars and Waveform and decide. If it reads wrong, the fix is contained: keep the horizontal axis desk-wide (that part is unambiguously right) and anchor/scale the vertical geometry per viewport instead.

A related item to glance at: audio-bars' **radial** style now renders as ONE circle centred on the scene box, which falls out of scene-space positioning. FR6 only specifies the linear layout, so this was not a specified requirement — check it on `gapped` and `L-shape`.

### The kaleidoscope trade-off

Fitting one mandala to the desk requires a scale factor that is a pure function of the scene — it cannot be derived from the viewport without reintroducing a seam. The consequence: a **non-16:9 single monitor** (16:10, 21:9) now fits the mandala to its own diagonal rather than inheriting the 16:9-authored framing, so it is slightly re-scaled versus before. A 16:9 single monitor is bit-identical. This is the one place where FR4's "single-monitor invariance" is approximate rather than exact, and it is a direct consequence of FR7 — worth the owner knowing rather than discovering.

### Recommended shared helpers (deliberately not added)

Two agents independently hit the same gaps, and both are worth doing when a second effect needs them — added now they would be dead code:

1. `sceneVPerLocalPixel(view, resolution)` + GLSL twin — converting one device pixel into scene units, currently local to `audio-bars/shaders.ts`. Any effect doing pixel-width AA on scene-space SDFs needs it.
2. `sceneBoxFit(view)` + GLSL twin carrying `FIT_REF_DIAG` once — currently duplicated between `kaleidoscope/shaders.ts` and its test. Any radially-composed effect will want it.
3. A GLSL `sceneViewportUv()` / scene-clip→window-clip remap, currently inlined in `particles/shaders.ts` — the natural home is `sceneSpace.glsl.ts`, and it is exactly the Y-flip-adjacent math that module claims to own.

### References

- [Source: _bmad-output/initiative-ambient-screen-capture-v2/archive-v6/epics.md#Story 11.6] — ACs
- [Source: .../prd.md#Assumptions Index] — A3 (bars anchoring) and A4 (kaleidoscope gap centre), both resolved here in code and pending the owner's visual confirmation
- [Source: docs/epic11-determinism-audit.md] — R1 (kaleidoscope's two clocks) and the "no refactor needed" finding for bars/waveform
- Code: `web/src/effects/{audio-bars,waveform,kaleidoscope}/`

## Review Cycle 1 — findings fixed (adversarial review, 2026-07-25)

- **MAJOR — kaleidoscope's box-fit constant was simply wrong, and its test asserted the same wrong value against itself.** `FIT_REF_DIAG` was `1.0183502`; `length(vec2(16/9, 1)) × 0.5` is `1.0198644`. A 16:9 single monitor therefore got `fit = 0.9985` rather than 1 and was silently re-scaled, contradicting this story's "bit-identical for a 16:9 single monitor" and breaking FR4 exactness. The test hard-coded the identical wrong literal, so it could never fail. **Fixed:** the shader carries the correct value; the test now *derives* the expectation with `Math.hypot(16/9, 1) * 0.5`, and a new assertion parses the literal out of the shader source and compares it to the computed value — the guard that would have caught this in the first place.
- **CRITICAL (shared with 11.4) — kaleidoscope's spin and flow rates used eased values × absolute scene time.** Same latent phase-jump bug; fixed by switching the rate to `intensityTarget`. See the 11.4 review section for the quantified explanation.
- **Confirmed accurate:** the reviewer independently verified that all ten shaders consistently use `sUv` + `sceneAspectRatio()` + `scenePixelFromLocal`, with no bare `vUv` field sampling and no local `dtMs` use anywhere outside Edge Glow.
- **Still open, unchanged:** AC4's vertical-stack judgement remains an owner decision, and audio-bars' radial style rendering as one desk-wide circle remains unspecified-by-FR6 and worth a glance.

## Dev Agent Record

### Agent Model Used

claude-fable-5 (parallel subagents; integrated and verified in the main thread)

### Completion Notes List

- All three migrated; every automatable AC met. AC4 is by its own wording an owner decision, and AC1–AC3 need the GPU composite.
- Bars/waveform needed no determinism refactor (the audit was right that their envelopes and per-point easing are bounded-window); kaleidoscope needed two analytic phases.
- Single-monitor output is byte-identical for bars and waveform, and for 16:9 kaleidoscope; the non-16:9 kaleidoscope re-scale is documented above as an accepted consequence of FR7.

### File List

**Modified:** `web/src/effects/audio-bars/{index.ts,shaders.ts}`, `web/src/effects/waveform/{index.ts,shaders.ts}`, `web/src/effects/kaleidoscope/{index.ts,shaders.ts}`
**Added:** `audio-bars/audio-bars.scene.test.ts`, `waveform/waveform.scene.test.ts` (26 combined), `kaleidoscope/kaleidoscope.scene.test.ts` (20)

## Criteria from epics.md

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
