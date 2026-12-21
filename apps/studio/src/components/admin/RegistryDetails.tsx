"use client";
import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import { useEffect, useState, type ComponentProps } from "react";
import type { SignalGovernedViewsProductPreflightV1 } from "@/lib/data-os/signal-governed-view-orchestrator";
import { UiButton } from "../ui/UiButton";
import { UiDisclosure, UiSection } from "../ui/UiSheet";

const Mentions = dynamic(() => import("./AdminBrandMentionsManager").then(m => m.AdminBrandMentionsManager));
const Views = dynamic(() => import("./GovernedViewsManager").then(m => m.GovernedViewsManager));

function Governed({workspaceId}: {workspaceId: string}) {
  const t = useTranslations("AdminWorkspace.data");
  const [attempt, retry] = useState(0);
  const [data, setData] = useState<SignalGovernedViewsProductPreflightV1 | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    setData(null);
    void fetch(`/api/data-os/signal/${workspaceId}/governed-views`, {signal: controller.signal, cache: "no-store"})
      .then(async response => {
        if (!response.ok) throw new Error();
        const payload = await response.json();
        if (!controller.signal.aborted) setData(payload);
      }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [workspaceId, attempt]);
  if (failed) return <UiButton type="button" onClick={() => retry(n => n + 1)}>{t("advancedPreparation.retry")}</UiButton>;
  return data ? <UiSection title={t("governedViews.title")}>
    <Views initial={data} workspaceId={workspaceId} onChanged={() => retry(n => n + 1)} />
  </UiSection> : <p role="status">{t("advancedPreparation.loading")}</p>;
}

// Do not construct either subtree until first opened. Keep filters on collapse.
export function RegistryDetails(props: ComponentProps<typeof Mentions>) {
  const t = useTranslations("AdminWorkspace.data");
  const [governed, showGoverned] = useState(false);
  const [mentions, showMentions] = useState(false);
  return <>
    <UiDisclosure title={t("governedViews.title")} onToggle={e => { if (e.currentTarget.open) showGoverned(true); }}>
      {governed && <Governed workspaceId={props.workspaceId} />}
    </UiDisclosure>
    <UiDisclosure title={t("mentions.title")} onToggle={e => { if (e.currentTarget.open) showMentions(true); }}>
      {mentions && <Mentions {...props} />}
    </UiDisclosure>
  </>;
}
