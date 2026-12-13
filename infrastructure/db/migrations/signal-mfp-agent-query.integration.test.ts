import assert from "node:assert/strict";
import test from "node:test";
import pg from "pg";
import { queryMonitoringSeries, type MonitoringQuery } from "../agent-monitoring-query";

test("curated views isolate the cut, cap rows and enforce a database timeout", {
  skip: process.env.NOISIA_MFP_PG_CI !== "true"
}, async t => {
  const url = new URL(process.env.DATABASE_URL!);
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/noisia_mfp_ci");
  const pool = new pg.Pool({ connectionString: url.href });
  const client = await pool.connect();
  const flag = process.env.NOISIA_AGENT_TOOLS_ENABLED;
  t.after(async () => {
    if (flag === undefined) delete process.env.NOISIA_AGENT_TOOLS_ENABLED;
    else process.env.NOISIA_AGENT_TOOLS_ENABLED = flag;
    await client.query("ROLLBACK");
    client.release();
    await pool.end();
  });
  await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  const scope = { actor: "team", organization: "org", workspace: "workspace", brand: "first" };
  const input: MonitoringQuery = { metrica: "comentarios", dimensiones: ["dia"], periodo: {
    desde: "2026-01-01", hasta: "2026-01-31" }, filtros: { dias: [1, 2] }, limite: 1 };
  const series = ["2026-01-04", "2026-01-05", "2026-01-06"].map((period_start, i) =>
    ({ period_start, mentions: i + 2, comments: i, root_posts: 2, conversations: 2,
      sentiment: { classified: 0, positive: 0, neutral: 0, negative: 0 } }));
  delete process.env.NOISIA_AGENT_TOOLS_ENABLED;
  await assert.rejects(queryMonitoringSeries(client, scope, series, input));
  process.env.NOISIA_AGENT_TOOLS_ENABLED = "true";
  assert.deepEqual(await queryMonitoringSeries(client, scope, series, input), [{ grupo: ["2026-01-05"], valor: 1 }]);
  assert.deepEqual(await queryMonitoringSeries(client, scope, series, { ...input, dimensiones: ["mes"] }),
    [{ grupo: ["2026-01"], valor: 3 }]);
  const state = (await client.query(`SELECT current_user AS reader, current_setting('transaction_read_only') AS ro,
    has_schema_privilege(current_user,'public','USAGE') AS exposed,
    has_schema_privilege(current_user,'agent_read','USAGE') AS allowed,
    has_schema_privilege(current_user,'agent_read','CREATE') AS can_create,
    has_table_privilege(current_user,'agent_read.agent_monitoring_days','INSERT') AS can_write`)).rows[0];
  assert.deepEqual(state, { reader: "noisia_agent_reader", ro: "on", exposed: false, allowed: true, can_create: false, can_write: false });
  await client.query("SELECT set_config('noisia.monitoring_scope','different',true)");
  assert.deepEqual((await client.query("SELECT * FROM agent_read.agent_monitoring_calendar")).rows, []);
  await client.query("SAVEPOINT access_probe");
  await assert.rejects(client.query("SELECT * FROM public.users LIMIT 0"), { code: "42501" });
  await client.query("ROLLBACK TO SAVEPOINT access_probe");
  await assert.rejects(client.query("SELECT pg_sleep(3)"), { code: "57014" });
});
