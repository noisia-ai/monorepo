import assert from "node:assert/strict";
import test from "node:test";
import { writeFile } from "node:fs/promises";
import { materializeMassLabelingProductMapV2 } from "./signal-mass-labeling-product-map";
import type { SignalWorkspaceEngineDatabaseV1 } from "@noisia/db";
import type { WorkspaceEngineStorageV1 } from "./signal-workspace-engine-storage";

for (const broken of ["empty", "revoked", "unreadable"] as const) test(`a ${broken} first workspace releases the drainer for the second workspace`, async () => {
  const first = { id: "first", workspace_id: "workspace-one", actor_user_id: "actor-one" };
  const second = { id: "second", workspace_id: "workspace-two", actor_user_id: "actor-two" };
  const states = new Map<string, string>();
  const inputs: string[] = [];
  const database = { async connect() { return { release() {}, async query(sql: string, values: unknown[] = []) {
    if (sql.startsWith("WITH candidate AS")) {
      const row = [first, second].find(item => !states.has(item.id));
      if (row) states.set(row.id, "processing");
      return { rows: row ? [row] : [] };
    }
    if (sql.startsWith("SELECT id,artifact_key,content")) return { rows: ["assignments.guided.jsonl", "mass-labeling-consolidation.json", "interpretation-result.json"].map((name, index) => ({
      id: `${values[1]}-${index}`, artifact_key: name, content: { storage_key: `${values[1]}/${name}`, sha256: "synthetic", size_bytes: 20, media_type: "application/json" }
    })) };
    if (sql.startsWith("UPDATE signal_mass_labeling_product_materializations")) { states.set(String(values[0]), String(values[2])); return { rows: [] }; }
    throw new Error("unexpected_synthetic_query");
  } }; } } as unknown as SignalWorkspaceEngineDatabaseV1;
  const storage: WorkspaceEngineStorageV1 = { async put() { throw new Error("unused"); }, async get(args) {
    if (broken === "unreadable" && args.execution_id === "first") throw new Error("workspace_engine_storage_unavailable");
    const topics = broken === "empty" && args.execution_id === "first" ? [] : [{ topic_key: "tea", name: "Tea", definition: "Tea drinking", group_ids: ["guided:one"] }];
    const raw = args.stored.storage_key.endsWith("mass-labeling-consolidation.json") ? JSON.stringify({ output: { topics } }) : "synthetic";
    await writeFile(args.destination, raw);
  } };
  const adopt = async (args: Parameters<NonNullable<Parameters<typeof materializeMassLabelingProductMapV2>[0]["adopt"]>>[0]) => {
    inputs.push(args.workspace_id);
    if (broken === "revoked" && args.workspace_id === "workspace-one") throw new Error("mass_labeling_forbidden");
    return { map_id: "new-map", map_digest: "digest", replayed: false };
  };
  const failed = await materializeMassLabelingProductMapV2({ database, storage, adopt, log() {} });
  assert.equal(failed.materialized, false);
  assert.equal(states.get("first"), broken === "empty" ? "empty" : "failed");
  const completed = await materializeMassLabelingProductMapV2({ database, storage, adopt, log() {} });
  assert.equal(completed.materialized, true);
  assert.equal(states.get("second"), "completed");
  assert.ok(inputs.includes("workspace-two"));
});

test("a map that takes longer than its claim keeps the claim while it is written, and says where the time went", async () => {
  const renewals: unknown[][] = [], lines: Array<Record<string, unknown>> = [];
  let state = "", claims = 0;
  const database = { async connect() { return { release() {}, async query(sql: string, values: unknown[] = []) {
    if (sql.startsWith("WITH candidate AS")) { claims++; state = "processing"; return { rows: [{ id: "execution", workspace_id: "workspace", actor_user_id: "actor" }] }; }
    if (sql.startsWith("SELECT id,artifact_key,content")) return { rows: ["assignments.guided.jsonl", "mass-labeling-consolidation.json", "interpretation-result.json"].map((name, index) => ({
      id: `artifact-${index}`, artifact_key: name, content: { storage_key: name, sha256: "synthetic", size_bytes: 20, media_type: "application/json" } })) };
    if (sql.includes("SET lease_until=clock_timestamp()+interval '10 minutes'")) {
      assert.match(sql, /WHERE execution_id=\$1 AND lease_token=\$2 AND status='processing'/u);
      renewals.push(values); return { rows: [] };
    }
    if (sql.startsWith("UPDATE signal_mass_labeling_product_materializations")) { state = String(values[2]); return { rows: [] }; }
    throw new Error("unexpected_synthetic_query");
  } }; } } as unknown as SignalWorkspaceEngineDatabaseV1;
  const storage: WorkspaceEngineStorageV1 = { async put() { throw new Error("unused"); }, async get(args) {
    await writeFile(args.destination, args.stored.storage_key.endsWith("mass-labeling-consolidation.json")
      ? JSON.stringify({ output: { topics: [{ topic_key: "tea", name: "Tea", definition: "Tea drinking", group_ids: ["guided:one"] }] } }) : "synthetic");
  } };
  const adopt = async (args: Parameters<NonNullable<Parameters<typeof materializeMassLabelingProductMapV2>[0]["adopt"]>>[0]) => {
    args.observe?.("items", 12, { batches: 3 });
    await new Promise(resolve => setTimeout(resolve, 120));
    return { map_id: "new-map", map_digest: "digest", replayed: false };
  };
  const result = await materializeMassLabelingProductMapV2({ database, storage, adopt, renewal: { every_ms: 25, for_ms: 60_000 },
    log: (_message, info) => { lines.push(info); } });
  assert.equal(result.materialized, true);
  assert.equal(state, "completed");
  assert.equal(claims, 1);
  assert.ok(renewals.length >= 2, "the claim was renewed while the map was written");
  assert.ok(renewals.every(values => values[0] === "execution" && typeof values[1] === "string" && values.length === 2));
  assert.deepEqual(lines[0], { execution_id: "execution", stage: "items", ms: 12, batches: 3 });
  assert.ok(lines.some(line => line.stage === undefined && typeof line.ms === "number"));
  // Nothing renews a claim that was given up.
  const before = renewals.length;
  await new Promise(resolve => setTimeout(resolve, 80));
  assert.equal(renewals.length, before);
  // A pass that hangs stops renewing, so another can take the claim.
  const hung: unknown[][] = [];
  const slow = { async connect() { const inner = await database.connect(); return { ...inner, async query(sql: string, values: unknown[] = []) {
    if (sql.includes("SET lease_until=clock_timestamp()+interval '10 minutes'")) { hung.push(values); return { rows: [] }; }
    return inner.query(sql, values);
  } }; } } as unknown as SignalWorkspaceEngineDatabaseV1;
  await materializeMassLabelingProductMapV2({ database: slow, storage, adopt, renewal: { every_ms: 25, for_ms: 0 }, log() {} });
  assert.equal(hung.length, 0);
});
