import test from "node:test";
import assert from "node:assert/strict";
import { labelingPageRestSecondsV1 } from "./signal-labeling-runs";
import { createMassLabelingStoreV1 } from "./signal-mass-labeling";

const request = "00000000-0000-4000-8000-0000000000a1", again = "00000000-0000-4000-8000-0000000000b2";
type Call = { sql: string; params: unknown[] };

test("a run whose calls are answered at once does not rest between pages; any other keeps the pace of polling", async () => {
  assert.deepEqual([labelingPageRestSecondsV1(), labelingPageRestSecondsV1(0), labelingPageRestSecondsV1(10), labelingPageRestSecondsV1(-1), labelingPageRestSecondsV1(31), labelingPageRestSecondsV1(1.5)],
    [30, 0, 10, 30, 30, 30]);
  const calls: Call[] = [];
  const database = { query: async (sql: string, params: unknown[] = []) => { calls.push({ sql, params }); return { rows: [] }; } };
  await createMassLabelingStoreV1({ database: database as never, storeRaw: (async () => "") as never }).release({ id: request, lease_token: again } as never);
  assert.match(calls[0]!.sql, /THEN now\(\)\+interval '1 hour' WHEN status='running' THEN now\(\)\+make_interval\(secs=>\$3::int\)\s+ELSE now\(\)\+interval '30 seconds' END WHERE id=\$1 AND lease_token=\$2/u,
    "a run with a call whose outcome is unknown still waits an hour, and one the page left complete, paused or failed, its 30 s");
  assert.deepEqual(calls[0]!.params, [request, again, 0]);
});
