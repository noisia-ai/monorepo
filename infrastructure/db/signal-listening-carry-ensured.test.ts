import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { carryOwedSignalListeningAnswersV1, ensureSignalListeningAnswersCarriedV1, SIGNAL_LISTENING_CARRIES_OWED_SQL_V1 } from "./signal-listening-carry";

const W = "11111111-1111-4111-8111-111111111111", MAP = "22222222-2222-4222-8222-222222222222", OLD = "33333333-3333-4333-8333-333333333333",
  OLDER = "44444444-4444-4444-8444-444444444444", RUN = "55555555-5555-4555-8555-555555555555";

/** The brand's maps and what is asking, as the hand-over reads them; what it moves and records is kept in order. */
function world(state: { ready?: boolean; extended?: boolean; done?: boolean; ancestors?: Array<{ id: string; last: number | null }>; asking?: "run" | "this_run" | "cycle";
  served?: string; per_page?: number } = {}) {
  const log: string[] = [], busy: unknown[][] = [];
  const query = async (sql: string, params: unknown[] = []) => {
    if (sql.startsWith("SELECT to_regclass('signal_listening_carries')")) return { rows: [{ ready: state.ready ?? true }] };
    if (sql.startsWith("SELECT extends_map_id IS NOT NULL extended FROM signal_mass_labeling_maps")) return { rows: [{ extended: state.extended ?? true }] };
    if (sql.startsWith("SELECT 1 FROM signal_listening_carries WHERE workspace_id=$1 AND map_id=$2")) return { rows: state.done ? [{}] : [] };
    if (sql.startsWith("WITH RECURSIVE line")) return { rows: state.ancestors ?? [{ id: OLD, last: 5 }] };
    if (sql === "BEGIN" || sql === "COMMIT" || sql === "ROLLBACK" || sql.startsWith("SET LOCAL") || sql.includes("pg_advisory_xact_lock")) return { rows: [] };
    if (sql.includes("signal_listening_cycles") && sql.includes("$2::uuid IS NULL")) {
      busy.push(params);
      // The pass in flight is this one: nothing else is asking. A cycle counts only when no pass is named.
      const others = state.asking === "run" || state.asking === "cycle" && params[1] === null;
      return { rows: others ? [{}] : [] };
    }
    if (sql.includes("FROM signal_mass_labeling_selections") && !sql.includes("LIMIT $1")) return { rows: [{ map_id: state.served ?? MAP }] };
    if (sql.startsWith("UPDATE signal_listening_answers answer SET input_sha")) { log.push(`move ${params[1]}→${params[2]} ${params[3]}-${params[4]}`); return { rows: [], rowCount: state.per_page ?? 2 }; }
    if (sql.startsWith("INSERT INTO signal_listening_carries")) { log.push(`recorded ${params[1]} ${params[2]}`); return { rows: [] }; }
    throw new Error("unexpected statement: " + sql.slice(0, 90));
  };
  return { database: { query, connect: async () => ({ query, release: () => undefined }) } as never, log, busy };
}

test("the answers are handed over from every map this one was extended from, nearest first, in pages, and recorded once", async () => {
  const made = world({ ancestors: [{ id: OLD, last: 5 }, { id: OLDER, last: 2 }, { id: "66666666-6666-4666-8666-666666666666", last: null }] });
  assert.deepEqual(await ensureSignalListeningAnswersCarriedV1({ database: made.database, workspace_id: W, map_id: MAP, page: 3 }), { status: "carried", answers_carried: 6 });
  assert.deepEqual(made.log, [`move ${OLD}→${MAP} 0-3`, `move ${OLD}→${MAP} 3-6`, `move ${OLDER}→${MAP} 0-3`, `recorded ${MAP} 6`]);
});

test("a map that extends nothing owes nothing, and one already recorded is not gone over again", async () => {
  const first = world({ extended: false });
  assert.deepEqual(await ensureSignalListeningAnswersCarriedV1({ database: first.database, workspace_id: W, map_id: MAP }), { status: "not_needed", answers_carried: 0 });
  const done = world({ done: true });
  assert.deepEqual(await ensureSignalListeningAnswersCarriedV1({ database: done.database, workspace_id: W, map_id: MAP }), { status: "done_before", answers_carried: 0 });
  // Before the table that keeps it exists: an extended map says so, and whoever asked must not go on as if it were
  // done. A first map owes nothing even then.
  const early = world({ ready: false });
  assert.deepEqual(await ensureSignalListeningAnswersCarriedV1({ database: early.database, workspace_id: W, map_id: MAP }), { status: "not_ready", answers_carried: 0 });
  const earlyFirst = world({ ready: false, extended: false });
  assert.deepEqual(await ensureSignalListeningAnswersCarriedV1({ database: earlyFirst.database, workspace_id: W, map_id: MAP }), { status: "not_needed", answers_carried: 0 });
  assert.deepEqual([...first.log, ...done.log, ...early.log, ...earlyFirst.log], []);
});

test("outside a pass it waits for whatever is asking and stops if the brand moved; nothing is recorded, so it is gone over again", async () => {
  for (const asking of ["run", "cycle"] as const) {
    const made = world({ asking });
    assert.deepEqual(await ensureSignalListeningAnswersCarriedV1({ database: made.database, workspace_id: W, map_id: MAP }), { status: "busy", answers_carried: 0 });
    assert.deepEqual(made.log, []);
  }
  const moved = world({ served: OLDER });
  assert.deepEqual(await ensureSignalListeningAnswersCarriedV1({ database: moved.database, workspace_id: W, map_id: MAP }), { status: "moved", answers_carried: 0 });
  assert.deepEqual(moved.log, []);
});

test("at the start of a pass on the map, that pass is not what it waits for, and the map is the pass's own", async () => {
  // The pass is in flight (it is the one calling) and may belong to a loop: neither stops its own hand-over.
  const made = world({ asking: "cycle", served: OLDER });
  assert.deepEqual(await ensureSignalListeningAnswersCarriedV1({ database: made.database, workspace_id: W, map_id: MAP, during_run_id: RUN, page: 10 }), { status: "carried", answers_carried: 2 });
  assert.deepEqual(made.busy, [[W, RUN]]);
  assert.deepEqual(made.log, [`move ${OLD}→${MAP} 0-10`, `recorded ${MAP} 2`]);
  // Another pass asking at the same time is still waited for.
  const other = world({ asking: "run" });
  assert.equal((await ensureSignalListeningAnswersCarriedV1({ database: other.database, workspace_id: W, map_id: MAP, during_run_id: RUN })).status, "busy");
});

test("a worker's turn pays what the served maps owe, and one brand that fails does not stop the rest", async () => {
  const sql = SIGNAL_LISTENING_CARRIES_OWED_SQL_V1;
  assert.match(sql, /WHERE map\.extends_map_id IS NOT NULL\s+AND NOT EXISTS\(SELECT 1 FROM signal_listening_carries done/u);
  assert.match(sql, /run\.status IN\('queued','running'\)/u);
  assert.match(sql, /cycle\.status IN\('queued','running'\)/u);
  // A brand whose switch of automatic processing is off is left untouched by the turn.
  assert.match(sql, /NOT EXISTS\(SELECT 1 FROM signal_automatic_processing_switches switch WHERE switch\.workspace_id=selection\.workspace_id AND NOT switch\.enabled\)/u);
  const other = "99999999-9999-4999-8999-999999999999";
  const database = { query: async (text: string) => text.startsWith("SELECT to_regclass") ? { rows: [{ ready: true }] }
    : text === sql ? { rows: [{ workspace_id: W, map_id: MAP }, { workspace_id: other, map_id: OLD }] } : assert.fail(text) } as never;
  const done = await carryOwedSignalListeningAnswersV1({ database, ensure: async args => {
    if (args.workspace_id === W) throw new Error("connection lost");
    return { status: "carried", answers_carried: 7 };
  } });
  assert.deepEqual(done, [{ workspace_id: W, map_id: MAP, status: "failed", answers_carried: 0 }, { workspace_id: other, map_id: OLD, status: "carried", answers_carried: 7 }]);
  // Before the table exists there is nothing to pay.
  assert.deepEqual(await carryOwedSignalListeningAnswersV1({ database: { query: async () => ({ rows: [{ ready: false }] }) } as never, ensure: async () => assert.fail("not asked") }), []);
});

test("the vectors' receipt is the usage function of 0344 with one path added and its trigger", () => {
  const read = (name: string) => readFileSync(new URL(`./migrations/${name}`, import.meta.url), "utf8");
  const before = read("0344_metric_interpretation_usage.sql"), after = read("0348_vectors_usage.sql");
  const body = (sql: string) => sql.slice(sql.indexOf("CREATE OR REPLACE FUNCTION record_noisia_usage()"), sql.indexOf("REVOKE ALL ON FUNCTION record_noisia_usage() FROM PUBLIC;"));
  const added = ` ELSIF TG_TABLE_NAME='signal_workspace_embedding_calls' THEN
  -- Settled once per call; what was reserved for it is the estimate. The person and the model are the run's.
  IF NEW.settled_micro_usd IS NULL THEN RETURN NEW; END IF;
  SELECT actor_user_id,profile->>'model' INTO a,m FROM signal_workspace_embedding_runs WHERE id=NEW.run_id;
  session_key:=NEW.run_id::text; charge_key:=NEW.id::text;
  f:='motor'; w:=NEW.workspace_id;
  estimate:=NEW.reserved_micro_usd/10000.0; actual:=NEW.settled_micro_usd/10000.0;
`;
  assert.equal(body(after).replace(added, ""), body(before), "every other path is as 0344 left it");
  assert.match(after, /CREATE OR REPLACE TRIGGER usage_vectors\s+AFTER INSERT OR UPDATE OF settled_micro_usd ON public\.signal_workspace_embedding_calls\s+FOR EACH ROW EXECUTE FUNCTION public\.record_noisia_usage\(\);/u);
  assert.match(after, /REVOKE ALL ON FUNCTION record_noisia_usage\(\) FROM PUBLIC;/u);
  assert.match(after, /RESET lock_timeout;\s*$/u);
});
