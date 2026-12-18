import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  beginSignalListeningPurityCallV1,
  beginSignalListeningRewriteV1,
  chargeSignalListeningCycleV1,
  recordSignalListeningPurityAnswerV1,
  recordSignalListeningReviewAnswerV1,
  recordSignalListeningRewriteV1,
} from "../../infrastructure/db/signal-listening-cycle.ts";

// Use the same settlement code as the worker. The migrated usage schema and
// authorized workspace are real. Keep this accounting example out of the UI.
export async function cycleUsage(db, scope) {
  const c = await db.connect();
  const cycle = { id: randomUUID(), lease_token: randomUUID() },
    round = { id: randomUUID() };
  try {
    // Exercise the installed trigger function with an isolated study and real workspace.
    await c.query("BEGIN");
    try {
      const id=randomUUID();
      await c.query(`CREATE TEMP TABLE signal_studies(
          id uuid, workspace_id uuid, requested_by_user_id uuid, status text, error_code text,
          receipt jsonb, state jsonb, spent_micro_usd bigint
        ) ON COMMIT DROP;
        CREATE TRIGGER usage_study AFTER UPDATE ON pg_temp.signal_studies
        FOR EACH ROW EXECUTE FUNCTION public.record_noisia_usage()`);
      await c.query(`INSERT INTO pg_temp.signal_studies VALUES
        ($1,$2,$3,'running',NULL,'{"step_baseline":0,"step_estimate":80000}','{"answers":{}}',0)`,
        [id,scope.workspace,scope.actor]);
      await c.query(`UPDATE pg_temp.signal_studies SET status='cap_reached';
        UPDATE pg_temp.signal_studies SET status='running',spent_micro_usd=10000;
        UPDATE pg_temp.signal_studies SET spent_micro_usd=30000`);
      const {rows}=await c.query(`SELECT actual_cents::int AS amount,estimated_cents::int AS estimate,paused
        FROM public.noisia_usage_events WHERE session_digest=sha256(convert_to('signal_studies:'||$1,'UTF8'))
        ORDER BY actual_cents`,[id]);
      assert.deepEqual(rows,[
        {amount:0,estimate:null,paused:true},
        {amount:1,estimate:8,paused:false},
        {amount:2,estimate:null,paused:false}
      ]);
    } finally { await c.query("ROLLBACK"); }
    await c.query("BEGIN");
    try {
      await c.query(`INSERT INTO signal_listening_cycles
        (id,workspace_id,base_map_id,configuration_id,lexicon_revision,policy,cap_micro_usd,requested_by_user_id)
        SELECT $1,workspace_id,base_map_id,configuration_id,lexicon_revision,'{}',500000,$3
        FROM signal_studies WHERE workspace_id=$2 LIMIT 1`,[cycle.id,scope.workspace,scope.actor]);
      await c.query(`INSERT INTO signal_listening_rounds(id,cycle_id,workspace_id,round_no,catalog)
        VALUES ($1,$2,$3,1,'[]')`,[round.id,cycle.id,scope.workspace]);
      for (const linked of [true,false]) {
        const id = randomUUID();
        await c.query(`INSERT INTO signal_listening_runs(id,workspace_id,kind,plan,cap_micro_usd)
          VALUES ($1,$2,'topics_round',jsonb_build_object('round_id',$3::text),500000)`,
          [id,scope.workspace,linked?round.id:randomUUID()]);
        const events=async()=> (await c.query(`SELECT actor_id,actual_cents::float8 amount FROM noisia_usage_events
          WHERE session_digest=sha256(convert_to('signal_listening_runs:'||$1::text,'UTF8')) ORDER BY amount`,[id])).rows;
        for(const cost of [10000,20000])
          await c.query("UPDATE signal_listening_runs SET status='running',spent_micro_usd=$2 WHERE id=$1",[id,cost]);
        assert.deepEqual(await events(),[]);
        await c.query("UPDATE signal_listening_runs SET status='cap_reached' WHERE id=$1",[id]);
        await c.query("UPDATE signal_listening_runs SET status='running',spent_micro_usd=30000 WHERE id=$1",[id]);
        await c.query("UPDATE signal_listening_runs SET status='completed' WHERE id=$1",[id]);
        assert.deepEqual(await events(),[1,2].map(amount=>({actor_id:linked?scope.actor:null,amount})));
      }
    } finally { await c.query("ROLLBACK"); }
    await c.query(`CREATE TEMP TABLE noisia_usage_events (LIKE public.noisia_usage_events INCLUDING ALL);
      CREATE TEMP TABLE signal_listening_cycles(id uuid, lease_token uuid, workspace_id uuid, requested_by_user_id uuid,
        cap_micro_usd bigint, spent_micro_usd bigint, updated_at timestamptz);
      CREATE TEMP TABLE signal_listening_rounds(id uuid, cycle_id uuid, step text, review jsonb, updated_at timestamptz);
      SET search_path=pg_temp,public,extensions`);
    await c.query("INSERT INTO signal_listening_cycles VALUES ($1,$2,$3,$4,2000000,0,now())", [
      cycle.id,
      cycle.lease_token,
      scope.workspace,
      scope.actor,
    ]);
    await c.query("INSERT INTO signal_listening_rounds VALUES ($1,$2,'asked',NULL,now())", [
      round.id,
      cycle.id,
    ]);
    const query = (sql, params) =>
      c.query(
        sql === "SET LOCAL search_path=public,extensions,pg_temp"
          ? "SET LOCAL search_path=pg_temp,public,extensions"
          : sql,
        params,
      );
    const database = { query, connect: async () => ({ query, release() {} }) };
    const hold = { max_attempts: 2, reserve_micro_usd: 100000 };
    const foreign = { id: randomUUID() };
    await c.query("INSERT INTO signal_listening_rounds VALUES ($1,$2,'asked',NULL,now())", [
      foreign.id,
      randomUUID(),
    ]);
    assert.equal(await beginSignalListeningPurityCallV1(database, cycle, foreign, "a", hold), null);
    await recordSignalListeningPurityAnswerV1(database, cycle, foreign, "a", {}, 1000);
    assert.equal(await beginSignalListeningPurityCallV1(database, cycle, round, "a", hold), 1);
    assert.equal((await c.query("SELECT FROM noisia_usage_events")).rowCount, 0);
    for (let i = 0; i < 2; i++)
      await recordSignalListeningPurityAnswerV1(
        database,
        cycle,
        round,
        "a",
        { model: "claude-sonnet-4-6" },
        20000,
        100000,
      );
    await beginSignalListeningPurityCallV1(database, cycle, round, "b", hold);
    await recordSignalListeningPurityAnswerV1(
      database,
      cycle,
      round,
      "b",
      { outcome_unknown: true },
      100000,
      100000,
    );
    await c.query("UPDATE signal_listening_rounds SET step='regrouped'");
    assert.equal(await beginSignalListeningRewriteV1(database, cycle, foreign, hold), null);
    await recordSignalListeningReviewAnswerV1(database, cycle, foreign, {}, 1000);
    await recordSignalListeningRewriteV1(database, cycle, foreign, { topics: [], cost_micro_usd: 1000 });
    assert.equal(
      (await c.query("SELECT review FROM signal_listening_rounds WHERE id=$1", [foreign.id])).rows[0].review,
      null,
    );
    await beginSignalListeningRewriteV1(database, cycle, round, hold);
    for (let i = 0; i < 2; i++) {
      await recordSignalListeningRewriteV1(
        database,
        cycle,
        round,
        { topics: [], cost_micro_usd: 30000 },
        100000,
      );
      await recordSignalListeningReviewAnswerV1(
        database,
        cycle,
        round,
        { model: "private@example.invalid" },
        40000,
      );
    }
    await chargeSignalListeningCycleV1(database, cycle, 5000);
    // The run's own receipt was already metered. Adding it to the cycle
    // changes its balance only.
    await c.query("UPDATE signal_listening_cycles SET spent_micro_usd=spent_micro_usd+70000");
    const { rows } =
      await c.query(`SELECT actual_cents::float8 actual, estimated_cents::float8 estimate,model,
        organization_id,brand_id,actor_id,workspace_id,feature FROM noisia_usage_events ORDER BY actual_cents`);
    assert.deepEqual(
      rows.map((r) => [r.actual, r.estimate]),
      [
        [0.5, null],
        [2, 10],
        [3, 10],
        [4, null],
        [null, 10],
      ],
    );
    assert.deepEqual(
      rows.map((r) => r.model),
      [null, "claude-sonnet-4-6", null, null, null],
    );
    assert.ok(
      rows.every(
        (r) =>
          r.feature === "motor" &&
          r.organization_id === scope.organization &&
          r.brand_id === scope.brand &&
          r.workspace_id === scope.workspace &&
          r.actor_id === scope.actor,
      ),
    );
    assert.equal(
      (await c.query("SELECT spent_micro_usd::int total FROM signal_listening_cycles")).rows[0].total,
      265000,
    );
  } finally {
    c.release(true);
  }
}
