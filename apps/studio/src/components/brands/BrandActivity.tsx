"use client";
import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { TopicDashboard, TopicRow } from "@noisia/db/signal-topics-dashboard";
import type { SignalMentionsViewData } from "../signal-v2/SignalV2Mentions";
import { excluded } from "../ui/UiAnalytics";
import { dashboardParams, readSelection } from "../signal-v2/topic-filters";
import { signalDisplayTextV1 } from "../signal-v2/signal-display-text";
import { appBrandPath } from "@/lib/navigation/app-navigation";
import { formatStudioDate } from "@/lib/studio-date";
import { studyCard } from "@/lib/data-os/signal-study-api";
import { UiFormGrid, UiList, UiNotice, UiSection, UiSheet, UiSkeleton } from "../ui";

type Comparable = Pick<TopicRow,"key"|"name"> & {
  current: {mentions:number}; previous: {mentions:number} | null;
};

export function movingTopics(rows: readonly Comparable[]) {
  return rows.flatMap(row => row.previous && row.current.mentions !== row.previous.mentions
    ? [{...row, change:row.current.mentions - row.previous.mentions}] : [])
    .sort((a,b)=>Math.abs(b.change)-Math.abs(a.change)).slice(0,5);
}

// Reuse the same authenticated GETs as each destination. A missing module
// must not prevent opening the brief or hide the other available sections.
function useSummary<T>(url:string|null) {
  const [value, setValue] = useState<{data?:T; failed:boolean}>();
  useEffect(()=>{
    if (!url) return;
    const request = new AbortController();
    void fetch(url,{cache:"no-store", signal:request.signal})
      .then(response=>{
        if (!response.ok) throw new Error();
        return response.json();
      })
      .then(body=>{if (!request.signal.aborted) setValue({data:body,failed:false});})
      .catch(()=>{if (!request.signal.aborted) setValue({failed:true});});
    return ()=>request.abort();
  },[url]);
  return {data:value?.data, pending:!!url && !value, failed:!!url && !!value?.failed};
}

// Select the current listening map in both requests, including brands without
// a separate generation of mentions. Opening a row must keep the same scope.
export function brandMentionParams(period: {start:string;end:string}, mention?: string) {
  const params = new URLSearchParams({view:"all_conversations",conversation_segment:"all",...period});
  if (mention) params.set("mention",mention);
  else {
    params.set("limit","4");
    params.set("direction","desc");
  }
  return params;
}

type Recent = {id:string;name:string;status:string;completed_at:string|null};
export function BrandActivity({ workspace, slug, period, timeZone, published }: {
  workspace:string; slug:string; period:{start:string;end:string}|null; timeZone:string; published:boolean;
}) {
  const t = useTranslations("BrandProgress");
  const locale = useLocale(), lang = locale==="es-MX" ? "es" : "en";
  const base = "/api/data-os/signal/"+encodeURIComponent(workspace);
  const range = period && new URLSearchParams({desde:period.start,hasta:period.end});
  const {data:topics, ...topicsState} = useSummary<TopicDashboard>(period && range ? base+"/listening/map?"+dashboardParams(readSelection(range,period.end)) : null);
  const {data:mentions, ...mentionsState} = useSummary<SignalMentionsViewData>(period ? base+"/mentions?"+brandMentionParams(period) : null);
  const {data:studies, ...studiesState} = useSummary<{studies:Recent[]}>(published ? base+"/studies" : null);
  const date = (value:string|null) => value ? formatStudioDate(value,{locale,timeZone}) : undefined;
  const changes = movingTopics(topics?.groups?.filter(group=>!excluded(group)).flatMap(g=>g.topics) ?? []);
  const number = new Intl.NumberFormat(locale,{signDisplay:"always"});
  const latest = studies?.studies?.filter(row=>row.status==="completed" && row.completed_at)
    .sort((a,b)=>Date.parse(b.completed_at!)-Date.parse(a.completed_at!)).slice(0,4);
  const sections = [
    {title:t("recentMentions"), ...mentionsState, description:undefined, items:mentions?.records?.filter(row=>row.text_snippet).slice(0,4).map(row=>({
      id:row.subject_id,title:signalDisplayTextV1(row.text_snippet),
      description:[row.platform,row.author,date(row.occurred_at)].filter(Boolean).join(" · "),
      href:period ? appBrandPath(slug,"knowledge-mentions")+"?"+brandMentionParams(period,row.subject_id) : undefined,
    }))},
    {title:t("movingTopics"), ...topicsState, description:t("movementBasis"),
      items:changes.map(row=>({id:row.key,title:row.name[lang],trailing:number.format(row.change),
        href:appBrandPath(slug,"knowledge-topics")+"?"+range+"&topico="+encodeURIComponent(row.key)}))},
    {title:t("recentStudies"),...studiesState, description:undefined, items:latest?.map(row=>({
      id:row.id,title:studyCard(row).name,description:date(row.completed_at),
      href:appBrandPath(slug,"deliverables")+"?study="+encodeURIComponent(row.id),
    }))},
  ];
  if (!sections.some(section=>section.pending || section.failed || section.items?.length)) return null;
  return <UiFormGrid cards>{sections.map(({title,pending,failed,items,description})=>
    pending || failed || items?.length ? <UiSheet key={title}><UiSection title={title} description={failed ? undefined : description}>
      {failed ? <UiNotice tone="error">{t("summaryError")}</UiNotice> : pending ? <UiSkeleton label={title}/> : <UiList label={title} items={items ?? []}/>}
    </UiSection></UiSheet> : null
  )}</UiFormGrid>;
}
