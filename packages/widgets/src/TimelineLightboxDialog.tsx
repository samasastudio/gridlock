import { useEffect, useId, useRef, type MouseEvent } from "react";
import type { FrameTimelineNode } from "@samasastudio/gridlock-core/schemas";
import { DossierStatusBadge } from "./DossierPrimitives.tsx";
import {
  formatEpistemicDisplayLabel,
  formatFrameAltText,
  formatFrameSummaryCaption,
  formatTimelineDateLabel,
} from "./frame-timeline-model.ts";

export interface TimelineLightboxDialogProps {
  node: FrameTimelineNode;
  resolvedSrc: string;
  onClose: () => void;
}

function isBackdropPointerEvent(
  event: Pick<MouseEvent<HTMLDialogElement>, "clientX" | "clientY" | "target" | "currentTarget">
): boolean {
  if (event.target !== event.currentTarget) {
    return false;
  }

  const rect = event.currentTarget.getBoundingClientRect();
  if (rect.width > 0 || rect.height > 0) {
    return (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    );
  }

  return true;
}

export function TimelineLightboxDialog(props: TimelineLightboxDialogProps) {
  const { node, resolvedSrc, onClose } = props;
  const { plate } = node;
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const pressedOutsideRef = useRef(false);
  const pressedInsideRef = useRef(false);
  const closedRef = useRef(false);

  const captionText = formatFrameSummaryCaption(node);

  const dismissViewer = () => {
    if (closedRef.current) {
      return;
    }
    closedRef.current = true;
    const dialog = dialogRef.current;
    if (dialog?.open) {
      dialog.close();
    }
    onClose();
  };

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }
    dialog.setAttribute("closedby", "any");
    if (!dialog.open) {
      dialog.showModal();
    }
    closeButtonRef.current?.focus();
  }, [plate.illustrationId]);

  return (
    <dialog
      ref={dialogRef}
      className="gridlock-lightbox-dialog"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        dismissViewer();
      }}
      onClose={dismissViewer}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          dismissViewer();
        }
      }}
      onPointerDown={(event) => {
        const isBackdrop = isBackdropPointerEvent(event);
        pressedOutsideRef.current = isBackdrop;
        pressedInsideRef.current = !isBackdrop;
      }}
      onPointerUp={(event) => {
        const shouldClose = pressedOutsideRef.current && isBackdropPointerEvent(event);
        pressedOutsideRef.current = false;
        if (shouldClose) {
          pressedInsideRef.current = false;
          dismissViewer();
        }
      }}
      onPointerCancel={() => {
        pressedOutsideRef.current = false;
        pressedInsideRef.current = false;
      }}
      onClick={(event) => {
        const startedInside = pressedInsideRef.current;
        pressedInsideRef.current = false;
        if (!startedInside && !("closedBy" in event.currentTarget) && isBackdropPointerEvent(event)) {
          dismissViewer();
        }
      }}
    >
      <div className="gridlock-lightbox-frame">
        <header className="gridlock-lightbox-header">
          <div className="gridlock-lightbox-meta">
            <h2 id={titleId} className="gridlock-lightbox-title">
              {`Filing Timeline · ${formatTimelineDateLabel(node)}`}
            </h2>
            <div className="gridlock-lightbox-sub">
              <DossierStatusBadge
                tone={plate.isBranch ? "alert" : "healthy"}
                label={formatEpistemicDisplayLabel(plate.epistemicLabel)}
              />
              <span className="gridlock-timeline-turn-stamp">
                <time dateTime={node.filingDateRange?.latest ?? plate.createdAt}>
                  {formatTimelineDateLabel(node)}
                </time>
                <span aria-hidden="true"> · </span>
                <code>{plate.illustrationId}</code>
              </span>
            </div>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            className="gridlock-action-btn gridlock-lightbox-close"
            aria-label="Close full-resolution illustration viewer"
            onClick={dismissViewer}
          >
            Close
          </button>
        </header>
        <div className="gridlock-lightbox-media">
          <img
            className="gridlock-lightbox-img"
            src={resolvedSrc}
            alt={formatFrameAltText(node)}
          />
        </div>
        {captionText ? <p className="gridlock-lightbox-caption">{captionText}</p> : null}
      </div>
    </dialog>
  );
}
