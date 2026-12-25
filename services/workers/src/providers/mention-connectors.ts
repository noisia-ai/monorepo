import { createHash } from "node:crypto";
import { z } from "zod";
import type { ConnectorInput, ConnectorMention, ConnectorAdapter, ConnectorPage } from "@noisia/db";

const id=z.union([z.string().trim().min(1).max(300),z.number().int().positive().safe().transform(String)]);
const timestamp=z.string().datetime({offset:true}).refine(x=>Number.isFinite(Date.parse(x)));
const text=z.string().max(100_000).refine(x=>!x.includes("\0"));
const label=z.string().trim().min(1).max(120);
const url=z.string().url().max(2048).regex(/^https?:\/\//i);
const cursor=z.string().min(1).max(4096).nullish();
const metric=z.number().int().nonnegative().safe().nullish();
const listenRow=z.object({
  id,deprecatedV1Fields:z.object({id:id.nullish()}).nullish(),
  content:z.object({text:text.nullish(),title:text.nullish()}),
  source:z.object({type:label,mentionUrl:url.nullish()}),type:label,
  publishedAt:timestamp,collectedAt:timestamp,language:label.nullish(),country:label.nullish(),
  sentiment:label.nullish(),threadId:id.nullish()
});
const listenFilters=z.object({
  language:z.array(label).min(1).optional(),country:z.array(label).min(1).optional(),
  source:z.object({type:z.array(label).min(1)}).strict().optional(),type:z.array(label).min(1).optional()
}).strict();
const listenPage=z.object({data:z.array(listenRow).max(50),cursor});
const mediaPage=z.object({items:z.array(z.object({
  id,owner:id,taken_at:z.number().int().positive().max(253402300799),caption:text.nullish(),
  permalink:url.nullish(),like_count:metric,comment_count:metric
})).max(50),end_cursor:cursor});
const maxBytes=8*1024*1024;
type Request = {url:URL;init:RequestInit};
type Send = (request:Request)=>Promise<Response>;
export type CaptureFailureCode = "download" | "size" | "format" | "timeout" | "storage";
export class ProviderFailure extends Error {
  constructor(readonly kind:"service"|"exhausted"|"rejected"|"rate"|"uncertain"|"server"|"missing_run", readonly resumeAt?:number, readonly microUsd?:string,
    readonly code?:CaptureFailureCode, readonly terminal=false) {super(kind);}
}

async function read(response:Response) {
  if (response.status>=500 && response.status<600) throw new ProviderFailure("server");
  if (response.status===429) {
    const reset=Number(response.headers.get("x-rate-limit-reset"))*1000;
    const delay=response.headers.get("retry-after");
    const retry=delay && !/^\d+$/.test(delay)?Date.parse(delay):Date.now()+Number(delay)*1000;
    const until=Math.max(reset||0,retry||0);
    throw new ProviderFailure("rate",until>Date.now()?until:undefined);
  }
  if ([400,401,403,404,422].includes(response.status)) throw new ProviderFailure("rejected");
  if (response.status!==200 || response.redirected || !response.body) throw new ProviderFailure("uncertain");
  const reader=response.body.getReader();
  const decoder=new TextDecoder("utf-8",{fatal:true});
  let body="", bytes=0;
  try {
    for (;;) {
      const {value,done}=await reader.read();
      if (done) break;
      bytes+=value.byteLength;
      if (bytes>maxBytes) throw new ProviderFailure("uncertain");
      body+=decoder.decode(value,{stream:true});
    }
    return {json:JSON.parse(body+decoder.decode()) as unknown,bytes};
  } finally {await reader.cancel().catch(()=>undefined);}
}

function lql(query:string, max:number) {
  return query.trim().length>0 && query.length<=max && !/\bNEAR\b|[?:\0]|[^\s()]+\*[^\s()]|\*(?=\*)/iu.test(query)
    && query.split(/[\s()]+/u).every(term=>!term.includes("*") || /^[\p{L}\d]{4,}\*$/u.test(term));
}
const within=(value:string,from:string,until:string)=>Date.parse(value)>=Date.parse(from) && Date.parse(value)<Date.parse(until);
const network:Send=({url,init})=>fetch(url,init);
const listenOrigin="https://sentione.com/api/public/v2";
export function listenConnector(key:string, send:Send=network):ConnectorAdapter {
  const fingerprint=createHash("sha256").update(key).digest("hex");
  const supports=(i:ConnectorInput)=>Boolean(key) && i.fingerprint===fingerprint && /^\d+$/.test(i.project)
    && i.format==="sentione-listen-v2" && i.syntax==="lql-v2" && i.provider==="sentione"
    && lql(i.query,500) && listenFilters.safeParse(i.filters).success && (i.enterprise || i.axis==="publishedAt");
  return {provider:"sentione",format:"sentione-listen-v2",syntax:"lql-v2",adapter:"listen-search-v2",
    parallel:2,maxRows:50,maxBytes,count:false,days:7,supports,
    async fetch(i) {
      const anchor=i.windowAnchor?Date.parse(i.windowAnchor):Date.now();
      if (!supports(i) || !Number.isFinite(anchor) || !(Date.parse(i.until)<=anchor)
          || (!i.enterprise && !(Date.parse(i.from)>=anchor-7*86_400_000))) throw new ProviderFailure("rejected");
      const endpoint=new URL(listenOrigin+"/projects/"+i.project+"/mentions/"+(i.enterprise?"":"recent/")+"search");
      if (i.cursor) endpoint.searchParams.set("cursor",i.cursor);
      const filters={...listenFilters.parse(i.filters),content:{query:i.query},
        publishedAt:{from:i.publishedFrom,to:i.publishedUntil},[i.axis]:{from:i.from,to:i.until}};
      const {json,bytes}=await read(await send({url:endpoint,init:{
        method:"POST",redirect:"error",signal:AbortSignal.timeout(30_000),
        headers:{"X-API-KEY":key,"Content-Type":"application/json"},
        body:JSON.stringify({filters,sortType:i.axis==="publishedAt"?"PublishedAtAscending":"CollectedAtAscending"})
      }}));
      const page=listenPage.parse(json);
      const rows:ConnectorMention[]=page.data.filter(x=>within(x[i.axis],i.from,i.until)
        && within(x.publishedAt,i.publishedFrom,i.publishedUntil)).map(x=>({
        id:x.id,alias:x.deprecatedV1Fields?.id??undefined,platform:x.source.type,type:x.type,
        published:x.publishedAt,collected:x.collectedAt,text:x.content.text??"",title:x.content.title??undefined,
        url:x.source.mentionUrl??undefined,language:x.language??undefined,country:x.country??undefined,
        sentiment:x.sentiment??undefined,thread:x.threadId??undefined
      }));
      return {rows,delivered:page.data.length,cursor:page.cursor??null,bytes};
    }};
}

// Only the approved subscription adapter may supply the operation path and decoder.
// No default path, key lookup or live registration until its wire contract is verified.
export function instagramConnector(key:string, operation:{path:string;send:Send}):ConnectorAdapter {
  if (!/^\/[a-zA-Z0-9_/-]+$/.test(operation.path) || operation.path.includes("//")) throw new Error("invalid_operation");
  const fingerprint=createHash("sha256").update(key).digest("hex");
  const supports=(i:ConnectorInput)=>Boolean(key) && i.fingerprint===fingerprint && i.provider==="rapidapi"
    && i.format==="instagram-user-media-v2" && i.syntax==="profile-v1" && /^[1-9]\d{0,30}$/.test(i.project)
    && i.query===i.project && Object.keys(i.filters).length===0 && i.axis==="publishedAt";
  return {provider:"rapidapi",format:"instagram-user-media-v2",syntax:"profile-v1",adapter:"instagram-user-media-v2",
    parallel:1,maxRows:50,maxBytes,count:false,days:null,supports,
    async fetch(i):Promise<ConnectorPage> {
      if (!supports(i)) throw new ProviderFailure("rejected");
      const host="instagram-looter2.p.rapidapi.com";
      const endpoint=new URL("https://"+host+operation.path);
      endpoint.searchParams.set("id",i.project);
      endpoint.searchParams.set("count","50");
      if(i.cursor) endpoint.searchParams.set("end_cursor",i.cursor);
      const {json,bytes}=await read(await operation.send({url:endpoint,init:{method:"GET",redirect:"error",
        headers:{"X-RapidAPI-Host":host,"X-RapidAPI-Key":key},signal:AbortSignal.timeout(30_000)}}));
      const page=mediaPage.parse(json);
      if (page.items.some(row=>row.owner!==i.project)) throw new ProviderFailure("uncertain");
      const rows=page.items.map(x=>({id:x.id,platform:"Instagram",type:"post",text:x.caption??"",
        published:new Date(x.taken_at*1000).toISOString(),url:x.permalink??undefined,
        likes:x.like_count??undefined,comments:x.comment_count??undefined}))
        .filter(x=>within(x.published,i.from,i.until));
      return {rows,bytes,delivered:page.items.length,cursor:page.end_cursor??null};
    }};
}

// Key entitlement is provisioned by fingerprint. No probing with a write or
// fallback to a different account. This port has no production transport.
export function projectCapability(key:string, entitlement:{fingerprint:string;enterprise:boolean;enabled:boolean},
  reservedSend:(op:{method:"POST"|"PUT";path:string;query:string})=>Promise<{status:number;id:string}>) {
  if (!key || !entitlement.enabled || !entitlement.enterprise ||
    createHash("sha256").update(key).digest("hex")!==entitlement.fingerprint) return null;
  return async (query:string,project?:string) => {
    if (!lql(query,3000) || (project!==undefined && !/^\d+$/.test(project))) throw new Error("invalid_project");
    const result=await reservedSend({method:project?"PUT":"POST",path:"/v2/projects"+(project?"/"+project:""),query});
    if (result.status!==200 || !/^\d+$/.test(result.id) || (project && result.id!==project)) throw new ProviderFailure("uncertain");
    return result.id;
  };
}
