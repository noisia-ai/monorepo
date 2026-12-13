import assert from "node:assert/strict";
import type { Pool } from "pg";
import type { SignalWorkspaceMonitoringV1 } from "@noisia/query-engine";
import { queryMonitoringSeries } from "../agent-monitoring-query";

// Uses the same isolated connection and uncommitted synthetic map as the typed Monitoring test.
export async function assertAgentMonitoringSeries(access: { database: Pool; workspace_id: string; actor_user_id: string },
  series: SignalWorkspaceMonitoringV1["series"]) {
  const client = await access.database.connect();
  const flag = process.env.NOISIA_AGENT_TOOLS_ENABLED;
  await client.query("SAVEPOINT agent_series");
  try {
    process.env.NOISIA_AGENT_TOOLS_ENABLED = "true";
    const { organization_id, brand_id } = (await client.query(
      "SELECT organization_id, brand_id FROM signal_workspaces WHERE id=$1", [access.workspace_id])).rows[0];
    const scope = { actor: access.actor_user_id, organization: organization_id, brand: brand_id, workspace: access.workspace_id };
    const sorted = [...series].sort((a, b) => a.period_start.localeCompare(b.period_start));
    assert.ok(sorted.length);
    const desde = sorted[0]!.period_start;
    const hasta = sorted.at(-1)!.period_start;
    const rows = await queryMonitoringSeries(client, scope, series,
      { metrica: "menciones", dimensiones: ["dia"], periodo: { desde, hasta }, filtros: {}, limite: 100 });
    assert.deepEqual(rows, sorted.slice(0, 100).map(point => ({ grupo: [point.period_start], valor: point.mentions })));
  } finally {
    if (flag === undefined) delete process.env.NOISIA_AGENT_TOOLS_ENABLED;
    else process.env.NOISIA_AGENT_TOOLS_ENABLED = flag;
    await client.query("ROLLBACK TO SAVEPOINT agent_series");
    await client.query("RELEASE SAVEPOINT agent_series");
    client.release();
  }
}
