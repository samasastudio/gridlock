import { useEffect, useRef, useState } from "react";
import {
  MAX_INVESTIGATE_QUERY_LENGTH,
  WorkspaceLayoutSchema,
  type WorkspaceLayout,
} from "@samasastudio/gridlock-core/schemas";
import { submitInvestigationPlan } from "./investigate-client.ts";
import type { ConsoleInvestigationAlert } from "./ConsoleCommandBar.tsx";

export interface UseConsoleInvestigationOptions {
  initialLayout?: WorkspaceLayout;
  snapshotPromise?: Promise<WorkspaceLayout>;
  apiBaseUrl?: string;
}

type PromiseResolutionState =
  | { ok: true; layout: WorkspaceLayout }
  | { ok: false; message: string };

type ActiveLayoutEntry =
  | {
      kind: "resolved";
      scopeKey: string;
      layout: WorkspaceLayout;
      interactionId?: string;
      tokensUsed?: number;
    }
  | {
      kind: "reset";
      scopeKey: string;
      baseInitialLayout?: WorkspaceLayout;
      baseSnapshotPromise?: Promise<WorkspaceLayout>;
    };

interface ScopedErrorEntry {
  scopeKey: string;
  alert: ConsoleInvestigationAlert;
  failedQuery: string;
}

export function useConsoleInvestigation(options: UseConsoleInvestigationOptions) {
  const { initialLayout, snapshotPromise, apiBaseUrl } = options;
  const scopeKey = apiBaseUrl !== undefined ? `live::${apiBaseUrl}` : "::static";

  const [draftQuery, setDraftQuery] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [activeLayoutEntry, setActiveLayoutEntry] = useState<ActiveLayoutEntry | null>(null);
  const [errorEntry, setErrorEntry] = useState<ScopedErrorEntry | null>(null);
  const [promiseEntry, setPromiseEntry] = useState<{
    promise: Promise<WorkspaceLayout>;
    result: PromiseResolutionState;
  } | null>(null);

  const inFlightRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (initialLayout !== undefined || !snapshotPromise) {
      setPromiseEntry(null);
      return;
    }

    const token = { cancelled: false };

    void snapshotPromise
      .then((rawLayout: unknown) => {
        if (token.cancelled) return;
        const parsed = WorkspaceLayoutSchema.safeParse(rawLayout);
        setPromiseEntry({
          promise: snapshotPromise,
          result: parsed.success
            ? { ok: true, layout: parsed.data }
            : { ok: false, message: "Malformed WorkspaceLayout snapshot payload" },
        });
      })
      .catch((error: unknown) => {
        if (token.cancelled) return;
        setPromiseEntry({
          promise: snapshotPromise,
          result: {
            ok: false,
            message:
              error instanceof Error
                ? error.message
                : "Unable to resolve WorkspaceLayout snapshot",
          },
        });
      });

    return () => {
      token.cancelled = true;
      setPromiseEntry(null);
    };
  }, [initialLayout, snapshotPromise]);

  useEffect(() => {
    return () => {
      if (inFlightRef.current !== null) {
        inFlightRef.current.abort();
        inFlightRef.current = null;
        setIsSubmitting(false);
      }
      setActiveLayoutEntry(null);
      setErrorEntry(null);
    };
  }, [scopeKey]);

  const parsedInitial =
    initialLayout !== undefined ? WorkspaceLayoutSchema.safeParse(initialLayout) : null;
  const staticLayoutError =
    parsedInitial && !parsedInitial.success
      ? "Malformed initialLayout WorkspaceLayout props"
      : null;
  const matchedPromiseResult =
    initialLayout === undefined &&
    snapshotPromise !== undefined &&
    promiseEntry?.promise === snapshotPromise
      ? promiseEntry.result
      : null;
  const snapshotLayoutError =
    matchedPromiseResult && !matchedPromiseResult.ok ? matchedPromiseResult.message : null;

  const baseLayout: WorkspaceLayout | null = parsedInitial?.success
    ? parsedInitial.data
    : initialLayout === undefined && matchedPromiseResult?.ok
      ? matchedPromiseResult.layout
      : null;

  const scopedActive =
    activeLayoutEntry?.scopeKey !== scopeKey
      ? null
      : activeLayoutEntry.kind === "resolved"
        ? activeLayoutEntry
        : activeLayoutEntry.baseInitialLayout === initialLayout &&
            activeLayoutEntry.baseSnapshotPromise === snapshotPromise
          ? activeLayoutEntry
          : null;
  const isLoadingSnapshot =
    initialLayout === undefined &&
    snapshotPromise !== undefined &&
    matchedPromiseResult === null &&
    scopedActive === null;
  const isResetActive = scopedActive?.kind === "reset";
  const resolvedLayout =
    scopedActive?.kind === "resolved"
      ? scopedActive.layout
      : isResetActive
        ? null
        : baseLayout;
  const activeError = errorEntry?.scopeKey === scopeKey ? errorEntry : null;
  const staticOrPromiseError = isResetActive
    ? null
    : initialLayout !== undefined
      ? staticLayoutError
      : snapshotLayoutError;

  const updateDraftQuery = (nextQuery: string) => {
    setDraftQuery(nextQuery);
    if (errorEntry?.scopeKey === scopeKey) {
      setErrorEntry(null);
    }
  };

  const submitQuery = async (rawQuery: string): Promise<void> => {
    const trimmed = rawQuery.trim();
    if (
      apiBaseUrl === undefined ||
      inFlightRef.current !== null ||
      trimmed.length === 0 ||
      trimmed.length > MAX_INVESTIGATE_QUERY_LENGTH
    ) {
      return;
    }

    const targetScopeKey = scopeKey;
    const currentLayout =
      resolvedLayout !== null && !resolvedLayout.isEmpty ? resolvedLayout : undefined;
    const controller = new AbortController();

    inFlightRef.current = controller;
    setIsSubmitting(true);
    setErrorEntry(null);

    const result = await submitInvestigationPlan({
      apiBaseUrl,
      query: trimmed,
      ...(currentLayout !== undefined ? { currentLayout } : {}),
      signal: controller.signal,
    });

    if (controller.signal.aborted || inFlightRef.current !== controller) {
      return;
    }

    inFlightRef.current = null;
    setIsSubmitting(false);

    if (!result.ok) {
      setErrorEntry({
        scopeKey: targetScopeKey,
        alert: {
          message: result.message,
          statusCode: result.statusCode,
          errorCode: result.errorCode,
        },
        failedQuery: trimmed,
      });
      return;
    }

    setActiveLayoutEntry({
      kind: "resolved",
      scopeKey: targetScopeKey,
      layout: result.plan.workspace,
      interactionId: result.plan.interactionId,
      tokensUsed: result.plan.tokensUsed,
    });
    setDraftQuery("");
    setErrorEntry(null);
  };

  const retryLastFailed = () => {
    if (activeError !== null) {
      void submitQuery(activeError.failedQuery);
    }
  };

  const selectStarterQuery = (starter: string) => {
    setDraftQuery(starter);
    if (apiBaseUrl !== undefined) {
      void submitQuery(starter);
    }
  };

  const resetWorkspace = () => {
    if (inFlightRef.current !== null) {
      inFlightRef.current.abort();
      inFlightRef.current = null;
      setIsSubmitting(false);
    }
    setActiveLayoutEntry({
      kind: "reset",
      scopeKey,
      baseInitialLayout: initialLayout,
      baseSnapshotPromise: snapshotPromise,
    });
    setDraftQuery("");
    setErrorEntry(null);
  };

  return {
    draftQuery,
    isSubmitting,
    isLoadingSnapshot,
    resolvedLayout,
    activeError,
    staticOrPromiseError,
    interactionId: scopedActive?.kind === "resolved" ? scopedActive.interactionId : undefined,
    tokensUsed: scopedActive?.kind === "resolved" ? scopedActive.tokensUsed : undefined,
    updateDraftQuery,
    submitQuery,
    retryLastFailed,
    selectStarterQuery,
    resetWorkspace,
  };
}
