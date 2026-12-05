---
type: migration
title: "BMAD v6 to v7: Epic 11 planning into the v7 initiative layout"
status: done
created: 2026-12-05
---

# BMAD v6 to v7 migration plan

Migration: `method` migration-1 (v6 to v7), from `.claude/skills/bmod-method/migration-1.toml`.

## Source folders and backup

- Output folder: `_bmad-output`
- Planning folder (`modules.bmm.planning_artifacts`): `_bmad-output/planning-artifacts`
- Implementation folder (`modules.bmm.implementation_artifacts`): `_bmad-output/implementation-artifacts`
- Backup: `.v6-v7-migration-backup-20261205-1644/` (copy of `_bmad/` and `_bmad-output/`, 46 files, gitignored by its own `.gitignore`, never committed)

Detect signals matched: `epics.md` under the planning folder; `sprint-status.yaml` under the implementation folder; v6 story files `11-<M>-<slug>.md`; dated PRD run folder `prds/prd-<name>-2026-07-24/prd.md`.

## Questions and answers

| Question | Answer | Reason |
|---|---|---|
| Planning content is `_bmad-output/planning-artifacts` (Epic 11 PRD run folder, architecture, epics.md, readiness report) and implementation content is `_bmad-output/implementation-artifacts` (stories 11.1-11.7, sprint-status.yaml, owner checklist, Epic 10 retro). Right, and any elsewhere? | Yes; none elsewhere | Owner, 2026-12-05. Epics 1-10 (`docs/stories/`, BMAD v4 format) are archived separately under `docs/archive/`, not migrated. |
| Will this touch other repos, or should planning keep its own git history? (`workspace`) | No | Owner: single repo (`repo_topology = monorepo`). Step 6 is a no-op. |
| Stories 11.4-11.7 are in review: finish them in v6 first (default)? | No, migrate now as `in-review` | Owner, 2026-12-05. Owner visual verification (`EPIC-11-OWNER-VERIFICATION.md`) continues under v7. |
| Fold unstarted stories' files into their entries? | Not applicable | No story is unstarted: 11.1-11.3 done, 11.4-11.7 in review. Every story file becomes a plan. |

## Target tree

```
_bmad-output/
  initiative-ambient-screen-capture-v2/                 # was planning-artifacts/ (git mv)
    initiative-ambient-screen-capture-v2.md             # envelope (new)
    prd-ambient_screen_capture_V2-2026-07-24/           # was prds/prd-ambeint_screen_capture_V2-2026-07-24/
      prd-ambient_screen_capture_V2-2026-07-24.md       # was prd.md
      addendum.md  review-rubric.md  .decision-log.md
    architecture-ambient_screen_capture_V2/
      architecture-ambient_screen_capture_V2.md         # was architecture.md
    implementation-readiness-report-2026-07-24/
      implementation-readiness-report-2026-07-24.md
    tickets/
      tickets.toml                                      # [[epic]] id 11
      epic-unified-desktop-space-effects/
        epic-unified-desktop-space-effects.md           # epic envelope (new)
        EPIC-11-OWNER-VERIFICATION.md                   # evidence, unchanged
        tickets/
          tickets.toml                                  # 7 [[entry]], ids 1-7
          story-<v6 slug>-plan.md  x7                   # v6 story files, now plans
    archive-v6/
      epics.md  sprint-status.yaml                      # unchanged
  backlog/.gitkeep
  archive/.gitkeep
  migration-v6-v7/migration-v6-v7.md                    # this file
```

### Deviations from the migration's naming rules (for approval)

1. **PRD folder spelling.** The rule keeps a moved document folder's v6 name. The v6 name carries the misspelled project name (`prd-ambeint_screen_capture_V2-2026-07-24`); the project folder was renamed to the correct spelling today, so the folder moves as `prd-ambient_screen_capture_V2-2026-07-24` (date kept).
2. **Epic slug.** The rule derives it from the full epic title ("One Scene Across All Monitors — Unified Desktop-Space Effects"), giving a 60-character slug and plan paths near the Windows 260-character limit. The PRD's own name for the feature is used instead: `epic-unified-desktop-space-effects`.

## Initiative: initiative-ambient-screen-capture-v2

- Title "Unified Desktop-Space Effects — One Scene Across All Monitors" (the PRD's title; project name gives the folder).
- Requirements: R1-R16, one per PRD FR, `R<n> (FR-n): <line>` in the PRD's words.
- Constraints: C1-C5 from NFR1-NFR5, C6 the PRD's scope limits (Edge Glow, `LedProjection`, capture, licensing, packaging, and the single-source rule untouched).
- Done when: from PRD Goals 1-4 (continuity, synchrony, single-monitor invariance, performance counter-metric).
- `sources:` the PRD; `companions:` the architecture document.
- Notes: PRD open questions OQ1, OQ1b, OQ2, OQ3 and assumptions A1-A6 as `Open question:` / `Assumption:` lines. No `action_items` exist in `sprint-status.yaml`.

`tickets/tickets.toml`: one `[[epic]]` id 11, slug `epic-unified-desktop-space-effects`, covers R1-R16 (coverage map: "FRs covered: FR1–FR16 (all)"). `next_id = 12` (numbering continues the project sequence after Epic 10, as `epics.md` states).

## Epic: epic-unified-desktop-space-effects

- Status `in-progress` (from `sprint-status.yaml`). Requirements R1-R16 `(parent R<n>)`. Constraints C1-C6.
- Done when (proposed, for confirmation):
  - Every curated simulator scenario shows all 10 effects as one continuous scene across monitor boundaries, owner-verified (R1-R7, R14).
  - Clock, audio, and stochastic state agree across viewports within one frame; a reloaded window rejoins in sync (R9-R11, C5).
  - Single-monitor golden frames match the pre-change baseline; no effect drops below its fps baseline (R4, C1).
  - The banned-API test guards `web/src/effects/`; xUnit and Vitest are green (C4).
  - `docs/SIMULATOR.md` and the README document unified rendering and its caveats (R16).
- No retrospective exists (`epic-11-retrospective: optional`).

### Entries and plans

`after` follows the dependency chain `epics.md` states ("foundation (audit + baseline → scene payload → clock/hash helpers) before the per-effect migrations", "closing validation (11.7)").

| id | v6 key | Title | covers | after | Plan file | Type | v7 status | Baseline |
|---|---|---|---|---|---|---|---|---|
| 1 | 11-1-determinism-audit-performance-baseline | Determinism Audit & Performance Baseline | R4, R15 | — | story-determinism-audit-performance-baseline-plan.md | chore | done | fa1a58614b3323a9cca78ad2bbafd7d3d59c0d69 (recorded) |
| 2 | 11-2-scene-payload-scene-space-foundation | Scene Payload & Scene-Space Foundation | R1, R2, R3, R4, R12, R13 | 1 | story-scene-payload-scene-space-foundation-plan.md | feature | done | missing |
| 3 | 11-3-shared-clock-hash-boundary-harness | Shared Clock, Hash & Boundary-Agreement Harness | R9, R10, R11 | 2 | story-shared-clock-hash-boundary-harness-plan.md | feature | done | missing |
| 4 | 11-4-continuous-field-effects | Continuous Field Effects Span the Desk (Plasma, Aurora, Nebula, Rain) | R2, R3, R5, R8 | 3 | story-continuous-field-effects-plan.md | feature | in-review | missing |
| 5 | 11-5-particle-event-effects | Particle & Event Effects Span the Desk (Particles, Fire, Ripple) | R5, R11 | 3 | story-particle-event-effects-plan.md | feature | in-review | missing |
| 6 | 11-6-desk-wide-instruments | Desk-Wide Instruments (Spectrum Bars, Waveform, Kaleidoscope) | R6, R7 | 3 | story-desk-wide-instruments-plan.md | feature | in-review | missing |
| 7 | 11-7-epic-validation-enforcement-docs | Epic Validation, Enforcement & Documentation | R14, R15, R16 | 4, 5, 6 | story-epic-validation-enforcement-docs-plan.md | feature | in-review | missing |

Status reconciliation: the story files for 11.1 and 11.2 still say `Status: review`, but `sprint-status.yaml` (updated later, header "11-1..11-3 done") says `done`. The tracker wins; the plans say `done`. Each plan keeps its v6 story file's full text (criteria, tasks, dev record, review findings) with the `epics.md` criteria merged in under `## Criteria from epics.md`. Missing baselines are not inferred from today's HEAD.

## Loose implementation files

- `EPIC-11-OWNER-VERIFICATION.md`: evidence for Epic 11, moves unchanged into the epic folder.

## What stays in place

- `_bmad-output/implementation-artifacts/epic-10-retro-2026-07-24.md`: the retrospective of Epic 10, which is not part of this initiative (Epics 1-10 live in `docs/stories/`). Not recognized by this migration; left in place. The owner chose to archive Epics 1-10, so the follow-up docs cleanup moves it to `docs/archive/` beside them.

## Configuration and repository

- `_bmad/custom/config.user.toml`: add `active_initiative = "initiative-ambient-screen-capture-v2"` under `[core]` (personal, gitignored).
- No `_bmad/custom/` overrides name moved paths. No other module config keys point inside the planning folder.
- `planning_artifacts` / `implementation_artifacts` are left for `bmad setup`'s v6 cleanup, run after this migration.
- Commits after steps 7, 8, 11, 13, 14 (6, 9, 10, 12 are no-ops). The backup is never staged.

## Path rewrites

Inside the store: `inputDocuments:` and links naming `_bmad-output/planning-artifacts/...`, `prds/prd-ambeint_screen_capture_V2-2026-07-24/...`, and `_bmad-output/implementation-artifacts/...` in live files, recomputed to the new locations. `archive-v6/` stays unchanged.

Outside the store: listed in the report for the owner; not edited by this migration.

## Approval

Approved as written by the owner, 2026-12-05 (naming deviations 1-2 and the epic "Done when" included).

## Checklist results

Run 2026-12-05 after steps 7-14.

| # | Item | Result |
|---|---|---|
| 1 | Every v6 source file placed or listed | Pass. 17 source files: 16 under the initiative (documents, `archive-v6/`, plans, epic evidence); `epic-10-retro-2026-07-24.md` left in place with its reason. |
| 2 | Document folders keep v6 names and every file; main file or router; `initiative-`, `backlog/`, `archive/` exist | Pass, with approved deviation 1 (PRD folder spelling). `backlog/` and `archive/` hold `.gitkeep`. |
| 3 | Dated versions all present | Pass. One version of each document. |
| 4 | `tickets.py status` exits 0; counts match tracking | Pass. Exit 0; 7 stories (3 done, 4 review) = 7 story keys in `sprint-status.yaml`. |
| 5 | One entry and one plan per story; `find` returns each plan | Pass. `find 11.1`..`11.7` each return their `story-<slug>-plan.md`. No epic story files written. |
| 6 | Plans have build type and mapped status; baselines kept or disclosed | Pass. done stays done, review is `in-review`. Baseline kept for 11.1 (`fa1a586`); missing for 11.2-11.7, disclosed. No retrospectives exist. |
| 7 | `covers` ids resolve; every PRD requirement covered | Pass. `tickets.py trace` exit 0, `clean: true`; no uncovered or dangling ids. Plans gained `**Traces:**` lines so plan coverage matches entries. |
| 8 | No pre-release spec folders remain | Pass. None existed. |
| 9 | Live paths resolve | Pass. Every `_bmad-output/...` path in live store files resolves; unresolved v6 paths remain only in `archive-v6/` (kept unchanged by rule) and one prose sentence describing the v6 layout in the readiness report. |
| 10 | `active_initiative` set; output folder resolves | Pass. `_bmad/custom/config.user.toml` `[core] active_initiative = "initiative-ambient-screen-capture-v2"`; `core.output_folder = "_bmad-output"`. |
| 11 | Module config keys for moved folders updated | Pass. None point inside the planning folder. |
| 12 | Store under git as answered | Pass. Single repo; no second repository. |
| 13 | Backup complete and never committed | Pass. 46 files in `.v6-v7-migration-backup-20261205-1644/`; `git log --all` shows no commit touching it. |
| 14 | Plan records questions, answers, backup, results | Pass. |

Notes recorded during the run:
- `hitl = true` on entries 4-7: their criteria require owner visual verification in the simulator (the migration's default is `false`).
- Initiative `sources:`/`companions:` also list `archive-v6/epics.md` and the readiness report, so `tickets.py status` reports no unadopted runs.
- References outside the store to the old v6 folders: none.
