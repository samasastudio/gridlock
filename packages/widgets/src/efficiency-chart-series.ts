import type { EfficiencyScorecard, RunRecord } from "@samasastudio/gridlock-core/schemas";

export interface ChartPoint {
  x: number;
  avoidedY: number;
  actualY: number;
  isRepairRun: boolean;
  interactionId?: string;
  recordedAt?: string;
}

export const SVG_WIDTH = 760;
export const SVG_HEIGHT = 156;
export const PAD_X = 10;
export const PAD_TOP = 14;
export const PAD_BOTTOM = 16;

function buildAxisLabels(sorted: readonly RunRecord[], scorecard: EfficiencyScorecard): {
  startLabel: string;
  centerLabel: string;
  endLabel: string;
} {
  const firstRun = sorted[0];
  const lastRun = sorted[sorted.length - 1];
  if (!firstRun || !lastRun) {
    return {
      startLabel: "Baseline",
      centerLabel: `${scorecard.totalRunsCount.toLocaleString("en-US")} total runs`,
      endLabel: scorecard.updatedAt.slice(0, 10),
    };
  }

  const firstDay = firstRun.recordedAt.slice(0, 10);
  const lastDay = lastRun.recordedAt.slice(0, 10);
  const countNoun = sorted.length === 1 ? "recent run" : "recent runs";
  if (firstDay !== lastDay) {
    return {
      startLabel: firstDay,
      centerLabel: `${sorted.length.toLocaleString("en-US")} ${countNoun}`,
      endLabel: lastDay,
    };
  }

  const endRunNumber = Math.max(sorted.length, scorecard.totalRunsCount);
  const startRunNumber = Math.max(1, endRunNumber - sorted.length + 1);
  const firstHm = firstRun.recordedAt.slice(11, 16);
  const lastHm = lastRun.recordedAt.slice(11, 16);
  const centerLabel = `${firstDay} · ${sorted.length.toLocaleString("en-US")} ${countNoun}`;

  if (sorted.length === 1) {
    return {
      startLabel: "Baseline",
      centerLabel,
      endLabel: `Run ${endRunNumber} (${lastHm} UTC)`,
    };
  }
  if (firstHm !== lastHm) {
    return {
      startLabel: `Run ${startRunNumber} (${firstHm} UTC)`,
      centerLabel,
      endLabel: `Run ${endRunNumber} (${lastHm} UTC)`,
    };
  }
  return {
    startLabel: `Run ${startRunNumber}`,
    centerLabel,
    endLabel: `Run ${endRunNumber}`,
  };
}

export function buildCumulativeSeries(
  scorecard: EfficiencyScorecard,
  connectorId?: string
): {
  points: ChartPoint[];
  startLabel: string;
  centerLabel: string;
  endLabel: string;
} {
  const sorted: RunRecord[] = [...scorecard.recentRuns].sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
  const innerWidth = SVG_WIDTH - PAD_X * 2;
  const innerHeight = SVG_HEIGHT - PAD_TOP - PAD_BOTTOM;
  const bottomY = PAD_TOP + innerHeight;
  const axisLabels = buildAxisLabels(sorted, scorecard);

  if (sorted.length === 0) {
    const maxVal = Math.max(1, scorecard.naiveTokensAvoided, scorecard.actualTokensUsed);
    const endAvoidedY = bottomY - (scorecard.naiveTokensAvoided / maxVal) * innerHeight;
    const endActualY = bottomY - (scorecard.actualTokensUsed / maxVal) * innerHeight;
    return {
      points: [
        { x: PAD_X, avoidedY: bottomY, actualY: bottomY, isRepairRun: false },
        { x: PAD_X + innerWidth, avoidedY: Number(endAvoidedY.toFixed(2)), actualY: Number(endActualY.toFixed(2)), isRepairRun: false },
      ],
      ...axisLabels,
    };
  }

  const windowSeries = sorted.reduce<Array<{ run: RunRecord; avoided: number; actual: number }>>((acc, run) => {
    const prev = acc[acc.length - 1];
    acc.push({
      run,
      avoided: (prev?.avoided ?? 0) + run.naiveTokensAvoided,
      actual: (prev?.actual ?? 0) + run.tokensUsed,
    });
    return acc;
  }, []);

  const windowEnd = windowSeries[windowSeries.length - 1]!;
  const preWindowAvoided = Math.max(0, scorecard.naiveTokensAvoided - windowEnd.avoided);
  const preWindowActual = Math.max(0, scorecard.actualTokensUsed - windowEnd.actual);
  const maxY = Math.max(1, preWindowAvoided + windowEnd.avoided, preWindowActual + windowEnd.actual);
  const toY = (val: number) => Number((bottomY - (val / maxY) * innerHeight).toFixed(2));

  const originPoint: ChartPoint = {
    x: PAD_X,
    avoidedY: toY(preWindowAvoided),
    actualY: toY(preWindowActual),
    isRepairRun: false,
  };
  const stepCount = Math.max(1, windowSeries.length);
  const mappedPoints: ChartPoint[] = windowSeries.map((item, idx) => ({
    x: Number((PAD_X + ((idx + 1) / stepCount) * innerWidth).toFixed(2)),
    avoidedY: toY(preWindowAvoided + item.avoided),
    actualY: toY(preWindowActual + item.actual),
    isRepairRun:
      item.run.execution_mode === "agentic" &&
      item.run.stage === "repair_agent" &&
      item.run.status === "agentic_completed" &&
      (!connectorId || item.run.connectorId === connectorId),
    interactionId: item.run.interactionId,
    recordedAt: item.run.recordedAt,
  }));

  return {
    points: [originPoint, ...mappedPoints],
    ...axisLabels,
  };
}

export function toPathD(points: ChartPoint[], key: "avoidedY" | "actualY"): string {
  return points.map((pt, i) => `${i === 0 ? "M" : "L"}${pt.x} ${pt[key]}`).join(" ");
}
