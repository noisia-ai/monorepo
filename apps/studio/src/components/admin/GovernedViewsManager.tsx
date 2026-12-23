"use client";

import { UiButton } from "@/components/ui/UiButton";
import { UiChipRow } from "@/components/ui/UiTag";
import { UiDisclosure, UiStack } from "@/components/ui/UiSheet";
import { UiTable } from "@/components/ui/UiTable";
import { UiEmpty } from "@/components/ui/UiEmpty";
import { UiNotice } from "@/components/ui/UiFeedback";
import { ArrowCounterClockwise, ArrowsClockwise, CheckCircle, PauseCircle, WarningCircle } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";

import { AdminResourceSection, AdminStatus } from "@/components/admin/AdminWorkspacePrimitives";
import type { SignalGovernedViewsProductPreflightV1 } from "@/lib/data-os/signal-governed-view-orchestrator";

export function GovernedViewsManager({ initial, workspaceId, onChanged }: {
  onChanged?: () => void;
  initial: SignalGovernedViewsProductPreflightV1;
  workspaceId: string;
}) {
  const t = useTranslations("AdminWorkspace.data.governedViews");
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const keys = useRef(new Map<string, string>());
  const currentCount = useMemo(() => initial.views.filter((view) => view.state === "current").length, [initial]);

  const mutate = async (viewKey: string, action: "reconcile" | "promote" | "withdraw", digest: string | null) => {
    const identity = `${viewKey}:${action}:${digest ?? "draft"}`;
    const key = keys.current.get(identity) ?? crypto.randomUUID();
    keys.current.set(identity, key);
    setBusy(identity);
    setError(null);
    try {
      const endpoint = action === "reconcile"
        ? `/api/data-os/signal/${workspaceId}/governed-views`
        : `/api/data-os/signal/${workspaceId}/governed-views/${viewKey}/${action}`;
      const response = await fetch(endpoint, {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json", "Idempotency-Key": key },
        body: JSON.stringify(action === "reconcile"
          ? { action, view_key: viewKey }
          : { expected_set_digest: digest })
      });
      const payload = await response.json() as { message?: string };
      if (!response.ok) throw new Error(payload.message ?? t("errors.operation"));
      keys.current.delete(identity);
      if (onChanged) onChanged(); else router.refresh();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : t("errors.operation"));
    } finally {
      setBusy(null);
    }
  };

  return (
    <AdminResourceSection
      actions={<AdminStatus state={currentCount > 0 ? "good" : "warning"}>{t("currentCount", { count: currentCount })}</AdminStatus>}
      subtitle={t("subtitle")}
      title={t("title")}
    >
      {error && <UiNotice tone="error">{error}</UiNotice>}
      <UiTable label={t("title")} columns={[
        { label:t("columns.view") }, { label:t("columns.modules") }, { label:t("columns.denominator"), numeric:true },
        { label:t("columns.coverage") }, { label:t("columns.status"), summary:true }, { label:t("columns.actions") }
      ]} state={initial.views.length ? undefined : <UiEmpty>{t("empty")}</UiEmpty>}
        rows={initial.views.map(view => {
          const stateTone = view.state === "current" || view.state === "ready" ? "good"
            : view.state === "not_applicable" ? "not_available" : "warning";
          return { key:view.view_key, cells: [
            <UiStack key="view" gap={2}><strong>{t(`views.${view.view_key}`)}</strong><small>{t("entities", {count:view.entity_count})}</small></UiStack>,
            view.modules.map(module => <UiStack gap={2} key={module.module_key}><strong>{t(`modules.${module.module_key}`)}</strong>
              <small>{t(`states.${module.state}`)}</small></UiStack>),
            view.modules.map(module => <div key={module.module_key}>{module.denominator_count ?? "—"}</div>),
            view.modules.map(module => <div key={module.module_key}>{t(module.coverage_state === "partial" ? "coverage.partial" : "coverage.notAvailable")}</div>),
            <UiStack key="state" gap={2}><AdminStatus state={stateTone}>{t(`states.${view.state}`)}</AdminStatus>
              {view.blockers.length > 0 && <UiDisclosure title={t("blockers",{count:view.blockers.length})}>
                <ul>{view.blockers.map(blocker => <li key={blocker}>{humanize(blocker)}</li>)}</ul>
              </UiDisclosure>}</UiStack>,
            <UiChipRow key="actions">
                {!view.applicable ? <PauseCircle aria-label={t("states.not_applicable")} size={18} /> : null}
                {view.applicable && view.state !== "current" ? <UiButton disabled={busy !== null} onClick={() => void mutate(view.view_key, "reconcile", view.set_digest)} type="button"><ArrowsClockwise aria-hidden size={14} />{t("actions.reconcile")}</UiButton> : null}
                {view.state === "ready" && view.set_digest ? <UiButton variant="primary" disabled={busy !== null} onClick={() => void mutate(view.view_key, "promote", view.set_digest)} type="button"><CheckCircle aria-hidden size={14} />{t("actions.promote")}</UiButton> : null}
                {view.state === "current" && view.set_digest ? <UiButton variant="danger" disabled={busy !== null} onClick={() => void mutate(view.view_key, "withdraw", view.set_digest)} type="button"><ArrowCounterClockwise aria-hidden size={14} />{t("actions.withdraw")}</UiButton> : null}
                {view.applicable && view.state === "blocked" ? <WarningCircle aria-hidden size={18} /> : null}
            </UiChipRow>
          ] };
        })} />
      <p className="admin-table__muted">{t("footnote")}</p>
    </AdminResourceSection>
  );
}

function humanize(value: string) {
  return value.replaceAll("_", " ").replaceAll("-", " ");
}
