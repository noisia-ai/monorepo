import { createHmac } from "node:crypto";
import { chartRows, detail, type Grant } from "@noisia/db/study-book/composition-drill";
import { studyPublication, type PublicationScope } from "@noisia/db/study-publication";
import type { Search } from "@noisia/db/study-book/data-mentions";
import type { Database } from "@noisia/db/study-book/data-scope";
import { verifyDrill } from "../study-data/resolve";
import { datasetSchema } from "../study-spec/dataset";
import { assertClientSafe } from "../study-spec/privacy";
import { safePage } from "./publish";
import { composerEnabled } from "./catalog";

type Source = Awaited<ReturnType<typeof chartRows>>["rows"][number];
export function rowFilter(source: Source, fila: number): Search | undefined {
  const data = datasetSchema.parse(source.snapshot),
    row = data.rows[fila];
  if (
    !row ||
    data.ref !== source.ref_id ||
    typeof row.mentions !== "number" ||
    row.mentions < 5 ||
    row.consulta ||
    row.semana
  )
    return;
  const get = (name: string) => {
    const value = row[name];
    return value && typeof value === "object" ? value : undefined;
  };
  const input = source.params.input as Partial<Search>;
  const { from, to } = data.base.period;
  const result: Search = {
    periodo: { from, to },
    limite: 20,
    orden: "fecha",
    voz: input.voz,
    idioma: input.idioma,
    foco: input.foco,
    red: get("red")?.l ?? input.red,
    pais: get("pais")?.l ?? input.pais,
  };
  const month = get("mes")?.l;
  if (month) {
    if (!/^\d{4}-\d{2}$/.test(month)) return;
    const end = new Date(month + "-01T00:00:00Z");
    end.setUTCMonth(end.getUTCMonth() + 1, 0);
    result.periodo = {
      from: [from, month + "-01"].sort()[1]!,
      to: [to, end.toISOString().slice(0, 10)].sort()[0]!,
    };
  }
  for (const [field, key] of [
    ["motivo", "motive"],
    ["topico", "topic"],
  ] as const) {
    const dim = get(field);
    if (!dim) continue;
    const original = source.internal[dim.k];
    if (typeof original !== "string" || !original) return;
    result[key] = original;
  }
  if (source.tool.startsWith("estudio.") && !result.motive) return;
  return result;
}
function signature(ref: string, fila: number, rol: "client" | "team") {
  const key = process.env.NOISIA_STUDY_DRILL_HMAC_KEY;
  if (!key || Buffer.byteLength(key) < 32) throw Error("detalle_no_disponible");
  const vence = Date.now() + 300000;
  return vence + "." + createHmac("sha256", key).update(JSON.stringify({ ref, fila, rol, vence })).digest("hex");
}
export async function linkedPage(db: Database, s: Grant, raw: unknown, token?: string) {
  const page = safePage(raw),
    rol = s.team ? "team" : "client";
  const { timezone, rows } = await chartRows(db, s);
  for (const row of rows) {
    const table = page.slides.find((sl) => sl.id === row.slide)?.blocks.find((b) => b.id === row.block)
      ?.chart?.table;
    if (!table) continue;
    const data = datasetSchema.parse(row.snapshot);
    for (const [i, visible] of table.rows.entries()) {
      const matches = data.rows.flatMap((r, fila) =>
        Object.entries(r).every(([name, v]) => {
          const shown = visible[name];
          return v === null
            ? shown === null
            : typeof v === "number"
              ? shown && "value" in shown && shown.value === v
              : shown && "k" in shown && shown.k === v.k;
        })
          ? [fila]
          : [],
      );
      if (matches.length !== 1) continue;
      const fila = matches[0]!,
        ref = row.ref_id;
      if (token && !verifyDrill(token, { ref, fila, rol })) continue;
      const filter = rowFilter(row, fila);
      if (!filter) continue;
      if (token) {
        const hits = await detail(db, s, timezone, filter);
        if (!s.team) assertClientSafe(hits);
        return { hits };
      }
      (table.drill ??= {})[i] = signature(ref, fila, rol);
    }
  }
  if (token) throw Error("detalle_no_disponible");
  assertClientSafe(page);
  return { page };
}
export async function drill(db: Database, s: PublicationScope, token: string, link?: string, study?: string) {
  if (!composerEnabled() || !/^\d{13}\.[a-f0-9]{64}$/.test(token)) throw Error("detalle_no_disponible");
  const release = await studyPublication(db, s, { op: "read", token: link });
  if (release?.kind !== "reader" || !release.spec || (study && study !== release.spec.study))
    throw Error("detalle_no_disponible");
  return (
    await linkedPage(
      db,
      { ...s, study: release.spec.study, revision: release.spec.revision, token: link },
      release.spec.page,
      token,
    )
  ).hits;
}
