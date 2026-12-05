import {
  BACKFILL_ERA_IDS,
  type BackfillEraId,
  type Observation,
  type Project,
} from "../../interfaces/index.ts";

export interface BackfillEraBatch {
  readonly era: BackfillEraId;
  readonly observations: readonly Observation[];
}

function classifyBackfillEra(isoDateOrTimestamp: string): BackfillEraId {
  const match = isoDateOrTimestamp.trim().match(/^(\d{4})-(\d{2})/);
  if (!match?.[1] || !match[2]) {
    return "2026";
  }
  const year = Number.parseInt(match[1], 10);
  const month = Number.parseInt(match[2], 10);
  if (year <= 2024) {
    return "2024";
  }
  if (year === 2025) {
    return month <= 6 ? "2025-H1" : "2025-H2";
  }
  return "2026";
}

export function groupMilestoneObservationsByEra(
  items: readonly { readonly project: Project; readonly observation: Observation }[]
): readonly BackfillEraBatch[] {
  const milestoneItems = items.filter((item) => item.observation.isMilestone);
  return BACKFILL_ERA_IDS.map((era) => ({
    era,
    observations: milestoneItems
      .filter((item) => classifyBackfillEra(item.project.filedOn ?? item.project.startDate) === era)
      .map((item) => item.observation),
  })).filter((batch) => batch.observations.length > 0);
}
