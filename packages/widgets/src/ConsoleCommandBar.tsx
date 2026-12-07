import type { ChangeEvent, FormEvent } from "react";
import { MAX_INVESTIGATE_QUERY_LENGTH } from "@samasastudio/gridlock-core/schemas";
import { ALERT_TRIANGLE_ICON } from "./DossierPrimitives.tsx";

const QUERY_PLACEHOLDER =
  "Ask about Texas data center filings, milestones, illustrations, or connector health";

export interface ConsoleCommandBarProps {
  baseId: string;
  draftQuery: string;
  hasRefinableLayout: boolean;
  staticOrPromiseError: string | null;
  onDraftChange: (nextQuery: string) => void;
}

export function ConsoleCommandBar(props: ConsoleCommandBarProps) {
  const {
    baseId,
    draftQuery,
    hasRefinableLayout,
    staticOrPromiseError,
    onDraftChange,
  } = props;

  const inputId = `${baseId}-query-input`;
  const counterId = `${baseId}-query-counter`;
  const alertId = `${baseId}-query-alert`;
  const trimmedLength = draftQuery.trim().length;
  const isOverLimit = trimmedLength > MAX_INVESTIGATE_QUERY_LENGTH;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
  };

  const handleInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    onDraftChange(event.currentTarget.value);
  };

  return (
    <>
      <form className="gridlock-console-form" onSubmit={handleSubmit}>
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
            aria-invalid={isOverLimit}
            aria-describedby={
              staticOrPromiseError !== null ? `${counterId} ${alertId}` : counterId
            }
            onChange={handleInputChange}
          />
          <div className="gridlock-console-actions">
            <button type="submit" className="gridlock-action-btn" disabled>
              {hasRefinableLayout ? "Refine workspace" : "Investigate"}
            </button>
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
          <span className="gridlock-console-meta">Static workspace preview</span>
        </div>
      </form>

      {staticOrPromiseError !== null ? (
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
