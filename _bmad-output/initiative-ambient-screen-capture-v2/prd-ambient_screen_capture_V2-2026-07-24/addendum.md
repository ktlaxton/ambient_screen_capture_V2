# Addendum — Unified Desktop-Space Effects

Depth that belongs downstream (architecture / solution design), not in the PRD.

## Architecture candidates for the scene model (feeds bmad-create-architecture)

- **Master-scene + slice (Resolume model) — research-favored.** Render/simulate one scene once;
  each monitor window presents a crop. Proven to deliver a shared composition across outputs from
  one clock without tearing. In AmbientFx terms, this could mean one authoritative simulation whose
  state (or texture) is sliced per effect window — versus today's N independent WebGL contexts.
- **Deterministic replication.** Keep N independent WebGL contexts (current architecture, one
  WebView2 per monitor — no shared GL context is possible across windows) but make each simulation
  a pure function of (shared seed, shared scene clock, desktop geometry), so every window computes
  identical world state and renders only its viewport. Fits the existing per-window architecture
  and the 10.1 synthetic-pattern precedent (pure functions of (x, y, frameIndex)); FR11 is written
  to permit either.
- **Sync transport candidates** for clock/audio/seed: the existing C#→JS bridge already broadcasts
  per-frame audio data to every window; scene clock + seed could ride the same payload. Bridge
  changes must be mirrored in `src/Engine/Bridge/` (standing guardrail).

## Existing assets this builds on

- `MonitorLayout.ComputeRelation` + `WindowConfigPayload` — every effect window already receives
  its position relative to the source monitor; Edge Glow and `monitorProjection.ts` consume it.
  The unified scene generalizes this from "relation to source" to "position in desktop bounding box."
- Layout Simulator (Epic 10) — curated scenarios are the acceptance matrix (FR14); the headless
  render hook (10.5) is the deterministic-geometry test seam (FR15); the real-monitor size catalog
  holds physical dimensions if physical-unit mapping (Open Question 1b) is chosen.
- `LedProjection` (Epic 8) — RGB peripherals already sample a shared 2D canvas model
  (SignalRGB/Murals validate this approach); the unified scene makes screens and LEDs share one
  coordinate space.

## Competitor detail (from 2026-07-24 research digest)

- Wallpaper Engine: span mode requires a perfect combined rectangle; mixed-size spanning declared
  unfixable by devs; workaround is per-monitor + hand-nudged "Free" alignment.
- Lively Wallpaper: span = one window over the bounding box; same mixed-DPI seams; no tooling.
- Hue Sync / Govee DreamView: single-monitor capture; palette mirroring, not spatial span.
- SignalRGB / iCUE Murals: shared 2D device canvas for LEDs (the model AmbientFx already uses),
  but screen capture is single-monitor; dual-screen ambience is an open SignalRGB user request.
- NVIDIA Surround / AMD Eyefinity: bezel correction = dummy pixels behind gaps — the accepted UX
  for "content hides behind the bezel," and the model FR3 adopts.
- Search terminology for marketing: "spanned wallpaper," "seamless multi-monitor," "bezel
  correction," "stretch across monitors."

## Deliberately rejected

- OS-level virtual display fusion (Surround/Eyefinity-style) — driver-level, out of AmbientFx's
  reach and scope.
- A per-monitor/span user toggle — owner decision 2026-07-24: unified replaces per-monitor
  outright, despite the industry norm of retaining both. Revisit trigger: beta feedback.
