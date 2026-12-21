"use client";

import {useEffect,useState} from "react";
import {useRouter} from "next/navigation";
import {useTranslations} from "next-intl";
import {UiLinkButton,UiButton} from "../ui/UiButton";
import {UiChipRow} from "../ui/UiTag";
import {Overlay} from "../ui/primitives/surfaces";
import {Studies} from "./Studies";

export function StudyActions({base,workspaceId,brandId,brandName,timezone,manage,manageLabel}:{
  base:string;workspaceId:string;brandId?:string|null;brandName:string;timezone:string;manage:string;manageLabel:string;
}){
  // Mount lazily. Closing the sheet must not drop the in-flight request or its retry key.
  const [open,setOpen]=useState<boolean>();
  const t=useTranslations("StudyPages");
  const router=useRouter();
  useEffect(()=>{setOpen(new URLSearchParams(location.search).has("brief") ? true : undefined);},[workspaceId]);
  return <UiChipRow>
    <UiLinkButton href={manage}>{manageLabel}</UiLinkButton>
    <UiButton variant="primary" onClick={()=>setOpen(true)}>{t("create")}</UiButton>
    {open!==undefined?<Studies key={workspaceId} mode="create" brandId={brandId??undefined} brandName={brandName} timezone={timezone}
      workspaceId={workspaceId} onCreated={()=>router.push(base+"/runs")}
      present={content=>open?<Overlay open title={t("create")} kind="sheet" onOpenChange={setOpen}>
        {content}
      </Overlay>:null}/>:null}
  </UiChipRow>;
}
