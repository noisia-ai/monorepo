import { readTopics } from "@noisia/db/study-book/data-topics";
import { unsupported } from "@noisia/db/study-book/data-scope";
import { base,dataset,dim,label,num,slugger,type Input } from "./project";
import type { Session } from "./scope";

export async function topics(c:Session,f:Input<"topicos.mapa">) {
  if (f.marca) unsupported("marca");
  const board=await readTopics(c.db,c.s,{...f,periodo:f.periodo ?? c.period});
  const score=(row:typeof board[number])=>row.current.mentions-(f.orden==="crecimiento"?row.previous?.mentions ?? 0:0);
  const first=board.sort((a,b)=>score(b)-score(a)||a.topic.key.localeCompare(b.topic.key)).slice(0,f.limite);
  // Keep one row per topic. A day/network is a numeric column addressable by a pointer.
  const slug=slugger(true);
  const series=first.map(({current})=>Object.fromEntries([
    ...current.daily.map(d=>["dia_"+d.day.replaceAll("-","_"),d.mentions] as const),
    ...current.networks.map(n=>["red_"+slug(n.name),n.value] as const),
  ]));
  const keys=[...new Set(series.flatMap(Object.keys))].sort();
  return dataset(c,base(c,"conversacion_recolectada",f),[dim("topico"),dim("original"),dim("traduccion"),
    num("mentions"),num("cuota","percent"),num("anterior"),...keys.map(k=>num(k))],
    first.map(({topic:t,current,previous},i)=>{
      c.internal[t.key]=t.raw;
      const translated=c.locale==="en-US"?t.en:t.es;
      return {topico:label(t.key,translated),original:label(t.key,t.original),traduccion:label(t.key,translated),
        mentions:current.mentions,cuota:current.share,anterior:previous?.mentions ?? null,
        ...Object.fromEntries(keys.map(key=>[key,series[i]![key] ?? 0]))};
    }));
}
