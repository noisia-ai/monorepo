import { z } from "zod";

export const localeSchema = z.enum(["en-US", "es-MX"]);
export type Locale = z.infer<typeof localeSchema>;
export const formatSchema = z.enum(["entero", "decimal1", "pct", "pct1", "pp", "signo", "veces", "compacto", "mes", "mes_anio"]);
export type Format = z.infer<typeof formatSchema>;

// Return plain digits for the renderer's tabular-nums style. Shares are fractions.
export function formatRef(value: number | string | null, format: Format, locale: Locale): string {
  if (value === null) return "–";
  if (format === "mes" || format === "mes_anio") {
    if (typeof value !== "string" || !/^\d{4}-(0[1-9]|1[012])$/.test(value)) throw Error("Expected YYYY-MM");
    return new Intl.DateTimeFormat(locale, { timeZone: "UTC", month: "long", year: format === "mes" ? undefined : "numeric" })
      .format(new Date(value + "-01T00:00:00Z"));
  }
  if (typeof value !== "number" || !Number.isFinite(value)) throw Error("Expected a finite number");
  const one = { minimumFractionDigits: 1, maximumFractionDigits: 1 };
  const options: Record<typeof format, Intl.NumberFormatOptions> = {
    entero: { maximumFractionDigits: 0 }, decimal1: one,
    pct: { style: "percent", maximumFractionDigits: 0 }, pct1: { style: "percent", ...one },
    pp: { maximumFractionDigits: 1 }, signo: { signDisplay: "exceptZero", maximumFractionDigits: 1 },
    veces: { maximumFractionDigits: 1 }, compacto: { notation: "compact", maximumFractionDigits: 1 },
  };
  const text = new Intl.NumberFormat(locale, options[format]).format(value);
  return text + (format === "pp" ? " pp" : format === "veces" ? "×" : "");
}
