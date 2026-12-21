import { readCross, readTopicUnions } from "@noisia/db/study-book/data-cross";
import { unsupported } from "@noisia/db/study-book/data-scope";
import { small } from "./gates-numbers";
import { dataset,dim,label,num,slugger,type Input } from "./project";
import type { Session } from "./scope";
import { fixed } from "./study-output";

const counts=[num("mentions"),num("up"),num("down"),num("tension"),num("saldo","count")];
const mark=(subject:{key:string;name:string})=>label(subject.key==="s01"?"cliente":subject.key,subject.name);

export async function brands(c:Session,f:Input<"estudio.motivo_por_marca">) {
  const {b,motives,subjects}=await fixed(c,f);
  if (!subjects) unsupported("marca");
  const selected=f.marcas.map(name=>{
    const id=name==="cliente"?"s01":name;
    const matches=subjects.filter(s=>s.key===id || s.name.toLowerCase()===name.toLowerCase());
    if (matches.length!==1) unsupported("marca");
    return matches[0]!;
  });
  if (new Set(selected).size!==selected.length) unsupported("marca");
  return dataset(c,b,[dim("motivo"),dim("marca"),...counts],motives.flatMap(({m,motivo})=>
    selected.map(subject=>({motivo,marca:mark(subject),...(m.bySubject?.[subject.key] ?? unsupported())}))));
}

type TopicIndex=Awaited<ReturnType<typeof readTopicUnions>>;
function topicLabels(c:Session,topics:TopicIndex["active"]) {
  return new Map(topics.map(t=>[t.raw,label(t.key,c.locale==="en-US"?t.en:t.es)]));
}
export async function directions(c:Session,f:Input<"topicos.direccion">) {
  const {b,topicDirection}=await fixed(c,f);
  if (!topicDirection) unsupported("topico");
  const {active,merged,totals,wanted}=await readTopicUnions(c.db,c.s,topicDirection.map(t=>t.key));
  const selected=f.topico ? active.find(t=>t.key===f.topico) ?? unsupported("topico") : undefined;
  const labels=topicLabels(c,active);
  // The worker keeps the full directed subject (including unassigned roots)
  // and applies the template floor before freezing these rows.
  const seen=new Set<string>();
  const rows=topicDirection.flatMap(({key:raw,...frozen})=>{
    const key=merged.get(raw) ?? raw;
    if ((selected && key!==selected.raw) || seen.has(key)) return [];
    seen.add(key);
    const topico=labels.get(key) ?? unsupported("topico");
    c.internal[topico.k]=key;
    const cell=wanted.has(key)?totals.get(key) ?? unsupported("topico"):frozen;
    return [{topico,...cell,saldo:cell.up-cell.down}];
  });
  return dataset(c,{...b,label:"conversacion_recolectada"},[dim("topico"),...counts],rows);
}

type Cross=Input<"estudio.cruce">;
type CrossResult=Awaited<ReturnType<typeof readCross>>;
type Study=Awaited<ReturnType<typeof fixed>>;
function checkDirections(rows:CrossResult["cells"],expected:{up:number;down:number;tension:number}) {
  for (const key of ["up","down","tension"] as const) {
    if (rows.reduce((sum,row)=>sum+row[key],0)!==expected[key]) unsupported();
  }
}

function reconcile({cells,original}:CrossResult,dimensions:Cross["dimensiones"],study:Study) {
  const [x]=dimensions;
  if (dimensions.includes("motivo")) {
    const [key,other]=x==="motivo"?["x","y"] as const:["y","x"] as const;
    for (const {m} of study.motives) {
      const rows=cells.filter(row=>row[key]===m.key);
      if (dimensions.includes("topico")) {
        // A root may belong to several topics. The worker freezes only the
        // six leading counts per motive, each independently comparable.
        const frozen=original.filter(row=>row[key]===m.key);
        for (const topic of m.listening_topics) {
          const row=frozen.find(r=>r[other]===topic.key);
          if ((row?.mentions ?? 0)!==topic.mentions) unsupported();
        }
        if (rows.some(row=>row.mentions>m.mentions)) unsupported();
      } else if (dimensions.includes("marca")) {
        for (const brand of study.subjects ?? []) {
          checkDirections(rows.filter(r=>r[other]===brand.key),m.bySubject?.[brand.key] ?? unsupported());
        }
      } else checkDirections(rows,{up:m.trigger,down:m.barrier,tension:m.tension});
    }
  } else if (dimensions.includes("topico") && !dimensions.includes("marca")) {
    // Month, network, country and direction partition each subject topic.
    // Named brands include competitors outside that frozen population.
    const key=x==="topico"?"x":"y";
    for (const topic of study.topicDirection ?? []) {
      checkDirections(original.filter(row=>row[key]===topic.key),topic);
    }
  }
}

export async function cross(c:Session,f:Cross) {
  const study=await fixed(c,f);
  const {b,motives,subjects}=study;
  const [x,y]=f.dimensiones;
  const measure=f.medida;
  if (f.dimensiones.includes("marca") && !subjects) unsupported("marca");
  const result=await readCross(c.db,c.s,f.dimensiones);
  reconcile(result,f.dimensiones,study);
  const topics=result.directory ? topicLabels(c,result.directory.active) : undefined;
  function axis(name:Cross["dimensiones"][number]) {
    const slug=slugger();
    return (value:string)=>{
      if (name==="motivo") return motives.find(({m})=>m.key===value)?.motivo ?? unsupported("motivo");
      if (name==="marca") return mark(subjects?.find(s=>s.key===value) ?? unsupported("marca"));
      if (name==="topico") {
        const topic=topics?.get(value) ?? unsupported("topico");
        c.internal[topic.k]=value;
        return topic;
      }
      return label(slug(value),value);
    };
  }
  const left=axis(x),right=axis(y);
  return dataset(c,f.dimensiones.includes("motivo")?b:{...b,label:"conversacion_recolectada"},
    [dim(x,x==="mes"),dim(y,y==="mes"),num(measure,measure==="saldo"?"count":"mentions")],result.cells.map(cell=>{
      // Mask the entire cell across all five queries. Otherwise another
      // measure or a difference of totals could reconstruct a small count.
      const hidden=[cell.mentions,cell.up,cell.down,cell.tension].some(small);
      const value=measure==="saldo"?cell.up-cell.down:cell[measure];
      return {[x]:left(cell.x),[y]:right(cell.y),[measure]:hidden?null:value};
    }));
}
