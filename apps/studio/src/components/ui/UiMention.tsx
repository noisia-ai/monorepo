"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { UiButton } from "./UiButton";
import { SignalSourceIcon } from "./SignalSourceIcon";
import { Card } from "./primitives/surfaces";
import { UiStack } from "./UiSheet";

export function UiMention({platform,author,date,text,href,interactions,selection,actions}:{
  platform:string|null;author?:string|null;date:string;text:string;href:string|null;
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
        <strong className="tw:truncate tw:grow">{author?.trim() || t("card.mention")}</strong>
        <span className="ui-secondary">{date}</span>{actions}
      </div>
      {selection}
      <div ref={body} className={expanded?"tw:break-words":"tw:break-words tw:line-clamp-5 tw:md:line-clamp-6"}>
        {text.split(/(https?:\/\/[^\s<>"']+)/giu).map((part,i)=>i%2?
          <span key={i} className="tw:inline-block tw:max-w-full tw:truncate tw:align-bottom" title={part}>{part}</span>:part)}
      </div>
      {(long || expanded) && <UiButton variant="quiet" expanded={expanded} onClick={()=>setExpanded(!expanded)}>
        {t(expanded?"collapseText":"expandText")}</UiButton>}
      <div className="tw:flex tw:flex-wrap tw:items-center tw:justify-between tw:gap-2 tw:text-ui-xs">
        <span className="ui-secondary">{t("interactionsCount",{n:interactions})}</span>
        {href && /^https?:\/\//iu.test(href) && <a href={href} target="_blank" rel="noopener noreferrer"
          className="tw:inline-flex tw:items-center tw:min-h-touch tw:text-foreground">{t("detail.openOriginal")} ↗</a>}
      </div>
    </UiStack>
  </Card>;
}
