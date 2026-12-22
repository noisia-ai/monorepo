import { quoteText } from "@noisia/db/study-book/quote-text";
import type { z } from "zod";
import { forbiddenKeys } from "@noisia/db/study-book/forbidden";
import { unsupported } from "@noisia/db/study-book/data-scope";
import type { Base } from "../study-spec/base";
import type { Column,Dataset,Row } from "../study-spec/dataset";
import { assertClientSafe,isLinkValue } from "../study-spec/privacy";
import type { DataToolName,dataTools,F,Quote } from "../study-spec/tools";
import type { Session } from "./scope";

export type Input<K extends DataToolName> = z.infer<typeof dataTools[K]["input"]>;
export const dim=(name:string,month=false):Column=>({name,role:"dimension",type:month?"month":"string",format:month?"mes":"entero"});
export const num=(name:string,unit:Column["unit"]="mentions"):Column=>({name,role:"measure",unit,
  type:unit==="percent"?"ratio":"integer",format:unit==="percent"?"pct1":name==="saldo"?"signo":"entero"});
export const label=(k:string,l:string)=>({k,l});
export const code=(prefix:string,index:number)=>prefix+String(index+1).padStart(2,"0");
export function slugger(column=false) {
  const names=new Map<string,string>(),used=new Set(["otros"]);
  const max=column?60:80;
  return (text:string)=>{
    const known=names.get(text);
    if (known) return known;
    const stem=text.toLowerCase().normalize("NFD").replace(/\p{M}/gu,"")
      .replace(column?/[^a-z0-9_]+/g:/[^a-z0-9_-]+/g,"_").slice(0,max) || "grupo";
    let key=stem;
    for (let i=2;used.has(key);i++) {
      const suffix="_"+i;
      key=stem.slice(0,max-suffix.length)+suffix;
    }
    used.add(key);
    names.set(text,key);
    return key;
  };
}
export function filters(f:F,allowed:(keyof F)[]) {
  for (const k of ["periodo","red","pais","idioma","marca","voz","foco"] as const)
    if (f[k]!==undefined && !allowed.includes(k)) unsupported(k);
}
export function base(c:Session,label:Base["label"],f:F={}):Base {
  const {red:network,pais:country,voz:voice,foco:focus}=f;
  return {label,subject:c.info.name,markets:country?[country]:c.info.countries,period:f.periodo ?? c.period,
    ...(network || country || voice || focus ? {filters:{network,country,voice,focus}} : {})};
}
export function dataset(c:Session,b:Base,columns:Column[],rows:Row[]):Dataset {
  if (rows.length>200) throw Error("demasiadas_filas");
  const low=columns.some(col=>col.type==="ratio") && rows.some(r=>typeof r.mentions!=="number" || r.mentions<30);
  return {ref:c.ref,base:b,columns,rows,total_rows:rows.length,...(low?{flags:["base_chica" as const]}:{})};
}
export function quoteForRole(q:Quote,role:"team"|"client") {
  const {text,translation,network,date,url,country}=q;
  return {text:quoteText(text),network,date,url,...(translation?{translation:quoteText(translation)}:{}),...(country?{country}:{}),
    ...(role==="team" && q.author ? {author:q.author} : {})};
}
const forbidden = new Set<string>(forbiddenKeys);
// A tool packet stays on the server. Only the local references required by
// its schema may cross this boundary. The client gets a resolved document.
export function safePacket(value:unknown) {
  function visit(x:unknown,key="") {
    if (typeof x==="string") {
      if (key==="asset" && /^a_[a-f0-9]{12}$/.test(x)) return;
      if (key==="ref" && /^q_[a-f0-9]{12}$/.test(x) || key==="id" && /^[mc]_[a-f0-9]{12}$/.test(x)) return;
      if (!isLinkValue(key,x)) assertClientSafe(x);
    } else if (x && typeof x==="object") {
      for (const [k,v] of Object.entries(x)) {
        if (forbidden.has(k) || k.endsWith("_micro_usd")) throw Error("proyeccion_invalida");
        visit(v,k);
      }
    }
  }
  visit(value);
}
