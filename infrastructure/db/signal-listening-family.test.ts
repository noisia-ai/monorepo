import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { SIGNAL_LISTENING_CYCLE_OF_FAMILY_SQL_V1 } from "./signal-listening-cycle";
import { signalListeningEditsInternalsV1 as edits } from "./signal-listening-edits";

const source = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8");
const cycle = { id: "c1", base_map_id: "m2", policy: { approval: 0.7 }, completed_at: "2026-12-06T10:00:00Z" };
const round = { id: "r4", round_no: 4, catalog: [{ topic_key: "taste" }, { topic_key: "price" }], themes: [], closing: null };
function fake() {
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  const query = async (sql: string, params: unknown[] = []) => { calls.push({ sql: sql.replace(/\s+/gu, " ").trim(), params });
    return { rows: sql.includes("FROM signal_listening_cycles cycle JOIN signal_mass_labeling_maps base") ? [cycle] : sql.includes("FROM signal_listening_rounds WHERE cycle_id=$1") ? [round] : [], rowCount: 1 }; };
  return { calls, client: { query } as never };
}

test("a family is the map, the maps it extends and the ones that extend it; a map that extends nothing is its own", () => {
  assert.equal(SIGNAL_LISTENING_CYCLE_OF_FAMILY_SQL_V1.replace(/\s+/gu, " "), "cycle.base_map_id IN (SELECT member.id FROM signal_mass_labeling_maps member "
    + "JOIN signal_mass_labeling_maps asked ON asked.workspace_id=member.workspace_id AND asked.id=$2 "
    + "WHERE member.workspace_id=$1 AND COALESCE(member.family_map_id,member.id)=COALESCE(asked.family_map_id,asked.id))");
});

test("a loop asked for after a new load goes on from the last loop of the family, not from the first map again", () => {
  const text = source("./signal-listening-cycle.ts");
  // The catalog, the themes, the closing merges and the centres of the new loop come from that round.
  assert.match(text, /SELECT round\.id round_id,round\.catalog,round\.themes,round\.review FROM signal_listening_cycles cycle JOIN signal_listening_rounds round ON round\.cycle_id=cycle\.id\s+WHERE cycle\.workspace_id=\$1 AND \$\{SIGNAL_LISTENING_CYCLE_OF_FAMILY_SQL_V1\} AND cycle\.status='completed' ORDER BY cycle\.completed_at DESC,round\.round_no DESC LIMIT 1/u);
  assert.equal(/cycle\.base_map_id=\$2/u.test(text), false, "no reader of earlier loops is left tied to one map");
});

test("the reviewed map is read over the map the brand listens on today when it is of the loop's family", async () => {
  const made = fake(), map = await edits.finalMap(made.client, "w1");
  // What the statement resolved is what every reader counts on: here the extended map, where the load's mentions are.
  assert.deepEqual([map!.cycle_id, map!.base_map_id, map!.round_id, map!.round_no], ["c1", "m2", "r4", 4]);
  const read = made.calls[0]!;
  assert.deepEqual(read.params, ["w1", null]);
  assert.match(read.sql, /CASE WHEN \$2::uuid IS NULL THEN COALESCE\(\(SELECT chosen\.id FROM signal_mass_labeling_selections selection JOIN signal_mass_labeling_maps chosen ON chosen\.workspace_id=selection\.workspace_id AND chosen\.id=selection\.map_id WHERE selection\.workspace_id=cycle\.workspace_id AND COALESCE\(chosen\.family_map_id,chosen\.id\)=COALESCE\(base\.family_map_id,base\.id\)\),cycle\.base_map_id\)/u,
    "the chosen map only when it is of the family; otherwise the map the loop ran on, as before");
  assert.match(read.sql, /WHERE cycle\.workspace_id=\$1 AND cycle\.status='completed' ORDER BY cycle\.completed_at DESC LIMIT 1/u, "still the last finished loop of the brand");
});

test("a study counts on the map it was made on: it names it, and gets the family's reviewed map over that map", async () => {
  const made = fake();
  await edits.finalMap(made.client, "w1", "m1");
  const read = made.calls[0]!;
  assert.deepEqual(read.params, ["w1", "m1"]);
  assert.match(read.sql, /WHEN EXISTS\(SELECT 1 FROM signal_mass_labeling_maps asked WHERE asked\.workspace_id=cycle\.workspace_id AND asked\.id=\$2::uuid AND COALESCE\(asked\.family_map_id,asked\.id\)=COALESCE\(base\.family_map_id,base\.id\)\) THEN \$2::uuid ELSE cycle\.base_map_id END base_map_id/u,
    "a map of another family is not read with this loop");
  // So a study made before the load is still counted and exported with its reviewed map after the brand moved on.
  const study = source("./signal-study.ts");
  assert.equal(study.split("await edits.finalMap(client, study.workspace_id, study.base_map_id);").length, 3);
  assert.equal(study.includes("edits.finalMap(client, study.workspace_id);"), false);
});
