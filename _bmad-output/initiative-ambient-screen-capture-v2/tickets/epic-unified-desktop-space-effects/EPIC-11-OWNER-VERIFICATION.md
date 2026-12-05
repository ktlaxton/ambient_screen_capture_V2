# Epic 11 — Owner Verification Checklist

Everything automatable is done and green. This is what needs your eyes and your GPU.
Branch: `epic-11-unified-effects` (3 commits). Nothing is merged to `main`.

**Launch:** double-click `run-simulator.cmd`, then hit **▶ Preview effects**.

---

## 1. The five-minute confidence check

Do these first — if they look right, the epic works.

| # | Do this | Correct |
|---|---|---|
| 1 | `3-wide` scenario, **Plasma Flow** | One cloud field flowing across all three screens — no repeated pattern, no seam |
| 2 | Same, **Aurora** | Ribbons cross the bezels continuously |
| 3 | `vertical-stack`, **Rain** | Drops leave the bottom of the upper screen and arrive at the top of the lower one, same columns |
| 4 | `six-grid`, **Kaleidoscope** | ONE mandala centred on the whole grid — not six |
| 5 | `3-wide`, **Spectrum Bars** | One spectrum spread across the desk (low notes far left, high far right) — not three copies |
| 6 | Any scenario with audio, any effect | A bass hit blooms on every screen in the same instant |
| 7 | Single-monitor scenario, several effects | Looks exactly like it did before |

## 2. The four things most likely to be wrong

These are judgement calls I couldn't make for you. Each has a cheap fix if you dislike it.

1. **The audio surge feel** (affects plasma, aurora, nebula, rain, fire, particles, kaleidoscope).
   Bass used to *accelerate* the motion permanently; it now adds a bounded forward push that eases
   back as the beat decays. Watch a bass-heavy track: does the retreat read as a stutter?
   *Fix if so:* one named constant per effect (`FLOW_SURGE` 0.55, aurora `DRIFT_SURGE` 0.4 /
   `SURGE_TRAVEL` 0.55, nebula 0.4, rain 0.12, fire 0.15, particles 0.9/0.12, kaleidoscope 0.35).

2. **Vertical-stack bars and waveform** — this is Story 11.6 AC4, an explicit open question from the
   PRD. Vertical geometry now scales to the whole desk, so bars are ~half height per screen and the
   waveform line reads thinner. *Fix if wrong:* keep the horizontal axis desk-wide, scale vertical
   geometry per viewport.

3. **Particle density on a wide desk.** One population now spreads over the whole desktop, scaled by
   area but **capped at 2×** — so a 3-wide desk reads ~33% sparser than a single monitor. Cap exists
   because every window vertex-shades every particle. *Fix:* raise the cap and accept the GPU cost.

4. **Colour source on multi-monitor setups.** Per-window palette flips were removed (they'd paint the
   same scene value two different colours across a bezel). If your source monitor sits left, right or
   above, plasma/nebula/rain/aurora/kaleidoscope now take their colours from a different edge than
   before. Check it still looks how you want.

Also worth one glance: **audio-bars' radial style** now draws one circle centred on the desk
(unspecified by the requirements, so it fell out of the change) — check `gapped` and `L-shape`.

## 3. Behaviours that look like bugs but are intended

- **⚡ Display change restarts motion and reshuffles stochastic layouts.** A topology change starts a
  new scene era (FR12 permits it). **★ Set as source must NOT restart anything** — if it does, that's
  a real bug, tell me.
- **A monitor that isn't on the bottom of the desktop shows no fire bed** and no bars baseline — the
  composition is desk-relative now.
- **Kaleidoscope's centre can land in a gap** and each screen shows partial petals (PRD A4).
- **Content crossing a physical gap** vanishes and re-emerges offset by the gap. Bezel compensation
  is not implemented (documented in the README).

## 4. Two measurements I couldn't take

- **fps baseline (PRD A1).** Blocked from the start: the fps overlay is visual-only, not logged or
  exposed on the bridge, so nothing can read it programmatically. The method is written up in
  `docs/epic11-determinism-audit.md` (~10–15 min, needs a temporary one-line edit to append `&fps=1`
  to the effect-window URL). Until this exists, "no fps regression" (AC5 of 11.4–11.6) is unevaluated
  — and particles is the effect most likely to have regressed on multi-monitor desks.
- **Live crash recovery (11.7 AC4).** Unit-level proof exists (a reloaded ripple instance rejoins its
  neighbours exactly; a fresh clock re-syncs from the next payload). The real test — kill an effect
  window mid-session and watch it rejoin while the others keep running — needs the app in front of you.

## 5. What is already proven, so you don't need to re-check it

- 649 web tests + 573 engine tests green; typecheck clean; production web build and signed-config
  Release build both succeed.
- Every effect has boundary-agreement tests **with negative controls** proving the pre-migration form
  fails the same check — so the tests aren't vacuous.
- Zero banned APIs (`Math.random`, `Date.now`, `performance.now`, `THREE.Clock`) anywhere in effect
  code; zero rate-integrating accumulators. An enforcement gate fails the build if either returns,
  and each of its rules was validated by injecting the regression it targets.
- Zero simulator IL in the Release DLL; no licensing, entitlement, installer or packaging change; no
  new dependencies anywhere in the epic.
- All 10 baseline golden frames byte-identical after every story.

## 6. When you're happy

Tell me and I'll flip 11.4–11.7 to `done`, close Epic 11, and run the retrospective. If something
reads wrong, tell me which of the four items above it is and I'll fix it before closing.
