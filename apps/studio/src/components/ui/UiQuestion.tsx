"use client";

import { useState } from "react";
import { useLocale } from "next-intl";
import { Overlay } from "./primitives/surfaces";
import { Button } from "./primitives/button";
import { UiIcon } from "./UiIcon";
import { UiList } from "./UiList";
import { seriesColor } from "./UiChart";

export function UiQuestionPicker({label, questions, selected, onSelect}: {
  label: string; questions: {key:string; text:string}[]; selected:string; onSelect:(key:string)=>void;
}) {
  const [open,setOpen] = useState(false);
  const text=questions.find(q=>q.key===selected)?.text;
  return <>
    <Button block variant="quiet" aria-expanded={open} aria-label={label+" · "+text}
      className="tw:min-w-0 tw:py-2"
      onClick={()=>setOpen(true)}>
      <span className="tw:line-clamp-2 tw:grow tw:min-w-0 tw:whitespace-normal tw:text-left">{text}</span><UiIcon name="chevron-down"/>
    </Button>
    <Overlay title={label} kind="drawer" open={open} onOpenChange={setOpen}>
      <UiList label={label} items={questions.map(q=>({id:q.key,title:q.text,
        trailing:q.key===selected?<UiIcon name="check"/>:null,
        onToggle:()=>{onSelect(q.key);setOpen(false);}
      }))}/>
    </Overlay>
  </>;
}

export function UiShareBar({name,count,total,definition,series=0}:{
  name:string;count:number;total:number;definition?:string;series?:number;
}) {
  const locale=useLocale();
  const ratio=total?count/total:0;
  const percent=ratio.toLocaleString(locale,{style:"percent",maximumFractionDigits:1});
  return <div className="tw:grid tw:gap-1">
    <div className="tw:flex tw:items-baseline tw:gap-2">
      <span title={definition} className="tw:grow tw:break-words">{name}</span>
      <span className="ui-secondary">{count.toLocaleString(locale)}</span>
      <strong>{percent}</strong>
    </div>
    <div className="tw:bg-secondary tw:rounded-full tw:overflow-hidden">
      <div className="tw:h-2 tw:rounded-full" style={{backgroundColor:seriesColor(series),width:Math.min(100,100*ratio)+"%"}}/>
    </div>
  </div>;
}

export function UiSeriesKey({names,series}:{names:string[];series?:number[]}) {
  return <div className="tw:flex tw:flex-wrap tw:gap-3 tw:text-ui-xs">
    {names.map((name,i)=><span key={i} className="tw:flex tw:gap-1 tw:items-center">
      <span className="tw:size-2 tw:rounded-full" style={{backgroundColor:seriesColor(series?.[i] ?? i)}}/>{name}
    </span>)}
  </div>;
}
