import { readCross } from "@noisia/db/study-book/data-cross";
import { unsupported } from "@noisia/db/study-book/data-scope";
import { topicDirectory } from "@noisia/db/study-book/data-topics";
import { small } from "./gates-numbers";
import { dataset,dim,label,num,slugger,type Input } from "./project";
import type { Session } from "./scope";
import { fixed } from "./study-output";

const counts=[num("mentions"),num("up"),num("down"),num("tension"),num("saldo","count")];
const mark=(subject:{key:string;name:string})=>label(subject.key==="s01"?"cliente":subject.key,subject.name);

export async function brands(c:Session,f:Input<"estudio.motivo_por_marca">) {
  const {b,motives,subjects}=await fixed(c,f);
  if (!subjects) unsupported();
  const selected=f.marcas.map(name=>{
    const id=name==="cliente"?"s01":name;
    const matches=subjects.filter(s=>s.key===id || s.name.toLowerCase()===name.toLowerCase());
    if (matches.length!==1) unsupported();
    return matches[0]!;
  });
  if (new Set(selected).size!==selected.length) unsupported();
  return dataset(c,b,[dim("motivo"),dim("marca"),...counts],motives.flatMap(({m,motivo})=>
    selected.map(subject=>({motivo,marca:mark(subject),...(m.bySubject?.[subject.key] ?? unsupported())}))));
}

async function topicLabels(c:Session) {
  const topics=await topicDirectory(c.db,c.s);
  return new Map(topics.map(t=>[t.raw,label(t.key,c.locale==="en-US"?t.en:t.es)]));
}
export async function directions(c:Session,f:Input<"topicos.direccion">) {
  const {b,topicDirection}=await fixed(c,f);
  if (!topicDirection) unsupported();
  const labels=await topicLabels(c);
  if (f.topico && ![...labels.values()].some(t=>t.k===f.topico)) unsupported();
  // The worker keeps the full directed subject (including unassigned roots)
  // and applies the template floor before freezing these rows.
  const rows=topicDirection.flatMap(({key,...cell})=>{
    const topico=labels.get(key) ?? unsupported();
    if (f.topico && topico.k!==f.topico) return [];
    c.internal[topico.k]=key;
    return [{topico,...cell}];
  });
  return dataset(c,{...b,label:"conversacion_recolectada"},[dim("topico"),...counts],rows);
}

type Cross=Input<"estudio.cruce">;
export async function cross(c:Session,f:Cross) {
  const {b,motives,subjects}=await fixed(c,f);
  const [x,y]=f.dimensiones;
  const measure=f.medida;
  if (f.dimensiones.includes("marca") && !subjects) unsupported();
  const topics=f.dimensiones.includes("topico") ? await topicLabels(c) : undefined;
  const cells=await readCross(c.db,c.s,f.dimensiones);
  // A second dimension partitions a motive, except for overlapping topics.
  // Never expose new or incomplete cached answers as the frozen study.
  if (f.dimensiones.includes("motivo") && !topics) {
    const other=x==="motivo"?"y":"x";
    for (const {m} of motives) {
      const rows=cells.filter(row=>(x==="motivo"?row.x:row.y)===m.key);
      const check=(parts:typeof rows,up:number,down:number,tension:number)=>{
        const total=(k:"up"|"down"|"tension")=>parts.reduce((sum,r)=>sum+r[k],0);
        if (total("up")!==up || total("down")!==down || total("tension")!==tension) unsupported();
      };
      if (f.dimensiones.includes("marca")) {
        for (const {key} of subjects ?? []) {
          const cell=m.bySubject?.[key] ?? unsupported();
          check(rows.filter(row=>row[other]===key),cell.up,cell.down,cell.tension);
        }
      } else check(rows,m.trigger,m.barrier,m.tension);
    }
  }
  function axis(name:Cross["dimensiones"][number]) {
    const slug=slugger();
    return (value:string)=>{
      if (name==="motivo") return motives.find(({m})=>m.key===value)?.motivo ?? unsupported();
      if (name==="marca") return mark(subjects?.find(s=>s.key===value) ?? unsupported());
      if (name==="topico") {
        const topic=topics?.get(value) ?? unsupported();
        c.internal[topic.k]=value;
        return topic;
      }
      return label(slug(value),value);
    };
  }
  const left=axis(x),right=axis(y);
  return dataset(c,f.dimensiones.includes("motivo")?b:{...b,label:"conversacion_recolectada"},
    [dim(x,x==="mes"),dim(y,y==="mes"),num(measure,measure==="saldo"?"count":"mentions")],cells.map(cell=>{
      // The long table has only one measure. Suppress sensitive balances
      // before discarding the supporting counts used by the normal resolver.
      const balance=[cell.mentions,cell.up,cell.down,cell.tension].some(small)?null:cell.up-cell.down;
      return {[x]:left(cell.x),[y]:right(cell.y),[measure]:measure==="saldo"?balance:cell[measure]};
    }));
}
