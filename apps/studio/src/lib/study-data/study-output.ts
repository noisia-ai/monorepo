import { readStudy, type Motive } from "@noisia/db/study-book/data-study";
import { readTopicUnions } from "@noisia/db/study-book/data-cross";
import { unsupported } from "@noisia/db/study-book/data-scope";
import type { F } from "../study-spec/tools";
import { base,code,dataset,dim,filters,label,num,slugger } from "./project";
import type { Session } from "./scope";

export async function fixed(c:Session,f:F,monthly=false,quotes=false) {
  // The study's own market, not the brand's country list, decides whether pais is a real filter.
  const market=c.info.market?.length ? c.info.market : c.info.countries;
  const country=market.length===1 && market[0]===f.pais ? undefined : f.pais;
  const cut={...f,pais:country};
  filters(cut,quotes?["periodo","pais"]:["periodo"]);
  const source=await readStudy(c.db,c.s,monthly,c.periodScope);
  if (f.periodo && (f.periodo.from!==source.period.from || f.periodo.to!==source.period.to)) unsupported("periodo");
  const motives=source.motives.map((m,i)=>{
    const key=code("m",source.positions.get(m.key)??i);
    c.internal[key]=m.key;
    return {m,motivo:label(key,m.wording[c.locale==="en-US"?"en":"es"].name)};
  });
  return {motives,country,subjects:source.subjects,topicDirection:source.topicDirection,series:source.series,b:base(c,"menciones_del_motivo",{...cut,periodo:source.period})};
}
const byDirection=(m:Motive)=>({up:m.trigger,down:m.barrier,tension:m.tension});
export async function studyOutput(c:Session,name:string,f:F & {motivo?:string;direccion?:"up"|"down"|"tension"}) {
  const {motives,b,series}=await fixed(c,f,name==="estudio.motivo_por_mes");
  const rows=f.motivo ? motives.filter(row=>row.motivo.k===f.motivo) : motives;
  if (f.motivo && !rows.length) unsupported("motivo");
  const slug=slugger();
  const directionColumns=[num("up"),num("down"),num("tension"),num("saldo","count")];
  switch(name) {
    case "estudio.motivos":
      return dataset(c,b,[dim("motivo"),dim("original"),dim("definicion"),dim("capa"),dim("permiso"),
        num("mentions"),num("cuota","percent"),...directionColumns],
        rows.filter(({m})=>!f.direccion || byDirection(m)[f.direccion]>0).map(({m,motivo})=>({
          motivo,original:label(motivo.k,m.wording.original.name),definicion:label(motivo.k,m.wording[c.locale==="en-US"?"en":"es"].definition),
          capa:label(slug(m.layer),m.layer),permiso:label(slug(m.permission),m.permission),mentions:m.mentions,
          cuota:m.share_of_directed,...byDirection(m),saldo:m.trigger-m.barrier})));
    case "estudio.motivo_por_mes":
      return dataset(c,b,[dim("motivo"),dim("mes",true),num("mentions"),...directionColumns],rows.flatMap(({m,motivo})=>
        series.get(m.key)!.map(({month,mentions,up,down,tension})=>({
          motivo,mes:label(month,month),mentions,up,down,tension,saldo:up-down,
        }))));
    case "estudio.motivo_por_red":
      return dataset(c,b,[dim("motivo"),dim("red"),num("mentions")],rows.flatMap(({m,motivo})=>
        m.by_channel.map(({key,mentions})=>({motivo,red:label(slug(key),key),mentions}))));
    case "estudio.motivo_por_capa":
      // Motives overlap. Keep each weight with its own motive, never sum them.
      return dataset(c,b,[dim("capa"),dim("motivo"),dim("permiso"),num("mentions"),num("cuota","percent")],
        rows.map(({m,motivo})=>({capa:label(slug(m.layer),m.layer),motivo,permiso:label(slug(m.permission),m.permission),
          mentions:m.mentions,cuota:m.share_of_directed})).sort((a,b)=>a.capa.l.localeCompare(b.capa.l)));
    case "estudio.motivo_por_topico": {
      const {m,motivo}=rows[0] ?? unsupported("motivo");
      const {active,merged,totals,wanted}=await readTopicUnions(c.db,c.s,m.listening_topics.map(t=>t.key),m.key);
      const seen=new Set<string>();
      return dataset(c,b,[dim("motivo"),dim("topico"),num("mentions")],m.listening_topics.flatMap(topic=>{
        const key=merged.get(topic.key) ?? topic.key;
        if (seen.has(key)) return [];
        seen.add(key);
        const t=active.find(t=>t.raw===key) ?? unsupported("topico");
        const mentions=wanted.has(key)?totals.get(key)?.mentions ?? unsupported("topico"):topic.mentions;
        if (mentions>m.mentions) unsupported("topico");
        c.internal[t.key]=t.raw;
        return [{motivo,topico:label(t.key,c.locale==="en-US"?t.en:t.es),mentions}];
      }));
    }
    default: return unsupported("corte");
  }
}
