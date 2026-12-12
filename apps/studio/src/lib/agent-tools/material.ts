import { z } from "zod";
import { canAccessSignalWorkspace } from "@/lib/data-os/signal-workspace";
import { quoteChecker } from "@/lib/engagements/transcript-quote";
import { check, list, name, page, tool, type Context } from "./contract";

const normalize = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const next = z.number().int().positive().nullable();
const passage = z.object({ texto: z.string(), linea: z.number(), version: z.number(), tipo: z.literal("dato") }).strict();
function material(ctx: Context, title: string) {
  const matches = ctx.grant.materials.filter(item => item.title === title);
  const source = matches[0];
  check(source && matches.length === 1, "sin_acceso");
  check(source.lines.length && source.lines.length <= 10000 && source.lines.join("\n").length <= 200000, "sin_datos");
  const verify = quoteChecker(source.lines.join("\n"), 1);
  // Search before clipping. Keep original offsets even when accents disappear in the lookup.
  function passages(concept?: string) {
    const needle = concept && normalize(concept);
    return source!.lines.flatMap((line, i) => {
      const chars = Array.from(line);
      if (!line.trim()) return [];
      if (needle) {
        const index = normalize(line).indexOf(needle);
        if (index < 0) return [];
        let at = 0, offset = 0;
        while (at < index && offset < chars.length) at += normalize(chars[offset++]!).length;
        return [{ text: chars.slice(Math.max(0, offset - 100), offset + 260).join(""), linea: i + 1 }];
      }
      return Array.from({ length: Math.ceil(chars.length / 360) }, (_, j) =>
        ({ text: chars.slice(j * 360, (j + 1) * 360).join(""), linea: i + 1 }));
    });
  }
  function permitted(rows: ReturnType<typeof passages>) {
    if (!source!.mayQuote) return [];
    return rows.flatMap(({ text, linea }) => !verify(text) ? [] : [{
      texto: text.replace(/\p{Cc}/gu, " ").replaceAll("<", "‹").replaceAll(">", "›"),
      linea, version: source!.version, tipo: "dato" as const
    }]);
  }
  return { ...source, passages, permitted };
}
export const reads = {
  "material.leer": tool("Leer material", "material", "step", {
    material: name, objetivo: z.enum(["identidad", "brief", "estudio"]), seccion: name.optional(), pagina: page
  }, { titulo: name, hallazgos: z.array(passage), faltantes: list, siguiente: next, truncado: z.boolean() },
  { pasajes: z.array(passage), ubicaciones: z.array(z.number()), derechos: z.enum(["lectura", "cita"]) }, (ctx, i) => {
    const doc = material(ctx, i.material);
    const found = doc.passages(i.seccion);
    const rows = found.slice((i.pagina - 1) * 5, i.pagina * 5);
    const more = found.length > i.pagina * 5;
    const allowed = doc.permitted(rows);
    return { titulo: doc.title, hallazgos: allowed, faltantes: !rows.length ? [i.seccion ?? i.objetivo] : [],
      pasajes: allowed, ubicaciones: rows.map(r => r.linea), derechos: doc.mayQuote ? "cita" : "lectura",
      siguiente: more ? i.pagina + 1 : null, truncado: more || Boolean(i.seccion && rows.some(r => doc.lines[r.linea - 1]!.length > r.text.length)) };
  }),
  "material.buscar": tool("Buscar respaldo", "material", "step", {
    material: name, concepto: name, maximo: z.number().int().min(1).max(5), pagina: page
  }, { ubicaciones: z.array(z.number()), coincidencia: z.boolean(), siguiente: next },
  { fragmentosPermitidos: z.array(passage), contexto: name }, (ctx, i) => {
    const doc = material(ctx, i.material);
    const found = doc.passages(i.concepto);
    const rows = found.slice((i.pagina - 1) * i.maximo, i.pagina * i.maximo);
    return { ubicaciones: rows.map(r => r.linea), coincidencia: !!rows.length,
      siguiente: found.length > i.pagina * i.maximo ? i.pagina + 1 : null,
      fragmentosPermitidos: doc.permitted(rows), contexto: doc.title };
  }),
  "marca.buscar": tool("Buscar marca", "read", "step", {
    nombre: name, pais: z.string().regex(/^[A-Z]{2}$/u).optional(), pagina: page
  }, { opciones: list, siguiente: next },
  { detalles: z.array(z.object({ paises: list, sector: z.string() }).strict()) }, (ctx, i) => {
    const matches = ctx.grant.directory.filter(row => row.status === "active" && row.subject.type === "brand"
      && row.organizationId === ctx.draft.organizationId && canAccessSignalWorkspace(ctx.actor, row)
      && normalize(row.name).includes(normalize(i.nombre)) && (!i.pais || row.countries.includes(i.pais)));
    const visible = matches.slice((i.pagina - 1) * 10, i.pagina * 10);
    return { opciones: visible.map(row => row.name), siguiente: matches.length > i.pagina * 10 ? i.pagina + 1 : null,
      detalles: visible.map(row => ({ paises: row.countries, sector: row.industry })) };
  })
};
