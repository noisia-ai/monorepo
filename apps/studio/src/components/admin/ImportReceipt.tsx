"use client";

import {useTranslations} from "next-intl";
import {UiTag,UiChipRow} from "../ui/UiTag";
import {UiStack} from "../ui/UiSheet";

type Receipt = {
  resolved?:boolean;
  status:string; phase:string;
  progress:{records_processed:number;percent:number|null;total?:number};
  failure:{code:string}|null;
  final_counts:{record_count:number;included_count:number;excluded_count:number;duplicate_count:number}|null;
};

export function importCount(item:Receipt, locale:string) {
  if(item.failure?.code==="content_already_accepted")return "—";
  if(!item.final_counts && item.phase!=="uploading" && item.progress.total && item.progress.total>=item.progress.records_processed)
    return item.progress.records_processed.toLocaleString(locale)+" / "+item.progress.total.toLocaleString(locale);
  const n=item.final_counts?.record_count ?? item.progress.total ?? item.progress.records_processed;
  return n || item.final_counts ? n.toLocaleString(locale) : "—";
}

export function ImportStep({item,compact=false}:{item:Receipt;compact?:boolean}) {
  const t=useTranslations("AdminWorkspace.data.acquisition");
  const words=useTranslations("ImportReceipts");
  if(item.failure?.code==="content_already_accepted")return <UiTag>{t("history.alreadyImported")}</UiTag>;
  if(item.resolved)return <UiTag tone="positive">{words("resolved")}</UiTag>;
  if(item.status==="failed" || item.failure)return <UiTag tone="barrier">{t("importStates.failed")}</UiTag>;
  if(item.status==="completed")return <UiTag tone="positive">{words("done")}</UiTag>;
  const {percent,total,records_processed:count}=item.progress;
  if(item.phase==="uploading")return <UiTag>{words("sending")}{percent!=null?" · "+percent+"%":""}</UiTag>;
  return <UiTag>{compact || count==null?words("reading"):total && total>=count
    ? words("of",{count,total}) : words("read",{count})}</UiTag>;
}

export function ImportNumbers({included,duplicates,excluded,explain=false}:{
  included:number;duplicates:number;excluded:number;explain?:boolean;
}){
  const t=useTranslations("ImportReceipts");
  // Duplicate rows can also be repeats in this very file. There is no
  // evidence in this receipt that they came from a different space.
  return <UiStack gap={2}>
    <span>{[t("included",{count:included}),duplicates?t("repeated",{count:duplicates}):"",
      excluded?t("excluded",{count:excluded}):""].filter(Boolean).join(" · ")}</span>
    {explain && duplicates>0?<small>{t("why")}</small>:null}
  </UiStack>;
}

export function ImportReceipt({item}:{item:Receipt}) {
  const counts=item.final_counts;
  return <UiStack gap={2}>
    <UiChipRow><ImportStep item={item}/></UiChipRow>
    {counts && !item.failure && counts.included_count!=null ? <ImportNumbers included={counts.included_count} duplicates={counts.duplicate_count}
      excluded={counts.excluded_count} explain/> : counts && !item.failure ?
      <Received count={counts.record_count}/> : null}
  </UiStack>;
}

function Received({count}:{count:number}){
  const t=useTranslations("ImportReceipts");
  return <span>{t("summary",{files:1,records:count})}</span>;
}
