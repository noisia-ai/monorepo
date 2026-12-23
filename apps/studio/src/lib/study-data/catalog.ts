import { zodToJsonSchema } from "zod-to-json-schema";
import type { Actor } from "../agent-tools/contract";
import { dataTools, wireName, type Scope, type DataToolName } from "../study-spec/tools";
import { teamScope } from "./scope";

const descriptions: Partial<Record<DataToolName,string>> = {
  "corpus.total":"Cuenta conversación recolectada y compara el periodo anterior. No agrupa por marca.",
  "corpus.fuentes":"Cuenta menciones por red.",
  "topicos.mapa":"Ordena hasta cuarenta tópicos con serie, redes y cuota.",
  "topicos.direccion":"Dirección del estudio por tópico, incluso sin motivo. topico opcional usa t01… de topicos.mapa. Columnas topico, mentions, up, down, tension y saldo (up menos down). Puntero q_<hex>.saldo[topico=t01].",
  "estudio.motivo_por_marca":"Matriz del estudio. Pide marcas por nombre del estudio o clave (cliente, s02, s03…). Devuelve motivo (m01… de estudio.motivos), marca, mentions, up, down, tension y saldo. Puntero q_<hex>.saldo[motivo=m01,marca=cliente].",
  "estudio.cruce":"Dos dimensiones distintas y una medida. motivo m01…, marca cliente o s02…, topico t01…, mes AAAA-MM, red y pais con clave normalizada, direccion up, down o tension. Devuelve esas dos columnas y mentions, up, down, tension o saldo según medida. Copia k de cada dimensión, por ejemplo q_<hex>.mentions[motivo=m01,red=web].",
  "menciones.muestra":"Sólo equipo. Para filtrar por la marca propia usa marca «cliente». Reparte n (máximo 60 en total) por estrato entre redes, meses, países, idiomas, focos o direcciones. Devuelve ref, base e items con id m_<hex>, text, network, date, country, focus y tags. No es tabla, cita ni fuente de cifras publicables.",
  "estudio.motivos":"Lee motivos, permisos y direcciones del estudio.",
  "estudio.motivo_por_mes":"Desglosa un motivo o todos por mes y dirección.",
  "estudio.motivo_por_red":"Desglosa los motivos por red.",
  "estudio.motivo_por_capa":"Compara motivos y peso por capa.",
  "estudio.motivo_por_topico":"Encuentra los tópicos de un motivo.",
  "menciones.buscar":"Busca evidencia. Sin periodo se busca en todo el corte del estudio, incluso con texto. Consulta base.period y especifica periodo con from y to para buscar otros tramos. Reutiliza el cursor con los mismos filtros. Para filtrar por la marca propia usa marca «cliente».",
  "citas.candidatas":"Busca citas literales verificadas de un motivo. Para historias usa cortas=true y pide pais sólo si el brief lo exige. Devuelve originales del corpus de hasta 260 caracteres.",
  "resenas.buscar":"Reseñas y marketplaces. app_o_lugar busca literalmente en el título disponible, tienda por dominio o plataforma, texto literal y estrellas de 1 a 5. Vista resenas devuelve resena (r01…), fecha, tienda, texto y estrellas, hasta 20 con cursor. Vista mes devuelve mes (AAAA-MM), mentions y promedio estrellas con al menos cinco reseñas calificadas, sin cursor ni limite.",
  "engagement.resumen":"Suma interacciones y vistas reportadas por mes (AAAA-MM), red (clave normalizada) o consulta (c01…, sólo equipo). Cada suma requiere cinco publicaciones que reporten esa medida. Si queda una sola celda pequeña, se oculta otra suma de la misma medida para impedir calcularla por diferencia. null indica un dato ausente u oculto. engagement_networks enumera las redes con interacciones.",
  "sentimiento.resumen":"Cuenta positivas, neutras y negativas que trae el corpus por mes (AAAA-MM), red (clave normalizada) o consulta (c01…, sólo equipo). Sin datos devuelve filas vacías. Redes en base.sources.",
  "citas.captura":"Pasa una cita verificada c_ de citas.candidatas del estudio actual. Devuelve una tarjeta PNG anonimizada como clave a_ para image_1 de quote_capture.",
  "marca.ficha":"Consulta el sector, mercado y competidores declarados. Usa marca «cliente».",
  "estudio.plan":"Consulta el brief público y las preguntas del estudio.",
};
export function needsStudy(name:DataToolName) { return name.startsWith("estudio.") || name==="citas.candidatas" || name==="citas.captura" || name==="topicos.direccion" || name==="menciones.muestra"; }
export function studyDataTools(actor:Actor,scope:Scope) {
  try { teamScope(actor,scope); } catch { return []; }
  return (Object.keys(dataTools) as DataToolName[]).flatMap(name=>{
    const tool=dataTools[name];
    if (!tool.available || !descriptions[name] || needsStudy(name) && !scope.studyId) return [];
    const hint="estudio" in tool.input.shape ? " Usa estudio «actual»." : "";
    return [{name:wireName(name),description:descriptions[name]+hint,
      input_schema:{...zodToJsonSchema(tool.input,{$refStrategy:"none"}),type:"object" as const}}];
  });
}
