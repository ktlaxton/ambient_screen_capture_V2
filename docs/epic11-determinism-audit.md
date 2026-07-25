# Epic 11 — Determinism Audit & Performance Baseline (Story 11.1)

Audited 2026-07-24 at commit `fa1a586` (pre-migration state). Scope: the 10 non-Edge-Glow
effect modules under `web/src/effects/` plus the `web/src/effect-host/` time flow. Edge Glow
(`web/src/effects/edge-glow/`) was audited for compliance only — it is the untouchable
reference behavior. This story ships **no production code**; every finding below is evidence
for the D1/D2/D3 migration stories (11.2+).

Classification vocabulary (architecture, binding):

- **analytic** — output recomputable from `(sceneTime, seed, geometry, audio)` alone.
- **bounded-window** — derived from a fixed window of recent shared payloads; forgets on its own.
- **accumulator** — open-ended state that never forgets (prohibited; needs a refactor plan).

## Headline findings

1. **The D1 "render-target accumulator" risk is CLOSED.** There are **zero** hits for
   `WebGLRenderTarget` / `setRenderTarget` anywhere in `web/src/effects/` (repo-wide grep,
   re-verified during this audit). No effect owns a ping-pong sim buffer, feedback texture, or
   any GPU-side accumulated state. Every one of the 11 effects (including Edge Glow) is a
   single-pass, uniforms-driven draw (`ShaderMaterial` on a fullscreen triangle, plus
   `THREE.Points` for particles). The feared "rewrite a fluid sim" refactor does not exist.
2. **The real accumulator problem is CPU-side audio-modulated motion clocks.** 7 of the 10
   effects integrate a phase variable every frame with `phase += dt * f(params, easedAudio)`.
   Because `f` depends on the locally-eased audio path and on per-window `dt` sampling, the
   integral is **path-dependent**: two windows fed identical payloads drift apart without
   bound, and a reloaded window can never recover the phase (violates NFR5). These are true
   accumulators in the architecture's sense, even though no banned API is involved.
3. **Banned-API hits are confined to two files:** `Math.random` in `particles/index.ts` and
   `ripple/index.ts` (exact lines below). There are **zero** hits for `THREE.Clock`,
   `Date.now`, or `performance.now` inside `web/src/effects/`.
4. **Convergent easing is everywhere and is fine.** All 11 effects keep `*Cur += (*Target -
   *Cur) * easeFactor(dt, tau)` IIR state (audio envelopes, palette/LUT morphs, param glides).
   This state converges to the latest shared payload within ~1–2 s regardless of starting
   point — it forgets, so it is bounded-window-equivalent, matches the Edge Glow reference
   behavior exactly (`edge-glow/index.ts` uses the identical pattern), and is
   stateless-recoverable per NFR5. It needs no refactor; it is listed per effect for
   completeness, not as a violation.

## Per-effect classification

| Effect | Classification | Accumulated state (file:line) | Banned APIs | Refactor needed |
| --- | --- | --- | --- | --- |
| plasma | **accumulator** (analytic core) | `flowTime += dt·f(bass)` — `plasma/index.ts:188` | none | yes — R1 |
| aurora | **accumulator** (analytic core) | `drift` `aurora/index.ts:288`, `surgePhase` `:289` | none | yes — R1 |
| nebula | **accumulator** (analytic core) | `driftTime` — `nebula/index.ts:165` | none | yes — R1 |
| rain | **accumulator** (analytic core) | `fallTime` — `rain/index.ts:157` | none | yes — R1 |
| particles | **accumulator** (analytic core) | `flowTime` `particles/index.ts:414` (wraps at `FLOW_WRAP`), `driftTime` `:415` | `Math.random` `:107-114`, `:202` | yes — R1 + R2 + R3 |
| fire | **accumulator** (analytic core) | `riseTime` — `fire/index.ts:159` | none | yes — R1 |
| ripple | **bounded-window** | fixed ring pool (8 slots, rings die in seconds) — `ripple/index.ts:216-227`; onset state `bassSlow`/`prevBass`/`pendingSpawn`/`sinceSpawn` `:63-69,206-211` | `Math.random` `:175-176` | yes — R4 + R5 |
| audio-bars | **bounded-window** | `SpectrumProcessor` attack/release envelopes + gravity peak caps — `audio-bars/spectrum.ts:96-127`; kick envelope `audio-bars/index.ts:203-205,237-240` | none | no (time uniform only — R6) |
| waveform | **analytic** (with convergent easing) | none beyond easing — `waveform/index.ts:155-179` | none | no (time uniform only — R6) |
| kaleidoscope | **accumulator** (analytic core) | `spinAngle` `kaleidoscope/index.ts:158`, `flowTime` `:159` | none | yes — R1 |
| *edge-glow (reference)* | *bounded-window (compliant)* | convergent easing only (`edge-glow/index.ts:202-240`) | none | reference — do not touch |

"Accumulator (analytic core)" means: the shader math itself is a pure function of its
uniforms; the **only** accumulator is the CPU-side motion clock feeding one or two of those
uniforms. Fixing the clock makes the whole effect analytic. No effect has any other
open-ended state — no unbounded histories, no module-level mutable state (verified: the only
module-level declarations in `web/src/effects/` are `const` config tables and pure functions).

## Banned-API evidence (complete list)

Inside `web/src/effects/` (the rule's scope):

- `web/src/effects/particles/index.ts:107-109` — `Math.random()` × 3: particle home positions.
- `web/src/effects/particles/index.ts:110` — `Math.random()` × 4: `aSeed` attribute (drift dir / speed / domain offset / phase).
- `web/src/effects/particles/index.ts:111-114` — `Math.random()` × 4: `aProps` (size, band affinity, palette coord, hue jitter).
  Consequence today: **every window renders a different particle population.**
- `web/src/effects/particles/index.ts:202` — `private flowTime = Math.random() * FLOW_WRAP` — random flow phase per window.
- `web/src/effects/ripple/index.ts:175-176` — `Math.random()` × 2: ring spawn x/y. Consequence: rings spawn at different points on each monitor.

Zero hits in `web/src/effects/` for `THREE.Clock`, `Date.now`, `performance.now`.

Outside the rule's scope (host/dev instrumentation, allowed — noted for transparency):

- `web/src/effect-host/fps-overlay.ts:35,45` — `performance.now()` for measured-fps display (host instrumentation, not effect logic).
- `web/src/shared/simulator.ts:193,196` and `web/src/control/frameFeed.ts:38,40` — `performance.now()` in the browser-dev synthetic frame feed (dev harness, never runs in effect windows).

## Time architecture today (the D2 replacement target)

- Contract: `web/src/effects/types.ts:41` — `render(timeMs: number, dtMs: number)`; globals contract at `:5-11`.
- Origin: `web/src/effect-host/loop.ts` — `requestAnimationFrame` (`:69`, `:86-87`) hands its
  timestamp straight through as `timeMs` (`:114`), so **`timeMs` is per-window compositor
  time** — different origin and different jitter in every window. `dtMs` is the gap between
  *rendered* frames, clamped to 100 ms (`:17`, `:108-111`); the accumulator-based FPS cap
  (`:99-106`) means `dt` sequences differ per window even at the same cap.
- Delivery: `web/src/effect-host/host.ts:108-111` — `renderSafe(timeMs, dtMs)` wraps
  `instance.render(...)`; `main.ts` wires `RenderLoop` → `EffectHost`.
- Consumers of raw `timeMs` (all become `sceneClock` reads in 11.3):
  - every fullscreen-pass effect sets `uTime = timeMs/1000` (plasma `:190`, aurora `:291`, nebula `:168`, rain `:160`, fire `:162`, ripple `:230`, waveform `:182`, kaleidoscope `:162`); audio-bars wraps it: `uTime = (timeMs % 3_600_000)/1000` (`audio-bars/index.ts:264`).
  - shader-side `uTime` drives idle breathing/shimmer and the temporal dither (`hash12(gl_FragCoord.xy + fract(uTime)·31.7)` pattern in most `shaders.ts`).
  - particles uses `t = timeMs/1000` for its camera sway/roll (`particles/index.ts:431-433`).
- Consumers of `dtMs`: every easing update and every motion-clock integration listed above.

## Refactor plans (against 11.2 `sceneSpace` / 11.3 `sceneHash` + `sceneClock` — plan only, nothing implemented here)

- **R1 — Replace integrated motion clocks with analytic phase.** For each `phase += dt ·
  (base + k·easedAudio)` clock (plasma `flowTime`, aurora `drift`/`surgePhase`, nebula
  `driftTime`, rain `fallTime`, fire `riseTime`, kaleidoscope `spinAngle`/`flowTime`,
  particles `flowTime`/`driftTime`): recompute as `phase = sceneTime · baseSpeed(params) +
  boost(audioWindow)` where `boost` is a **bounded** term derived from the shared payload's
  recent audio window (e.g. the eased bass envelope × a constant), not an integral of it. All
  windows then compute the same phase from `(sceneTime, params, sharedAudio)`; a reloaded
  window rejoins exactly (NFR5). Where the integrated feel matters (audio speeding the clock
  up), the equivalent bounded form is `phase = sceneTime·base + k·∫window(bass)` computed
  over the *fixed* payload window — or, if any effect proves visually sensitive, integrate
  once engine-side and ship the phase in the shared frame payload. Wrap-safety (particles'
  `FLOW_WRAP` trick, audio-bars' 1 h wrap) transfers unchanged to `sceneTime`.
- **R2 — Particles population determinism.** Replace all init-time `Math.random()`
  (`:107-114`) with `sceneHash(seed, particleIndex, k)` for attribute channel k (0–10). Same
  seed ⇒ identical population in every window and across reloads; per-window divergence
  disappears by construction.
- **R3 — Particles flow phase.** Replace `Math.random() * FLOW_WRAP` (`:202`) with a
  seed-derived constant, e.g. `sceneHash(seed, FLOW_PHASE_ID, 0) * FLOW_WRAP`.
- **R4 — Ripple spawn position.** Replace `Math.random()` x/y (`:175-176`) with
  `sceneHash(seed, beatIndex, 0|1)` mapped into the scene rect via `sceneSpace` (rings then
  live in desktop space and cross monitor boundaries coherently, per FR of the unified scene).
- **R5 — Ripple spawn timing.** The onset detector runs per-window on the shared audio
  payload, but the refractory gate (`sinceSpawn`, `MIN_SPAWN_GAP_S`, `:206-211`) is clocked by
  local `dt`, so windows can disagree on *which* beats spawn. Refactor: derive a beat index
  from the shared payload (bounded window of beat events / a payload beat counter per D3), and
  spawn ring `n` deterministically from it. Ring advance (`radius += dt·expand`,
  exponential amplitude decay `:219-220`) becomes analytic: `radius(sceneTime − spawnTime)`,
  `amp(sceneTime − spawnTime)` — recomputable from the bounded beat window alone.
- **R6 — Time uniform swap (all 10 + edge-glow).** Mechanical part of 11.3: `uTime` and the
  easing `dt` source move from per-window rAF time to `sceneClock`. The shader-side temporal
  dither keyed on `uTime` is per-pixel decorative noise; with a shared clock it becomes
  identical across windows automatically.
- **No refactor:** audio-bars' spectrum envelopes/peak caps and waveform's per-point easing
  are bounded-window by construction (fixed-size arrays, decay to the payload within ~1 s) —
  they only need R6. Edge Glow: untouched.

## Per-effect fps baseline (PRD A1) — **owner capture pending**

The only fps instrumentation is the visual overlay (`web/src/effect-host/fps-overlay.ts`,
enabled by `?fps=1`, reading `RenderLoop.framesRendered` — `loop.ts:23`). The measured value
is **not** logged to console and **not** included in any status/bridge payload, so it cannot
be captured programmatically from this audit environment, and effect windows require the real
GPU/display path for the numbers to mean anything. Numbers below are therefore left blank
rather than fabricated.

Owner methodology (10–15 min, fills the table):

1. Build + run the app normally (Debug is fine; capture on the real display path, not the simulator, per the story note).
2. Enable the overlay: effect windows load `https://<virtual-host>/effects.html?monitorId=...`
   (`src/Engine/Hosting/WebViewHelpers.cs:33`); for a baseline session, append `&fps=1` to
   that URL locally (temporary dev-only edit, reverted after capture) — or open the built
   `effects.html?fps=1` in a browser window sized to the target resolution for an
   approximation (browser dev mode uses the synthetic frame feed).
3. Set `maxFps` to 240 (the loop ceiling, `loop.ts:19`) in settings so the cap is effectively
   the display refresh rate — record the display's refresh rate alongside.
4. For each of the 10 effects: assign it to the test monitor, wait ~10 s for the overlay to
   settle, record the measured value. Run once on a 1920×1080 monitor and once on the largest
   available (record actual resolution if not 3840×2160).
5. Record GPU model + driver version once (they apply to all rows).

| Effect | 1080p fps | 4K (or max-res) fps | Notes |
| --- | --- | --- | --- |
| plasma | *(pending)* | *(pending)* | |
| aurora | *(pending)* | *(pending)* | |
| nebula | *(pending)* | *(pending)* | |
| rain | *(pending)* | *(pending)* | |
| particles | *(pending)* | *(pending)* | 12 000 points fullscreen |
| fire | *(pending)* | *(pending)* | |
| ripple | *(pending)* | *(pending)* | |
| audio-bars | *(pending)* | *(pending)* | |
| waveform | *(pending)* | *(pending)* | |
| kaleidoscope | *(pending)* | *(pending)* | |

Capture conditions to note: GPU / driver / display refresh / cap setting / real window vs
browser-dev. Cost-model context: all effects render at a DPR cap of 1.5 (1.0 in previews) and
per-pixel cost is dominated by fbm octave count (`OCTAVES 5` full / `3` preview), so 4K ≈ 4×
the 1080p pixel work for the fullscreen passes; particles adds a fixed 12 000-vertex pass.

## Golden-frame inventory (FR4 / Goal 3 pre-change reference)

Committed under `tests/goldens/epic11-baseline/` (see its README for full regeneration +
verification commands):

- `fixtures/effect-<id>.json` — 10 single-monitor 1920×1080 scenario-v2 fixtures, one per
  effect (`activeEffectId` set), synthetic patterns rotated gradient/bars/testcard. Test
  assets, deliberately not in the shipped scenario library.
- `goldens/epic11-<id>.png` — headless renders via
  `AmbientFx.exe --simulator-render <fixture> --out <dir>` (Debug build, frame index 0,
  maxWidth 960). **Byte-stability verified: two independent full runs, 10/10 PNGs
  byte-identical (`cmp`).**
- Limitation (by design, Story 10.5): the hook composes deterministic **synthetic content +
  real `MonitorLayout.ComputeRelation` relation borders — NOT GPU effect pixels**. The
  `activeEffectId` cannot change the output, which is why the 10 goldens collapse to 3 unique
  bitmaps (one per pattern). They lock the geometry/relation layer; GPU-look invariance stays
  an owner spot-check per PRD Goal 3.

## Suite status at audit time

- xUnit (`dotnet test tests/Engine.Tests -c Debug`): **548 passed, 0 failed, 0 skipped**.
- Vitest (`npm test` in `web/`): **281 passed (13 files), 0 failed**.
- `git status` shows only this report, the goldens/fixtures/README, and the story file — zero production diffs.
