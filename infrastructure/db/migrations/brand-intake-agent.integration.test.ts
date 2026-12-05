import assert from "node:assert/strict";
import test from "node:test";
import type { Pool, PoolClient } from "pg";

import { createBrandEngagementV1 } from "../brand-engagements";
import {
  BRAND_INTAKE_AGENT_MODEL_V1, BrandIntakeAgentError, completeBrandIntakeAgentRunV1, failBrandIntakeAgentRunV1,
  listBrandIntakeAgentRunsV1, loadBrandIntakeAgentRunV1, loadOwnBrandIntakeAgentRunV1, reserveBrandIntakeAgentRunV1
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
    await rejects(failBrandIntakeAgentRunV1({ database, actor_user_id: actor, run_id: first.run.id, error_code: "late", charged: "none" }), "agent_run_not_reserved", 409);

    // A call that fails after the provider charged keeps the charge and has no result.
    const second = await reserveBrandIntakeAgentRunV1({ ...call, idempotency_key: "air-fryer-brief-2", request_digest: digest("c") });
    assert.equal(second.state, "reserved");
    const failed = await failBrandIntakeAgentRunV1({ database, actor_user_id: actor, run_id: second.run.id,
      error_code: "agent_answer_invalid", charged: { input_tokens: 4_000, output_tokens: 100 } });
    assert.equal(failed.status, "failed");
    assert.equal(failed.cost_micro_usd, 4_000 * 3 + 100 * 15);
    assert.equal(failed.result, null);
    assert.equal((await reserveBrandIntakeAgentRunV1({ ...call, idempotency_key: "air-fryer-brief-2", request_digest: digest("c") })).state, "failed");
    // A call the provider never took cost nothing, and that is known.
    const refusedByProvider = await reserveBrandIntakeAgentRunV1({ ...call, idempotency_key: "air-fryer-brief-2b", request_digest: digest("c") });
    const free = await failBrandIntakeAgentRunV1({ database, actor_user_id: actor, run_id: refusedByProvider.run.id, error_code: "anthropic_rejected", charged: "none" });
    assert.deepEqual([free.status, free.cost_micro_usd], ["failed", null]);

    // A call that went out and never came back is not free: it is counted at its cap, and asking again
    // with the same key does not make a second call.
    const lost = await reserveBrandIntakeAgentRunV1({ ...call, idempotency_key: "air-fryer-brief-lost", request_digest: digest("9") });
    const unknown = await failBrandIntakeAgentRunV1({ database, actor_user_id: actor, run_id: lost.run.id, error_code: "anthropic_timeout", charged: "unknown" });
    assert.deepEqual([unknown.status, unknown.cost_micro_usd, unknown.input_tokens, unknown.result], ["outcome_unknown", lost.run.cap_micro_usd, null, null]);
    const again = await reserveBrandIntakeAgentRunV1({ ...call, idempotency_key: "air-fryer-brief-lost", request_digest: digest("9") });
    assert.deepEqual([again.state, again.run.id], ["unknown", lost.run.id]);

    // Another person cannot settle someone's reservation.
    const third = await reserveBrandIntakeAgentRunV1({ ...call, idempotency_key: "air-fryer-brief-3", request_digest: digest("d") });
    await rejects(completeBrandIntakeAgentRunV1({ database, actor_user_id: ids.actors.firstAdmin, run_id: third.run.id,
      usage: { input_tokens: 1, output_tokens: 1 }, result: {} }), "agent_run_not_reserved", 409);

    // A reservation nobody settled is closed when it is asked for again much later, at its cap:
    // the answer may well have been paid for.
    await scoped.query("SET LOCAL session_replication_role = replica");
    await scoped.query("UPDATE brand_intake_agent_runs SET created_at = created_at - interval '1 hour' WHERE id=$1", [third.run.id]);
    await scoped.query("SET LOCAL session_replication_role = origin");
    const abandoned = await reserveBrandIntakeAgentRunV1({ ...call, idempotency_key: "air-fryer-brief-3", request_digest: digest("d") });
    assert.deepEqual([abandoned.state, abandoned.run.status, abandoned.run.error_code, abandoned.run.cost_micro_usd],
      ["unknown", "outcome_unknown", "abandoned", third.run.cap_micro_usd]);

    // The provider reporting more than the cap is recorded as such, not hidden.
    const over = await reserveBrandIntakeAgentRunV1({ ...call, idempotency_key: "air-fryer-brief-over", request_digest: digest("8"),
      estimated_input_tokens: 100, max_output_tokens: 100 });
    const exceeded = await completeBrandIntakeAgentRunV1({ database, actor_user_id: actor, run_id: over.run.id,
      usage: { input_tokens: 5_000, output_tokens: 100 }, result: { category: "Air fryers" } });
    assert.deepEqual([exceeded.exceeded_cap, exceeded.cost_micro_usd], [true, 5_000 * 3 + 100 * 15]);
    assert.equal(settled.exceeded_cap, false);

    // The receipts of the brand and what they add up to: unknown outcomes count at their cap. Another brand sees none.
    const expectedSpent = (3_900 * 3 + 1_200 * 15) + (4_000 * 3 + 100 * 15) + lost.run.cap_micro_usd + third.run.cap_micro_usd + (5_000 * 3 + 100 * 15);
    const receipts = await listBrandIntakeAgentRunsV1({ database, actor_user_id: actor, brand_id: ids.first.brand_id });
    assert.equal(receipts.runs.length, 6);
    assert.equal(receipts.spent_micro_usd, expectedSpent);
    assert.deepEqual(await listBrandIntakeAgentRunsV1({ database, actor_user_id: actor, brand_id: ids.foreign.brand_id }), { runs: [], spent_micro_usd: 0 });
    await rejects(listBrandIntakeAgentRunsV1({ database, actor_user_id: ids.actors.firstAdmin, brand_id: ids.first.brand_id }), "agent_forbidden", 403);

    // An analyst reads the receipts but does not spend: paid calls are for administrators.
    const analyst = "00000000-0000-4000-8000-0000000000c1";
    await scoped.query(`INSERT INTO users(id,email,full_name,user_type,primary_role,organization_id,status)
      VALUES($1,'analyst@example.test','Synthetic analyst','noisia_internal','analyst',NULL,'active')`, [analyst]);
    assert.equal((await listBrandIntakeAgentRunsV1({ database, actor_user_id: analyst, brand_id: ids.first.brand_id })).runs.length, 6);
    await rejects(reserveBrandIntakeAgentRunV1({ ...call, actor_user_id: analyst, idempotency_key: "analyst-attempt" }), "agent_spend_forbidden", 403);

    // One call at a time per engagement: a second tab cannot open another while the first is unsettled.
    const own = await createBrandEngagementV1({ database, brand_id: ids.first.brand_id, actor_user_id: actor,
      kind: "brand_study", title: "Air fryers", template_key: "brand_study", template_version: 1 });
    const tabOne = await reserveBrandIntakeAgentRunV1({ ...call, engagement_id: own.id, idempotency_key: "tab-one-key", request_digest: digest("7") });
    assert.equal(tabOne.state, "reserved");
    await rejects(reserveBrandIntakeAgentRunV1({ ...call, engagement_id: own.id, idempotency_key: "tab-two-key", request_digest: digest("7") }), "agent_run_in_progress", 409);
    await completeBrandIntakeAgentRunV1({ database, actor_user_id: actor, run_id: tabOne.run.id, usage: { input_tokens: 10, output_tokens: 10 }, result: {} });
    const tabTwo = await reserveBrandIntakeAgentRunV1({ ...call, engagement_id: own.id, idempotency_key: "tab-two-key", request_digest: digest("7") });
    assert.equal(tabTwo.state, "reserved");

    // A brand cannot spend more than the daily limit, counting what is reserved and unknown at its cap.
    const big = { ...call, estimated_input_tokens: 100_000, max_output_tokens: 10_000 };
    for (const letter of ["a", "b", "c"]) {
      const next = await reserveBrandIntakeAgentRunV1({ ...big, idempotency_key: `daily-limit-${letter}`, request_digest: digest(letter) });
      assert.equal(next.state, "reserved", letter);
    }
    await rejects(reserveBrandIntakeAgentRunV1({ ...big, idempotency_key: "daily-limit-d", request_digest: digest("d") }), "agent_daily_limit_reached", 429);
    // The limit is the brand's: another brand of the same client is not held back by it.
    assert.equal((await reserveBrandIntakeAgentRunV1({ ...big, brand_id: ids.second.brand_id, idempotency_key: "daily-limit-other-brand", request_digest: digest("d") })).state, "reserved");

    // One receipt is read through its brand, and only there.
    assert.deepEqual((await loadBrandIntakeAgentRunV1({ database, actor_user_id: actor, brand_id: ids.first.brand_id, run_id: first.run.id })).result,
      { category: "Air fryers" });
    await rejects(loadBrandIntakeAgentRunV1({ database, actor_user_id: actor, brand_id: ids.second.brand_id, run_id: first.run.id }), "agent_run_not_found", 404);
    await rejects(loadBrandIntakeAgentRunV1({ database, actor_user_id: ids.actors.firstAdmin, brand_id: ids.first.brand_id, run_id: first.run.id }), "agent_forbidden", 403);

    // A receipt is also read by the person who made the call, and by nobody else that way.
    assert.equal((await loadOwnBrandIntakeAgentRunV1({ database, actor_user_id: actor, run_id: first.run.id })).id, first.run.id);
    await rejects(loadOwnBrandIntakeAgentRunV1({ database, actor_user_id: analyst, run_id: first.run.id }), "agent_run_not_found", 404);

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
      [tabTwo.run.id], /brand_intake_agent_run_immutable/u);
    // An unknown outcome costs exactly its cap, and a second open call for the same engagement cannot exist.
    await refused("UPDATE brand_intake_agent_runs SET status='outcome_unknown', error_code='x', cost_micro_usd=1, completed_at=now() WHERE id=$1 AND status='reserved'",
      [tabTwo.run.id], /violates check constraint/u);
    await refused(insert, [actor, "direct-insert-open", ids.first.brand_id, own.id, digest("e"), BRAND_INTAKE_AGENT_MODEL_V1, 100, "reserved"],
      /brand_intake_agent_runs_one_open_per_engagement/u);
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

    // Research of a brand that does not exist yet searches the web. Its cap counts the searches it may make
    // and what they can bring back, and its receipt says how many it made and what they cost.
    const researcher = "00000000-0000-4000-8000-0000000000c9";
    await scoped.query(`INSERT INTO users(id,email,full_name,user_type,primary_role,organization_id,status)
      VALUES($1,'researcher@example.test','Synthetic researcher','noisia_internal','noisia_admin',NULL,'active')`, [researcher]);
    const research = { database, actor_user_id: researcher, kind: "brand_research" as const, idempotency_key: "air-fryer-research-1",
      request_digest: digest("d"), model: BRAND_INTAKE_AGENT_MODEL_V1, estimated_input_tokens: 2_000, max_output_tokens: 4_096, max_web_searches: 2 };
    const searching = await reserveBrandIntakeAgentRunV1(research);
    assert.deepEqual([searching.state, searching.run.cap_micro_usd, searching.run.brand_id, searching.run.web_searches], ["reserved", 177_440, null, null]);
    const searched = await completeBrandIntakeAgentRunV1({ database, actor_user_id: researcher, run_id: searching.run.id,
      usage: { input_tokens: 21_400, output_tokens: 1_900, web_search_requests: 2 }, result: { suggestions: { aliases: ["Freidora Uno"] } } });
    assert.deepEqual([searched.status, searched.web_searches, searched.cost_micro_usd, searched.exceeded_cap],
      ["completed", 2, 21_400 * 3 + 1_900 * 15 + 20_000, false]);
    // A call that searched and then failed keeps what it was charged, searches included.
    const failing = await reserveBrandIntakeAgentRunV1({ ...research, idempotency_key: "air-fryer-research-2" });
    const cut = await failBrandIntakeAgentRunV1({ database, actor_user_id: researcher, run_id: failing.run.id, error_code: "agent_answer_invalid",
      charged: { input_tokens: 9_000, output_tokens: 300, web_search_requests: 1 } });
    assert.deepEqual([cut.status, cut.web_searches, cut.cost_micro_usd], ["failed", 1, 9_000 * 3 + 300 * 15 + 10_000]);
    // More searches than any call is allowed cannot even be reserved.
    await rejects(reserveBrandIntakeAgentRunV1({ ...research, idempotency_key: "air-fryer-research-3", max_web_searches: 3 }), "agent_estimate_invalid", 422);
  } finally {
    await scoped.query("ROLLBACK").catch(() => undefined);
    scoped.release();
    await pool.end();
  }
});
