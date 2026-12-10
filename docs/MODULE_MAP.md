# Gridlock Domain & Module Map

Single-context layout across all workspaces (`packages/*` share the root `GLOSSARY.md` and `docs/adr/`).

## Domain References

- **[`GLOSSARY.md`](../GLOSSARY.md)**: Canonical domain terms (`npm run lint` blocks `_Avoid_` terms).
- **[`docs/adr/`](./adr/)**: Architectural Decision Records (`ADR-0001` topology, `ADR-0002` Firestore/GCS spine, `ADR-0003` bounded Gemini Interactions API, `ADR-0004` Clean Architecture `packages/core` layout). Surface any proposed ADR conflict explicitly before editing code.

## Codebase Module Map

Consult this map before exploring so research and reviews open only the files for the active seam.

- **Public entrypoints**: [`packages/core/src/index.ts`](../packages/core/src/index.ts) (Composition Root), [`packages/core/src/interfaces/index.ts`](../packages/core/src/interfaces/index.ts) (`@samasastudio/gridlock-core/schemas`, browser-safe), [`packages/widgets/src/index.ts`](../packages/widgets/src/index.ts)
- **Shared core contracts & adapters**:
  - Schemas & ports: `packages/core/src/interfaces/` (`primitives.ts`, `constants.ts`, `adapter-contracts.ts`, `filing-models.ts`, `run-record-models.ts`, `repair-models.ts`, `painter-models.ts`, `workspace-layout-models.ts`, `ui-orchestration-models.ts`)
  - Adapters: `packages/core/src/adapters/` (`in-memory-repository.ts`, `http-loaders.ts`, `gemini-interactions-client.ts`, `sharp-image-encoder.ts`, `cloud-logging-sink.ts`)
  - HTTP server: `packages/core/src/controllers/` (`http-server.ts`, `http-utils.ts`, plus per-seam route controllers)
- **Seam 1 (TDLR Ingestion, Discovery & Efficiency Scorecard)**:
  - Core: `use-cases/ingest-tdlr-filing.ts`, `run-tdlr-discovery.ts`, `preflight-site-access.ts`, `record-run.ts`, `get-efficiency-scorecard.ts`; `helpers/tdlr-parser.ts`, `tdlr-discovery-filter.ts`, `site-access.ts`, `pii-sanitizer.ts`, `scorecard-math.ts`; `controllers/efficiency-controller.ts`
- **Seam 2 (Out-of-Band Repair Agent & Repair Changelog Widget)**:
  - Core: `use-cases/run-repair-agent.ts`, `get-repair-changelog.ts`; `helpers/sandbox-replay.ts`, `repair-changelog-markdown.ts`; `controllers/repairs-controller.ts`
  - Widgets: `GridlockRepairChangelogWidget.tsx`, `RepairChangelogSections.tsx`, `RepairChangelogTimeline.tsx`, `EfficiencyLineChart.tsx`, `efficiency-chart-series.ts`, `repair-changelog-client.ts`, `repair-changelog-styles.ts`
- **Seam 3 (Stateful Painter Agent, Frame Timelines & Scenario Branching)**:
  - Core: `use-cases/run-painter-agent.ts`, `painter-turn-runner.ts`, `get-frame-timeline.ts`, `branch-illustration.ts`, `timeline-branch-slots.ts`; `helpers/painter-helpers.ts`, `webp-codec.ts`; `controllers/illustrations-controller.ts`
  - Widgets: `GridlockTimelineWidget.tsx`, `TimelineFrameStage.tsx`, `TimelineComparisonStage.tsx`, `TimelineSummarySection.tsx`, `TimelineProvenanceSection.tsx`, `TimelineScenarioBranchSection.tsx`, `useTimelineBranching.ts`, `frame-timeline-client.ts`, `frame-timeline-model.ts`, `timeline-widget-styles.ts`
- **Seam 4 (UI Orchestration Agent & Workspace Layout Cards)**:
  - Core: `use-cases/run-ui-orchestration-agent.ts`, `load-investigation-catalog.ts`, `hydrate-investigation-workspace.ts`; `helpers/investigate-orchestration-catalog.ts`, `investigate-orchestration-seam-catalog.ts`, `investigate-orchestration-prompt.ts`, `investigate-hydrator.ts`, `investigate-seam-hydrator.ts`, `investigate-provenance.ts`; `controllers/investigate-controller.ts`
  - Widgets: `GridlockConsoleWidget.tsx`, `ConsoleCommandBar.tsx`, `useConsoleInvestigation.ts`, `investigate-client.ts`, `console-widget-styles.ts`, `WorkspaceLayoutRenderer.tsx`, `WorkspaceCardErrorBoundary.tsx`, `ProjectDossierCard.tsx`, `ObservationTimeline.tsx`, `MetricComparisonTable.tsx`, `FrameTimelineScrubber.tsx`, `ConnectorHealthCard.tsx`, `workspace-card-model.ts`, `workspace-card-styles.ts`
