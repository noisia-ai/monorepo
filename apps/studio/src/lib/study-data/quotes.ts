import { readQuotes, readShortQuotes } from "@noisia/db/study-book/data-quotes";
import { digest } from "@noisia/db/study-book/data-refs";
import { unsupported } from "@noisia/db/study-book/data-scope";
import { fixed } from "./study-output";
import type { Input } from "./project";
import type { Session } from "./scope";

export async function quotes(c:Session,f:Input<"citas.candidatas">) {
  const {motives,b,country}=await fixed(c,f,false,true);
  const current=motives.find(x=>x.motivo.k===f.motivo);
  if (!current) unsupported("motivo");
  const {rows,filteredEmpty}=f.cortas
    ? await readShortQuotes(c.db,c.s,current.m,b.period,country,f.direccion)
    : await readQuotes(c.db,c.s,current.m,country,f.direccion);
  const items=rows.slice(0,f.n).map(row=>{
    const id="c_"+digest([c.ref,b,row,current.motivo]).slice(0,12);
    c.internal[id]={root:row.root,writer:row.writer,position:row.pos};
    const signal={up:"de impulso",down:"de freno",tension:"de tensión"}[row.direction];
    return {id,text:row.text,network:row.network,date:row.date,url:row.url,motive:f.motivo,
      direction:row.direction,verified:true as const,...(row.country?{country:row.country}:{}),
      ...(row.language_fallback ? {language_fallback:true as const} : {}),
      why:"El original coincide literalmente y aporta una señal "+signal+" para "+current.motivo.l+"." +
        (row.language_fallback ? " El idioma es distinto al del brief o no está identificado." : "")};
  });
  return {ref:c.ref,base:b,items,...(filteredEmpty?{vacio_por_filtro:true as const}:{})};
}
