"use client";
import { isPrimaryBrandSlot } from "@/lib/data-os/workspace-acquisition-slot-view";
import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import {UiMessage} from "../ui/UiFeedback";
import { UiSheet, UiSection, UiProperties, UiProperty, UiStack, UiDisclosure } from "../ui/UiSheet";
import { Button as UiButton } from "../ui/primitives/button";
import { UiNotice, UiStep } from "../ui/UiFeedback";
import { UiSkeleton } from "../ui/UiEmpty";

export type Slot={
  slot_key?:string;page?:number;
  id:string;label:string;query:string;status:string;run:string|null;version:number;coverage:boolean|null;
  records:number|null;duplicates:number|null;delivered:string|null;partial:boolean;
  quote:{resume?:string;overlap?:boolean;from:string;until:string;mode:string;quote:string;partial:boolean}|null;
};

export function ConnectorStatus({workspace,brandName,children}:{workspace:string;brandName?:string;
  children?:(slots:Slot[],details:(s:Slot)=>React.ReactNode,prepared:boolean)=>React.ReactNode}) {
  const t=useTranslations("ConnectorStatus");
  const spaces=useTranslations("SearchSpaces");
  const locale=useLocale();
  const date=new Intl.DateTimeFormat(locale,{dateStyle:"medium",timeStyle:"short",timeZone:"UTC"});
  const [slots,setSlots]=useState<Slot[]|null>(null);
  const [prepared,setPrepared]=useState(false);
  const [refresh,setRefresh]=useState(0);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState("");
  const url="/api/data-os/signal/"+workspace+"/acquisition-plan/connectors";
  useEffect(()=>{
    const controller=new AbortController();
    let timer:ReturnType<typeof setTimeout>;
    let emptyReads=0;
    async function read() {
      try {
        const response=await fetch(url,{cache:"no-store",signal:controller.signal});
        if(!response.ok) throw new Error();
        const data=await response.json() as {slots:Slot[];prepared?:boolean};
        if(controller.signal.aborted) return;
        setSlots(data.slots);setPrepared(data.prepared===true);
        timer=setTimeout(read,(!data.slots.length && ++emptyReads<7) || data.slots.some(s=>["queued","sending","importing"].includes(s.status))?5000:60000);
      } catch {
        if(!controller.signal.aborted) {setSlots([]);setNotice("error");}
      }
    }
    const prepared=()=>setRefresh(n=>n+1);
    window.addEventListener("noisia:sources-prepared",prepared);
    void read();
    return ()=>{
      window.removeEventListener("noisia:sources-prepared",prepared);
      controller.abort();clearTimeout(timer);
    };
  },[url,refresh]);

  async function submit(slot:Slot) {
    if(!slot.quote || busy) return;
    setBusy(true);setNotice("");
    try {
      const response=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json","Idempotency-Key":crypto.randomUUID()},
        body:JSON.stringify({query:slot.id,mode:slot.quote.mode,quote:slot.quote.quote,
          resume:slot.quote.resume})});
      if(!response.ok) throw new Error();
      setRefresh(r=>r+1);
    } catch {setNotice("error");}
    finally {setBusy(false);}
  }

  const details=(s:Slot)=>(
    <UiStack>
          <UiProperties>
            <UiProperty label={t("query",{version:s.version})} action={<UiButton variant="secondary"
              onClick={()=>navigator.clipboard.writeText(s.query).then(()=>setNotice("copied"),()=>setNotice("error"))}>{t("copy")}</UiButton>}>
              <UiDisclosure title={spaces("query")}><UiMessage literal>{s.query}</UiMessage></UiDisclosure>
            </UiProperty>
            {s.status==="upload"?<UiProperty label={t("next")}>{s.coverage===false?t("project"):t("upload")}</UiProperty>:null}
            {s.delivered!==null?<UiProperty label={t("receipt")}>{t("usage",{deliveries:s.delivered})}</UiProperty>:null}
            {s.records!==null?<UiProperty label={t("records")}>{t("result",{total:s.records,duplicates:s.duplicates??0})}</UiProperty>:null}
            {s.quote?<UiProperty label={t("period")}>{date.format(new Date(s.quote.from))+" – "+date.format(new Date(s.quote.until))+" UTC"}</UiProperty>:null}
          </UiProperties>
          {s.quote?.overlap?<UiNotice>{t("overlap")}</UiNotice>:null}
          {s.partial || s.quote?.partial?<UiNotice>{t("gap")}</UiNotice>:null}
          {s.quote && s.status!=="paused_budget"?<UiButton variant="primary" disabled={busy} onClick={()=>void submit(s)}>{t(s.status==="failed"||s.status==="partial"?"retry":"start")}</UiButton>:null}
        </UiStack>
  );
  const pauses=slots?.filter(s=>s.status==="paused_budget" && s.quote?.resume).map(s=>(
    <UiStep key={s.id} state="paused" title={s.label+" · "+t("state.paused_budget")}
      action={<UiButton variant="primary" disabled={busy} onClick={()=>void submit(s)}>{t("continue")}</UiButton>}/>
  ));
  if(children)return <>{pauses}{notice?<UiNotice>{t(notice)}</UiNotice>:null}{children(slots??[],details,prepared)}</>;
  return <UiSheet>
    <UiSection title={t("title")} description={t("scope")} actions={
      <UiButton variant="secondary" disabled={busy} onClick={()=>{setNotice("");setRefresh(r=>r+1);}}>{t("refresh")}</UiButton>}>
      {notice?<UiNotice tone={notice==="error"?"error":"success"}>{t(notice)}</UiNotice>:null}
      {pauses}
      {prepared ? <UiNotice tone="success">{t("planReady")}</UiNotice> : null}
      {slots===null?<UiSkeleton/>:!slots.length?<UiNotice>{t("pending")}</UiNotice>:null}
      <UiStack>{slots?.map(s=><UiDisclosure key={s.id} title={(isPrimaryBrandSlot(s.slot_key??s.id) && brandName ? brandName : s.label)+" · "+t("state."+s.status)}>
        {details(s)}
      </UiDisclosure>)}</UiStack>
    </UiSection>
  </UiSheet>;
}
