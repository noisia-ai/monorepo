"use client";

import { useEffect, useState, type ComponentProps } from "react";
import { useTranslations } from "next-intl";
import { UiSkeleton } from "../ui/UiEmpty";
import { UiNotice } from "../ui/UiFeedback";
import { UiButton } from "../ui/UiButton";
import { TopicsManager } from "./TopicsManager";

type Props = ComponentProps<typeof TopicsManager>;

// Keep the unbounded catalog out of both HTML and Flight. The same scoped
// endpoint as a subsequent refresh rechecks the actor and projects the result.
export function TopicsManagerLoader(props: Omit<Props, "initial">) {
  const t = useTranslations("AdminWorkspace.topics");
  const [initial,setInitial] = useState<Props["initial"]>();
  const [attempt,retry] = useState(0);
  const [error,setError] = useState<"errors.load"|"requestErrors.forbidden">();
  const {workspaceId} = props;
  useEffect(()=>{
    const controller = new AbortController();
    const {signal} = controller;
    async function load(){
      const response = await fetch(`/api/data-os/signal/${encodeURIComponent(workspaceId)}/topics`,{cache:"no-store",signal});
      if(signal.aborted)return;
      if([401,403,404].includes(response.status))return setError("requestErrors.forbidden");
      if(!response.ok)throw new Error();
      const data:Props["initial"] = await response.json();
      if(data.workspace?.id!==workspaceId || !data.capabilities?.can_view || !Array.isArray(data.topics))throw new Error();
      if(!signal.aborted)setInitial(data);
    }
    void load().catch(()=>{if(!signal.aborted)setError("errors.load");});
    return ()=>controller.abort();
  },[workspaceId,attempt]);
  if(error)return <UiNotice tone="error">{t(error)}
    {error==="errors.load" && <UiButton onClick={()=>{setError(undefined);retry(n=>n+1);}}>{t("actions.retry")}</UiButton>}
  </UiNotice>;
  if(initial?.workspace.id!==workspaceId)return <UiSkeleton label={t("results.loading")}/>;
  return <TopicsManager {...props} initial={initial}/>;
}
