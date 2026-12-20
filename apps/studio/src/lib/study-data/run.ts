import { digest, putRef, type Entry } from "@noisia/db/study-book/data-refs";
import { deny,unsupported } from "@noisia/db/study-book/data-scope";
import { dataTools,dataToolNameSchema,type DataToolName, type DataOutput } from "../study-spec/tools";
import { brand,plan } from "./brand";
import { needsStudy } from "./catalog";
import { corpus } from "./corpus";
import { mentions } from "./mentions";
import { filters,safePacket,type Input } from "./project";
import { quotes } from "./quotes";
import { session,type Session,type StudyDataContext } from "./scope";
import { studyOutput } from "./study-output";
import { topics } from "./topics";

const messages:Record<string,string>={
  acceso_denegado:"No tienes acceso a este estudio o a esta marca.",
  entrada_invalida:"Revisa los campos, los límites y las claves locales de la consulta.",
  filtro_no_disponible:"Ese filtro no está disponible en este corte. Usa el periodo original o pide estudio.cruce cuando esté disponible.",
  referencia_cambiada:"La referencia cambió. Actualiza las cifras antes de publicar.",
  instantanea_demasiado_grande:"La lectura excede el tamaño permitido. Acota el periodo o pide menos columnas.",
  demasiadas_filas:"Acota el periodo o selecciona un motivo para ver hasta doscientas filas.",
  no_disponible:"Esta herramienta aún no está disponible.",
};
export function publicError(e:unknown) {
  const code=e instanceof Error && Object.hasOwn(messages,e.message) ? e.message : "lectura_incompleta";
  return Object.assign(new Error(messages[code] ?? "No se pudo comprobar la lectura. Vuelve a intentarlo."),{code});
}

const version=1;
export function reference(name:string,params:unknown,c:Awaited<ReturnType<typeof session>>) {
  const scope={workspace:c.s.workspace,brand:c.s.brand,study:c.s.study ?? null};
  return "q_"+digest({tool:name,tool_version:version,scope,params}).slice(0,12);
}

function dispatch(c:Session,name:DataToolName,p:Record<string,unknown>) {
  switch(name) {
    case "marca.ficha": filters(p,["marca"]); return brand(c);
    case "estudio.plan": filters(p,[]); return plan(c);
    case "corpus.fuentes": return corpus(c,{...p,agrupar_por:"red"});
    case "corpus.total": return corpus(c,p as Input<"corpus.total">);
    case "topicos.mapa": return topics(c,p as Input<"topicos.mapa">);
    case "menciones.buscar": return mentions(c,p as Input<"menciones.buscar">);
    case "citas.candidatas": return quotes(c,p as Input<"citas.candidatas">);
    default: return studyOutput(c,name,p);
  }
}

// Replays never replace the stored snapshot, even when a source has changed.
export async function evaluate(name:DataToolName,input:unknown,ctx:StudyDataContext) {
  if (!Object.hasOwn(dataTools,name) || !dataTools[name].available) throw Error("no_disponible");
  const result=dataTools[name].input.safeParse(input);
  if (!result.success) throw Error("entrada_invalida");
  const p:Record<string,unknown>={...result.data};
  if (needsStudy(name) && (!ctx.scope.studyId || p.estudio!=="actual")) deny();
  if (p.marca!==undefined && p.marca!=="cliente") unsupported();
  const current=await session(ctx);
  if (name.startsWith("corpus.") || name==="topicos.mapa" || name==="menciones.buscar") p.periodo ??= current.period;
  const params={input:p,locale:current.locale};
  const ref=reference(name,params,current);
  const c:Session={...current,ref,internal:{}};
  const output=await dispatch(c,name,p);
  const packet=dataTools[name].output.parse(output);
  if (!packet || typeof packet!=="object" || !("ref" in packet)) throw Error("no_disponible");
  packet.ref=reference(name,{...params,revision:digest([packet,c.internal])},current);
  safePacket(packet);
  const entries:Entry[]=[];
  function store(id:string,snapshot:unknown,internal:Record<string,unknown>,kind:Entry["kind"]) {
    if (Buffer.byteLength(JSON.stringify(snapshot))>Math.floor(262144*0.85)) throw Error("instantanea_demasiado_grande");
    entries.push({ref_id:id,tool:name,tool_version:version,kind,params,snapshot,internal,base:output.base,
      digest:digest({snapshot,internal,base:output.base}),created_by_turn:ctx.turn});
  }
  store(packet.ref,packet,c.internal,"dato");
  if (name==="citas.candidatas" && "items" in output) {
    for (const quote of output.items) store(quote.id,quote,{[quote.id]:c.internal[quote.id]},"cita");
  }
  return {packet,entries,scope:current.s};
}

export async function runStudyDataTool<K extends DataToolName>(name:K,input:unknown,ctx:StudyDataContext):Promise<DataOutput<K>>;
export async function runStudyDataTool(name:string,input:unknown,ctx:StudyDataContext):Promise<unknown>;
export async function runStudyDataTool(name:string,input:unknown,ctx:StudyDataContext) {
  try {
    const key=dataToolNameSchema.safeParse(name.replace("__","."));
    if (!key.success) throw Error("no_disponible");
    const {packet,entries,scope}=await evaluate(key.data,input,ctx);
    await putRef(ctx.database,scope,entries);
    return packet;
  } catch (e) { throw publicError(e); }
}
