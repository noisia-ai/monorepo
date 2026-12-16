import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {queryMode,searchSql,rankedSql,neighborSql,neighborProfile} from "../../infrastructure/db/mention-search";

// CI only. All relations shadow the public tables and disappear on rollback.
export async function searchScale(client:{query:(sql:string,params?:unknown[])=>Promise<{rows:any[]}>}) {
  assert.equal(process.env.NOISIA_MFP_PG_CI,"true");
  assert.equal(process.env.GITHUB_ACTIONS,"true");
  const db=client.query.bind(client);
  const workspace="10000000-0000-4000-8000-000000000000";
  await db("BEGIN");
  try{
    await db("SET LOCAL search_path=pg_temp,public,extensions;SET LOCAL jit=off");
    assert.equal(Math.floor(Number((await db("SHOW server_version_num")).rows[0].server_version_num)/10000),17);
    await db(`CREATE TEMP TABLE mentions(id uuid PRIMARY KEY,workspace_id uuid,text_clean text,text_clean_sha256 text,
      evidence boolean, day date, segment text) ON COMMIT DROP;
      CREATE TEMP TABLE signal_corpus_text_assets(workspace_id uuid,text_sha256 text,chunks jsonb);
      CREATE TEMP TABLE signal_workspace_chunk_embeddings(workspace_id uuid,config_digest text,chunk_sha256 text,embedding vector(1024))`);
    await db(`INSERT INTO mentions SELECT md5(i::text)::uuid,
      CASE WHEN i=42 THEN gen_random_uuid() ELSE $1::uuid END,
      (CASE WHEN i%1000=0 OR i IN (41,42,43,44) THEN 'café fresco ' ELSE 'entrega local ' END)||
      (CASE WHEN i%3000=0 THEN 'lento ' ELSE 'rapido ' END)||'ruta'||(i%7000)::text,md5(i::text),i<>41,
      CASE WHEN i=43 THEN date '2020-01-01' ELSE date '2026-01-01'+(i%365) END,
      CASE WHEN i=44 THEN 'advertising' ELSE 'conversation' END
      FROM generate_series(1,500000)i`,[workspace]);
    const vector=JSON.stringify([1,...Array(1023).fill(0)]);
    await db(`INSERT INTO signal_corpus_text_assets SELECT workspace_id,text_clean_sha256,
      jsonb_build_object('chunks',jsonb_build_array(jsonb_build_object('sha256',text_clean_sha256))) FROM mentions
      WHERE id IN (SELECT md5(n::text)::uuid FROM unnest(ARRAY[1,41,42,43,44,1000])n)`);
    await db(`INSERT INTO signal_workspace_chunk_embeddings SELECT workspace_id,$1,text_sha256,$2::vector FROM signal_corpus_text_assets`,[neighborProfile,vector]);
    for(const filename of ["0329_mentions_document","0330_mentions_trigram","0331_mention_neighbors","0332_mention_chunks","0333_mention_asset"]){
      const sql=readFileSync(new URL("../../infrastructure/db/migrations/"+filename+"_concurrent.sql",import.meta.url),"utf8");
      assert.match(sql,/^CREATE INDEX CONCURRENTLY IF NOT EXISTS \w+ ON public\.\w+ USING /);
      await db(sql.replace("CONCURRENTLY IF NOT EXISTS ","").replace("ON public.","ON pg_temp."));
    }
    await db("ANALYZE pg_temp.mentions");
    const times:number[]=[];
    const expected=Number((await db(`SELECT count(*) FROM mentions WHERE workspace_id=$1 AND evidence
      AND day BETWEEN '2026-12-02' AND '2026-12-31' AND segment='conversation' AND text_clean LIKE '%entrega%'`,[workspace])).rows[0].count);
    assert.ok(expected>40000);
    const common:number[]=[];
    for(let i=0;i<44;i++){
      const term=i>=24?'entrega':['"cafe fresco" -lento','fresco OR imposible','fresco','"ruta321"'][i%4]!;
      const start=performance.now();
      const semantic=i<24 && i%4===2;
      const ids=semantic?(await db(neighborSql,[workspace,vector,neighborProfile])).rows.map(row=>row.id):[];
      const statement=`WITH eligible AS NOT MATERIALIZED (
          SELECT m.id root_id,m.day published_at FROM mentions m WHERE m.workspace_id=$1 AND m.evidence=$2
          AND m.day BETWEEN $3 AND $4 AND segment=$5
        ), ${searchSql(queryMode(term),semantic?8:null)} ${rankedSql} SELECT root_id=md5('1000')::uuid AS both,count(*) OVER()::int AS total
          FROM filtered_mentions ORDER BY search_position LIMIT $6`;
      const result=await db(statement,[workspace,true,i>=24?"2026-12-02":"2026-01-01","2026-12-31","conversation",50,term,...(semantic?[ids]:[])]);
      if(i>=24){
        common.push(performance.now()-start);
        assert.equal(result.rows[0].total,expected);
        continue;
      }
      times.push(performance.now()-start);
      assert.equal(result.rows[0].total,[334,500,501,72][i%4]);
      if(semantic)assert.equal(result.rows[0].both,true);
    }
    const commonP95=common.sort((a,b)=>a-b)[Math.ceil(common.length*.95)-1]!;
    console.log("SEARCH_COMMON",JSON.stringify({matches:499496,periodMatches:expected,queries:common.length,commonP95}));
    assert.ok(commonP95<500,"common search p95 >=500ms");
    const p95=times.sort((a,b)=>a-b)[Math.ceil(times.length*.95)-1]!;
    console.log("SEARCH_SCALE",JSON.stringify({rows:500000,queries:times.length,p95}));
    assert.ok(p95<500,"search p95 >=500ms");
  }finally{await db("ROLLBACK");}
}
