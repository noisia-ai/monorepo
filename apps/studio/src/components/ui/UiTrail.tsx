"use client";

import { CaretLeft, CaretRight } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { Button } from "./primitives/button";
import { UiScrollArea } from "./UiScrollArea";

export function UiTrail({parents,current}:{
  parents: {title:string; open:()=>void}[]; current:string;
}) {
  return <UiScrollArea axis="x" className="tw:w-full tw:min-w-0">
    <nav aria-label={current} className="tw:flex tw:w-max tw:items-center tw:gap-1 tw:text-ui-xs tw:whitespace-nowrap tw:text-muted-foreground">
      {parents.map(({title,open},i)=><span key={i} className="tw:flex tw:items-center tw:gap-1">
        <Button variant="quiet" onClick={open}><span className="tw:text-ui-xs">{title}</span></Button>
        <CaretRight aria-hidden/>
      </span>)}
      <span aria-current="page" className="tw:font-bold tw:text-foreground tw:pr-2">{current}</span>
    </nav>
  </UiScrollArea>;
}

export function UiPageRange({offset,count,total,previous,next,busy}:{
  offset:number;count:number;total:number;previous?:()=>void;next?:()=>void;busy?:boolean;
}) {
  const t=useTranslations("TopicsV4");
  return <div className="tw:flex tw:items-center tw:justify-between tw:min-h-touch tw:text-ui-sm">
    <Button variant="quiet" disabled={busy||!previous} aria-label={t("previousPage")} onClick={previous}><CaretLeft/></Button>
    <span aria-live="polite">{t("range",{first:count?offset+1:0,last:offset+count,n:total})}</span>
    <Button variant="quiet" disabled={busy||!next} aria-label={t("next")} onClick={next}><CaretRight/></Button>
  </div>;
}
