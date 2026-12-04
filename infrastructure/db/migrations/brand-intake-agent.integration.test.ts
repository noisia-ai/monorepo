import assert from "node:assert/strict";
import test from "node:test";
import type { Pool, PoolClient } from "pg";

import { createBrandEngagementV1 } from "../brand-engagements";
import {
  BRAND_INTAKE_AGENT_MODEL_V1, BrandIntakeAgentError, completeBrandIntakeAgentRunV1, failBrandIntakeAgentRunV1,
  listBrandIntakeAgentRunsV1, loadBrandIntakeAgentRunV1, reserveBrandIntakeAgentRunV1
} from "../brand-intake-agent-runs";
import { createProcessingPolicyIdentitiesV1 } from "./signal-processing-policy.fixture";

/** Each "transaction" of the code under test becomes a savepoint on the test's connection. */
function nested(scoped: PoolClient): Pick<Pool, "connect"> {
  let depth = 0;
  const client = {
    query: async (text: unknown, values?: unknown[]) => {
      if (text === "BEGIN") return scoped.query(`SAVEPOINT brand_intake_agent_${++depth}`);
      if (text === "COMMIT") return scoped.query(`RELEASE SAVEPOINT brand_intake_agent_${depth--}`);
      if (text === "ROLLBACK") return depth > 0 ? scoped.query(`ROLLBACK TO SAVEPOINT brand_intake_agent_${depth--}`) : undefined;
      return scoped.query(text as string, values as unknown[]);
    },
    release: () => undefined
  };
  return { connect: (async () => client) as unknown as Pool["connect"] };
}

const rejects = (work: Promise<unknown>, code: string, status: number) => assert.rejects(work, (error: unknown) =>
  error instanceof BrandIntakeAgentError && error.code === code && error.status === status, code);
const digest = (letter: string) => `sha256:${letter.repeat(64)}`;

test("a paid call is reserved, settled once, and never paid twice", {
  // Runs wherever a disposable migrated PostgreSQL is offered: the CI job sets the second flag today.
  skip: process.env.NOISIA_R18_PG_TEST !== "true" && process.env.NOISIA_MFP_PG_CI !== "true", timeout: 120_000
}, async () => {
  // Never a shared database: only a disposable PostgreSQL on this machine.
  assert.ok(["127.0.0.1", "localhost"].includes(new URL(process.env.DATABASE_URL ?? "postgresql://unset").hostname),
    "this test only runs against a local disposable PostgreSQL");
  const { openDatabase } = await import(new URL("../../../scripts/dev-corpus/guard.mjs", import.meta.url).href);
  const pool: Pool = await openDatabase(), scoped = await pool.connect();
  try {
    await scoped.query("BEGIN");
    const ids = await createProcessingPolicyIdentitiesV1({ database: pool, scoped });
    const database = nested(scoped);
    const actor = ids.actors.internal;
    const call = { database, actor_user_id: actor, kind: "brief_to_brand_os" as const, idempotency_key: "air-fryer-brief-1",
      brand_id: ids.first.brand_id, request_digest: digest("a"), model: BRAND_INTAKE_AGENT_MODEL_V1,
      estimated_input_tokens: 4_000, max_output_tokens: 4_000 };

    // Only an active member of the team spends.
    for (const client of [ids.actors.firstAdmin, ids.actors.viewer, ids.actors.suspended]) {
      await rejects(reserveBrandIntakeAgentRunV1({ ...call, actor_user_id: client }), "agent_forbidden", 403);
    }

    const first = await reserveBrandIntakeAgentRunV1(call);
    assert.equal(first.state, "reserved");
    assert.equal(first.run.cap_micro_usd, 4_000 * 3 + 4_000 * 15);
    assert.equal(first.run.status, "reserved");
    // While it is being answered, the same request does not start a second call.
    assert.equal((await reserveBrandIntakeAgentRunV1(call)).state, "in_progress");
    // The same key for a different request is refused.
    await rejects(reserveBrandIntakeAgentRunV1({ ...call, request_digest: digest("b") }), "agent_idempotency_key_conflict", 409);

    const settled = await completeBrandIntakeAgentRunV1({ database, actor_user_id: actor, run_id: first.run.id,
      usage: { input_tokens: 3_900, output_tokens: 1_200 }, result: { category: "Air fryers" } });
    assert.equal(settled.status, "completed");
    assert.equal(settled.cost_micro_usd, 3_900 * 3 + 1_200 * 15);
    assert.deepEqual(settled.result, { category: "Air fryers" });
    // Asking again returns what was stored and reserves nothing new.
    const replay = await reserveBrandIntakeAgentRunV1(call);
    assert.equal(replay.state, "replay");
    assert.equal(replay.run.id, first.run.id);
    assert.deepEqual(replay.run.result, { category: "Air fryers" });
    // A settled receipt cannot be settled again, by anyone.
    await rejects(completeBrandIntakeAgentRunV1({ database, actor_user_id: actor, run_id: first.run.id,
      usage: { input_tokens: 1, output_tokens: 1 }, result: { category: "Changed" } }), "agent_run_not_reserved", 409);
    await rejects(failBrandIntakeAgentRunV1({ database, actor_user_id: actor, run_id: first.run.id, error_code: "late" }), "agent_run_not_reserved", 409);

    // A call that fails after the provider charged keeps the charge and has no result.
    const second = await reserveBrandIntakeAgentRunV1({ ...call, idempotency_key: "air-fryer-brief-2", request_digest: digest("c") });
    assert.equal(second.state, "reserved");
    const failed = await failBrandIntakeAgentRunV1({ database, actor_user_id: actor, run_id: second.run.id,
      error_code: "agent_answer_invalid", usage: { input_tokens: 4_000, output_tokens: 100 } });
    assert.equal(failed.status, "failed");
    assert.equal(failed.cost_micro_usd, 4_000 * 3 + 100 * 15);
    assert.equal(failed.result, null);
    assert.equal((await reserveBrandIntakeAgentRunV1({ ...call, idempotency_key: "air-fryer-brief-2", request_digest: digest("c") })).state, "failed");
    // Another person cannot settle someone's reservation.
    const third = await reserveBrandIntakeAgentRunV1({ ...call, idempotency_key: "air-fryer-brief-3", request_digest: digest("d") });
    await rejects(completeBrandIntakeAgentRunV1({ database, actor_user_id: ids.actors.firstAdmin, run_id: third.run.id,
      usage: { input_tokens: 1, output_tokens: 1 }, result: {} }), "agent_run_not_reserved", 409);

    // A reservation nobody settled is closed when it is asked for again much later.
    await scoped.query("SET LOCAL session_replication_role = replica");
    await scoped.query("UPDATE brand_intake_agent_runs SET created_at = created_at - interval '1 hour' WHERE id=$1", [third.run.id]);
    await scoped.query("SET LOCAL session_replication_role = origin");
    const abandoned = await reserveBrandIntakeAgentRunV1({ ...call, idempotency_key: "air-fryer-brief-3", request_digest: digest("d") });
    assert.equal(abandoned.state, "failed");
    assert.equal(abandoned.run.error_code, "abandoned");

    // The receipts of the brand, and what they add up to. Another brand sees none of them.
    const receipts = await listBrandIntakeAgentRunsV1({ database, actor_user_id: actor, brand_id: ids.first.brand_id });
    assert.equal(receipts.runs.length, 3);
    assert.equal(receipts.spent_micro_usd, (3_900 * 3 + 1_200 * 15) + (4_000 * 3 + 100 * 15));
    assert.deepEqual(await listBrandIntakeAgentRunsV1({ database, actor_user_id: actor, brand_id: ids.foreign.brand_id }), { runs: [], spent_micro_usd: 0 });
    await rejects(listBrandIntakeAgentRunsV1({ database, actor_user_id: ids.actors.firstAdmin, brand_id: ids.first.brand_id }), "agent_forbidden", 403);

    // One receipt is read through its brand, and only there.
    assert.deepEqual((await loadBrandIntakeAgentRunV1({ database, actor_user_id: actor, brand_id: ids.first.brand_id, run_id: first.run.id })).result,
      { category: "Air fryers" });
    await rejects(loadBrandIntakeAgentRunV1({ database, actor_user_id: actor, brand_id: ids.second.brand_id, run_id: first.run.id }), "agent_run_not_found", 404);
    await rejects(loadBrandIntakeAgentRunV1({ database, actor_user_id: ids.actors.firstAdmin, brand_id: ids.first.brand_id, run_id: first.run.id }), "agent_forbidden", 403);

    // The database itself refuses what the code should never try.
    const refused = async (sql: string, values: unknown[], message: RegExp) => {
      await scoped.query("SAVEPOINT refused");
      await assert.rejects(scoped.query(sql, values), message, sql);
      await scoped.query("ROLLBACK TO SAVEPOINT refused");
    };
    const insert = `INSERT INTO brand_intake_agent_runs (actor_user_id, kind, idempotency_key, brand_id, engagement_id, request_digest, model,
      estimated_input_tokens, max_output_tokens, cap_micro_usd, status) VALUES ($1,'brief_to_brand_os',$2,$3,$4,$5,$6,10,10,$7,$8)`;
    // Not another family of models, not above half a dollar, not born settled.
    await refused(insert, [actor, "direct-insert-1", ids.first.brand_id, null, digest("e"), "claude-opus-4-8", 100, "reserved"], /violates check constraint/u);
    await refused(insert, [actor, "direct-insert-2", ids.first.brand_id, null, digest("e"), BRAND_INTAKE_AGENT_MODEL_V1, 500_001, "reserved"], /violates check constraint/u);
    await refused(insert, [actor, "direct-insert-3", ids.first.brand_id, null, digest("e"), BRAND_INTAKE_AGENT_MODEL_V1, 100, "completed"], /brand_intake_agent_run_must_start_reserved|violates check constraint/u);
    // An engagement of another brand cannot be named.
    const engagement = await createBrandEngagementV1({ database, brand_id: ids.second.brand_id, actor_user_id: actor,
      kind: "brand_study", title: "Other brand", template_key: "brand_study", template_version: 1 });
    await refused(insert, [actor, "direct-insert-4", ids.first.brand_id, engagement.id, digest("e"), BRAND_INTAKE_AGENT_MODEL_V1, 100, "reserved"], /brand_intake_agent_run_brand_mismatch/u);
    await refused(insert, [actor, "direct-insert-5", null, engagement.id, digest("e"), BRAND_INTAKE_AGENT_MODEL_V1, 100, "reserved"], /brand_intake_agent_run_brand_mismatch/u);
    // A settled receipt is never changed or removed.
    await refused("UPDATE brand_intake_agent_runs SET cost_micro_usd=0 WHERE id=$1", [first.run.id], /brand_intake_agent_run_immutable/u);
    await refused("UPDATE brand_intake_agent_runs SET cap_micro_usd=1, status='failed', error_code='x', completed_at=now() WHERE id=$1 AND status='reserved'",
      [(await reserveBrandIntakeAgentRunV1({ ...call, idempotency_key: "air-fryer-brief-4", request_digest: digest("f") })).run.id], /brand_intake_agent_run_immutable/u);
    await refused("DELETE FROM brand_intake_agent_runs WHERE id=$1", [first.run.id], /brand_intake_agent_run_immutable/u);
    await refused("TRUNCATE brand_intake_agent_runs", [], /brand_intake_agent_run_immutable/u);

    // A transcript keeps what it is, stays with its brand, and is never removed.
    const transcript = (await scoped.query<{ id: string }>(
      `INSERT INTO brand_call_transcripts (uploaded_by_user_id, file_name, storage_key, sha256, size_bytes)
       VALUES ($1, 'air-fryer-call.pdf', $2, $3, 1024) RETURNING id`, [actor, `transcripts/${ids.first.brand_id}/call.pdf`, digest("1")])).rows[0]!.id;
    await scoped.query("UPDATE brand_call_transcripts SET status='text_ready', text_storage_key=storage_key||'.txt', text_chars=5000, page_count=12 WHERE id=$1", [transcript]);
    await scoped.query("UPDATE brand_call_transcripts SET brand_id=$2, linked_at=clock_timestamp() WHERE id=$1", [transcript, ids.first.brand_id]);
    await refused("UPDATE brand_call_transcripts SET brand_id=$2 WHERE id=$1", [transcript, ids.second.brand_id], /brand_call_transcript_immutable/u);
    await refused("UPDATE brand_call_transcripts SET sha256=$2 WHERE id=$1", [transcript, digest("2")], /brand_call_transcript_immutable/u);
    await refused("UPDATE brand_call_transcripts SET size_bytes=1 WHERE id=$1", [transcript], /brand_call_transcript_immutable/u);
    await refused("DELETE FROM brand_call_transcripts WHERE id=$1", [transcript], /brand_call_transcript_immutable/u);
    await refused("TRUNCATE brand_call_transcripts CASCADE", [], /brand_call_transcript_immutable/u);
    await refused("INSERT INTO brand_call_transcripts (uploaded_by_user_id, file_name, storage_key, sha256, size_bytes) VALUES ($1,'big.pdf','transcripts/big.pdf',$2,20971521)",
      [actor, digest("3")], /violates check constraint/u);
    // A receipt cannot name a transcript of another brand.
    await refused(`INSERT INTO brand_intake_agent_runs (actor_user_id, kind, idempotency_key, brand_id, transcript_id, request_digest, model,
      estimated_input_tokens, max_output_tokens, cap_micro_usd) VALUES ($1,'transcript_to_intake','direct-insert-6',$2,$3,$4,$5,10,10,100)`,
      [actor, ids.second.brand_id, transcript, digest("e"), BRAND_INTAKE_AGENT_MODEL_V1], /brand_intake_agent_run_brand_mismatch/u);
    // Removing it at a client's request keeps the record of what it was and who asked.
    await refused("UPDATE brand_call_transcripts SET status='deleted', deleted_at=clock_timestamp() WHERE id=$1", [transcript], /violates check constraint/u);
    await scoped.query(
      "UPDATE brand_call_transcripts SET status='deleted', deleted_at=clock_timestamp(), deleted_by_user_id=$2, deletion_requested_by='Client contact, by email' WHERE id=$1",
      [transcript, actor]);
    await refused("UPDATE brand_call_transcripts SET status='text_ready', deleted_at=NULL, deleted_by_user_id=NULL, deletion_requested_by=NULL WHERE id=$1",
      [transcript], /brand_call_transcript_immutable/u);
    const kept = (await scoped.query<{ sha256: string; size_bytes: string; status: string }>(
      "SELECT sha256, size_bytes, status FROM brand_call_transcripts WHERE id=$1", [transcript])).rows[0]!;
    assert.deepEqual(kept, { sha256: digest("1"), size_bytes: "1024", status: "deleted" });

    // Server-side only.
    const exposed = (await scoped.query<{ n: number }>(
      `SELECT count(*)::int n FROM information_schema.role_table_grants
       WHERE table_schema='public' AND table_name IN ('brand_intake_agent_runs','brand_call_transcripts') AND grantee IN ('PUBLIC','anon','authenticated')`)).rows[0]!.n;
    assert.equal(exposed, 0);
    const unprotected = (await scoped.query<{ n: number }>(
      `SELECT count(*)::int n FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind='r'
         AND relname IN ('brand_intake_agent_runs','brand_call_transcripts') AND NOT relrowsecurity`)).rows[0]!.n;
    assert.equal(unprotected, 0);
  } finally {
    await scoped.query("ROLLBACK").catch(() => undefined);
    scoped.release();
    await pool.end();
  }
});
