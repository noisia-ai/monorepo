import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import type { PoolClient } from "pg";
import { readMassLabelingRunSpendV1 } from "./signal-mass-labeling-run-spend";

const client = {} as PoolClient;
function reader(totals: Record<string, string>) {
  const asked: string[] = [];
  return { asked, read: async (_client: PoolClient, runId: string) => { asked.push(runId); return totals[runId] ?? "0"; } };
}

test("a finished run of the mass labeling says what it cost, and its calls are added up only once", async () => {
  const { asked, read } = reader({ "run-finished": "7961007" });
  const run = { id: "run-finished", status: "completed", smoke_root_limit: null };
  assert.equal(await readMassLabelingRunSpendV1(client, run, false, read), 7_961_007);
  assert.equal(await readMassLabelingRunSpendV1(client, run, false, read), 7_961_007);
  assert.deepEqual(asked, ["run-finished"], "the second status does not read every call of the run again");
});

test("a paused run is read every time, because it moves each time it goes on", async () => {
  const totals = { "run-paused": "3000000" }, { asked, read } = reader(totals);
  const run = { id: "run-paused", status: "failed", smoke_root_limit: null };
  assert.equal(await readMassLabelingRunSpendV1(client, run, true, read), 3_000_000);
  totals["run-paused"] = "4500000";
  assert.equal(await readMassLabelingRunSpendV1(client, run, true, read), 4_500_000);
  assert.equal(asked.length, 2);
});

test("a run that is waiting, running, failed or only past its first roots says nothing and reads nothing", async () => {
  const { asked, read } = reader({});
  for (const run of [{ id: "a", status: "queued", smoke_root_limit: 1000 }, { id: "b", status: "running", smoke_root_limit: null },
    { id: "c", status: "failed", smoke_root_limit: null }, { id: "d", status: "completed", smoke_root_limit: 1000 }])
    assert.equal(await readMassLabelingRunSpendV1(client, run, false, read), null, run.id);
  assert.deepEqual(asked, []);
  // The first roots done and then the rest: the run is read once it is finished, not kept as nothing.
  const totals = { d: "120000" }, again = reader(totals);
  assert.equal(await readMassLabelingRunSpendV1(client, { id: "d", status: "completed", smoke_root_limit: null }, false, again.read), 120_000);
});

test("the status of the mass labeling says the cost of a finished run, and what is left only of a paused one", () => {
  const source = readFileSync(new URL("./signal-mass-labeling-product.ts", import.meta.url), "utf8");
  assert.match(source, /const spent = run \? await readMassLabelingRunSpendV1\(client, run, paused\) : null;/u);
  assert.match(source, /remaining_micro_usd: spent === null \|\| !paused \? null : Math\.max\(0, Number\(run\.estimated_micro_usd\) - spent\)/u);
});
