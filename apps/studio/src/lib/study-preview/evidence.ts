import {createHash} from "node:crypto";
import {z} from "zod";
import type {Language} from "./example";

// Only the server constructs this packet. The originals, denominators and
// evidence identifiers stay private even when the output is a public edition.
const count=z.number().int().nonnegative();
const quote=z.object({quote:z.string().max(280),url:z.string(),platform:z.string(),published_at:z.string()});
const words=z.object({name:z.string()});
const result=z.object({
  contract_version:z.literal("signal-study-output-v1"), generated_at:z.string().datetime(),
  subject:z.object({name:z.string()}),
  cut:z.object({start_at:z.string().nullable(),end_at:z.string().nullable(),corpus_mentions:count}),
  directed:z.object({about_the_subject:count.positive()}),
  motives:z.array(z.object({
    motive_key:z.string(), wording:z.object({en:words,es:words}),layer:z.string(),
    layer_record:z.object({proofs:z.array(z.string()).optional()}),
    mentions:count,mentions_with_trigger_signal:count,mentions_with_barrier_signal:count,mentions_with_tension:count,
    by_month:z.array(z.object({key:z.string(),mentions:count})),
    verbatims:z.array(quote.nullable().catch(null))
  }))
});
export type Original={url:string;platform:string;published_at:string;text:string};
export type StudySource={output:unknown;questions:string[];originals:Original[];layerPosts?:Array<{motive:string;layer:string;proof:string;text:string}>;collected:number;cut:string};
// Only authored prose goes through an editorial policy. A source is never
// rewritten to look like prose. Numeric product descriptions are ordinary data.
const internal=/[{}<>\u0000-\u001fκ]|\b(?:claude|opus|sonnet|haiku|kappa|funnel|embudo|presupuesto|prompts?|processed|analysed|analyzed|analizad[ao]s?|procesad[ao]s?|estimated?|estimad[ao]s?|ceiling|usd|topes?|caps?|budget|micro_usd|(?:run|job|model|execution)[ _-]?ids?|id de corrida|internal coverage|cobertura interna|sample size|tamaño de muestra|muestra de|costs?|costos? internos?|samples?)\b|\b[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}\b/iu;
export const human=(max:number)=>z.string().trim().min(3).max(max);
export const visibleProse=(s:string)=>
  !internal.test(s) && !/[$@]|https?:|\b\d+\s+(?:muestras?|casos de muestra)|\b(?:costo|precio|muestra)\s*[:=]?\s*\d/iu.test(s);
export const modelProse=(text:string)=>!internal.test(text) &&
  !/[\d%$@]|https?:|[“”"]|\b(?:samples?|muestras?|costos?|coverage|cobertura|models?|modelos?)\b/iu.test(text);
const datum=z.string().refine(s=>s.trim().length>0);
const layers=["personal","psychological","cultural","social"];
const sha=(s:string)=>createHash("sha256").update(s).digest("hex");
export function sourceLink(value:string){
  try{
    const host=/^https:\/\/([a-z0-9.-]+)(?:[/?]|$)/iu.exec(value)?.[1]?.toLowerCase();
    if(!host || host.length>253 || !host.includes(".") || /[#\\{}\s"<>@\u0000-\u001f]/u.test(value)
      || host.split(".").some(label=>!/^(?!xn--)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u.test(label)))return false;
    const url=new URL(value);
    if(url.hostname!==host || url.username || url.password || url.hash || value.length>2048)return false;
    // Reject deceptive subdomains such as trusted.social.example.invalid.
    return !/(?:^|\.)(?:youtube\.com|youtu\.be|facebook\.com|instagram\.com|x\.com|twitter\.com|tiktok\.com)\./u.test(host);
  }catch{return false;}
}

export function measure(source:StudySource,language:Language){
  const data=result.parse(source.output);
  const es=language==="es-MX";
  const subject=datum.parse(data.subject.name);
  const questions=source.questions.filter(q=>datum.safeParse(q).success);
  if(!questions.length || !source.cut || source.collected!==data.cut.corpus_mentions ||
    data.directed.about_the_subject>source.collected)throw Error("insufficient_study");
  const cut={key:source.cut,at:data.generated_at,from:data.cut.start_at,until:data.cut.end_at};
  const used=new Set<string>();
  const choices=data.motives.slice().sort((a,b)=>b.mentions-a.mentions||a.motive_key.localeCompare(b.motive_key));
  const chapters=[];
  for(const m of choices){
    const {mentions:n,mentions_with_trigger_signal:pull,mentions_with_barrier_signal:push,mentions_with_tension:mixed}=m;
    if(n<2 || n>data.directed.about_the_subject || pull+push+mixed!==n)continue;
    const name=(es?m.wording.es:m.wording.en).name;
    if(!datum.safeParse(name).success)continue;
    const quotes:Array<{text:string;network:string;date:string;url:string}>=[];
    const supported=source.layerPosts?.some(post=>post.motive===m.motive_key && post.layer===m.layer &&
      post.proof.trim().length>0 && m.layer_record.proofs?.includes(post.proof) && post.text.includes(post.proof));
    for(const item of m.verbatims){
      if(!item || !sourceLink(item.url) ||
        !/^[\p{L} ._-]{1,32}$/u.test(item.platform) || item.quote.trim().length<20 ||
        /@|https?:|(?:\d[\s.()-]*){7,}/iu.test(item.quote) || used.has(item.quote) || quotes.some(q=>q.text===item.quote))continue;
      const original=source.originals.find(o=>o.url===item.url && o.platform===item.platform &&
        Date.parse(o.published_at)===Date.parse(item.published_at) && o.text.includes(item.quote));
      if(!original)continue;
      const time=Date.parse(original.published_at);
      if((cut.from && time<Date.parse(cut.from)) || (cut.until && time>=Date.parse(cut.until)))continue;
      quotes.push({text:item.quote,network:item.platform,date:new Date(time).toISOString().slice(0,10),url:item.url});
      if(quotes.length===2)break;
    }
    if(quotes.length<2)continue;
    const layer=supported && layers.includes(m.layer)?m.layer:"unclear";
    const ref=(measure:string,numerator:number,base:number,baseLabel:string)=>({
      measure,motive:m.motive_key,cut,numerator,base,baseLabel,unit:"percent",rounding:"nearest_integer",
      value:Math.round(numerator*100/base)
    });
    const own=es?"de la conversación sobre "+name:"of conversation about "+name;
    const metrics=[
      ref("mentions",n,data.directed.about_the_subject,es?"de la conversación con dirección sobre "+subject:"of directional conversation about "+subject),
      ref("mentions_with_trigger_signal",pull,n,own),ref("mentions_with_barrier_signal",push,n,own),
      ref("mentions_with_tension",mixed,n,own)
    ];
    const periods=m.by_month.filter(x=>/^\d{4}-\d{2}$/u.test(x.key)).sort((a,b)=>a.key.localeCompare(b.key));
    if(!periods.length || periods.some(p=>p.mentions>n))continue;
    for(const q of quotes)used.add(q.text);
    chapters.push({key:m.motive_key,name,layer,metrics,quotes:quotes.slice(0,2),
      curve:periods.map(p=>({...ref("by_month",p.mentions,n,own),period:p.key})),
      balance:pull>push?"trigger":push>pull?"barrier":"even"});
    if(chapters.length===2)break;
  }
  if(chapters.length!==2 || chapters[0]!.key===chapters[1]!.key || chapters[0]!.name===chapters[1]!.name)
    throw Error("insufficient_study");
  const volume={measure:"corpus_mentions",unit:"roots",cut,baseLabel:es?"menciones recolectadas":"collected mentions",value:source.collected};
  const facts={language,subject,questions,chapters,volume};
  return {...facts,digest:sha(JSON.stringify(facts))};
}
export type Facts=ReturnType<typeof measure>;
export type Chapter=Facts["chapters"][number];
export type Metric=Chapter["metrics"][number];
