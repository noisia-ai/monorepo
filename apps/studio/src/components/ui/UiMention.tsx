"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { UiButton, UiLinkButton } from "./UiButton";
import { SignalSourceIcon } from "./SignalSourceIcon";
import { Card } from "./primitives/surfaces";
import { UiStack } from "./UiSheet";

function sourceName(href:string|null) {
  if(!href || !/^https?:\/\//iu.test(href))return "";
  try {return new URL(href).hostname.replace(/^www\./iu,"");} catch {return "";}
}

// Group only repeated visible excerpts on the same platform. Never discard records or alter totals.
export function mentionGroups<T extends {text_snippet:string;platform:string|null}>(records:T[]){
  const groups:T[][]=[];
  const matches=new Map<string,T[]>();
  for(const row of records){
    const text=row.text_snippet?.trim().replace(/\s+/gu," ") ?? "";
    const key=JSON.stringify([row.platform,text]);
    const group=matches.get(key);
    if(group)group.push(row);
    else {
      const next=[row];
      groups.push(next);
      if(text.length>=50)matches.set(key,next);
    }
  }
  return groups;
}

export function UiMention({platform,author,date,text,context,href,interactions,selection,actions}:{
  platform:string|null;author?:string|null;date:string;text:string;context?:string;href:string|null;
  interactions:number;selection?:ReactNode;actions?:ReactNode;
}){
  const t=useTranslations("SignalV2.mentions");
  const body=useRef<HTMLDivElement>(null);
  const [expanded,setExpanded]=useState(false);
  const [long,setLong]=useState(false);
  useLayoutEffect(()=>{
    const el=body.current;
    if(!el || expanded)return;
    const measure=()=>setLong(el.scrollHeight>el.clientHeight+1);
    measure();
    if(typeof ResizeObserver==="undefined")return;
    const observer=new ResizeObserver(measure);
    observer.observe(el);
    return ()=>observer.disconnect();
  },[text,expanded]);
  return <Card>
    <UiStack>
      <div data-mention-row="" className="tw:flex tw:items-center tw:gap-2 tw:min-w-0 tw:text-ui-xs">
        {platform && <SignalSourceIcon platform={platform}/>}
        <strong className="tw:truncate tw:grow" title={author?.trim() || sourceName(href) || platform || undefined}>{author?.trim() || sourceName(href) || platform || ""}</strong>
        <span className="ui-secondary">{date}</span>{actions}
      </div>
      {selection}
      {context ? <strong className="tw:min-w-0 tw:wrap-anywhere">{context}</strong> : null}
      <div ref={body} className={expanded?"tw:min-w-0 tw:wrap-anywhere":"tw:min-w-0 tw:wrap-anywhere tw:line-clamp-5 tw:md:line-clamp-6"}>
        {text.split(/(https?:\/\/[^\s<>"']+)/giu).map((part,i)=>i%2?
          <span key={i} className="tw:inline-block tw:max-w-full tw:truncate tw:align-bottom" title={part}>{part}</span>:part)}
      </div>
      <div className="tw:flex tw:flex-wrap tw:items-center tw:gap-2 tw:text-ui-xs">
        <span className="ui-secondary tw:grow">{t("interactionsCount",{n:interactions})}</span>
        {(long || expanded) && <UiButton variant="quiet" expanded={expanded} onClick={()=>setExpanded(!expanded)}>
          {t(expanded?"collapseText":"expandText")}</UiButton>}
        {href && /^https?:\/\//iu.test(href) && <UiLinkButton external variant="quiet" href={href}>
          {t("detail.openOriginal")} ↗</UiLinkButton>}
      </div>
    </UiStack>
  </Card>;
}
