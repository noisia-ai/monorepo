import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Pool } from "pg";
import { SIGNAL_WORKSPACE_EMBEDDING_PROFILE_V1 as profile } from "@noisia/query-engine";
import { advanceSignalAutomaticProcessingV1, signalAutomaticRequestKeyV1, SIGNAL_AUTOMATIC_PROCESSING_CANDIDATES_SQL_V1 } from "../signal-automatic-processing";
import { enqueueMassLabelingExtensionV2 } from "../signal-mass-labeling-extension-queue";

type Query = (sql: string, values?: unknown[]) => Promise<{ rows: any[]; rowCount?: number | null }>;
type Fixture = { database: Pool; query: Query; workspace_id: string; actor_user_id: string;
  /** The map the brand is served from. A load already waits on it: prepared, with its vectors, and nobody asked to add it. */
  map_id: string;
  /** One more invented mention and the corpus prepared again; with `embed`, its vectors too. */
  load: (text: string, embed: boolean) => Promise<string>;
  /** What the worker of vectors does with a run that waits: makes them, with no provider. */
  embed: (run_id: string) => Promise<void> };

/**
 * The engine that processes new mentions by itself, on the migrated schema, with the product's own requests: which
 * brands it looks at, that the migration leaves alone what already waited, that two workers leave one request, that a
 * worker that dies between writing a step and asking for it is followed by one that asks, and that a run of vectors
 * that stops at its ceiling is waited for and the load goes on after it. Nothing is sent to a provider. Runs inside
 * the caller's rollback-only fixture and leaves it as it found it.
 */
export async function assertSignalAutomaticProcessingV1(fixture: Fixture) {
  const { database, query, workspace_id, actor_user_id } = fixture;
  await query("SAVEPOINT automatic_processing");
  try {
    const mine = async () => (await query(SIGNAL_AUTOMATIC_PROCESSING_CANDIDATES_SQL_V1, [32])).rows.filter(row => row.workspace_id === workspace_id);
    const turn = async () => (await advanceSignalAutomaticProcessingV1({ database, embedding_profile: profile, limit: 32,
      available: { vectors: true, classification: true, listening: true } })).filter(step => step.workspace_id === workspace_id)
      .map(step => [step.step, step.outcome, step.code]);
    const revision = async () => (await query("SELECT input_revision::text revision FROM signal_corpus_preparation_input_state WHERE workspace_id=$1", [workspace_id])).rows[0]!.revision as string;
    const requests = async (at: string) => (await query(`SELECT id::text,status,actor_user_id::text,idempotency_key::text,cap_micro_usd
      FROM signal_mass_labeling_extension_requests WHERE workspace_id=$1 AND input_revision=$2::bigint`, [workspace_id, at])).rows;
    const steps = async () => (await query("SELECT step,target,outcome,error_code,reference_id::text FROM signal_automatic_processing_steps WHERE workspace_id=$1 ORDER BY step,target", [workspace_id])).rows;
    const looked = async () => (await query("SELECT waiting_step,waiting_code FROM signal_automatic_processing_turns WHERE workspace_id=$1", [workspace_id])).rows[0] ?? null;

    // A load waits: the engine sees the brand, with the preparation of today's corpus and no vectors asked by it.
    const first = await revision();
    let seen = await mine();
    assert.equal(seen.length, 1, "the brand with a load that waits is looked at");
    assert.deepEqual([seen[0]!.load_waits, seen[0]!.input_revision, seen[0]!.served_map_id, seen[0]!.vectors_run_id], [true, first, fixture.map_id, null]);
    assert.ok(seen[0]!.preparation_run_id);

    // The migration, applied with that load already waiting: it marks it, twice changes nothing, and the engine starts
    // nothing for it. A deployment spends nothing on what was there before.
    const migration = readFileSync(new URL("./0347_signal_automatic_processing.sql", import.meta.url), "utf8");
    const fence = /INSERT INTO public\.signal_automatic_processing_steps[\s\S]*?ON CONFLICT \(workspace_id, step, target\) DO NOTHING;/u.exec(migration)?.[0];
    assert.ok(fence, "the migration marks the loads that already wait");
    await query(fence); await query(fence);
    assert.deepEqual(await steps(), [{ step: "extension", target: first, outcome: "refused", error_code: "automatic_processing_load_before_the_switch", reference_id: null }]);
    assert.equal((await mine()).length, 0);
    assert.deepEqual(await turn(), []);
    assert.equal((await requests(first)).length, 0, "nothing was asked for");

    // The mark forgotten, as turning the brand's switch on does. With the switch off the brand is not looked at.
    await query("DELETE FROM signal_automatic_processing_steps WHERE workspace_id=$1 AND outcome='refused'", [workspace_id]);
    await query("INSERT INTO signal_automatic_processing_switches(workspace_id,enabled,changed_by_user_id) VALUES($1,false,$2)", [workspace_id, actor_user_id]);
    assert.equal((await mine()).length, 0);
    await query("DELETE FROM signal_automatic_processing_switches WHERE workspace_id=$1", [workspace_id]);
    assert.equal((await mine()).length, 1);

    // A worker wrote that it was about to ask and died before asking: the brand is still looked at.
    await query("INSERT INTO signal_automatic_processing_steps(workspace_id,step,target,outcome,actor_user_id) VALUES($1,'extension',$2,'requested',$3)", [workspace_id, first, actor_user_id]);
    assert.equal((await mine()).length, 1);
    // The turn: the vectors are complete, so the load is asked to be added, with the request the button leaves.
    assert.deepEqual(await turn(), [["extension", "requested", null]]);
    const key = signalAutomaticRequestKeyV1("extension", workspace_id, first);
    const left = await requests(first);
    assert.equal(left.length, 1);
    assert.deepEqual([left[0]!.status, left[0]!.idempotency_key, left[0]!.cap_micro_usd], ["queued", key, null], "queued, with the engine's key and no ceiling of the caller");
    assert.deepEqual(await steps(), [{ step: "extension", target: first, outcome: "requested", error_code: null, reference_id: left[0]!.id }]);
    assert.deepEqual(await looked(), { waiting_step: null, waiting_code: null });
    // A second worker that saw the same brand at the same time asks with the same key and finds the first request.
    const second = await enqueueMassLabelingExtensionV2({ database, workspace_id, actor_user_id: left[0]!.actor_user_id, idempotency_key: key });
    assert.deepEqual([second.request_id, second.replayed], [left[0]!.id, true]);
    assert.deepEqual(await turn(), [], "and the next turn has nothing to start");
    assert.equal((await requests(first)).length, 1);
    assert.equal((await steps()).length, 1);

    // Back to the load that waits, and one more arrives whose vectors nobody asked for.
    await query("ROLLBACK TO SAVEPOINT automatic_processing");
    await fixture.load("Synthetic fixture E: a visitor asks about the opening hours of a small invented museum.", false);
    const next = await revision();
    assert.notEqual(next, first);
    seen = await mine();
    assert.deepEqual([seen.length, seen[0]?.load_waits, seen[0]?.input_revision, seen[0]?.vectors_run_id], [1, true, next, null]);
    // The vectors first, under a ceiling of the server, and the load waits for them.
    assert.deepEqual(await turn(), [["vectors", "requested", null]]);
    const asked = (await steps()).find(step => step.step === "vectors")!;
    assert.deepEqual([asked.outcome, asked.target, asked.error_code], ["requested", seen[0]!.preparation_run_id, null]);
    const run = async () => (await query(`SELECT status,error_code,hard_cap_micro_usd::text cap,estimated_upper_micro_usd::text upper,
      (request_keys ? $2 OR request_keys ? $3) keyed FROM signal_workspace_embedding_runs WHERE id=$1`,
      [asked.reference_id, `automatic-vectors-${asked.target}`, `automatic-vectors-${asked.target}-quote`])).rows[0]!;
    let made = await run();
    assert.deepEqual([made.status, made.keyed], ["queued", true]);
    assert.ok(Number(made.cap) > 0 && Number(made.cap) >= Number(made.upper), "a ceiling that covers what the quote says it can cost");
    assert.equal((await requests(next)).length, 0, "the load is not asked to be added before its vectors are there");
    // While they are being made the brand waits, and what it waits for is left to read.
    assert.deepEqual(await turn(), [["vectors", "waiting", "workspace_embedding_already_running"]]);
    assert.deepEqual(await looked(), { waiting_step: "vectors", waiting_code: "workspace_embedding_already_running" });
    // The run stops at its ceiling. It is not a refusal: the row still points at the run, the brand is still looked
    // at, and nothing else is started.
    await query("UPDATE signal_workspace_embedding_runs SET status='failed',error_code='workspace_embedding_budget_violation' WHERE id=$1", [asked.reference_id]);
    assert.deepEqual(await turn(), [["vectors", "waiting", "workspace_embedding_budget_violation"]]);
    assert.deepEqual((await steps()).map(step => [step.step, step.outcome, step.reference_id]), [["vectors", "requested", asked.reference_id]]);
    assert.equal((await mine()).length, 1);
    assert.equal((await requests(next)).length, 0);
    // «Continue»: the same run goes on and its vectors are made. The engine goes on from there by itself.
    await query("UPDATE signal_workspace_embedding_runs SET status='queued',error_code=NULL WHERE id=$1", [asked.reference_id]);
    await fixture.embed(asked.reference_id);
    made = await run();
    assert.equal(made.status, "completed");
    // Each call that made those vectors left its usage receipt when it settled: the engine's, for this brand, with
    // what was reserved as the estimate. Until now the vectors were in no receipt at all.
    const receipts = (await query(`SELECT event.feature,event.workspace_id::text,event.actor_id::text,event.estimated_cents::float8 estimate,
        event.actual_cents::float8 actual,event.paused FROM noisia_usage_events event
      WHERE event.session_digest=sha256(convert_to('signal_workspace_embedding_calls:'||$1,'UTF8'))`, [asked.reference_id])).rows;
    const settled = (await query("SELECT count(*)::int n FROM signal_workspace_embedding_calls WHERE run_id=$1 AND settled_micro_usd IS NOT NULL", [asked.reference_id])).rows[0]!.n as number;
    assert.ok(settled > 0, "the run made at least one call");
    assert.equal(receipts.length, settled, "one receipt per settled call");
    for (const receipt of receipts) {
      assert.deepEqual([receipt.feature, receipt.workspace_id, receipt.paused], ["motor", workspace_id, false]);
      assert.ok(receipt.actor_id, "in the name of who the run was asked for");
      assert.ok(receipt.estimate > 0 && receipt.actual >= 0 && receipt.actual <= receipt.estimate);
    }
    assert.deepEqual(await turn(), [["extension", "requested", null]]);
    const added = await requests(next);
    assert.deepEqual([added.length, added[0]?.status, added[0]?.idempotency_key], [1, "queued", signalAutomaticRequestKeyV1("extension", workspace_id, next)]);
    assert.deepEqual(await turn(), []);
  } finally {
    await query("ROLLBACK TO SAVEPOINT automatic_processing");
    await query("RELEASE SAVEPOINT automatic_processing");
  }
}
