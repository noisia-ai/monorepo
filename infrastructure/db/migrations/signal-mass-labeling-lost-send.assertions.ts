import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { recoverMassLabelingJevReceiptsV1 } from "../../../services/workers/src/workers/signal-mass-labeling-jev-recovery";
import { MASS_LABELING_JEV_WORKER_LOST_REASON_V1 } from "../signal-mass-labeling-jev-recovery";
import { loadMassLabelingProductStatusV2, retryMassLabelingProductV2 } from "../signal-mass-labeling-product";
import type { LabelingDatabaseV1 } from "../signal-mention-facets";

type Storage = NonNullable<Parameters<typeof recoverMassLabelingJevReceiptsV1>[0]["storage"]>;

/**
 * A run stopped on one synchronous send whose outcome is unknown. Every case below starts from that state and is
 * rolled back, so the caller goes on with the send exactly as it found it.
 *
 * The send is given up only when storage was searched and holds no answer, no worker holds the run and a Noisia user
 * asks for the Retry. Giving it up frees the Retry and nothing else: its whole reservation stays counted.
 */
export async function assertMassLabelingJevLostSendReleaseV1(args: {
  database: LabelingDatabaseV1; query: PoolClient["query"]; workspace_id: string; actor_user_id: string; map_id: string;
  run_id: string; call_id: string;
  /** Storage as the fixture left it: it holds the answer of the send. */
  storage: Storage;
  /** Takes the lease of the run, as a worker that is alive does. */
  claim(run_id: string): Promise<unknown>;
}) {
  const { query, run_id, call_id } = args, retry = () => retryMassLabelingProductV2({ ...args, run_id });
  const empty: Storage = { ...args.storage, async recoverIncomplete() { return null; } };
  const call = async () => (await query("SELECT to_jsonb(c) snapshot FROM signal_labeling_calls c WHERE id=$1", [call_id])).rows[0].snapshot as Record<string, unknown>;
  const result = async () => (await query("SELECT to_jsonb(r) snapshot FROM signal_mass_labeling_results r WHERE call_id=$1", [call_id])).rows[0].snapshot;
  // The two sums the product spends against: what the run has committed, and what the organization holds as uncertain.
  const books = async () => (await query(`SELECT
      COALESCE(sum(CASE WHEN status IN('settled','failed') THEN COALESCE(settled_micro_usd,0)+terminal_exposure_micro_usd ELSE reserved_micro_usd END),0)::text run_exposure,
      (COALESCE(sum(reserved_micro_usd) FILTER(WHERE status='unknown'),0)+COALESCE(sum(terminal_exposure_micro_usd),0))::text uncertain,
      COALESCE(sum(settled_micro_usd) FILTER(WHERE status='settled' OR status='failed' AND settled_micro_usd IS NOT NULL),0)::text confirmed
    FROM signal_labeling_calls WHERE run_id=$1`, [run_id])).rows[0];
  const scenario = async (name: string, work: () => Promise<void>) => {
    await query(`SAVEPOINT ${name}`);
    try { await work(); } finally { await query(`ROLLBACK TO SAVEPOINT ${name}`); await query(`RELEASE SAVEPOINT ${name}`); }
  };
  const before = await call(), outcome = await result(), booked = await books();
  assert.equal(before.status, "unknown");
  assert.equal(before.stop_reason, null);
  assert.equal(outcome.status, "error");

  await scenario("lost_send_answer_in_storage", async () => {
    // Storage holds the answer: nothing says it is absent, and the Retry keeps asking for the recovery.
    await assert.rejects(retry(), /receipt_recovery_required/);
    assert.deepEqual(await call(), before);
  });

  await scenario("lost_send_live_worker", async () => {
    // A worker holds the run. The search does not run for it, and a mark that was already there frees nothing.
    await query("UPDATE signal_labeling_calls SET stop_reason=$2 WHERE id=$1", [call_id, MASS_LABELING_JEV_WORKER_LOST_REASON_V1]);
    await args.claim(run_id);
    assert.deepEqual(await recoverMassLabelingJevReceiptsV1({ database: args.database, run_id, storage: empty }), { recovered: 0, absent: 0 });
    await assert.rejects(retry(), /retry_unavailable/);
    assert.equal((await call()).status, "unknown");
    assert.deepEqual(await books(), booked);
  });

  await scenario("lost_send_of_a_batch", async () => {
    // A send that belongs to a provider batch is reconciled with the provider, never given up here.
    await query("UPDATE signal_labeling_calls SET provider_batch_id='msgbatch_lost_send' WHERE id=$1", [call_id]);
    assert.deepEqual(await recoverMassLabelingJevReceiptsV1({ database: args.database, run_id, storage: empty }), { recovered: 0, absent: 0 });
    await query("UPDATE signal_labeling_calls SET stop_reason=$2 WHERE id=$1", [call_id, MASS_LABELING_JEV_WORKER_LOST_REASON_V1]);
    await assert.rejects(retry(), /receipt_recovery_required/);
    assert.equal((await call()).status, "unknown");
    assert.deepEqual(await books(), booked);
  });

  await scenario("lost_send_answer_found_after_the_search", async () => {
    // Recorded as absent, and then storage holds the answer after all. The record is not final: the next search
    // recovers the answer as it would any other, and the Retry gives nothing up.
    assert.deepEqual(await recoverMassLabelingJevReceiptsV1({ database: args.database, run_id, storage: empty }), { recovered: 0, absent: 1 });
    assert.deepEqual(await recoverMassLabelingJevReceiptsV1({ database: args.database, run_id, storage: args.storage }), { recovered: 1, absent: 0 });
    const settled = await call();
    assert.equal(settled.status, "settled");
    assert.equal(Number(settled.terminal_exposure_micro_usd), 0);
    assert.notEqual((await result()).status, "error");
    const retried = await retry();
    assert.equal(retried.released_calls, 0);
    assert.equal((await call()).status, "settled");
  });

  await scenario("lost_send_asked_by_a_client", async () => {
    // The search found nothing, but the one who asks is the client's own administrator, who may ask for a Retry and
    // is not a Noisia user: nothing is given up, so the Retry still asks for the recovery.
    assert.deepEqual(await recoverMassLabelingJevReceiptsV1({ database: args.database, run_id, storage: empty }), { recovered: 0, absent: 1 });
    const client = randomUUID();
    await query(`INSERT INTO users(id,email,full_name,user_type,primary_role,organization_id,status)
      SELECT $1::uuid,$2::text,'Local rollback-only client','client','client_admin',workspace.organization_id,'active'
      FROM signal_workspaces workspace WHERE workspace.id=$3::uuid`,
      [client, `${client}@lost-send.example.test`, args.workspace_id]);
    await query("INSERT INTO user_brand_access(user_id,brand_id,access_level) SELECT $1::uuid,brand_id,'admin' FROM signal_workspaces WHERE id=$2::uuid", [client, args.workspace_id]);
    await assert.rejects(retryMassLabelingProductV2({ ...args, actor_user_id: client, run_id }), /receipt_recovery_required/);
    assert.equal((await call()).status, "unknown");
    assert.deepEqual(await books(), booked);
  });

  await scenario("lost_send_given_up", async () => {
    // Storage answers that it holds nothing. That is recorded on the call and changes nothing else.
    assert.deepEqual(await recoverMassLabelingJevReceiptsV1({ database: args.database, run_id, storage: empty }), { recovered: 0, absent: 1 });
    assert.deepEqual(await call(), { ...before, stop_reason: MASS_LABELING_JEV_WORKER_LOST_REASON_V1, updated_at: (await call()).updated_at });
    assert.deepEqual(await books(), booked);
    assert.equal((await loadMassLabelingProductStatusV2(args)).run?.status, "failed", "the mark alone does not move the run");
    // Searching again has nothing left to look for.
    assert.deepEqual(await recoverMassLabelingJevReceiptsV1({ database: args.database, run_id, storage: empty }), { recovered: 0, absent: 0 });

    const retried = await retry();
    assert.deepEqual(retried, { run_id, released_calls: 1, released_micro_usd: Number(before.reserved_micro_usd) });
    const after = await call();
    assert.deepEqual(after, { ...before, status: "failed", stop_reason: MASS_LABELING_JEV_WORKER_LOST_REASON_V1,
      terminal_exposure_micro_usd: before.reserved_micro_usd, updated_at: after.updated_at });
    // Its root is not labeled: it keeps the error it had, for whoever asks what is still pending.
    assert.deepEqual(await result(), outcome);
    // The books hold the whole reservation, where it was: committed by the run and uncertain for the organization.
    const closed = await books();
    assert.deepEqual(closed, booked);
    assert.ok(BigInt(closed.uncertain) >= BigInt(String(before.reserved_micro_usd)) && BigInt(String(before.reserved_micro_usd)) > 0n);
    const run = (await query("SELECT status,error_code,lease_token FROM signal_labeling_runs WHERE id=$1", [run_id])).rows[0];
    assert.deepEqual(run, { status: "queued", error_code: null, lease_token: null });
    assert.equal((await query("SELECT count(*)::int n FROM signal_labeling_calls WHERE run_id=$1 AND status='unknown'", [run_id])).rows[0].n, 0);
  });

  // Every case was rolled back: the caller sees the send as it left it.
  assert.deepEqual(await call(), before);
  assert.deepEqual(await result(), outcome);
  assert.deepEqual(await books(), booked);
}
