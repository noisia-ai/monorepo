import { z } from "zod";
import type { ExportSpec } from "@noisia/db/conversation-exports";
import { nativeMentionsQueryV1 } from "./signal-workspace-mentions-native";

const hash = z.string().regex(/^sha256:[a-f0-9]{64}$/u);
const date = z.string().date();
const contract = z
  .object({
    locale: z.enum(["es", "en"]),
    format: z.enum(["csv", "xlsx"]),
    source: z.enum(["topics", "mentions"]),
    selection: z.string().min(1).max(12000),
    order: hash.optional(),
  })
  .strict();

export function exportSpec(input: unknown, timezone: string, imported: boolean): ExportSpec {
  const { selection, locale, format, source, order } = contract.parse(input);
  const params = new URLSearchParams(selection);
  if (source === "mentions") {
    if (["cursor", "offset", "limit", "mention", "known_collected", "timezone"].some((k) => params.has(k)))
      throw Error("invalid_export");
    const filters = nativeMentionsQueryV1(params);
    if (!filters.expected_scope_digest || !!order !== !!filters.search_query) throw Error("invalid_export");
    return { source, locale, format, order, filters: { ...filters, imported_fallback: imported, timezone } };
  }
  const allowed = ["desde", "hasta", "red", "pais", "idioma", "autor", "paso", "grupo", "topico"];
  if (
    order ||
    [...params.keys()].some(
      (k) => !allowed.includes(k) || (!["red", "pais"].includes(k) && params.getAll(k).length !== 1),
    )
  )
    throw Error("invalid_export");
  const from = date.parse(params.get("desde")),
    to = date.parse(params.get("hasta"));
  if (from > to) throw Error("invalid_export");
  const group =
    z
      .string()
      .regex(/^(g[0-9a-f]{32}|loop|person|ungrouped)$/u)
      .nullable()
      .parse(params.get("grupo")) ?? undefined;
  const detail =
    z
      .string()
      .regex(/^t[0-9a-f]{32}$/u)
      .nullable()
      .parse(params.get("topico")) ?? undefined;
  return {
    source,
    locale,
    format,
    group,
    filters: {
      range: { from, to },
      timezone,
      detail,
      networks: z.array(z.string().min(1).max(100)).max(60).parse(params.getAll("red")),
      countries: z
        .array(z.string().regex(/^[A-Z]{2,3}$/u))
        .max(60)
        .parse(params.getAll("pais")),
      author: z
        .string()
        .max(120)
        .parse(params.get("autor") ?? ""),
      language: z
        .string()
        .max(12)
        .parse(params.get("idioma") ?? ""),
      passing: z.literal("1").nullable().parse(params.get("paso")) === "1",
    },
  };
}
