# Epic 11 pre-change golden frames (FR4 / Goal 3 regression reference)

Captured for Story 11.1 (2026-07-24) from commit `fa1a586` — the state of the pipeline
**before** any unified-effects migration work landed. These are the byte-diff reference for the
deterministic geometry layer.

## What these images ARE (and are NOT)

Each PNG is the output of the Story 10.5 headless automation hook
(`SimulatorRenderHook`, Debug-only, `SIMULATOR_ENABLED`). It composes, at **fixed frame
index 0**, the scenario's per-monitor **synthetic content** (`SyntheticPatterns`: gradient /
bars / testcard) laid out as the virtual desktop, with each monitor outlined by a border
colored from the **real** engine layout math (`MonitorLayout.ComputeRelation` — the same code
`EngineCoordinator.BuildWindowConfigFor` uses).

**They are NOT GPU effect pixels.** The hook is deliberately GPU/WebView2-free for
determinism, so the `activeEffectId` in each fixture does not (and cannot) alter the output.
That is why the 10 goldens collapse into 3 unique bitmaps — one per synthetic pattern used.
GPU-look invariance of the effects themselves remains an **owner spot-check** per PRD Goal 3;
these goldens lock the *geometry/relation* layer only.

## Contents

- `fixtures/effect-<id>.json` — 10 single-monitor (1920x1080) scenario-v2 test fixtures, one
  per non-Edge-Glow effect, each carrying `activeEffectId`. Test assets only — intentionally
  NOT part of the shipped curated library in `src/Engine/Simulator/scenarios/`.
- `goldens/epic11-<id>.png` — the committed reference renders (frame index 0, maxWidth 960).

SHA-256 of the committed goldens (3 unique bitmaps across 10 files):

| hash (sha256) | files (pattern) |
| --- | --- |
| `fb5fc50e…36e6a79` | plasma, rain, ripple, kaleidoscope (gradient) |
| `eb68946…258688f` | aurora, particles, audio-bars (bars) |
| `38583d4…6ded22c` | nebula, waveform, fire (testcard) |

## Regeneration + verification

```powershell
# 1. Build Debug (only config with SIMULATOR_ENABLED):
dotnet build src/Engine -c Debug

# 2. Render every fixture (from repo root):
$exe = "src/Engine/bin/Debug/net8.0-windows10.0.22621.0/AmbientFx.exe"
Get-ChildItem tests/goldens/epic11-baseline/fixtures/*.json | ForEach-Object {
    & $exe --simulator-render $_.FullName --out tests/goldens/epic11-baseline/regen
}

# 3. Byte-compare against the committed goldens:
Get-ChildItem tests/goldens/epic11-baseline/goldens/*.png | ForEach-Object {
    $a = Get-FileHash $_.FullName; $b = Get-FileHash ("tests/goldens/epic11-baseline/regen/" + $_.Name)
    if ($a.Hash -ne $b.Hash) { Write-Error "GOLDEN DIFF: $($_.Name)" } else { Write-Host "OK $($_.Name)" }
}
```

Byte-stability was verified at capture time: two independent full runs produced 10/10
byte-identical PNGs (see Story 11.1 Dev Agent Record).
