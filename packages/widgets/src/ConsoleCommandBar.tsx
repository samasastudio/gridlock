import type { ChangeEvent, FormEvent } from "react";
import { MAX_INVESTIGATE_QUERY_LENGTH } from "@samasastudio/gridlock-core/schemas";
import { ALERT_TRIANGLE_ICON } from "./DossierPrimitives.tsx";

export interface ConsoleInvestigationAlert {
  message: string;
  statusCode?: number;
  errorCode?: string;
}

const QUERY_PLACEHOLDER =
  "Ask about Texas data center filings, milestones, illustrations, or connector health";

export interface ConsoleCommandBarProps {
  baseId: string;
  draftQuery: string;
  liveEnabled: boolean;
  isSubmitting: boolean;
  hasRefinableLayout: boolean;
  showReset: boolean;
  interactionId?: string;
  tokensUsed?: number;
  activeAlert: ConsoleInvestigationAlert | null;
  staticOrPromiseError: string | null;
  onDraftChange: (nextQuery: string) => void;
  onSubmit: (query: string) => void;
  onReset: () => void;
  onRetry: () => void;
}

function formatAlertPrefix(alert: ConsoleInvestigationAlert): string {
  if (alert.statusCode === 400) {
    return "Invalid investigation query (HTTP 400):";
  }
  if (alert.statusCode === 429) {
    return "Investigation rate limit reached (HTTP 429):";
  }
  if (alert.statusCode !== undefined && alert.statusCode >= 500) {
    return `Investigation service unavailable (HTTP ${alert.statusCode}):`;
  }
  if (alert.statusCode !== undefined) {
    return `Investigation request rejected (HTTP ${alert.statusCode}):`;
  }
  return "Investigation request failed:";
}

export function ConsoleCommandBar(props: ConsoleCommandBarProps) {
  const {
    baseId,
    draftQuery,
    liveEnabled,
    isSubmitting,
    hasRefinableLayout,
    showReset,
    interactionId,
    tokensUsed,
    activeAlert,
    staticOrPromiseError,
    onDraftChange,
    onSubmit,
    onReset,
    onRetry,
  } = props;

  const inputId = `${baseId}-query-input`;
  const counterId = `${baseId}-query-counter`;
  const alertId = `${baseId}-query-alert`;
  const trimmedLength = draftQuery.trim().length;
  const isOverLimit = trimmedLength > MAX_INVESTIGATE_QUERY_LENGTH;
  const canSubmit = liveEnabled && !isSubmitting && trimmedLength > 0 && !isOverLimit;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSubmit) return;
    onSubmit(draftQuery);
  };

  const handleInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    onDraftChange(event.currentTarget.value);
  };

  return (
    <>
      <form
        className="gridlock-console-form"
        aria-busy={isSubmitting}
        onSubmit={handleSubmit}
      >
        <label htmlFor={inputId} className="gridlock-console-label">
          {hasRefinableLayout
            ? "Refine active corridor workspace"
            : "Corridor investigation query"}
        </label>
        <div className="gridlock-console-input-row">
          <input
            id={inputId}
            type="text"
            name="investigateQuery"
            className="gridlock-console-input"
            maxLength={MAX_INVESTIGATE_QUERY_LENGTH}
            placeholder={QUERY_PLACEHOLDER}
            value={draftQuery}
            disabled={isSubmitting}
            aria-invalid={isOverLimit || activeAlert?.statusCode === 400}
            aria-describedby={
              activeAlert !== null || staticOrPromiseError !== null
                ? `${counterId} ${alertId}`
                : counterId
            }
            onChange={handleInputChange}
          />
          <div className="gridlock-console-actions">
            <button type="submit" className="gridlock-action-btn" disabled={!canSubmit}>
              {isSubmitting
                ? "Planning Workspace…"
                : hasRefinableLayout
                  ? "Refine workspace"
                  : "Investigate"}
            </button>
            {showReset ? (
              <button
                type="button"
                className="gridlock-action-btn"
                disabled={isSubmitting}
                onClick={onReset}
              >
                Reset
              </button>
            ) : null}
          </div>
        </div>
        <div className="gridlock-console-controls">
          <span
            id={counterId}
            className="gridlock-console-counter"
            aria-live="polite"
            data-over-limit={isOverLimit ? "true" : "false"}
          >
            {`${trimmedLength.toLocaleString("en-US")} / ${MAX_INVESTIGATE_QUERY_LENGTH.toLocaleString("en-US")} chars`}
          </span>
          {interactionId ? (
            <div className="gridlock-console-meta">
              <code>{interactionId}</code>
              {tokensUsed !== undefined ? (
                <span>{`${tokensUsed.toLocaleString("en-US")} tokens`}</span>
              ) : null}
            </div>
          ) : !liveEnabled ? (
            <span className="gridlock-console-meta">Static workspace preview</span>
          ) : null}
        </div>
      </form>

      {activeAlert !== null ? (
        <div
          id={alertId}
          role="alert"
          className="gridlock-banner"
          data-error-status={
            activeAlert.statusCode !== undefined
              ? String(activeAlert.statusCode)
              : "network"
          }
          data-error-code={activeAlert.errorCode ?? "request_failed"}
        >
          <div className="gridlock-banner-copy">
            <span className="gridlock-banner-icon">{ALERT_TRIANGLE_ICON}</span>
            <p>
              <strong>{formatAlertPrefix(activeAlert)}</strong>{" "}
              {activeAlert.message}
            </p>
          </div>
          <button
            type="button"
            className="gridlock-action-btn"
            disabled={isSubmitting}
            onClick={onRetry}
          >
            Retry
          </button>
        </div>
      ) : staticOrPromiseError !== null ? (
        <div
          id={alertId}
          role="alert"
          className="gridlock-banner"
          data-error-code="invalid_layout"
        >
          <div className="gridlock-banner-copy">
            <span className="gridlock-banner-icon">{ALERT_TRIANGLE_ICON}</span>
            <p>
              <strong>Unable to load Investigation Workspace:</strong> {staticOrPromiseError}
            </p>
          </div>
        </div>
      ) : null}
    </>
  );
}
