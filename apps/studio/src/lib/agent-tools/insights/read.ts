import { digest } from "../contract";
import { z } from "zod";
import type { TopicDashboard, DashboardQuery } from "@noisia/db/signal-topics-dashboard";
import type { MonitoringQuery, MonitoringRow } from "@noisia/db/agent-monitoring-query";
import type { SignalWorkspaceOverviewV1 } from "@noisia/query-engine";
import type { NativeSignalMentionsViewData } from "@/lib/data-os/signal-workspace-mentions-native";
import { appBrandPath } from "@/lib/navigation/app-navigation";
import { interval, fold, type Plan, type RequestData } from "./plan";
import type { Answer } from "./tools";

type TopicFilters=Pick<DashboardQuery,"range"|"compare"|"countries"|"networks"|"preview"|"sort"|"previewGrowth"|"language"|"author">;
export type Sources={
  timezone:string;
  overview:(p:URLSearchParams)=>Promise<Pick<SignalWorkspaceOverviewV1,"denominator"|"series"|"monitoring"|"is_current">|null>;
  topics:(q:TopicFilters)=>Promise<TopicDashboard>;
  mentions:(p:URLSearchParams)=>Promise<Pick<NativeSignalMentionsViewData,"total_count"|"records"|"native">|null>;
  weekdays?:(q:MonitoringQuery)=>Promise<MonitoringRow[]>;
  position?:unknown;
  published:()=>Promise<Array<{title:string;status:string;published_at:string|null;artifacts:{title:string|null;summary:string|null}[]}>>;
};
const handle=z.string().regex(/^t[a-f0-9]{32}$/u);
const pair=z.object({label:z.string().min(1).max(64),support:handle,opposition:handle}).strict();
const mapping=z.tuple([pair,pair]).refine(items=>new Set(items.flatMap(x=>[x.support,x.opposition])).size===4);
const day=(s:string)=>s.slice(0,10);
function text(s:string) {
  return s.replace(/\s+/gu," ").trim().slice(0,320);
}
export function screenFilters(r:RequestData,p:Plan,today:string) {
  const {range,compare}=interval(p,r,today);
  const country=p.country||r.country;
  const params=new URLSearchParams({start:range.from,end:range.to,conversation_segment:r.segment});
  if(country)params.set("country",country);
  if(r.focus && r.focus!=="default")params.set("focus",r.focus);
  for(const n of r.audience?.networks??[])params.append("network",n);
  if(r.audience?.language)params.set("language",r.audience.language);
  if(r.audience?.author)params.set("author",r.audience.author);
  return {range,compare,params,country};
}

function mentionParams(params:URLSearchParams){
  const result=new URLSearchParams(params);
  result.delete("network");
  for(const n of params.getAll("network"))result.append("platform",n);
  return result;
}

// This reference is not a capability. Rebuild the public list for the
// authenticated workspace on every navigation, including after withdrawal.
export function chapters(rows:Awaited<ReturnType<Sources["published"]>>){
  return rows.filter(row=>row.status==="published" && row.published_at).map(row=>{
    const chapter=row.artifacts.find(a=>a.summary?.trim());
    if(!chapter?.summary)return null;
    const data={report:row.title,title:chapter.title??"",summary:chapter.summary};
    return {...data,reference:digest([row.published_at,data])};
  });
}

export async function readCut(source:Sources,r:RequestData,p:Plan,today:string):Promise<Answer>{
  const {range,compare,params,country}=screenFilters(r,p,today);
  const base:Answer={kind:"unavailable",total:null,previous:null,period:range.from+" – "+range.to,
    timezone:source.timezone,subject:"",exampleTopic:"",rows:[],examples:[],href:appBrandPath(r.slug,"knowledge")+"?"+params};
  if(p.intent==="clarify")return {...base,kind:"clarify"};
  if(p.intent==="report"){
    const visible=chapters(await source.published());
    const chapter=visible[/anterior|previous|prior/u.test(fold(r.question))?1:0];
    const destination=appBrandPath(r.slug,"deliverables");
    if(!chapter)return {...base,href:destination,period:""};
    return {...base,kind:"report",href:destination+"?chapter="+chapter.reference,period:"",
      subject:text(chapter.report+" · "+chapter.title+" — "+chapter.summary)};
  }
  if(p.intent==="mentions"){
    const mentions=mentionParams(params);
    if(p.term)mentions.set("q",p.term);
    if(p.network){
      const lookup=new URLSearchParams(mentions);
      lookup.set("limit","1");
      const list=await source.mentions(lookup);
      const network=list?.native.available_platforms?.find(item=>fold(item)===p.network);
      if(!network)return base;
      mentions.set("platform",network);
    }
    base.href=appBrandPath(r.slug,"knowledge-mentions")+"?"+mentions;
    const page=await source.mentions(mentions);
    if(!page)return base;
    const total=page.total_count;
    return {...base,kind:"mentions",total,subject:p.term,
      rows:[{name:p.term||p.network||base.period,value:total}],
      examples:page.records.filter(row=>row.text_snippet).slice(0,3).map(row=>({
        network:row.platform??"",date:day(row.occurred_at),text:text(row.text_snippet!)
      }))};
  }
  if(p.intent==="weekday"){
    if(!source.weekdays || params.has("network") || params.has("author") || params.has("language") || country || params.has("focus") || r.segment!=="conversation" || p.network)return base;
    const rows=await source.weekdays({metrica:"menciones",dimensiones:["dia_semana"],
      periodo:{desde:range.from,hasta:range.to},filtros:{},limite:7});
    return {...base,kind:"weekday",total:rows.reduce((n,row)=>n+row.valor,0),
      rows:rows.map(row=>({name:row.grupo[0]!,value:row.valor}))};
  }
  if(p.intent==="summary" || p.intent==="change"){
    if(p.network)return base;
    const current=await source.overview(params);
    if(!current?.is_current)return base;
    const rows=current.series.map(point=>({name:point.date,value:point.mention_count}));
    if(p.intent==="summary"){
      const before=new URLSearchParams(params);
      before.set("start",compare.from);before.set("end",compare.to);
      const prior=p.period==="weekComparison"?await source.overview(before):null;
      const evidence=await source.mentions(mentionParams(params));
      return {...base,kind:"summary",rows,total:current.denominator,previous:prior?.is_current?prior.denominator:null,
        examples:(evidence?.records??[]).filter(x=>x.text_snippet).slice(0,3)
          .map(x=>({network:x.platform??"",date:day(x.occurred_at),text:text(x.text_snippet!)}))};
    }
    base.total=current.denominator;
    base.rows=rows;
  }
  // Map and Panorama have different populations. Never add topic memberships into the population.
  if(country==="none" || params.has("focus") || r.segment!=="conversation")return base;
  // Only governed labels can supply a stance count, a link or an excerpt.
  const position=p.intent==="position"?mapping.safeParse(source.position).data:undefined;
  if(p.intent==="position" && !position)return base;
  const labels=position?.flatMap(item=>[item.support,item.opposition]);
  const query:TopicFilters={range,compare,countries:country?[country]:[],networks:params.getAll("network"),
    language:r.audience?.language,author:r.audience?.author,
    preview:labels??"first",previewGrowth:!position,sort:"engagement"};
  const link=new URLSearchParams({desde:range.from,hasta:range.to,comparar:"custom",inicioRef:compare.from,finRef:compare.to});
  if(country)link.set("pais",country);
  for(const n of query.networks??[])link.append("red",n);
  if(query.language)link.set("idioma",query.language);
  if(query.author)link.set("autor",query.author);
  if(p.network){
    const {options}=await source.topics({...query,preview:undefined});
    const network=options.networks.find(n=>fold(n)===p.network);
    if(!network)return base;
    query.networks=[network];link.set("red",network);
  }
  const map=await source.topics(query);
  const topics=map.groups.flatMap(g=>g.topics);
  base.href=appBrandPath(r.slug,"knowledge-topics")+"?"+link;
  if(!map.last)return base;
  if(position){
    const rows=[];
    for(const item of position){
      const support=topics.find(t=>t.key===item.support),opposition=topics.find(t=>t.key===item.opposition);
      if(!support||!opposition)return base;
      for(const t of [support,opposition])rows.push({name:item.label+" · "+t.name[r.language],value:t.current.mentions});
    }
    base.rows=rows;
  }else{
    const growth=topics.filter(t=>t.previous && t.current.mentions>t.previous.mentions)
      .sort((a,b)=>(b.current.mentions-b.previous!.mentions)-(a.current.mentions-a.previous!.mentions));
    base.subject=growth[0]?.name[r.language]??"";
    if(p.intent==="topics")base.rows=growth.slice(0,6).map(t=>({
      name:t.name[r.language],value:t.current.mentions,previous:t.previous!.mentions
    }));
  }
  const preview=map.preview;
  const topicLink=()=>appBrandPath(r.slug,"knowledge-topics")+"?"+link;
  if(preview && (!labels || labels.includes(preview.topic.key))){
    base.exampleTopic=preview.topic.name[r.language];
    link.set("topico",preview.topic.key);
    base.href=topicLink();
    base.examples=preview.mentions.slice(0,3).map(x=>({network:x.platform,date:day(x.published),text:text(x.text)}));
  }
  // Stance compares four labels, not the current and previous map populations.
  if(position)return {...base,kind:"position"};
  if(p.intent==="change")return {...base,kind:"change",evidenceHref:base.href,
    href:appBrandPath(r.slug,"knowledge")+"?"+params};
  return {...base,kind:"topics",total:map.current.mentions,previous:map.previous?.mentions??null};
}
