import {chartTypeSchema} from "../../study-spec/chart";
import {uploadLimit} from "../file-limits";
import { z } from "zod";
import { COUNTRY_CATALOG } from "../../country-catalog";

export const question = z.string().trim().min(2).max(500);
const period = z.enum(["screen","month","yesterday","week","twoWeeks","weekComparison"]);
const intent = z.enum(["summary","change","topics","mentions","position","report","weekday","clarify"]);
const networks = ["tiktok","instagram","facebook","youtube","twitter","reddit","linkedin"] as const;
export const readingPlan = z.object({
  intent, period, country:z.string().regex(/^([A-Z]{2})?$/u),
  network:z.enum(["", ...networks]), term:z.string().trim().max(80).regex(/^[\p{L}\p{M}\d '-]*$/u)
}).strict();
export const plan = readingPlan.extend({
  title:z.string().trim().min(1).max(100).optional().describe("Título breve de la exploración, sin cifras ni identificadores."),
  chart: chartTypeSchema.optional().describe("Use the requested chart type. Omit when no chart was requested."),
  metric: z.enum(["engagement","sentiment","reviews","volume"]).optional().describe("Additional study reader for an explicit request."),
  group: z.enum(["mes","red","pais","semana"]).optional().describe("Group the reading by month, network, country or week.")
});
export type Plan = z.infer<typeof plan>;
export const request = z.object({
  screen:z.enum(["overview","topics","mentions","studies"]).optional(),
  topic:z.string().regex(/^t[a-f0-9]{32}$/).optional(),
  countries:z.array(z.string().regex(/^[A-Z]{2,3}$/)).max(60).optional(),
  map:z.boolean().optional(),
  passing:z.boolean().optional(),
  search:z.string().trim().max(300).optional(),
  sentiment:z.enum(["negative","positive","neutral","unclassified"]).optional(),
  csv:z.string().min(1).max(uploadLimit).optional(),
  slug:z.string().trim().min(1).max(150), key:z.string().uuid(), question,
  language:z.enum(["es","en"]), start:z.string().date(), end:z.string().date(),
  country:z.string().regex(/^(?:[A-Z]{2,3}|none)?$/u),
  segment:z.enum(["conversation","advertising","hashtags","all"]),
  focus:z.enum(["default","","about","other_sense","passing","undetermined","all"]),
  audience:z.object({
    networks:z.array(z.string().trim().min(1).max(100).regex(/^[^\0]+$/u)).max(60),
    language:z.string().regex(/^(?:[A-Za-z][A-Za-z0-9_-]{0,11})?$/u),
    author:z.string().trim().max(120).regex(/^[^\0]*$/u)
  }).strict().optional(),
  action:z.enum(["ask","continue"])
}).strict().refine(r=>r.start<=r.end && Date.parse(r.end)-Date.parse(r.start)<=1096*86400000);
export type RequestData = z.infer<typeof request>;
const move=(day:string,n:number)=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10);
export function preceding({from,to}:{from:string;to:string}){
  const size=1+(Date.parse(to)-Date.parse(from))/86400000;
  return {from:move(from,-size),to:move(from,-1)};
}
export function interval(p:Plan, r:RequestData, today:string) {
  const to=p.period==="screen"?r.end:p.period==="yesterday"?move(today,-1):today;
  const from=p.period==="screen"?r.start:p.period==="month"?today.slice(0,8)+"01":
    p.period==="yesterday"?to:move(to,p.period==="twoWeeks"?-13:-6);
  return {range:{from,to},compare:preceding({from,to})};
}

export const fold=(s:string)=>s.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase();
const names=new Intl.DisplayNames(["es"],{type:"region"});
const countries = COUNTRY_CATALOG.flatMap(({code,name})=>[name,names.of(code)??name]
  .map(label=>({code,label:fold(label)}))).sort((a,b)=>b.label.length-a.label.length);
export function localPlan(text:string):Plan {
  const q=fold(text).replace(/[¿?.,!]/gu," ").trim();
  const network=networks.find(n=>q.includes(n))??"";
  const country=countries.find(c=>(" "+q+" ").includes(" "+c.label+" "))?.code??"";
  const period=/ayer|yesterday/u.test(q)?"yesterday":/este mes|this month/u.test(q)?"month":
    /dos semanas|two weeks|14 dias|14 days/u.test(q)?
      (/compar|versus|vs\b|semana a semana|week over week/u.test(q)?"weekComparison":"twoWeeks"):/semana|week/u.test(q)?"week":"screen";
  const term=text.match(/["“]([^"”]{1,80})["”]/u)?.[1]??
    text.match(/(?:dicen (?:de|sobre)|about|busca|search for|menciones de)\s+(.+?)(?:\s+(?:en|in|on|este|this|ayer|yesterday)\s|[?.!]|$)/iu)?.[1]??
    text.match(/\b(precios?|prices?|pricing)\b/iu)?.[1]??"";
  const intent=/\b(sql|prompt|procesad\w*|processed|muestra|sample|costo|cost|analizad\w*|intern\w*)\b/u.test(q)?"clarify":
    /postura|stance|apoyo|oposicion/u.test(q)?"position":
    /informe|report|estudio|study/u.test(q)?"report":
    /dia de la semana|weekday/u.test(q)?"weekday":
    /topico|temas|topics/u.test(q)?"topics":
    /cambio|change|creci|grew/u.test(q)?"change":
    term || network || /ejemplo|example|conversaciones|evidence/u.test(q)?"mentions":
    /mencion|mention|volumen|volume|total|cuantas|how many|dos semanas|two weeks/u.test(q)?"summary":"clarify";
  return plan.parse({intent,network,country,period,term:intent==="mentions"?term:""});
}
