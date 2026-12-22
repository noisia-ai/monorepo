"use client";

import {useState} from "react";
import {useTranslations} from "next-intl";
import {UiSwitch} from "../ui/UiField";
import {previewCookie} from "@/lib/navigation/listening-preview";

export function ListeningPreviewSwitch({workspaceId,active,label,destination}:{workspaceId:string;active:boolean;label?:string;destination?:string}) {
  const t = useTranslations();
  const [pending,setPending] = useState(false);
  return <UiSwitch label={label ?? t("SignalV2.viewAsClient")} checked={active} disabled={pending} onChange={enabled=>{
    const name = previewCookie(workspaceId);
    document.cookie = `${name}=1; Path=/; SameSite=Lax${enabled ? "" : "; Max-Age=0"}${location.protocol==="https:" ? "; Secure" : ""}`;
    setPending(true);
    // Replace the document so a previous role's sidebar and data cannot survive the change.
    if (destination) window.location.replace(destination);
    else window.location.reload();
  }}/>;
}
