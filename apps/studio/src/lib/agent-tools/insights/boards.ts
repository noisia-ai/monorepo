import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { BoardSet } from "@noisia/db/analyst-boards";
import { chartTypeSchema } from "../../study-spec/chart";
import { assertClientSafe } from "../../study-spec/privacy";
import { publishedCopy } from "../client-reading";
import { visibleProse } from "../conversation-prose";
import { check } from "../contract";
import type { Scope } from "./service";
import type { Answer } from "./tools";
import { plan, request, type Plan, type RequestData } from "./plan";
import { readCut, screenFilters } from "./read";
import { answerPlot } from "./chart";

type Language="es"|"en";
const internal=/\b(?:samples?|muestras?|funnel|embudo|coverage|cobertura|kappa|(?:proces|analiz|clasific)(?:aron|amos|ó)|procesad[oa]s?|analizad[oa]s?|processed|analy[sz]ed|cost[eo]?s?|topes?|caps?|ceilings?|presupuestos?|budgets?|ids?)\b/iu;
export function safeText(s:string){
  return publishedCopy(s) && visibleProse(s) && !internal.test(s.normalize("NFKC").replace(/([a-z])([A-Z])/g,"$1 $2").replaceAll("_"," "));
}
export function publicTitle(s:string,lang:Language){
  return safeText(s)?s:lang==="es"?"Exploración":"Exploration";
}
const title=z.string().trim().min(1).max(100).refine(safeText);
export const locator=z.string().regex(/^[a-zA-Z0-9_-]{20}$/);
const visibility=z.enum(["team","brand"]);
const create={title,visibility};
export const destination=z.union([z.object({title,key:locator}).strict(),z.object({title,newTitle:title,visibility}).strict()]);
const revision={key:locator,version:z.number().int().positive()};
const index=z.number().int().nonnegative();
export const mutation=z.union([
  z.object({op:z.literal("create"),...create}).strict(),
  z.object({op:z.literal("edit"),...revision,...create,period:z.union([z.literal(0),z.literal(7),z.literal(30),z.literal(90)])}).strict(),
  z.object({op:z.literal("delete"),...revision}).strict(),
  z.object({op:z.enum(["remove","resize"]),...revision,index}).strict(),
  z.object({op:z.literal("move"),...revision,index,delta:z.union([z.literal(-1),z.literal(1)])}).strict(),
  z.object({op:z.literal("rename"),...revision,index,title}).strict()
]);

// Keep the requested shape separate from the actual rendering. For example, adding
// an explicit chart to a topics query changes which population the reader selects.
const query=plan.omit({title:true}).extend({type:chartTypeSchema});
export function definition(r:RequestData,p:Plan,a:Answer){
  check(!r.csv && (a.total!==null || a.chart || a.rows.length));
  const {screen,topic,countries,map,passing,search,sentiment,start,end,country,segment,focus,audience}=r;
  const params=plan.parse(p);
  delete params.title;
  return {plan:query.parse({...params,type:a.chart?.type??(a.total===null?"table":"kpi")}),
    filters:{screen,topic,countries,map,passing,search,sentiment,start,end,country,segment,focus,audience}};
}

export function reading(a:Answer,team:boolean){
  const {total,previous,period,rows}=a;
  check(total!==null || rows.length || a.chart);
  const source=a.chart;
  const chart=source && (team || source.type!=="funnel") ? {
    title:source.title,type:source.type,encoding:source.encoding,
    table:{base:period,columns:source.table.columns,rows:source.table.rows}
  }:undefined;
  check(chart || total!==null || rows.length);
  const value={total,previous,period,rows,chart};
  if(!team){
    assertClientSafe(value);
    for(const row of rows)check(safeText(row.name));
    if(chart){
      check(safeText(chart.title));
      for(const column of chart.table.columns)check(safeText(column.label) && safeText(column.name));
      for(const row of chart.table.rows)for(const v of Object.values(row)){
        if(v)check("l" in v?safeText(v.l) && safeText(v.k):safeText(v.text));
      }
    }
  }
  return value;
}
type Stored=NonNullable<BoardSet["board"]>["cards"][number];
export async function readCard(scope:Scope,card:Stored,period:number,language:Language){
  const base={wide:card.wide,title:publicTitle(card.title,language)};
  try{
    const {plan:saved,filters}=z.object({plan:query,filters:z.record(z.unknown())}).strict().parse(card.definition);
    const {type,...p}=saved;
    const r=request.parse({...filters,action:"ask",language,slug:scope.slug,key:randomUUID(),question:"Board"});
    check(!r.csv);
    if(period){
      r.start=new Date(Date.parse(scope.today)-(period-1)*86400000).toISOString().slice(0,10);
      r.end=scope.today;
      p.period="screen";
    }
    const team=scope.actor.userType==="noisia_internal";
    const bounds=team?undefined:{from:scope.bounds?.date_from??"",to:scope.bounds?.date_to??""};
    if(bounds)check(bounds.from && bounds.to && bounds.from<=bounds.to);
    const data=await readCut(scope.source,r,p,scope.today,bounds);
    if(!p.chart && !p.group && !p.metric && data.rows.length && data.chart?.type!==type){
      data.chart=answerPlot(data,r,screenFilters(r,p,scope.today,bounds).range,type).chart;
    }
    return {...base,value:reading(data,team)};
  }catch{return {...base,value:null};}
}
export type CardView=Awaited<ReturnType<typeof readCard>>;
export type BoardView=Omit<BoardSet,"board"> & {board?:Omit<NonNullable<BoardSet["board"]>,"cards"> & {cards:CardView[]}};
export type Offer={title:string;items:{key:string;title:string}[];team:boolean;save:(data:unknown)=>Promise<string|null>};
export function reportCards(cards:CardView[]){
  check(cards.length);
  return cards.map(({title,value})=>{
    check(value);
    const {total,previous,period,rows,chart}=value;
    return {title,total,previous,period,rows,plot:chart?.type,values:chart?.table.rows};
  });
}
