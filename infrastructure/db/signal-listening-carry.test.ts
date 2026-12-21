import test from "node:test";
import assert from "node:assert/strict";
import { settleListeningDeliveryV1 } from "./signal-listening-configuration";
import { carrySignalListeningAnswersV1 } from "./signal-listening-carry";

type Call = { sql: string; params: unknown[] };
const workspace = "00000000-0000-4000-8000-000000000002", actor = "00000000-0000-4000-8000-0000000000c1";
const oldMap = "00000000-0000-4000-8000-000000000003", newMap = "00000000-0000-4000-8000-000000000033";
/** A database where an internal administrator asks, the brand listens on `selected`, and the old map holds `last` mentions. */
function fake(options: { selected?: string | null; last?: number | null; busy?: boolean; moved?: number[]; role?: string } = {}) {
  const calls: Call[] = [], moved = [...(options.moved ?? [])];
  const query = async (sql: string, params: unknown[] = []) => {
    calls.push({ sql, params });
    if (sql.startsWith("UPDATE signal_listening_answers")) return { rows: [], rowCount: moved.shift() ?? 0 };
    if (sql.includes("grant_access.access_level brand_access_level")) return { rows: [{ workspace_status: "active", brand_status: "active", organization_status: "active",
      brand_same_organization: true, actor_status: "active", user_type: "noisia_internal", primary_role: options.role ?? "noisia_admin", same_organization: true, brand_access_level: "admin" }], rowCount: 1 };
    if (sql.includes("FROM signal_mass_labeling_selections")) return { rows: options.selected === null ? [] : [{ map_id: options.selected ?? newMap, roots: 9 }] };
    if (sql.includes("max(ordinal)")) return { rows: [{ last: options.last === undefined ? 4500 : options.last }] };
    if (sql.includes("FROM signal_listening_runs WHERE workspace_id=$1 AND status IN('queued','running')")) return { rows: options.busy ? [{}] : [] };
    if (sql.includes("count(*)::int roots")) return { rows: [{ roots: 4500, same: 4200 }] };
    return { rows: [], rowCount: 1 };
  };
  return { calls, database: { query, connect: async () => ({ query, release: () => undefined }) } as never };
}
const args = (database: never, extra: Record<string, unknown> = {}) => ({ database, workspace_id: workspace, actor_user_id: actor, from_map_id: oldMap, ...extra });
const updates = (calls: Call[]) => calls.filter(call => call.sql.startsWith("UPDATE signal_listening_answers"));

test("the answers of a mention follow it to the brand's new map when its text is the same, in pages", async () => {
  const { calls, database } = fake({ moved: [700, 650, 40] });
  assert.deepEqual(await carrySignalListeningAnswersV1(args(database)), { contract_version: "signal-listening-carry-v1", from_map_id: oldMap, to_map_id: newMap,
    roots_in_both: 4500, roots_with_the_same_text: 4200, answers_carried: 1390 });
  const moves = updates(calls);
  assert.deepEqual(moves.map(call => [call.params[3], call.params[4]]), [[0, 2000], [2000, 4000], [4000, 6000]]);
  for (const move of moves) {
    assert.deepEqual(move.params.slice(0, 3), [workspace, oldMap, newMap]);
    // The same mention with the same chunk of text on both maps, and only the answer kept under the old map's digest.
    assert.match(move.sql, /fresh\.root_id=old\.root_id\s+AND fresh\.root_fingerprint=old\.root_fingerprint AND fresh\.chunk_sha256=old\.chunk_sha256/u);
    assert.match(move.sql, /answer\.root_id=old\.root_id AND answer\.input_sha=decode\(substr\(old\.input_digest,8\),'hex'\)$/u);
    assert.match(move.sql, /^UPDATE signal_listening_answers answer SET input_sha=decode\(substr\(fresh\.input_digest,8\),'hex'\)/u);
  }
  // Nothing is asked, added or removed: the only thing written is where an answer is filed.
  assert.equal(calls.some(call => /^(INSERT|DELETE)/u.test(call.sql)), false);
  // Every page is a transaction of its own, under the lock the requests of a pass or a loop take. Who asks is checked
  // once, in the first one, which ends before any answer moves: nobody's row is held while the answers are handed over.
  const marks = calls.flatMap((call, index) => call.sql === "BEGIN" ? [["begin", index]] : call.sql === "COMMIT" ? [["commit", index]]
    : call.sql.includes("pg_advisory_xact_lock(hashtextextended('signal-listening:'") ? [["lock", index]] : call.sql.startsWith("UPDATE") ? [["move", index]]
    : call.sql.includes("grant_access.access_level brand_access_level") ? [["who", index]] : []).map(([name]) => name);
  assert.deepEqual(marks, ["begin", "lock", "who", "commit", "begin", "lock", "move", "commit", "begin", "lock", "move", "commit", "begin", "lock", "move", "commit"]);
});

test("handing over twice changes nothing: the second time no answer is left under the old map's digest", async () => {
  const { database } = fake({ moved: [] });
  assert.equal((await carrySignalListeningAnswersV1(args(database))).answers_carried, 0);
});

test("nothing is handed over while a pass or a loop is asking, without a map to listen on, or from the map itself", async () => {
  const refused = async (options: Parameters<typeof fake>[0], code: string, extra: Record<string, unknown> = {}) => {
    const made = fake(options);
    await assert.rejects(carrySignalListeningAnswersV1(args(made.database, extra)), (error: { code?: string }) => error.code === code);
    assert.equal(updates(made.calls).length, 0);
  };
  await refused({ busy: true }, "listening_run_active");
  await refused({ selected: null }, "listening_population_required");
  await refused({ selected: oldMap }, "listening_request_invalid");
  await refused({ last: null }, "listening_map_required");
  await refused({}, "listening_request_invalid", { from_map_id: "not-a-map" });
  await refused({}, "listening_request_invalid", { page: 0 });
});

test("a pass asked for while the answers are being handed over stops it there; what was handed over stays", async () => {
  const made = fake({ moved: [700, 650, 40] });
  // The second page finds a pass queued.
  const database = made.database as unknown as { query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[]; rowCount?: number }>; connect: () => Promise<unknown> };
  let looks = 0;
  const query = async (sql: string, params: unknown[] = []) => sql.includes("FROM signal_listening_runs WHERE workspace_id=$1 AND status IN('queued','running')") && ++looks === 3
    ? { rows: [{}] } : database.query(sql, params);
  await assert.rejects(carrySignalListeningAnswersV1(args({ query, connect: async () => ({ query, release: () => undefined }) } as never)),
    (error: { code?: string }) => error.code === "listening_run_active");
  assert.equal(updates(made.calls).length, 1, "the first page was handed over and committed; the second never ran");
  assert.equal(made.calls.filter(call => call.sql === "ROLLBACK").length, 1);
});

test("a listening receipt requires process authority, even for a team viewer",async()=>{
  const {database,calls}=fake({role:"analyst"});
  await assert.rejects(settleListeningDeliveryV1({...args(database),run_id:oldMap,delivery_id:newMap,
    provider_receipt:"verified",charge_micro_usd:0}),/listening_forbidden/);
  assert.equal(calls.some(c=>c.sql.startsWith("UPDATE")),false);
});
