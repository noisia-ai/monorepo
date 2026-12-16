"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import { UiProperties, UiProperty, UiSheet, UiSection } from "../ui/UiSheet";
import { UiTag, UiChipRow } from "../ui/UiTag";
import { UiButton } from "../ui/UiButton";
import type { SignalStrategicProductStatusV1 } from "@/lib/data-os/signal-strategic-product";

export function StrategicAuthorityManager({
  initial,
  workspaceId,
}: {
  initial: SignalStrategicProductStatusV1;
  workspaceId: string;
}) {
  const t = useTranslations("AdminWorkspace.reports.authority");
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const keys = useRef(new Map<string,string>());
  const mutate = async (action: "reconcile" | "promote") => {
    const key = keys.current.get(action) ?? crypto.randomUUID();
    keys.current.set(action,key);
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/data-os/signal/${workspaceId}/reports/triggers-barriers/authority`, {
        method: "POST",cache: "no-store",
        headers: { "Content-Type": "application/json", "Idempotency-Key": key },
        body: JSON.stringify({ action })
      });
      const payload = (await response.json()) as { message?: string };
      if (!response.ok) throw new Error(payload.message ?? t("error"));
      keys.current.delete(action);
      router.refresh();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : t("error"));
    } finally {
      setBusy(false);
    }
  };
  const status = (ok: boolean, yes: string, no: string) => (
    <UiTag tone={ok ? "positive" : "warning"}>{t(ok ? yes : no)}</UiTag>
  );
  return (
    <UiSheet>
      <UiSection
        title={t("title")}
        description={t("subtitle")}
        actions={
          <UiTag tone={initial.state === "current" ? "positive" : "warning"}>
            {t(`states.${initial.state}`)}
          </UiTag>
        }
      >
        <UiProperties>
          <UiProperty label={t("usages")}>
            {initial.required_usage_purposes.map(purpose => purpose === "llm-processing" ? t("textAnalysis") : purpose === "strategic-analysis" ? t("strategicAnalysis") : t("additionalUse")).join(" · ")}
            <p>{t("usagesHelp")}</p>
          </UiProperty>
          <UiProperty label={t("population")}>
            {initial.population
              ? initial.population.reference + " · " + initial.population.denominator_count
              : "—"}
          </UiProperty>
          <UiProperty label={t("executionCorpus")}>
            {status(initial.execution_corpus_ready, "ready", "blocked")}
          </UiProperty>
          <UiProperty label={t("binding")}>
            {status(initial.binding_current, "current", "notCurrent")}
          </UiProperty>
          {initial.blockers.length ? (
            <UiProperty label={t("blockers")}>
              {initial.blockers.map((k) => k.replaceAll("_", " ")).join(" · ")}
            </UiProperty>
          ) : null}
          <UiProperty
            label={t("actionsTitle")}
            action={
              <UiChipRow>
                <UiButton disabled={busy} onClick={() => void mutate("reconcile")}>
                  {t("reconcile")}
                </UiButton>
                {initial.state === "ready" && (
                  <UiButton variant="primary" disabled={busy} onClick={() => void mutate("promote")}>
                    {t("promote")}
                  </UiButton>
                )}
              </UiChipRow>
            }
          >
            {t("actionsHelp")}
          </UiProperty>
        </UiProperties>
        {error ? <p role="alert">{error}</p> : null}
      </UiSection>
    </UiSheet>
  );
}
