import { anonymousExcerpt } from "@noisia/db/study-book/data-capture";
import { readReviews, readSignals, type Engagement } from "@noisia/db/study-book/data-signals";
import { unsupported } from "@noisia/db/study-book/data-scope";
import type { Column, Row } from "../study-spec/dataset";
import { base, code, dataset, dim, label, num, slugger, type Input } from "./project";
import { small } from "./gates-numbers";
import type { Session } from "./scope";

// With one small cell a different partition can supply the grand total.
// Withhold one additional sum of the same measure, consistently across replays.
function masked(buckets:Engagement[], support:"interaction_posts"|"view_posts") {
  const hidden=new Set(buckets.filter(b=>small(b[support])));
  if (hidden.size===1) {
    const complement=buckets.find(b=>b[support]>=5);
    if (complement) hidden.add(complement);
  }
  return hidden;
}

export async function summary(c:Session, f:Input<"engagement.resumen">, metric:"engagement"|"sentiment") {
  if (f.marca) unsupported("marca");
  const group=f.agrupar_por;
  const buckets=await readSignals(c.db,c.s,{...f,periodo:f.periodo ?? c.period},group,metric);
  const networks=new Set<string>(), reporting=new Set<string>();
  const engagement=buckets.filter((b):b is Engagement=>"interactions" in b);
  const hideInteractions=masked(engagement,"interaction_posts"),hideViews=masked(engagement,"view_posts");
  const sources=new Set<string>(), visibleReporting=new Set<string>();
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
      const interacciones=hideInteractions.has(bucket)?null:bucket.interactions;
      const vistas=hideViews.has(bucket)?null:bucket.views;
      if (interacciones!==null) for (const network of bucket.public_interactions) {
        visibleReporting.add(network);
        sources.add(network);
      }
      if (vistas!==null) for (const network of bucket.public_views) sources.add(network);
      return {...row,interacciones,vistas};
    }
    return {...row,positivas:bucket.positive,neutras:bucket.neutral,negativas:bucket.negative};
  });
  const columns=metric==="engagement" ? [num("interacciones","interactions"),num("vistas","views")] :
    [num("positivas","mentions"),num("neutras","mentions"),num("negativas","mentions")];
  const b={...base(c,"conversacion_recolectada",f),sources:[...networks].sort()};
  const result=dataset(c,b,[dim(group,group==="mes"),...columns],rows);
  if(metric==="engagement") {
    result.engagement_networks=[...reporting].sort();
    c.internal.clientSources=[...sources].sort();
    c.internal.clientReporting=[...visibleReporting].sort();
  }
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
