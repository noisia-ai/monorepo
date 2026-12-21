import { readMentions,readSample } from "@noisia/db/study-book/data-mentions";
import { topicDirectory } from "@noisia/db/study-book/data-topics";
import { digest } from "@noisia/db/study-book/data-refs";
import { unsupported } from "@noisia/db/study-book/data-scope";
import { fixed } from "./study-output";
import { base,type Input } from "./project";
import type { Session } from "./scope";
import type { Mention } from "../study-spec/tools";

// Keep a fixed allowance for the base, cursor and array overhead. Count
// JSON escapes and UTF-8 bytes without splitting a surrogate pair.
export function fitMention(item:Mention,maxBytes=4300):Mention {
  const out={...item,text:""};
  const size=()=>Buffer.byteLength(JSON.stringify(out));
  if(size()>maxBytes-300) delete out.url;
  let left=maxBytes-size();
  if (Buffer.byteLength(JSON.stringify(item.text))-2<=left) return {...out,text:item.text};
  for (const char of item.text) {
    left-=Buffer.byteLength(JSON.stringify(char))-2;
    if (left<0) break;
    out.text+=char;
  }
  return out;
}

export async function mentions(c:Session,f:Input<"menciones.buscar">) {
  const topic=f.topico ? (await topicDirectory(c.db,c.s)).find(t=>t.key===f.topico) : undefined;
  const motive=f.motivo ? (await fixed(c,{})).motives.find(row=>row.motivo.k===f.motivo) : undefined;
  if (f.topico && !topic || f.motivo && !motive) unsupported(f.topico && !topic ? "topico" : "motivo");
  const page=await readMentions(c.db,c.s,{...f,periodo:f.periodo ?? c.period,topic:topic?.handle,motive:motive?.m.key});
  const items=page.items.map(row=>projectHit(c,row,{topics:topic?[topic.key]:[],motive:f.motivo,brand:f.marca}));
  return {ref:c.ref,base:base(c,"conversacion_recolectada",f),items,...(page.cursor?{cursor:page.cursor}:{})};
}

type Hit=Awaited<ReturnType<typeof readSample>>[number];
function projectHit(c:Session,row:Hit,tags:Mention["tags"],maxBytes?:number) {
  const id="m_"+digest([c.s.workspace,c.s.brand,row.root]).slice(0,12);
  c.internal[id]={root:row.root,writer:row.writer,countrySource:row.source};
  return fitMention({id,text:row.text,date:row.date,network:row.network,...(row.url?{url:row.url}:{}),
    ...(row.country?{country:row.country}:{}),focus:row.focus==="passing"?"de_paso":"trata",
    engagement:{interactions:row.interactions ?? undefined,views:row.views ?? undefined},
    tags:{...tags,direction:row.direction ?? undefined}},maxBytes);
}

export async function sample(c:Session,f:Input<"menciones.muestra">) {
  const rows=await readSample(c.db,c.s,{...f,periodo:f.periodo ?? c.period});
  const items=rows.map(row=>projectHit(c,row,{topics:[],brand:f.marca},3500));
  return {ref:c.ref,base:base(c,"conversacion_recolectada",f),items};
}
