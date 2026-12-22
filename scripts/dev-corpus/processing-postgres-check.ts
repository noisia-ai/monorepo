import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

// Use Studio's tsconfig (including its @ alias) when the MFP check runner starts at the root.
if (process.env.GITHUB_ACTIONS !== "true" || process.env.NOISIA_MFP_PG_CI !== "true")
  throw new Error("Studio benchmark requires disposable CI");
if (!process.argv.includes("--studio")) {
  execFileSync(process.execPath, ["--import", "tsx", resolve(process.argv[1]!), "--studio"], {
    stdio: "inherit",
    env: { ...process.env, TSX_TSCONFIG_PATH: resolve("apps/studio/tsconfig.json") },
  });
} else {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}

async function main() {
  const { openDatabase } = await import("./guard.mjs");
  const database=await openDatabase();
  try {for(const size of [89_081,100_000])await benchmark(size);}
  finally{await database.end();}
}

async function benchmark(roots:number){
  const { seed, processingBatch, addRoots, complete,sha,byteLength } = await import(
    "../../infrastructure/db/migrations/signal-import-finalization.synthetic.fixture"
  );
  const { grantSyntheticImportRights } = await import(
    "../../infrastructure/db/migrations/signal-client-workspace-entry.synthetic.fixture"
  );
  const {pool}=await import("../../apps/studio/src/lib/db");
  const {loadWorkspaceCorpusReadinessForActorV1}=await import("../../apps/studio/src/lib/data-os/workspace-corpus-readiness");
  const {requestSignalWorkspaceCorpusPreparationStoreV1}=await import("../../infrastructure/db/signal-workspace-corpus-preparation-management");
  const {claimSignalWorkspaceCorpusPreparationRunV1}=await import("../../infrastructure/db/signal-workspace-corpus-preparation");
  const client=await pool.connect();
  const f=await seed(client);
  const records=110_696;
  const overlap=records-roots;
  try{
    await client.query("BEGIN");
    const content="synthetic finalization";
    const batch=await processingBatch(client,f,content,"initial.csv");
    await addRoots(client,f,batch,roots);
    assert.equal((await complete(client,batch,roots)).rows[0].accepted,true);
    const repeat=await processingBatch(client,f,content,"overlap.csv");
    await client.query(`SELECT record_signal_workspace_import_provenance_set_v1($1,
      (SELECT array_agg(id) FROM (SELECT id FROM mentions WHERE source_file_id=$2 ORDER BY id LIMIT $3::int) sample),
      array_fill('duplicate'::text,ARRAY[$3::int]))`,[repeat.id,batch.id,overlap]);
    assert.equal((await client.query(`SELECT * FROM complete_signal_workspace_import_v1($1,$2,$3,$4,0,0,$4,$5)`,
      [repeat.id,repeat.job,sha(repeat.id).slice(7),overlap,byteLength(content)])).rows[0].accepted,true);
    await grantSyntheticImportRights(client.query.bind(client),f.organization,f.workspace,f.actor,f.source);
    // Unlike a plain import fixture, each input has a provider observation.
    const inserted=await client.query(`INSERT INTO signal_provider_mention_observations(
        workspace_id,data_source_id,import_batch_id,mention_id,provider_key,provider_record_key_hash,
        provider_schema_version,provider_header_hash,observation_version,observation_hash,published_at)
      SELECT workspace_id,data_source_id,import_batch_id,mention_id,'sentione',
        'sha256:'||encode(sha256(convert_to(mention_id::text,'UTF8')),'hex'),
        'sentione-csv-47-v1',$2,1,$3,'2026-08-01T12:00:00Z'
      FROM signal_mention_import_memberships WHERE workspace_id=$1`,[f.workspace,sha("header"),sha("observation")]);
    assert.equal(inserted.rowCount,records);
    await client.query("COMMIT");
  } finally {client.release();}
  const run=await requestSignalWorkspaceCorpusPreparationStoreV1({database:pool,workspace_id:f.workspace,
    actor_user_id:f.actor,idempotency_key:"first-preparation"});
  const worker=(await pool.query("SELECT worker_job_id FROM signal_corpus_preparation_runs WHERE id=$1",[run.run_id])).rows[0];
  const lease=await claimSignalWorkspaceCorpusPreparationRunV1({database:pool,run_id:run.run_id,
    worker_job_id:worker.worker_job_id,lease_seconds:600});
  assert.ok(lease);
  const signal=await import("../../apps/studio/src/lib/data-os/signal-workspace");
  const registry = await import("../../apps/studio/src/lib/data-os/signal-workspace-serving");
  const operators = await import("../../apps/studio/src/lib/data-os/signal-admin-mention-operator");
  const { parseSignalAnalyticsQueryParamsV1 } = await import("../../packages/query-engine/src/index");
  const actor = {
    id: f.actor,
    organizationId: f.organization,
    userType: "noisia_internal",
    primaryRole: "noisia_admin",
    status: "active",
  };
  const resolveWorkspace = async () => {
    const w = await signal.resolveSignalWorkspaceForUser(actor, { workspaceId: f.workspace });
    assert.ok(w);
    return w;
  };
  const ledger = async (params: URLSearchParams) => {
    const workspace = await resolveWorkspace();
    if (!params.has("start")) params.set("start", "2026-08-01");
    if (!params.has("end")) params.set("end", "2026-08-31");
    params.set("granularity", "day");
    params.set("compare", "none");
    params.set("timezone", workspace.timezone);
    const { filter } = parseSignalAnalyticsQueryParamsV1(params);
    const elapsed = async <T>(label: string, job: Promise<T>) => {
      const start = performance.now();
      const value = await job;
      console.log("STUDIO_LEDGER", label, Math.round(performance.now() - start));
      return value;
    };
    const [page,facets] = await Promise.all([
      elapsed(
        "page",
        registry.loadSignalWorkspaceCanonicalMentionsV1({
          workspace,
          filter,
          limit: 50,
          offset: 0,
          cursor: null,
          sort: { field: "published", direction: "desc" },
          isInternalUser: true,
        }),
      ),
      elapsed("facets", operators.loadSignalAdminMentionOperatorFacetsV1({ workspaceId: f.workspace })),
    ]);
    assert.deepEqual(facets.facets.provenance_source?.map(item=>item.count),[roots],
      "two overlapping imports of the same source count each root once");
    assert.equal(page.records.length, 50);
    assert.ok(page.records.every(r => r.attribution.length > 0), "hydration retains source attribution");
    assert.equal(page.total_count, roots);
    await operators.loadSignalAdminMentionOperatorSummariesV1({
      workspaceId: f.workspace,
      mentionIds: page.records.map((r) => r.subject_id),
    });
  };

  const queries=new Map<string,unknown[]>();
  const originals=new Map<typeof client,typeof client.query>();
  const inspect=(connection:typeof client)=>{
    if(originals.has(connection))return;
    const original=connection.query;
    connection.query=function(...args:unknown[]){
      const sql=args[0];
      if(typeof sql==="string" && /(?:signal_provider_mention_observations|signal_mention_attributions|FROM mentions m WHERE)/u.test(sql)
        && /^\s*(?:SELECT|WITH)\b/i.test(sql))queries.set(sql,Array.isArray(args[1])?args[1]:[]);
      return Reflect.apply(original,connection,args);
    } as typeof original;
    originals.set(connection,original);
  };
  pool.on("acquire",inspect);
  async function timed(name:string,action:()=>Promise<unknown>){
    const start=performance.now();
    await action();
    const ms=Math.round(performance.now()-start);
    console.log("F38",roots,name,ms);
    return ms;
  }
  let timings:number[];
  try{
    timings=await Promise.all([
      timed("readiness",async()=>{
        const result=await loadWorkspaceCorpusReadinessForActorV1({workspaceId:f.workspace,actorUserId:f.actor});
        assert.equal(result.records_read,records);
        assert.equal(result.projection.linked_roots,roots);
        assert.equal(result.projection.observations,records);
        assert.deepEqual(result.reconciliation_errors,[]);
      }),
      timed("admin-mentions",()=>ledger(new URLSearchParams()))
    ]);
  } finally {
    pool.off("acquire",inspect);
    for(const [connection,query] of originals)connection.query=query;
  }
  assert.ok(queries.size>=2,"the benchmark must capture both SQL paths");
  const planner=await pool.connect();
  try {
    await planner.query("BEGIN READ ONLY");
    for(const [sql,params] of queries){
      const readiness=sql.includes("accepted AS MATERIALIZED");
      await planner.query(readiness?"SET LOCAL jit=on":"SET LOCAL jit=off");
      const plan=(await planner.query("EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON,TIMING OFF) "+sql,params)).rows[0]["QUERY PLAN"][0];
      const nodes:string[]=[];
      type PlanNode=Record<string,unknown> & {Plans?:PlanNode[]};
      function visit(node:PlanNode){
        if(Number(node["Actual Loops"])>100 || Number(node["Actual Rows"])>1000)
          nodes.push([node["Node Type"],node["Relation Name"]??node["CTE Name"],node["Plan Rows"],node["Actual Rows"],node["Actual Loops"],node["Rows Removed by Join Filter"]].join("/"));
        for(const child of node.Plans??[])visit(child);
      }
      visit(plan.Plan);
      console.log("F38_PLAN",roots,readiness?"receipt":"registry",Math.round(plan["Execution Time"]),plan.Plan["Temp Written Blocks"],nodes.join(" "));
    }
    await planner.query("ROLLBACK");
  }finally{planner.release();}
  for(const [i,ms] of timings.entries())
    assert.ok(ms<2000,`${i===0?"readiness":"admin-mentions"} exceeded the 2 s budget at ${roots} roots (${ms} ms)`);
}
