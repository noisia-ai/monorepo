import {answerPlot,plot,topicPlot} from "./chart";
import type {Dataset} from "../../study-spec/dataset";
import type {DataToolName} from "../../study-spec/tools";
import { digest } from "../contract";
import { z } from "zod";
import type { TopicDashboard, DashboardQuery } from "@noisia/db/signal-topics-dashboard";
import type { MonitoringQuery, MonitoringRow } from "@noisia/db/agent-monitoring-query";
import type { SignalWorkspaceOverviewV1 } from "@noisia/query-engine";
import type { NativeSignalMentionsViewData } from "@/lib/data-os/signal-workspace-mentions-native";
import { appBrandPath } from "../../navigation/app-navigation";
import { interval, preceding, fold, type Plan, type RequestData } from "./plan";
import type { Answer } from "./tools";

type TopicFilters=Pick<DashboardQuery,"range"|"compare"|"countries"|"networks"|"preview"|"sort"|"previewGrowth"|"language"|"author"|"passing">;
export type Sources={
  timezone:string;
  study?:(tool:DataToolName,input:unknown,language:"es"|"en")=>Promise<Dataset>;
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
type Calendar = {from:string;to:string};
function intersection(range:Calendar,bounds?:Calendar) {
  if(!bounds)return range;
  const from=range.from<bounds.from ? bounds.from : range.from;
  const to=range.to>bounds.to ? bounds.to : range.to;
  return from<=to ? {from,to} : null;
}
export function screenFilters(r:RequestData,p:Plan,today:string,bounds?:Calendar) {
  const requested=interval(p,r,today);
  const visible=intersection(requested.range,bounds);
  const range=visible ?? requested.range;
  const prior=preceding(range);
  const compare=visible && (!bounds || prior.from>=bounds.from) ? prior : null;
  const dataThrough=bounds && requested.range.from>bounds.to ? bounds.to : undefined;
  const country=p.country||r.country||r.countries?.[0]||"";
  const params=new URLSearchParams({start:range.from,end:range.to,conversation_segment:r.segment});
  if(country)params.set("country",country);
  if(r.focus && r.focus!=="default")params.set("focus",r.focus);
  for(const n of r.audience?.networks??[])params.append("network",n);
  if(r.audience?.language)params.set("language",r.audience.language);
  if(r.audience?.author)params.set("author",r.audience.author);
  return {range,compare,params,country,empty:!visible,dataThrough};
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

export async function readCut(source:Sources,r:RequestData,p:Plan,today:string,bounds?:Calendar):Promise<Answer>{
  const filters=screenFilters(r,p,today,bounds);
  const result=await readScreen(source,r,p,filters);
  if(result.chart || result.suggestion || result.kind==="unavailable" || !result.rows.length)return result;
  return {...result,...answerPlot(result,r,filters.range,p.chart)};
}

async function readScreen(source:Sources,r:RequestData,p:Plan,filters:ReturnType<typeof screenFilters>):Promise<Answer>{
  const {range,compare,params,country}=filters;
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
  // A requested day after the last mention is empty. Never substitute
  // another day's numbers or send an inverted range to a reader.
  if(filters.empty)return {...base,kind:"summary",total:0,dataThrough:filters.dataThrough,href:appBrandPath(r.slug,"knowledge")};
  const onMap=r.screen==="topics" || r.map;
  const countries=p.country?[p.country]:r.countries??(country?[country]:[]);
  if(p.metric || p.group){
    // A study reader cannot silently broaden a cut it cannot express.
    const networks=p.network?[p.network]:params.getAll("network");
    if(!source.study || countries.length>1 || country==="none" || networks.length>1 || r.audience?.author ||
      r.topic || r.search || r.sentiment || r.segment!=="conversation" || r.focus==="other_sense" || r.focus==="undetermined")return base;
    const filters={periodo:range,...(country?{pais:country}:{}),...(networks.length?{red:networks[0]}:{}),
      ...(r.audience?.language?{idioma:r.audience.language}:{}),
      ...(r.passing || r.focus==="all"?{foco:"todo"}:r.focus==="passing"?{foco:"de_paso"}:{})};
    const metric=p.metric??"volume";
    const reader={engagement:"engagement.resumen",sentiment:"sentimiento.resumen",reviews:"resenas.buscar",volume:"corpus.total"} as const;
    const group=p.group??(metric==="reviews"?"mes":"red");
    if(metric==="reviews" && group!=="mes")return base;
    const data=await source.study(reader[metric],{...filters,...(metric==="reviews"?{vista:"mes"}:{agrupar_por:group})},r.language);
    return {...base,kind:"metric",...plot(data,p.chart??(group==="mes"?"line":"table"),r)};
  }
  if(!onMap && countries.length>1)return base;
  if((r.search || r.sentiment) && !["summary","mentions"].includes(p.intent))return base;
  if(!r.map && (p.intent==="mentions" || (p.intent==="summary" && r.screen==="mentions"))){
    if(countries.length>1 || r.passing)return base;
    const mentions=mentionParams(params);
    if(r.topic)mentions.set("topic",r.topic);
    if(r.search)mentions.set("q",r.search);
    if(r.sentiment)mentions.set("sentiment",r.sentiment);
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
    return {...base,kind:"mentions",total,subject:p.term||r.search||"",
      rows:[{name:p.term||p.network||base.period,value:total}],
      examples:page.records.filter(row=>row.text_snippet).slice(0,3).map(row=>({
        network:row.platform??"",date:day(row.occurred_at),text:text(row.text_snippet!)
      }))};
  }
  if(p.intent==="weekday"){
    if(r.topic || r.passing || !source.weekdays || params.has("network") || params.has("author") || params.has("language") || country || params.has("focus") || r.segment!=="conversation" || p.network)return base;
    const rows=await source.weekdays({metrica:"menciones",dimensiones:["dia_semana"],
      periodo:{desde:range.from,hasta:range.to},filtros:{},limite:7});
    return {...base,kind:"weekday",total:rows.reduce((n,row)=>n+row.valor,0),
      rows:rows.map(row=>({name:row.grupo[0]!,value:row.valor}))};
  }
  if(!onMap && !r.topic && (p.intent==="summary" || p.intent==="change")){
    if(p.network)params.set("network",p.network);
    const current=await source.overview(params);
    if(!current?.is_current)return base;
    const rows=current.series.map(point=>({name:point.date,value:point.mention_count}));
    if(p.intent==="summary"){
      const before=new URLSearchParams(params);
      if(compare){before.set("start",compare.from);before.set("end",compare.to);}
      const prior=compare && p.period==="weekComparison"?await source.overview(before):null;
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
  const query:TopicFilters={range,compare,countries,passing:r.passing,networks:params.getAll("network"),
    language:r.audience?.language,author:r.audience?.author,
    preview:r.topic??labels??"first",previewGrowth:!position && !r.topic,sort:"engagement"};
  const link=new URLSearchParams({desde:range.from,hasta:range.to});
  if(query.compare){link.set("comparar","custom");link.set("inicioRef",query.compare.from);link.set("finRef",query.compare.to);}
  for(const c of countries)link.append("pais",c);
  if(r.passing)link.set("paso","1");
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
  const selected=r.topic?topics.find(t=>t.key===r.topic):undefined;
  if(r.topic && !selected)return base;
  if(selected){
    link.set("topico",selected.key);
    const examples=map.preview?.topic.key===selected.key?map.preview.mentions:[];
    return {...base,kind:"topic",total:selected.current.mentions,previous:compare?selected.previous?.mentions??null:null,
      subject:selected.name[r.language],exampleTopic:selected.name[r.language],href:appBrandPath(r.slug,"knowledge-topics")+"?"+link,
      rows:[{name:selected.name[r.language],value:selected.current.mentions}],
      ...(p.chart && p.chart!=="kpi"?topicPlot([selected],r,range,p.chart):{}),
      examples:examples.slice(0,3).map(x=>({network:x.platform,date:day(x.published),text:text(x.text)}))};
  }
  if(!position && (p.chart || onMap && p.intent==="summary")){
    return {...base,kind:"topic",subject:r.language==="es"?"Tópicos":"Topics",total:map.current.mentions,previous:compare?map.previous?.mentions??null:null,
      rows:[{name:base.period,value:map.current.mentions}],...(p.chart && p.chart!=="kpi"?topicPlot(topics,r,range,p.chart):{})};
  }
  if(position){
    const rows=[];
    for(const item of position){
      const support=topics.find(t=>t.key===item.support),opposition=topics.find(t=>t.key===item.opposition);
      if(!support||!opposition)return base;
      for(const t of [support,opposition])rows.push({name:item.label+" · "+t.name[r.language],value:t.current.mentions});
    }
    base.rows=rows;
  }else{
    const growth=topics.filter(t=>compare && t.previous && t.current.mentions>t.previous.mentions)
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
  return {...base,kind:"topics",total:map.current.mentions,previous:compare?map.previous?.mentions??null:null};
}
