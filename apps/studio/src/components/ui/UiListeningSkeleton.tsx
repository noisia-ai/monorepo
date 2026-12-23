"use client";

import { Card } from "./primitives/surfaces";
import { UiDashboardGrid } from "./UiMetric";
import { UiSkeleton } from "./UiEmpty";
import { cn } from "@/lib/utils";

type Shape = "number" | "trend" | "bars" | "matrix" | "ring";
export function UiPlotPlaceholder({shape}:{shape:Shape}) {
  return <div aria-hidden="true" className="ui-plot-placeholder" data-shape={shape}>
    {Array.from({length:shape==="matrix"?36:shape==="bars"?7:1},(_,i)=><span key={i}/>)}
  </div>;
}
export function UiMentionGallery({children}:{children:React.ReactNode}) {
  return <div className="ui-mention-gallery">{children}</div>;
}

export const topicFigures=(detail:boolean)=>cn("tw:grid tw:grid-cols-2 tw:gap-3",detail?"tw:wide:grid-cols-4":"tw:wide:grid-cols-5");
const panels=["tw:wide:col-span-7","tw:wide:col-span-5","tw:wide:col-span-12","tw:wide:col-span-12 ui-momentum"];
export function UiListeningSkeleton({section,label,detail=false}:{
  section:"monitoring"|"topics"|"mentions";label:string;detail?:boolean;
}) {
  const topics=section==="topics";
  const figures = topics ? (detail ? 4 : 5) : 6;
  return <div className="tw:grid tw:gap-4 tw:min-w-0 tw:content-start" aria-busy="true" role="status"
    data-ui-skeleton={topics?detail?"detail":"page":section}>
    <span className="tw:sr-only">{label}</span>
    {section==="mentions"?<UiMentionGallery>
      {[4,6,2,5,3,6,4,2,5].map((lines,i)=><Card key={i}><UiSkeleton lines={lines+2}/></Card>)}
    </UiMentionGallery>:<>
      <div className={topics?topicFigures(detail):"ui-figures"}>
        {Array.from({length:figures},(_,i)=>
          <Card key={i} className={cn("tw:min-h-(--ui-layout-metric)",topics&&i===4&&"tw:col-span-2 tw:wide:col-span-1")}>
            <UiSkeleton lines={1}/><UiPlotPlaceholder shape="number"/>
          </Card>)}
      </div>
      {topics?<div className={cn("tw:grid tw:gap-4",!detail&&"tw:wide:grid-cols-12")}>
        {(detail?[""]:panels).map((c,i)=>
          <Card key={i} className={cn(c,"tw:min-h-(--ui-layout-sample)")}>
            <UiSkeleton lines={1}/><UiPlotPlaceholder shape={detail||i>=2?"trend":i===0?"bars":"matrix"}/>
          </Card>)}
      </div>:<UiDashboardGrid label={label}>
        {(["trend","ring","trend","trend","bars","bars","bars"] as const).map((shape,i)=>
          <div data-span={i===0?"wide":undefined} key={i}>
            <Card><UiSkeleton lines={1}/><UiPlotPlaceholder shape={shape}/></Card>
          </div>)}
      </UiDashboardGrid>}
    </>}
  </div>;
}
