import { z } from "zod";
import { baseSchema, countrySchema, focusSchema, periodSchema } from "./base";
import { datasetSchema } from "./dataset";
import { assetIdSchema, localKey, quoteIdSchema, refIdSchema } from "./ref";
import { ruleSchema } from "./theme";
import { chartSpecSchema } from "./chart";
import { findingsSchema, planSchema, storiesSchema, storyListSchema } from "./layers";
import { blockSchema, slideIdSchema, slideSchema } from "./page";
import { gateGroupSchema } from "./gates";

export const wireName = (name: string) => name.replace(".", "__");
export type Scope = { organizationId: string; brandId: string; actorId: string; studyId?: string; workspaceId?: string };
export type Handler = (input: unknown, scope: Scope) => Promise<unknown>;

const name = z.string().trim().min(1).max(160);
const direction = z.enum(["up", "down", "tension"]);
const evidence = z.object({ text: z.string().min(1), network: name, date: name,
  url: z.string().url().optional(), author: name.optional(), country: countrySchema.optional() }).strict();
export const mentionSchema = evidence.extend({
  id: z.string().regex(/^m_[0-9a-f]{12}$/), focus: z.enum(["trata", "de_paso"]),
  engagement: z.object({ interactions: z.number().optional(), views: z.number().optional() }).strict().optional(),
  tags: z.object({ topics: z.array(name), motive: name.optional(), direction: direction.optional(), brand: name.optional() }).strict(),
});
export const quoteSchema = evidence.extend({
  id: quoteIdSchema, translation: z.string().optional(), url: z.string().url(), motive: name,
  direction, verified: z.literal(true), language_fallback: z.literal(true).optional(), why: z.string().min(1),
});
export type Mention = z.infer<typeof mentionSchema>;
export type Quote = z.infer<typeof quoteSchema>;
const packet = z.object({ ref: refIdSchema, base: baseSchema }).strict();
export const filtersSchema = z.object({ periodo: periodSchema, pais: countrySchema, foco: focusSchema,
  red: name, voz: name, idioma: name, marca: name }).partial().strict();
export type F = z.infer<typeof filtersSchema>;
const limit = (max: number) => z.number().int().positive().max(max);
const names = z.array(name).min(1);
const study = { estudio: localKey };
const byMotive = { ...study, motivo: localKey.optional() };
const group = { agrupar_por: z.enum(["nada", "mes", "semana", "red", "pais", "marca", "consulta"]) };
const search = { texto: name.refine(value=>!value.includes("\0")).optional(), direccion: direction.optional(), motivo: localKey.optional(), topico: localKey.optional() };
const signalGroup = { agrupar_por: z.enum(["mes", "red", "consulta"]) };
const dimension = z.enum(["motivo", "marca", "mes", "red", "pais", "topico", "direccion"]);
const dimensions = z.tuple([dimension, dimension]).refine(([a,b]) => a !== b, "Distinct dimensions required");
const measure = z.enum(["mentions", "up", "down", "tension", "saldo"]);
const stratum = z.enum(["mes", "red", "pais", "idioma", "foco", "direccion"]);

// Names only: the shared contract is also imported in the browser. The
// server must implement every reader in its exhaustive dispatch.
type Reader = "brand" | "plan" | "corpus" | "sources" | "topics" | "study" | "mentions" | "quotes" |
  "brands" | "directions" | "cross" | "sample" | "reviews" | "capture" | "engagement" | "sentiment";
type Phase = 1 | 2 | 3 | 4 | 5 | 6;
function tool<S extends z.ZodRawShape, O extends z.ZodTypeAny>(phase: Phase, fields: S, output: O, reader?: Reader) {
  return { phase, reader, input: filtersSchema.extend(fields), output,
    get available() { return !!reader && process.env.NOISIA_STUDY_AGENT_ENABLED === "true"; },
    get reason() { return this.available ? "" : reader ? "El agente de estudios está apagado." :
      "Lector pendiente de la fase " + phase; } };
}
const data = <S extends z.ZodRawShape>(phase: Phase, fields: S, reader?: Reader) => tool(phase, fields, datasetSchema, reader);
export const dataTools = {
  "corpus.total": data(2, group, "corpus"),
  "corpus.fuentes": data(2, {}, "sources"),
  "topicos.mapa": data(2, { orden: z.enum(["peso", "crecimiento"]), limite: limit(40) }, "topics"),
  "topicos.direccion": data(3, { topico: localKey.optional() }, "directions"),
  "estudio.motivos": data(1, { ...study, direccion: direction.optional() }, "study"),
  "estudio.motivo_por_mes": data(1, byMotive, "study"),
  "estudio.motivo_por_red": data(1, byMotive, "study"),
  "estudio.motivo_por_capa": data(1, study, "study"),
  "estudio.motivo_por_marca": data(3, { ...study, marcas: names.max(21) }, "brands"),
  "estudio.motivo_por_topico": data(1, { ...study, motivo: localKey }, "study"),
  "estudio.cruce": data(4, { ...study, dimensiones: dimensions, medida: measure }, "cross"),
  "menciones.buscar": tool(2, { ...search, orden: z.enum(["fecha", "engagement", "probabilidad"]), cursor: z.string().optional(), limite: limit(50) },
    packet.extend({ items: z.array(mentionSchema).max(50), cursor: z.string().optional() }), "mentions"),
  "menciones.muestra": tool(4, { estrato: stratum, n: limit(60) }, packet.extend({ items: z.array(mentionSchema).max(60) }), "sample"),
  "citas.candidatas": tool(2, { ...study, motivo: localKey, direccion: direction.optional(), cortas: z.boolean().optional(), n: limit(12) },
    packet.extend({ items: z.array(quoteSchema).max(12), vacio_por_filtro: z.literal(true).optional() }), "quotes"),
  "citas.captura": tool(6, { cita: quoteIdSchema, estudio: study.estudio.optional() }, assetIdSchema, "capture"),
  "engagement.resumen": data(6, signalGroup, "engagement"),
  "sentimiento.resumen": data(6, signalGroup, "sentiment"),
  "busquedas.serie": data(5, { terminos: names, region: name.optional(), granularidad: name }),
  "resenas.buscar": data(5, { app_o_lugar: name.optional(), tienda: name.optional(), estrellas: limit(5).optional(),
    texto: name.optional(), vista: z.enum(["resenas", "mes"]).optional(), limite: limit(20).optional(),
    cursor: z.string().max(32).optional() }, "reviews"),
  "anuncios.buscar": data(5, { anunciante: name }),
  "geo.preguntar": data(5, { preguntas: names, asistentes: names }),
  "contexto.investigar": data(5, { pregunta: name }),
  "marca.ficha": data(2, { marca: name }, "brand"),
  "estudio.plan": data(2, study, "plan"),
};
export type DataToolName = keyof typeof dataTools;
export const dataToolNameSchema = z.enum(Object.keys(dataTools) as [DataToolName, ...DataToolName[]]);
export type DataOutput<K extends DataToolName> = z.infer<typeof dataTools[K]["output"]>;

const revision = z.number().int().nonnegative().safe();
const base = { base_revision: revision };
const slides = z.array(z.lazy(() => slideIdSchema)).min(1);
const changes = z.enum(["agregar", "reemplazar", "quitar", "mover"]);
const exploration = z.object({ spec: z.lazy(() => chartSpecSchema), destino: name }).strict();
export const styleToolInputs = {
  "estilo.catalogo": z.object({}).strict(), "estilo.tema": z.object({}).strict(),
  "logo.buscar": z.object({ marca: name }).strict(), "icono.buscar": z.object({ termino: name }).strict(),
  "imagen.generar": z.object({ escena: name }).strict(), "fondo.generar": z.object({ lamina: z.lazy(() => slideIdSchema) }).strict(),
};
// Document schemas refer back to data tool names. Bind them at parse time.
export const patchSchema = z.object({
  op: changes, lamina: z.lazy(() => slideIdSchema), bloque: z.string().regex(/^b\d$/).optional(),
  valor: z.lazy(() => z.union([slideSchema, blockSchema])).optional(), posicion: revision.optional(),
}).strict().refine(p => p.op === "mover" ? p.posicion !== undefined : p.op === "quitar" ? !p.valor : !!p.valor);
export type Patch = z.infer<typeof patchSchema>;
export const compositionTools = {
  "plan.proponer": z.lazy(() => planSchema.omit({ status: true })),
  "hallazgos.guardar": z.lazy(() => findingsSchema.extend(base)),
  "pagina.guardar": z.object({ ...base, cambios: z.array(patchSchema).min(1) }).strict(),
  "pagina.leer": z.object({ revision: revision.optional(), laminas: slides.optional() }).strict(),
  "historias.lista": z.lazy(() => storyListSchema.omit({ status: true }).extend(base)),
  "historias.guardar": z.object({ ...base, cambios: z.lazy(() => storiesSchema) }).strict(),
  "exploracion.crear": exploration, "exploracion.ajustar": exploration,
  "exploracion.agregar": exploration, "exploracion.guardar": exploration,
  "correccion.anotar": z.object({ lamina: z.lazy(() => slideIdSchema), porque: name, alcance: z.enum(["este_estudio", "desde_ahora"]) }).strict(),
  "reglas.proponer": z.object({ reglas: z.array(ruleSchema).min(1) }).strict(),
  "pagina.renderizar": z.object({ revision, laminas: slides.max(4), modo: z.enum(["print", "read"]) }).strict(),
  "historias.renderizar": z.object({ revision, historias: names.max(2) }).strict(),
  "compuertas.correr": z.object({ revision, laminas: slides.optional(), grupo: z.lazy(() => z.union([gateGroupSchema, z.literal("todas")])) }).strict(),
};
