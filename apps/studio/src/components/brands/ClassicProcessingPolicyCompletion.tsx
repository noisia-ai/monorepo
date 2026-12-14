"use client";
import { UiSection, UiSheet, UiButton, UiNotice, UiChipRow } from "@/components/ui";
import { useState } from "react";
import { useTranslations } from "next-intl";
const statuses = ["provisioned", "existing_policy", "configuration_required", "active_work"] as const;
type Status = (typeof statuses)[number];
/** Explicit setup only. No run, provider call, feature opt-in, or grant changes. */
export function ClassicProcessingPolicyCompletion({ workspaceId }: { workspaceId: string }) {
  const t = useTranslations("ClassicProcessingPolicy");
  const [busy, setBusy] = useState(false),
    [status, setStatus] = useState<Status | "unavailable" | null>(null);
  const complete = async () => {
    if (busy) return;
    setBusy(true);
    setStatus(null);
    try {
      const response = await fetch(
        `/api/data-os/signal/${encodeURIComponent(workspaceId)}/processing-policy/completion`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}",
        },
      );
      const body=await response.json();
      if (
        !response.ok ||
        body.contract_version !== "classic-policy-completion-v1" ||
        !statuses.includes(body.status)
      )
        throw Error("unavailable");
      setStatus(body.status);
    } catch {
      setStatus("unavailable");
    } finally {
      setBusy(false);
    }
  };
  return (
    <UiSheet>
      <UiSection title={t("title")} description={t("body")}>
        <UiChipRow>
          <UiButton disabled={busy} onClick={()=>void complete()}>
            {t(busy ? "working" : "complete")}
          </UiButton>
        </UiChipRow>
        {status ? <UiNotice tone={status === "unavailable" ? "error" : "info"}>{t(status)}</UiNotice> : null}
      </UiSection>
    </UiSheet>
  );
}
