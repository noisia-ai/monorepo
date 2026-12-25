import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Pool, PoolClient } from "pg";
import * as engine from "../signal-workspace-engine";
import { spoolSignalWorkspaceEngineInputV1, hashWorkspaceEngineFileV1 } from "../../../services/workers/src/workers/signal-workspace-engine-files";

// Use the existing rollback fixture and its real lease. Scale only the root
// relation for the page SELECT, keeping the migrated assets, guides and cache.
export async function measureResumeExport(pool: Pool, lease: engine.SignalWorkspaceEngineLeaseV1) {
  assert.equal(process.env.NOISIA_MFP_PG_CI, "true");
  const s = lease.snapshot, roots = 50_000;
  const client = await pool.connect();
  const dir = await mkdtemp(join(tmpdir(), "resume-export-"));
  try {
    await client.query(`CREATE TEMP TABLE signal_corpus_preparation_items ON COMMIT DROP AS
      WITH seed AS MATERIALIZED (
        SELECT item.*,row_number() OVER(ORDER BY item.root_id) AS n
        FROM public.signal_corpus_manifest_v1 item
        JOIN public.signal_corpus_text_assets asset ON asset.workspace_id=item.workspace_id
          AND asset.text_sha256=item.asset_sha256 AND asset.chunk_policy_version=item.chunk_policy_version
        WHERE item.workspace_id=$1 AND item.run_id=$2 AND item.disposition='eligible'
          AND jsonb_array_length(asset.chunks->'chunks')=1
      )
      SELECT run_id,workspace_id,gen_random_uuid() root_id,disposition,fingerprint,asset_sha256,chunk_policy_version
      FROM generate_series(1,$3::int) AS series(i) JOIN seed ON seed.n=1+(series.i-1)%(SELECT count(*) FROM seed)`,
      [s.workspace_id,s.preparation_run_id,roots]);
    await client.query("CREATE TEMP VIEW signal_corpus_manifest_v1 AS SELECT * FROM pg_temp.signal_corpus_preparation_items");
    await client.query("CREATE UNIQUE INDEX ON pg_temp.signal_corpus_preparation_items(run_id,root_id)");
    await client.query("ANALYZE pg_temp.signal_corpus_preparation_items");
    let pageMs=0, readerMs=0, guideMs=0, pages=0, wireBytes=0;
    const query = async (sql: string, values?: unknown[]) => {
      if (!sql.startsWith("WITH roots AS MATERIALIZED")) return client.query(sql, values);
      await client.query("SET LOCAL search_path=pg_temp,public,extensions");
      const started=performance.now();
      const result=await client.query(sql,values);
      pageMs+=performance.now()-started;
      pages++;
      for(const row of result.rows) wireBytes+=Buffer.byteLength(row.vector);
      await client.query("SET LOCAL search_path=public,extensions,pg_temp");
      return result;
    };
    const scoped=Object.assign(Object.create(client) as PoolClient,{query,release(){}});
    const database={connect:async()=>scoped} as unknown as Pool;
    async function* chunks(){
      let after:engine.SignalWorkspaceEngineCursorV1|null=null;
      for(;;){
        const start=performance.now();
        const page=await engine.readSignalWorkspaceEngineChunksV1({database,lease,after,limit:5000});
        readerMs+=performance.now()-start;
        yield page.items.map(item=>({...item,expected_chunks:item.expected_root_chunks}));
        if(page.done)return;
        after=page.next_cursor;
      }
    }
    async function* guides(){
      let after:engine.SignalWorkspaceEngineGuideCursorV1|null=null;
      for(;;){
        const start=performance.now();
        const page=await engine.readSignalWorkspaceEngineGuidesV1({database,lease,after,limit:128});
        guideMs+=performance.now()-start;
        yield page.items;
        if(page.done)return;
        after=page.next_cursor;
      }
    }
    const start=performance.now(), directory=join(dir,"input");
    const manifest=await spoolSignalWorkspaceEngineInputV1({storage_root:dir,directory,
      snapshot:{workspace_id:s.workspace_id,input_revision:Number(s.input_revision),preparation_run_id:s.preparation_run_id,
        embedding_run_id:s.embedding_run_id,embedding_config_digest:s.embedding_profile.config_digest,
        context_digest:s.context_digest,catalog_digest:s.catalog_digest,chunk_policy_version:"corpus-text-chunks-v1",
        roots,chunks:roots,guides:s.expected_guides,dimensions:1024,config:s.engine_config},chunks:chunks(),guides:guides()});
    const total=performance.now()-start;
    assert.equal(pages,10);
    assert.equal(manifest.records.roots,roots);
    assert.equal(manifest.vectors.rows,roots);
    const verify=performance.now();
    for(const artifact of [manifest.records,manifest.vectors,manifest.guides,manifest.guide_vectors]){
      assert.equal(await hashWorkspaceEngineFileV1(join(directory,artifact.file)),artifact.sha256);
    }
    console.log("RESUME_EXPORT",JSON.stringify({roots,pages,wireBytes,total_ms:Math.round(total),
      page_sql_and_transfer_ms:Math.round(pageMs),lease_and_decode_ms:Math.round(readerMs-pageMs),
      guide_read_ms:Math.round(guideMs),spool_and_hash_ms:Math.round(total-readerMs-guideMs),
      local_recheck_ms:Math.round(performance.now()-verify)}));
  } finally {
    client.release();
    await rm(dir,{force:true,recursive:true});
  }
}
