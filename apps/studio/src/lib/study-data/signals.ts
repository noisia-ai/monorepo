import { anonymousExcerpt } from "@noisia/db/study-book/data-capture";
import { readReviews, readSignals } from "@noisia/db/study-book/data-signals";
import { unsupported } from "@noisia/db/study-book/data-scope";
import type { Column, Row } from "../study-spec/dataset";
import { base, code, dataset, dim, label, num, slugger, type Input } from "./project";
import { small } from "./gates-numbers";
import type { Session } from "./scope";

export async function summary(c:Session, f:Input<"engagement.resumen">, metric:"engagement"|"sentiment") {
  if (f.marca) unsupported("marca");
  const group=f.agrupar_por;
  const buckets=await readSignals(c.db,c.s,{...f,periodo:f.periodo ?? c.period},group,metric);
  const networks=new Set<string>(), reporting=new Set<string>();
  const slug=slugger();
  const rows=buckets.map((bucket,i):Row=>{
    const {key}=bucket;
    for (const network of bucket.networks) networks.add(network);
    const local=group==="consulta"?code("c",i):slug(key);
    if(group==="consulta") c.internal[local]=key;
    const title=group!=="consulta"?key:key==="sin_consulta"?"Sin consulta":"Consulta "+(i+1);
    const row={ [group]:label(local,title) };
    if ("interactions" in bucket) {
      for (const network of bucket.reporting) reporting.add(network);
      // The support count stays server-side. Suppress before the packet is
      // hashed or persisted, including for team-only query breakdowns.
      if (small(bucket.posts)) return {...row,interacciones:null,vistas:null};
      return {...row,interacciones:bucket.interactions,vistas:bucket.views};
    }
    return {...row,positivas:bucket.positive,neutras:bucket.neutral,negativas:bucket.negative};
  });
  const columns=metric==="engagement" ? [num("interacciones","interactions"),num("vistas","views")] :
    [num("positivas"),num("neutras"),num("negativas")];
  const b={...base(c,"conversacion_recolectada",f),sources:[...networks].sort()};
  const result=dataset(c,b,[dim(group,group==="mes"),...columns],rows);
  if(metric==="engagement") result.engagement_networks=[...reporting].sort();
  return result;
}

export async function reviews(c:Session,f:Input<"resenas.buscar">) {
  if(f.marca) unsupported("marca");
  const result=await readReviews(c.db,c.s,{...f,periodo:f.periodo ?? c.period});
  const b=base(c,"resenas",f);
  if(f.tienda) b.sources=[f.tienda];
  const stars:Column={name:"estrellas",role:"measure",unit:"stars",type:"number",format:"decimal1"};
  if(result.months) return dataset(c,b,[dim("mes",true),num("mentions"),stars],
    result.months.map(r=>({mes:label(r.month,r.month),mentions:r.mentions,estrellas:r.stars})));
  const storeKey=slugger();
  const rows=result.items.map((r,i)=>{
    const local=code("r",i);
    c.internal[local]=r.root;
    return {resena:label(local,String(i+1)),fecha:label(r.date,r.date),tienda:label(storeKey(r.store),r.store),
      texto:label(local,anonymousExcerpt(r.text,r.writer) || "…"),estrellas:r.stars};
  });
  const out=dataset(c,b,[dim("resena"),{...dim("fecha"),type:"date"},dim("tienda"),dim("texto"),stars],rows);
  if(result.cursor) out.cursor=result.cursor;
  return out;
}
