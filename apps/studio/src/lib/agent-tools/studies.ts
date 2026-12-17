import { z } from "zod";
import { check, tool, type Actor } from "./contract";
import { canApproveAnalysis } from "@/lib/auth/roles";

export const studyEnabled = () =>
  process.env.NOISIA_AGENT_ENABLED === "true" && process.env.NOISIA_AGENT_STUDIES_ENABLED === "true";
export function studyAccess(actor: Actor | undefined, name: string) {
  return (
    studyEnabled() &&
    actor?.status === "active" &&
    (actor.userType === "client"
      ? name === "estudio.leer"
      : actor.userType === "noisia_internal" && canApproveAnalysis(actor.primaryRole))
  );
}
const revision = z.number().int().positive();
const chapter = z.union([z.literal(1), z.literal(2)]);
const section = z.union([z.literal(0), chapter]);
const line = z.string().trim().min(3).max(115);
const common = { revision };
const specs = {
  preparar: {
    pregunta: z.string().trim().min(3).max(400),
    sujeto: z.string().trim().min(1).max(180).optional(),
    brief: z.string().trim().min(1).max(200).optional(),
    metodo: z.literal("tb").default("tb"),
  },
  ejecutar: { accion: z.enum(["cotizar", "iniciar", "continuar", "medir", "estado"]) },
  componer: {
    accion: z.enum(["cotizar", "escribir"]),
    seccion: section.optional(),
    revision: revision.optional(),
  },
  renderizar: { ...common, formato: z.enum(["html", "pdf", "pptx"]).default("html") },
  publicar: { ...common, accion: z.enum(["publicar", "retirar"]).optional() },
  titular: { ...common, capitulo: chapter, clase: z.enum(["descriptivo", "hallazgo"]) },
  verificar: common,
  verbatims: { ...common, capitulo: chapter },
  versionar: {
    ...common,
    cambio: z.discriminatedUnion("tipo", [
      z.object({ tipo: z.literal("titulo"), capitulo: section, texto: line }).strict(),
      z
        .object({
          tipo: z.literal("tema"),
          acento: z.enum(["teal", "ink"]).optional(),
          iconos: z.enum(["research", "delivery"]).optional(),
          logo: z.enum(["noisia", "faro"]).optional(),
        })
        .strict(),
      z.object({ tipo: z.literal("encuesta"), capitulo: chapter }).strict(),
      z
        .object({ tipo: z.literal("lectura"), capitulo: chapter, texto: z.string().trim().min(3).max(205) })
        .strict(),
    ]),
  },
  compartir: { ...common, accion: z.enum(["dar", "retirar"]), correo: z.string().trim().email().max(254) },
  leer: {
    parte: z.enum(["conclusion", "capitulo", "acciones", "encuesta", "apertura"]).default("conclusion"),
    capitulo: chapter.optional(),
  },
};
export type Operation = keyof typeof specs;
export type StudyCall = { [K in Operation]: { op: K } & z.infer<z.ZodObject<(typeof specs)[K]>> }[Operation];
const concise = {
  estado: z.string(),
  texto: z.string().min(1).max(2000),
  revision: revision.optional(),
  pagina: revision.optional(),
};
const detail = {
  referencias: z.array(z.string()).max(12).optional(),
  formatos: z.array(z.enum(["html", "pdf", "pptx"])).optional(),
};
export type StudyAnswer = z.infer<z.ZodObject<typeof concise & typeof detail>>;
export type StudyGrant = { run: (input: StudyCall) => Promise<StudyAnswer> };
function study<K extends Operation>(op: K, title: string, writes = false) {
  return tool(title, writes ? "edit" : "read", "step", specs[op], concise, detail, async (ctx, input) => {
    check(ctx.grant.study && studyAccess(ctx.actor, "estudio." + op), "sin_acceso");
    const result = await ctx.grant.study.run({ op, ...input } as unknown as StudyCall);
    if (ctx.client)
      check(op === "leer" && !result.revision && !result.referencias && !result.formatos, "sin_acceso");
    return result;
  });
}
export const studies = {
  "estudio.preparar": study(
    "preparar",
    "Prepara T&B con el brief de esta marca. Reutiliza el mismo corte. Si hay varios briefs especifica su título.",
  ),
  "estudio.ejecutar": study(
    "ejecutar",
    "Consulta el plan vigente. Cuando la persona lo pida inicia, continúa o mide. El servidor estima cada paso.",
    true,
  ),
  "estudio.componer": study(
    "componer",
    "Escribe directamente con la evidencia verificada cuando la persona lo pida. Para reescribir sólo una sección usa revisión y sección (0 apertura, 1 o 2 capítulo).",
    true,
  ),
  "estudio.renderizar": study(
    "renderizar",
    "Abre la revisión como HTML. PDF y PPTX sólo si ya se publicaron.",
  ),
  "estudio.publicar": study(
    "publicar",
    "Publica la revisión mostrada o retira la solicitada sólo por petición actual de la persona.",
    true,
  ),
  "estudio.titular": study("titular", "Sugiere un título con respaldo del capítulo. No guarda."),
  "estudio.verificar": study(
    "verificar",
    "Verifica la revisión contra las bases, las cifras y los permisos de la evidencia.",
  ),
  "estudio.verbatims": study("verbatims", "Recupera citas literales del capítulo, sin paráfrasis."),
  "estudio.versionar": study(
    "versionar",
    "Crea una revisión hija con el texto humano literal, tema de marca o tabla independiente de encuesta. Capítulo 0 es portada.",
    true,
  ),
  "estudio.compartir": study(
    "compartir",
    "Da o retira acceso al correo explícito para la revisión publicada. Sin envío de correo.",
    true,
  ),
  "estudio.leer": study(
    "leer",
    "Lee sólo el estudio publicado. Selecciona conclusión, capítulo, acciones, apertura o comparación de encuesta.",
  ),
};
