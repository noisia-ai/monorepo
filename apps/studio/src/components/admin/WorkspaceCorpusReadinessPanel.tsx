"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { UiButton } from "../ui/UiButton";
import { UiTag, UiChipRow } from "../ui/UiTag";
import { UiSkeleton } from "../ui/UiEmpty";
import { UiMetric, UiMetrics } from "../ui/UiMetric";
import { UiProperties, UiProperty, UiSheet, UiSection, UiDisclosure, UiStack } from "../ui/UiSheet";
import type { SignalWorkspaceCorpusReadinessV1 } from "@noisia/db";
import { formatAdminNumber } from "./AdminWorkspacePrimitives";
import { WorkspaceCorpusPreparationPanel } from "./WorkspaceCorpusPreparationPanel";

export function latestCorpusReadinessSnapshot(
  current: SignalWorkspaceCorpusReadinessV1 | null,
  incoming: SignalWorkspaceCorpusReadinessV1 | null,
  workspaceId: string,
): SignalWorkspaceCorpusReadinessV1 | null {
  const previous = current?.workspace_id === workspaceId ? current : null;
  if (!incoming || incoming.workspace_id !== workspaceId) return previous;
  // Both transports use the database snapshot time: ISO UTC with six fractional digits.
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/u.test(incoming.observed_at)) return previous;
  return previous && previous.observed_at > incoming.observed_at ? previous : incoming;
}

export function WorkspaceCorpusReadinessPanel({
  initial,
  workspaceId,
  canProcess = true,
  singleRefresh = false,
  showProcessingControls = true,
  onAccessDenied,
}: {
  initial: SignalWorkspaceCorpusReadinessV1 | null;
  workspaceId: string;
  canProcess?: boolean;
  singleRefresh?:boolean;
  showProcessingControls?: boolean;
  onAccessDenied?: () => void;
}) {
  const t = useTranslations("AdminWorkspace.data.corpusReadiness");
  const locale = useLocale();
  const [receipt, setData] = useState(() => latestCorpusReadinessSnapshot(null, initial, workspaceId));
  const data = receipt?.workspace_id === workspaceId ? receipt : null;
  const [loading, setLoading] = useState(data === null);
  const [error, setError] = useState<"load" | "forbidden" | null>(null);
  const request = useRef<AbortController | null>(null);
  const deniedCallback = useRef(onAccessDenied);
  deniedCallback.current = onAccessDenied;

  const refresh = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/data-os/signal/${workspaceId}/corpus/readiness`, {
        cache: "no-store",
        signal: controller.signal,
      });
      if ([401, 403, 404].includes(response.status)) {
        if (!controller.signal.aborted) {
          setData(null);
          setError("forbidden");
          deniedCallback.current?.();
        }
        return;
      }
      const next = (await response.json()) as SignalWorkspaceCorpusReadinessV1;
      if (
        !response.ok ||
        next.contract_version !== "signal-workspace-corpus-readiness-v1" ||
        !latestCorpusReadinessSnapshot(null, next, workspaceId)
      )
        throw new Error();
      if (!controller.signal.aborted)
        setData((current) => latestCorpusReadinessSnapshot(current, next, workspaceId));
    } catch {
      if (!controller.signal.aborted) setError("load");
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [workspaceId]);

  useEffect(() => {
    request.current?.abort();
    if (latestCorpusReadinessSnapshot(null, initial, workspaceId)) {
      setData((current) => latestCorpusReadinessSnapshot(current, initial, workspaceId));
      setLoading(false);
      setError(null);
    } else {
      void refresh();
    }
    return () => {
      request.current?.abort();
    };
  }, [initial, refresh, workspaceId]);

  const number = (value: number) => formatAdminNumber(value, locale);
  return (
    <div id="corpus-readiness" aria-busy={loading}>
      <UiSheet>
        <UiSection
          title={t("title")}
          description={data?.stale?t("stale"):t("body")}
          actions={
            <UiChipRow>
              {data && t(`states.${data.state}`) !== t("title") ? (
                <UiTag tone={data.state === "needs_attention" ? "warning" : "neutral"}>
                  {t(`states.${data.state}`)}
                </UiTag>
              ) : loading ? (
                <UiTag><span aria-hidden="true">{t("loading")}</span></UiTag>
              ) : null}
              {!singleRefresh || !showProcessingControls || error ? <UiButton disabled={loading} onClick={() => void refresh()} type="button">
                {t(error ? "retry" : "refresh")}
              </UiButton> : null}
            </UiChipRow>
          }
        >
          {data || loading ? (
            <UiMetrics columns={4}>
              {(["files", "rows", "unique", "text"] as const).map((key) => {
                const counts = data && {
                  files: data.accepted_files,
                  rows: data.records_read,
                  unique: data.projection.linked_roots,
                  text: data.projection.roots_with_text,
                };
                return (
                  <UiMetric
                    key={key}
                    label={t(`counts.${key}`)}
                    value={counts ? number(counts[key]) : "—"}
                    base={t("countsHelp")}
                    sharedBase
                  />
                );
              })}
            </UiMetrics>
          ) : null}
          {loading && !data ? (
            <UiStack gap={showProcessingControls ? 5 : 3}>
              <p>{t("countsHelp")}</p>
              <UiSkeleton label={t("loading")} lines={showProcessingControls ? 7 : 1} />
            </UiStack>
          ) : null}
          {error ? (
            <div>
              <p role="alert">
                {t(error === "forbidden" ? "errors.forbidden" : data ? "errors.refresh" : "errors.load")}
              </p>
            </div>
          ) : null}
          {data ? (
            <>
              <UiStack>
                <p>{t(data.state === "awaiting_import" ? "empty" : "countsHelp")}</p>
                {data.reconciliation_errors.length ? <p role="alert">{t("reconciliation")}</p> : null}
                {showProcessingControls ? (
                  <WorkspaceCorpusPreparationPanel
                    canProcess={canProcess}
                    singleRefresh={singleRefresh}
                    onAccessDenied={onAccessDenied}
                    workspaceId={workspaceId}
                    hasReceivedFiles={data.accepted_files > 0}
                    receiptObservedAt={data.observed_at}
                  />
                ) : null}
                <UiDisclosure title={t("details.title")}>
                  <UiProperties>
                    <UiProperty label={t("details.included")}>
                      {number(data.dispositions.included)}
                    </UiProperty>
                    <UiProperty label={t("details.excluded")}>
                      {number(data.dispositions.excluded)}
                    </UiProperty>
                    <UiProperty label={t("details.duplicates")}>
                      {number(data.dispositions.duplicates)}
                    </UiProperty>
                    <UiProperty label={t("details.observations")}>
                      {number(data.projection.observations)}
                    </UiProperty>
                  </UiProperties>
                  <p>{t("details.eligibilityHelp")}</p>
                  <UiProperties>
                    <UiProperty label={t("details.rightsEligible")}>
                      {number(data.eligibility.rights_eligible_roots)}
                    </UiProperty>
                    <UiProperty label={t("details.rightsBlocked")}>
                      {number(data.eligibility.rights_blocked_roots)}
                    </UiProperty>
                    <UiProperty label={t("details.semanticEligible")}>
                      {number(data.eligibility.semantic_eligible_roots)}
                    </UiProperty>
                    <UiProperty label={t("details.semanticPending")}>
                      {number(data.eligibility.semantic_pending_roots)}
                    </UiProperty>
                  </UiProperties>
                </UiDisclosure>
              </UiStack>
            </>
          ) : null}
        </UiSection>
      </UiSheet>
    </div>
  );
}
