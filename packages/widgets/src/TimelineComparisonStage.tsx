import { useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import type { FrameTimelineEdge, FrameTimelineNode } from "@samasastudio/gridlock-core/schemas";
import { DossierStatusBadge, EDITORIAL_EASE, RELIEF_RETICLE_ICON } from "./DossierPrimitives.tsx";
import { TimelineLightboxDialog } from "./TimelineLightboxDialog.tsx";
import { buildIllustrationAssetUrl } from "./frame-timeline-client.ts";
import {
  formatEpistemicDisplayLabel,
  formatFrameAltText,
  formatTimelineDateLabel,
  resolveCanonicalBaselineNode,
} from "./frame-timeline-model.ts";

export interface TimelineComparisonStageProps {
  nodes: readonly FrameTimelineNode[];
  edges?: readonly FrameTimelineEdge[];
  activeCanonicalIllustrationId?: string | null;
  activeNode: FrameTimelineNode;
  isComparing: boolean;
  onToggleCompare: (nextComparing: boolean) => void;
  apiBaseUrl?: string;
  assetUrlOverrides?: Readonly<Record<string, string>>;
}

function resolveNodeAssetSrc(
  node: FrameTimelineNode,
  apiBaseUrl?: string,
  assetUrlOverrides?: Readonly<Record<string, string>>
): string | undefined {
  const overrideSrc = assetUrlOverrides?.[node.plate.illustrationId]?.trim();
  if (overrideSrc) {
    return overrideSrc;
  }

  return apiBaseUrl !== undefined
    ? buildIllustrationAssetUrl(apiBaseUrl, node.assetPath)
    : undefined;
}

function getNodeAssetKey(
  node: FrameTimelineNode,
  resolvedSrc: string | undefined
): string | null {
  return resolvedSrc !== undefined ? `${node.plate.illustrationId}::${resolvedSrc}` : null;
}

function TimelineViewportFrame(props: {
  node: FrameTimelineNode;
  apiBaseUrl?: string;
  assetUrlOverrides?: Readonly<Record<string, string>>;
  failedAssetKeys: ReadonlySet<string>;
  onAssetFailed: (assetKey: string | null) => void;
  onZoomRequest?: (node: FrameTimelineNode, triggerEl: HTMLButtonElement) => void;
  comparisonSlot?: "canonical" | "branch";
}) {
  const { plate } = props.node;
  const resolvedSrc = resolveNodeAssetSrc(props.node, props.apiBaseUrl, props.assetUrlOverrides);
  const assetKey = getNodeAssetKey(props.node, resolvedSrc);
  const showRaster =
    resolvedSrc !== undefined && (assetKey === null || !props.failedAssetKeys.has(assetKey));

  return (
    <figure
      className="gridlock-timeline-viewport"
      data-illustration-id={plate.illustrationId}
      data-branch={plate.isBranch ? "true" : "false"}
      data-comparison-slot={props.comparisonSlot}
    >
      <figcaption className="gridlock-timeline-meta-bar">
        <DossierStatusBadge
          tone={plate.isBranch ? "alert" : "healthy"}
          label={formatEpistemicDisplayLabel(plate.epistemicLabel)}
        />
        <span className="gridlock-timeline-turn-stamp">
          <time dateTime={props.node.filingDateRange?.latest ?? plate.createdAt}>
            {formatTimelineDateLabel(props.node)}
          </time>
          <span aria-hidden="true"> · </span>
          <code>{plate.illustrationId}</code>
        </span>
      </figcaption>
      {showRaster ? (
        <button
          type="button"
          className="gridlock-timeline-img-btn"
          aria-label={`Inspect full-resolution illustration for ${formatTimelineDateLabel(props.node)} (${plate.illustrationId})`}
          onClick={(event) => props.onZoomRequest?.(props.node, event.currentTarget)}
        >
          <motion.img
            key={`${plate.illustrationId}::${resolvedSrc}`}
            className="gridlock-timeline-img"
            src={resolvedSrc}
            alt={formatFrameAltText(props.node)}
            loading="eager"
            decoding="async"
            onError={() => props.onAssetFailed(assetKey)}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.48, ease: EDITORIAL_EASE }}
          />
          <span className="gridlock-timeline-zoom-cue" aria-hidden="true">
            Zoom
          </span>
        </button>
      ) : (
        <div className="gridlock-timeline-fallback" data-illustration-fallback="true">
          <div className="gridlock-timeline-fallback-head">
            {RELIEF_RETICLE_ICON}
            <strong>Generated Illustration preview unavailable</strong>
          </div>
          <p className="gridlock-timeline-fallback-copy">
            WebP asset for <code>{plate.illustrationId}</code> could not be loaded; verified Observations
            and cryptographic Raw Capture provenance remain inspectable.
          </p>
        </div>
      )}
    </figure>
  );
}

export function TimelineComparisonStage(props: TimelineComparisonStageProps) {
  const [failedAssetKeys, setFailedAssetKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [zoomedSelection, setZoomedSelection] = useState<{
    scopeKey: string;
    illustrationId: string;
  } | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  const markAssetFailed = (assetKey: string | null) => {
    if (!assetKey) {
      return;
    }

    setFailedAssetKeys((prev) =>
      prev.has(assetKey) ? prev : new Set([...prev, assetKey])
    );
  };

  const baselineNode = resolveCanonicalBaselineNode({
    nodes: props.nodes,
    activeNode: props.activeNode,
    edges: props.edges,
    activeCanonicalIllustrationId: props.activeCanonicalIllustrationId,
  });

  const stageScopeKey = `${props.apiBaseUrl ?? "::static"}::${props.activeNode.plate.illustrationId}::${
    baselineNode && props.isComparing ? `compare:${baselineNode.plate.illustrationId}` : "single"
  }`;

  useEffect(() => {
    setZoomedSelection((prev) => (prev && prev.scopeKey !== stageScopeKey ? null : prev));
  }, [stageScopeKey]);

  const handleZoomRequest = (
    node: FrameTimelineNode,
    triggerEl: HTMLButtonElement
  ) => {
    triggerRef.current = triggerEl;
    setZoomedSelection({
      scopeKey: stageScopeKey,
      illustrationId: node.plate.illustrationId,
    });
  };

  const handleCloseLightbox = () => {
    setZoomedSelection(null);
    const triggerEl = triggerRef.current;
    if (triggerEl?.isConnected) {
      triggerEl.focus();
    }
  };

  const visibleNodes = baselineNode && props.isComparing
    ? [baselineNode, props.activeNode]
    : [props.activeNode];
  const activeZoomedSelection =
    zoomedSelection && zoomedSelection.scopeKey === stageScopeKey
      ? zoomedSelection
      : null;
  const zoomedNode = activeZoomedSelection
    ? visibleNodes.find((candidate) => candidate.plate.illustrationId === activeZoomedSelection.illustrationId) ?? null
    : null;
  const zoomedResolvedSrc = zoomedNode
    ? resolveNodeAssetSrc(zoomedNode, props.apiBaseUrl, props.assetUrlOverrides)
    : undefined;
  const zoomedAssetKey = zoomedNode ? getNodeAssetKey(zoomedNode, zoomedResolvedSrc) : null;
  const canShowLightbox =
    zoomedNode !== null &&
    zoomedResolvedSrc !== undefined &&
    (zoomedAssetKey === null || !failedAssetKeys.has(zoomedAssetKey));

  const activeViewport = (
    <TimelineViewportFrame
      node={props.activeNode}
      apiBaseUrl={props.apiBaseUrl}
      assetUrlOverrides={props.assetUrlOverrides}
      failedAssetKeys={failedAssetKeys}
      onAssetFailed={markAssetFailed}
      onZoomRequest={handleZoomRequest}
      comparisonSlot={baselineNode && props.isComparing ? "branch" : undefined}
    />
  );

  const lightboxNode = canShowLightbox ? (
    <TimelineLightboxDialog
      key={zoomedNode.plate.illustrationId}
      node={zoomedNode}
      resolvedSrc={zoomedResolvedSrc}
      onClose={handleCloseLightbox}
    />
  ) : null;

  if (!baselineNode) {
    return (
      <>
        {activeViewport}
        {lightboxNode}
      </>
    );
  }

  return (
    <>
      <div className="gridlock-timeline-compare-bar">
        <span className="gridlock-timeline-compare-context">
          <span>Actual · {formatTimelineDateLabel(baselineNode)}</span>
          <span aria-hidden="true"> · </span>
          <code>{baselineNode.plate.illustrationId}</code>
        </span>
        <button
          type="button"
          className="gridlock-action-btn gridlock-timeline-compare-toggle"
          aria-pressed={props.isComparing}
          onClick={() => props.onToggleCompare(!props.isComparing)}
        >
          Compare with Actual
        </button>
      </div>
      {props.isComparing ? (
        <div
          className="gridlock-timeline-comparison-grid"
          data-timeline-comparison="split"
          role="group"
          aria-label="Actual filing versus what-if preview comparison"
        >
          <TimelineViewportFrame
            node={baselineNode}
            apiBaseUrl={props.apiBaseUrl}
            assetUrlOverrides={props.assetUrlOverrides}
            failedAssetKeys={failedAssetKeys}
            onAssetFailed={markAssetFailed}
            onZoomRequest={handleZoomRequest}
            comparisonSlot="canonical"
          />
          {activeViewport}
        </div>
      ) : (
        activeViewport
      )}
      {lightboxNode}
    </>
  );
}
