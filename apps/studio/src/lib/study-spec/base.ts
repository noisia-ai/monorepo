import { z } from "zod";
import type { Locale } from "./format";

export const countrySchema = z.string().regex(/^[A-Z]{2}$/);
export const periodSchema = z.object({ from: z.string().date(), to: z.string().date() }).strict().refine(p => {
  const years=Number(process.env.NOISIA_STUDY_MAX_PERIOD_YEARS);
  const end=new Date(p.from);
  end.setUTCFullYear(end.getUTCFullYear()+(Number.isSafeInteger(years) && years>0 ? years : 3));
  // Both civil endpoints are included.
  return p.from<=p.to && Date.parse(p.to)<end.getTime();
});
export const focusSchema = z.enum(["trata", "de_paso", "todo"]);
export const baseSchema = z.object({
  label: z.enum(["conversacion_recolectada", "menciones_del_motivo", "resenas", "busquedas", "anuncios", "respuestas_ia", "contexto"]),
  subject: z.string().min(1), markets: z.array(countrySchema), period: periodSchema,
  sources: z.array(z.string()).optional(),
  filters: z.object({ country: countrySchema, focus: focusSchema, network: z.string(), voice: z.string() }).partial().strict().optional(),
}).strict();
export type Base = z.infer<typeof baseSchema>;

export function baseText(input: Base, locale: Locale) {
  const { label, subject, markets, period, sources, filters } = baseSchema.parse(input);
  const labels = {
    conversacion_recolectada: ["Collected conversation", "Conversación recolectada"],
    menciones_del_motivo: ["Mentions of the motive", "Menciones del motivo"],
    resenas: ["Reviews", "Reseñas"], busquedas: ["Searches", "Búsquedas"], anuncios: ["Ads", "Anuncios"],
    respuestas_ia: ["AI responses", "Respuestas de IA"], contexto: ["Context", "Contexto"],
    trata: ["On topic", "Trata el tema"], de_paso: ["In passing", "De paso"], todo: ["All", "Todo"],
  };
  const index = locale === "en-US" ? 0 : 1;
  const countries = new Intl.DisplayNames(locale, { type: "region" });
  const dates = new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone: "UTC" });
  return [labels[label][index], subject, markets.length ? markets.map(c => countries.of(c)).join(", ") : "Global",
    dates.formatRange(new Date(period.from), new Date(period.to)), sources?.join(", "),
    filters?.country && countries.of(filters.country), filters?.focus && labels[filters.focus][index],
    filters?.network, filters?.voice].filter(Boolean).join(" · ");
}
