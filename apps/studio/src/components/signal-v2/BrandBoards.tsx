"use client";

import { useId, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import type { BoardView, CardView, Offer } from "@/lib/agent-tools/insights/boards";
import { StudyBoundary } from "../ui/UiStudySlide";
import { UiButton, UiMetric, UiChipRow, UiDashboardGrid, UiDisclosure, UiField, UiLinkButton, UiList,
  UiMessage, UiNotice, UiPageHeader, UiSection, UiSelectField, UiSheet, UiStack, UiStudyChart, UiTextInput } from "../ui";

type Visibility="team"|"brand";
type Board=NonNullable<BoardView["board"]>;
type Change=(input:unknown)=>Promise<string|null>;
function Title({label,value,set}:{label:string;value:string;set:(v:string)=>void}){
  const id=useId();
  return <UiField label={label} htmlFor={id}><UiTextInput id={id} value={value} maxLength={100} onChange={set}/></UiField>;
}
function VisibilityField({team,value,set}:{team:boolean;value:Visibility;set:(v:Visibility)=>void}){
  const t=useTranslations("Boards");
  return <UiStack>
    {team?<UiSelectField label={t("visibility")} value={value} onChange={v=>set(v==="team"?"team":"brand")}
      options={["team","brand"].map(value=>({value,label:t(value)}))}/>:null}
    <p>{t(value==="team"?"private":"hint")}</p>
  </UiStack>;
}
export function SaveExploration({offer}:{offer:Offer}){
  const t=useTranslations("Boards");
  const [open,show]=useState(false);
  const [title,setTitle]=useState(offer.title);
  const [key,select]=useState(offer.items[0]?.key??"new");
  const [newTitle,name]=useState("");
  const [visibility,set]=useState<Visibility>(offer.team?"team":"brand");
  const [href,saved]=useState<string|null>();
  const [busy,start]=useTransition();
  if(href)return <UiStack><UiNotice>{t("saved")}</UiNotice><UiLinkButton href={href}>{t("open")}</UiLinkButton></UiStack>;
  if(!open)return <UiButton onClick={()=>show(true)}>{t("save")}</UiButton>;
  return <UiStack>
    <Title label={t("card")} value={title} set={setTitle}/>
    {offer.items.length?<UiSelectField label={t("destination")} value={key} onChange={select}
      options={[...offer.items.map(i=>({value:i.key,label:i.title})),{value:"new",label:t("newBoard")}]}/>:null}
    {key==="new"?<>
      <Title label={t("name")} value={newTitle} set={name}/>
      <VisibilityField team={offer.team} value={visibility} set={set}/>
    </>:null}
    {href===null?<UiNotice tone="error">{t("error")}</UiNotice>:null}
    <UiChipRow>
      <UiButton variant="primary" disabled={!title.trim() || (key==="new" && !newTitle.trim())} busy={busy}
        onClick={()=>start(async()=>saved(await offer.save(key==="new"?{title,newTitle,visibility}:{title,key}).catch(()=>null)))}>{t("add")}</UiButton>
      <UiButton disabled={busy} onClick={()=>show(false)}>{t("cancel")}</UiButton>
    </UiChipRow>
  </UiStack>;
}

function Confirm({onConfirm,label}:{onConfirm:()=>void;label:string}){
  const [confirm,set]=useState(false);
  const t=useTranslations("Boards");
  return confirm?<UiChipRow><UiButton onClick={onConfirm}>{t("confirm")}</UiButton>
    <UiButton onClick={()=>set(false)}>{t("cancel")}</UiButton></UiChipRow>:<UiButton onClick={()=>set(true)}>{label}</UiButton>;
}
type Commit=(data:Record<string,unknown>)=>void;
function CardActions({card,index,count,commit}:{card:CardView;index:number;count:number;commit:Commit}){
  const t=useTranslations("Boards");
  const [title,set]=useState(card.title);
  return <UiDisclosure title={t("adjust")}><UiStack>
    <Title label={t("card")} value={title} set={set}/>
    <UiChipRow>
      <UiButton disabled={!title.trim() || title===card.title} onClick={()=>commit({op:"rename",index,title})}>{t("apply")}</UiButton>
      <UiButton disabled={!index} onClick={()=>commit({op:"move",index,delta:-1})}>{t("up")}</UiButton>
      <UiButton disabled={index+1===count} onClick={()=>commit({op:"move",index,delta:1})}>{t("down")}</UiButton>
      <UiButton onClick={()=>commit({op:"resize",index})}>{t(card.wide?"shrink":"expand")}</UiButton>
      <Confirm label={t("remove")} onConfirm={()=>commit({op:"remove",index})}/>
    </UiChipRow>
  </UiStack></UiDisclosure>;
}

export function BoardGrid({cards,label,commit,version}:{version?:number;cards:CardView[];label:string;commit?:Commit}){
  const t=useTranslations("Boards"),locale=useLocale();
  const number=(v:number)=>v.toLocaleString(locale);
  return <UiDashboardGrid label={label}>{cards.map((card,index)=>{
    const {title,value}=card;
    const chart=value?.chart;
    const kpi=chart?.type==="kpi" && value?.total!=null;
    return <div key={index} data-span={card.wide?"full":undefined}>
      <UiSheet><UiSection title={title} description={kpi?undefined:value?.period}><UiStack>
        {value?<>
          {value.total!==null && chart?.type!=="kpi"?<strong>{t("total",{total:value.total})}</strong>:null}
          {kpi?<UiMetric label={chart.title} headline={number(value.total!)} footer={value.period}/>:
            chart?<StudyBoundary content={chart}>
            <div className={chart.type==="table" || chart.type==="kpi"?undefined:"tw:h-80"}>
              <UiStudyChart chart={chart} static={chart.type==="kpi"}/>
            </div>
          </StudyBoundary>:null}
          {value.previous!==null?<p>{t("previous",{total:value.previous})}</p>:null}
          {value.rows.length?<UiDisclosure title={t("values")}>{value.rows.map((row,i)=>
            <p key={i}>{row.name} · {number(row.value)}{row.previous===undefined?"":" · "+t("previous",{total:row.previous})}</p>)}</UiDisclosure>:null}
        </>:<UiNotice>{t("unavailable")}</UiNotice>}
        {commit?<CardActions key={version} card={card} index={index} count={cards.length} commit={commit}/>:null}
      </UiStack></UiSection></UiSheet>
    </div>;
  })}</UiDashboardGrid>;
}

function BoardEditor({team,board,commit}:{team:boolean;board?:Board;commit:Commit}){
  const t=useTranslations("Boards");
  const [title,name]=useState(board?.title??"");
  const [period,choose]=useState(board?.period??30);
  const [visibility,set]=useState<Visibility>(board?.visibility??(team?"team":"brand"));
  return <UiDisclosure title={t(board?"edit":"newBoard")}><UiStack>
    <Title label={t("name")} value={title} set={name}/>
    <VisibilityField team={team} value={visibility} set={set}/>
    {board?<UiSelectField label={t("period")} value={String(period)} onChange={v=>choose(Number(v))}
      options={[7,30,90,0].map(days=>({value:String(days),label:days?t("days",{days}):t("individual")}))}/>:null}
    <UiChipRow>
      <UiButton variant="primary" disabled={!title.trim()}
        onClick={()=>commit(board?{op:"edit",title,visibility,period}:{op:"create",title,visibility})}>{t(board?"apply":"create")}</UiButton>
      {board?<Confirm label={t("delete")} onConfirm={()=>commit({op:"delete"})}/>:null}
    </UiChipRow>
  </UiStack></UiDisclosure>;
}
export function BrandBoards({state,path,listen,change,report}:{state:BoardView;path:string;listen:string;change:Change;
  report:(key:string,version:number,turn:string)=>Promise<string|null>}){
  const {board,items,canCreate,team}=state;
  const t=useTranslations("Boards"),router=useRouter();
  const [busy,start]=useTransition();
  const [failed,fail]=useState(false);
  const [reading,set]=useState<string|null>();
  const [working,read]=useTransition();
  const commit:Commit=input=>{
    if(busy || working)return;
    fail(false);
    set(undefined);
    start(async()=>{
      const url=await change(board?{...input,key:board.key,version:board.version}:input).catch(()=>null);
      if(!url)fail(true);
      else if(board && input.op!=="delete")router.refresh();
      else router.push(url);
    });
  };
  const period=(days:number)=>days?t("days",{days}):t("individual");
  const empty:ReactNode=<UiSheet><UiSection description={t("empty")}><UiLinkButton href={listen}>{t("listen")}</UiLinkButton></UiSection></UiSheet>;
  return <UiStack>
    <UiPageHeader level={1} title={t("title")} status={busy?t("busy"):undefined} secondary={board?<UiLinkButton href={path}>{t("back")}</UiLinkButton>:null}/>
    {failed?<UiNotice tone="error">{t("error")}</UiNotice>:null}

    {board?<UiPageHeader title={board.title} context={t(board.visibility)+" · "+period(board.period)}
      action={board.cards.length?<UiButton variant="primary" busy={working} disabled={busy} onClick={()=>read(async()=>{
        set(await report(board.key,board.version,crypto.randomUUID()).catch(()=>null));
      })}>{t(working?"working":"report")}</UiButton>:null}/>:null}
    {reading?<UiSheet><UiSection title={t("reading")}><UiMessage author="agent">{reading}</UiMessage></UiSection></UiSheet>:
      reading===null?<UiNotice tone="error">{t("failed")}</UiNotice>:null}
    {(board?board.editable:canCreate)?<BoardEditor key={board?.version} board={board} team={team} commit={commit}/>:null}
    {board?board.cards.length?<BoardGrid version={board.version} cards={board.cards} label={board.title} commit={board.editable?commit:undefined}/>:empty:
      items.length?<UiList label={t("title")} items={items.map(b=>({id:b.key,title:b.title,href:path+"?board="+b.key,
        description:t(b.visibility)+" · "+period(b.period)}))}/>:empty}
  </UiStack>;
}
