import { useId, type Ref } from "react";
import { MotionConfig } from "motion/react";
import type { WorkspaceLayout } from "@samasastudio/gridlock-core/schemas";
import {
  DossierStatusBadge,
  type GridlockWidgetTheme,
} from "./DossierPrimitives.tsx";
import { ConsoleCommandBar } from "./ConsoleCommandBar.tsx";
import { DossierTitle } from "./RepairChangelogSections.tsx";
import { WorkspaceLayoutRenderer } from "./WorkspaceLayoutRenderer.tsx";
import { CONSOLE_WIDGET_STYLESHEET_NODE } from "./console-widget-styles.ts";
import { useConsoleInvestigation } from "./useConsoleInvestigation.ts";

export interface GridlockConsoleWidgetProps {
  initialLayout?: WorkspaceLayout;
  snapshotPromise?: Promise<WorkspaceLayout>;
  apiBaseUrl?: string;
  theme?: GridlockWidgetTheme;
  starterQueries?: readonly string[];
  assetUrlOverrides?: Readonly<Record<string, string>>;
  ref?: Ref<HTMLElement>;
}

const CONSOLE_TITLE = "Corridor Investigation Console";
const DEFAULT_STARTER_QUERIES: readonly string[] = [
  "Compare the largest Texas data center filings by estimated cost and footprint",
  "Show the corridor illustration timeline and recent filing observations",
  "Inspect TDLR connector health, deterministic efficiency, and repair status",
];

const LOADING_PLACEHOLDER_NODE = (
  <div
    role="status"
    aria-live="polite"
    aria-label="Loading Investigation Workspace"
    data-loading-placeholder="console-workspace"
    className="gridlock-loading-placeholder"
  >
    <div className="gridlock-loading-stats" aria-hidden="true">
      <div className="gridlock-loading-stat" />
      <div className="gridlock-loading-stat" />
    </div>
    <div className="gridlock-loading-sheet" aria-hidden="true" />
  </div>
);

export function GridlockConsoleWidget(props: GridlockConsoleWidgetProps) {
  const {
    initialLayout,
    snapshotPromise,
    apiBaseUrl,
    theme = "inherit",
    starterQueries,
    assetUrlOverrides,
    ref,
  } = props;

  const baseId = useId();
  const liveEnabled = apiBaseUrl !== undefined;
  const resolvedStarters =
    starterQueries && starterQueries.length > 0
      ? starterQueries.slice(0, 3)
      : DEFAULT_STARTER_QUERIES;

  const {
    draftQuery,
    isSubmitting,
    isLoadingSnapshot,
    resolvedLayout,
    activeError,
    staticOrPromiseError,
    interactionId,
    tokensUsed,
    updateDraftQuery,
    submitQuery,
    retryLastFailed,
    selectStarterQuery,
    resetWorkspace,
  } = useConsoleInvestigation({
    initialLayout,
    snapshotPromise,
    apiBaseUrl,
  });

  const hasRefinableLayout = resolvedLayout !== null && !resolvedLayout.isEmpty;
  const showReset = liveEnabled && (resolvedLayout !== null || activeError !== null);

  const workspaceStateLabel = isLoadingSnapshot
    ? "loading"
    : resolvedLayout !== null
      ? resolvedLayout.isEmpty
        ? "empty"
        : "active"
      : staticOrPromiseError !== null
        ? "error"
        : "idle";

  const statusBadge = isLoadingSnapshot ? (
    <DossierStatusBadge tone="milestone" label="Loading workspace" />
  ) : resolvedLayout === null && staticOrPromiseError !== null ? (
    <DossierStatusBadge tone="alert" label="Unable to load" />
  ) : resolvedLayout === null ? (
    <DossierStatusBadge tone="milestone" label="Idle · 0 tokens" />
  ) : resolvedLayout.isEmpty ? (
    <DossierStatusBadge tone="milestone" label="0 matches" />
  ) : (
    <DossierStatusBadge
      tone="healthy"
      label={`${resolvedLayout.nodes.length} workspace ${resolvedLayout.nodes.length === 1 ? "card" : "cards"}`}
    />
  );

  return (
    <MotionConfig reducedMotion="user">
      <section
        ref={ref}
        aria-labelledby={`${baseId}-title`}
        className="gridlock-dossier-surface gridlock-console-widget"
        data-gridlock-theme={theme}
        data-console-state={workspaceStateLabel}
      >
        {CONSOLE_WIDGET_STYLESHEET_NODE}
        <header className="gridlock-repair-header">
          <DossierTitle baseId={baseId} title={CONSOLE_TITLE} />
          <div className="gridlock-header-controls">{statusBadge}</div>
        </header>

        <ConsoleCommandBar
          baseId={baseId}
          draftQuery={draftQuery}
          liveEnabled={liveEnabled}
          isSubmitting={isSubmitting}
          hasRefinableLayout={hasRefinableLayout}
          showReset={showReset}
          interactionId={interactionId}
          tokensUsed={tokensUsed}
          activeAlert={activeError?.alert ?? null}
          staticOrPromiseError={staticOrPromiseError}
          onDraftChange={updateDraftQuery}
          onSubmit={(query) => {
            void submitQuery(query);
          }}
          onReset={resetWorkspace}
          onRetry={retryLastFailed}
        />

        {isLoadingSnapshot ? (
          LOADING_PLACEHOLDER_NODE
        ) : resolvedLayout !== null ? (
          <WorkspaceLayoutRenderer
            layout={resolvedLayout}
            theme="inherit"
            density="compact"
            apiBaseUrl={apiBaseUrl}
            assetUrlOverrides={assetUrlOverrides}
            emptyTitle="No Matching Corridor Records"
            emptyMessage="No verified TDLR filings, corridor illustrations, or connector records matched this query."
          />
        ) : staticOrPromiseError !== null ? null : (
          <div className="gridlock-console-starters" data-console-idle="true">
            <p className="gridlock-console-starters-heading">
              Starter investigations (0 tokens until submitted)
            </p>
            <div className="gridlock-console-starter-list">
              {resolvedStarters.map((starter) => (
                <button
                  key={starter}
                  type="button"
                  className="gridlock-console-starter-chip"
                  disabled={isSubmitting}
                  onClick={() => selectStarterQuery(starter)}
                >
                  {starter}
                </button>
              ))}
            </div>
          </div>
        )}
      </section>
    </MotionConfig>
  );
}
