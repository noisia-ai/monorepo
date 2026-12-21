import { enqueueExport, exportStatus } from "../conversation-exports";
import { processConversationExport } from "../../../services/workers/src/workers/conversation-export-job";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { requestSignalWorkspaceCorpusPreparationStoreV1 } from "../signal-workspace-corpus-preparation-management";
import { signalWorkspaceCorpusPreparationJobV1 } from "../../../services/workers/src/workers/signal-workspace-corpus-preparation";
import { createMassLabelingProductDatabaseFixtureV1 } from "./signal-mass-labeling-product-database.synthetic.fixture";
import { syntheticImportedWorkspaceFixtureV1 } from "./signal-client-workspace-entry.synthetic.fixture";
import { readRegistryReadiness } from "../signal-workspace-corpus-readiness";
import { buildSignalMentionDrillDownPlanV1, parseSignalAnalyticsQueryParamsV1 } from "@noisia/query-engine";
import { registryPageKeys, refreshRegistryFacets } from "../signal-registry-facets";
import { loadSignalWorkspaceMentionsV1 } from "../signal-workspace-topics-serving";

test("short replies return to Mentions before the next classification, with the same rights and receipts", {
  skip: process.env.NOISIA_MFP_PG_CI !== "true", timeout: 120_000,
}, async () => {
  const { database, cleanup } = await createMassLabelingProductDatabaseFixtureV1();
  const scoped = await database.connect();
  try {
    const f = await syntheticImportedWorkspaceFixtureV1({
      database, scoped, query: database.query.bind(database), cleanup: async () => {},
    }, undefined, { rows: [
      { text: "ok", exclusion_reason: "text_under_30_chars" },
      { text: "held", exclusion_reason: "operator_choice" },
      { text: "", exclusion_reason: "text_under_30_chars" },
      { text: "A synthetic example with an ordinary length." },
    ] });
    const [short, other, blank, ordinary] = f.roots;
    const migration = await readFile(new URL("./0325_restore_short_mentions.sql", import.meta.url), "utf8");
    await scoped.query(`UPDATE mentions SET quality_score=2,
      quality_flags='{"missing_platform":true,"text_under_30_chars":true}'::jsonb WHERE id=$1`, [short]);
    const read = async () => {
      const page = await loadSignalWorkspaceMentionsV1({ ...f.access, imported_fallback: true });
      assert.ok(page);
      return page;
    };
    const receipt = async () => (await scoped.query(`SELECT to_jsonb(b) batch,
      (SELECT jsonb_agg(to_jsonb(m) ORDER BY m.mention_id) FROM signal_mention_import_memberships m
        WHERE m.import_batch_id=b.id) paths FROM import_batches b WHERE b.id=$1`, [f.batch_id])).rows;
    const original = await receipt();
    assert.equal(original[0].batch.excluded_count, 3);
    assert.equal(original[0].paths.find((path: { mention_id: string }) => path.mention_id === short).ingestion_disposition, "excluded");
    assert.equal(await refreshRegistryFacets(scoped, f.workspace_id), true);
    const summary = () => readRegistryReadiness({queryable:scoped,workspace_id:f.workspace_id});
    const priorSummary = await summary();
    // Simulate an import committing between the aggregate and the publish.
    await scoped.query("UPDATE signal_registry_facets SET revision=revision+1 WHERE workspace_id=$1",[f.workspace_id]);
    let bumped=false;
    const overlap={query:async(sql:string,values:unknown[])=>{
      if(sql.includes("UPDATE public.signal_registry_facets SET governed") && !bumped){
        bumped=true;
        await scoped.query("UPDATE signal_registry_facets SET revision=revision+1 WHERE workspace_id=$1",[f.workspace_id]);
      }
      return scoped.query(sql,values);
    }} as unknown as typeof scoped;
    assert.equal(await refreshRegistryFacets(overlap,f.workspace_id),true);
    assert.equal((await summary()).stale,true);
    assert.equal(await refreshRegistryFacets(scoped,f.workspace_id),true);
    assert.equal((await summary()).stale,undefined);
    assert.equal(priorSummary.projection.included_roots, 1);
    // An older worker can acknowledge the facets without refreshing readiness.
    // Its receipt must never be reused after expiry or across revisions.
    await scoped.query(`UPDATE public.signal_registry_facets SET readiness=jsonb_set(readiness,'{records_read}','99'),
      readiness_until=now()-interval '1 second' WHERE workspace_id=$1`,[f.workspace_id]);
    let aggregates=0;
    const samePool={query:async(sql:string,values:unknown[])=>{
      if(sql.includes("WITH accepted AS"))aggregates++;
      return scoped.query(sql,values);
    }} as unknown as typeof scoped;
    const callers=await Promise.all(Array.from({length:10},()=>readRegistryReadiness({queryable:samePool,workspace_id:f.workspace_id})));
    assert.ok(callers.every(row=>row.records_read===priorSummary.records_read));
    assert.equal(aggregates,1);
    await scoped.query(`UPDATE public.signal_registry_facets SET readiness_until=NULL,readiness_revision=revision-1 WHERE workspace_id=$1`,[f.workspace_id]);
    assert.equal((await summary()).records_read,priorSummary.records_read);
    assert.deepEqual((await read()).items.map(item => item.mention_id), [ordinary]);
    assert.equal((await scoped.query(migration)).rowCount, 2);
    const restored = await read();
    assert.equal(restored.total_count, 2);
    // Both exclusions changed, but the blank reply is still excluded.
    assert.equal((await summary()).projection.included_roots, restored.total_count);
    const item = restored.items.find(row => row.mention_id === short);
    assert.equal(item?.text_snippet, "ok");
    assert.equal(item?.resolution_state, null);
    assert.equal(await refreshRegistryFacets(scoped, f.workspace_id), true);
    assert.deepEqual((await read()).items, restored.items, "rebuilt facts agree with the live reader");
    const actor = { workspace_id:f.workspace_id, actor_id:f.actor_user_id };
    const submitted = await enqueueExport(database,actor,{
      format:"csv",locale:"en",source:"mentions",
      filters:{imported_fallback:true,expected_scope_digest:(await read()).scope_digest}
    });
    assert.ok(submitted?.ticket);
    await processConversationExport(database);
    const ready = await exportStatus(database,actor,submitted.ticket);
    assert.ok(ready && "signature" in ready && ready.signature && ready.until);
    const proof = {signature:ready.signature,until:ready.until};
    const csv = await exportStatus(database,actor,submitted.ticket,proof);
    assert.ok(csv && "bytes" in csv && csv.bytes);
    const text = csv.bytes.toString();
    assert.match(text,/ordinary length/u);
    assert.match(text,/\bok\b/u);
    assert.doesNotMatch(text,/held|exclusion_reason|root_id|inclusion_status/u);
    assert.equal((await scoped.query(migration)).rowCount, 0);
    assert.deepEqual(await receipt(), original);
    const rows = (await scoped.query(`SELECT id,inclusion_status,exclusion_reason,quality_flags
      FROM mentions WHERE workspace_id=$1`, [f.workspace_id])).rows;
    assert.equal(rows.length, 4);
    assert.deepEqual(rows.find(row => row.id === short), {
      id: short, inclusion_status: "included", exclusion_reason: null,
      quality_flags: { previous_exclusion_reason: "text_under_30_chars", short_text: true,
        missing_platform: true, text_under_30_chars: true },
    });
    assert.equal(rows.find(row => row.id === other)?.exclusion_reason, "operator_choice");
    assert.equal(rows.find(row => row.id === blank)?.exclusion_reason, "missing_text");
    // Preparation is local to the CI database. Stop before embeddings or any provider.
    const prep = await requestSignalWorkspaceCorpusPreparationStoreV1({ ...f.access, idempotency_key: randomUUID() });
    const job = (await scoped.query("SELECT worker_job_id FROM signal_corpus_preparation_runs WHERE id=$1", [prep.run_id])).rows[0];
    await signalWorkspaceCorpusPreparationJobV1({
      id: job.worker_job_id, data: { run_id: prep.run_id }, updateProgress: async () => {},
    }, { database, page_size: 3 });
    const eligible = await scoped.query(`SELECT root_id FROM signal_corpus_preparation_items
      WHERE run_id=$1 AND disposition='eligible'`, [prep.run_id]);
    assert.deepEqual(eligible.rows.map(row => row.root_id).sort(), [short, ordinary].sort());
    await scoped.query("UPDATE data_sources SET status='inactive' WHERE id=$1", [f.source_id]);
    assert.deepEqual((await read()).items, [], "an inactive source cannot disclose restored text");
    assert.equal(await exportStatus(database,actor,submitted.ticket,proof),null);
    // A local relation isolates ordering and deletion from immutable import rows.
    await scoped.query("BEGIN");
    try {
      // The product fixture puts public first. Keep both the fixture and the
      // real unqualified paging query inside this connection's temp schema.
      await scoped.query("SET LOCAL search_path=pg_temp,pg_catalog");
      await scoped.query("CREATE TEMP TABLE mentions (id uuid,workspace_id uuid,published_at timestamptz)");
      await scoped.query(`INSERT INTO pg_temp.mentions VALUES
        ($2,$1,'2026-01-01 01:01:01.000005Z'),($3,$1,'2026-01-01 01:01:01.000004Z'),($4,$1,NULL),($5,$1,NULL)`,
        [f.workspace_id,short,ordinary,blank,other]);
      const where={sql:"m.workspace_id=$1::uuid",params:[f.workspace_id]};
      const first=await registryPageKeys(scoped,where,1,0);
      assert.equal(first.total,4);
      const byId=[blank!,other!].sort().reverse();
      assert.deepEqual((await registryPageKeys(scoped,where,1,1)).ids,[ordinary,byId[0]]);
      assert.deepEqual((await registryPageKeys(scoped,where,1,2)).ids,byId);
      const occurred_at=first.instants!.get(short!)!;
      assert.match(occurred_at,/000005Z$/);
      await scoped.query("DELETE FROM pg_temp.mentions WHERE id=$1",[short]);
      const undated=[blank!,other!].sort().reverse();
      const second=await registryPageKeys(scoped,where,1,0,{occurred_at,subject_id:short!});
      assert.deepEqual(second.ids,[ordinary,undated[0]]);
      assert.deepEqual((await registryPageKeys(scoped,where,1,0,{occurred_at:second.instants!.get(ordinary!)!,subject_id:ordinary!})).ids,undated);
      assert.deepEqual((await registryPageKeys(scoped,where,1,0,{occurred_at:null,subject_id:undated[0]!})).ids,[undated[1]]);
    } finally {
      await scoped.query("ROLLBACK");
    }
  } finally {
    scoped.release();
    await cleanup();
  }
});

test("only an unfiltered workspace day range can take its total from the registry", async () => {
  const workspace = randomUUID();
  const params = new URLSearchParams({ start: "2026-08-01", end: "2026-08-31", timezone: "UTC", granularity: "day", compare: "none" });
  const { filter } = parseSignalAnalyticsQueryParamsV1(params);
  const read = async (search: boolean) => {
    const { predicate } = buildSignalMentionDrillDownPlanV1({
      workspace_id: workspace, workspace_canonical: true, metric_key: "conversation.volume",
      filter: search ? { ...filter, text_search: "synthetic" } : filter,
    });
    const db = { query: async (sql: string, values: unknown[]) => {
      if (sql.includes("jsonb_each_text")) {
        assert.deepEqual(values, [workspace, "UTC", "2026-08-01", "2026-08-31"]);
        return { rows: [{ total: 25 }] };
      }
      return { rows: sql.includes("count(*)") ? [{ total: 3 }] : [] };
    } } as unknown as Parameters<typeof registryPageKeys>[0];
    return (await registryPageKeys(db, predicate, 50, 0)).total;
  };
  assert.equal(await read(false), 25);
  assert.equal(await read(true), 3);
});
