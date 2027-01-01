import { useState } from "react";
import type { FrameTimelineResponse } from "@samasastudio/gridlock-core/schemas";
import { orderTimelineNodes, resolveActiveTimelineNode } from "./frame-timeline-model.ts";

export interface TimelineSelectionInput {
  timeline: FrameTimelineResponse;
  apiBaseUrl?: string;
  selectedIllustrationId?: string;
  initialIllustrationId?: string;
  onSelectIllustration?: (illustrationId: string) => void;
}

interface ScopedSelectionState {
  queryKey: string;
  illustrationId: string;
}

interface ScopedCompareState {
  queryKey: string;
  enabled: boolean;
}

export function useTimelineSelection(input: TimelineSelectionInput) {
  const { timeline, apiBaseUrl, selectedIllustrationId, initialIllustrationId, onSelectIllustration } = input;
  const queryKey = `${apiBaseUrl ?? "::static"}::${timeline.timelineId}`;

  const [selectionState, setSelectionState] = useState<ScopedSelectionState | null>(null);
  const [compareState, setCompareState] = useState<ScopedCompareState | null>(null);

  const internalIllustrationId =
    selectionState?.queryKey === queryKey
      ? selectionState.illustrationId
      : (initialIllustrationId ?? null);
  const isComparing = compareState?.queryKey === queryKey ? compareState.enabled : false;

  const orderedNodes = orderTimelineNodes(timeline.nodes);
  const activeNode = resolveActiveTimelineNode({
    orderedNodes,
    activeCanonicalIllustrationId: timeline.activeCanonicalIllustrationId,
    selectedIllustrationId: selectedIllustrationId ?? internalIllustrationId,
    initialIllustrationId,
  });

  const setIsComparing = (enabled: boolean) => {
    setCompareState({ queryKey, enabled });
  };

  const selectIllustration = (illustrationId: string) => {
    if (selectedIllustrationId === undefined) {
      setSelectionState({ queryKey, illustrationId });
    }
    onSelectIllustration?.(illustrationId);
  };

  return { orderedNodes, activeNode, isComparing, setIsComparing, selectIllustration };
}
