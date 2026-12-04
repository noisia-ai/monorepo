import assert from "node:assert/strict";
import test from "node:test";
import type { Pool, PoolClient } from "pg";

import {
  authorizeBrandCallTranscriptUploadV1, BrandCallTranscriptError, brandCallTranscriptFileNameV1, linkBrandCallTranscriptWithClientV1, loadBrandCallTranscriptV1,
  recordBrandCallTranscriptTextV1, registerBrandCallTranscriptV1
} from "../brand-call-transcripts";
import { BRAND_INTAKE_AGENT_MODEL_V1, reserveBrandIntakeAgentRunV1 } from "../brand-intake-agent-runs";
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
