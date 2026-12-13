import type { Pool, PoolClient } from "pg";
import type { SignalWorkspaceMonitoringV1 } from "@noisia/query-engine";
import { loadSignalWorkspaceCapabilitiesStoreV1 } from "./signal-workspace-capabilities";
import { loadSignalWorkspaceMonitoringOverviewWithClientV1 } from "./signal-workspace-topics-serving";

const measures = { menciones: "mentions", comentarios: "comments", publicaciones: "roots" };
const groups = { dia: "to_char(day,'YYYY-MM-DD')", mes: "month_key", dia_semana: "weekday::text" };
export type MonitoringQuery = {
  metrica: keyof typeof measures;
  dimensiones: (keyof typeof groups)[];
  periodo: { desde: string; hasta: string };
  filtros: { dias?: number[] };
  limite: number;
};
export type MonitoringScope = { actor: string; organization: string; brand: string; workspace: string };
export type MonitoringRow = { grupo: string[]; valor: number };
function requireValid(ok: unknown): asserts ok {
  if (!ok) throw Error("invalid_monitoring_query");
}
function day(text: string) {
  requireValid(typeof text === "string" && /^\d{4}-\d{2}-\d{2}$/u.test(text));
  const date = new Date(text);
  requireValid(Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === text);
  return date.getTime();
}

// Pure compiler. Only literals from these two dictionaries can affect the statement text.
export function compileMonitoringQuery(input: MonitoringQuery) {
  const { metrica, dimensiones, periodo, filtros, limite } = input;
  requireValid(typeof metrica === "string" && Object.hasOwn(measures, metrica));
  requireValid(Array.isArray(dimensiones) && dimensiones.length <= 2 &&
    new Set(dimensiones).size === dimensiones.length &&
    dimensiones.every(k => typeof k === "string" && Object.hasOwn(groups, k)));
  const days = filtros.dias ?? [];
  requireValid(Array.isArray(days) && days.length <= 7 && days.every(n => Number.isInteger(n) && n >= 1 && n <= 7));
  const span = day(periodo.hasta) - day(periodo.desde);
  requireValid(span >= 0 && span <= 365 * 86400000 && Number.isInteger(limite) && limite >= 1 && limite <= 100);
  const parts = dimensiones.map(key => groups[key]);
  const relation = days.length || dimensiones.some(d => d !== "dia")
    ? "agent_read.agent_monitoring_calendar" : "agent_read.agent_monitoring_days";
  const predicate = days.length ? "weekday = ANY($3::integer[])" : "cardinality($3::integer[]) = 0";
  return {
    text: `SELECT ARRAY[${parts.join(",")}]::text[] AS grupo, sum(${measures[metrica]})::bigint AS valor
      FROM ${relation} WHERE day BETWEEN $1::date AND $2::date AND ${predicate}
      GROUP BY 1 ORDER BY 1 LIMIT $4::integer`,
    values: [periodo.desde, periodo.hasta, days, limite]
  };
}

// The caller owns one transaction and must roll it back even on success (role, scope and cut are local).
export async function queryMonitoringSeries(client: PoolClient, scope: MonitoringScope,
  series: SignalWorkspaceMonitoringV1["series"], input: MonitoringQuery): Promise<MonitoringRow[]> {
  requireValid(process.env.NOISIA_AGENT_TOOLS_ENABLED === "true");
  const plan = compileMonitoringQuery(input);
  const key = JSON.stringify([scope.organization, scope.brand, scope.workspace, scope.actor]);
  requireValid(series.length <= 366);
  const days = series.map(({ period_start, mentions, comments, root_posts }) =>
    ({ day: period_start, mentions, comments, roots: root_posts }));
  await client.query("SET LOCAL ROLE noisia_agent_reader");
  await client.query("SET LOCAL search_path = pg_catalog, agent_read, pg_temp");
  const scopeCheck = await client.query("SELECT has_schema_privilege(current_user,'public','USAGE') AS exposed");
  requireValid(scopeCheck.rows[0]?.exposed === false);
  await client.query("SET LOCAL statement_timeout = '2s'");
  await client.query("SELECT set_config('noisia.monitoring_scope',$1,true), set_config('noisia.monitoring_cut',$2,true)",
    [key, JSON.stringify({ scope: key, days })]);
  const result = await client.query<{ grupo: string[]; valor: string }>(plan.text, plan.values);
  requireValid(result.rows.length <= input.limite);
  return result.rows.map(({ grupo, valor }) => {
    requireValid(Number.isSafeInteger(Number(valor)) && Number(valor) >= 0);
    return { grupo, valor: Number(valor) };
  });
}

export async function queryMonitoring(pool: Pool, scope: MonitoringScope, input: MonitoringQuery) {
  requireValid(process.env.NOISIA_AGENT_TOOLS_ENABLED === "true");
  compileMonitoringQuery(input);
  const client = await pool.connect();
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    await client.query("SET LOCAL statement_timeout = '2s'");
    await client.query("SET LOCAL search_path = public,extensions,pg_temp");
    const caps = await loadSignalWorkspaceCapabilitiesStoreV1({
      queryable: client, actor_user_id: scope.actor, workspace_id: scope.workspace
    });
    const match = await client.query<{ timezone: string }>(
      `SELECT w.timezone FROM public.signal_workspaces w
        JOIN public.brands b ON b.id=w.brand_id AND b.organization_id=w.organization_id
        JOIN public.organizations o ON o.id=w.organization_id AND o.status='active'
        JOIN public.users u ON u.id=$4 AND u.status='active' AND u.user_type='noisia_internal'
        WHERE w.organization_id=$1 AND w.brand_id=$2 AND w.id=$3`,
      [scope.organization, scope.brand, scope.workspace, scope.actor]);
    requireValid(caps.can_view && match.rows[0]);
    const cut = await loadSignalWorkspaceMonitoringOverviewWithClientV1(client, {
      actor_user_id: scope.actor, workspace_id: scope.workspace, timezone: match.rows[0].timezone,
      date_from: input.periodo.desde, date_to: input.periodo.hasta, conversation_segment: "conversation",
      category_focus: ["about", "undetermined"]
    });
    requireValid(cut?.monitoring && cut.workspace_id === scope.workspace);
    return await queryMonitoringSeries(client, scope, cut.monitoring.series, input);
  } finally {
    try { await client.query("ROLLBACK"); }
    catch { client.release(true); throw Error("monitoring_rollback"); }
    client.release();
  }
}
