import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { signalMfpLegacyWorkspaceFixtureV1 } from "./signal-mfp-legacy-workspace.synthetic.fixture";

test("monthly and taxonomy insight settlements reach the usage outbox once in cents", {
  skip: process.env.NOISIA_MFP_PG_CI !== "true"
}, async () => {
  const f = await signalMfpLegacyWorkspaceFixtureV1({});
  try {
    // Native mentions need not have a legacy corpus. Create the owner
    // required by the interpretation contract in the rollback fixture.
    const method = randomUUID(), corpus = randomUUID();
    await f.query(`INSERT INTO methodologies(id,slug,name,version,status,manifest_yaml)
      VALUES($1::uuid,$2,'Fixture','1.0.0','active','{}'::jsonb)`,[method,'usage-'+method]);
    const owner = await f.query(`INSERT INTO study_corpora(id,name,brand_id,methodology_id,
        methodology_version_at_creation,business_question,decision_to_inform,status)
      SELECT $1::uuid,'Fixture',brand_id,$2::uuid,'1.0.0','Q','D','corpus_approved'
      FROM signal_workspaces WHERE id=$3::uuid RETURNING id`,[corpus,method,f.workspace_id]);
    assert.equal(owner.rows[0]?.id,corpus);
    for (const group of ["brand_monitoring.monthly_insights", "topics_narratives.insights"]) {
      const id = randomUUID();
      const hash = "sha256:" + "a".repeat(64);
      const inserted = await f.query(`INSERT INTO metric_interpretation_runs (
          id, workspace_id, study_corpus_id, metric_group_key, normalized_filter, filters_hash,
          data_watermark_hash, packet, packet_hash, prompt_version, model_version, idempotency_key,
          status, budget_cap_usd, estimated_cost_usd, timeout_ms)
        SELECT $1::uuid,$4::uuid,$5::uuid,$2,'{}',$3,$3,'{}',$3,'test','claude-sonnet-4-6',
          $1::uuid::text,'running',1,0.012345,10000
        RETURNING workspace_id`,[id,group,hash,f.workspace_id,corpus]);
      assert.equal(inserted.rows[0]?.workspace_id, f.workspace_id);
      const events = async () => (await f.query(`SELECT e.feature, e.model, e.estimated_cents::float8 estimate,
        e.actual_cents::float8 actual, e.paused, e.sent_at, e.actor_id
        FROM noisia_usage_events e JOIN signal_workspaces w ON w.id=e.workspace_id
          AND w.brand_id=e.brand_id AND w.organization_id=e.organization_id
        WHERE w.id=$1::uuid AND e.session_digest=sha256(convert_to('metric_interpretation_runs:'||$2,'UTF8'))`,
      [f.workspace_id,id])).rows;
      assert.deepEqual(await events(), []);
      for (let retry=0; retry<2; retry++) {
        await f.query(`UPDATE metric_interpretation_runs SET status='completed',actual_cost_usd=0.009876
          WHERE id=$1::uuid`,[id]);
      }
      assert.deepEqual(await events(), [{feature:"motor", model:"claude-sonnet-4-6",
        estimate:1.2345,actual:0.9876,paused:false,sent_at:null,actor_id:null}]);
    }
  } finally { await f.cleanup(); }
});
