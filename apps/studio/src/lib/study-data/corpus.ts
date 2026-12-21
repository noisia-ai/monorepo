import { readCorpus } from "@noisia/db/study-book/data-corpus";
import { unsupported } from "@noisia/db/study-book/data-scope";
import { base,code,dataset,dim,label,num,slugger,type Input } from "./project";
import type { Session } from "./scope";

export async function corpus(c:Session,f:Input<"corpus.total">) {
  const group=f.agrupar_por;
  if (group==="marca" || f.marca) unsupported(group==="marca" ? "agrupar_por" : "marca");
  const buckets=await readCorpus(c.db,c.s,{...f,periodo:f.periodo ?? c.period},group);
  const columns=group==="nada"?[]:[dim(group,group==="mes")];
  const slug=slugger();
  const rows=buckets.map(({key,mentions,anterior},index)=>{
    const local=group==="consulta"?code("c",index):slug(key);
    if (group==="consulta") c.internal[local]=key;
    const title=group!=="consulta"?key:key==="sin_consulta"?"Sin consulta":"Consulta "+(index+1);
    return {...(group==="nada"?{}:{[group]:label(local,title)}),mentions,anterior};
  });
  return dataset(c,base(c,"conversacion_recolectada",f),[...columns,num("mentions"),num("anterior")],rows);
}
