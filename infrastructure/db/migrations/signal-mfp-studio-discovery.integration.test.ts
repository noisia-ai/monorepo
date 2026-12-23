import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { Pool } from "pg";
import { createProcessingPolicyIdentitiesV1 } from "./signal-processing-policy.fixture";
import * as reads from "../studio-discovery";

test("topic discovery confines revisions, proposals and both evidence groups to the packet workspace", {
  skip: process.env.NOISIA_MFP_PG_CI !== "true"
}, async () => {
  const { openDatabase } = await import(new URL("../../../scripts/dev-corpus/guard.mjs", import.meta.url).href);
  const database: Pool = await openDatabase();
  const db = await database.connect();
  try {
    await db.query("BEGIN");
    // CI puts public before pg_temp. Resolve the synthetic relations only in this transaction.
    await db.query("SET LOCAL search_path = pg_temp, public, extensions");
    const { first, second, foreign } = await createProcessingPolicyIdentitiesV1({ database, scoped: db });
    for (const table of ["signal_topic_discovery_review_packets", "signal_topic_discovery_reviews",
      "signal_topic_discovery_review_decisions", "signal_topic_discovery_review_events", "analysis_artifacts",
      "analysis_artifact_relations", "analysis_evidence_groups", "analysis_evidence_links", "mentions"]) {
      await db.query(`CREATE TEMP TABLE ${table} ON COMMIT DROP AS TABLE public.${table} WITH NO DATA`);
    }
    const w = first.workspace_id, packet = randomUUID(), review = randomUUID();
    await db.query("INSERT INTO analysis_artifacts(id,workspace_id) VALUES ($1,$2)", [packet,w]);
    await db.query("INSERT INTO signal_topic_discovery_review_packets(artifact_id,workspace_id) VALUES ($1,$2)", [packet,w]);
    await db.query(`INSERT INTO signal_topic_discovery_reviews(id,workspace_id,packet_artifact_id,review_revision)
      VALUES ($1,$2,$3,1)`, [review,w,packet]);
    await db.query(`INSERT INTO signal_topic_discovery_review_events(id,workspace_id,review_id,event_kind)
      VALUES ($1,$2,$3,'synthetic')`, [randomUUID(),w,review]);
    const ids = [randomUUID(), randomUUID()];
    for (const [i, id] of ids.entries()) {
      await db.query("INSERT INTO analysis_artifacts(id,workspace_id,artifact_key,position) VALUES ($1,$2,$3,$4)",
        [id,w,"proposal-" + i,i]);
      await db.query(`INSERT INTO analysis_artifact_relations(source_artifact_id,target_artifact_id,relation_type)
        VALUES ($1,$2,'contains_proposal')`, [packet,id]);
      await db.query(`INSERT INTO signal_topic_discovery_review_decisions(workspace_id,review_id,proposal_artifact_id,
        decision_revision,merge_needed) VALUES ($1,$2,$3,1,false),($1,$2,$3,2,true)`, [w,review,id]);
      await db.query("INSERT INTO mentions(id,workspace_id,canonical_mention_id) VALUES ($1,$2,$1)", [id,w]);
    }
    for (const [artifact, key] of [[packet,"outlier-reservoir"], [ids[0],"representatives"]]) {
      const group = randomUUID();
      await db.query("INSERT INTO analysis_evidence_groups(id,artifact_id,group_key) VALUES ($1,$2,$3)", [group,artifact,key]);
      for (const [i, id] of ids.entries()) {
        await db.query("INSERT INTO analysis_evidence_links(evidence_group_id,source_id,position) VALUES ($1,$2,$3)", [group,id,i]);
      }
    }
    for (const workspace of [w,second.workspace_id,foreign.workspace_id]) {
      const own = workspace === w;
      const current = await reads.readCurrentReview(db, workspace, packet);
      assert.equal(current?.id ?? null, own ? review : null);
      const last = await reads.readLatestDecision(db, workspace, review, ids[0]!);
      assert.equal(last?.decision_revision ?? null, own ? 2 : null);
      assert.deepEqual((await reads.readDiscoveryRuns(db, workspace)).rows.map(r => r.artifact_id), own ? [packet] : []);
      assert.equal((await reads.readDiscoveryProgress(db, workspace, review)).rows[0]?.merge, own ? 2 : 0);
      const proposals = await reads.readDiscoveryProposals(db, workspace, packet, review, 10, null, {});
      assert.deepEqual(proposals.rows.map(r => r.proposal_key), own ? ["proposal-0","proposal-1"] : []);
      assert.deepEqual((await reads.readDiscoveryDetail(db, workspace, "proposal-0")).rows.map(r => r.artifact_id),
        own ? [ids[0]] : []);
      assert.deepEqual((await reads.readDiscoveryHistory(db, workspace, packet)).rows.map(r => r.event_kind), own ? ["synthetic"] : []);
      assert.deepEqual((await reads.readDiscoveryExamples(db, workspace, ids[0]!)).rows.map(r => r.source_id), own ? ids : []);
      assert.deepEqual((await reads.readDiscoveryOutliers(db, workspace, packet)).rows.map(r => r.source_id), own ? ids : []);
    }
    await db.query("UPDATE mentions SET workspace_id=$1 WHERE id=$2", [foreign.workspace_id,ids[0]]);
    assert.deepEqual((await reads.readDiscoveryOutliers(db, w, packet)).rows.map(r => r.source_id), [ids[1]]);
  } finally {
    await db.query("ROLLBACK");
    db.release();
    await database.end();
  }
});
