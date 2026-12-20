import test from "node:test";
import assert from "node:assert/strict";
import { signalListeningRunErrorCodeV1, startSignalListeningDrainerV1 } from "./signal-listening-job";
import { signalStudyErrorCodeV1, signalStudyRunStopCodeV1 } from "./signal-study-job";

/** A worker that takes one pass and then meets `error` on the first thing the pass reads. */
async function drainOnce(error: Error) {
  const sent: string[] = [], finished: unknown[][] = [];
  let taken = false;
  const query = async (sql: string, params: unknown[] = []) => {
    const text = sql.replace(/\s+/gu, " ").trim(); sent.push(text);
    if (text.startsWith("SELECT to_regclass")) return { rows: [{ ready: true }], rowCount: 1 };
    if (text.startsWith("UPDATE signal_listening_runs SET status='running'")) {
      if (taken) return { rows: [], rowCount: 0 };
      taken = true;
      return { rows: [{ id: "run-1", lease_token: "lease-1", workspace_id: "w1", plan: { planner: "listening_v1", configuration_id: "00000000-0000-4000-8000-000000000001",
        map_id: "00000000-0000-4000-8000-000000000002", input_usd_per_mtok: 0.042, lexicon_revision: 1 }, receipt: { claims: 1 }, cap_micro_usd: 1_000_000, spent_micro_usd: 0 }], rowCount: 1 };
    }
    if (text.startsWith("UPDATE signal_listening_runs SET status=$3")) { finished.push(params); return { rows: [], rowCount: 1 }; }
    if (text.startsWith("UPDATE signal_listening_runs SET lease_token=NULL,lease_until=NULL,updated_at=now() WHERE id=$1 AND lease_token=$2 AND status='running'")) return { rows: [], rowCount: 1 };
    throw error;
  };
  const database = { query, connect: async () => ({ query, release() {} }) };
  const warned: string[] = [], warn = console.warn;
  console.warn = (line: string) => { warned.push(line); };
  // The store of raw pages is only set up here: the pass stops before it writes any.
  const before = { url: process.env.SUPABASE_URL, key: process.env.SUPABASE_SERVICE_ROLE_KEY };
  process.env.SUPABASE_URL = "https://storage.invalid"; process.env.SUPABASE_SERVICE_ROLE_KEY = "synthetic-test-key";
  try {
    const drainer = startSignalListeningDrainerV1({ database: database as never, interval_ms: 3_600_000,
      env: { NOISIA_SIGNAL_LISTENING_ENABLED: "true", TYPESAFE_API_KEY: "synthetic-test-key" } as never });
    // Closing stops the worker before it takes anything: wait until it has dealt with the pass it took.
    for (let waited = 0; !warned.length && waited < 400; waited++) await new Promise(resolve => setTimeout(resolve, 5));
    await drainer.close();
  } finally {
    console.warn = warn;
    for (const [name, value] of [["SUPABASE_URL", before.url], ["SUPABASE_SERVICE_ROLE_KEY", before.key]] as const) { if (value === undefined) delete process.env[name]; else process.env[name] = value; }
  }
  return { warned, code: finished.at(-1)?.[4] ?? null, finished: finished.length,
    released: sent.filter(sql => sql.startsWith("UPDATE signal_listening_runs SET lease_token=NULL,lease_until=NULL")).length };
}

test("a pass that finds no free database connection is let go and taken again later; a database that fails ends it with a code that says so", async () => {
  const waiting = await drainOnce(new Error("timeout exceeded when trying to connect"));
  assert.deepEqual({ released: waiting.released, finished: waiting.finished }, { released: 1, finished: 0 });
  assert.deepEqual(waiting.warned, ["[listening] run run-1 waits: no database connection"]);
  const lost = await drainOnce(new Error("Connection terminated unexpectedly"));
  assert.deepEqual({ released: lost.released, finished: lost.finished, code: lost.code }, { released: 0, finished: 1, code: "listening_run_database_unavailable" });
  assert.deepEqual(lost.warned, ["[listening] run run-1 failed: listening_run_database_unavailable (Error: Connection terminated unexpectedly)"]);
});

test("a pass keeps its own code, names the database when it was the database, and is general otherwise", () => {
  const from = (message: string, code?: string) => signalListeningRunErrorCodeV1(Object.assign(new Error(message), code ? { code } : {}));
  assert.equal(from("jev_http_402"), "jev_http_402");
  assert.equal(from("listening_run_claims_exhausted"), "listening_run_claims_exhausted");
  assert.equal(from("canceling statement due to statement timeout", "57014"), "listening_run_statement_timeout");
  assert.equal(from("read ECONNRESET", "ECONNRESET"), "listening_run_database_unavailable");
  assert.equal(from("Cannot read properties of undefined"), "listening_run_failed");
});

test("a study that stops on a pass says why the pass stopped, when the pass says so", () => {
  assert.equal(signalStudyRunStopCodeV1({ status: "failed", error_code: "listening_run_database_unavailable" }), "study_run_database_unavailable");
  assert.equal(signalStudyRunStopCodeV1({ status: "failed", error_code: "listening_run_statement_timeout" }), "study_run_statement_timeout");
  assert.equal(signalStudyRunStopCodeV1({ status: "failed", error_code: "jev_http_402" }), "study_run_jev_http_402");
  // How the pass ended, as before, when it gives no cause a reader can act on.
  assert.equal(signalStudyRunStopCodeV1({ status: "failed", error_code: "listening_run_failed" }), "study_run_failed");
  assert.equal(signalStudyRunStopCodeV1({ status: "canceled" }), "study_run_canceled");
});

test("a pass that ran out of what the study gave it is the study at its ceiling: a pause, not a failure", () => {
  // The pass is given what the study has left, so the study says what a step of its own says when nothing is left.
  assert.equal(signalStudyRunStopCodeV1({ status: "cap_reached", error_code: null }), "study_cap_reached");
  assert.equal(signalStudyRunStopCodeV1({ status: "cap_reached", error_code: "jev_http_402" }), "study_cap_reached");
});

test("a study stopped by the database or the model's provider in a step of its own says so", () => {
  const pg = (code: string) => Object.assign(new Error("private statement text"), { code });
  assert.equal(signalStudyErrorCodeV1(pg("57014")), "study_statement_timeout");
  assert.equal(signalStudyErrorCodeV1(pg("ECONNRESET")), "study_database_unavailable");
  assert.equal(signalStudyErrorCodeV1(new Error("timeout exceeded when trying to connect")), "study_database_unavailable");
  // Anything else keeps the general code, and never the text of the error.
  assert.equal(signalStudyErrorCodeV1(new Error("Cannot read properties of undefined")), "study_failed");
  assert.equal(signalStudyErrorCodeV1("not an error"), "study_failed");
  assert.equal(signalStudyErrorCodeV1(new Error("listening_cycle_cap_reached")), "study_failed");
});

test("before dispatch storage is available, wake consumes no claim",async()=>{
  let probes=0,claims=0;
  const database={query:async(sql:string)=>{
    if(sql.startsWith("SELECT to_regclass")&&sql.includes("signal_listening_dispatches"))probes++;
    else claims++;
    return {rows:[{ready:false}]};
  }};
  const drainer=startSignalListeningDrainerV1({database:database as never,interval_ms:60_000,
    env:{NOISIA_SIGNAL_LISTENING_ENABLED:"true"} as never});
  drainer.wake();
  await drainer.close();
  assert.ok(probes>=1);
  assert.equal(claims,0);
});
