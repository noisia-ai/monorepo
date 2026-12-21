import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { scoped } from "./data-scope";
import { readMentions } from "./data-mentions";
import { readCorpus } from "./data-corpus";
import { readStudy } from "./data-study";
import { readTopics } from "./data-topics";
import { readBrand,readPlan } from "./data-brand";
import { getRefs,putRef,rerunInputs,digest,type Entry } from "./data-refs";
import { forbiddenKeys } from "./forbidden";
import { nextTopicRefresh,refreshQueuedTopicFacts,seedTopicRefresh } from "../signal-topic-refresh";

test("migrated study references and readers on a classified synthetic brand",{
  skip:process.env.NOISIA_MFP_PG_CI!=="true" || process.env.GITHUB_ACTIONS!=="true",timeout:180000,
},async()=>{
  const url=new URL(process.env.DATABASE_URL ?? "postgresql://unset");
  assert.ok(["127.0.0.1","localhost"].includes(url.hostname));
  assert.equal(url.pathname,"/noisia_mfp_ci");
  const dev=new URL("../../../scripts/dev-corpus/",import.meta.url);
  const {openDatabase}=await import(new URL("guard.mjs",dev).href);
  const {populate}=await import(new URL("studio-classified-fixture.ts",dev).href);
  const pool:Pool=await openDatabase(),client=await pool.connect();
  try {
    const f=await populate(client,0.002);
    const s={brand:f.brand,organization:f.organization,actor:f.actor,workspace:f.workspace,study:randomUUID(),team:true};
    const words={name:"Esperar",definition:"Tiempo de espera"};
    const output={contract_version:"signal-study-output-v1",cut:{corpus_mentions:204,answered:30},receipt:{cost:100},
      motives:[{motive_key:"time",wording:{original:words,es:words,en:words,original_language:"es"},
        layer:"personal",permission:"movable",mentions:12,share_of_directed:0.6,mentions_with_trigger_signal:7,
        mentions_with_barrier_signal:5,mentions_with_tension:0,layer_record:{proofs:[],notes:"privado"},
        by_month:[{key:"2026-09",mentions:12}],by_channel:[{key:"Web",mentions:12}],
        listening_topics:[{key:"topic1",mentions:12}],verbatims:[{quote:"Dato sintético",platform:"Web",
          published_at:"2026-09-15",url:"https://example.invalid/synthetic"}]}]};
    await client.query(`INSERT INTO signal_studies(id,workspace_id,base_map_id,configuration_id,lexicon_revision,
      name,methodology,subject,cut,status,step,cap_micro_usd,output,completed_at)
      SELECT $1,w,mp,cfg,1,'Synthetic study','{}','{}','{}','completed','published',1,$2,now() FROM cuts WHERE slot=1`,[s.study,output]);
    await client.query(`WITH voice AS (
      INSERT INTO signal_listening_questions(workspace_id,question_digest,model,kind,wire,label)
        SELECT w,'sha256:'||repeat('f',64),'synthetic','choice','{}','voice' FROM cuts WHERE slot=1 RETURNING id
    ) INSERT INTO signal_listening_answers(workspace_id,question_id,root_id,input_sha,probability,choice,run_id)
      SELECT w,voice.id,root,decode(substr(asset,8),'hex'),1,'individual',listen FROM labeled CROSS JOIN voice WHERE w=$1`,[s.workspace]);
    // Check each operation in its own rolled-back savepoint, even on a
    // pre-0386 schema. No DDL, trigger bypass or mutation survives the probe.
    const accepted:string[]=[];
    await client.query("BEGIN");
    try {
      await client.query(`INSERT INTO study_refs(workspace_id,brand_id,study_id,scope,ref_id,kind,tool,
        tool_version,params,snapshot,internal,base,digest,created_by_user)
        VALUES($1,$2,$3,'study','q_000000000099','dato','corpus.total',1,'{}','{}','{}','{}',$4,$5)`,
        [s.workspace,s.brand,s.study,digest("probe"),s.actor]);
      for (const sql of [
        "UPDATE study_refs SET tool_version=2 WHERE ref_id='q_000000000099'",
        "DELETE FROM study_refs WHERE ref_id='q_000000000099'",
        "TRUNCATE study_refs",
        `INSERT INTO study_refs(workspace_id,brand_id,study_id,scope,ref_id,kind,tool,
          tool_version,params,snapshot,internal,base,digest,created_by_user)
          SELECT w,brand,$1,'study','q_000000000098','dato','corpus.total',1,'{}','{}','{}','{}',$2,actor FROM cuts WHERE slot=2`,
      ]) {
        await client.query("SAVEPOINT probe");
        try {
          await client.query(sql,sql.startsWith("INSERT")?[s.study,digest("bad")]:[]);
          accepted.push(sql.split(" ")[0]!);
        } catch(e) { assert.match(String(e),/study_refs_(immutable|scope_mismatch)/); }
        await client.query("ROLLBACK TO SAVEPOINT probe");
      }
    } finally { await client.query("ROLLBACK"); }
    await client.query("UPDATE signal_workspaces SET timezone='America/Mexico_City' WHERE id=$1",[s.workspace]);
    const limits=await scoped(pool,s,async db=>(await db.query(`SELECT current_setting('statement_timeout') AS statement,
      current_setting('idle_in_transaction_session_timeout') AS idle`)).rows[0]);
    assert.deepEqual(limits,{statement:"15s",idle:"15s"});
    await client.query(`INSERT INTO signal_mass_labeling_attribute_states
      (workspace_id,map_id,sources_digest,mentions,countries,country_sources,category_focus,focus_asked,refreshed_at)
      SELECT workspace_id,map_id,'synthetic',count(*),'["MX","US"]',jsonb_build_object('provider',count(*)),
        jsonb_build_object('about',count(*)),true,clock_timestamp()
      FROM signal_mass_labeling_root_attributes WHERE workspace_id=$1 GROUP BY workspace_id,map_id`,[s.workspace]);
    await seedTopicRefresh(pool);
    const exclude=(await client.query("SELECT id FROM signal_workspaces WHERE id<>$1",[s.workspace])).rows
      .map(r=>({workspace_id:r.id,step:"queue" as const,cooling:true}));
    for (let n=0;n<6;n++) {
      const task=await nextTopicRefresh(pool,exclude);
      if (!task) break;
      assert.equal(task.workspace_id,s.workspace);
      await refreshQueuedTopicFacts(pool,s.workspace,undefined,task.step);
    }
    const before=async()=> (await client.query(`SELECT
      (SELECT count(*) FROM signal_studies) studies,(SELECT count(*) FROM signal_listening_answers) answers,
      (SELECT count(*) FROM signal_listening_questions) questions,(SELECT count(*) FROM signal_listening_runs) runs,
      (SELECT count(*) FROM study_refs) refs,(SELECT count(*) FROM mentions) mentions`)).rows[0];
    const baseline=await before();
    const result=await readStudy(pool,s);
    assert.equal(result.motives[0]?.mentions,12);
    for (const key of forbiddenKeys) assert.ok(!JSON.stringify(result).includes('"'+key+'":'));
    const filters={periodo:{from:"2026-09-01",to:"2026-11-30"},pais:"MX",foco:"trata" as const};
    assert.ok((await readCorpus(pool,s,{...filters,voz:"individual"},"nada"))[0]!.mentions>0);
    assert.ok((await readCorpus(pool,s,filters,"consulta")).length>0);
    assert.equal((await readCorpus(pool,s,{...filters,voz:"media"},"nada"))[0]!.mentions,0);
    const page=await readMentions(pool,s,{...filters,limite:50,orden:"fecha"});
    assert.ok(page.items.length>0);
    // An engagement search must not also rank the text by relevance for
    // each of the two scope checks. Count actual statements on PostgreSQL.
    let searches=0;
    const counted={async connect(){
      const db=await pool.connect();
      return new Proxy(db,{get(target,key){
        if (key!=="query") return Reflect.get(target,key);
        return (sql:string,params?:unknown[])=>{
          if (params?.includes("synthetic")) searches++;
          return target.query(sql,params);
        };
      }});
    }};
    const query={periodo:{from:"2026-01-01",to:"2026-12-31"},texto:"synthetic",orden:"engagement" as const,limite:10};
    const matches=await readMentions(counted,s,query);
    assert.equal(matches.items.length,10);
    assert.ok(matches.items.every((m,i)=>m.text.includes(query.texto) &&
      (!i || (matches.items[i-1]!.interactions ?? -1)>=(m.interactions ?? -1))));
    assert.equal(searches,1,"apply text once before the engagement sort");
    await assert.rejects(readMentions(pool,s,{...query,cursor:matches.cursor,texto:"rostizado"}),/filtro_no_disponible/);
    assert.deepEqual((await readMentions(pool,s,{...query,texto:"rostizado"})).items,[]);
    const dates=await client.query(`SELECT id,(published_at AT TIME ZONE 'America/Mexico_City')::date::text AS local_day,
      (published_at AT TIME ZONE 'UTC')::date::text AS utc_day FROM mentions
      WHERE workspace_id=$1 AND id=ANY($2::uuid[])`,[s.workspace,page.items.map(hit=>hit.root)]);
    assert.ok(dates.rows.some(r=>r.local_day!==r.utc_day));
    for (const hit of page.items) assert.equal(hit.date,dates.rows.find(r=>r.id===hit.root)?.local_day);
    assert.ok((await readTopics(pool,s,filters)).length>0);
    assert.deepEqual((await readPlan(pool,s,[])).answers,{});
    assert.ok(await readBrand(pool,s));
    for (const change of [{brand:randomUUID()},{organization:randomUUID()},{workspace:f.workspaces[1]},
      {study:randomUUID()},{actor:randomUUID()},{team:false}])
      await assert.rejects(readStudy(pool,{...s,...change}),/acceso_denegado/);
    assert.deepEqual(await before(),baseline);
    const entry:Entry={ref_id:"q_000000000001",kind:"dato",tool:"corpus.total",tool_version:1,
      params:{},snapshot:{ref:"q_000000000001"},internal:{},base:{},digest:digest("synthetic")};
    await putRef(pool,s,entry);
    await putRef(pool,s,entry);
    await assert.rejects(putRef(pool,s,{...entry,digest:digest("modified")}),/referencia_cambiada/);
    assert.equal((await getRefs(pool,s,[entry.ref_id]))[0]?.digest,entry.digest);
    assert.ok(!("internal" in (await rerunInputs(pool,s,[entry.ref_id]))[0]!));
    await assert.rejects(getRefs(pool,{...s,study:undefined},[entry.ref_id]));
    await assert.rejects(putRef(pool,s,{...entry,ref_id:"q_000000000002",snapshot:{body:"x".repeat(262144)}}));
    assert.equal(Number((await before()).refs),Number(baseline.refs)+1);
    assert.deepEqual(accepted,[],"the migrated schema must reject mutations and a foreign study");
  } finally {client.release();await pool.end();}
});
