import { zodToJsonSchema } from "zod-to-json-schema";
import type { Actor } from "../agent-tools/contract";
import { dataTools, wireName, type Scope, type DataToolName } from "../study-spec/tools";
import { teamScope } from "./scope";

const descriptions: Partial<Record<DataToolName,string>> = {
  "corpus.total":"Cuenta conversación recolectada y compara el periodo anterior. No agrupa por marca.",
  "corpus.fuentes":"Cuenta menciones por red.",
  "topicos.mapa":"Ordena hasta cuarenta tópicos con serie, redes y cuota.",
  "estudio.motivos":"Lee motivos, permisos y direcciones del estudio.",
  "estudio.motivo_por_mes":"Desglosa un motivo o todos por mes y dirección.",
  "estudio.motivo_por_red":"Desglosa los motivos por red.",
  "estudio.motivo_por_capa":"Compara motivos y peso por capa.",
  "estudio.motivo_por_topico":"Encuentra los tópicos de un motivo.",
  "menciones.buscar":"Busca evidencia. Reutiliza el cursor con los mismos filtros.",
  "citas.candidatas":"Busca citas literales verificadas de un motivo.",
  "marca.ficha":"Consulta el sector, mercado y competidores declarados.",
  "estudio.plan":"Consulta el brief público y las preguntas del estudio.",
};
export function needsStudy(name:DataToolName) { return name.startsWith("estudio.") || name==="citas.candidatas"; }
export function studyDataTools(actor:Actor,scope:Scope) {
  try { teamScope(actor,scope); } catch { return []; }
  return (Object.keys(dataTools) as DataToolName[]).flatMap(name=>{
    const tool=dataTools[name];
    if (!tool.available || !descriptions[name] || needsStudy(name) && !scope.studyId) return [];
    return [{name:wireName(name),description:descriptions[name]+" Usa estudio «actual», marca «cliente» y claves locales del resultado.",
      input_schema:{...zodToJsonSchema(tool.input,{$refStrategy:"none"}),type:"object" as const}}];
  });
}
