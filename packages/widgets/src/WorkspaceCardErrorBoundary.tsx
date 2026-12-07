import { Component, useId, type ErrorInfo, type ReactNode } from "react";
import { MotionConfig } from "motion/react";
import type { GridlockWidgetDensity, GridlockWidgetTheme } from "./DossierPrimitives.tsx";
import { DossierErrorShell } from "./RepairChangelogSections.tsx";
import { WORKSPACE_CARD_STYLESHEET_NODE } from "./workspace-card-styles.ts";

export interface WorkspaceCardErrorBoundaryProps {
  resetKey?: string | number;
  nodeId?: string;
  componentName?: string;
  theme?: GridlockWidgetTheme;
  density?: GridlockWidgetDensity;
  onError?: (error: Error, errorInfo: ErrorInfo) => void;
  children: ReactNode;
}

interface WorkspaceCardErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  capturedResetKey: string | number | undefined;
}

function formatCaughtErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  if (typeof error === "string" && error.trim().length > 0) {
    return error;
  }
  return "Unexpected rendering error inside workspace card.";
}

export function WorkspaceCardAlertFallback(props: {
  nodeId?: string;
  componentName?: string;
  theme: GridlockWidgetTheme;
  density?: GridlockWidgetDensity;
  errorPrefix?: string;
  message: string;
}) {
  const baseId = useId();
  const title = props.componentName ? `${props.componentName} Error` : "Workspace Card Error";
  const errorPrefix =
    props.errorPrefix ??
    (props.componentName
      ? `Unable to render ${props.componentName}:`
      : "Unable to render workspace card:");

  return (
    <MotionConfig reducedMotion="user">
      <section
        aria-labelledby={`${baseId}-title`}
        className="gridlock-dossier-surface gridlock-workspace-card gridlock-workspace-card-error"
        data-gridlock-theme={props.theme}
        data-gridlock-density={props.density}
        data-workspace-card={props.componentName ?? "WorkspaceCardError"}
        data-workspace-card-error="true"
        data-node-id={props.nodeId}
      >
        {WORKSPACE_CARD_STYLESHEET_NODE}
        <DossierErrorShell
          baseId={baseId}
          title={title}
          connectorId={props.nodeId}
          errorPrefix={errorPrefix}
          message={props.message}
        />
      </section>
    </MotionConfig>
  );
}

export class WorkspaceCardErrorBoundary extends Component<
  WorkspaceCardErrorBoundaryProps,
  WorkspaceCardErrorBoundaryState
> {
  constructor(props: WorkspaceCardErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: "",
      capturedResetKey: props.resetKey,
    };
  }

  static getDerivedStateFromError(error: unknown): Partial<WorkspaceCardErrorBoundaryState> {
    return {
      hasError: true,
      errorMessage: formatCaughtErrorMessage(error),
    };
  }

  static getDerivedStateFromProps(
    nextProps: WorkspaceCardErrorBoundaryProps,
    prevState: WorkspaceCardErrorBoundaryState
  ): WorkspaceCardErrorBoundaryState | null {
    if (nextProps.resetKey !== prevState.capturedResetKey) {
      return {
        hasError: false,
        errorMessage: "",
        capturedResetKey: nextProps.resetKey,
      };
    }
    return null;
  }

  override componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    this.props.onError?.(error, errorInfo);
  }

  override render(): ReactNode {
    if (this.state.hasError) {
      return (
        <WorkspaceCardAlertFallback
          nodeId={this.props.nodeId}
          componentName={this.props.componentName}
          theme={this.props.theme ?? "inherit"}
          density={this.props.density}
          message={this.state.errorMessage}
        />
      );
    }

    return this.props.children;
  }
}
