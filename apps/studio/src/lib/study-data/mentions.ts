import { readMentions } from "@noisia/db/study-book/data-mentions";
import { topicDirectory } from "@noisia/db/study-book/data-topics";
import { digest } from "@noisia/db/study-book/data-refs";
import { unsupported } from "@noisia/db/study-book/data-scope";
import { fixed } from "./study-output";
import { base,type Input } from "./project";
import type { Session } from "./scope";

export async function mentions(c:Session,f:Input<"menciones.buscar">) {
  const topic=f.topico ? (await topicDirectory(c.db,c.s)).find(t=>t.key===f.topico) : undefined;
  const motive=f.motivo ? (await fixed(c,{})).motives.find(row=>row.motivo.k===f.motivo) : undefined;
  if (f.topico && !topic || f.motivo && !motive) unsupported();
  const page=await readMentions(c.db,c.s,{...f,periodo:f.periodo ?? c.period,topic:topic?.handle,motive:motive?.m.key});
  const items=page.items.map(row=>{
    const id="m_"+digest([c.s.workspace,c.s.brand,row.root]).slice(0,12);
    c.internal[id]={root:row.root,writer:row.writer,countrySource:row.source};
    return {id,text:row.text,date:row.date,network:row.network,...(row.url?{url:row.url}:{}),
      ...(row.country?{country:row.country}:{}),focus:row.focus==="passing"?"de_paso" as const:"trata" as const,
      engagement:{interactions:row.interactions ?? undefined,views:row.views ?? undefined},
      tags:{topics:topic?[topic.key]:[],motive:f.motivo,direction:row.direction ?? undefined,brand:f.marca}};
  });
  return {ref:c.ref,base:base(c,"conversacion_recolectada",f),items,...(page.cursor?{cursor:page.cursor}:{})};
}
