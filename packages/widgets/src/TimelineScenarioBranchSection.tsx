import type { ChangeEvent, FormEvent, KeyboardEvent } from "react";
import {
  MAX_SCENARIO_PROMPT_LENGTH,
  type FrameTimelineNode,
} from "@samasastudio/gridlock-core/schemas";
import { ALERT_TRIANGLE_ICON } from "./DossierPrimitives.tsx";
import { formatTimelineDateLabel } from "./frame-timeline-model.ts";
import type { TimelineBranchAlert } from "./useTimelineBranching.ts";

const SCENARIO_PROMPT_PLACEHOLDER =
  "e.g., Add a 300MW substation and chilled-water plant to this site";

export interface TimelineScenarioBranchSectionProps {
  baseId: string;
  activeNode: FrameTimelineNode;
  scenarioPrompt: string;
  isSubmitting: boolean;
  error: TimelineBranchAlert | null;
  onPromptChange: (nextPrompt: string) => void;
  onSubmitBranch: (parentInteractionId: string) => void;
}

function formatBranchAlertPrefix(error: TimelineBranchAlert): string {
  if (error.statusCode === 400) {
    return "Invalid scenario prompt (HTTP 400):";
  }

  if (error.statusCode === 404) {
    return "Parent illustration unavailable (HTTP 404):";
  }

  if (error.statusCode === 429) {
    return "What-if preview quota reached (HTTP 429):";
  }

  if (error.statusCode !== undefined && error.statusCode >= 500) {
    return `Illustration service unavailable (HTTP ${error.statusCode}):`;
  }

  if (error.statusCode !== undefined) {
    return `What-if preview rejected (HTTP ${error.statusCode}):`;
  }

  return "What-if preview request failed:";
}

export function TimelineScenarioBranchSection(props: TimelineScenarioBranchSectionProps) {
  const {
    baseId,
    activeNode,
    scenarioPrompt,
    isSubmitting,
    error,
    onPromptChange,
    onSubmitBranch,
  } = props;

  const headingId = `${baseId}-branch-heading`;
  const promptId = `${baseId}-branch-prompt`;
  const counterId = `${baseId}-branch-counter`;
  const alertId = `${baseId}-branch-alert`;
  const trimmedLength = scenarioPrompt.trim().length;
  const isOverLimit = trimmedLength > MAX_SCENARIO_PROMPT_LENGTH;
  const canSubmit = !isSubmitting && trimmedLength > 0 && !isOverLimit;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSubmit) {
      return;
    }
    onSubmitBranch(activeNode.plate.interactionId);
  };

  const handlePromptInput = (event: ChangeEvent<HTMLTextAreaElement>) => {
    onPromptChange(event.currentTarget.value);
  };

  const handlePromptKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (
      event.nativeEvent.isComposing ||
      event.key !== "Enter" ||
      (!event.metaKey && !event.ctrlKey)
    ) {
      return;
    }
    event.preventDefault();
    if (canSubmit) {
      onSubmitBranch(activeNode.plate.interactionId);
    }
  };

  return (
    <form
      className="gridlock-timeline-branch-section"
      aria-labelledby={headingId}
      aria-busy={isSubmitting}
      onSubmit={handleSubmit}
    >
      <div className="gridlock-timeline-branch-head">
        <h4 id={headingId} className="gridlock-section-heading">
          What-If Preview
        </h4>
        <span className="gridlock-timeline-branch-target">
          <span>{`Based on ${formatTimelineDateLabel(activeNode)}`}</span>
          <span aria-hidden="true"> · </span>
          <code>{activeNode.plate.interactionId}</code>
        </span>
      </div>
      <label htmlFor={promptId} className="gridlock-timeline-branch-label">
        Describe a hypothetical change to preview
      </label>
      <textarea
        id={promptId}
        name="scenarioPrompt"
        className="gridlock-timeline-branch-input"
        rows={3}
        placeholder={SCENARIO_PROMPT_PLACEHOLDER}
        value={scenarioPrompt}
        disabled={isSubmitting}
        aria-invalid={isOverLimit || error?.statusCode === 400}
        aria-describedby={error !== null ? `${counterId} ${alertId}` : counterId}
        aria-keyshortcuts="Meta+Enter Control+Enter"
        onChange={handlePromptInput}
        onKeyDown={handlePromptKeyDown}
      />
      <div className="gridlock-timeline-branch-footer">
        <span
          id={counterId}
          className="gridlock-timeline-branch-counter"
          aria-live="polite"
          data-over-limit={isOverLimit ? "true" : "false"}
        >
          {`${trimmedLength.toLocaleString("en-US")} / ${MAX_SCENARIO_PROMPT_LENGTH.toLocaleString("en-US")} chars`}
        </span>
        <button
          type="submit"
          className="gridlock-action-btn gridlock-timeline-branch-submit"
          disabled={!canSubmit}
        >
          {isSubmitting ? "Generating Preview…" : "Preview Change"}
        </button>
      </div>
      {error !== null ? (
        <div
          id={alertId}
          role="alert"
          className="gridlock-banner gridlock-timeline-branch-alert"
          data-error-status={
            error.statusCode !== undefined ? String(error.statusCode) : "network"
          }
          data-error-code={error.errorCode ?? "request_failed"}
        >
          <div className="gridlock-banner-copy">
            <span className="gridlock-banner-icon">{ALERT_TRIANGLE_ICON}</span>
            <p>
              <strong>{formatBranchAlertPrefix(error)}</strong> {error.message}
            </p>
          </div>
        </div>
      ) : null}
    </form>
  );
}
