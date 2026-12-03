import { motion } from "motion/react";
import type { EfficiencyScorecard } from "@samasastudio/gridlock-core/schemas";
import { EDITORIAL_EASE } from "./DossierPrimitives.tsx";
import {
  buildCumulativeSeries,
  PAD_BOTTOM,
  PAD_TOP,
  PAD_X,
  SVG_HEIGHT,
  SVG_WIDTH,
  toPathD,
} from "./efficiency-chart-series.ts";

export function EfficiencyLineChart(props: {
  baseId: string;
  scorecard: EfficiencyScorecard;
  connectorId?: string;
  selectableInteractions?: ReadonlyMap<string, string>;
  activeInteractionId?: string;
  onSelectInteraction?: (interactionId: string) => void;
}) {
  const { activeInteractionId, baseId, connectorId, scorecard, onSelectInteraction, selectableInteractions } = props;
  const { points, startLabel, centerLabel, endLabel } = buildCumulativeSeries(scorecard, connectorId);
  const bottomY = SVG_HEIGHT - PAD_BOTTOM;
  const midY = Number(((PAD_TOP + bottomY) / 2).toFixed(2));
  const avoidedLineD = toPathD(points, "avoidedY");
  const actualLineD = toPathD(points, "actualY");
  const lastPt = points[points.length - 1]!;
  const areaD = `${avoidedLineD} L${lastPt.x} ${bottomY} L${PAD_X} ${bottomY} Z`;
  const repairMarkers = points
    .filter((pt) => pt.isRepairRun)
    .map((pt, idx) => {
      const versionLabel = pt.interactionId ? selectableInteractions?.get(pt.interactionId) : undefined;
      const interactive = Boolean(pt.interactionId && versionLabel && onSelectInteraction);
      const isSelected = Boolean(interactive && pt.interactionId === activeInteractionId);
      const dateStr = pt.recordedAt?.slice(0, 10) ?? "agentic";
      const label = versionLabel ? `Out-of-Band Repair ${versionLabel} (${dateStr})` : `Out-of-Band Repair (${dateStr})`;
      return {
        key: `${pt.interactionId ?? idx}`,
        index: idx,
        point: pt,
        interactive,
        isSelected,
        interactionId: pt.interactionId,
        label,
      };
    });

  return (
    <figure className="gridlock-chart-frame" data-chart="cumulative-efficiency" aria-labelledby={`${baseId}-chart-caption`}>
      <figcaption id={`${baseId}-chart-caption`} className="gridlock-chart-header">
        <span className="gridlock-chart-title">Cumulative Tokens Avoided Across Runs</span>
        <span className="gridlock-chart-legend">
          <span className="gridlock-legend-item">
            <span className="gridlock-legend-swatch" data-swatch="avoided" aria-hidden="true" />
            <span>Avoided ({scorecard.naiveTokensAvoided.toLocaleString("en-US")})</span>
          </span>
          <span className="gridlock-legend-item">
            <span className="gridlock-legend-swatch" data-swatch="actual" aria-hidden="true" />
            <span>Actual LLM spend ({scorecard.actualTokensUsed.toLocaleString("en-US")})</span>
          </span>
        </span>
      </figcaption>

      <div className="gridlock-chart-canvas">
        <div className="gridlock-chart-stage">
          <svg
            className="gridlock-line-svg"
            viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
            role="group"
            aria-label={`Cumulative tokens avoided climbing to ${scorecard.naiveTokensAvoided.toLocaleString("en-US")} versus ${scorecard.actualTokensUsed.toLocaleString("en-US")} actual LLM tokens used`}
          >
            <line x1={PAD_X} y1={PAD_TOP} x2={SVG_WIDTH - PAD_X} y2={PAD_TOP} stroke="var(--gridlock-border)" strokeDasharray="2 4" />
            <line x1={PAD_X} y1={midY} x2={SVG_WIDTH - PAD_X} y2={midY} stroke="var(--gridlock-border)" strokeDasharray="2 4" />
            <line x1={PAD_X} y1={bottomY} x2={SVG_WIDTH - PAD_X} y2={bottomY} stroke="var(--gridlock-border-strong)" />
            <motion.path
              key={`area-${avoidedLineD}`}
              d={areaD}
              fill="var(--gridlock-ink)"
              fillOpacity="0.06"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 1.25, delay: 0.45, ease: EDITORIAL_EASE }}
            />
            <motion.path
              key={`avoided-${avoidedLineD}`}
              data-series="avoided"
              d={avoidedLineD}
              fill="none"
              stroke="var(--gridlock-ink)"
              strokeWidth="2"
              initial={{ pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={{ duration: 1.45, delay: 0.12, ease: EDITORIAL_EASE }}
            />
            <motion.path
              key={`actual-${actualLineD}`}
              data-series="actual"
              d={actualLineD}
              fill="none"
              stroke="var(--gridlock-accent-ink)"
              strokeWidth="1.75"
              strokeDasharray="4 4"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.95, delay: 0.22, ease: EDITORIAL_EASE }}
            />
            <motion.circle
              key={`tip-${lastPt.x}-${lastPt.avoidedY}`}
              cx={lastPt.x}
              cy={lastPt.avoidedY}
              r="3.5"
              fill="var(--gridlock-ink)"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.55, delay: 1.3, ease: EDITORIAL_EASE }}
            />

            {repairMarkers.map((marker) => (
              <motion.rect
                key={marker.interactive ? `${marker.key}-visual` : marker.key}
                x={marker.point.x - 4}
                y={marker.point.actualY - 4}
                width="8"
                height="8"
                fill={marker.isSelected ? "var(--gridlock-accent-ink)" : "var(--gridlock-paper)"}
                stroke="var(--gridlock-accent-ink)"
                strokeWidth="2"
                pointerEvents={marker.interactive ? "none" : undefined}
                aria-hidden={marker.interactive ? "true" : undefined}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.65, delay: 0.55 + marker.index * 0.24, ease: EDITORIAL_EASE }}
              >
                {!marker.interactive ? <title>{marker.label}</title> : null}
              </motion.rect>
            ))}
          </svg>

          {repairMarkers
            .filter((marker) => marker.interactive && marker.interactionId)
            .map((marker) => (
              <button
                key={marker.key}
                type="button"
                className="gridlock-chart-marker"
                style={{
                  left: `${Number(((marker.point.x / SVG_WIDTH) * 100).toFixed(4))}%`,
                  top: `${Number(((marker.point.actualY / SVG_HEIGHT) * 100).toFixed(4))}%`,
                }}
                aria-pressed={marker.isSelected}
                aria-label={`Inspect ${marker.label}`}
                title={marker.label}
                data-active-marker={marker.isSelected ? "true" : undefined}
                onClick={() => onSelectInteraction!(marker.interactionId!)}
              />
            ))}
        </div>
      </div>

      <div className="gridlock-chart-axis" aria-hidden="true">
        <span>{startLabel}</span>
        <span>{centerLabel}</span>
        <span>{endLabel}</span>
      </div>
    </figure>
  );
}
