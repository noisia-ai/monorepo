"use client";

import { UiSheet, UiSection } from "../ui/UiSheet";
import { UiTag } from "../ui/UiTag";
import { UiButton, UiLinkButton } from "../ui/UiButton";
import { MatrixTable } from "../ui/UiTable";
import { useLocale, useTranslations } from "next-intl";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import { formatAdminDate } from "@/components/admin/AdminWorkspacePrimitives";
import type { SignalStrategicReleaseSummary } from "@/lib/data-os/signal-strategic-releases";

export function StrategicReleaseManager({
  history,
  workspaceId,
  workspaceSlug,
}: {
  history: SignalStrategicReleaseSummary[];
  workspaceId: string;
  workspaceSlug: string;
}) {
  const t = useTranslations("AdminWorkspace.reports.releases");
  const locale = useLocale();
  const router = useRouter();
  const [busy,setBusy] = useState<string|null>(null);
  const [error,setError] = useState<string|null>(null);
  const keys = useRef(new Map<string,string>());
  const promote = async (releaseId: string) => {
    const key = keys.current.get(releaseId) ?? crypto.randomUUID();
    keys.current.set(releaseId,key);
    setBusy(releaseId);
    setError(null);
    try {
      const response = await fetch(`/api/data-os/signal/${workspaceId}/releases`,{
        method: "POST",cache: "no-store",
        headers: { "Content-Type": "application/json","Idempotency-Key": key },
        body: JSON.stringify({ action: "promote",release_id: releaseId })
      });
      const payload = (await response.json()) as { message?: string };
      if (!response.ok) throw new Error(payload.message ?? t("error"));
      keys.current.delete(releaseId);
      router.refresh();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : t("error"));
    } finally {
      setBusy(null);
    }
  };
  return (
    <UiSheet>
      <UiSection
        actions={
          history.some((release) => release.is_current) ? (
            <UiLinkButton href={`/signal/${workspaceSlug}/reports/triggers-barriers`}>
              {t("openCurrent")}
            </UiLinkButton>
          ) : undefined
        }
        description={t("subtitle")}
        title={t("title")}
      >
        {error ? <p role="alert">{error}</p> : null}
        {history.length===0 ? (
          <div>
            <strong>{t("empty")}</strong>
          </div>
        ) : (
          <MatrixTable records>
            <thead><tr><th>{t("revision")}</th><th>{t("period")}</th><th>{t("status")}</th><th>{t("review")}</th><th aria-label={t("actions")} /></tr></thead>
            <tbody>
              {history.map((release) => (
                <tr key={release.release_id}>
                  <td>
                    <div>
                      <strong>r{release.report_revision} · {release.title}</strong>
                      <p>
                        {release.artifact_count} {t("artifacts")}
                      </p>
                    </div>
                  </td>
                  <td>{release.period_start} – {release.period_end}</td>
                  <td>
                    <UiTag
                      tone={
                        release.is_current ? "positive" : release.status==="draft" ? "warning" : "neutral"
                      }
                    >
                      {release.is_current ? t("current") : release.status}
                    </UiTag>
                  </td>
                  <td>{formatAdminDate(release.approved_at,locale)}</td>
                  <td>
                    {release.status==="draft" ? (
                      <UiButton
                        variant="primary"
                        disabled={busy !== null}
                        onClick={() => void promote(release.release_id)}
                        type="button"
                      >
                        {t("promote")}
                      </UiButton>
                    ) : (
                      t("history")
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </MatrixTable>
        )}
      </UiSection>
    </UiSheet>
  );
}
