import type { ReactNode, Ref } from "react";
import { MotionConfig } from "motion/react";
import {
  WorkspaceCardNodeSchema,
  type WorkspaceCardNode,
  type WorkspaceLayout,
} from "@samasastudio/gridlock-core/schemas";
import { ConnectorHealthCard } from "./ConnectorHealthCard.tsx";
import {
  RELIEF_RETICLE_ICON,
  type GridlockWidgetDensity,
  type GridlockWidgetTheme,
} from "./DossierPrimitives.tsx";
import { FrameTimelineScrubber } from "./FrameTimelineScrubber.tsx";
import { MetricComparisonTable } from "./MetricComparisonTable.tsx";
import { ObservationTimeline } from "./ObservationTimeline.tsx";
import { ProjectDossierCard } from "./ProjectDossierCard.tsx";
import {
  WorkspaceCardAlertFallback,
  WorkspaceCardErrorBoundary,
} from "./WorkspaceCardErrorBoundary.tsx";
import { WORKSPACE_CARD_STYLESHEET_NODE } from "./workspace-card-styles.ts";

export interface WorkspaceLayoutRendererProps {
  layout: WorkspaceLayout;
  theme?: GridlockWidgetTheme;
  density?: GridlockWidgetDensity;
  apiBaseUrl?: string;
  assetUrlOverrides?: Readonly<Record<string, string>>;
  emptyTitle?: string;
  emptyMessage?: string;
  ref?: Ref<HTMLDivElement>;
}

interface RenderNodeOptions {
  density: GridlockWidgetDensity;
  apiBaseUrl?: string;
  assetUrlOverrides?: Readonly<Record<string, string>>;
}

function extractRawNodeMeta(
  rawNode: unknown,
  index: number
): { nodeId: string; componentName?: string } {
  if (typeof rawNode === "object" && rawNode !== null) {
    const record = rawNode as Record<string, unknown>;
    const nodeId =
      typeof record.nodeId === "string" && record.nodeId.trim().length > 0
        ? record.nodeId
        : `invalid-node-${index}`;
    const componentName =
      typeof record.component === "string" && record.component.trim().length > 0
        ? record.component
        : undefined;
    return { nodeId, componentName };
  }

  return { nodeId: `invalid-node-${index}` };
}

function renderWorkspaceCardNode(node: WorkspaceCardNode, options: RenderNodeOptions): ReactNode {
  const { density, apiBaseUrl, assetUrlOverrides } = options;

  switch (node.component) {
    case "ProjectDossierCard":
      return (
        <ProjectDossierCard
          nodeId={node.nodeId}
          citedProject={node.citedProject}
          theme="inherit"
          density={density}
        />
      );
    case "FrameTimelineScrubber":
      return (
        <FrameTimelineScrubber
          nodeId={node.nodeId}
          timeline={node.timeline}
          initialIllustrationId={node.initialIllustrationId}
          theme="inherit"
          density={density}
          apiBaseUrl={apiBaseUrl}
          assetUrlOverrides={assetUrlOverrides}
        />
      );
    case "ObservationTimeline":
      return (
        <ObservationTimeline
          nodeId={node.nodeId}
          projectNumbers={node.projectNumbers}
          observations={node.observations}
          theme="inherit"
          density={density}
        />
      );
    case "MetricComparisonTable":
      return (
        <MetricComparisonTable
          nodeId={node.nodeId}
          rows={node.rows}
          theme="inherit"
          density={density}
        />
      );
    case "ConnectorHealthCard":
      return (
        <ConnectorHealthCard
          nodeId={node.nodeId}
          changelog={node.changelog}
          scorecard={node.scorecard}
          theme="inherit"
          density={density}
        />
      );
  }
}

export function WorkspaceLayoutRenderer(props: WorkspaceLayoutRendererProps) {
  const {
    layout,
    theme = "inherit",
    density,
    apiBaseUrl,
    assetUrlOverrides,
    emptyTitle = "No Workspace Cards",
    emptyMessage = "No hydrated workspace cards are available for this corridor query.",
    ref,
  } = props;
  const cardDensity: GridlockWidgetDensity = density ?? "compact";
  const rawNodes: readonly unknown[] = Array.isArray(layout?.nodes) ? layout.nodes : [];
  const isEmpty = rawNodes.length === 0;
  const generatedAtKey = typeof layout?.generatedAt === "string" ? layout.generatedAt : "";

  return (
    <MotionConfig reducedMotion="user">
      <div
        ref={ref}
        className="gridlock-dossier-surface gridlock-workspace-layout"
        data-gridlock-theme={theme}
        data-gridlock-density={cardDensity}
        data-workspace-layout-version={layout?.version ?? 1}
        data-workspace-layout-empty={isEmpty ? "true" : "false"}
      >
        {WORKSPACE_CARD_STYLESHEET_NODE}
        {isEmpty ? (
          <section className="gridlock-workspace-empty" aria-label={emptyTitle}>
            <p className="gridlock-empty-row">
              {RELIEF_RETICLE_ICON}
              <span>
                <strong>{emptyTitle}:</strong> {emptyMessage}
              </span>
            </p>
          </section>
        ) : (
          rawNodes.map((rawNode, index) => {
            const parsed = WorkspaceCardNodeSchema.safeParse(rawNode);
            if (!parsed.success) {
              const meta = extractRawNodeMeta(rawNode, index);
              return (
                <WorkspaceCardAlertFallback
                  key={`${meta.nodeId}-${index}`}
                  nodeId={meta.nodeId}
                  componentName={meta.componentName}
                  theme="inherit"
                  density={cardDensity}
                  errorPrefix="Malformed WorkspaceCardNode:"
                  message={parsed.error.issues[0]?.message ?? "Invalid workspace card node"}
                />
              );
            }

            const node = parsed.data;
            return (
              <WorkspaceCardErrorBoundary
                key={`${node.nodeId}-${index}`}
                resetKey={`${apiBaseUrl ?? "::static"}::${generatedAtKey}::${node.nodeId}::${node.component}`}
                nodeId={node.nodeId}
                componentName={node.component}
                theme="inherit"
                density={cardDensity}
              >
                {renderWorkspaceCardNode(node, {
                  density: cardDensity,
                  apiBaseUrl,
                  assetUrlOverrides,
                })}
              </WorkspaceCardErrorBoundary>
            );
          })
        )}
      </div>
    </MotionConfig>
  );
}
