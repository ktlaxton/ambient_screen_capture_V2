# PRD Quality Review — Unified Desktop-Space Effects (One Scene Across All Monitors)

- **PRD:** `_bmad-output/initiative-ambient-screen-capture-v2/prd-ambient_screen_capture_V2-2026-07-24/prd-ambient_screen_capture_V2-2026-07-24.md`
- **Addendum:** `addendum.md` (reviewed alongside)
- **Rubric:** `.claude/skills/bmad-prd/assets/prd-validation-checklist.md`
- **Calibration:** launch-stakes, tightly-scoped single-feature PRD; solo-owner desktop product; capability-spec shape and absence of user journeys are deliberate and not treated as defects.

## Overall verdict

This is a genuinely good single-feature PRD: it has a real thesis ("correctness fix to the product's core promise," earned by specific competitor evidence), decisions stated as decisions with the contrarian one flagged, counter-metrics built into the goals, and an unusually clean scope boundary. What's at risk is narrower: the one decision that the PRD itself says "reorders everything" — launch-window update vs. go-live blocker — is still an open [ASSUMPTION], and a handful of FR-level phrases ("physical-ish scale," "visually indistinguishable," "where avoidable") leave done-ness softer than the rest of the document deserves. Fix those and this is ready to feed architecture.

**Gate: pass-with-fixes.**

## Decision-readiness — strong

The PRD makes its choices out loud. Replace-not-toggle is stated in Problem & Vision with an honest `[NOTE FOR PM]` naming the industry norm it defies ("every comparable product... retains a per-monitor mode... owner has explicitly chosen replace-not-toggle") and a concrete revisit trigger (beta feedback) — that is exactly what the rubric asks for, and the decision log confirms it was an informed owner call. Free/Premium gating unchanged is stated flatly (NFR3), not hedged. Open Questions are real questions: OQ1b (logical vs. physical mapping) is a live architecture fork with the trade-off named, OQ2 admits the bars-on-vertical-stack degenerate case rather than hiding it, OQ3 defers cost scaling to a named spike.

The one decision-readiness gap is the Rollout section: the PRD explicitly says the phase decision "reorders everything" if it flips, yet it ships as an unconfirmed assumption. It is flagged honestly (which is why this dimension is still *strong*), but on a launch-stakes PRD that flag must actually be resolved before finalize, not just carried.

### Findings
- **high** Rollout phase-blocker assumption unresolved (§ Rollout & Release) — "[ASSUMPTION — phase-blocker to confirm]... If you instead consider per-monitor rendering embarrassing enough to hold the launch, that decision reorders everything." The single sequencing decision that changes everything downstream is still open on a launch-stakes PRD. The decision log lists it as an open item for the owner at finalize. *Fix:* obtain the owner's explicit go-live-blocker-or-not call and convert the assumption to a stated decision before this PRD feeds architecture/story creation.

## Substance over theater — strong

Nothing here is furniture. There are no personas (correct for a solo-owner desktop product), the Vision is product-specific and could not swap into another PRD ("an aurora ribbon flows off monitor 1's right edge and arrives on monitor 2's left edge where and when it should"), and Market Context is the opposite of innovation theater — it cites named competitors with their specific failure modes (Wallpaper Engine devs calling mixed-size spanning "fundamentally unfixable," SignalRGB dual-screen ambience as an open user request) and lands a defensible differentiation claim tied back to specific FRs ("precisely the four failures this PRD eliminates (FR3, FR2, Goal 2)"). NFRs are product-specific with real constraints (NFR1 bounds cost by per-monitor pixel count; NFR2 names the exact bridge-mirroring guardrail and path; NFR5 defines the failure-isolation requirement concretely). The addendum correctly holds architecture depth (Resolume-model vs. deterministic replication) out of the PRD proper.

### Findings
- (none)

## Strategic coherence — strong

The thesis is crisp — the headline promise ("ambient light that wraps your whole workspace") breaks on multi-monitor desks, Edge Glow proves the model, the other 10 effects must join it — and every feature group serves it: A is the coordinate model, B applies it per effect, C makes it temporally true, D keeps it true under topology change, E proves it. Goals include both a counter-metric guard (Goal 3: solo users must see no change) and a performance counter-metric (Goal 4), satisfying the rubric's counter-metrics ask. Scope kind is coherent (a correctness/experience fix, not a platform or revenue play) and the out-of-scope list matches that logic. This does not read as a backlog with headings.

### Findings
- (none)

## Done-ness clarity — adequate

Most FRs carry a testable consequence: FR3 gives the exact failure modes ("never teleports or duplicates"), FR9 gives a tolerance ("within one frame"), Goal 1 binds continuity to a concrete acceptance matrix (the simulator's seven named scenarios), FR15 names the deterministic test seam. That is better than most PRDs. But several load-bearing phrases are exactly the "graceful/reasonable" pattern the rubric says to flag:

- FR2: "consistent **physical-ish** scale" — the hedge word is doing real work, and the FR's acceptance is genuinely undecidable until OQ1b resolves. As written an engineer cannot say when FR2 is done.
- Goal 3 / FR4: "**visually indistinguishable** / **visually identical**" names no verification mechanism, even though FR15's headless render hook is sitting right there and could pixel-compare single-monitor output old-vs-new.
- FR12: re-map "without restarting the app or resetting the scene **where avoidable**" — "where avoidable" is unfalsifiable; the trailing [ASSUMPTION] (reset allowed on topology change, not on source switch) actually contains the testable rule, but it is framed as an assumption rather than the requirement.

### Findings
- **medium** FR2 acceptance is undecidable as written (§ FR2) — "consistent physical-ish scale" has no test until the logical-vs-physical fork (OQ1b) is decided. *Fix:* state FR2's v1 acceptance in logical-coordinate terms (element crossing a boundary maintains logical size/velocity continuity per the FR2 assumption) and mark physical-unit mapping as the OQ1b upgrade path.
- **medium** "Visually indistinguishable" has no named verification (§ Goal 3, FR4) — the counter-metric that protects existing solo users cannot currently be checked. *Fix:* one sentence tying Goal 3/FR4 to the FR15 headless hook (e.g. single-monitor golden-frame comparison for each of the 10 effects).
- **low** FR12 "where avoidable" is unfalsifiable (§ FR12) — the real rule lives in the trailing assumption. *Fix:* promote "scene state may reset on topology change but not on source switch; reflow < 1 s" from [ASSUMPTION] to the FR body once confirmed.

## Scope honesty — strong

Omissions are explicit, not inferred: an out-of-scope list that names the tempting adjacencies (new effects, bezel compensation, capture/licensing/packaging changes), a "Deliberately rejected" section in the addendum (OS-level display fusion; the toggle, with its revisit trigger), and seven inline [ASSUMPTION] tags on precisely the inferences the owner didn't directly confirm (fps baseline, logical-proxy mapping, bars anchoring, kaleidoscope center-in-gap, reflow budget, OS-geometry-as-truth, rollout phase). The decision log round-trips cleanly against the PRD. Open-items density is appropriate for the stakes: most assumptions are correctly deferred to the architecture phase; only the rollout one gates the launch decision itself (already raised as the high finding above, not double-counted here).

### Findings
- **medium** No Assumptions Index (§ document end) — seven inline [ASSUMPTION] tags exist but there is no index at the end, so the finalize confirmation sweep has no single checklist and downstream extraction must grep the prose. *Fix:* add an Assumptions Index section listing all seven with their locations and confirmation status.

## Downstream usability — adequate

This is a chain-top PRD (it explicitly feeds bmad-create-architecture via the addendum), so traceability matters. FR IDs are contiguous FR1–FR16 with no duplicates; internal cross-references resolve (FR3→Goal-model, FR6→FR-group, FR11→addendum, FR14/FR15→Epic 10 assets, NFR2→`src/Engine/Bridge/`); domain nouns ("scene," "viewport," "desktop bounding box," "source monitor," "curated scenario") are used consistently throughout. Absence of UJs is the deliberate calibrated choice and is not a defect. What's missing is a Glossary: terms like *scene space*, *viewport*, *desktop bounding box*, *source monitor*, *topology change* are used consistently but never defined, and "scene" in particular carries a precise meaning (simulation state in desktop coordinates) that an architecture agent should not have to reconstruct from the Vision paragraph.

### Findings
- **low** No Glossary (§ whole document) — terms are used consistently, so this is friction rather than ambiguity, but a chain-top PRD feeding architecture and stories would extract more cleanly with 5–6 defined terms (scene, scene space, viewport, desktop bounding box, source monitor, topology change). *Fix:* add a short Glossary.

## Shape fit — strong

Capability-spec shape for a solo-owner desktop product is the right call, and the PRD executes it without over-formalizing: no persona scaffolding, no UJ overhead for a trivial journey, SMs framed as verifiable product behaviors rather than adoption metrics. Brownfield references check out against the known codebase surface: `MonitorLayout.ComputeRelation`, `WindowConfigPayload`, `monitorProjection.ts`, `LedProjection` (Epic 8), the Layout Simulator scenario library and 10.5 headless hook (Epic 10), Velopack auto-update (Epic 7), RELEASE-CHECKLIST.md (Story 9.4) — all consistent with the project's recorded history. Rigor level matches launch stakes without ceremony.

### Findings
- (none)

## Mechanical notes

- **Assumptions Index roundtrip:** fails in one direction — all inline [ASSUMPTION] tags exist but no index exists to roundtrip against (raised as a medium finding under Scope honesty).
- **ID continuity:** FR1–FR16 contiguous, no gaps or duplicates. Goals 1–4 contiguous. NFR1–NFR5 contiguous. Open Questions numbered 1, 1b, 2, 3 — the "1b" insertion (elevated post-research) is explained inline but is a minor numbering wart; renumber 1–4 at finalize.
- **Glossary drift:** none observed — "scene"/"viewport"/"desktop bounding box" are used with consistent case and meaning throughout PRD and addendum; no synonym drift (e.g. "canvas" appears only in the addendum's LedProjection context, correctly).
- **Cross-references:** all internal refs resolve (FR11→addendum architecture candidates; FR14/FR15→Epic 10 assets; NFR2→bridge guardrail path). External file refs (`docs/SIMULATOR.md`, `RELEASE-CHECKLIST.md`, `src/Engine/Bridge/`) are consistent with the repo's known structure.
- **Front-matter:** status is `draft` — consistent with the unresolved rollout assumption; should flip only after the finalize confirmations land.

## Summary of findings

| Severity | Count |
|---|---|
| Critical | 0 |
| High | 1 |
| Medium | 3 |
| Low | 2 |

**Dimension verdicts:** Decision-readiness — strong · Substance over theater — strong · Strategic coherence — strong · Done-ness clarity — adequate · Scope honesty — strong · Downstream usability — adequate · Shape fit — strong.

**Gate: pass-with-fixes** — no critical findings, no broken dimensions; the high finding (rollout phase confirmation) is an owner decision to capture, not a rewrite.
