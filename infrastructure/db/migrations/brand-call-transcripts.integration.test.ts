import assert from "node:assert/strict";
import test from "node:test";
import type { Pool, PoolClient } from "pg";

import {
  authorizeBrandCallTranscriptUploadV1, BrandCallTranscriptError, brandCallTranscriptFileNameV1, linkBrandCallTranscriptWithClientV1, loadBrandCallTranscriptV1,
  recordBrandCallTranscriptTextV1, registerBrandCallTranscriptV1
} from "../brand-call-transcripts";
import { pgClientOnDrizzleV1 } from "../brand-common";
import { createBrandEngagementWithClientV1 } from "../brand-engagements";
import {
  BRAND_INTAKE_AGENT_MODEL_V1, BrandIntakeAgentError, completeBrandIntakeAgentRunV1, failBrandIntakeAgentRunV1, listBrandIntakeAgentRunsV1,
  loadLatestOwnTranscriptReadingV1, reserveBrandIntakeAgentRunV1
} from "../brand-intake-agent-runs";
import { createProcessingPolicyIdentitiesV1 } from "./signal-processing-policy.fixture";

/** Each "transaction" of the code under test becomes a savepoint on the test's connection. */
function nested(scoped: PoolClient): Pick<Pool, "connect"> {
  let depth = 0;
  const client = {
    query: async (text: unknown, values?: unknown[]) => {
      if (text === "BEGIN") return scoped.query(`SAVEPOINT brand_call_transcript_${++depth}`);
      if (text === "COMMIT") return scoped.query(`RELEASE SAVEPOINT brand_call_transcript_${depth--}`);
      if (text === "ROLLBACK") return depth > 0 ? scoped.query(`ROLLBACK TO SAVEPOINT brand_call_transcript_${depth--}`) : undefined;
      return scoped.query(text as string, values as unknown[]);
    },
    release: () => undefined
  };
  return { connect: (async () => client) as unknown as Pool["connect"] };
}

const rejects = (work: Promise<unknown>, code: string, status: number) => assert.rejects(work, (error: unknown) =>
  error instanceof BrandCallTranscriptError && error.code === code && error.status === status, code);
const digest = (letter: string) => `sha256:${letter.repeat(64)}`;

test("a file name is shown without its path or control characters", () => {
  assert.equal(brandCallTranscriptFileNameV1("C:\\calls\\air-fryer call.pdf"), "air-fryer call.pdf");
  assert.equal(brandCallTranscriptFileNameV1("../../etc/passwd"), "passwd");
  assert.equal(brandCallTranscriptFileNameV1("call\u0000.pdf"), "call.pdf");
  assert.equal(brandCallTranscriptFileNameV1(42), "transcript.pdf");
  assert.equal(brandCallTranscriptFileNameV1("x".repeat(300)).length, 200);
});

test("a transcript belongs to its uploader until it is tied to a brand, and then stays with that brand", {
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
    const uploader = ids.actors.internal;
    const colleague = "00000000-0000-4000-8000-0000000000d1";
    await scoped.query(`INSERT INTO users(id,email,full_name,user_type,primary_role,organization_id,status)
      VALUES($1,'colleague@example.test','Synthetic colleague','noisia_internal','analyst',NULL,'active')`, [colleague]);
    const id = "00000000-0000-4000-8000-0000000000e1";
    const file = { database, actor_user_id: uploader, id, file_name: "air-fryer-call.pdf", storage_key: `transcripts/${id}/call.pdf`, sha256: digest("1"), size_bytes: 2048 };

    // Only the team uploads, and only a sane file is recorded.
    for (const client of [ids.actors.firstAdmin, ids.actors.viewer, ids.actors.suspended]) {
      await rejects(registerBrandCallTranscriptV1({ ...file, actor_user_id: client }), "transcript_forbidden", 403);
      // The same answer is given before the file is stored, so a refusal leaves nothing in storage.
      await rejects(authorizeBrandCallTranscriptUploadV1({ database, actor_user_id: client }), "transcript_forbidden", 403);
    }
    await authorizeBrandCallTranscriptUploadV1({ database, actor_user_id: uploader });
    await rejects(registerBrandCallTranscriptV1({ ...file, size_bytes: 20 * 1024 * 1024 + 1 }), "transcript_invalid", 422);
    await rejects(registerBrandCallTranscriptV1({ ...file, sha256: "nope" }), "transcript_invalid", 422);
    const created = await registerBrandCallTranscriptV1(file);
    assert.deepEqual([created.status, created.brand_id, created.uploaded_by_user_id, created.size_bytes], ["uploaded", null, uploader, 2048]);

    // Before it has a brand, a colleague cannot read it, nor record its text, nor ask the agent about it.
    await rejects(loadBrandCallTranscriptV1({ database, actor_user_id: colleague, transcript_id: id }), "transcript_not_found", 404);
    await rejects(recordBrandCallTranscriptTextV1({ database, actor_user_id: colleague, transcript_id: id, page_count: 3, text: { chars: 10, storage_key: "x" } }),
      "transcript_not_found", 404);
    await rejects(loadBrandCallTranscriptV1({ database, actor_user_id: ids.actors.firstAdmin, transcript_id: id }), "transcript_forbidden", 403);
    assert.equal((await loadBrandCallTranscriptV1({ database, actor_user_id: uploader, transcript_id: id })).id, id);

    // What reading the file gave is recorded once.
    const read = await recordBrandCallTranscriptTextV1({ database, actor_user_id: uploader, transcript_id: id, page_count: 12,
      text: { chars: 18_400, storage_key: `transcripts/${id}/call.txt` } });
    assert.deepEqual([read.status, read.text_chars, read.page_count], ["text_ready", 18_400, 12]);
    await rejects(recordBrandCallTranscriptTextV1({ database, actor_user_id: uploader, transcript_id: id, page_count: 12, text: null }),
      "transcript_text_already_recorded", 409);
    // A scan has no text, and that is recorded too.
    const scanId = "00000000-0000-4000-8000-0000000000e2";
    await registerBrandCallTranscriptV1({ ...file, id: scanId, storage_key: `transcripts/${scanId}/scan.pdf`, sha256: digest("2") });
    const scan = await recordBrandCallTranscriptTextV1({ database, actor_user_id: uploader, transcript_id: scanId, page_count: 4, text: null });
    assert.deepEqual([scan.status, scan.text_chars], ["no_text", null]);

    // A receipt for the agent can name it before there is a brand.
    const reservation = await reserveBrandIntakeAgentRunV1({ database, actor_user_id: uploader, kind: "transcript_to_intake",
      idempotency_key: "air-fryer-call-1", transcript_id: id, request_digest: digest("a"), model: BRAND_INTAKE_AGENT_MODEL_V1,
      estimated_input_tokens: 16_000, max_output_tokens: 8_192 });
    assert.deepEqual([reservation.state, reservation.run.transcript_id, reservation.run.brand_id], ["reserved", id, null]);

    // While that reading is open the call is not tied: its receipt names no brand and could not be settled afterwards.
    const tie = async (work: () => Promise<unknown>) => {
      await scoped.query("SAVEPOINT tie_attempt");
      try { return await work(); } finally { await scoped.query("ROLLBACK TO SAVEPOINT tie_attempt").catch(() => undefined); }
    };
    await tie(() => rejects(linkBrandCallTranscriptWithClientV1(scoped, { actor_user_id: uploader, brand_id: ids.first.brand_id, transcript_id: id }),
      "transcript_reading_in_progress", 409));
    assert.equal((await loadBrandCallTranscriptV1({ database, actor_user_id: uploader, transcript_id: id })).brand_id, null);
    await failBrandIntakeAgentRunV1({ database, actor_user_id: uploader, run_id: reservation.run.id, error_code: "agent_call_failed", charged: "none" });

    // It is tied to a brand by its uploader, once, and then the team reads it there.
    await rejects(linkBrandCallTranscriptWithClientV1(scoped, { actor_user_id: colleague, brand_id: ids.first.brand_id, transcript_id: id }), "transcript_not_found", 404);
    const linked = await linkBrandCallTranscriptWithClientV1(scoped, { actor_user_id: uploader, brand_id: ids.first.brand_id, transcript_id: id });
    assert.equal(linked.brand_id, ids.first.brand_id);
    await rejects(linkBrandCallTranscriptWithClientV1(scoped, { actor_user_id: uploader, brand_id: ids.second.brand_id, transcript_id: id }), "transcript_not_found", 404);
    assert.equal((await loadBrandCallTranscriptV1({ database, actor_user_id: colleague, transcript_id: id })).brand_id, ids.first.brand_id);
    await rejects(loadBrandCallTranscriptV1({ database, actor_user_id: ids.actors.firstAdmin, transcript_id: id }), "transcript_forbidden", 403);
  } finally {
    await scoped.query("ROLLBACK").catch(() => undefined);
    scoped.release();
    await pool.end();
  }
});

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u;

test("the first engagement and its call are written through a real Drizzle transaction, as the creation of a brand does", {
  skip: process.env.NOISIA_R18_PG_TEST !== "true" && process.env.NOISIA_MFP_PG_CI !== "true", timeout: 120_000
}, async () => {
  assert.ok(["127.0.0.1", "localhost"].includes(new URL(process.env.DATABASE_URL ?? "postgresql://unset").hostname),
    "this test only runs against a local disposable PostgreSQL");
  const { openDatabase } = await import(new URL("../../../scripts/dev-corpus/guard.mjs", import.meta.url).href);
  const { drizzle } = await import("drizzle-orm/node-postgres");
  const { sql } = await import("drizzle-orm");
  const pool: Pool = await openDatabase(), scoped = await pool.connect();
  const undo = new Error("undo everything this test wrote");
  try {
    await drizzle(scoped).transaction(async (tx) => {
      const ids = await createProcessingPolicyIdentitiesV1({ database: pool, scoped });
      const database = nested(scoped);
      // Someone who may pay for the agent under an old name of the role: they must also be able to open the engagement.
      const founder = "00000000-0000-4000-8000-0000000000f1";
      await scoped.query(`INSERT INTO users(id,email,full_name,user_type,primary_role,organization_id,status)
        VALUES($1,'founder@example.test','Synthetic founder','noisia_internal','founder',NULL,'active')`, [founder]);
      const id = "00000000-0000-4000-8000-0000000000e5";
      await registerBrandCallTranscriptV1({ database, actor_user_id: founder, id, file_name: "air-fryer-call.txt", storage_key: `transcripts/${id}/call.txt`,
        sha256: digest("5"), size_bytes: 4096 });
      const paid = await reserveBrandIntakeAgentRunV1({ database, actor_user_id: founder, kind: "transcript_to_intake", idempotency_key: "air-fryer-call-5",
        transcript_id: id, request_digest: digest("b"), model: BRAND_INTAKE_AGENT_MODEL_V1, estimated_input_tokens: 16_000, max_output_tokens: 8_192 });
      assert.deepEqual([paid.state, paid.run.brand_id], ["reserved", null]);

      // Why this test exists: inside this transaction a moment arrives as the text the database wrote, not as a date.
      const raw = await tx.execute(sql`SELECT clock_timestamp() AS moment`) as unknown as { rows: Array<{ moment: unknown }> };
      assert.equal(typeof raw.rows[0]!.moment, "string");

      // The reading ends before the brand is created: the form does not let it be otherwise.
      await failBrandIntakeAgentRunV1({ database, actor_user_id: founder, run_id: paid.run.id, error_code: "agent_call_failed", charged: "none" });

      const client = pgClientOnDrizzleV1(tx) as unknown as PoolClient;
      const engagement = await createBrandEngagementWithClientV1(client, {
        brand_id: ids.first.brand_id, actor_user_id: founder, kind: "brand_study", title: "  Air fryers  ", template_key: "brand_study", template_version: 1,
        answers: {}
      });
      assert.deepEqual([engagement.title, engagement.revision, engagement.status, engagement.approved_at], ["Air fryers", 1, "draft", null]);
      assert.match(engagement.created_at, ISO);
      assert.match(engagement.updated_at, ISO);
      const linked = await linkBrandCallTranscriptWithClientV1(client, { actor_user_id: founder, brand_id: ids.first.brand_id, transcript_id: id });
      assert.equal(linked.brand_id, ids.first.brand_id);
      assert.match(linked.created_at, ISO);

      // The reading was paid before the brand existed. Once the call is tied to the brand, that spending is the brand's.
      const receipts = await listBrandIntakeAgentRunsV1({ database, actor_user_id: founder, brand_id: ids.first.brand_id });
      assert.deepEqual(receipts.runs.map((run) => [run.id, run.brand_id, run.transcript_id]), [[paid.run.id, null, id]]);
      assert.deepEqual((await listBrandIntakeAgentRunsV1({ database, actor_user_id: founder, brand_id: ids.second.brand_id })).runs, []);
      throw undo;
    });
  } catch (error) {
    if (error !== undo) throw error;
  } finally {
    scoped.release();
    await pool.end();
  }
});

test("two requests to read the same call at once: one is reserved and the other is refused, not paid twice", {
  skip: process.env.NOISIA_R18_PG_TEST !== "true" && process.env.NOISIA_MFP_PG_CI !== "true", timeout: 120_000
}, async () => {
  assert.ok(["127.0.0.1", "localhost"].includes(new URL(process.env.DATABASE_URL ?? "postgresql://unset").hostname),
    "this test only runs against a local disposable PostgreSQL");
  const { openDatabase } = await import(new URL("../../../scripts/dev-corpus/guard.mjs", import.meta.url).href);
  const pool: Pool = await openDatabase(), admin = await pool.connect();
  // Concurrent requests need rows other connections can see, so these are really written and really removed.
  const suffix = Math.random().toString(16).slice(2, 10).padEnd(8, "0");
  const actor = `00000000-0000-4000-8003-0000${suffix}`, id = `00000000-0000-4000-8004-0000${suffix}`;
  try {
    await admin.query(`INSERT INTO users(id,email,full_name,user_type,primary_role,organization_id,status)
      VALUES($1,$2,'Synthetic transcript concurrency actor','noisia_internal','noisia_admin',NULL,'active')`, [actor, `${actor}@example.test`]);
    await registerBrandCallTranscriptV1({ database: pool, actor_user_id: actor, id, file_name: "air-fryer-call.txt", storage_key: `transcripts/${id}/call.txt`,
      sha256: digest("6"), size_bytes: 4096 });
    const ask = (idempotency_key: string) => reserveBrandIntakeAgentRunV1({ database: pool, actor_user_id: actor, kind: "transcript_to_intake", idempotency_key,
      transcript_id: id, request_digest: digest("c"), model: BRAND_INTAKE_AGENT_MODEL_V1, estimated_input_tokens: 16_000, max_output_tokens: 8_192 });
    const inProgress = (reason: unknown) => reason instanceof BrandIntakeAgentError && reason.code === "agent_run_in_progress";

    // Two tabs, each with its own key, as two mounts of the screen have.
    const tabs = await Promise.allSettled([ask(`tab-one-${suffix}`), ask(`tab-two-${suffix}`), ask(`tab-three-${suffix}`)]);
    const won = tabs.filter((tab): tab is PromiseFulfilledResult<Awaited<ReturnType<typeof ask>>> => tab.status === "fulfilled");
    const lost = tabs.filter((tab): tab is PromiseRejectedResult => tab.status === "rejected");
    assert.equal(won.length, 1, "exactly one reading is reserved");
    assert.equal(won[0]!.value.state, "reserved");
    assert.equal(lost.length, 2);
    for (const tab of lost) assert.ok(inProgress(tab.reason), String(tab.reason));
    assert.equal((await admin.query("SELECT 1 FROM brand_intake_agent_runs WHERE transcript_id=$1", [id])).rowCount, 1);

    // While it is open, another key is still refused; once it is closed, the call can be read again.
    await assert.rejects(ask(`later-${suffix}`), inProgress);
    await failBrandIntakeAgentRunV1({ database: pool, actor_user_id: actor, run_id: won[0]!.value.run.id, error_code: "agent_call_failed", charged: "none" });
    const later = await ask(`later-${suffix}`);
    assert.equal(later.state, "reserved");

    // A reloaded form asks for the reading it already paid for. There is none until one answers; then it is that one,
    // for the kind of brief it was read for and no other.
    const mine = { database: pool, actor_user_id: actor, transcript_id: id };
    assert.equal(await loadLatestOwnTranscriptReadingV1({ ...mine, brief_kind: "brand_study" }), null);
    await completeBrandIntakeAgentRunV1({ database: pool, actor_user_id: actor, run_id: later.run.id, usage: { input_tokens: 16_000, output_tokens: 900 },
      result: { kind: "brand_study", proposal: { brand: [], brief: [] } } });
    assert.equal((await loadLatestOwnTranscriptReadingV1({ ...mine, brief_kind: "brand_study" }))?.id, later.run.id);
    assert.equal(await loadLatestOwnTranscriptReadingV1({ ...mine, brief_kind: "brand_report" }), null);
  } finally {
    await admin.query("SET session_replication_role = replica");
    await admin.query("DELETE FROM brand_intake_agent_runs WHERE actor_user_id=$1", [actor]);
    await admin.query("DELETE FROM brand_call_transcripts WHERE uploaded_by_user_id=$1", [actor]);
    await admin.query("DELETE FROM users WHERE id=$1", [actor]);
    await admin.query("SET session_replication_role = origin");
    admin.release();
    await pool.end();
  }
});
