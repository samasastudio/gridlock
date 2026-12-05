import { useId, useState, type Ref } from "react";
import { MotionConfig } from "motion/react";
import {
  FrameTimelineScrubberNodeSchema,
  type FrameTimelineResponse,
} from "@samasastudio/gridlock-core/schemas";
import {
  DossierStatusBadge,
  type GridlockWidgetDensity,
  type GridlockWidgetTheme,
} from "./DossierPrimitives.tsx";
import { orderTimelineNodes, resolveActiveTimelineNode } from "./frame-timeline-model.ts";
import { DossierErrorShell, DossierTitle } from "./RepairChangelogSections.tsx";
import { TimelineFrameStage } from "./TimelineFrameStage.tsx";
import { TimelineProvenanceSection } from "./TimelineProvenanceSection.tsx";
import { TimelineSummarySection } from "./TimelineSummarySection.tsx";
import { WORKSPACE_CARD_STYLESHEET_NODE } from "./workspace-card-styles.ts";

export interface FrameTimelineScrubberProps {
  timeline: FrameTimelineResponse;
  initialIllustrationId?: string;
  nodeId?: string;
  theme?: GridlockWidgetTheme;
  density?: GridlockWidgetDensity;
  apiBaseUrl?: string;
  assetUrlOverrides?: Readonly<Record<string, string>>;
  ref?: Ref<HTMLElement>;
}

function FrameTimelineScrubberContent(props: {
  baseId: string;
  timeline: FrameTimelineResponse;
  initialIllustrationId?: string;
  nodeId?: string;
  apiBaseUrl?: string;
  assetUrlOverrides?: Readonly<Record<string, string>>;
}) {
  const {
    baseId,
    timeline,
    initialIllustrationId,
    nodeId,
    apiBaseUrl,
    assetUrlOverrides,
  } = props;
  const stageScopeKey = `${nodeId ?? "::standalone"}::${timeline.timelineId}::${initialIllustrationId ?? ""}::${apiBaseUrl ?? "::static"}`;

  const [selectionState, setSelectionState] = useState<{
    scopeKey: string;
    illustrationId: string | null;
  } | null>(null);
  const [compareState, setCompareState] = useState<{
    scopeKey: string;
    isComparing: boolean;
  } | null>(null);

  const selectedIllustrationId =
    selectionState?.scopeKey === stageScopeKey ? selectionState.illustrationId : null;
  const isComparing =
    compareState?.scopeKey === stageScopeKey ? compareState.isComparing : false;

  const orderedNodes = orderTimelineNodes(timeline.nodes);
  const activeNode = resolveActiveTimelineNode({
    orderedNodes,
    activeCanonicalIllustrationId: timeline.activeCanonicalIllustrationId,
    selectedIllustrationId,
    initialIllustrationId,
  });
  const frameCountLabel = `${orderedNodes.length} ${
    orderedNodes.length === 1 ? "Generated Illustration" : "Generated Illustrations"
  }`;

  const handleSelectIllustration = (illustrationId: string) => {
    setSelectionState({ scopeKey: stageScopeKey, illustrationId });
  };

  const handleCompareChange = (nextComparing: boolean) => {
    setCompareState({ scopeKey: stageScopeKey, isComparing: nextComparing });
  };

  return (
    <>
      <header className="gridlock-repair-header">
        <DossierTitle
          baseId={baseId}
          title="Corridor Frame Timeline"
          connectorId={timeline.timelineId}
        />
        <div className="gridlock-header-controls">
          <DossierStatusBadge tone="healthy" label={frameCountLabel} />
        </div>
      </header>

      <TimelineFrameStage
        baseId={baseId}
        nodes={orderedNodes}
        edges={timeline.edges}
        activeCanonicalIllustrationId={timeline.activeCanonicalIllustrationId}
        activeIllustrationId={activeNode?.plate.illustrationId ?? null}
        isComparing={isComparing}
        onCompareChange={handleCompareChange}
        onSelectIllustration={handleSelectIllustration}
        apiBaseUrl={apiBaseUrl}
        assetUrlOverrides={assetUrlOverrides}
      >
        {activeNode ? (
          <TimelineSummarySection activeNode={activeNode} orderedNodes={orderedNodes}>
            <TimelineProvenanceSection
              timeline={timeline}
              activeNode={activeNode}
              onSelectIllustration={handleSelectIllustration}
            />
          </TimelineSummarySection>
        ) : null}
      </TimelineFrameStage>
    </>
  );
}

export function FrameTimelineScrubber(props: FrameTimelineScrubberProps) {
  const {
    timeline,
    initialIllustrationId,
    nodeId,
    theme = "inherit",
    density,
    apiBaseUrl,
    assetUrlOverrides,
    ref,
  } = props;
  const baseId = useId();
  const parsed = FrameTimelineScrubberNodeSchema.safeParse({
    nodeId: nodeId ?? "standalone-frame-timeline-scrubber",
    component: "FrameTimelineScrubber",
    timeline,
    initialIllustrationId,
  });

  return (
    <MotionConfig reducedMotion="user">
      <section
        ref={ref}
        aria-labelledby={`${baseId}-title`}
        className="gridlock-dossier-surface gridlock-workspace-card gridlock-frame-timeline-scrubber"
        data-gridlock-theme={theme}
        data-gridlock-density={density}
        data-workspace-card="FrameTimelineScrubber"
        data-node-id={nodeId}
      >
        {WORKSPACE_CARD_STYLESHEET_NODE}
        {!parsed.success ? (
          <DossierErrorShell
            baseId={baseId}
            title="Corridor Frame Timeline"
            errorPrefix="Malformed FrameTimelineScrubber props:"
            message={parsed.error.issues[0]?.message ?? "Invalid frame timeline payload"}
          />
        ) : (
          <FrameTimelineScrubberContent
            baseId={baseId}
            timeline={parsed.data.timeline}
            initialIllustrationId={parsed.data.initialIllustrationId}
            nodeId={nodeId}
            apiBaseUrl={apiBaseUrl}
            assetUrlOverrides={assetUrlOverrides}
          />
        )}
      </section>
    </MotionConfig>
  );
}
