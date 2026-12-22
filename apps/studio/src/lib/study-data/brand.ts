import { readBrand, readPlan } from "@noisia/db/study-book/data-brand";
import { BRIEF_TEMPLATES } from "../engagements/brief-templates";
import { base,code,dataset,dim,label } from "./project";
import type { Session } from "./scope";

export async function brand(c:Session) {
  const b=await readBrand(c.db,c.s);
  return dataset(c,base(c,"contexto"),[dim("marca"),dim("sector"),dim("competidores"),dim("mercado"),dim("logo")],
    (b.competitors.length?b.competitors:[null]).map((v,i)=>({marca:label("cliente",c.info.name),
      sector:b.industry?label("sector",b.industry):null,competidores:v?label(code("c",i),v):null,
      mercado:label("mercado",c.info.countries.join(", ") || "Global"),logo:null})));
}
export async function studyBrief(c:Pick<Session,"db"|"s">) {
  const templates=BRIEF_TEMPLATES.map(t=>({key:t.key,version:t.version,fields:t.sections.filter(v=>!v.internal)
    .flatMap(v=>v.fields.map(a=>a.key)).filter(k=>!["commercial_terms","filled_by"].includes(k))}));
  return readPlan(c.db,c.s,templates);
}
export async function plan(c:Session) {
  const {answers,questions}=await studyBrief(c);
  const items=[...Object.entries(answers).sort(([a],[b])=>a.localeCompare(b)),
    ...(questions ?? []).map((q,i)=>[code("pregunta",i),q] as const)];
  return dataset(c,base(c,"contexto"),[dim("campo"),dim("respuesta"),dim("plan")],
    items.map(([key,v])=>({campo:label(key,key.replaceAll("_"," ")),respuesta:label(key,Array.isArray(v)?v.join(", "):v),plan:null})));
}
