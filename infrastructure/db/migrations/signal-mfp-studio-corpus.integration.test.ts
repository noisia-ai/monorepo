import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { Pool } from "pg";
import { createProcessingPolicyIdentitiesV1 } from "./signal-processing-policy.fixture";
import { beginLegacyFixtureV1 } from "./signal-mfp-legacy-workspace.synthetic.fixture";
import { readCorpusReadiness } from "../studio-corpus-readiness";
import * as store from "../studio-corpus-serving";

test("corpus readers isolate workspace dictionaries, knowledge, edges, reviews and published refs", {
  skip: process.env.NOISIA_MFP_PG_CI !== "true"
}, async () => {
  const { openDatabase } = await import(new URL("../../../scripts/dev-corpus/guard.mjs", import.meta.url).href);
  const database: Pool = await openDatabase();
  const db = await database.connect();
  try {
    const { transaction, stack } = await beginLegacyFixtureV1(db);
    const pool = transaction.database;
    await db.query("SET LOCAL search_path = pg_temp, public, extensions");
    // Legacy data predates workspace ingestion triggers. Keep its shapes and
    // defaults but isolate inserts from refreshes, classification and imports.
    await db.query(`CREATE TEMP TABLE mentions ON COMMIT DROP AS TABLE public.mentions WITH NO DATA;
      CREATE TEMP TABLE corpus_snapshot_mentions ON COMMIT DROP AS TABLE public.corpus_snapshot_mentions WITH NO DATA;
      CREATE TEMP TABLE data_sources ON COMMIT DROP AS TABLE public.data_sources WITH NO DATA`);
    const { first, second, foreign, actors } = await createProcessingPolicyIdentitiesV1({ database, scoped: db });
    const method = randomUUID();
    await db.query(`INSERT INTO methodologies(id,slug,name,version,status,manifest_yaml)
      VALUES ($1,$2,'Synthetic','1.0.0','active','{}')`, [method, "synthetic-" + method]);
    const seed = async (brand: string) => {
      const corpusId = randomUUID(), analysisId = randomUUID(), snapshotId = randomUUID(), outputId = randomUUID();
      await db.query(`INSERT INTO study_corpora(id,brand_id,name,methodology_id,methodology_version_at_creation,
        business_question,decision_to_inform,status) VALUES ($1,$2,'Synthetic',$3,'1.0.0','Q','D','corpus_approved')`,
      [corpusId, brand, method]);
      await db.query("INSERT INTO corpus_snapshots(id,study_corpus_id,label) VALUES ($1,$2,'Synthetic')", [snapshotId, corpusId]);
      await db.query(`INSERT INTO tb_analyses(id,study_corpus_id,snapshot_id,pipeline_version,methodology_version)
        VALUES ($1,$2,$3,'synthetic','1.0.0')`, [analysisId, corpusId, snapshotId]);
      await db.query(`INSERT INTO published_outputs(id,study_corpus_id,tb_analysis_id,brand_id,methodology_slug,title,status)
        VALUES ($1,$2,$3,$4,'synthetic','Synthetic','published')`, [outputId, corpusId, analysisId, brand]);
      const ids = [randomUUID(), randomUUID()];
      for (const [i, id] of ids.entries()) {
        await db.query(`INSERT INTO mentions(id,study_corpus_id,external_id,source_system,text_hash,text_clean,text_length,
          published_at,platform,resolved_platform,inclusion_status)
          VALUES ($1,$2,$3,'synthetic',$4,'Synthetic',9,$5,'synthetic','synthetic','included')`,
        [id, corpusId, id, String(i).repeat(64), "2026-09-0" + (i + 1)]);
        await db.query("INSERT INTO corpus_snapshot_mentions(snapshot_id,mention_id) VALUES ($1,$2)", [snapshotId, id]);
      }

      const source = randomUUID(), tagId = randomUUID(), assertionId = randomUUID(), asset = randomUUID();
      const taxonomy = randomUUID(), term = randomUUID();
      await db.query(`INSERT INTO data_sources(id,study_corpus_id,name,provider,source_type,status)
        VALUES ($1,$2,'B','synthetic','synthetic','active'),($3,$2,'A','synthetic','synthetic','active')`, [randomUUID(), corpusId, randomUUID()]);
      await db.query(`INSERT INTO data_assets(id,study_corpus_id,brand_id,name,asset_kind,layer)
        VALUES ($1,$2,$3,'Synthetic','synthetic','raw')`, [asset, corpusId, brand]);
      await db.query(`INSERT INTO lineage_edges(source_type,source_id,target_type,target_id,relation_type)
        VALUES ('study_corpus',$1,'data_asset',$2,'owns')`, [corpusId, asset]);
      await db.query("INSERT INTO taxonomies(id,taxonomy_key,name) VALUES ($1,$2,'Global')", [taxonomy, taxonomy]);
      await db.query("INSERT INTO taxonomy_terms(id,taxonomy_id,term_key,label) VALUES ($1,$2,'tag','Synthetic')", [term, taxonomy]);
      await db.query(`INSERT INTO record_tags(id,study_corpus_id,subject_type,subject_id,taxonomy_term_id,evidence)
        VALUES ($1,$2,'mention',$3,$4,jsonb_build_array(jsonb_build_object('mention_id',$3::uuid)))`, [tagId, corpusId, ids[0], term]);
      await db.query(`INSERT INTO brand_knowledge_sources(id,study_corpus_id,brand_id,source_kind,title)
        VALUES ($1,$2,$3,'brand_brief','Synthetic')`, [source, corpusId, brand]);
      await db.query(`INSERT INTO knowledge_assertions(id,knowledge_source_id,assertion_text,assertion_type,status,evidence)
        VALUES ($1,$2,'Synthetic','synthetic','candidate',jsonb_build_array(jsonb_build_object('source_id',$2::uuid)))`, [assertionId, source]);
      await db.query("INSERT INTO brand_os_profiles(brand_id,name) VALUES ($1,'Synthetic')", [brand]);
      await db.query(`INSERT INTO dashboard_data_refs(output_id,study_corpus_id,ref_key,source_type)
        VALUES ($1,$2,'synthetic','api_query')`, [outputId, corpusId]);
      return { corpusId, outputId, asset, source, tagId, assertionId, ids };
    };
    const own = await seed(first.brand_id);
    const { corpusId, outputId } = own;
    const hidden = randomUUID();
    await db.query("INSERT INTO taxonomies(id,taxonomy_key,name,scope) VALUES ($1,$2,'Private','workspace')", [hidden, hidden]);
    for (const other of [await seed(second.brand_id), await seed(foreign.brand_id)]) {
      await db.query(`INSERT INTO lineage_edges(source_type,source_id,target_type,target_id,relation_type)
        VALUES ('study_corpus',$1,'data_asset',$2,'cross')`, [corpusId, other.asset]);
      assert.equal(await store.reviewDataOsTag(pool, corpusId, { tagId: other.tagId, action: "approve" }), null);
      assert.equal(await store.reviewDataOsAssertion(pool, corpusId, { assertionId: other.assertionId, action: "approve" }), null);
      assert.deepEqual((await store.getPulseLiveData(pool, other.outputId, corpusId)).dashboard_data_refs, []);
    }
    await db.query("CREATE TEMP TABLE analysis_artifacts ON COMMIT DROP AS TABLE public.analysis_artifacts WITH NO DATA");
    await db.query("CREATE TEMP TABLE signal_taxonomy_profiles ON COMMIT DROP AS TABLE public.signal_taxonomy_profiles WITH NO DATA");
    const peer = randomUUID(), artifact = randomUUID(), outside = randomUUID(), active = randomUUID();
    await db.query(`INSERT INTO study_corpora(id,brand_id,name,methodology_id,methodology_version_at_creation,
      business_question,decision_to_inform,status) VALUES ($1,$2,'Peer',$3,'1.0.0','Q','D','corpus_approved')`,
    [peer, first.brand_id, method]);
    await db.query(`INSERT INTO analysis_artifacts(id,study_corpus_id) VALUES ($1,$2),($3,$4)`,
      [artifact, corpusId, outside, peer]);
    await db.query(`INSERT INTO lineage_edges(source_type,source_id,target_type,target_id,relation_type)
      VALUES ('analysis_artifact',$1,'published_output',$3,'published'),('analysis_artifact',$2,'published_output',$3,'published')`,
    [artifact, outside, outputId]);
    await db.query(`INSERT INTO brand_os_briefs(brand_os_profile_id,study_corpus_id,brief_type,title)
      SELECT id, $1::uuid, 'synthetic','Visible' FROM brand_os_profiles WHERE brand_id=$3
      UNION ALL SELECT id, $2::uuid, 'synthetic','Private' FROM brand_os_profiles WHERE brand_id=$3`,
    [corpusId, peer, first.brand_id]);
    await db.query("INSERT INTO taxonomies(id,taxonomy_key,name,scope) VALUES ($1,$2,'Active','workspace')", [active, active]);
    await db.query(`INSERT INTO signal_taxonomy_profiles(workspace_id,taxonomy_id,status)
      VALUES ($1,$2,'active'), ($3,$4,'active')`, [first.workspace_id, active, foreign.workspace_id, hidden]);
    const result = await readCorpusReadiness(pool, corpusId);
    assert.equal(Number(result[0].rows[0]?.data_sources), 2);
    assert.equal(Number(result[0].rows[0]?.knowledge_sources), 1);
    assert.deepEqual((await store.listDataOsSources(pool, corpusId)).map(x => x.name), ["A", "B"]);
    assert.deepEqual((await store.getDataOsSourceHealth(pool, corpusId)).assets.map(x => x.id), [own.asset]);
    assert.deepEqual((await store.getDataOsCatalog(pool, corpusId)).assets.map(x => x.id), [own.asset]);
    const { lineage_edges } = await store.listDataOsLineage(pool, corpusId);
    assert.deepEqual(lineage_edges.map(edge => edge.source_id).sort(), [corpusId, artifact].sort());
    const { taxonomies } = await store.listDataOsTaxonomies(pool, corpusId);
    assert.ok(taxonomies.some(t => t.id === active));
    assert.ok(taxonomies.length >= 3 && !taxonomies.some(t => t.id === hidden));
    assert.deepEqual((await store.listDataOsTags(pool, corpusId)).tags.map(x => x.id), [own.tagId]);
    const queue = await store.getDataOsReviewQueue(pool, corpusId);
    assert.deepEqual(queue.tags.map(row => row.id), [own.tagId]);
    assert.deepEqual(queue.assertions.map(row => row.id), [own.assertionId]);
    const { profiles } = await store.getDataOsBrandOs(pool, corpusId);
    assert.equal(profiles.length, 1);
    assert.deepEqual(profiles[0]?.briefs.map((brief: {title: string}) => brief.title), ["Visible"]);
    assert.deepEqual((await store.getDataOsKnowledge(pool, corpusId)).sources.map(x => x.id), [own.source]);
    assert.equal((await store.listPulseLiveCorpus(pool, corpusId)).mentions.length, 2);
    assert.equal((await store.getPulseLiveData(pool, outputId, corpusId)).dashboard_data_refs.length, 1);
    assert.deepEqual((await store.listPulseLiveMetrics(pool, corpusId)).metrics, []);
    const review = { reviewerUserId: actors.internal, action: "approve" as const };
    await assert.rejects(store.reviewDataOsTag(pool, corpusId, { action: "approve", tagId: own.tagId }),
      /tag_reviewer_required/);
    const approved = await store.reviewDataOsTag(pool, corpusId, { ...review, tagId: own.tagId });
    assert.equal(approved?.review_event.reviewer_user_id, actors.internal);
    const provenance = async () => (await db.query(`SELECT review_status, approval_source,
        approved_at IS NOT NULL AS stamped, approval_policy_version
      FROM record_tags WHERE id = $1`, [own.tagId])).rows[0];
    assert.deepEqual(await provenance(), {
      review_status: "approved", approval_source: "human", stamped: true, approval_policy_version: null
    });
    await store.reviewDataOsTag(pool, corpusId, { ...review, tagId: own.tagId, action: "reject" });
    assert.deepEqual(await provenance(), {
      review_status: "rejected", approval_source: null, stamped: false, approval_policy_version: null
    });
    assert.ok(await store.reviewDataOsAssertion(pool, corpusId, { ...review, assertionId: own.assertionId }));
    assert.equal(stack.length, 0);
  } finally {
    await db.query("ROLLBACK");
    db.release();
    await database.end();
  }
});
