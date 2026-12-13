import test from "node:test";
import assert from "node:assert/strict";
import { compileMonitoringQuery, type MonitoringQuery } from "@noisia/db/agent-monitoring-query";
import { catalog, simulatedConversation } from "./index";
import type { Actor, Draft, Grant } from "./contract";

const input: MonitoringQuery = { metrica: "menciones", dimensiones: ["dia"], filtros: { dias: [1, 2] },
  periodo: { desde: "2026-01-01", hasta: "2026-01-31" }, limite: 10 };
function fixture() {
  process.env.NOISIA_AGENT_TOOLS_ENABLED = "true";
  const actor: Actor = { id: "staff", userType: "noisia_internal", primaryRole: "analyst", organizationId: null, status: "active" };
  const draft: Draft = { thread: "thread", organizationId: "org", revision: 1, brief: "Encuesta", template: "brand_study",
    version: 1, gaps: {}, sheet: {}, monitoring: { workspace: "ws", brand: "brand" } };
  let count = 0;
  const grant: Grant = { thread: draft.thread, actorId: actor.id, organizationId: "org", epoch: 1, shared: true, edit: false,
    directory: [{ id: "ws", subject: { type: "brand", id: "brand" }, name: "Ejemplo", slug: "demo",
      organizationId: "org", hasBrandAccess: true, status: "active", corpora: [], timezone: "UTC", countries: [], industry: "demo" }],
    materials: [], query: { workspace: "ws", brand: "brand", read: async scope => {
      count++;
      assert.deepEqual(scope, { actor: "staff", organization: "org", workspace: "ws", brand: "brand" });
      return [{ grupo: ["2026-01-05"], valor: 4 }];
    } } };
  const service = simulatedConversation(draft, { actor: async () => actor, access: async () => grant });
  const run = (patch: object = {}, key = "query") => service.run(key,
    { herramienta: "consulta.ejecutar", entrada: { ...input, ...patch } });
  return { run, grant, actor, count: () => count };
}

test("the compiler binds values and accepts only the documented projections and bounds", async () => {
  const { run, count } = fixture();
  const plan = compileMonitoringQuery(input);
  assert.deepEqual(plan.values, ["2026-01-01", "2026-01-31", [1, 2], 10]);
  assert.ok(!plan.text.includes(input.periodo.desde));
  assert.equal(plan.text, compileMonitoringQuery({ ...input, limite: 2, filtros: { dias: [7] } }).text);
  for (const patch of [{ metrica: "constructor" }, { dimensiones: ["dia) FROM users"] }, { metrica: "menciones; SELECT 1" },
    { periodo: { ...input.periodo, desde: "2026-01-01' OR true" } }, { periodo: { ...input.periodo, hasta: "2028-01-01" } },
    { periodo: { ...input.periodo, hasta: "2026-02-30" } }, { dimensiones: ["mes", "mes"] }, { limite: 0 }, { limite: 101 },
    { filtros: { dias: ["1)"] } }]) {
    assert.equal((await run(patch)).estado, "failed");
    assert.throws(() => compileMonitoringQuery({ ...input, ...patch } as MonitoringQuery));
  }
  for (const patch of [{ sql: "SELECT 1" }, { marca: "otra" }, { filtros: { workspace: "otra" } }])
    assert.equal((await run(patch)).estado, "failed");
  assert.equal(count(), 0);
});

test("only the team sees and runs queries, with a live scope even on receipt replay", async () => {
  const { actor, run, grant, count } = fixture();
  const visible = (who?: Actor) => catalog(who).some(t => t.nombre === "consulta.ejecutar");
  assert.ok(!visible() && visible(actor));
  const first = await run();
  assert.equal(first.estado, "done");
  assert.deepEqual(first.resultado, { metrica: "menciones", dimensiones: ["dia"], filas: [{ grupo: ["2026-01-05"], valor: 4 }] });
  grant.query!.brand = "other";
  assert.equal((await run()).estado, "failed");
  assert.equal((await run({}, "new")).estado, "failed");
  grant.query!.brand = "brand";
  grant.query!.read = async () => { throw Error("internal backend details"); };
  const failed = await run();
  assert.equal(failed.estado, "failed");
  assert.doesNotMatch(JSON.stringify(failed), /internal backend/);
  Object.assign(actor, { userType: "client", primaryRole: "client_admin", organizationId: "org" });
  assert.ok(!visible(actor));
  assert.equal((await run({}, "client")).estado, "failed");
  assert.equal(count(), 1);
  delete process.env.NOISIA_AGENT_TOOLS_ENABLED;
  assert.equal((await run()).estado, "failed");
});

test("a transport returning too many rows fails closed", async () => {
  const { grant, run } = fixture();
  grant.query!.read = async () => Array.from({ length: 11 }, () => ({ grupo: ["2026-01-01"], valor: 1 }));
  assert.equal((await run()).estado, "failed");
});
