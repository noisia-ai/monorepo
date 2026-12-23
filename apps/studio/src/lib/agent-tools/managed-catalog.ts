import { composerEnabled,composerTools,ongoing } from "../study-agent/catalog";
import { publicSource } from "./public-source";
export { publicSource } from "./public-source";
import { COUNTRY_CATALOG } from "@/lib/country-catalog";
import { BRIEF_TEMPLATES } from "@/lib/engagements/brief-templates";
import { onboardingSheetValue } from "@/lib/onboarding/sheet-values";
import { ONBOARDING_BRAND_FIELDS, onboardingBriefFields } from "@/lib/onboarding/field-catalog";
import { Refusal } from "./contract";
import { plan, readingPlan } from "./insights/plan";
import { z } from "zod";
import { zodToJsonSchema } from "zod-to-json-schema";
import { catalog, toolConversation } from "./index";
import { check, digest, name, revision, type Actor, type Draft, type Grant } from "./contract";
import { canCreateBrandOrTheme } from "@/lib/auth/roles";
import { onboardingField, onboardingFieldTakesProposals } from "@/lib/onboarding/field-catalog";
import type { CustomTool } from "./managed-transport";
import type { Result } from "./managed-turn";

const basic = new Set(["material.leer", "material.buscar", "marca.buscar", "marca.proponer_valores",
  "marca.pedir_tarjeta", "marca.crear", "brief.leer", "brief.escribir_seccion", "brief.marcar_hueco"]);
const paid = z.enum(["web.investigar", "marca.proponer_contexto"]);
type Step = z.infer<typeof paid>;
export const suggestion = z.object({
  campo:name, valor:z.union([z.string().trim().min(1).max(4000),z.array(name).max(24)]),
  origen:z.enum(["llamada","web"]), referencia:name, template:name
}).strict();
const proposalFields = ONBOARDING_BRAND_FIELDS.filter(f=>onboardingFieldTakesProposals(f) && f.key!=="organization_name");
const sourceKeys = proposalFields.map(f=>f.key);
const lists = new Set(["competitors","report_competitors"]);
const publicFields = (kind:string)=>onboardingBriefFields(kind).filter(f=>!f.internal && onboardingFieldTakesProposals(f));
const briefGuide = BRIEF_TEMPLATES.map(t=>{
  const fields=publicFields(t.key);
  return t.key+" — "+[...new Set(fields.map(f=>f.section))].map(section=>
    section+" ("+fields.filter(f=>f.section===section).map(f=>{
      const name=f.key.slice(6);
      return name+"="+(lists.has(name)?"lista de textos":f.options?(f.kind==="single"?"una opción":"lista")+" ["+f.options.join("|")+"]":"texto");
    }).join(", ")+")").join("; ");
}).join("\n");
const clueFields={
  pista:z.string().trim().min(2).max(96).regex(/^(?:https?:\/\/)?[\p{L}\p{M}\p{N} &’'.-]+\/?$/u)
    .refine(value=>value.replace(/\D/gu,"").length<7).optional().describe("Tramo literal del último mensaje de la persona, hasta 96 caracteres, sólo para web.investigar. Repite la misma pista en ambos pasos."),
  pais:z.string().regex(/^[A-Z]{2}$/u).optional().describe("Código ISO de dos letras mayúsculas opcional, por ejemplo MX. Puede acompañar a pista. No sustituye la pista literal.")
};
const special = {
  "marca.pedir_pista": ["Detén la siguiente tarjeta sólo cuando necesites identificar la marca.", z.object({
    motivo: z.literal("identidad") })],
  "brief.proponer_cambio":["Propón un solo campo público del brief para revisión humana. Usa la referencia de una llamada adjunta o una fuente web devuelta.",
    suggestion.omit({template:true}).extend({base:revision})],
  "costo.cotizar_paso": ["Cotiza la operación para esta ficha antes de pedirla.", z.object({
    paso: paid.describe("web.investigar para identificar y llenar la ficha. marca.proponer_contexto sólo cuando existe un brief aprobado. La ficha no requiere ese segundo paso."),
    entradaPreparada: name.describe("Para web.investigar copia publicName, sin la pista. Para marca.proponer_contexto copia brief, nunca el nombre de marca."), base: revision, ...clueFields })],
  "web.investigar": ["Acota el nombre público con la misma pista literal del mensaje actual que usaste al estimar.", z.object({
    marca: name, objetivo: z.enum(["alta","alias","sitio","cuentas","categoria"]).default("alta"),
    ...clueFields })],
  "web.guardar_fuente": ["Asocia una referencia devuelta por la investigación a un campo de la ficha.", z.object({
    resultado: name.describe("Clave de referencias devuelta, por ejemplo fuente-1."), campo: z.enum(sourceKeys as [string,...string[]]).describe("Asocia la fuente antes de proponer el valor. Usa un campo de marca por llamada."), elemento: name.optional(), base: revision })],
  "marca.proponer_contexto": ["Propón contexto sin aplicarlo al mapa, desde el brief aprobado.", z.object({
    brief: name, base: revision, enfoque: z.enum(["consumption","position"]) })]
} as const;
const wire = (s: string) => s.replace(".", "__");
const eligible = (actor: Actor) => actor.status === "active" && actor.userType === "noisia_internal" && canCreateBrandOrTheme(actor.primaryRole);
function list(actor: Actor) {
  if (!eligible(actor)) return [];
  const common = catalog(actor).filter(t => basic.has(t.nombre)).map(t => ({ name: t.nombre, description: t.title, schema: t.entrada }));
  return common.length ? [...common, ...Object.entries(special).filter(([key])=>key!=="brief.proponer_cambio" || process.env.NOISIA_AGENT_BRIEF_ENABLED==="true").map(([name, [description, schema]]) =>
    ({ name, description, schema: schema.extend({ modo: z.enum(["conciso","detallado"]).default("conciso") }).strict() }))] : [];
}
function inputSchema(def:ReturnType<typeof list>[number]){
  const schema=zodToJsonSchema(def.schema, { $refStrategy: "none" });
  const properties="properties" in schema?schema.properties:undefined;
  if(properties && def.name==="brief.escribir_seccion"){
    Object.assign(properties.respuestas!,{description:"Campos de la plantilla activa, sin prefijo brief; con seccion, sólo los de esa sección. "+briefGuide});
    Object.assign(properties.seccion!,{description:"Opcional. Omítela para escribir en una sola llamada campos de varias secciones; con ella, sólo los de esa sección de la plantilla activa."});
  }
  if(properties && def.name==="brief.marcar_hueco"){
    Object.assign(properties.huecos!,{description:"Todos los faltantes del brief en una sola llamada y una sola revisión. Úsala en lugar de campo y motivo cuando haya más de uno."});
    Object.assign(properties.campo!,{description:"Un solo faltante. No lo combines con huecos."});
  }
  if(properties && def.name==="marca.proponer_valores")
    Object.assign(properties.cambios!,{description:"Usa directamente para la ficha. Un valor que viene de la web lleva antes su fuente guardada. Un valor que la persona escribió en la conversación no necesita fuente ni cita: proponlo tal cual. countries es una lista ISO. "+proposalFields.map(f=>f.key+"="+f.kind).join(", ")});
  return {...schema,type:"object" as const};
}
export function onboardingTools(actor: Actor): CustomTool[] {
  return list(actor).map(def => ({
    name: wire(def.name), description: def.description, type: "custom",
    input_schema: inputSchema(def)
  }));
}

export type Research = { summary: string; aliases: string[]; competitors: string[]; notes: string;
  sources: Array<{ title: string; url: string }>; assumptions: string[] };
export type ManagedContext = {
  actor: Actor; grant: Grant; draft: Draft; publicName?: string;
  personMessage?:string;
  quote(step: Step,hint?:string, country?:string): Promise<{ cap: number; revision?: number }>;
  research(cap: number, key: string,hint?:string, country?:string): Promise<Research>;
  context(cap: number, key: string, revision: number): Promise<unknown>;
  persist(before: Draft, next: Draft, key: string, sources: Record<string, string>): Promise<void>;
};
export function consultationTool(analyst=false): CustomTool {
  const schema = (analyst ? plan : readingPlan).extend({
    intent: plan.shape.intent.describe("summary: volumen y tendencia; change: comparar periodos; topics: temas; mentions: buscar menciones; position: postura; report: informe publicado; weekday: día de la semana; clarify: pedir precisión antes de consultar."),
    period: plan.shape.period.describe("Usa screen para el periodo de la pantalla si no se pide otro."),
    network: plan.shape.network.describe("Red solicitada o cadena vacía para mantener el filtro actual."),
    country: plan.shape.country.describe("Código ISO de dos letras mayúsculas o cadena vacía. Por ejemplo MX para México."),
    term: plan.shape.term.describe("Sólo para mentions, copia un fragmento literal de la pregunta. Para cualquier otro intent usa cadena vacía."),
  });
  return { type: "custom", name: "datos__consultar", description: "Planifica una consulta autorizada sin SQL ni identificadores.",
    input_schema: { ...zodToJsonSchema(schema, { $refStrategy: "none" }), type: "object" } };
}
export function studyTools(actor:Actor,legacyEdition=false):CustomTool[]{
  const legacy=catalog(actor).filter(t=>t.nombre.startsWith("estudio.")).map<CustomTool>(t=>({
    name:wire(t.nombre),description:t.title,type:"custom",
    input_schema:{...zodToJsonSchema(t.entrada,{$refStrategy:"none"}),type:"object"}
  }));
  if(legacyEdition || !composerEnabled() || !legacy.length || actor.userType==="client")return legacy;
  return [...legacy.filter(t=>ongoing.has(t.name)),...composerTools(actor)];
}

export type ToolMemory = {
  briefDraft?:{turn:string;proposal:z.infer<typeof import("./brief-session").proposalInput>};
  briefField?:{turn:string;field:string};
  fileResult?:{turn:string;data:import("./sandbox").Aggregate};
  readPlan?:{turn:string;plan:import("./insights/plan").Plan};
  prepare?:string;
  study?:import("./study-service").StudyMemory;
  suggestions?: z.infer<typeof suggestion>[];
  gaps?: Draft["gaps"];
  quote?: { paso: Step; country?: string; cap: number; scope: string; revision?: number; until: number };
  sources?: Record<string, { title: string; url: string }>;
  fields?: Record<string, string>;
  identity?: string;
  calls?: Record<string, number>;
};

const source = z.object({ title: z.string().max(240), url: z.string().max(2048) }).strict();
const discovery = z.object({ summary: z.string(), aliases: z.array(z.string()), competitors: z.array(z.string()),
  notes: z.string(), assumptions: z.array(z.string()), sources: z.array(source).max(20) }).strict();

function reject(codigo:string,details:Record<string,unknown>={}):Result{
  return {error:true,data:{codigo,...details}};
}

export async function onboardingCall(event: { id: string; name: string; input: unknown }, memory: ToolMemory,
  load: () => Promise<ManagedContext>): Promise<Result> {
  try {
    const ctx = await load();
    const { actor, grant, draft } = ctx;
    check(eligible(actor) && actor.id === grant.actorId && grant.thread === draft.thread &&
      grant.organizationId === draft.organizationId && grant.edit, "sin_acceso");
    const def = list(actor).find(t => wire(t.name) === event.name);
    check(def, "sin_acceso");
    const valid=def.schema.safeParse(event.input);
    if(!valid.success){
      const issue=valid.error.issues[0]!;
      if (issue.code==="unrecognized_keys") return reject("campo_no_admitido",{permitidos:Object.keys(def.schema.shape)});
      if(issue.code==="invalid_enum_value")return reject("campo_no_admitido",{permitidos:issue.options});
      return reject("tipo_invalido",{campo:String(issue.path[0]??"entrada"),esperado:
        issue.code==="invalid_type"?issue.expected:issue.path[0]==="pais"?"ISO de dos letras mayúsculas":"Usa el formato y los límites del esquema."});
    }
    const data = valid.data as Record<string, unknown>;
    const base = draft.revision;
    if ("base" in data && base!==data.base) {
      // Several writes sent together read the same revision, and the first one to land makes the rest look stale.
      // A brief write is still sound when none of the fields it writes changed after the revision it read.
      const read=data.base, answers=data.respuestas;
      const untouched=def.name==="brief.escribir_seccion" && typeof read==="number" && read<base && typeof answers==="object" && answers!==null
        && Object.keys(answers).every(campo=>(draft.sheet["brief."+campo]?.seq??0)<=read);
      if(!untouched)return reject("base_vieja",{revision:base});
      data.base=base;
    }
    if(def.name==="marca.proponer_valores"){
      for(const {campo,valor} of data.cambios as {campo:string;valor:unknown}[]){
        const f=proposalFields.find(x=>x.key===campo);
        if(!f)return reject("campo_no_admitido",{permitidos:sourceKeys});
        if("issue" in onboardingSheetValue(f,valor))return reject("tipo_invalido",{campo,esperado:f.kind==="countries"?"lista de códigos ISO de dos letras":f.kind,min:f.min,max:f.max});
      }
    }
    if(def.name==="brief.escribir_seccion"){
      // Without a section the answers may belong to any of them.
      const fields=publicFields(draft.template), section=data.seccion===undefined?fields:fields.filter(f=>f.section===data.seccion);
      if (!section.length)return reject("seccion_no_admitida",{permitidas:[...new Set(fields.map(f=>f.section))]});
      if(data.brief!==draft.brief)return reject("entrada_preparada_distinta",{esperado:"brief"});
      const answers=data.respuestas as Record<string,string|string[]>;
      for(const [campo,raw] of Object.entries(answers)){
        const f=section.find(f=>f.key==="brief."+campo);
        if(!f)return reject("campo_no_admitido",{permitidos:section.map(x=>x.key.slice(6))});
        const v=lists.has(campo)&&Array.isArray(raw)?raw.join("; "):f.kind==="single"&&typeof raw==="string"?[raw]:raw;
        if ((f.kind==="single" && (!Array.isArray(v)||v.length!==1)) ||
            "issue" in onboardingSheetValue(f,f.kind==="single"?v[0]:v))
          return reject("tipo_invalido",{campo,esperado:f.kind,permitidos:f.options});
        answers[campo]=v;
      }
    }
    const key = digest([draft.thread, event.id]);
    if (def.name === "marca.pedir_pista") return { data: { estado: "pista" }, clue: true };
    if (def.name === "marca.crear") {
      // Only a real, linked result of the server's person-only final form is recoverable.
      check(draft.created && data.ficha === draft.created, "requiere_envio");
      return { data: { marca: draft.created, estado: "creada" } };
    }
    if (def.name === "brief.proponer_cambio") {
      const {base:_base,modo:_mode,...values}=data;
      const item=suggestion.parse({...values, template:draft.template});
      const {briefTemplateFor,briefAnswerIssues}=await import("@/lib/engagements/brief");
      const template=briefTemplateFor(draft.template,draft.version);
      check(template && template.sections.some(section=>!section.internal && section.fields.some(f=>f.key===item.campo))
        && !briefAnswerIssues(template,{[item.campo]:item.valor}).length);
      if(item.origen==="web") check(memory.identity===ctx.publicName && memory.sources
        && Object.hasOwn(memory.sources,item.referencia) && publicSource(memory.sources[item.referencia]!.url));
      else check(grant.materials.some(m=>m.title===item.referencia && m.transcript));
      const queue=memory.suggestions??=[];
      check(queue.length<40);
      if(!queue.some(v=>digest(v)===digest(item))) queue.push(item);
      return {data:{estado:"pendiente",campo:item.campo,origen:item.origen}};
    }
    if (basic.has(def.name)) {
      draft.gaps = { ...memory.gaps };
      for (const field of Object.keys(draft.gaps)) {
        if (draft.sheet[field]?.source === "person") delete draft.gaps[field];
      }
      const before = structuredClone(draft);
      const runner = toolConversation(draft, { actor: async () => actor, access: async () => grant });
      const result = await runner.run(key, { herramienta: def.name, entrada: data });
      if (result.estado !== "done") return { error: true, data: { codigo: result.codigo, mensaje: result.mensaje } };
      if (draft.revision !== base) await ctx.persist(before, draft, key, memory.identity === ctx.publicName ? memory.fields ?? {} : {});
      memory.gaps = draft.gaps;
      return { data: result.resultado };
    }
    const web=def.name==="web.investigar" || data.paso==="web.investigar";
    if(def.name==="costo.cotizar_paso" && data.entradaPreparada!==(web?ctx.publicName:draft.brief))
      return reject("entrada_preparada_distinta",{esperado:web?"publicName":"brief",ayuda:web?"Copia el nombre público sin la pista.":"Usa el brief aprobado. Para la ficha llama a marca__proponer_valores."});
    const hint=web ? data.pista as string|undefined : undefined;
    if(hint && !ctx.personMessage?.includes(hint))return reject("pista_no_literal",{ayuda:"Copia un tramo del último mensaje de la persona."});
    const country = (data.pais as string | undefined)
      ?? (def.name === "web.investigar" ? memory.quote?.country : undefined);
    if (country && (!web || !COUNTRY_CATALOG.some(item => item.code === country))) {
      return reject("pais_invalido", {ayuda:"Usa un país ISO de dos letras sólo al investigar en la web."});
    }
    // Preserve existing quote and operation identities when no country was supplied.
    const market = country ? [{ country }] : [];
    const scope = digest([actor.id, draft.thread, draft.organizationId, draft.sheet, base, ctx.publicName,
      ...(hint?[hint]:[]), ...market]);
    if (def.name === "costo.cotizar_paso") {
      const paso = paid.parse(data.paso);
      if(!web && data.pista)return reject("pista_solo_web");
      const quote = await ctx.quote(paso,hint,country);
      check(Number.isSafeInteger(quote.cap) && quote.cap > 0);
      memory.quote = { ...quote, paso, country, scope, until: Date.now() + 300000 };
      return { data: { estado: "cotizado", vigencia: memory.quote.until } };
    }
    if (def.name === "web.guardar_fuente") {
      const ref = String(data.resultado);
      const field = onboardingField(String(data.campo), draft.template);
      check(field && field.key !== "organization_name" && onboardingFieldTakesProposals(field));
      const match = memory.identity === ctx.publicName && memory.sources && Object.hasOwn(memory.sources, ref) && memory.sources[ref];
      if(!match || !publicSource(match.url))return reject("fuente_no_disponible",{ayuda:"Usa una clave de referencias de la última investigación de esta marca."});
      (memory.fields ??= {})[field.key] = match.url;
      return { data: { campo: field.key, dominio: new URL(match.url).hostname,
        ...(data.modo === "detallado" ? { titulo: match.title, enlaceSeguro: match.url } : {}) } };
    }
    const q = memory.quote;
    if(!q||q.paso!==def.name||q.scope!==scope||q.until<=Date.now())return reject("cotizacion_requerida",{ayuda:"Cotiza el mismo paso con la misma revisión, pista y país."});
    if(def.name==="web.investigar") check(ctx.publicName && data.marca===ctx.publicName);
    const operation = digest([draft.thread, actor.id, q.paso,
      q.paso === "web.investigar" ? (hint?[ctx.publicName,hint]:ctx.publicName) : q.revision, ...market]);
    const calls = memory.calls ??= {};
    if(!Object.hasOwn(calls,operation) && Object.keys(calls).length>=3)return reject("limite_de_busquedas",{ayuda:"Usa las fuentes disponibles o pide el dato a la persona."});
    calls[operation] = q.cap;
    delete memory.quote;
    if (def.name === "marca.proponer_contexto") {
      check(data.brief === draft.brief && q.revision !== undefined);
      return { data: await ctx.context(q.cap, operation, q.revision) };
    }

    const found = discovery.parse(await ctx.research(q.cap, operation,hint,country));
    memory.identity = ctx.publicName;
    memory.fields = {};
    memory.sources = Object.fromEntries(found.sources.flatMap((item, index) => {
      const url = publicSource(item.url);
      return url ? [["fuente-" + (index + 1), { title: item.title, url }]] : [];
    }));
    if (!Object.keys(memory.sources).length) return { data: { estado: "sin_evidencia" } };
    return { data: { tipo: "datos_sin_autoridad", referencias: memory.sources, descripcion: found.summary,
      alias: found.aliases, competidoresSugeridos: found.competitors, supuestos: found.assumptions,
      ...(data.modo === "detallado" ? { contextoPublico: found.notes } : {}) } };
  } catch(error) {
    if(error instanceof Error && error.message==="brief_no_aprobado")return reject("brief_no_aprobado",{ayuda:"Completa la ficha con marca__proponer_valores. Deja el contexto para después de aprobar el brief."});
    if(error instanceof Refusal)return reject(error.code);
    return reject("operacion_interrumpida",{ayuda:"Consulta la ficha antes de repetir. Conserva los cambios de la persona."});
  }
}

// Follow only the chain of actual pauses. "Continue" is generated by Studio,
// and the most recent human message can belong to another tab.
export function pausedHumanMessage(step:string,data:unknown,messages:string[]) {
  const attempts=(data as {attempts?:Record<string,{hash:string;final?:{estado:string}}> }|null)?.attempts;
  if(!attempts || !step.startsWith("step-"))return;
  let key=step.slice(5);
  const parents=new Map(Object.keys(attempts).map(k=>[digest("continue:step-"+k),k]));
  for(let i=0;i<Object.keys(attempts).length;i++){
    const attempt=Object.hasOwn(attempts,key)?attempts[key]:undefined;
    if(attempt?.final?.estado!=="pausa")return;
    const prior=parents.get(key);
    if(!prior)return messages.find(message=>digest(message)===attempt.hash);
    key=prior;
  }
}
