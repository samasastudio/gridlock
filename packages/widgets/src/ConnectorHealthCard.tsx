import { useId, useState, type Ref } from "react";
import { MotionConfig } from "motion/react";
import {
  ConnectorHealthCardNodeSchema,
  type EfficiencyScorecard,
  type RepairChangelogResponse,
} from "@samasastudio/gridlock-core/schemas";
import {
  ConnectorStatusBadge,
  type GridlockWidgetDensity,
  type GridlockWidgetTheme,
} from "./DossierPrimitives.tsx";
import { EfficiencyLineChart } from "./EfficiencyLineChart.tsx";
import { GRIDLOCK_REPAIR_CHANGELOG_STYLESHEET } from "./repair-changelog-styles.ts";
import {
  ConnectorHealthBanner,
  DossierErrorShell,
  DossierTitle,
  EfficiencyScorecardPanel,
} from "./RepairChangelogSections.tsx";
import { RepairChangelogTimelineSection } from "./RepairChangelogTimeline.tsx";
import { WORKSPACE_CARD_STYLESHEET_NODE } from "./workspace-card-styles.ts";

const REPAIR_CHANGELOG_STYLESHEET_NODE = (
  <style href="gridlock-repair-changelog-widget" precedence="default">
    {GRIDLOCK_REPAIR_CHANGELOG_STYLESHEET}
  </style>
);

export interface ConnectorHealthCardProps {
  changelog: RepairChangelogResponse;
  scorecard: EfficiencyScorecard;
  nodeId?: string;
  theme?: GridlockWidgetTheme;
  density?: GridlockWidgetDensity;
  ref?: Ref<HTMLElement>;
}

function ConnectorHealthContent(props: {
  baseId: string;
  changelog: RepairChangelogResponse;
  scorecard: EfficiencyScorecard;
  nodeId?: string;
}) {
  const { baseId, changelog, scorecard, nodeId } = props;
  const cardScopeKey = `${nodeId ?? "::standalone"}::${changelog.connectorId}::${changelog.activeVersion}`;
  const [selectedEntryState, setSelectedEntryState] = useState<{
    scopeKey: string;
    entryId: string | null;
  } | null>(null);

  const selectedEntryId =
    selectedEntryState?.scopeKey === cardScopeKey ? selectedEntryState.entryId : null;
  const activeEntry =
    changelog.entries.find((entry) => entry.id === selectedEntryId) ??
    changelog.entries[changelog.entries.length - 1];
  const selectableInteractions = new Map(
    changelog.entries.map((entry) => [
      entry.interactionId,
      `v${entry.previousVersion} → v${entry.promotedVersion}`,
    ])
  );

  const handleSelectEntry = (entryId: string) => {
    setSelectedEntryState({ scopeKey: cardScopeKey, entryId });
  };

  const handleSelectInteraction = (interactionId: string) => {
    const matching = changelog.entries.find((entry) => entry.interactionId === interactionId);
    if (matching) {
      handleSelectEntry(matching.id);
    }
  };

  return (
    <>
      <header className="gridlock-repair-header">
        <DossierTitle
          baseId={baseId}
          title="Connector Health & Efficiency"
          connectorId={changelog.connectorId}
        />
        <div className="gridlock-header-controls">
          <ConnectorStatusBadge
            connectorStatus={changelog.connectorStatus}
            activeVersion={changelog.activeVersion}
          />
        </div>
      </header>
      <ConnectorHealthBanner
        connectorStatus={changelog.connectorStatus}
        activeVersion={changelog.activeVersion}
      />
      <EfficiencyScorecardPanel scorecard={scorecard}>
        <EfficiencyLineChart
          baseId={baseId}
          scorecard={scorecard}
          connectorId={changelog.connectorId}
          selectableInteractions={selectableInteractions}
          activeInteractionId={activeEntry?.interactionId}
          onSelectInteraction={handleSelectInteraction}
        />
      </EfficiencyScorecardPanel>
      <RepairChangelogTimelineSection
        baseId={baseId}
        changelog={changelog}
        activeEntry={activeEntry}
        agenticRunsCount={scorecard.agenticRunsCount}
        onSelectEntry={handleSelectEntry}
      />
    </>
  );
}

export function ConnectorHealthCard(props: ConnectorHealthCardProps) {
  const { changelog, scorecard, nodeId, theme = "inherit", density, ref } = props;
  const baseId = useId();
  const parsed = ConnectorHealthCardNodeSchema.safeParse({
    nodeId: nodeId ?? "standalone-connector-health-card",
    component: "ConnectorHealthCard",
    changelog,
    scorecard,
  });

  return (
    <MotionConfig reducedMotion="user">
      <section
        ref={ref}
        aria-labelledby={`${baseId}-title`}
        className="gridlock-dossier-surface gridlock-workspace-card gridlock-connector-health-card"
        data-gridlock-theme={theme}
        data-gridlock-density={density}
        data-workspace-card="ConnectorHealthCard"
        data-node-id={nodeId}
        data-connector-status={parsed.success ? parsed.data.changelog.connectorStatus : undefined}
      >
        {WORKSPACE_CARD_STYLESHEET_NODE}
        {REPAIR_CHANGELOG_STYLESHEET_NODE}
        {!parsed.success ? (
          <DossierErrorShell
            baseId={baseId}
            title="Connector Health & Efficiency"
            errorPrefix="Malformed ConnectorHealthCard props:"
            message={parsed.error.issues[0]?.message ?? "Invalid connector health payload"}
          />
        ) : (
          <ConnectorHealthContent
            baseId={baseId}
            changelog={parsed.data.changelog}
            scorecard={parsed.data.scorecard}
            nodeId={nodeId}
          />
        )}
      </section>
    </MotionConfig>
  );
}
