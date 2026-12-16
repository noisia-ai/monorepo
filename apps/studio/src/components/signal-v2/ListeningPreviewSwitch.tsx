"use client";

import {useTransition} from "react";
import {useRouter} from "next/navigation";
import {useTranslations} from "next-intl";
import {UiSwitch} from "../ui/UiField";
import {previewCookie} from "@/lib/navigation/listening-preview";

export function ListeningPreviewSwitch({workspaceId,active}:{workspaceId:string;active:boolean}) {
  const t = useTranslations("SignalV2");
  const router = useRouter();
  const [pending,start] = useTransition();
  return <UiSwitch label={t("viewAsClient")} checked={active} disabled={pending} onChange={enabled=>{
    const name = previewCookie(workspaceId);
    document.cookie = `${name}=1; Path=/; SameSite=Lax${enabled ? "" : "; Max-Age=0"}${location.protocol==="https:" ? "; Secure" : ""}`;
    start(()=>router.refresh());
  }}/>;
}
