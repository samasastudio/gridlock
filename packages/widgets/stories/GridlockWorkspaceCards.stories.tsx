import type { CSSProperties, ComponentType } from "react";
import type { WorkspaceLayout } from "@samasastudio/gridlock-core/schemas";
import { WORKSPACE_CARD_STYLESHEET_NODE } from "../src/workspace-card-styles.ts";
import {
  ConnectorHealthCard,
  DossierStatusBadge,
  FrameTimelineScrubber,
  MetricComparisonTable,
  ObservationTimeline,
  ProjectDossierCard,
  WorkspaceLayoutRenderer,
  type GridlockWidgetTheme,
} from "../src/index.ts";
import {
  DEFAULT_BRIEF_NODES,
  STORY_COMPUTE_CAMPUS_PROJECT,
  STORY_DEGRADED_CHANGELOG,
  STORY_DEGRADED_SCORECARD,
  STORY_FRAME_ASSET_OVERRIDES,
  STORY_FRAME_TIMELINE,
  STORY_HEALTHY_CHANGELOG,
  STORY_HEALTHY_SCORECARD,
  STORY_INTERLEAVED_OBSERVATIONS,
  STORY_LOGISTICS_SHELL_PROJECT,
  STORY_SUBSTATION_YARD_PROJECT,
  type WorkspacePreviewNode,
} from "./workspace-card-fixtures.ts";

export interface StoryMeta<TProps> {
  title: string;
  component: ComponentType<TProps>;
  tags?: readonly string[];
}

export interface StoryObj<TProps> {
  args: TProps;
}

export type WorkspaceShowcaseSurfaceMode = "brief-sheet" | "standalone";

export interface WorkspaceCardsShowcaseProps {
  nodes?: readonly WorkspacePreviewNode[];
  surfaceMode?: WorkspaceShowcaseSurfaceMode;
  briefTitle?: string;
  theme?: GridlockWidgetTheme;
  apiBaseUrl?: string;
  assetUrlOverrides?: Readonly<Record<string, string>>;
}

const DEFAULT_BRIEF_TITLE =
  "Williamson–Hays 345kV Corridor Investigative Brief";

const BRIEF_HEADER_STYLE: CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "0.75rem 1rem",
  paddingBlockEnd: "1.25rem",
};

const BRIEF_TITLE_STYLE: CSSProperties = {
  fontSize: "clamp(1.4rem, 1.18rem + 0.65cqi, 1.75rem)",
  fontWeight: 800,
  letterSpacing: "-0.025em",
  lineHeight: 1.12,
  minInlineSize: 0,
  overflowWrap: "anywhere",
};

const STANDALONE_STACK_STYLE: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: "1.75rem",
};

function renderStandaloneCard(
  node: WorkspacePreviewNode,
  cardTheme: GridlockWidgetTheme,
  assetUrlOverrides: Readonly<Record<string, string>> | undefined = STORY_FRAME_ASSET_OVERRIDES
) {
  switch (node.component) {
    case "ProjectDossierCard":
      return (
        <ProjectDossierCard
          key={node.nodeId}
          nodeId={node.nodeId}
          citedProject={node.citedProject}
          theme={cardTheme}
        />
      );
    case "FrameTimelineScrubber":
      return (
        <FrameTimelineScrubber
          key={node.nodeId}
          nodeId={node.nodeId}
          timeline={node.timeline}
          initialIllustrationId={node.initialIllustrationId}
          theme={cardTheme}
          assetUrlOverrides={assetUrlOverrides}
        />
      );
    case "ObservationTimeline":
      return (
        <ObservationTimeline
          key={node.nodeId}
          nodeId={node.nodeId}
          projectNumbers={node.projectNumbers}
          observations={node.observations}
          theme={cardTheme}
        />
      );
    case "MetricComparisonTable":
      return (
        <MetricComparisonTable
          key={node.nodeId}
          nodeId={node.nodeId}
          rows={node.rows}
          theme={cardTheme}
        />
      );
    case "ConnectorHealthCard":
      return (
        <ConnectorHealthCard
          key={node.nodeId}
          nodeId={node.nodeId}
          changelog={node.changelog}
          scorecard={node.scorecard}
          theme={cardTheme}
        />
      );
  }
}

function WorkspaceCardsShowcase(props: WorkspaceCardsShowcaseProps) {
  const nodes = props.nodes ?? DEFAULT_BRIEF_NODES;
  const surfaceMode = props.surfaceMode ?? "brief-sheet";
  const briefTitle = props.briefTitle ?? DEFAULT_BRIEF_TITLE;
  const theme = props.theme ?? "inherit";
  const assetUrlOverrides = props.assetUrlOverrides ?? STORY_FRAME_ASSET_OVERRIDES;

  if (surfaceMode === "standalone") {
    if (nodes.length === 1) {
      return renderStandaloneCard(nodes[0]!, theme, assetUrlOverrides);
    }

    return (
      <div style={STANDALONE_STACK_STYLE}>
        {nodes.map((node) => renderStandaloneCard(node, theme, assetUrlOverrides))}
      </div>
    );
  }

  const briefLayout: WorkspaceLayout = {
    version: 1,
    generatedAt: "2026-11-20T12:00:00.000Z",
    isEmpty: nodes.length === 0,
    nodes: [...nodes],
  };

  return (
    <article
      className="gridlock-dossier-surface"
      data-gridlock-theme={theme}
      data-source-mode={props.apiBaseUrl !== undefined ? "live-fallback" : "story"}
    >
      {WORKSPACE_CARD_STYLESHEET_NODE}
      <header style={BRIEF_HEADER_STYLE}>
        <h2 style={BRIEF_TITLE_STYLE}>{briefTitle}</h2>
        <DossierStatusBadge
          label={`${nodes.length} verified workspace card${nodes.length === 1 ? "" : "s"}`}
        />
      </header>
      <WorkspaceLayoutRenderer
        layout={briefLayout}
        theme="inherit"
        density="compact"
        apiBaseUrl={props.apiBaseUrl}
        assetUrlOverrides={assetUrlOverrides}
      />
    </article>
  );
}

function makeStandaloneStory(
  node: WorkspacePreviewNode
): StoryObj<WorkspaceCardsShowcaseProps> {
  return {
    args: {
      nodes: [node],
      surfaceMode: "standalone",
      theme: "diurnal",
    },
  };
}

const workspaceCardsMeta: StoryMeta<WorkspaceCardsShowcaseProps> = {
  title: "Gridlock/Seam 4/GridlockWorkspaceCards",
  component: WorkspaceCardsShowcase,
  tags: ["autodocs"],
};

export default workspaceCardsMeta;

export const InvestigativeBriefDiurnal: StoryObj<WorkspaceCardsShowcaseProps> = {
  args: {
    nodes: DEFAULT_BRIEF_NODES,
    surfaceMode: "brief-sheet",
    theme: "diurnal",
  },
};

export const InvestigativeBriefNocturnal: StoryObj<WorkspaceCardsShowcaseProps> = {
  args: {
    nodes: DEFAULT_BRIEF_NODES,
    surfaceMode: "brief-sheet",
    theme: "nocturnal",
  },
};

export const StandaloneProjectDossier = makeStandaloneStory({
  nodeId: "standalone-dossier",
  component: "ProjectDossierCard",
  citedProject: STORY_COMPUTE_CAMPUS_PROJECT,
});

export const MultiProjectObservationTimeline = makeStandaloneStory({
  nodeId: "standalone-timeline",
  component: "ObservationTimeline",
  projectNumbers: ["TABS2027003697", "TABS2027004112"],
  observations: STORY_INTERLEAVED_OBSERVATIONS,
});

export const CohortMetricComparison = makeStandaloneStory({
  nodeId: "standalone-comparison",
  component: "MetricComparisonTable",
  rows: [
    STORY_SUBSTATION_YARD_PROJECT,
    STORY_COMPUTE_CAMPUS_PROJECT,
    STORY_LOGISTICS_SHELL_PROJECT,
  ],
});

export const EmptyTimeline = makeStandaloneStory({
  nodeId: "standalone-empty-timeline",
  component: "ObservationTimeline",
  projectNumbers: ["TABS2027003697", "TABS2027004112"],
  observations: [],
});

export const EmptyComparisonTable = makeStandaloneStory({
  nodeId: "standalone-empty-comparison",
  component: "MetricComparisonTable",
  rows: [],
});

export const StandaloneFrameTimelineScrubber = makeStandaloneStory({
  nodeId: "standalone-frame-scrubber",
  component: "FrameTimelineScrubber",
  timeline: STORY_FRAME_TIMELINE,
  initialIllustrationId: "plate_corridor_t2",
});

export const StandaloneConnectorHealth = makeStandaloneStory({
  nodeId: "standalone-connector-health",
  component: "ConnectorHealthCard",
  changelog: STORY_HEALTHY_CHANGELOG,
  scorecard: STORY_HEALTHY_SCORECARD,
});

export const DegradedConnectorHealth = makeStandaloneStory({
  nodeId: "standalone-degraded-connector-health",
  component: "ConnectorHealthCard",
  changelog: STORY_DEGRADED_CHANGELOG,
  scorecard: STORY_DEGRADED_SCORECARD,
});
