import type { Ref } from "react";
import { FrameTimelineResponseSchema, type FrameTimelineResponse } from "@samasastudio/gridlock-core/schemas";
import { DossierStatusBadge, type GridlockWidgetDensity, type GridlockWidgetTheme } from "./DossierPrimitives.tsx";
import { DossierSnapshotShell } from "./DossierSnapshotShell.tsx";
import { fetchFrameTimelineSnapshot, type FrameTimelineQuery, type FrameTimelineSnapshotResult } from "./frame-timeline-client.ts";
import { GRIDLOCK_TIMELINE_WIDGET_STYLESHEET } from "./timeline-widget-styles.ts";
import { TimelineFrameStage } from "./TimelineFrameStage.tsx";
import { TimelineProvenanceSection } from "./TimelineProvenanceSection.tsx";
import { TimelineHeadlineKpiStrip, TimelineSummarySection, TimelineWidgetLoadingPlaceholder } from "./TimelineSummarySection.tsx";
import { DossierTitle } from "./RepairChangelogSections.tsx";
import { useTimelineSelection } from "./useTimelineSelection.ts";

const WIDGET_STYLESHEET_NODE = (
  <style href="gridlock-timeline-widget" precedence="default">{GRIDLOCK_TIMELINE_WIDGET_STYLESHEET}</style>
);
const LOADING_PLACEHOLDER_NODE = <TimelineWidgetLoadingPlaceholder />;
const TIMELINE_TITLE = "Filing Timeline";
const TIMELINE_ERROR_PREFIX = "Unable to load Frame Timeline:";

interface TimelineViewOptions {
  apiBaseUrl?: string;
  timelineId?: string;
  selectedIllustrationId?: string;
  initialIllustrationId?: string;
  onSelectIllustration?: (illustrationId: string) => void;
  assetUrlOverrides?: Readonly<Record<string, string>>;
}

interface TimelineWidgetBaseProps extends Omit<TimelineViewOptions, "apiBaseUrl" | "timelineId"> {
  theme?: GridlockWidgetTheme;
  density?: GridlockWidgetDensity;
  ref?: Ref<HTMLElement>;
}

export type GridlockTimelineWidgetProps =
  | (TimelineWidgetBaseProps & Partial<FrameTimelineQuery> & {
      timeline: FrameTimelineResponse;
      snapshotPromise?: undefined;
      onRetry?: undefined;
    })
  | (TimelineWidgetBaseProps & FrameTimelineQuery & {
      timeline?: undefined;
      snapshotPromise?: Promise<FrameTimelineSnapshotResult>;
      onRetry?: () => void;
    });

function LoadedTimelineDossierContent(props: {
  baseId: string;
  timeline: FrameTimelineResponse;
  viewOptions: TimelineViewOptions;
}) {
  const { baseId, timeline, viewOptions } = props;
  const selection = useTimelineSelection({
    timeline,
    apiBaseUrl: viewOptions.apiBaseUrl,
    selectedIllustrationId: viewOptions.selectedIllustrationId,
    initialIllustrationId: viewOptions.initialIllustrationId,
    onSelectIllustration: viewOptions.onSelectIllustration,
  });
  const { orderedNodes, activeNode } = selection;
  const frameCountLabel = `${orderedNodes.length} ${orderedNodes.length === 1 ? "Timeline Update" : "Timeline Updates"}`;

  return (
    <>
      <header className="gridlock-repair-header">
        <DossierTitle baseId={baseId} title={TIMELINE_TITLE} connectorId={timeline.timelineId} />
        <div className="gridlock-header-controls">
          <DossierStatusBadge tone="healthy" label={frameCountLabel} />
        </div>
      </header>
      <TimelineHeadlineKpiStrip timeline={timeline} />
      <TimelineFrameStage
        baseId={baseId}
        nodes={orderedNodes}
        edges={timeline.edges}
        activeCanonicalIllustrationId={timeline.activeCanonicalIllustrationId}
        activeIllustrationId={activeNode?.plate.illustrationId ?? null}
        isComparing={selection.isComparing}
        onCompareChange={selection.setIsComparing}
        onSelectIllustration={selection.selectIllustration}
        apiBaseUrl={viewOptions.apiBaseUrl}
        assetUrlOverrides={viewOptions.assetUrlOverrides}
      >
        {activeNode ? (
          <TimelineSummarySection activeNode={activeNode} orderedNodes={orderedNodes}>
            <TimelineProvenanceSection
              timeline={timeline}
              activeNode={activeNode}
              onSelectIllustration={selection.selectIllustration}
            />
          </TimelineSummarySection>
        ) : null}
      </TimelineFrameStage>
    </>
  );
}

export function GridlockTimelineWidget(props: GridlockTimelineWidgetProps) {
  const { timeline, apiBaseUrl, timelineId, snapshotPromise, onRetry, selectedIllustrationId, initialIllustrationId, onSelectIllustration, assetUrlOverrides, theme = "inherit", density, ref } = props;
  const viewOptions: TimelineViewOptions = { apiBaseUrl, timelineId, selectedIllustrationId, initialIllustrationId, onSelectIllustration, assetUrlOverrides };
  const parsedStatic = timeline !== undefined ? FrameTimelineResponseSchema.safeParse(timeline) : null;
  const staticResult = parsedStatic
    ? parsedStatic.success
      ? ({ ok: true, data: parsedStatic.data } as const)
      : ({ ok: false, message: "Malformed Frame Timeline props" } as const)
    : null;
  const queryKey = apiBaseUrl !== undefined ? JSON.stringify([apiBaseUrl, timelineId ?? null]) : null;
  const contentScope = timeline !== undefined ? (apiBaseUrl !== undefined ? "live" : "static") : (apiBaseUrl ?? "::static");

  return (
    <DossierSnapshotShell
      widgetClassName="gridlock-timeline-widget"
      stylesheetNode={WIDGET_STYLESHEET_NODE}
      theme={theme}
      density={density}
      ref={ref}
      header={{ title: TIMELINE_TITLE, subjectId: timelineId, errorPrefix: TIMELINE_ERROR_PREFIX }}
      networkErrorFallback="Network error loading Frame Timeline"
      loadingPlaceholder={LOADING_PLACEHOLDER_NODE}
      staticResult={staticResult}
      queryKey={queryKey}
      snapshotPromise={snapshotPromise}
      onRetry={onRetry}
      fetchSnapshot={(signal) => fetchFrameTimelineSnapshot({ apiBaseUrl: apiBaseUrl ?? "", timelineId, signal })}
      extractData={(result) => result.timeline}
      getContentKey={(data) => `${data.timelineId}::${initialIllustrationId ?? ""}::${contentScope}`}
      renderLoaded={(baseId, data) => (
        <LoadedTimelineDossierContent baseId={baseId} timeline={data} viewOptions={viewOptions} />
      )}
    />
  );
}
