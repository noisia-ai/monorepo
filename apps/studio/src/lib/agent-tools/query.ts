import { z } from "zod";
import type { MonitoringQuery, MonitoringScope, MonitoringRow } from "@noisia/db/agent-monitoring-query";
import { canAccessSignalWorkspace } from "@/lib/data-os/signal-workspace";
import { canCreateBrandOrTheme } from "@/lib/auth/roles";
import { check, tool, type Actor } from "./contract";

export type QueryGrant = {
  workspace: string; brand: string;
  read: (scope: MonitoringScope, input: MonitoringQuery) => Promise<MonitoringRow[]>;
};
export function allowedQueryActor(actor?: Actor) {
  return actor?.status === "active" && actor.userType === "noisia_internal" && canCreateBrandOrTheme(actor.primaryRole);
}
const metric = z.enum(["menciones", "comentarios", "publicaciones"]);
const dimensions = z.array(z.enum(["dia", "mes", "dia_semana"])).max(2)
  .refine(values => new Set(values).size === values.length);
const period = z.object({ desde: z.string().date(), hasta: z.string().date() }).strict().refine(({ desde, hasta }) =>
  hasta >= desde && Date.parse(hasta) - Date.parse(desde) <= 365 * 86400000);
const filters = z.object({ dias: z.array(z.number().int().min(1).max(7)).min(1).max(7).optional() }).strict();
const row = z.object({ grupo: z.array(z.string().regex(/^(?:[1-7]|\d{4}-\d\d(?:-\d\d)?)$/u)).max(2),
  valor: z.number().int().safe().nonnegative() }).strict();

export const queries = {
  "consulta.ejecutar": tool("Consultar Monitoreo", "read", "sheet", {
    metrica: metric, dimensiones: dimensions, periodo: period, filtros: filters, limite: z.number().int().min(1).max(100)
  }, { metrica: metric, dimensiones: dimensions, filas: z.array(row).max(100) },
  { periodo: period, filtros: filters, zona: z.string() }, async ({ actor, grant, draft }, input) => {
    const q = grant.query, fixed = draft.monitoring;
    check(allowedQueryActor(actor) && q && fixed && fixed.workspace === q.workspace && fixed.brand === q.brand, "sin_acceso");
    const workspace = grant.directory.find(item => item.id === q.workspace && item.status === "active" &&
      item.organizationId === draft.organizationId && item.subject.type === "brand" && item.subject.id === q.brand &&
      canAccessSignalWorkspace(actor, item));
    check(workspace, "sin_acceso");
    const filas = await q.read({ actor: actor.id, organization: draft.organizationId, workspace: q.workspace, brand: q.brand }, input);
    check(filas.length <= input.limite && filas.every(r => r.grupo.length === input.dimensiones.length));
    return { ...input, zona: workspace.timezone, filas };
  })
};
