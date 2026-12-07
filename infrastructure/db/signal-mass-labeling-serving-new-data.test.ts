import assert from "node:assert/strict";
import test from "node:test";
import { massLabelingMapOnlyBehindV1 } from "./signal-mass-labeling";

type Call = { sql: string; params: unknown[] };
const workspace = "00000000-0000-4000-8000-000000000002", map = "00000000-0000-4000-8000-000000000003";
function fake(answer: (call: Call) => unknown[] | undefined) {
  const calls: Call[] = [];
  const client = { query: async (sql: string, params: unknown[] = []) => {
    calls.push({ sql, params });
    const rows = answer({ sql, params }) ?? [];
    return { rows, rowCount: rows.length };
  } } as never;
  return { calls, client };
}
const isMapRead = (call: Call) => call.sql.includes("FROM signal_mass_labeling_maps map") && call.sql.includes("behind");

test("a map whose corpus moved on is asked about with every condition of a valid map except the revision", async () => {
  const { calls, client } = fake(() => undefined);
  assert.equal(await massLabelingMapOnlyBehindV1(client, workspace, map), false, "no such map, or its preparation or analysis no longer stand");
  const read = calls.find(isMapRead)!;
  assert.deepEqual(read.params, [workspace, map]);
  assert.match(read.sql, /prep\.status='completed' AND \(prep\.policy_valid_until IS NULL OR prep\.policy_valid_until>now\(\)\)/u);
  // The same words `mapCurrent` says it with: the analysis is the map's own, or the map extends another one (its topics
  // are the family's). So an extended map that a later load leaves behind is "new data pending" too, not "out of date".
  assert.match(read.sql, /engine\.status='ready' AND \(engine\.preparation_run_id=map\.preparation_run_id OR map\.extends_map_id IS NOT NULL\)/u);
  assert.match(read.sql, /\(state\.input_revision>map\.input_revision\) behind/u);
  assert.doesNotMatch(read.sql, /state\.input_revision=map\.input_revision/u, "the revision is what is allowed to differ");
  // With nothing valid to serve, the brand's context is not even read.
  assert.equal(calls.length, 1);
});

test("a map that is not behind is not this case: something else made it stale and it is not served as current", async () => {
  const { client } = fake(call => isMapRead(call) ? [{ entity_context_digest: "sha256:whatever", behind: false }] : undefined);
  assert.equal(await massLabelingMapOnlyBehindV1(client, workspace, map), false);
});

test("new data alone keeps the last valid map served; a change of the brand's context does not", async () => {
  const digest = "sha256:" + "a".repeat(64), now = async () => digest;
  const same = fake(call => isMapRead(call) ? [{ entity_context_digest: digest, behind: true }] : undefined);
  assert.equal(await massLabelingMapOnlyBehindV1(same.client, workspace, map, now), true, "only the corpus moved on");
  const changed = fake(call => isMapRead(call) ? [{ entity_context_digest: "sha256:" + "0".repeat(64), behind: true }] : undefined);
  assert.equal(await massLabelingMapOnlyBehindV1(changed.client, workspace, map, now), false, "the map was made with another context");
});
