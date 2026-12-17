import { plan } from "./insights/plan";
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
const clueFields={
  pista:z.string().trim().min(2).max(96).regex(/^(?:https?:\/\/)?[\p{L}\p{M}\p{N} &’'.-]+\/?$/u)
    .refine(value=>value.replace(/\D/gu,"").length<7).optional(),
  pais:z.string().regex(/^[A-Z]{2}$/u).optional()
};
const special = {
  "marca.pedir_pista": ["Detén la siguiente tarjeta sólo cuando necesites identificar la marca.", z.object({
    motivo: z.literal("identidad") })],
  "brief.proponer_cambio":["Propón un solo campo público del brief para revisión humana. Usa la referencia de una llamada adjunta o una fuente web devuelta.",
    suggestion.omit({template:true}).extend({base:revision})],
  "costo.cotizar_paso": ["Cotiza la operación para esta ficha antes de pedirla.", z.object({
    paso: paid, entradaPreparada: name, base: revision, ...clueFields })],
  "web.investigar": ["Acota el nombre público con la misma pista literal del mensaje actual que usaste al estimar.", z.object({
    marca: name, objetivo: z.enum(["alta","alias","sitio","cuentas","categoria"]).default("alta"),
    ...clueFields })],
  "web.guardar_fuente": ["Asocia una referencia devuelta por la investigación a un campo de la ficha.", z.object({
    resultado: name, campo: name, elemento: name.optional(), base: revision })],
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
export function onboardingTools(actor: Actor): CustomTool[] {
  return list(actor).map(def => ({
    name: wire(def.name), description: def.description, type: "custom",
    input_schema: { ...zodToJsonSchema(def.schema, { $refStrategy: "none" }), type: "object" }
  }));
}

export type Research = { summary: string; aliases: string[]; competitors: string[]; notes: string;
  sources: Array<{ title: string; url: string }>; assumptions: string[] };
export type ManagedContext = {
  actor: Actor; grant: Grant; draft: Draft; publicName?: string;
  personMessage?:string;
  quote(step: Step,hint?:string): Promise<{ cap: number; revision?: number }>;
  research(cap: number, key: string,hint?:string): Promise<Research>;
  context(cap: number, key: string, revision: number): Promise<unknown>;
  persist(before: Draft, next: Draft, key: string, sources: Record<string, string>): Promise<void>;
};
export function consultationTool(): CustomTool {
  const schema = plan.extend({
    intent: plan.shape.intent.describe("summary: volumen y tendencia; change: comparar periodos; topics: temas; mentions: buscar menciones; position: postura; report: informe publicado; weekday: día de la semana; clarify: pedir precisión antes de consultar."),
    period: plan.shape.period.describe("Usa screen para el periodo de la pantalla si no se pide otro."),
    network: plan.shape.network.describe("Red solicitada o cadena vacía para mantener el filtro actual."),
    country: plan.shape.country.describe("Código ISO de dos letras mayúsculas o cadena vacía. Por ejemplo MX para México."),
    term: plan.shape.term.describe("Sólo para mentions, copia un fragmento literal de la pregunta. Para cualquier otro intent usa cadena vacía."),
  });
  return { type: "custom", name: "datos__consultar", description: "Planifica una consulta autorizada sin SQL ni identificadores.",
    input_schema: { ...zodToJsonSchema(schema, { $refStrategy: "none" }), type: "object" } };
}
export function studyTools(actor:Actor):CustomTool[]{
  return catalog(actor).filter(t=>t.nombre.startsWith("estudio.")).map(t=>({
    name:wire(t.nombre),description:t.title,type:"custom",
    input_schema:{...zodToJsonSchema(t.entrada,{$refStrategy:"none"}),type:"object"}
  }));
}

export type ToolMemory = {
  fileResult?:{turn:string;data:import("./sandbox").Aggregate};
  readPlan?:{turn:string;plan:import("./insights/plan").Plan};
  prepare?:string;
  study?:import("./study-service").StudyMemory;
  suggestions?: z.infer<typeof suggestion>[];
  gaps?: Draft["gaps"];
  quote?: { paso: Step; cap: number; scope: string; revision?: number; until: number };
  sources?: Record<string, { title: string; url: string }>;
  fields?: Record<string, string>;
  identity?: string;
  calls?: Record<string, number>;
};

export function publicSource(raw: string) {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password || url.port ||
      !/^[a-z0-9.-]+\.[a-z]{2,}$/u.test(url.hostname) || /\.(?:local|internal)$/u.test(url.hostname)) return;
    return url.origin + url.pathname;
  } catch { return; }
}

const source = z.object({ title: z.string().max(240), url: z.string().max(2048) }).strict();
const discovery = z.object({ summary: z.string(), aliases: z.array(z.string()), competitors: z.array(z.string()),
  notes: z.string(), assumptions: z.array(z.string()), sources: z.array(source).max(20) }).strict();

export async function onboardingCall(event: { id: string; name: string; input: unknown }, memory: ToolMemory,
  load: () => Promise<ManagedContext>): Promise<Result> {
  try {
    const ctx = await load();
    const { actor, grant, draft } = ctx;
    check(eligible(actor) && actor.id === grant.actorId && grant.thread === draft.thread &&
      grant.organizationId === draft.organizationId && grant.edit, "sin_acceso");
    const def = list(actor).find(t => wire(t.name) === event.name);
    check(def, "sin_acceso");
    const data = def.schema.parse(event.input) as Record<string, unknown>;
    const base = draft.revision;
    if ("base" in data) check(base === data.base, "revision_cambio");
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
    const hint=(data.pista??data.pais) as string|undefined;
    if(hint){
      check(!(data.pais && data.pista) && ctx.personMessage?.includes(hint));
      check(def.name==="web.investigar" || (def.name==="costo.cotizar_paso" && data.paso==="web.investigar"));
    }
    const scope = digest([actor.id, draft.thread, draft.organizationId, draft.sheet, base, ctx.publicName,...(hint?[hint]:[])]);
    if (def.name === "costo.cotizar_paso") {
      const paso = paid.parse(data.paso);
      check(data.entradaPreparada === (paso === "web.investigar" ? ctx.publicName : draft.brief));
      const quote = await ctx.quote(paso,hint);
      check(Number.isSafeInteger(quote.cap) && quote.cap > 0);
      memory.quote = { ...quote, paso, scope, until: Date.now() + 300000 };
      return { data: { estado: "cotizado", vigencia: memory.quote.until } };
    }
    if (def.name === "web.guardar_fuente") {
      const ref = String(data.resultado);
      const field = onboardingField(String(data.campo), draft.template);
      check(field && field.key !== "organization_name" && onboardingFieldTakesProposals(field));
      const match = memory.identity === ctx.publicName && memory.sources && Object.hasOwn(memory.sources, ref) && memory.sources[ref];
      check(match && publicSource(match.url));
      (memory.fields ??= {})[field.key] = match.url;
      return { data: { campo: field.key, dominio: new URL(match.url).hostname,
        ...(data.modo === "detallado" ? { titulo: match.title, enlaceSeguro: match.url } : {}) } };
    }
    const q = memory.quote;
    check(q && q.paso === def.name && q.scope === scope && q.until > Date.now());
    if(def.name==="web.investigar") check(ctx.publicName && data.marca===ctx.publicName);
    const operation = digest([draft.thread, actor.id, q.paso,
      q.paso === "web.investigar" ? (hint?[ctx.publicName,hint]:ctx.publicName) : q.revision]);
    const calls = memory.calls ??= {};
    check(Object.hasOwn(calls, operation) || Object.keys(calls).length < 3);
    calls[operation] = q.cap;
    delete memory.quote;
    if (def.name === "marca.proponer_contexto") {
      check(data.brief === draft.brief && q.revision !== undefined);
      return { data: await ctx.context(q.cap, operation, q.revision) };
    }

    const found = discovery.parse(await ctx.research(q.cap, operation,hint));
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
  } catch {
    return { error: true, data: { codigo: "no_disponible", ayuda: "Relee la ficha y revisa los campos y la cotización." } };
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
