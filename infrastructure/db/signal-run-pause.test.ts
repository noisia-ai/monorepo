import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { continueSignalListeningCycleV1 } from "./signal-listening-cycle";
import { reconcileStudyDispatch, cancelSignalStudyV1, continueSignalStudyV1, discardSignalStudyV1, readSignalStudiesV1, signalStudyContinuableV1 } from "./signal-study";
import { SIGNAL_LISTENING_CYCLE_CEILING_MICRO_USD_V1, SIGNAL_SPEND_CEILING_MAX_MICRO_USD_V1, SIGNAL_STUDY_CEILING_MICRO_USD_V1 } from "./signal-spend-ceiling";

type Call = { sql: string; params: unknown[] };
const workspace_id = "00000000-0000-4000-8000-000000000002", actor_user_id = "00000000-0000-4000-8000-000000000009";
const study_id = "00000000-0000-4000-8000-000000000001", cycle_id = "00000000-0000-4000-8000-00000000000c";
const run_id = "00000000-0000-4000-8000-0000000000a1", other_run = "00000000-0000-4000-8000-0000000000a2";
const allowed = [{ workspace_status: "active", brand_status: "active", organization_status: "active", brand_same_organization: true, actor_status: "active",
  user_type: "noisia_internal", primary_role: "noisia_admin", same_organization: true, brand_access_level: null }];
function fake(answer: (call: Call) => unknown[] | undefined) {
  const calls: Call[] = [];
  const query = async (sql: string, params: unknown[] = []) => {
    calls.push({ sql, params });
    const given = sql.includes("brand_same_organization") ? allowed : answer({ sql, params });
    return { rows: given ?? [], rowCount: given?.length ?? 1 };
  };
  return { calls, database: { query, connect: async () => ({ query, release: () => undefined }) } as never };
}

test("a study that reached its ceiling goes on under a new one, with what it paid for", async () => {
  const { calls, database } = fake(call => call.sql.includes("SELECT status,error_code FROM signal_studies") ? [{ status: "failed", error_code: "study_cap_reached" }]
    : call.sql.includes("SELECT state->'runs' runs FROM signal_studies") ? [{ runs: {} }] : undefined);
  assert.deepEqual(await continueSignalStudyV1({ database, workspace_id, actor_user_id, study_id }), { study_id, continued: true });
  const raise = calls.find(call => call.sql.startsWith("UPDATE signal_studies SET cap_micro_usd="))!;
  // The new ceiling is counted from what was spent, not from the old ceiling: a study never comes back with no room.
  assert.match(raise.sql, /LEAST\(\$2::bigint,spent_micro_usd\+\$3::bigint\)/u);
  assert.deepEqual(raise.params, [study_id, SIGNAL_SPEND_CEILING_MAX_MICRO_USD_V1, SIGNAL_STUDY_CEILING_MICRO_USD_V1]);
  const requeue = calls.find(call => call.sql.includes("UPDATE signal_studies SET status='queued'"))!;
  assert.ok(calls.indexOf(raise) < calls.indexOf(requeue), "the ceiling moves before the study is back in the queue");
});

test("a study stopped by something outside it goes on with what it paid for, under the ceiling it had", async () => {
  const codes = ["study_run_database_unavailable", "study_run_statement_timeout", "study_run_jev_http_402", "study_run_jev_http_529", "study_run_failed",
    "study_database_unavailable", "study_statement_timeout", "study_review_http_401", "study_review_unreachable"];
  for (const error_code of codes) {
    assert.equal(signalStudyContinuableV1("failed", error_code), "retry", error_code);
    const { calls, database } = fake(call => call.sql.includes("SELECT status,error_code FROM signal_studies") ? [{ status: "failed", error_code }]
      : call.sql.includes("SELECT state->'runs' runs FROM signal_studies") ? [{ runs: { "study_axes_v1:1": run_id } }]
      : call.sql.includes("FROM signal_listening_runs WHERE id=ANY") ? [] : undefined);
    assert.deepEqual(await continueSignalStudyV1({ database, workspace_id, actor_user_id, study_id }), { study_id, continued: true }, error_code);
    // Nothing was wrong with its money: the ceiling stays where it was.
    assert.equal(calls.some(call => call.sql.startsWith("UPDATE signal_studies SET cap_micro_usd=")), false, error_code);
    // The pass that did not finish is asked for again, and asks only what has no answer; finished steps and answers stay.
    const requeue = calls.find(call => call.sql.includes("UPDATE signal_studies SET status='queued'"))!;
    assert.deepEqual(requeue.params, [study_id, "{}"]);
    assert.match(requeue.sql, /state=jsonb_set\(state,'\{runs\}',\$2::jsonb,true\)-'attempts'/u);
  }
  // A pass that ran out of what the study gave it, as studies before this stored it: the ceiling moves.
  assert.equal(signalStudyContinuableV1("failed", "study_run_cap_reached"), "ceiling");
  assert.equal(signalStudyContinuableV1("failed", "study_cap_reached"), "ceiling");
});

test("a result, a study a person stopped and one that is not stopped do not go on", () => {
  for (const [status, error_code] of [["failed", "study_failed"], ["failed", "study_market_mismatch"], ["failed", "study_agent_attempts_exhausted"], ["failed", "study_run_canceled"],
    ["failed", null], ["canceled", "study_canceled"], ["completed", null], ["running", null], ["queued", null], ["running", "study_run_statement_timeout"]] as const) {
    assert.equal(signalStudyContinuableV1(status, error_code), null, `${status} ${error_code}`);
  }
});

test("a person stops a study for good: its passes in flight stop, what they spent is charged once, and the worker can write nothing more", async () => {
  const runs = { "study_axes_v1:1": run_id, "study_market_v1:1": other_run };
  const { calls, database } = fake(call => call.sql.startsWith("SELECT status,state->'runs' runs") ? [{ status: "running", runs, charged: { [other_run]: true } }]
    : call.sql.startsWith("SELECT id::text,spent_micro_usd::float8 spent") ? [{ id: run_id, spent: 1_234_567.2 }] : undefined);
  assert.deepEqual(await cancelSignalStudyV1({ database, workspace_id, actor_user_id, study_id }), { study_id, canceled: true });
  const stopped = calls.find(call => call.sql.startsWith("UPDATE signal_listening_runs SET status='canceled'"))!;
  assert.match(stopped.sql.replace(/\s+/gu, " "), /lease_token=NULL,lease_until=NULL,completed_at=now\(\),updated_at=now\(\) WHERE id=ANY\(\$1::uuid\[\]\) AND workspace_id=\$2 AND kind='study' AND status IN\('queued','running'\)$/u);
  assert.deepEqual(stopped.params, [[run_id, other_run], workspace_id, "study_canceled"]);
  // Only the pass the study had not been charged for is read, after it was stopped.
  const owed = calls.find(call => call.sql.startsWith("SELECT id::text,spent_micro_usd::float8 spent"))!;
  assert.deepEqual(owed.params, [[run_id], workspace_id]);
  assert.ok(calls.indexOf(stopped) < calls.indexOf(owed));
  const ended = calls.find(call => call.sql.startsWith("UPDATE signal_studies SET status='canceled'"))!;
  assert.match(ended.sql.replace(/\s+/gu, " "), /^UPDATE signal_studies SET status='canceled',error_code=\$2,lease_token=NULL,lease_until=NULL,completed_at=now\(\),updated_at=now\(\), spent_micro_usd=spent_micro_usd\+\$3,/u);
  assert.deepEqual(ended.params, [study_id, "study_canceled", 1_234_568, JSON.stringify({ [run_id]: true })]);
  // The worker writes with the lease it was given (`WHERE id=$1 AND lease_token=$2`): without it, it writes nothing.
  const source = readFileSync(new URL("./signal-study.ts", import.meta.url), "utf8");
  assert.match(source, /lease_token=NULL,lease_until=NULL,completed_at=now\(\),updated_at=now\(\) WHERE id=\$1 AND lease_token=\$2`/u);
  assert.ok(source.includes("WHERE id=$1 AND lease_token=$2 AND status='running'"), "its steps advance only under the lease");
});

test("a study that already ended is not stopped again, and only who may run a study may stop one", async () => {
  for (const status of ["completed", "failed", "canceled"]) {
    const { calls, database } = fake(call => call.sql.startsWith("SELECT status,state->'runs' runs") ? [{ status, runs: { "study_axes_v1:1": run_id }, charged: null }] : undefined);
    assert.deepEqual(await cancelSignalStudyV1({ database, workspace_id, actor_user_id, study_id }), { study_id, canceled: false });
    assert.equal(calls.some(call => call.sql.startsWith("UPDATE")), false, status);
  }
  const missing = fake(() => undefined);
  await assert.rejects(cancelSignalStudyV1({ database: missing.database, workspace_id, actor_user_id, study_id }), /study_unavailable/u);
  assert.deepEqual(missing.calls.find(call => call.sql.startsWith("SELECT status,state->'runs' runs"))!.params, [study_id, workspace_id]);
  await assert.rejects(cancelSignalStudyV1({ database: missing.database, workspace_id, actor_user_id, study_id: "not-a-study" }), /study_request_invalid/u);
  // A study waiting with no pass yet is stopped too.
  const waiting = fake(call => call.sql.startsWith("SELECT status,state->'runs' runs") ? [{ status: "queued", runs: null, charged: null }] : undefined);
  assert.deepEqual(await cancelSignalStudyV1({ database: waiting.database, workspace_id, actor_user_id, study_id }), { study_id, canceled: true });
  assert.equal(waiting.calls.some(call => call.sql.includes("signal_listening_runs")), false);
  assert.deepEqual(waiting.calls.find(call => call.sql.startsWith("UPDATE signal_studies SET status='canceled'"))!.params, [study_id, "study_canceled", 0, "{}"]);
});

test("an operator goes on with a study under the ceiling somebody approved, whatever stopped it, and never below what it spent", async () => {
  for (const error_code of ["study_run_jev_http_402", "study_cap_reached"]) {
    const { calls, database } = fake(call => call.sql.includes("SELECT status,error_code FROM signal_studies") ? [{ status: "failed", error_code }]
      : call.sql.includes("SELECT state->'runs' runs FROM signal_studies") ? [{ runs: {} }] : undefined);
    assert.deepEqual(await continueSignalStudyV1({ database, workspace_id, actor_user_id, study_id, cap_micro_usd: 8_760_000 }), { study_id, continued: true }, error_code);
    const set = calls.filter(call => call.sql.startsWith("UPDATE signal_studies SET cap_micro_usd="));
    // One ceiling is set, the one named: not the room the study had left, and not a whole ceiling more.
    assert.equal(set.length, 1, error_code);
    assert.equal(set[0]!.sql, "UPDATE signal_studies SET cap_micro_usd=GREATEST(spent_micro_usd,$2::bigint),updated_at=now() WHERE id=$1");
    assert.deepEqual(set[0]!.params, [study_id, 8_760_000]);
    assert.ok(calls.indexOf(set[0]!) < calls.findIndex(call => call.sql.includes("UPDATE signal_studies SET status='queued'")), "the ceiling is set before the study is back in the queue");
  }
  // A study that cannot go on is not given a ceiling either.
  const done = fake(call => call.sql.includes("SELECT status,error_code FROM signal_studies") ? [{ status: "completed", error_code: null }] : undefined);
  assert.deepEqual(await continueSignalStudyV1({ database: done.database, workspace_id, actor_user_id, study_id, cap_micro_usd: 8_760_000 }), { study_id, continued: false });
  assert.equal(done.calls.some(call => call.sql.startsWith("UPDATE signal_studies")), false);
  // A ceiling that is not one is refused before anything is read.
  for (const cap_micro_usd of [0, -1, 200_000_001, 1.5]) {
    const refused = fake(() => undefined);
    await assert.rejects(continueSignalStudyV1({ database: refused.database, workspace_id, actor_user_id, study_id, cap_micro_usd }), /study_cap_invalid/u);
    assert.equal(refused.calls.length, 0);
  }
  // No screen names a ceiling: the route goes on as it did.
  const route = readFileSync(new URL("../../apps/studio/src/app/api/data-os/signal/[workspaceId]/studies/[studyId]/route.ts", import.meta.url), "utf8");
  assert.equal(route.includes("cap_micro_usd"), false);
  const script = readFileSync(new URL("../../services/workers/scripts/signal-listening-run.ts", import.meta.url), "utf8");
  assert.ok(script.includes('mode === "study-continue"') && script.includes('...(flag("cap-usd") ? { cap_micro_usd: Math.round(Number(flag("cap-usd")) * 1e6) } : {})'));
});

test("only a study that can go on is continued: a failure of its own, a finished study or one of another workspace is left as it is", async () => {
  for (const row of [{ status: "failed", error_code: "study_failed" }, { status: "completed", error_code: null }, { status: "running", error_code: null }]) {
    const { calls, database } = fake(call => call.sql.includes("SELECT status,error_code FROM signal_studies") ? [row] : undefined);
    assert.deepEqual(await continueSignalStudyV1({ database, workspace_id, actor_user_id, study_id }), { study_id, continued: false });
    assert.equal(calls.some(call => call.sql.startsWith("UPDATE signal_studies")), false);
  }
  const missing = fake(() => undefined);
  await assert.rejects(continueSignalStudyV1({ database: missing.database, workspace_id, actor_user_id, study_id }), /study_unavailable/u);
  // The study is looked for inside the workspace of the request.
  assert.deepEqual(missing.calls.find(call => call.sql.includes("SELECT status,error_code FROM signal_studies"))!.params, [study_id, workspace_id]);
  await assert.rejects(continueSignalStudyV1({ database: missing.database, workspace_id, actor_user_id, study_id: "not-a-study" }), /study_request_invalid/u);
});

test("a topic loop that reached its ceiling returns to the queue under a new one, where it left", async () => {
  const { calls, database } = fake(call => call.sql.includes("FROM signal_listening_cycles WHERE id=$1 AND status='failed' AND error_code=$2")
    ? [{ workspace_id, created_at: "2026-01-01 00:00:00+00" }] : undefined);
  assert.equal(await continueSignalListeningCycleV1(database, cycle_id), true);
  assert.deepEqual(calls.find(call => call.sql.includes("status='failed' AND error_code=$2"))!.params, [cycle_id, "listening_cycle_cap_reached"]);
  const back = calls.find(call => call.sql.includes("UPDATE signal_listening_cycles SET status='queued'"))!;
  assert.match(back.sql, /cap_micro_usd=LEAST\(\$2::bigint,spent_micro_usd\+\$3::bigint\)/u);
  assert.deepEqual(back.params, [cycle_id, SIGNAL_SPEND_CEILING_MAX_MICRO_USD_V1, SIGNAL_LISTENING_CYCLE_CEILING_MICRO_USD_V1]);
});

test("a loop is not continued while other work of the workspace is in the queue or once a newer loop exists, nor when it is not paused", async () => {
  const busy = fake(call => call.sql.includes("status='failed' AND error_code=$2") ? [{ workspace_id, created_at: "2026-01-01 00:00:00+00" }]
    : call.sql.includes("UNION ALL SELECT 1 FROM signal_listening_runs") ? [{ "?column?": 1 }] : undefined);
  await assert.rejects(continueSignalListeningCycleV1(busy.database, cycle_id), /listening_run_active/u);
  assert.equal(busy.calls.some(call => call.sql.includes("UPDATE signal_listening_cycles SET status='queued'")), false);
  // The same check that looks for work in the queue looks for a loop created after this one.
  assert.match(busy.calls.find(call => call.sql.includes("UNION ALL SELECT 1 FROM signal_listening_runs"))!.sql, /created_at>\$3::timestamptz/u);
  const notPaused = fake(() => undefined);
  assert.equal(await continueSignalListeningCycleV1(notPaused.database, cycle_id), false);
  assert.equal(await continueSignalListeningCycleV1(notPaused.database, "not-a-loop"), false);
});

test("the list of studies says of each one whether it can go on, and why, and whether it can be stopped", async () => {
  const rows = [{ id: "a", status: "failed", error_code: "study_cap_reached" }, { id: "b", status: "failed", error_code: "study_run_statement_timeout" },
    { id: "c", status: "failed", error_code: "study_failed" }, { id: "d", status: "running", error_code: null }, { id: "e", status: "queued", error_code: null },
    { id: "f", status: "completed", error_code: null }, { id: "g", status: "canceled", error_code: "study_canceled" }];
  const { database } = fake(call => call.sql.includes("FROM signal_studies WHERE workspace_id=$1 AND NOT receipt ? 'edition_of' AND ($2::uuid IS NULL OR id=$2)") ? rows : undefined);
  const read = await readSignalStudiesV1({ database, workspace_id, actor_user_id });
  assert.deepEqual(read.studies.map(study => [study.id, study.can_continue, study.can_cancel]),
    [["a", "ceiling", false], ["b", "retry", false], ["c", null, false], ["d", null, true], ["e", null, true], ["f", null, false], ["g", null, false]]);
});

test("a failed or stopped study is set aside without touching it, once, and nothing else is", async () => {
  for (const status of ["failed", "canceled"]) {
    const { calls, database } = fake(call => call.sql.startsWith("SELECT status,receipt ? 'discarded' discarded") ? [{ status, discarded: false }] : undefined);
    assert.deepEqual(await discardSignalStudyV1({ database, workspace_id, actor_user_id, study_id }), { study_id, discarded: true });
    const written = calls.filter(call => call.sql.startsWith("UPDATE"));
    assert.equal(written.length, 1);
    // Only who set it aside and when is kept: not its status, its spend, its passes or its result.
    assert.match(written[0]!.sql.replace(/\s+/gu, " "), /^UPDATE signal_studies SET receipt=receipt\|\|jsonb_build_object\('discarded',jsonb_build_object\('at',clock_timestamp\(\)::text,'by',\$2::text\)\),updated_at=now\(\) WHERE id=\$1$/u);
    assert.deepEqual(written[0]!.params, [study_id, actor_user_id]);
  }
  // Asked twice it is the same, and nothing is written again.
  const again = fake(call => call.sql.startsWith("SELECT status,receipt ? 'discarded' discarded") ? [{ status: "failed", discarded: true }] : undefined);
  assert.deepEqual(await discardSignalStudyV1({ database: again.database, workspace_id, actor_user_id, study_id }), { study_id, discarded: true });
  assert.equal(again.calls.some(call => call.sql.startsWith("UPDATE")), false);
  // A study that is waiting, at work or finished is not set aside.
  for (const status of ["queued", "running", "completed"]) {
    const { calls, database } = fake(call => call.sql.startsWith("SELECT status,receipt ? 'discarded' discarded") ? [{ status, discarded: false }] : undefined);
    assert.deepEqual(await discardSignalStudyV1({ database, workspace_id, actor_user_id, study_id }), { study_id, discarded: false });
    assert.equal(calls.some(call => call.sql.startsWith("UPDATE")), false, status);
  }
  const missing = fake(() => undefined);
  await assert.rejects(discardSignalStudyV1({ database: missing.database, workspace_id, actor_user_id, study_id }), /study_unavailable/u);
  assert.deepEqual(missing.calls.find(call => call.sql.startsWith("SELECT status,receipt ? 'discarded' discarded"))!.params, [study_id, workspace_id]);
  await assert.rejects(discardSignalStudyV1({ database: missing.database, workspace_id, actor_user_id, study_id: "not-a-study" }), /study_request_invalid/u);
});

test("a study set aside leaves the list, and the list says which studies can be", async () => {
  const rows = [{ id: "a", status: "failed", error_code: "study_run_statement_timeout", discarded: false }, { id: "b", status: "canceled", error_code: "study_canceled", discarded: false },
    { id: "c", status: "running", error_code: null, discarded: false }, { id: "d", status: "completed", error_code: null, discarded: false },
    { id: "e", status: "failed", error_code: "study_failed", discarded: true }];
  const { calls, database } = fake(call => call.sql.includes("FROM signal_studies WHERE workspace_id=$1 AND NOT receipt ? 'edition_of' AND ($2::uuid IS NULL OR id=$2)") ? rows : undefined);
  const read = await readSignalStudiesV1({ database, workspace_id, actor_user_id });
  assert.deepEqual(read.studies.map(study => [study.id, study.can_discard]), [["a", true], ["b", true], ["c", false], ["d", false], ["e", false]]);
  // The list leaves out what was set aside; a study asked for by its id is read all the same.
  const list = calls.find(call => call.sql.includes("($2::uuid IS NULL OR id=$2)"))!;
  assert.ok(list.sql.includes("AND ($2::uuid IS NOT NULL OR NOT receipt ? 'discarded') ORDER BY created_at DESC LIMIT 50"));
  assert.ok(list.sql.includes("receipt ? 'discarded' discarded"));
  // What the brand's last finished study cost does not depend on it: only a failed or stopped study is ever set aside.
  assert.ok(calls.some(call => call.sql.includes("status='completed' AND NOT receipt ? 'edition_of' ORDER BY completed_at DESC LIMIT 1")));
});

test("an uncertain author dispatch needs an exact receipt before retry",async()=>{
  const request={workspace_id,actor_user_id,study_id,dispatch:"book_read_topics:sent:2",receipt:"synthetic_2",cost_micro_usd:120};
  assert.equal(signalStudyContinuableV1("failed","study_author_delivery_unknown"),null);
  assert.equal(signalStudyContinuableV1("failed","study_agent_answer_invalid"),"retry");
  const {database,calls}=fake(()=>undefined);
  await reconcileStudyDispatch({...request,database});
  const written=calls.find(call=>call.sql.includes("spent_micro_usd=spent_micro_usd+"));
  assert.deepEqual(written?.params.slice(0,4),[study_id,workspace_id,request.dispatch,"book_read_topics:settled:2"]);
  assert.equal(written?.params[5],120);
  await assert.rejects(reconcileStudyDispatch({...request,database:fake(()=>[]).database}));
  await assert.rejects(reconcileStudyDispatch({...request,database,cost_micro_usd:-1}));
});

test("edition continuation grants enough room once but cannot exceed the study hard limit",async()=>{
  const {writingBudget}=await import("./study-revisions");
  const budget=writingBudget({spent:1000,cap:1100},300,200);
  assert.ok(budget.paused && budget.possible && budget.cap>=1300);
  assert.equal(writingBudget({spent:1000,cap:1300},300,300).paused,false);
  assert.equal(writingBudget({spent:SIGNAL_SPEND_CEILING_MAX_MICRO_USD_V1-10,cap:SIGNAL_SPEND_CEILING_MAX_MICRO_USD_V1},300,200).possible,false);
});

test("an edition receipt reconciles a completed study without putting measurement back on the queue",async()=>{
  const request={workspace_id,actor_user_id,study_id,dispatch:"edition_xl:sent:2",receipt:"synthetic_edition",cost_micro_usd:220};
  const {database,calls}=fake(()=>undefined);
  assert.deepEqual(await reconcileStudyDispatch({...request,database}),{reconciled:true});
  assert.ok(calls.some(c=>c.params[3]==="edition_xl:settled:2" && c.params[5]===220));
  await assert.rejects(reconcileStudyDispatch({...request,database:fake(()=>[]).database}));
  await assert.rejects(reconcileStudyDispatch({...request,database,dispatch:"edition_xl:sent:0"}));
});
