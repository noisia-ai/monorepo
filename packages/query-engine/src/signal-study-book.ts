import { z } from "zod";
import type { SignalStudyTemplateV1 } from "./signal-study-v1";

export type BookSource = {
  id: string; text: string; direction: string; target: string; network: string; topics: string[];
};
export type BookPacket = { stratum: string; extracts: BookSource[] };
const directions = ["trigger","barrier","mixed"] as const;
const targets = ["category","own_brand","competitor_brand","alternative"] as const;
const layers = ["personal","psychological","cultural","social"] as const;
const phrase = (limit:number) => z.string().trim().min(1).max(limit);
export const bookEntry = z.object({
  key:z.string().regex(/^[a-z][a-z0-9_]{0,59}$/), name:phrase(120), definition:phrase(700),
  direction:z.enum(directions), target:z.enum(targets), layer:z.enum(layers), rationale:phrase(500),
  evidence:z.array(phrase(60)).max(50)
}).strict();
export type BookEntry = z.infer<typeof bookEntry>;
const field = {type:"string"};
const enumeration = (values:readonly string[]) => ({type:"string",enum:values});
const object = (properties:Record<string,unknown>)=>({type:"object",properties,required:Object.keys(properties),additionalProperties:false});
const schema=object({motives:{type:"array",items:object({key:field,name:field,definition:field,
  direction:enumeration(directions),target:enumeration(targets),layer:enumeration(layers),rationale:field,
  evidence:{type:"array",items:field}})}});

// Stable order supplied by the worker (hash of study and root). Round-robin
// over buckets prevents the largest network or topic from filling the packet.
export function studyPackets(rows:BookSource[],size:number):BookPacket[] {
  const packets:BookPacket[]=[];
  for (const stratum of ["topics","direction","target","network"] as const) {
    const buckets=new Map<string,BookSource[]>();
    for (const row of rows) {
      const keys=stratum==="topics" ? row.topics.length ? row.topics : ["other"] : [row[stratum]];
      for (const key of keys) {
        const bucket=buckets.get(key)??[];
        if(bucket.length<size) bucket.push(row);
        buckets.set(key,bucket);
      }
    }
    const unique=new Map<string,BookSource>();
    for(let i=0;i<size && unique.size<size;i++) {
      let found=false;
      for(const group of buckets.values()) {
        const row=group[i];
        if(row) {found=true;unique.set(row.id,row);}
        if(unique.size===size)break;
      }
      if(!found)break;
    }
    packets.push({stratum,extracts:[...unique.values()]});
  }
  return packets;
}

export function bookSimilarity(book:BookEntry[]) {
  const tokens=book.map(m=>new Set(m.definition.toLowerCase().match(/[\p{L}\p{N}]+/gu)));
  return book.flatMap((a,i)=>book.slice(i+1).map((b,j)=>{
    const x=tokens[i]!,y=tokens[i+j+1]!;
    const shared=[...x].filter(word=>y.has(word)).length;
    return {a:a.key,b:b.key,jaccard:shared/Math.max(1,x.size+y.size-shared)};
  })).sort((a,b)=>b.jaccard-a.jaccard);
}

export function parseBook(output:unknown,ids:Set<string>,dominance:number) {
  const parsed=z.object({motives:z.array(bookEntry).max(32)}).strict().safeParse(output);
  if(!parsed.success)throw new Error("study_book_schema");
  const keys=new Set<string>();
  for(const motive of parsed.data.motives){
    if(keys.has(motive.key))throw new Error("study_book_duplicate");
    keys.add(motive.key);
    motive.evidence=[...new Set(motive.evidence)];
    if(!motive.evidence.length || motive.evidence.some(id=>!ids.has(id)))throw new Error("study_book_evidence");
    if(motive.evidence.length>ids.size*dominance)throw new Error("study_book_dominance");
  }
  return parsed.data.motives;
}

const repairCharacters = 12_000;
export type BookCall = (key:string,request:{system:string;payload:string;schema:unknown})=>Promise<unknown>;
export async function proposeStudyBook(template:SignalStudyTemplateV1,brief:unknown,packets:BookPacket[],call:BookCall) {
  const author=template.author;
  if(!author || !packets.length || packets.some(p=>p.extracts.length<template.rules.min_group))throw new Error("study_book_sample_small");
  const read=async(key:string,data:unknown,ids:Set<string>)=>{
    let repair:unknown=null;
    for(let attempt=0;attempt<=1;attempt++){
      let output:unknown;
      try {
        output=await call(key+(attempt?"_repair":""),{schema,system:author.instructions,
          payload:JSON.stringify({brief,task:key,diagnostics:template.diagnostics,dominance_max:template.rules.dominance_max,data,repair})});
        return parseBook(output,ids,template.rules.dominance_max);
      } catch(error) {
        if(attempt || !(error instanceof Error) || !/^study_(book_(schema|duplicate|evidence|dominance)|agent_answer_(invalid|truncated))$/.test(error.message))throw error;
        repair={error:error.message,previous:JSON.stringify(output)?.slice(0,repairCharacters)};
      }
    }
    throw new Error("study_book_schema");
  };
  const readings=[];
  const all=new Set<string>();
  for(const packet of packets) {
    const ids=new Set(packet.extracts.map(x=>x.id));
    ids.forEach(id=>all.add(id));
    readings.push(await read("read_"+packet.stratum,packet,ids));
  }
  const motives=await read("consolidate",{readings,allowed_ids:[...all]},all);
  return {motives,similarity:bookSimilarity(motives)};
}

export type StudyBook = { proposed?:string[]|null; revision:number; motives:BookEntry[]; similarity:ReturnType<typeof bookSimilarity> };
export function reviseStudyBook(previous:StudyBook, revision:number, changes:unknown):StudyBook {
  if(previous.revision!==revision)throw new Error("study_plan_conflict");
  const parsed=z.array(bookEntry).min(1).max(32).safeParse(changes);
  if(!parsed.success || new Set(parsed.data.map(x=>x.key)).size!==parsed.data.length)throw new Error("study_plan_invalid");
  const known=new Set(previous.motives.flatMap(x=>x.evidence));
  if(parsed.data.some(x=>x.evidence.some(id=>!known.has(id))))throw new Error("study_plan_evidence");
  return {revision:revision+1,motives:parsed.data,similarity:bookSimilarity(parsed.data)};
}

export function looseStudyRoots(rows:{id:string;direction:string}[],covered:Set<string>){
  return rows.filter(row=>row.direction==="mixed" || (["trigger","barrier"].includes(row.direction) && !covered.has(row.id)));
}

/** Suggestions are appended only. A proposal cannot resurrect a discarded
 * definition or replace an approved entry under the same key. */
export function supplementStudyBook(book:StudyBook,history:StudyBook[],suggestions:BookEntry[]){
  const previous=[...history.flatMap(item=>item.motives),...book.motives];
  const additions:BookEntry[]=[];
  for(const candidate of suggestions){
    if(book.motives.length+additions.length>=32)break;
    if(previous.some(old=>old.key===candidate.key || old.name.toLowerCase()===candidate.name.toLowerCase()
      || old.definition.toLowerCase()===candidate.definition.toLowerCase()))continue;
    additions.push(candidate);previous.push(candidate);
  }
  const motives=book.motives.concat(additions);
  return {revision:book.revision+1,motives,proposed:additions.map(m=>m.key),similarity:bookSimilarity(motives)};
}

// Suppress questionable literal evidence entirely. Inserting replacement
// characters in the middle of a quote would break substring verification.
export function safeGuidedQuote(quote:string,source:string) {
  return !!quote.trim() && source.includes(quote) &&
    !/(?:@|https?:\/\/|\b(?:\+?\d[\s.()-]*){7,}|(?:\p{Lu}\p{Ll}{1,}\s+){1,3}\p{Lu}\p{Ll}{1,}\b)/u.test(quote);
}

/** Brand specificity compares rates within the same directed population,
 * so the larger target cannot win just because it has more mentions. */
export function studyPriorities(motives:ReadonlyArray<{
  motive_key:string;mentions:number;share_of_directed:number;layer:string;
  layer_record:Record<string,unknown>;by_target?:Record<string,number>;
}>, totals:Record<string,number>, rules:Pick<SignalStudyTemplateV1["rules"],"motive_min_mentions"|"layer_mentions_per_motive">) {
  return motives.flatMap(m=>{
    const n=m.by_target;
    if(!n || m.mentions<(rules.motive_min_mentions??1) || !(Number(m.layer_record.posts)>=(rules.layer_mentions_per_motive??1)))return [];
    const others=(r:Record<string,number>)=>(r.category??0)+(r.competitor_brand??0)+(r.competitor_as_product??0);
    const own=totals.own_brand ? (n.own_brand??0)/totals.own_brand : null;
    const comparison=others(totals) ? others(n)/others(totals) : null;
    const specificity=own===null || comparison===null || own+comparison===0 ? null : own/(own+comparison);
    const action=m.layer==="personal" || m.layer==="psychological" ? 1 : m.layer==="social" ? .5 : m.layer==="cultural" ? .25 : 0;
    if(!action)return [];
    return [{key:m.motive_key,weight:m.share_of_directed,specificity,action,
      score:100*m.share_of_directed*(.5+.5*(specificity??.5))*action}];
  }).sort((a,b)=>b.score-a.score || a.key.localeCompare(b.key));
}

/** Prices in USD/MTok are numerically equal to micro-USD per token. */
export function studyAuthorPrice(model:string, env:Record<string,string|undefined>) {
  if (model==="claude-sonnet-4-6") return { input_usd_per_mtok:3, output_usd_per_mtok:15 };
  const input_usd_per_mtok=Number(env.NOISIA_STUDY_AUTHOR_INPUT_USD_PER_MTOK ?? 2);
  const output_usd_per_mtok=Number(env.NOISIA_STUDY_AUTHOR_OUTPUT_USD_PER_MTOK ?? 10);
  if(model!=="claude-sonnet-5-5" || ![input_usd_per_mtok,output_usd_per_mtok].every(n=>Number.isFinite(n)&&n>0))
    throw new Error("study_author_price_required");
  return {input_usd_per_mtok,output_usd_per_mtok};
}

/** Each of the five calls may be repeated once with the prior response and a diagnostic.
 * Both passes can use the full output allowance. Keep the same token estimate as the initial input. */
export function studyBookEstimate(template:SignalStudyTemplateV1, env:Record<string,string|undefined>) {
  const author=template.author;
  if (!author) throw new Error("study_author_required");
  const price=studyAuthorPrice(author.model,env);
  const cost=(input:number)=>Math.ceil(input*price.input_usd_per_mtok + author.max_tokens*price.output_usd_per_mtok);
  const withRepair=(input:number)=>cost(input)+cost(input+Math.ceil(repairCharacters/3.2)+64);
  const reading=withRepair(4096+Math.ceil(author.sample_size*(author.excerpt_length+120)/3.2));
  const consolidation=withRepair(4096+4*author.max_tokens);
  const total=4*reading+consolidation;
  if(!Number.isSafeInteger(total)) throw new Error("study_author_price_required");
  return {reading,consolidation,total};
}
