import {randomUUID} from "node:crypto";
import test from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import {studioListeningBoundsSql} from "../signal-workspace-topics-serving";

test("listeningBounds without a saved opening uses both ends of the period index on one million roots", {
  skip: process.env.NOISIA_MFP_PG_CI !== "true",
}, async () => {
  const url = new URL(process.env.DATABASE_URL!);
  assert.equal(url.hostname,"127.0.0.1");
  assert.equal(url.pathname,"/noisia_mfp_ci");
  const client = new pg.Client({connectionString:url.href});
  await client.connect();
  try {
    await client.query("BEGIN");
    await client.query("CREATE TEMP TABLE bounds_roots (LIKE public.signal_studio_roots INCLUDING ALL) ON COMMIT DROP");
    const workspace = randomUUID();
    await client.query(`INSERT INTO bounds_roots
      (workspace_id,root_id,published_at,metrics,evidence,resolution_state,conversation_segment,category_focus,
       names_category,relevance,has_concept,terms,population_hash,text_valid)
      SELECT CASE WHEN n=0 THEN gen_random_uuid() ELSE $1::uuid END,gen_random_uuid(),
        CASE WHEN n=1 THEN NULL WHEN n IN (0,2) THEN '2000-01-01'::timestamptz
             WHEN n=1000000 THEN '2040-01-01'::timestamptz ELSE '2026-01-01T01:00:00Z'::timestamptz+n*interval '1 minute' END,
        n NOT IN (2,1000000),false,'abstained','conversation','yes',false,'yes',false,'{}',n,false
      FROM generate_series(0,1000000) n`,[workspace]);
    await client.query("ANALYZE bounds_roots");
    // Use the production CTE and parameters. Only the fact relation is replaced.
    const after = studioListeningBoundsSql.replace("public.signal_studio_roots","bounds_roots");
    assert.notEqual(after,studioListeningBoundsSql);
    const before = after.slice(0,after.lastIndexOf("\n  SELECT\n"))+`
      SELECT (min(published_at) AT TIME ZONE $5)::date::text date_from,
        (max(published_at) AT TIME ZONE $5)::date::text date_to FROM all_roots WHERE metrics`;
    const values=[workspace,randomUUID(),null,null,"America/Mexico_City","[]"];
    const measure = async (sql:string) => {
      const plan = (await client.query("EXPLAIN (ANALYZE, FORMAT JSON) "+sql,values)).rows[0]["QUERY PLAN"][0];
      const scans: string[]=[];
      type Plan = {"Relation Name"?:string; "Node Type":string; Plans?:Plan[]};
      function visit(node:Plan) {
        if (node["Relation Name"]==="bounds_roots") scans.push(node["Node Type"]);
        for(const sub of node.Plans??[]) visit(sub);
      }
      visit(plan.Plan);
      return {ms:plan["Execution Time"],scans};
    };
    const old = await measure(before), current = await measure(after);
    console.log("listeningBounds 1000000", JSON.stringify({old,current}));
    const rows = (await client.query(after,values)).rows;
    assert.deepEqual(rows,(await client.query(before,values)).rows);
    assert.equal(rows[0].date_from,"2025-12-31");
    assert.deepEqual((await client.query(after,[randomUUID(),...values.slice(1)])).rows,[{date_from:null,date_to:null}]);
    assert.equal(current.scans.length,2);
    assert.ok(current.scans.every(scan=>scan==="Index Scan" || scan==="Index Only Scan"));
  } finally {
    await client.query("ROLLBACK");
    await client.end();
  }
});
