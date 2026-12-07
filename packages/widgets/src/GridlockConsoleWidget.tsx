import { useEffect, useId, useState, type Ref } from "react";
import { MotionConfig } from "motion/react";
import {
  WorkspaceLayoutSchema,
  type WorkspaceLayout,
} from "@samasastudio/gridlock-core/schemas";
import {
  DossierStatusBadge,
  type GridlockWidgetTheme,
} from "./DossierPrimitives.tsx";
import { ConsoleCommandBar } from "./ConsoleCommandBar.tsx";
import { DossierTitle } from "./RepairChangelogSections.tsx";
import { WorkspaceLayoutRenderer } from "./WorkspaceLayoutRenderer.tsx";
import { CONSOLE_WIDGET_STYLESHEET_NODE } from "./console-widget-styles.ts";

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

type PromiseResolutionState =
  | { ok: true; layout: WorkspaceLayout }
  | { ok: false; message: string };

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
  const resolvedStarters =
    starterQueries && starterQueries.length > 0
      ? starterQueries.slice(0, 3)
      : DEFAULT_STARTER_QUERIES;

  const [draftQuery, setDraftQuery] = useState("");
  const [promiseEntry, setPromiseEntry] = useState<{
    promise: Promise<WorkspaceLayout>;
    result: PromiseResolutionState;
  } | null>(null);

  useEffect(() => {
    if (initialLayout !== undefined || !snapshotPromise) {
      setPromiseEntry(null);
      return;
    }

    const token = { cancelled: false };

    void snapshotPromise
      .then((rawLayout: unknown) => {
        if (token.cancelled) return;
        const parsed = WorkspaceLayoutSchema.safeParse(rawLayout);
        setPromiseEntry({
          promise: snapshotPromise,
          result: parsed.success
            ? { ok: true, layout: parsed.data }
            : { ok: false, message: "Malformed WorkspaceLayout snapshot payload" },
        });
      })
      .catch((error: unknown) => {
        if (token.cancelled) return;
        setPromiseEntry({
          promise: snapshotPromise,
          result: {
            ok: false,
            message:
              error instanceof Error
                ? error.message
                : "Unable to resolve WorkspaceLayout snapshot",
          },
        });
      });

    return () => {
      token.cancelled = true;
      setPromiseEntry(null);
    };
  }, [initialLayout, snapshotPromise]);

  const parsedInitial =
    initialLayout !== undefined ? WorkspaceLayoutSchema.safeParse(initialLayout) : null;
  const staticLayoutError =
    parsedInitial && !parsedInitial.success
      ? "Malformed initialLayout WorkspaceLayout props"
      : null;
  const matchedPromiseResult =
    initialLayout === undefined &&
    snapshotPromise !== undefined &&
    promiseEntry?.promise === snapshotPromise
      ? promiseEntry.result
      : null;
  const isLoadingSnapshot =
    initialLayout === undefined &&
    snapshotPromise !== undefined &&
    matchedPromiseResult === null;
  const snapshotLayoutError =
    matchedPromiseResult && !matchedPromiseResult.ok ? matchedPromiseResult.message : null;

  const resolvedLayout: WorkspaceLayout | null = parsedInitial?.success
    ? parsedInitial.data
    : initialLayout === undefined && matchedPromiseResult?.ok
      ? matchedPromiseResult.layout
      : null;
  const staticOrPromiseError =
    initialLayout !== undefined ? staticLayoutError : snapshotLayoutError;

  const hasRefinableLayout = resolvedLayout !== null && !resolvedLayout.isEmpty;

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
          hasRefinableLayout={hasRefinableLayout}
          staticOrPromiseError={staticOrPromiseError}
          onDraftChange={setDraftQuery}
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
                  onClick={() => setDraftQuery(starter)}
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
