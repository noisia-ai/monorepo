import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { compileSignalListeningConfigurationV1,compileSignalStudyAxesV1,
  SIGNAL_STUDY_TB_TEMPLATE_V3_14,studySubjects } from "@noisia/query-engine";
import { authorizeStudyScope, scoped } from "./data-scope";
import { readQuotes } from "./data-quotes";
import { readMentions } from "./data-mentions";
import { readCorpus } from "./data-corpus";
import { readStudy, studyPeriod } from "./data-study";
import { readTopics,topicDirectory } from "./data-topics";
import { readSignals,readReviews } from "./data-signals";
import { readBrand,readPlan } from "./data-brand";
import { getRefs,putRef,rerunInputs,digest,type Entry } from "./data-refs";
import { forbiddenKeys } from "./forbidden";
import { nextTopicRefresh,refreshQueuedTopicFacts,seedTopicRefresh } from "../signal-topic-refresh";

test("migrated study references and readers on a classified synthetic brand",{
  skip:process.env.NOISIA_MFP_PG_CI!=="true" || process.env.GITHUB_ACTIONS!=="true",timeout:180000,
},async t=>{
  const url=new URL(process.env.DATABASE_URL ?? "postgresql://unset");
  assert.ok(["127.0.0.1","localhost"].includes(url.hostname));
  assert.equal(url.pathname,"/noisia_mfp_ci");
  const dev=new URL("../../../scripts/dev-corpus/",import.meta.url);
  const {openDatabase}=await import(new URL("guard.mjs",dev).href);
  const {populate}=await import(new URL("studio-classified-fixture.ts",dev).href);
  const pool:Pool=await openDatabase(),client=await pool.connect();
  try {
    const f=await populate(client,0.002,false,true);
    const s={brand:f.brand,organization:f.organization,actor:f.actor,workspace:f.workspace,study:randomUUID(),team:true};
    const words={name:"Esperar",definition:"Tiempo de espera"};
    const subject={kind:"own_brand" as const,name:"Own",own_brand:"Own",category:"Synthetic",competitors:["East","West"],alternatives:[]};
    const template=SIGNAL_STUDY_TB_TEMPLATE_V3_14;
    const cut={promotion_max:0.5,start_at:"2026-09-01T06:00:00Z",end_at:"2026-12-01T06:00:00Z"};
    const output={features:["subjects","topic_direction"],subjects:studySubjects(subject),
      topic_direction:[{topic_key:"topic1",mentions:21,trigger:7,barrier:8,tension:6,verbs:{up:"Motiva",down:"Desmotiva"},sample:55}],
      contract_version:"signal-study-output-v1",cut:{corpus_mentions:204,answered:30},receipt:{cost:100},
      motives:[{motive_key:"time",wording:{original:words,es:words,en:words,original_language:"es"},
        by_subject:{s01:{mentions:11,trigger:6,barrier:5,tension:0,share_of_directed:1,answered:900},
          s02:{mentions:6,trigger:0,barrier:0,tension:6,share_of_directed:1},
          s03:{mentions:6,trigger:0,barrier:6,tension:0,share_of_directed:1}},
        layer:"personal",permission:"movable",mentions:11,share_of_directed:0.6,mentions_with_trigger_signal:6,
        mentions_with_barrier_signal:5,mentions_with_tension:0,layer_record:{proofs:[],notes:"privado"},
        by_month:[{key:"2026-09",mentions:11}],by_channel:[{key:"Web",mentions:3}],
        listening_topics:[{key:"topic1",mentions:1}],verbatims:[{quote:"Dato sintético",platform:"Web",
          published_at:"2026-09-15",url:"https://example.invalid/synthetic"}]}]};
    await client.query(`INSERT INTO signal_studies(id,workspace_id,base_map_id,configuration_id,lexicon_revision,
      name,methodology,subject,cut,status,step,cap_micro_usd,output,completed_at)
      SELECT $1,w,mp,cfg,1,'Synthetic study',$3,$4,$5,'completed','published',1,$2,now() FROM cuts WHERE slot=1`,[s.study,output,template,subject,cut]);
    // Mirror the worker's pinned question digests. Only roots 1..12 concern
    // the client, 7 misses the lexicon and 30 carries an obsolete text hash.
    const {configuration}=(await client.query("SELECT configuration FROM signal_listening_configurations WHERE workspace_id=$1",[s.workspace])).rows[0];
    const {base}=compileSignalListeningConfigurationV1(configuration);
    const axes=compileSignalStudyAxesV1(template,subject);
    const questions={speaker:base.voice,promotion:base.promotion,target:axes.target,usage:axes.use,
      direction:axes.direction,motive:{question_digest:"sha256:"+"e".repeat(64)}};
    for (const [label,q] of Object.entries(questions)) {
      await client.query(`WITH question AS (
        INSERT INTO signal_listening_questions(workspace_id,question_digest,model,kind,wire,label)
        VALUES($1,$2,'synthetic',$3,'{}',$4) RETURNING id
      ) INSERT INTO signal_listening_answers(workspace_id,question_id,root_id,input_sha,probability,choice,probabilities,run_id)
        SELECT w,id,root,decode(CASE WHEN n=30 AND $4='motive' THEN repeat('0',64) ELSE substr(asset,8) END,'hex'),
          CASE WHEN $4='promotion' THEN 0 ELSE 1 END,
          CASE $4 WHEN 'speaker' THEN 'individual' WHEN 'usage' THEN 'literal'
            WHEN 'target' THEN CASE WHEN n<=12 OR n>=28 THEN 'own_brand' WHEN n<=19 THEN 'competitor_brand_s02'
              WHEN n=20 THEN 'competitor_brand' ELSE 'competitor_as_product_s03' END
            WHEN 'direction' THEN CASE WHEN n<=6 THEN 'trigger' WHEN n BETWEEN 13 AND 19 THEN 'mixed' ELSE 'barrier' END END,
          '{"trigger":1,"barrier":1,"mixed":1}',listen
        FROM labeled CROSS JOIN question WHERE w=$1 AND n<=30`,[s.workspace,q.question_digest,
          label==="motive" || label==="promotion"?"noul":"choice",label]);
    }
    await client.query(`INSERT INTO signal_study_motives(study_id,motive_key,wording,layer,permission,question_id)
      SELECT $1,'time','{}','personal','movable',id FROM signal_listening_questions
      WHERE workspace_id=$2 AND label='motive'`,[s.study,s.workspace]);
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
    // Only observations matching the current provider record are eligible. Rating is not a review by itself.
    await client.query(`UPDATE mentions m SET language=CASE WHEN n<=3 THEN 'fr' ELSE 'it' END,
      provider_record_id='reviews-'||m.id,title=CASE WHEN n<=3 THEN 'Plaza Norte' ELSE 'Plaza Sur' END,url='https://example.invalid/post',
      sentiment_score=CASE n WHEN 1 THEN 0.8 WHEN 2 THEN -0.5 WHEN 3 THEN 0.2 END
      FROM labeled l WHERE l.w=$1 AND m.id=l.root AND n<=9`,[s.workspace]);
    await client.query(`INSERT INTO signal_provider_mention_observations
      (workspace_id,data_source_id,import_batch_id,mention_id,provider_key,provider_record_key_hash,
       provider_schema_version,provider_header_hash,observation_version,observation_hash,published_at,
       platform,provider_source_type,public_domain,rating_value,engagement_total,views_count)
      SELECT o.workspace_id,o.data_source_id,o.import_batch_id,o.mention_id,o.provider_key,
        'sha256:'||encode(sha256(convert_to('reviews-'||o.mention_id,'UTF8')),'hex'),
        o.provider_schema_version,o.provider_header_hash,1,o.observation_hash,o.published_at,
        o.platform,CASE n WHEN 2 THEN 'Marketplaces' WHEN 3 THEN 'News' ELSE 'Reviews' END,
        CASE WHEN n<=3 THEN 'shop.example.invalid' ELSE 'south.example.invalid' END,
        CASE WHEN n IN (1,9) THEN 5 WHEN n<4 THEN 2 WHEN n<8 THEN 4 END,
        CASE n WHEN 1 THEN 0 WHEN 2 THEN 4 WHEN 3 THEN 3 ELSE 2 END,CASE n WHEN 2 THEN 7 END
      FROM signal_provider_mention_observations o JOIN labeled l ON l.root=o.mention_id
      WHERE o.workspace_id=$1 AND n<=9 AND o.observation_version=2`,[s.workspace]);
    const reviewMethod=randomUUID(),reviewCorpus=randomUUID();
    await client.query(`INSERT INTO methodologies(id,slug,name,version,status,manifest_yaml)
      VALUES($1,$2,'Fixture','1.0.0','active','{}')`,[reviewMethod,"reviews-"+reviewMethod]);
    await client.query(`INSERT INTO study_corpora(id,name,brand_id,methodology_id,methodology_version_at_creation,
      business_question,decision_to_inform,status) VALUES($1,'Fixture',$2,$3,'1.0.0','Q','D','corpus_approved')`,
      [reviewCorpus,s.brand,reviewMethod]);
    // Two memberships for the first post must not double either metric.
    await client.query(`INSERT INTO mention_query_sources(mention_id,study_corpus_id,import_batch_id)
      SELECT root,$2,m.source_file_id FROM labeled l JOIN mentions m ON m.id=l.root
      CROSS JOIN LATERAL generate_series(1,3-l.n) copies WHERE l.w=$1 AND l.n<=2`,[s.workspace,reviewCorpus]);
    async function refreshMap(){
      await seedTopicRefresh(pool);
      const exclude=(await client.query("SELECT id FROM signal_workspaces WHERE id<>$1",[s.workspace])).rows
        .map(r=>({workspace_id:r.id,step:"queue" as const,cooling:true}));
      for (let n=0;n<6;n++) {
        const task=await nextTopicRefresh(pool,exclude);
        if (!task) break;
        assert.equal(task.workspace_id,s.workspace);
        await refreshQueuedTopicFacts(pool,s.workspace,undefined,task.step);
      }
    }
    await refreshMap();
    const before=async()=> (await client.query(`SELECT
      (SELECT count(*) FROM signal_studies) studies,(SELECT count(*) FROM signal_listening_answers) answers,
      (SELECT count(*) FROM signal_listening_questions) questions,(SELECT count(*) FROM signal_listening_runs) runs,
      (SELECT count(*) FROM study_refs) refs,(SELECT count(*) FROM mentions) mentions`)).rows[0];
    async function variant(saved:typeof output,map?:string) {
      const id=randomUUID();
      await client.query(`INSERT INTO signal_studies(id,workspace_id,base_map_id,configuration_id,lexicon_revision,
        name,methodology,subject,cut,status,step,cap_micro_usd,output,completed_at)
        SELECT $2,workspace_id,coalesce($4::uuid,base_map_id),configuration_id,lexicon_revision,name,methodology,subject,cut,status,step,
          cap_micro_usd,$3,completed_at FROM signal_studies WHERE id=$1`,[s.study,id,saved,map]);
      await client.query(`INSERT INTO signal_study_motives(study_id,motive_key,wording,layer,permission,question_id)
        SELECT $2,motive_key,wording,layer,permission,question_id FROM signal_study_motives WHERE study_id=$1`,[s.study,id]);
      return id;
    }
    const quoted=structuredClone(output);
    quoted.motives[0]!.verbatims=[{quote:"synthetic content",platform:"News",
      published_at:"2026-09-02T00:00:00Z",url:"https://example.invalid/post"}];
    const withQuote=await variant(quoted);
    const changed=structuredClone(output);
    changed.subjects[1]!.name="Different";
    const otherRoster=await variant(changed);
    const divergent=structuredClone(output);
    divergent.motives[0]!.listening_topics[0]!.mentions=9;
    const staleTopics=await variant(divergent);
    const matching=structuredClone(output);
    Object.assign(matching.topic_direction[0]!,{mentions:1,trigger:1,barrier:0,tension:0});
    const matchingTopics=await variant(matching);
    const beforeMerge=structuredClone(matching);
    beforeMerge.topic_direction.push({...beforeMerge.topic_direction[0]!,topic_key:"topic2"});
    beforeMerge.motives[0]!.listening_topics.push({key:"topic2",mentions:1});
    const frozen=await variant(beforeMerge);
    // Exercise country readers against a stale cache without changing the map.
    await client.query(`UPDATE signal_studio_roots SET attribute_country='CA'
        WHERE workspace_id=$1 AND root_id IN (SELECT root FROM labeled WHERE w=$1 AND n=1)`,[s.workspace]);
    const versionedStudy=await variant(output);
    const singleMarket=await variant(output);
    const baseline=await before();
    // Exercise the same schema, scope, projections and versioned packet as a tool call.
    const studio=new URL("../../../apps/studio/src/lib/",import.meta.url);
    const {evaluate,runStudyDataTool}=await import(new URL("study-data/run.ts",studio).href);
    const {references}=await import(new URL("study-data/refresh.ts",studio).href);
    const {resolvePointer}=await import(new URL("study-spec/ref.ts",studio).href);
    const actor={id:s.actor,userType:"noisia_internal",primaryRole:"analyst",status:"active",organizationId:null};
    const ctx={actor,database:pool,scope:{actorId:s.actor,workspaceId:s.workspace,brandId:s.brand,
      organizationId:s.organization,studyId:s.study},locale:"es-MX"};
    const enabled=process.env.NOISIA_STUDY_AGENT_ENABLED;
    process.env.NOISIA_STUDY_AGENT_ENABLED="true";
    t.after(()=>{if(enabled===undefined) delete process.env.NOISIA_STUDY_AGENT_ENABLED; else process.env.NOISIA_STUDY_AGENT_ENABLED=enabled;});
    const read=async(name:string,input:unknown)=>{
      const result=await evaluate(name,input,ctx);
      const {packet,entries}=result;
      assert.match(packet.ref,/^q_[a-f0-9]{12}$/);
      assert.equal(packet.base.period.from,"2026-09-01");
      assert.equal(entries.length,1);
      for(const key of forbiddenKeys) assert.ok(!JSON.stringify(packet).includes('"'+key+'":'),key);
      assert.doesNotMatch(JSON.stringify(packet),/topic1|[a-f0-9]{8}-[a-f0-9]{4}-|"_?time"/);
      if(name!=="menciones.muestra") for(const role of ["client","team"])
        assert.deepEqual(references(entries,role)[packet.ref],packet);
      return result;
    };
    const estudio="actual";
    await t.test("only a photo with the same scene key and digest can be reused",async()=>{
      const {savedPhoto,saveAsset}=await import("./style-assets");
      const photo={kind:"photo" as const,mime:"image/jpeg",file:Buffer.from("synthetic")};
      const scene="portada";
      const lookup=(hash:string)=>savedPhoto(client,ctx.scope,scene,hash);
      await saveAsset(client,ctx.scope,{...photo,metadata:{scene}});
      assert.equal(await lookup("a".repeat(64)),undefined);
      const saved=await saveAsset(client,ctx.scope,{...photo,metadata:{scene,sceneHash:"a".repeat(64)}});
      assert.equal(await lookup("a".repeat(64)),saved);
      assert.equal(await lookup("b".repeat(64)),undefined);
    });
    await t.test("a stale plan reservation after the box commit and a fresh caller both reuse the purchase",async()=>{
      const {billing}=await import("./style-usage");
      const {saveAsset,savedPhoto}=await import("./style-assets");
      const ledger=billing(pool,ctx.scope);
      const scene="shifted",originalHash="1".repeat(64),sceneHash="2".repeat(64);
      const call={kind:"image" as const,model:"synthetic",scene,reserve:1,cap:100};
      const ticket=await ledger.reserve({...call,version:{hash:originalHash,spec:{key:scene}}});
      await ledger.settle(ticket,0);
      const key=await saveAsset(client,ctx.scope,{kind:"photo",mime:"image/jpeg",file:Buffer.from("saved"),
        metadata:{scene,originalHash,sceneHash,baked:true}});
      for(const hash of [originalHash,sceneHash]){
        await assert.rejects(ledger.reserve({...call,version:{hash,spec:{key:scene}}}),/scene_busy/);
        assert.equal(await savedPhoto(client,ctx.scope,scene,hash),key);
      }
      assert.equal((await client.query("SELECT FROM study_style_calls WHERE study_id=$1 AND scene LIKE $2",[s.study,"%shifted%"])).rowCount,1);
    });
    await t.test("concurrent reservations share one purchase per scene, excluding reviews and pauses",async()=>{
      const {billing}=await import("./style-usage");
      const ledger=billing(pool,ctx.scope);
      const call={kind:"image" as const,model:"synthetic",scene:"portada",reserve:1,cap:100};
      await assert.rejects(ledger.reserve({...call,cap:0}),/cap/);
      await ledger.reserve({...call,kind:"review"});
      const attempts=await Promise.allSettled(Array.from({length:4},()=>ledger.reserve(call)));
      assert.equal(attempts.filter(a=>a.status==="fulfilled").length,1);
      for (const a of attempts) {
        if (a.status==="rejected") assert.match(a.reason.message,/scene_busy/);
        else await ledger.settle(a.value,0);
      }
      for(let i=0;i<2;i++) await ledger.settle(await ledger.reserve(call),0);
      await assert.rejects(ledger.reserve(call),/scene_limit/);
      await ledger.reserve({...call,scene:"mesa"});
      await billing(pool,{...ctx.scope,studyId:withQuote}).reserve(call);
    });
    const oldScene={key:"old",shape:"cover",finding:"Servicio ágil",people:1,face:"visible",
      emotion:"calma",camera:"perfil",light:"natural",setting:"inside",brief:"Una mujer elige su comida",
      place:"Restaurante",boxes:[[40,10,300,90]]};
    await t.test("a pre-hash photo is reused with zero calls even after exhausting its attempts",async t=>{
      const {saveAsset}=await import("./style-assets");
      const {revisionStore}=await import("./composition-revisions");
      const {billing}=await import("./style-usage");
      const {createStyleTools}=await import(new URL("study-style/tools.ts",studio).href);
      const {sceneHash}=await import(new URL("study-style/images.ts",studio).href);
      const {savedPhoto}=await import("./style-assets");
      const {coverage}=await import(new URL("study-style/photo-coverage.ts",studio).href);
      const savePlan=(base:number,scene:typeof oldScene)=>revisionStore(pool,s).save({base,key:"legacy-"+base,
        reason:"plan.proponer",origin:"turno",input:scene,document:{version:"study-agent-v1",edition:{markets:["MX"]},
          plan:{image_style:{count:1,scenes:[scene]}}}});
      await savePlan(0,oldScene);
      const ledger=billing(pool,ctx.scope);
      const oldCall={kind:"image" as const,model:"synthetic",scene:oldScene.key,reserve:1,cap:100};
      for(let i=0;i<3;i++) await ledger.settle(await ledger.reserve(oldCall),1);
      const photo=await saveAsset(client,ctx.scope,{kind:"photo",mime:"image/jpeg",file:Buffer.from("existing"),metadata:{scene:oldScene.key}});
      await savePlan(1,oldScene);
      const fetch=t.mock.method(globalThis,"fetch",async()=>{throw Error("offline");});
      const generate=createStyleTools(async()=>pool)["imagen.generar"];
      assert.equal((await coverage(pool,ctx.scope,[oldScene]))[oldScene.key].asset,photo);
      assert.equal(await generate({escena:oldScene.key},ctx.scope),photo);
      assert.equal(await generate({escena:oldScene.key},ctx.scope),photo);
      assert.equal(fetch.mock.callCount(),0);
      assert.equal((await coverage(pool,ctx.scope,[oldScene]))[oldScene.key].asset,photo);
      const stored=await client.query("SELECT metadata FROM study_style_assets WHERE study_id=$1 AND key=$2",[s.study,photo]);
      assert.equal(stored.rows[0].metadata.sceneHash,sceneHash(oldScene));
      const changed={...oldScene,boxes:[[41,10,300,90]]};
      const versioned=(spec:typeof oldScene)=>ledger.reserve({...oldCall,version:{hash:sceneHash(spec),spec}});
      await assert.rejects(versioned(oldScene),/scene_limit/);
      await saveAsset(client,ctx.scope,{kind:"photo",mime:"image/jpeg",file:Buffer.from("second"),metadata:{scene:oldScene.key}});
      await savePlan(2,changed);
      const current=async()=> (await coverage(pool,ctx.scope,[changed],true))[changed.key];
      assert.equal((await current()).asset,undefined);
      assert.equal((await current()).failed,true,"exhausted keys must offer a theme fallback after a card edit");
      await assert.rejects(versioned(changed),/scene_limit/);
      assert.equal(await savedPhoto(client,ctx.scope,oldScene.key,sceneHash(changed),changed),undefined);
      assert.equal((await client.query("SELECT count(*)::int n FROM study_style_calls WHERE study_id=$1 AND scene='old'",[s.study])).rows[0].n,3);
    });
    await t.test("scene attempts share a key across card edits and never reset the study ceiling",async()=>{
      const {billing}=await import("./style-usage");
      const {sceneHash}=await import(new URL("study-style/images.ts",studio).href);
      const ledger=billing(pool,{...ctx.scope,studyId:versionedStudy});
      const reserve=(i:number,edit=0)=>{
        const spec={...oldScene,key:"card"+i,brief:"Ficha de fotografía "+edit};
        const call={kind:"image" as const,model:"synthetic",scene:spec.key,reserve:1,cap:100,
          version:{hash:sceneHash(spec),spec}};
        return ledger.reserve(call);
      };
      for(let i=0;i<5;i++){
        const attempts=await Promise.allSettled(Array.from({length:4},(_,edit)=>reserve(i,edit)));
        assert.equal(attempts.filter(a=>a.status==="fulfilled").length,1);
        for(const a of attempts) if(a.status==="fulfilled") await ledger.settle(a.value,0);
        for(let edit=1;edit<=2;edit++) await ledger.settle(await reserve(i,edit),0);
        await assert.rejects(reserve(i),/scene_limit/);
      }
      await assert.rejects(reserve(5),/^Error: limit$/);
    });
    await t.test("a paid version awaiting archive reconciliation cannot be bought again",async()=>{
      const {billing}=await import("./style-usage");
      const ledger=billing(pool,ctx.scope);
      const call={kind:"image" as const,model:"synthetic",scene:"unarchived",reserve:1,cap:100,version:{hash:"abc",spec:oldScene}};
      await ledger.settle(await ledger.reserve(call),1);
      await assert.rejects(ledger.reserve(call),/archive_failed/);
    });
    await t.test("a receiptless recovery matches only its paid scene version",async()=>{
      const {billing}=await import("./style-usage");
      const {archivePhoto}=await import("./style-assets");
      const ledger=billing(pool,ctx.scope);
      const call={kind:"image" as const,model:"synthetic",scene:"restored",reserve:1,cap:100,version:{hash:"abc",spec:oldScene}};
      await ledger.settle(await ledger.reserve(call),1);
      const recovered=(sceneHash:string)=>archivePhoto(pool,ctx.scope,Buffer.from("png"),
        {scene:call.scene,sceneHash,reason:"review_rejected"});
      await recovered("other");
      await assert.rejects(ledger.reserve(call),/archive_failed/);
      const key=await recovered("abc");
      await assert.rejects(ledger.reserve(call),/scene_busy/);
      await ledger.settle(await ledger.reserve({...call,rejectedCandidate:key}),0);
    });
    await t.test("only the review owner can release a paid candidate",async()=>{
      const {archivePhoto,claimPhotoReview,releasePhotoReview,photoCandidate}=await import("./style-assets");
      const {styleTransaction}=await import("./style-layers");
      const key=await archivePhoto(pool,ctx.scope,Buffer.from("review"),{scene:"resume",reason:"bake_failed"});
      const claim=(token:string)=>styleTransaction(pool,ctx.scope,db=>claimPhotoReview(db,ctx.scope,key,"resume",token));
      const results=await Promise.all([claim("one"),claim("two")]);
      assert.equal(results.filter(Boolean).length,1);
      await styleTransaction(pool,ctx.scope,db=>releasePhotoReview(db,ctx.scope,key,"wrong"));
      assert.equal(await claim("three"),false);
      await assert.rejects(styleTransaction(pool,ctx.scope,db=>photoCandidate(db,ctx.scope,key)),/theme_changed/);
      await styleTransaction(pool,ctx.scope,db=>releasePhotoReview(db,ctx.scope,key,results[0]?"one":"two"));
      assert.equal(await claim("three"),true);
    });
    await t.test("a late reservation sees the paid candidate even after settlement",async()=>{
      const {billing}=await import("./style-usage");
      const {archivePhoto}=await import("./style-assets");
      const ledger=billing(pool,ctx.scope);
      const call={kind:"image" as const,model:"synthetic",scene:"late",reserve:1,cap:100,version:{hash:"abc",spec:oldScene}};
      const receipt=await ledger.reserve(call);
      await archivePhoto(pool,ctx.scope,Buffer.from("png"),{scene:"late",receipt,reason:"pending"},receipt);
      await ledger.settle(receipt,1);
      await assert.rejects(ledger.reserve(call),/scene_busy/);
    });
    await t.test("text search defaults to the full study period and preserves explicit dates and samples",async()=>{
      const input={texto:"synthetic",orden:"fecha",limite:3};
      const recent=await evaluate("menciones.buscar",input,ctx);
      const periodo={from:"2026-09-01",to:"2026-11-30"};
      assert.deepEqual(recent.packet.base.period,periodo);
      assert.deepEqual(recent.entries[0].params.input.periodo,recent.packet.base.period);
      const lastMonth={...periodo,from:"2026-11-01"};
      assert.deepEqual((await evaluate("menciones.buscar",{...input,periodo:lastMonth},ctx)).packet.base.period,lastMonth);
      assert.deepEqual((await evaluate("menciones.muestra",{estrato:"pais",n:3},ctx)).packet.base.period,periodo);
    });
    await t.test("C7 short literal voices come from scoped originals beyond the preselected verbatims",async()=>{
      const input={estudio,motivo:"m01",n:12,cortas:true};
      const {packet,entries}=await evaluate("citas.candidatas",input,ctx);
      assert.ok(packet.items.length>0);
      assert.equal(entries.length,packet.items.length+1);
      for(const row of packet.items){
        assert.ok(row.verified && row.text.length<=260);
        assert.ok(row.date>="2026-09-01" && row.date<="2026-11-30");
        const internal=entries.find((e:Entry)=>e.ref_id===row.id)!.internal as Record<string,{root:string}>;
        const original=(await client.query("SELECT m.text_clean,l.n FROM mentions m JOIN labeled l ON l.root=m.id WHERE m.workspace_id=$1 AND m.id=$2",[s.workspace,internal[row.id]!.root])).rows[0];
        assert.equal(original.text_clean,row.text);
        assert.ok(original.n<=12 && original.n!==7);
      }
      const mexican=await evaluate("citas.candidatas",{...input,pais:"MX"},ctx);
      assert.ok(mexican.packet.items.length && mexican.packet.items.every((q:{country:string})=>q.country==="MX"));
      assert.deepEqual((await evaluate("citas.candidatas",{...input,pais:"AR"},ctx)).packet.items,[]);
      await assert.rejects(evaluate("citas.candidatas",{...input,periodo:{from:"2026-08-01",to:"2026-11-30"}},ctx));
      await assert.rejects(evaluate("citas.candidatas",input,{...ctx,scope:{...ctx.scope,brandId:randomUUID()}}));
    });
    await t.test("V2 single study market includes untagged short originals with a redundant country",async()=>{
      const id=singleMarket;
      await client.query("UPDATE signal_studies SET cut=cut||$2::jsonb WHERE id=$1",[id,JSON.stringify({market:{countries:["MX"],mode:"label"}})]);
      const original=await client.query("SELECT country,country_source FROM signal_mass_labeling_root_attributes WHERE root_id IN (SELECT root FROM labeled WHERE w=$1 AND n=1)",[s.workspace]);
      const input={estudio,motivo:"m01",n:12,cortas:true};
      const context={...ctx,scope:{...ctx.scope,studyId:id}};
      const setCountry=(code:string|null,source:string|null)=>client.query("UPDATE signal_mass_labeling_root_attributes SET country=$2,country_source=$3 WHERE root_id IN (SELECT root FROM labeled WHERE w=$1 AND n=1)",[s.workspace,code,source]);
      try{
        await setCountry(null,null);
        await refreshMap();
        const all=await evaluate("citas.candidatas",input,context);
        const mx=await evaluate("citas.candidatas",{...input,pais:"MX"},context);
        assert.ok(all.packet.items.some((q:{country?:string})=>!q.country));
        assert.deepEqual(mx.packet.items.map((q:{text:string})=>q.text),all.packet.items.map((q:{text:string})=>q.text));
        assert.equal(mx.packet.base.filters?.country,undefined);
      }finally{await setCountry(original.rows[0].country,original.rows[0].country_source);await refreshMap();}
    });
    await t.test("citas.candidatas flags a filtered-out verified original, never an unverified quote",async()=>{
      const input={estudio,motivo:"m01",n:5};
      const context={...ctx,scope:{...ctx.scope,studyId:withQuote}};
      const plain=await evaluate("citas.candidatas",input,context);
      assert.equal(plain.packet.items.length,1);
      assert.equal(plain.packet.items[0].verified,true);
      assert.equal(plain.packet.items[0].country,"MX");
      assert.equal(plain.packet.items[0].direction,"up");
      assert.equal(plain.packet.vacio_por_filtro,undefined);
      for(const filter of [{pais:"AR"},{direccion:"down"},{pais:"US",direccion:"tension"}]) {
        const {packet,entries}=await evaluate("citas.candidatas",{...input,...filter},context);
        assert.deepEqual(packet.items,[]);
        assert.equal(packet.vacio_por_filtro,true);
        assert.equal(entries.length,1);
        assert.doesNotMatch(JSON.stringify(packet),/synthetic content|example.invalid/);
      }
      const missing=await evaluate("citas.candidatas",{...input,pais:"AR"},ctx);
      assert.deepEqual(missing.packet.items,[]);
      assert.equal(missing.packet.vacio_por_filtro,undefined);
    });
    await t.test("a different competitor list keeps totals, reconstructed months and non-brand readers usable",async()=>{
      const context={...ctx,scope:{...ctx.scope,studyId:otherRoster}};
      const call=async(name:string,params:object={estudio})=>(await evaluate(name,params,context)).packet;
      assert.equal((await call("estudio.motivos")).rows[0].mentions,11);
      const monthly=await call("estudio.motivo_por_mes");
      assert.deepEqual(monthly.rows.map((r:{mentions:number})=>r.mentions),[11,0,0]);
      assert.equal((await call("estudio.motivo_por_red")).rows[0].mentions,3);
      assert.equal((await call("topicos.direccion",{})).rows[0].mentions,21);
      const cross=await call("estudio.cruce",{estudio,dimensiones:["mes","motivo"],medida:"mentions"});
      assert.equal(cross.rows[0].mentions,11);
      await assert.rejects(runStudyDataTool("estudio.motivo_por_marca",{estudio,marcas:["cliente","s02"]},context),
        {code:"filtro_no_disponible"});
    });
    await t.test("estudio.motivo_por_marca reads named competitors separately from the client",async()=>{
      const {packet:p}=await read("estudio.motivo_por_marca",{estudio,marcas:["cliente","East","s03"]});
      assert.equal(p.rows.length,3);
      assert.equal(resolvePointer(p.ref+".saldo[motivo=m01,marca=cliente]",p),1);
      assert.equal(resolvePointer(p.ref+".tension[motivo=m01,marca=s02]",p),6);
      assert.equal(resolvePointer(p.ref+".down[motivo=m01,marca=s03]",p),6);
      await assert.rejects(evaluate("estudio.motivo_por_marca",{estudio,marcas:["unknown"]},ctx),/filtro_no_disponible/);
    });
    await t.test("topicos.direccion uses the complete topic tally and the directory key",async()=>{
      const {packet:p}=await read("topicos.direccion",{});
      const key=p.rows[0].topico.k;
      assert.match(key,/^t[0-9]+$/);
      assert.equal(resolvePointer(p.ref+".saldo[topico="+key+"]",p),-1);
      assert.equal(p.rows[0].tension,6);
      assert.deepEqual((await read("topicos.direccion",{topico:key})).packet.rows,p.rows);
      await assert.rejects(evaluate("topicos.direccion",{topico:"t9999"},ctx),/filtro_no_disponible/);
    });
    await t.test("estudio.cruce groups eligible roots only with pinned membership and direction",async()=>{
      const cross=(a:string,b:string,medida="mentions")=>read("estudio.cruce",{estudio,dimensiones:[a,b],medida});
      const {packet:p}=await cross("motivo","red");
      assert.equal(p.rows.length,4);
      assert.equal(resolvePointer(p.ref+".mentions[motivo=m01,red=web]",p),null);
      const month=(await cross("mes","motivo","saldo")).packet;
      assert.equal(resolvePointer(month.ref+".saldo[motivo=m01,mes=2026-09]",month),1);
      const matrix=(await cross("motivo","marca","tension")).packet;
      assert.equal(resolvePointer(matrix.ref+".tension[motivo=m01,marca=s02]",matrix),6);
      assert.equal(matrix.rows.length,3);
      const network=(await cross("red","motivo","saldo")).packet;
      assert.equal(network.rows.find((r:{red:{k:string}})=>r.red.k==="web").saldo,null);
      const topics=(await cross("topico","motivo","up")).packet;
      assert.ok(topics.rows.length>0);
      for(const row of topics.rows) assert.match(row.topico.k,/^t[0-9]+$/);
      const directed=(await cross("direccion","marca")).packet;
      assert.equal(resolvePointer(directed.ref+".mentions[direccion=tension,marca=s02]",directed),6);
    });
    await t.test("every cross measure hides a small cell before the packet is saved",async()=>{
      for(const medida of ["up","down","tension","mentions","saldo"]) {
        const {packet}=await read("estudio.cruce",{estudio,dimensiones:["motivo","red"],medida});
        assert.ok(packet.rows.every((r:Record<string,unknown>)=>r[medida]===null),medida);
      }
    });
    await t.test("the country axis uses the same map country as mention search when the roots cache differs",async()=>{
      const hits=await readMentions(pool,s,{periodo:{from:"2026-09-01",to:"2026-11-30"},motive:"time",limite:50,orden:"fecha"});
      const countries=[...new Set(hits.items.map(hit=>hit.country))].sort();
      assert.deepEqual(countries,["MX","US"]);
      const {packet}=await read("estudio.cruce",{estudio,dimensiones:["motivo","pais"],medida:"mentions"});
      assert.deepEqual(packet.rows.map((r:{pais:{l:string}})=>r.pais.l).sort(),countries);
    });
    await t.test("a topic cross rejects changed per-topic counts without summing overlapping memberships",async()=>{
      for(const dimensiones of [["motivo","topico"],["topico","motivo"]]) {
        const input={estudio,dimensiones,medida:"mentions"};
        assert.ok((await read("estudio.cruce",input)).packet.rows.length>1);
        await assert.rejects(evaluate("estudio.cruce",input,{...ctx,scope:{...ctx.scope,studyId:staleTopics}}),/filtro_no_disponible/);
      }
      // The fixture's saved topic direction is deliberately higher than its current memberships.
      for(const dimensiones of [["topico","pais"],["mes","topico"]]) {
        const input={estudio,dimensiones,medida:"up"};
        const current=await evaluate("estudio.cruce",input,{...ctx,scope:{...ctx.scope,studyId:matchingTopics}});
        assert.ok(current.packet.rows.length>1);
        await assert.rejects(evaluate("estudio.cruce",input,ctx),/filtro_no_disponible/);
      }
    });
    await t.test("menciones.muestra balances eligible strata deterministically and stays with the team",async()=>{
      const request={estrato:"red",n:8};
      const {packet,entries}=await read("menciones.muestra",request);
      assert.equal(packet.items.length,8);
      const counts=new Map<string,number>();
      for(const item of packet.items) counts.set(item.network,(counts.get(item.network) ?? 0)+1);
      assert.deepEqual([...counts.values()],[2,2,2,2]);
      assert.deepEqual((await read("menciones.muestra",request)).packet,packet);
      assert.deepEqual(references(entries,"client"),{});
      const directed=(await read("menciones.muestra",{estrato:"direccion",n:2})).packet;
      assert.deepEqual(directed.items.map((m:{tags:{direction:string}})=>m.tags.direction).sort(),["down","up"]);
      for(const estrato of ["pais","idioma","foco"]) {
        const sample=(await read("menciones.muestra",{estrato,n:60})).packet;
        assert.equal(sample.items.length,60);
        assert.equal(new Set(sample.items.map((m:{id:string})=>m.id)).size,60);
      }
      await assert.rejects(evaluate("menciones.muestra",request,{...ctx,actor:{...actor,userType:"client"}}),/acceso_denegado/);
      const filtered=(await read("menciones.muestra",{estrato:"mes",n:60,pais:"MX",red:"News"})).packet;
      assert.ok(filtered.items.length>0 && filtered.items.length<=60);
      for (const item of filtered.items) assert.ok(item.network==="News" && item.country==="MX");
    });
    const periodo={from:"2026-09-01",to:"2026-09-03"};
    const readSignal=async(name:string,p:Record<string,unknown>)=>{
      const {packet,entries}=await evaluate(name,{periodo,...p},ctx);
      assert.match(packet.ref,/^q_[a-f0-9]{12}$/);
      assert.deepEqual(packet.base.period,p.periodo ?? periodo);
      assert.doesNotMatch(JSON.stringify(packet),/[a-f0-9]{8}-[a-f0-9]{4}-|provider_record|example.invalid\/post/);
      for (const key of forbiddenKeys) assert.ok(!JSON.stringify(packet).includes('"'+key+'":'),key);
      assert.deepEqual(references(entries,"team")[packet.ref],packet);
      if(p.agrupar_por==="consulta") assert.ok(!references(entries,"client")[packet.ref]);
      else if(name==="engagement.resumen") {
        // No network in this nine-post fixture independently reaches five.
        const visible=references(entries,"client")[packet.ref];
        assert.deepEqual(visible.engagement_networks,[]);
        assert.deepEqual(visible.base.sources,[]);
      } else assert.deepEqual(references(entries,"client")[packet.ref],packet);
      return packet;
    };
    await t.test("resenas.buscar limits visible reviews and hides a small monthly average",async()=>{
      const reviews=(p:Record<string,unknown>)=>readSignal("resenas.buscar",p);
      const p={app_o_lugar:"plaza norte",tienda:"SHOP.EXAMPLE.INVALID",texto:"SyNtHeTiC"};
      const list=await reviews({...p,estrellas:5});
      assert.equal(list.base.label,"resenas");
      assert.equal(list.rows.length,1);
      assert.match(list.rows[0].texto.l,/synthetic content/);
      assert.equal(list.rows[0].fecha.l,"2026-09-01");
      assert.equal(list.rows[0].estrellas,5);
      const first=await reviews({...p,limite:1});
      assert.ok(first.cursor);
      const second=await reviews({...p,limite:1,cursor:first.cursor});
      assert.equal(first.rows[0].estrellas,2);
      assert.deepEqual(second.rows,list.rows);
      assert.equal(second.cursor,undefined);
      await assert.rejects(reviews({...p,limite:1,cursor:first.cursor,estrellas:2}),/filtro_no_disponible/);
      await assert.rejects(reviews({...p,vista:"mes",limite:1}),/filtro_no_disponible/);
      const monthly=await reviews({...p,vista:"mes"});
      assert.deepEqual(monthly.rows,[{mes:{k:"2026-09",l:"2026-09"},mentions:2,estrellas:null}]);
      for (const filter of [{texto:"%"},{app_o_lugar:"Sur"},{tienda:"otro"},{estrellas:4},{pais:"US"},{voz:"media"}])
        assert.deepEqual((await reviews({...p,...filter})).rows,[]);
    });
    await t.test("only rated reviews count toward the five-rating floor for a monthly average",async()=>{
      const month=async(to:string)=>(await readSignal("resenas.buscar",{app_o_lugar:"Plaza Sur",vista:"mes",
        periodo:{from:periodo.from,to}})).rows[0];
      const four=await month("2026-09-08");
      assert.equal(four.mentions,5);
      assert.equal(four.estrellas,null);
      const five=await month("2026-09-09");
      assert.equal(five.mentions,6);
      assert.equal(five.estrellas,4.2);
    });
    await t.test("engagement suppresses one to four reporting posts for every group before saving",async()=>{
      for(const agrupar_por of ["mes","red","consulta"]) {
        const summary=await readSignal("engagement.resumen",{agrupar_por,idioma:"fr"});
        assert.deepEqual(summary.engagement_networks,["Forum","News","Other"]);
        assert.ok(summary.rows.length);
        for(const row of summary.rows) {
          assert.equal(row.interacciones,null);
          assert.equal(row.vistas,null);
        }
      }
      const month=async(to:string)=>(await readSignal("engagement.resumen",{agrupar_por:"mes",idioma:"it",
        periodo:{from:periodo.from,to}})).rows[0];
      assert.deepEqual(await month("2026-09-07"),{mes:{k:"2026-09",l:"2026-09"},interacciones:null,vistas:null});
      assert.deepEqual(await month("2026-09-08"),{mes:{k:"2026-09",l:"2026-09"},interacciones:10,vistas:null});
    });
    await t.test("signal filters and corpus groups use the mention map instead of the stale CA root",async()=>{
      // Root 1 is CA in the studio cache but MX in the current map.
      const f={periodo,idioma:"fr",pais:"MX"};
      const hits=await readMentions(pool,s,{...f,orden:"fecha",limite:50});
      assert.equal(hits.items.length,3);
      const monthly=await readSignals(pool,s,f,"mes","engagement");
      assert.equal(monthly[0]?.interactions,7);
      assert.equal(monthly[0]?.views,7);
      const byQuery=await readSignals(pool,s,f,"consulta","engagement");
      assert.deepEqual(byQuery.map(row=>row.interactions).sort(),[3,4]);
      assert.deepEqual((await readSignal("engagement.resumen",{agrupar_por:"red",pais:"CA",idioma:"fr"})).rows,[]);
      assert.equal((await readSignal("sentimiento.resumen",{agrupar_por:"mes",pais:"MX"})).rows[0].positivas,1);
      assert.equal((await readSignal("resenas.buscar",{pais:"MX"})).rows.length,2);
      assert.equal((await readCorpus(pool,s,f,"nada"))[0]?.mentions,hits.items.length);
      assert.deepEqual((await readCorpus(pool,s,{periodo,idioma:"fr"},"pais")).map(row=>row.key),["MX"]);
    });
    await t.test("sentimiento.resumen only counts imported polarity, including neutral boundaries",async()=>{
      const summary=(agrupar_por:string)=>readSignal("sentimiento.resumen",{agrupar_por});
      assert.deepEqual((await summary("mes")).rows,
        [{mes:{k:"2026-09",l:"2026-09"},positivas:1,neutras:1,negativas:1}]);
      assert.equal((await summary("red")).rows.length,3);
      assert.deepEqual((await summary("consulta")).rows,[
        {consulta:{k:"c01",l:"Consulta 1"},positivas:1,neutras:0,negativas:1},
        {consulta:{k:"c02",l:"Sin consulta"},positivas:0,neutras:1,negativas:0}
      ]);
      assert.deepEqual((await readSignal("sentimiento.resumen",{agrupar_por:"mes",periodo:{from:"2026-09-04",to:"2026-09-06"}})).rows,[]);
    });
    await t.test("all sentiment columns use mentions and legacy unitless snapshots still suppress small counts",async()=>{
      const {packet,entries}=await evaluate("sentimiento.resumen",{periodo,agrupar_por:"mes"},ctx);
      const units=(data:typeof packet)=>data.columns.slice(1).map((col:{unit?:string})=>col.unit);
      assert.deepEqual(units(packet),["mentions","mentions","mentions"]);
      const legacy=structuredClone(entries);
      for(const col of legacy[0].snapshot.columns) delete col.unit;
      const {resolveDocument}=await import(new URL("study-data/resolve.ts",studio).href);
      const {syntheticDocument,syntheticResolvedPage}=await import(new URL("study-spec/fixtures.ts",studio).href);
      const doc=structuredClone(syntheticDocument);
      doc.page.slides=[doc.page.slides[1]];
      doc.findings.claims=[];doc.plan.chapters=[];delete doc.stories;delete doc.story_list;
      for(const rows of [entries,legacy]) for(const role of ["client","team"]) {
        const refs=references(rows,role);
        assert.deepEqual(units(refs[packet.ref]),["mentions","mentions","mentions"]);
        for(const field of ["positivas","neutras","negativas"]) {
          doc.page.slides[0].blocks[0].data={total:packet.ref+"."+field+"[mes=2026-09]"};
          assert.throws(()=>resolveDocument(doc,refs,{role,locale:"es-MX",theme:syntheticResolvedPage.theme}),/celda_menor_5/);
        }
      }
    });
    await t.test("one million roots reuse the period only within a valid session",async t=>{
      await client.query("BEGIN");
      try {
        const info={...await authorizeStudyScope(client,s),start:null,end:null};
        assert.ok(info.mapVersion);
        // Only the two relations in the aggregate are temporary. Keep authorization,
        // rights and the map projection on the migrated fixture.
        // The CI database normally resolves public before pg_temp.
        await client.query("SET LOCAL search_path = pg_temp, public, extensions");
        await client.query("SET LOCAL work_mem='128MB'");
        await client.query(`CREATE TEMP TABLE signal_studio_roots ON COMMIT DROP AS
          SELECT $1::uuid workspace_id,gen_random_uuid() root_id,true metrics,true llm,
            timestamptz '2026-09-01 12:00:00Z' + (n%90)*interval '1 day' published_at
          FROM generate_series(1,1000000) n`,[s.workspace]);
        await client.query(`CREATE TEMP TABLE signal_mass_labeling_items ON COMMIT DROP AS
          SELECT workspace_id,root_id,$1::uuid map_id FROM signal_studio_roots`,[info.map]);
        await client.query("ANALYZE signal_studio_roots");
        await client.query("ANALYZE signal_mass_labeling_items");
        assert.equal((await client.query("SELECT count(*)::int n FROM signal_studio_roots")).rows[0].n,1000000);
        assert.equal((await client.query("SELECT count(*)::int n FROM signal_mass_labeling_items")).rows[0].n,1000000);
        let scans=0;
        const db=new Proxy(client,{get(target,key){
          if(key!=="query") return Reflect.get(target,key);
          return (sql:string,params:unknown[])=>{
            if(sql.includes("bool_and(coalesce(r.metrics")) scans++;
            return target.query(sql,params);
          };
        }});
        const measure=async(session?:{scope:object;database:Pool})=>{
          const start=performance.now();
          const period=await studyPeriod(db,s,info,session);
          assert.deepEqual(period,{from:"2026-09-01",to:"2026-11-29"});
          return (performance.now()-start).toFixed(2);
        };
        const before=[await measure(),await measure()];
        assert.equal(scans,2);
        scans=0;
        const session={scope:{},database:pool};
        const after=[await measure(session),await measure(session)];
        assert.equal(scans,1);
        t.diagnostic(`STUDY_PERIOD_1M ms before=[${before}] after=[${after}] scans=2->1`);
      } finally { await client.query("ROLLBACK"); }
    });
    const result=await readStudy(pool,s);
    assert.equal(result.motives[0]?.mentions,11);
    for (const key of forbiddenKeys) assert.ok(!JSON.stringify(result).includes('"'+key+'":'));
    const filters={periodo:{from:"2026-09-01",to:"2026-11-30"},pais:"MX",foco:"trata" as const};
    assert.ok((await readCorpus(pool,s,{...filters,voz:"individual"},"nada"))[0]!.mentions>0);
    assert.ok((await readCorpus(pool,s,filters,"consulta")).length>0);
    assert.equal((await readCorpus(pool,s,{...filters,voz:"media"},"nada"))[0]!.mentions,0);
    const page=await readMentions(pool,s,{...filters,limite:50,orden:"fecha"});
    assert.ok(page.items.length>0);
    // An engagement search must not also rank the text by relevance for
    // each of the two scope checks. Count actual statements on PostgreSQL.
    let searches=0,bodyScans=0,bounded=false;
    const counted={async connect(){
      const db=await pool.connect();
      return new Proxy(db,{get(target,key){
        if (key!=="query") return Reflect.get(target,key);
        return async (sql:string,params?:unknown[])=>{
          if (params?.includes("synthetic")) {
            searches++;
            bounded ||= sql.includes("FROM front");
            // Exclude the native population checks. Only the lexical reader
            // aliases the body as m (PostgreSQL may suffix it when inlining).
            const plan=await target.query("EXPLAIN "+sql,params);
            bodyScans=plan.rows.filter(row=>/ on mentions m(?:_\d+)?\s/.test(row["QUERY PLAN"])).length;
          }
          return target.query(sql,params);
        };
      }});
    }};
    const query={periodo:{from:"2026-01-01",to:"2026-12-31"},texto:"synthetic",orden:"engagement" as const,limite:10};
    const matches=await readMentions(counted,s,query);
    assert.equal(matches.items.length,10);
    assert.ok(matches.items.every((m,i)=>m.text.includes(query.texto) &&
      (!i || (matches.items[i-1]!.interactions ?? -1)>=(m.interactions ?? -1))));
    await t.test("text is applied once without materializing all workspace hits",()=>{
      assert.equal(searches,1,"apply text once before the engagement sort");
      assert.equal(bodyScans,1,"read the matching body once");
      assert.ok(bounded,"look up a bounded set of visible roots first");
    });
    await t.test("ranked searches keep ties, page beyond the first candidates and respect date order",async()=>{
      const collect=async(texto?:string)=>{
        const rows=[];
        let cursor:string|undefined;
        do {
          const result=await readMentions(pool,s,{...query,limite:50,texto,cursor});
          rows.push(...result.items);
          cursor=result.cursor;
        } while (cursor && rows.length<250);
        assert.equal(cursor,undefined);
        return rows;
      };
      const expected=(await collect()).filter(row=>row.text.includes(query.texto));
      assert.ok(expected.length>128);
      const second=await readMentions(pool,s,{...query,cursor:matches.cursor});
      assert.deepEqual([...matches.items,...second.items],expected.slice(0,20));
      assert.deepEqual(await collect(query.texto),expected);
      bounded=false;
      const byDate={...query,orden:"fecha" as const};
      const recent=await readMentions(counted,s,byDate);
      assert.ok(bounded,"bound the visible date order before loading bodies");
      assert.deepEqual(recent.items,(await readMentions(pool,s,{...byDate,texto:undefined})).items);
    });
    await assert.rejects(readMentions(pool,s,{...query,cursor:matches.cursor,texto:"rostizado"}),/filtro_no_disponible/);
    assert.deepEqual((await readMentions(pool,s,{...query,texto:"rostizado"})).items,[]);
    await t.test("boolean and quoted searches stay within the visible period and keep stratified samples stable",async()=>{
      const sample={estrato:"pais",n:8,periodo:filters.periodo};
      const previous=(await evaluate("menciones.muestra",sample,ctx)).packet;
      const january={from:"2026-01-01",to:"2026-01-31"};
      const search=async(texto:string,periodo=query.periodo)=>
        (await evaluate("menciones.buscar",{...query,texto,periodo},ctx)).packet.items;
      assert.equal((await search("synthetic OR rostizado")).length,10);
      assert.deepEqual(await search("synthetic -content"),[]);
      assert.equal((await search('"synthetic content"')).length,10);
      assert.deepEqual(await search('"synthetic synthetic"'),[]);
      assert.deepEqual(await search('"synthetic content"',january),[]);
      const day={from:"2026-09-01",to:"2026-09-01"};
      const subset=await search('"synthetic content"',day);
      assert.ok(subset.length>0 && subset.length<10);
      for(const item of subset) assert.equal(item.date,day.from);
      assert.deepEqual((await evaluate("menciones.muestra",sample,ctx)).packet,previous);
      assert.deepEqual([...new Set(previous.items.map((m:{country:string})=>m.country))].sort(),["MX","US"]);
    });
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
    await t.test("sweep resumes a real chapter with the same five authorized data tools",async t=>{
      const {ledger}=await import("./composition-units");
      const {sweepStudyUnits}=await import(new URL("study-agent/recovery.ts",studio).href);
      const {runTool}=await import(new URL("study-agent/compose.ts",studio).href);
      for(const flag of ["NOISIA_AGENT_ENABLED","NOISIA_AGENT_STUDIES_ENABLED"]){
        const prev=process.env[flag];
        process.env[flag]="true";
        t.after(()=>{if(prev===undefined)delete process.env[flag];else process.env[flag]=prev});
      }
      const study=await variant(output);
      const book=ledger(pool,{...s,study});
      const options={thread:digest(study),version:4,mode:"tools" as const,language:"es-MX" as const,
        limits:{cap:20000,turn:10000},next:()=>({name:"capitulo-c2",eta:480,instruction:"synthetic"})};
      const one=await book.claim({...options,request:"start"});
      assert.ok(one);
      const calls=[
        ["estudio.motivos",{estudio}],["estudio.cruce",{estudio,dimensiones:["mes","motivo"],medida:"mentions"}],
        ["menciones.buscar",{texto:"synthetic",orden:"fecha",limite:3}],["topicos.direccion",{}],["estudio.motivo_por_capa",{estudio}],
      ] as const;
      const request={...ctx,actor:{...actor,primaryRole:"noisia_admin"},scope:{...ctx.scope,studyId:study}};
      const expected=await Promise.all(calls.map(([name,input])=>runTool(request,name,input,digest(name))));
      await book.finish(one,"done",1000,undefined,["unidad_incompleta"]);
      await client.query("UPDATE study_agent_units SET finished_at=now()-interval '3 minutes' WHERE key=$1",[one.key]);
      const received:unknown[]=[];
      try{
        // A later classification write dirties the projection via the real trigger.
        await client.query("UPDATE signal_mass_labeling_root_attributes SET country=country WHERE workspace_id=$1",[s.workspace]);
        assert.deepEqual(await runTool(request,"estudio.motivos",{estudio},digest(study)),expected[0]);
        const {prepareRecoveryMap}=await import("./composition-map");
        await assert.rejects(prepareRecoveryMap(pool,{...s,study,brand:randomUUID()}),/acceso_denegado/);
        await assert.rejects(prepareRecoveryMap(pool,{...s,study,team:false}),/acceso_denegado/);
        await sweepStudyUnits(pool,async (_db:Pool,resumed:typeof ctx,start:object)=>{
          if(resumed.scope.studyId!==study)return;
          const two=await book.claim({...options,request:"wake",...start});
          if(two?.attempt!==2)return;
          for(const [name,input] of calls){
            const turn=digest([two.key,name]);
            received.push(await runTool({...resumed,turn},name,input,"unit:"+turn).catch((e:Error & {code?:string})=>e.code));
          }
          await book.finish(two,"done",1000);
        });
        assert.deepEqual(received.map(r=>typeof r==="string"?r:"ok"),calls.map(()=>"ok"));
        assert.deepEqual(received,expected);
        const rows=await book.state();
        assert.equal(rows.length,2);
        // A late denial from the first lease cannot stop a newer attempt.
        await book.denyRecovery(one);
        assert.equal((await book.state()).at(-1)?.status,"done");
        const two=rows.at(-1)!;
        await client.query("UPDATE study_agent_units SET finished_at=now()-interval '3 minutes' WHERE key=$1",[two.key]);
        let denials=0;
        for(let n=0;n<2;n++)await sweepStudyUnits(pool,async (_db:Pool,resumed:typeof ctx)=>{
          if(resumed.scope.studyId!==study)return;
          denials++;
          await runTool({...resumed,actor:{...resumed.actor,status:"suspended"}},"estudio.motivos",{estudio},digest(study));
        });
        const stopped=(await book.state()).at(-1)!;
        assert.equal(denials,1);
        assert.equal(stopped.status,"failed");
        assert.ok(stopped.pending?.includes("acceso_denegado"));
        assert.equal(stopped.actual,two.actual);
        await assert.rejects(runTool({...request,actor:{...actor,status:"suspended"}},"estudio.motivos",
          {estudio},digest(study)),/acceso_denegado/);
      }finally{await refreshMap()}
    });
    await t.test("a new load between chapters preserves the study cut",async t=>{
      const {mapExtension}=await import("./map-extension.fixture");
      const {ledger}=await import("./composition-units");
      const {sweepStudyUnits}=await import(new URL("study-agent/recovery.ts",studio).href);
      const {runTool}=await import(new URL("study-agent/compose.ts",studio).href);
      for(const flag of ["NOISIA_AGENT_ENABLED","NOISIA_AGENT_STUDIES_ENABLED"]){
        const prev=process.env[flag];
        process.env[flag]="true";
        t.after(()=>{if(prev===undefined)delete process.env[flag];else process.env[flag]=prev});
      }
      const maps=await mapExtension(client,s.workspace,refreshMap);
      t.after(async()=>{
        await client.query(`UPDATE signal_mass_labeling_root_attributes SET category_focus='about' WHERE map_id=$1
          AND root_id=(SELECT root FROM labeled WHERE w=$2 AND n=1)`,[maps.b,s.workspace]);
        await maps.extend();
      });
      const study=await variant(output,maps.a);
      const {publishFixture}=await import("./publication.fixture");
      const {studyPublication}=await import("../study-publication");
      const {readStudyDraft}=await import("../study-revisions");
      const reader={...s,team:false,actor:randomUUID()};
      const email=reader.actor+"@example.invalid";
      await client.query(`INSERT INTO users(id,email,user_type,primary_role,organization_id,status)
        VALUES($1,$2,'client','client_viewer',$3,'active')`,[reader.actor,email,s.organization]);
      await client.query(`INSERT INTO user_brand_access(user_id,brand_id,access_level,granted_by_user_id)
        VALUES($1,$2,'read',$3)`,[reader.actor,s.brand,s.actor]);
      const published=await variant(quoted,maps.a);
      const {token}=await publishFixture(pool,s,email,published,0);
      const open=()=>studyPublication(pool,reader,{op:"read",token,includeStories:true});
      const saved=await open();
      assert.ok(saved?.kind==="reader");
      const engagement=randomUUID(),legacy=randomUUID();
      await client.query(`INSERT INTO brand_engagements(id,brand_id,kind,title,created_by_user_id)
        VALUES($1,$2,'brand_study','Synthetic engagement',$3)`,[engagement,s.brand,s.actor]);
      await client.query(`INSERT INTO brand_engagement_brief_revisions(engagement_id,revision,template_key,template_version,
        answers,content_digest,provenance,created_by_user_id) VALUES($1,1,'synthetic',1,'{}','sha256:'||repeat('1',64),'human',$2)`,[engagement,s.actor]);
      await client.query(`UPDATE brand_engagements SET status='approved',approved_revision=1,approved_by_user_id=$2,approved_at=now()
        WHERE id=$1`,[engagement,s.actor]);
      await client.query(`INSERT INTO signal_studies(id,workspace_id,base_map_id,configuration_id,lexicon_revision,
        name,methodology,subject,cut,status,step,cap_micro_usd,output,completed_at)
        SELECT $2,workspace_id,base_map_id,configuration_id,lexicon_revision,name,
          '{"author":{"brief":{"questions":["Synthetic?"]}}}',subject,cut,status,step,cap_micro_usd,output,completed_at
        FROM signal_studies WHERE id=$1`,[published,legacy]);
      await client.query("INSERT INTO brand_engagement_studies(study_id,engagement_id,brief_revision) VALUES($1,$2,1)",[legacy,engagement]);
      const draft=await readStudyDraft(pool,s,legacy);
      assert.equal(draft?.source.collected,160);
      const scope={...s,study}, book=ledger(pool,scope);
      const options={thread:digest(study),version:4,mode:"tools" as const,language:"es-MX" as const,
        limits:{cap:20000,turn:10000},next:()=>({name:"capitulo-c1",eta:480,instruction:"synthetic"})};
      const one=await book.claim({...options,request:"start"});
      assert.ok(one);
      const request={...ctx,actor:{...actor,primaryRole:"noisia_admin"},scope:{...ctx.scope,studyId:study}};
      const tool=(context:typeof ctx)=>runTool(context,"estudio.motivos",{estudio},digest(study));
      const expected=await tool(request);
      const count=await readCorpus(pool,scope,filters,"nada");
      const signals=await readSignals(pool,scope,filters,"red","sentiment");
      const topics=await readTopics(pool,scope,filters);
      const search={...filters,orden:"fecha" as const,limite:3};
      const first=await readMentions(pool,scope,search);
      assert.ok(first.cursor);
      const topic=topics.find(t=>t.current.mentions>0)!.topic.handle;
      const byTopic=await readMentions(pool,scope,{...search,topic});
      assert.ok(byTopic.items.length);
      const source=await variant(quoted,maps.a);
      await client.query("UPDATE signal_studies SET cut=cut||jsonb_build_object('end_at','2026-10-01T06:00:00Z') WHERE id=$1",[source]);
      const updated={...s,study:source};
      const context={...request,scope:{...request.scope,studyId:source}};
      const packet=await runStudyDataTool("corpus.total",{agrupar_por:"nada"},context);
      const {syntheticDocument,syntheticResolvedPage}=await import(new URL("study-spec/fixtures.ts",studio).href);
      const doc=structuredClone(syntheticDocument);
      doc.edition.period=packet.base.period;
      doc.page.slides=doc.page.slides.slice(0,2);
      doc.findings={claims:[],three:{repeat:"Una pregunta",obvious:"Una respuesta",cannot:"Una duda"}};
      doc.plan.chapters=[];
      doc.stories.stories=doc.stories.stories.slice(0,1);
      doc.stories.stories[0].scenes.pop();
      delete doc.story_list;
      const voices=await runStudyDataTool("citas.candidatas",{estudio,motivo:"m01",n:5},context);
      const voice=voices.items[0];
      assert.ok(voice);
      const quoteSlide=structuredClone(syntheticDocument.page.slides[4]);
      quoteSlide.blocks[0].data.voice=[voice.id];
      doc.page.slides.push(quoteSlide);
      doc.stories.stories[0].scenes.push({type:"quote",text:voice.text,platform:voice.network,from_slide:"s05"});
      const original=JSON.parse(JSON.stringify(doc).replaceAll("q_000000000001",packet.ref));
      const firstEdition=await publishFixture(pool,s,email,source,0,original);
      const opened=()=>studyPublication(pool,reader,{op:"read",token:firstEdition.token,includeStories:true});
      const priorEdition=await opened();
      assert.ok(priorEdition?.kind==="reader");
      const {editionEditor,reviseTexts}=await import(new URL("study-agent/edition-editor.ts",studio).href);
      const {reviews}=await import("./composition-reviews");
      const editions=await import("./edition-update");
      const mock=(edits:unknown[]=[])=>({usage:{input_tokens:10,output_tokens:2},stop_reason:"end_turn",
        content:[{type:"text",text:JSON.stringify({edits})}]});
      const cap=process.env.NOISIA_STUDY_REVIEWER_CAP_MICRO_USD;
      process.env.NOISIA_STUDY_REVIEWER_CAP_MICRO_USD="2000000";
      t.after(()=>{if(cap===undefined)delete process.env.NOISIA_STUDY_REVIEWER_CAP_MICRO_USD;else process.env.NOISIA_STUDY_REVIEWER_CAP_MICRO_USD=cap});
      const receipts=async()=> (await client.query(`SELECT actual::int,findings FROM study_agent_reviews
        WHERE study_id=$1 AND batch=1000000 ORDER BY created_at`,[source])).rows;
      await t.test("959a closed transport keeps its hold and allows one serialized retry",async()=>{
        let requests=0;
        const send=async()=>{if(++requests===1)throw Error("offline");return mock()};
        const turn=()=>reviseTexts(structuredClone(original),{[packet.ref]:{after:10}},editionEditor(context,1,send));
        await assert.rejects(turn(),/offline/);
        const parallel=await Promise.allSettled([turn(),turn()]);
        assert.ok(parallel.some(x=>x.status==="fulfilled"));
        await turn();
        assert.equal(requests,2);
        assert.deepEqual((await receipts()).map(r=>r.actual),[null,60]);
      });
      await t.test("959b invalid patches keep the charge without poisoning replay",async()=>{
        let requests=0;
        const send=async()=>++requests===1?mock([{path:"page.slides.1.layout",text:"changed",reason:"Changed"}]):mock();
        const turn=()=>reviseTexts(structuredClone(original),{[packet.ref]:{after:20}},editionEditor(context,1,send));
        await assert.rejects(turn(),/edition_invalid/);
        assert.deepEqual((await receipts()).at(-1),{actual:60,findings:{failure:"review_schema"}});
        await turn();
        assert.equal(requests,2);
      });
      await t.test("959f review and update ceilings are independent in both directions",async()=>{
        const ledger=reviews(pool,updated);
        const hold=await ledger.reserve({revision:1,batch:1,signature:digest(["ordinary",source]),cap:2000000,reserved:2000000});
        assert.ok("ticket" in hold);
        await ledger.settle(hold.ticket,2000000,[]);
        await reviseTexts(structuredClone(original),{[packet.ref]:{after:30}},editionEditor(context,1,async()=>mock()));
      });
      await t.test("959c a pending projection cannot break either opening",async()=>{
        await client.query("INSERT INTO signal_studio_pending(workspace_id) SELECT $1 FROM generate_series(1,222)",[s.workspace]);
        try{
          assert.equal(await editions.editionStatus(pool,updated),undefined);
          assert.deepEqual(await opened(),priorEdition);
        }finally{await client.query("DELETE FROM signal_studio_pending WHERE workspace_id=$1",[s.workspace])}
      });
      await t.test("959g revoked quote alone offers an update",async()=>{
        const set=(ok:boolean)=>client.query(`UPDATE signal_studio_roots SET evidence=$2 WHERE workspace_id=$1
          AND root_id=(SELECT root FROM labeled WHERE w=$1 AND n=1)`,[s.workspace,ok]);
        await set(false);
        try{assert.equal((await editions.editionStatus(pool,updated))?.state,"available")}
        finally{await set(true)}
      });
      await t.test("B.7 no notice on the same map and no client command",async()=>{
        const {editionStatus,startEdition}=await import("./edition-update");
        assert.equal(await editionStatus(pool,updated),undefined);
        await assert.rejects(startEdition(pool,{...updated,team:false},firstEdition.spec.id),/acceso_denegado/);
      });
      const frozen=async()=>{
        assert.equal(await book.brandUpdating(),true);
        assert.deepEqual(await tool(request),expected);
        assert.deepEqual(await readCorpus(pool,scope,filters,"nada"),count);
        assert.deepEqual(await readSignals(pool,scope,filters,"red","sentiment"),signals);
        assert.deepEqual(await readTopics(pool,scope,filters),topics);
        assert.deepEqual(await readMentions(pool,scope,search),first);
        assert.deepEqual(await readMentions(pool,scope,{...search,topic}),byTopic);
        assert.deepEqual(await readStudyDraft(pool,s,legacy),draft);
        assert.equal((await book.state()).at(-1)?.status,"running");
      };
      await client.query("INSERT INTO signal_studio_pending(workspace_id) SELECT $1 FROM generate_series(1,222)",[s.workspace]);
      await t.test("B6d 222 pending rows during chapter one preserve every reader",frozen);
      await t.test("B6d withdrawn rights and deleted mentions stop even a warm read",async()=>{
        await maps.setLicense(false);
        try{await assert.rejects(tool(request),{code:"acceso_denegado"})}
        finally{await maps.setLicense(true)}
        await tool(request);
        const id=(await client.query("SELECT root FROM labeled WHERE w=$1 AND n=1",[s.workspace])).rows[0].root;
        await client.query("UPDATE mentions SET inclusion_status='excluded',exclusion_reason='synthetic deletion' WHERE id=$1",[id]);
        try{await assert.rejects(tool(request),{code:"acceso_denegado"})}
        finally{await client.query("UPDATE mentions SET inclusion_status='included',exclusion_reason=null WHERE id=$1",[id])}
        await tool(request);
      });
      await maps.extend(async()=>{await t.test("B6d classified extension before projection refresh",frozen)});
      assert.equal(await book.brandUpdating(),false);
      await book.finish(one,"done",1000);
      await client.query("UPDATE study_agent_units SET finished_at=now()-interval '3 minutes' WHERE key=$1",[one.key]);
      await t.test("B6d rescue legacy false denial under the original lease only once",async()=>{
        const fallen=await variant(quoted,maps.a);
        const journal=ledger(pool,{...s,study:fallen});
        const lease=await journal.claim({...options,thread:digest(fallen),request:"start"});
        assert.ok(lease);
        await journal.finish(lease,"failed",500,undefined,["acceso_denegado"]);
        await client.query("UPDATE study_agent_units SET finished_at=now()-interval '3 minutes',pending=ARRAY['acceso_denegado'] WHERE key=$1",[lease.key]);
        let attempts=0;
        await sweepStudyUnits(pool,async (_db:Pool,resumed:typeof ctx,start:object)=>{
          if(resumed.scope.studyId!==fallen)return;
          attempts++;
          const next=await journal.claim({...options,thread:digest(fallen),request:"continue",...start});
          assert.ok(next);
          await journal.finish(next,"done",600);
        });
        assert.equal(attempts,1);
        assert.equal((await journal.state()).at(-1)?.status,"done");
      });

      assert.ok((await readCorpus(pool,s,filters,"nada"))[0]!.mentions>count[0]!.mentions);
      await t.test("959d orphaned update is visible, recoverable and cancellable by another authorized actor",async()=>{
        const other=randomUUID();
        await client.query(`INSERT INTO users(id,email,user_type,primary_role,status)
          VALUES($1,$2,'noisia_internal','noisia_admin','active')`,[other,other+"@example.invalid"]);
        const peer={...updated,actor:other};
        const id=await editions.startEdition(pool,peer,firstEdition.spec.id);
        await client.query("UPDATE users SET status='suspended' WHERE id=$1",[other]);
        assert.equal((await editions.editionStatus(pool,updated))?.state,"takeover");
        assert.equal(await editions.startEdition(pool,updated,firstEdition.spec.id),id);
        assert.equal((await client.query("SELECT actor_id FROM study_edition_updates WHERE measurement_id=$1",[id])).rows[0].actor_id,s.actor);
        await editions.cancelEdition(pool,updated,firstEdition.spec.id,id!);
        assert.equal((await editions.editionStatus(pool,updated))?.state,"available");
      });
      await t.test("959e a failed measurement explains why and can restart",async()=>{
        const id=await editions.startEdition(pool,updated,firstEdition.spec.id);
        await client.query("UPDATE signal_studies SET status='failed',error_code='study_market_mismatch',completed_at=now() WHERE id=$1",[id]);
        const status=await editions.editionStatus(pool,updated);
        assert.equal(status?.state,"failed");
        assert.equal(status?.reason,"market");
        const next=await editions.startEdition(pool,updated,firstEdition.spec.id);
        assert.equal((await client.query("SELECT status FROM signal_studies WHERE id=$1",[next])).rows[0].status,"queued");
        await editions.cancelEdition(pool,updated,firstEdition.spec.id,next!);
      });
      await t.test("B.7 one click pins a measurement, resumes once and publishes both formats together",async t=>{
        const {editionStatus,startEdition,claimEdition,pendingEditions}=await import("./edition-update");
        const {finishEdition}=await import(new URL("study-agent/edition-update.ts",studio).href);
        const notice=await editionStatus(pool,updated);
        assert.equal(notice?.state,"available");
        assert.equal(notice?.through,"2026-09-30");
        assert.ok(notice.until>notice.through);
        const start=()=>startEdition(pool,updated,firstEdition.spec.id);
        const [a,b]=await Promise.all([start(),start()]);
        assert.equal(a,b);
        assert.ok(a);
        assert.equal(await claimEdition(pool,updated),undefined);
        assert.deepEqual(await opened(),priorEdition);
        assert.equal((await editionStatus(pool,updated))?.state,"running");
        const later=await maps.laterProjection();
        await maps.project(later);
        const permissions=(ok:boolean)=>client.query(`UPDATE signal_studio_roots SET evidence=$2
          WHERE workspace_id=$1 AND root_id=(SELECT root FROM labeled WHERE w=$1 AND n=1)`,[s.workspace,ok]);
        await permissions(false);
        try{
          const {stepSignalStudyV1}=await import(new URL("../../../services/workers/src/workers/signal-study-job.ts",import.meta.url).href);
          const job=await client.query("UPDATE signal_studies SET status='running',step='axes_asked',lease_token=gen_random_uuid(),lease_until=now()+interval '1 minute' WHERE id=$1 AND status='queued' RETURNING *",[a]);
          await stepSignalStudyV1({database:pool,study:job.rows[0],agent:()=>assert.fail("unexpected approval")});
          // A change of rank must not transfer m01 to another motive.
          const ranked=structuredClone(output);
          ranked.motives.unshift({...ranked.motives[0]!,motive_key:"other",verbatims:[]});
          const {brandProgress}=await import("../signal-workspace-topics-serving");
          const progress=()=>brandProgress({database:pool,workspace_id:s.workspace,actor_user_id:s.actor,brand_id:s.brand,from:null,through:null});
          const totals=await progress();
          const measured=await client.query(`UPDATE signal_studies SET status='completed',step='published',
            output=$2,completed_at=now(),lease_token=NULL,lease_until=NULL WHERE id=$1 AND step='motives_named' RETURNING base_map_id`,[a,ranked]);
          assert.equal(measured.rows[0].base_map_id,maps.b);
          await t.test("959g hidden measurement does not count as another study",async()=>{
            const now=await progress();
            assert.equal(now.published,totals.published);
            assert.equal(now.latest,totals.latest);
          });
          assert.ok((await pendingEditions(pool)).some(candidate=>candidate.study===source && candidate.actor===s.actor));
          const lease=await claimEdition(pool,updated);
          assert.ok(lease);
          assert.equal(await claimEdition(pool,updated),undefined);
          await client.query("UPDATE study_edition_updates SET lease_until=now()-interval '1 minute' WHERE measurement_id=$1",[a]);
          const recovered=await claimEdition(pool,updated);
          assert.ok(recovered);
          const agent=async()=>[{path:"page.slides.1.title",text:"Así crece la conversación",reason:"Aumentó la conversación observada."}];
          await assert.rejects(finishEdition(context,lease,agent),/lease_changed/);
          const {resolveDocument}=await import(new URL("study-data/resolve.ts",studio).href);
          const {refresh,references}=await import(new URL("study-data/refresh.ts",studio).href);
          const options={role:"client",theme:syntheticResolvedPage.theme,locale:"es-MX"};
          const presentation=async(d:typeof doc)=>{
            const ids=[...new Set(JSON.stringify(d).match(/[qc]_[a-f0-9]{12}/g)??[])];
            return {...options,refs:references(await getRefs(pool,updated,ids),"client")};
          };
          await finishEdition(context,recovered,agent,presentation);
          const {revisionStore}=await import("./composition-revisions");
          const head=await revisionStore(pool,updated).read();
          assert.equal(head?.revision,2);
          const fresh=head!.document as typeof doc;
          assert.deepEqual(fresh.page.slides[0],original.page.slides[0]);
          assert.equal(fresh.edition.period.to,notice.until);
          assert.equal((await scoped(pool,updated,async(_,c)=>c.map)),maps.b);
          const replacement=fresh.page.slides[2].blocks[0].data.voice[0];
          assert.notEqual(replacement,voice.id);
          const [newVoice]=await getRefs(pool,updated,[replacement]);
          assert.equal(fresh.stories.stories[0].scenes[3].text,(newVoice!.snapshot as typeof voice).text);
          assert.notEqual(fresh.stories.stories[0].scenes[3].text,voice.text);
          assert.equal(fresh.page.slides[1].title,"Así crece la conversación");
          const nextRef=fresh.page.slides[1].blocks[0].data.total.split(".")[0];
          assert.notEqual(nextRef,packet.ref);
          assert.ok(fresh.stories.stories[0].scenes[2].value.ref.startsWith(nextRef));
          const [entry]=await getRefs(pool,updated,[nextRef]);
          assert.ok((entry!.snapshot as typeof packet).rows[0].mentions>packet.rows[0].mentions);
          const {refs}=await presentation(fresh);
          const resolved=resolveDocument(fresh,refs,options);
          assert.equal(resolved.page.slides[1].blocks[0].values.total.value,
            resolved.stories.stories[0].scenes[2].value.value);
          assert.equal(resolved.page.slides[1].blocks[0].values.total.value,(entry!.snapshot as typeof packet).rows[0].mentions);
          assert.deepEqual(await refresh(fresh,context,options),[]);
          const status=await editionStatus(pool,updated);
          assert.deepEqual(status?.changes?.map(c=>c.id),["s02","s05","a"]);
          assert.ok(status?.changes?.every(c=>c.reason.length));
          assert.deepEqual(await opened(),priorEdition);
          const next=await publishFixture(pool,s,email,source,1,fresh,head!.id);
          assert.equal(await opened(),null);
          assert.equal(await editionStatus(pool,updated),undefined);
          assert.equal((await studyPublication(pool,reader,{op:"read",token:next.token}))?.kind,"reader");
          await maps.project(maps.c);
          try{
            assert.equal((await editionStatus(pool,updated))?.state,"replaced");
            await assert.rejects(startEdition(pool,updated,head!.id),/mapa_reemplazado/);
          }
          finally{await maps.project(maps.b)}
        }finally{await permissions(true);await maps.project(maps.b)}
      });
      await t.test("published link and publication material retain the same edition",async()=>{
        assert.deepEqual(await open(),saved);
        assert.deepEqual(await readStudyDraft(pool,s,legacy),draft);
      });
      await t.test("recovery completes chapter two on the same figures",async()=>{
        let received:unknown;
        await sweepStudyUnits(pool,async (_db:Pool,resumed:typeof ctx,start:object)=>{
          if(resumed.scope.studyId!==study)return;
          const two=await book.claim({...options,request:"wake",...start,
            next:()=>({...options.next(),name:"capitulo-c2"})});
          assert.ok(two);
          received=await tool(resumed);
          await book.finish(two,"done",1000);
        });
        assert.deepEqual((await book.state()).map(r=>[r.name,r.status]),[["capitulo-c1","done"],["capitulo-c2","done"]]);
        assert.deepEqual(received,expected);
      });
      await t.test("base counts and assignments survive two extensions",async()=>{
        assert.deepEqual(await readCorpus(pool,scope,filters,"nada"),count);
        assert.deepEqual(await readSignals(pool,scope,filters,"red","sentiment"),signals);
        assert.deepEqual(await readTopics(pool,scope,filters),topics);
        assert.deepEqual(await readMentions(pool,scope,search),first);
        assert.deepEqual(await readMentions(pool,scope,{...search,topic}),byTopic);
      });
      await t.test("a stale rights hash on the extension denies even a warm study session",async()=>{
        await tool(request);
        const {rights_hash}= (await client.query("SELECT rights_hash FROM signal_studio_maps WHERE workspace_id=$1",[s.workspace])).rows[0];
        const setHash=(hash:string)=>client.query("UPDATE signal_studio_maps SET rights_hash=$2 WHERE workspace_id=$1",[s.workspace,hash]);
        await setHash("sha256:"+"0".repeat(64));
        try{await assert.rejects(tool(request),{code:"acceso_denegado"})}
        finally{await setHash(rights_hash)}
      });
      await t.test("current rights remain mandatory",async()=>{
        const rights=await client.query(`UPDATE signal_studio_roots SET llm=false WHERE workspace_id=$1
          AND root_id=(SELECT root FROM labeled WHERE w=$1 AND n=1) RETURNING root_id`,[s.workspace]);
        assert.equal(rights.rowCount,1);
        try{
          await assert.rejects(readStudy(pool,scope),/acceso_denegado/);
          assert.equal(await readStudyDraft(pool,s,legacy),null);
        }
        finally{await client.query("UPDATE signal_studio_roots SET llm=true WHERE root_id=$1",[rights.rows[0].root_id])}
      });
      await t.test("a replacement has its own team diagnosis",async()=>{
        await maps.project(maps.c);
        try{
          await assert.rejects(tool(request),{code:"mapa_reemplazado"});
          assert.deepEqual(await open(),saved);
          await maps.project(maps.sibling);
          const other=await variant(output,maps.middle);
          await assert.rejects(readStudy(pool,{...s,study:other}),/mapa_reemplazado/);
        }
        finally{await maps.project(maps.b)}
      });
    });
    await t.test("ten equivalent Analyst questions leave one immutable brand reference",async()=>{
      const {analystMetric}=await import(new URL("agent-tools/insights/metric.ts",studio).href);
      const scope={...ctx.scope,studyId:undefined};
      const refs=new Set<string>();
      for(let n=0;n<10;n++){
        const data=await analystMetric("engagement.resumen",{periodo,agrupar_por:"red"},{...ctx,scope});
        refs.add(data.ref);
      }
      assert.equal(refs.size,1);
      const stored=await client.query("SELECT ref_id FROM study_refs WHERE workspace_id=$1 AND brand_id=$2 AND scope='brand' AND tool='engagement.resumen'",[s.workspace,s.brand]);
      assert.deepEqual(stored.rows,[{ref_id:[...refs][0]}]);
    });
    await t.test("Analyst uses the Overview and Topics screen populations, not membership sums",async()=>{
      const {readTopicsDashboard}=await import("../signal-topics-dashboard");
      const {loadSignalWorkspaceTopicsOverviewV1}=await import("../signal-workspace-topics-serving");
      const {timezone}=(await client.query("SELECT timezone FROM signal_workspaces WHERE id=$1",[s.workspace])).rows[0];
      assert.equal(timezone,"America/Mexico_City");
      const access={database:pool,workspace_id:s.workspace,actor_user_id:s.actor,timezone,imported_fallback:true as const};
      const overview=async(params:URLSearchParams)=>loadSignalWorkspaceTopicsOverviewV1({...access,
        date_from:params.get("start"),date_to:params.get("end"),conversation_segment:"conversation"},{surface:"monitoring"});
      const topics=(q:Pick<import("../signal-topics-dashboard").DashboardQuery,"range"|"compare">)=>readTopicsDashboard({...access,...q,readOnly:true});

      const r={start:periodo.from,end:periodo.to,language:"en",segment:"conversation",focus:"default",country:"",question:"Total?"};
      const p={intent:"summary",period:"screen",country:"",network:"",term:""};
      const panel=await overview(new URLSearchParams({start:r.start,end:r.end}));
      const map=await topics({range:periodo,compare:null});
      assert.ok(panel && panel.denominator>0 && map.current.mentions>0);
      const row=map.groups.flatMap(g=>g.topics).find(t=>t.current.mentions>0)!;
      const {slug}=(await client.query("SELECT slug FROM brands WHERE id=$1",[s.brand])).rows[0];
      // Use the Studio tsconfig and the same scope resolver as the server action.
      // Only the authenticated principal is supplied by this synthetic fixture.
      const {execFile}=await import("node:child_process");
      const {promisify}=await import("node:util");
      const script=`
        const {resolve}=require("./src/lib/agent-tools/insights/scope.ts");
        const {readCut}=require("./src/lib/agent-tools/insights/read.ts");
        const {pool}=require("./src/lib/db.ts");
        const {actor,slug,r,p,topic}=JSON.parse(process.argv[1]);
        (async()=>{
          const scope=await resolve(slug,actor);
          if(!scope?.visible)throw Error("scope denied");
          const totals=[scope.source.timezone];
          for(const filters of [{screen:"overview"},{screen:"topics"},{screen:"topics",topic}]){
            const answer=await readCut(scope.source,{...r,slug,...filters},p,r.end);
            totals.push(answer.total);
          }
          process.stdout.write(JSON.stringify(totals));
        })().finally(()=>pool.end());
      `;
      const {stdout}=await promisify(execFile)(process.execPath,["--import","tsx","-e",script,
        JSON.stringify({actor,slug,r,p,topic:row.key})],{cwd:new URL("../../",studio),
        env:{PATH:process.env.PATH,DATABASE_URL:url.href,DATABASE_SSL:"false",
          NOISIA_AGENT_INSIGHTS_ENABLED:"true",NOISIA_AGENT_TOOLS_ENABLED:"true",NOISIA_SIGNAL_LISTENING_ENABLED:"true"}});
      assert.deepEqual(JSON.parse(stdout),[timezone,panel.denominator,map.current.mentions,row.current.mentions]);
    });
    await t.test("saved directions resolve for each audience, samples and small cells stay private",async()=>{
      const {resolveDocument}=await import(new URL("study-data/resolve.ts",studio).href);
      const {syntheticDocument,syntheticResolvedPage}=await import(new URL("study-spec/fixtures.ts",studio).href);
      const brands=await runStudyDataTool("estudio__motivo_por_marca",{estudio,marcas:["s02"]},ctx);
      const sample=await runStudyDataTool("menciones__muestra",{estrato:"red",n:8},ctx);
      const cross=await runStudyDataTool("estudio__cruce",{estudio,dimensiones:["red","motivo"],medida:"mentions"},ctx);
      const engagement=await runStudyDataTool("engagement.resumen",{periodo,agrupar_por:"mes",idioma:"fr"},ctx);
      const saved=await getRefs(pool,s,[brands.ref,sample.ref,cross.ref,engagement.ref]);
      const snapshot=saved.find(row=>row.ref_id===engagement.ref)?.snapshot;
      assert.deepEqual(snapshot,JSON.parse(JSON.stringify(engagement)));
      assert.equal(engagement.rows[0].interacciones,null);
      assert.equal(engagement.rows[0].vistas,null);
      assert.deepEqual(saved.find(r=>r.ref_id===sample.ref)?.snapshot,JSON.parse(JSON.stringify(sample)));
      await assert.rejects(getRefs(pool,{...s,team:false},[sample.ref]),/acceso_denegado/);
      const doc=structuredClone(syntheticDocument);
      doc.page.slides=[doc.page.slides[1]];
      doc.findings.claims=[];doc.plan.chapters=[];delete doc.stories;delete doc.story_list;
      for(const role of ["team","client"]) {
        const refs=references(saved,role);
        assert.ok(!Object.hasOwn(refs,sample.ref));
        const render=(total:string)=>{
          doc.page.slides[0].blocks[0].data={total};
          return resolveDocument(doc,refs,{role,locale:"es-MX",theme:syntheticResolvedPage.theme});
        };
        const visible=render(brands.ref+".tension[motivo=m01,marca=s02]");
        assert.match(JSON.stringify(visible.page),/"value":6/);
        assert.doesNotMatch(JSON.stringify(visible.page),/m_[0-9a-f]{12}|root_id|answered|sample|kappa|funnel|analyzed/);
        assert.throws(()=>render(sample.ref+".mentions"),/ref_resuelve/);
        for(const measure of ["interacciones","vistas"])
          assert.throws(()=>render(engagement.ref+"."+measure+"[mes=2026-09]"),/celda_menor_5/);
        assert.throws(()=>render(cross.ref+".mentions[motivo=m01,red=web]"),/celda_menor_5/);
      }
    });
    await t.test("citas.captura accepts only the verified quote in this study and rechecks it before storing",async t=>{
      const id="c_000000000099";
      await assert.rejects(runStudyDataTool("citas.captura",{cita:id},ctx),{code:"acceso_denegado"});
      const {root}= (await client.query("SELECT root FROM labeled WHERE w=$1 AND n=1",[s.workspace])).rows[0];
      const {published_at, text_clean}= (await client.query("SELECT published_at, text_clean FROM mentions WHERE id=$1",[root])).rows[0];
      const verbatim={platform:"News",url:"https://example.invalid/post",published_at:published_at.toISOString()};
      const motive={...result.motives[0]!,verbatims:["synthetic&#32;content","invented"].map(quote=>({...verbatim,quote}))};
      const verified=await readQuotes(pool,s,motive);
      assert.deepEqual(verified.rows.map(r=>r.pos),[0]);
      assert.ok(!("source" in verified.rows[0]!));
      assert.equal((await readQuotes(pool,s,motive,"ZZ")).filteredEmpty,true);
      assert.equal((await client.query("SELECT text_clean FROM mentions WHERE id=$1",[root])).rows[0].text_clean,text_clean);
      const quote={id,text:"synthetic&#32;content",verified:true,url:"https://example.invalid/post",network:"News",
        motive:"m01",direction:"up",date:"2026-09-01",why:"Original"};
      const internal={[id]:{root,writer:"Private",position:0}};
      const binding={snapshot:quote,internal,base:{}};
      await putRef(pool,s,{...entry,...binding,digest:digest(binding),kind:"cita",ref_id:id,tool:"citas.candidatas"});
      const unverified="c_000000000098";
      const draft={snapshot:{...quote,id:unverified,verified:false},internal:{[unverified]:internal[id]},base:{}};
      await putRef(pool,s,{...entry,...draft,digest:digest(draft),kind:"cita",ref_id:unverified,tool:"citas.candidatas"});
      await assert.rejects(runStudyDataTool("citas.captura",{cita:unverified},ctx),{code:"acceso_denegado"});
      await t.test("a verified quote emptied by anonymization gives a recoverable error",async()=>{
        const empty="c_000000000097";
        const bound={snapshot:{...quote,id:empty},internal:{[empty]:{root,writer:"synthetic content",position:0}},base:{}};
        await putRef(pool,s,{...entry,...bound,digest:digest(bound),kind:"cita",ref_id:empty,tool:"citas.candidatas"});
        await assert.rejects(runStudyDataTool("citas.captura",{cita:empty},ctx),{code:"cita_no_capturable",message:/Elige otra cita/});
      });
      const {captureQuote}=await import(new URL("data-capture.ts",import.meta.url).href);
      const paint=async(value:unknown)=>{
        assert.deepEqual(value,{text:"synthetic content",network:"News",date:quote.date});
        return Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=","base64");
      };
      const key=await captureQuote(pool,s,id,paint);
      assert.match(key,/^a_[a-f0-9]{12}$/);
      await t.test("a second request for the same card reuses the asset without painting again",async()=>{
        assert.equal(await captureQuote(pool,s,id,async()=>assert.fail("duplicate paint")),key);
      });
      await t.test("concurrent captures with different bytes save one asset per design",async()=>{
        let renders=0;
        const render=async(value:unknown)=>Buffer.concat([await paint(value),Buffer.from([++renders])]);
        // Separate pools represent workers that cannot share in-memory render state.
        const otherWorker={connect:()=>pool.connect()};
        const keys=await Promise.all([captureQuote(pool,s,id,render,"es-MX"),captureQuote(otherWorker,s,id,render,"es-MX")]);
        assert.equal(keys[0],keys[1]);
        assert.notEqual(keys[0],key);
        const count=await client.query("SELECT count(*)::int n FROM study_style_assets WHERE study_id=$1 AND metadata->>'capture'=$2",[s.study,id]);
        assert.equal(count.rows[0].n,2);
      });
      await t.test("overlapping requests in one worker share the pending render",async()=>{
        let renders=0;
        const render=async(value:unknown)=>{
          renders++;
          await new Promise(resolve=>setTimeout(resolve,100));
          return paint(value);
        };
        const keys=await Promise.all([captureQuote(pool,s,id,render,"other"),captureQuote(pool,s,id,render,"other")]);
        assert.equal(keys[0],keys[1]);
        assert.equal(renders,1);
      });
      const stored=await client.query("SELECT mime,file,metadata FROM study_style_assets WHERE study_id=$1 AND key=$2",[s.study,key]);
      assert.equal(stored.rowCount,1);
      assert.equal(stored.rows[0].mime,"image/png");
      assert.doesNotMatch(JSON.stringify(stored.rows[0].metadata),/Private|example.invalid|synthetic content/);
      for(const change of [{workspace:f.workspaces[1]},{brand:randomUUID()},{team:false},{study:undefined},{actor:randomUUID()}])
        await assert.rejects(captureQuote(pool,{...s,...change},id,paint),/acceso_denegado/);
      await assert.rejects(captureQuote(pool,s,id,async(value:unknown)=>{
        await client.query("UPDATE signal_studio_roots SET evidence=false WHERE workspace_id=$1 AND root_id=$2",[s.workspace,root]);
        return paint(value);
      },"fresh-layout"),/acceso_denegado/);
      await assert.rejects(captureQuote(pool,s,id,paint),/acceso_denegado/);
    });
    await t.test("direct review reads reject fractional ratings before the SQL integer cast",async()=>{
      await assert.rejects(readReviews(pool,s,{periodo,estrellas:1.5}),/filtro_no_disponible/);
    });
    await t.test("topic readers survive a merge made after the study was frozen",async t=>{
      const context={...ctx,scope:{...ctx.scope,studyId:frozen}};
      const call=async(name:string,input:object)=>(await evaluate(name,input,context)).packet;
      const previous=await call("topicos.direccion",{});
      assert.equal(previous.rows.length,2);
      const target=previous.rows[1].topico.l;
      await client.query(`INSERT INTO signal_listening_human_edits(workspace_id,operation,topic_key,payload,created_by_user_id)
        VALUES($1,'merge_topics','topic2','{"source_topic_key":"topic1"}',$2)`,[s.workspace,s.actor]);
      const directory=await topicDirectory(pool,s);
      const current=directory.find(t=>t.raw==="topic2");
      assert.ok(current && !directory.some(t=>t.raw==="topic1"));
      await t.test("select the current topic before resolving the retired key",async()=>{
        const filtered=await call("topicos.direccion",{topico:current.key});
        assert.deepEqual(filtered.rows.map((r:{topico:{l:string}})=>r.topico.l),[target]);
        assert.deepEqual((await call("topicos.direccion",{})).rows,filtered.rows);
        assert.equal(filtered.rows[0].mentions,2);
        await assert.rejects(call("topicos.direccion",{topico:"t9999"}),/filtro_no_disponible/);
      });
      await t.test("frozen motive topics keep only current local keys",async()=>{
        const p=await call("estudio.motivo_por_topico",{estudio,motivo:"m01"});
        assert.deepEqual(p.rows.map((r:{topico:{k:string}})=>r.topico.k),[current.key]);
        assert.equal(p.rows[0].mentions,2);
        // Only the retired key appears in this motive’s frozen top list.
        const only=await evaluate("estudio.motivo_por_topico",{estudio,motivo:"m01"},{...ctx,scope:{...ctx.scope,studyId:matchingTopics}});
        assert.deepEqual(only.packet.rows,p.rows);
      });
      for(const dimensiones of [["topico","motivo"],["mes","topico"]])
        await t.test("cross after merge "+dimensiones.join(" x "),async()=>{
          const p=await call("estudio.cruce",{estudio,dimensiones,medida:"mentions"});
          const keys=p.rows.map((r:{topico:{k:string}})=>r.topico.k);
          assert.ok(keys.includes(current.key));
          assert.equal(keys.length,new Set(keys).size);
          assert.ok(keys.every((k:string)=>directory.some(t=>t.key===k)));
        });
    });
    await t.test("merged topics count the union once even when a root belongs to both, including crosses",async()=>{
      // Roots 1..6 have topics 1..6 respectively. Root 5 ALSO belongs to topic 6.
      for(const key of ["topic3","topic4","topic5","topic6"]) {
        await client.query(`INSERT INTO signal_listening_human_edits(workspace_id,operation,topic_key,payload,created_by_user_id)
          VALUES($1,'merge_topics','topic2',$2,$3)`,[s.workspace,{source_topic_key:key},s.actor]);
      }
      const context={...ctx,scope:{...ctx.scope,studyId:frozen}};
      const call=async(name:string,input:object)=>(await evaluate(name,input,context)).packet;
      const current=(await topicDirectory(pool,s)).find(t=>t.raw==="topic2")!;
      const dir=await call("topicos.direccion",{topico:current.key});
      assert.equal(dir.rows.length,1);
      assert.deepEqual(dir.rows,[{topico:dir.rows[0].topico,mentions:6,up:6,down:0,tension:0,saldo:6}]);
      assert.equal((await call("estudio.motivo_por_topico",{estudio,motivo:"m01"})).rows[0].mentions,6);
      for(const dimensiones of [["motivo","topico"],["topico","mes"]]) {
        const p=await call("estudio.cruce",{estudio,dimensiones,medida:"mentions"});
        assert.equal(p.rows.find((r:{topico:{k:string}})=>r.topico.k===current.key).mentions,6);
      }
      await assert.rejects(evaluate("estudio.cruce",{estudio,dimensiones:["motivo","topico"],medida:"mentions"},
        {...ctx,scope:{...ctx.scope,studyId:staleTopics}}),/filtro_no_disponible/);
    });
    // Isolate the privacy cases from the reviews and the study's frozen cut.
    const signals=async(agrupar_por:string)=>evaluate("engagement.resumen",{
      periodo:{from:"2027-01-01",to:"2027-03-31"},agrupar_por},ctx);
    await t.test("each engagement sum requires five observations of that measure, including zero",async()=>{
      for(const n of [1,2,3,4,5]) {
        await client.query(`UPDATE signal_studio_roots r SET platform='Single',conversation_segment='conversation',
          published_at='2027-01-15',interactions=CASE WHEN l.n=4 THEN 0 ELSE 2 END,
          views=CASE WHEN l.n<=$2 THEN 7 END
          FROM labeled l WHERE l.w=$1 AND r.workspace_id=l.w AND r.root_id=l.root AND l.n BETWEEN 4 AND 8`,[s.workspace,n+3]);
        for(const group of ["mes","red","consulta"]) {
          const {packet,entries}=await signals(group);
          assert.equal(packet.rows.length,1);
          assert.equal(packet.rows[0].interacciones,8);
          assert.equal(packet.rows[0].vistas,n===5?35:null);
          assert.deepEqual(entries[0].snapshot,packet);
        }
      }
      await client.query(`UPDATE signal_studio_roots SET interactions=NULL WHERE workspace_id=$1
        AND root_id IN (SELECT root FROM labeled WHERE w=$1 AND n=4)`,[s.workspace]);
      const {packet}=await signals("mes");
      assert.equal(packet.rows[0].interacciones,null);
      assert.equal(packet.rows[0].vistas,35);
    });
    await t.test("client engagement metadata excludes suppressed networks and preserves visible sources",async()=>{
      await client.query(`UPDATE signal_studio_roots r SET conversation_segment='conversation',published_at='2027-01-15',
        platform=CASE WHEN l.n<=5 THEN 'Visible' WHEN l.n<=7 THEN 'Hidden'||l.n ELSE 'Private' END,
        interactions=CASE WHEN l.n<=7 THEN 2 END,views=CASE WHEN l.n>5 THEN 7 END
        FROM labeled l WHERE l.w=$1 AND r.workspace_id=l.w AND r.root_id=l.root AND l.n<=8`,[s.workspace]);
      const {packet,entries}=await signals("red");
      const visible=references(entries,"client")[packet.ref];
      assert.deepEqual(visible.base.sources,["Visible"]);
      assert.deepEqual(visible.engagement_networks,["Visible"]);
      assert.doesNotMatch(JSON.stringify(visible),/Hidden|Private/);
      assert.deepEqual(references(entries,"team")[packet.ref],packet);
      const legacy=entries.map((entry:Entry)=>({...entry,internal:{}}));
      assert.ok(!references(legacy,"client")[packet.ref]);
      const month=await signals("mes");
      const monthly=references(month.entries,"client")[month.packet.ref];
      assert.deepEqual(monthly.base.sources,["Visible"]);
      assert.deepEqual(monthly.engagement_networks,["Visible"]);
    });
    await t.test("a lone suppressed month cannot be recovered from network totals or vice versa",async()=>{
      for(const byMonth of [true,false]) {
        await client.query(`UPDATE signal_studio_roots r SET conversation_segment='conversation',
          published_at=CASE WHEN $2 THEN CASE WHEN l.n=1 THEN '2027-01-15' WHEN l.n<=6 THEN '2027-02-15' ELSE '2027-03-15' END
            ELSE CASE WHEN l.n%2=0 THEN '2027-01-15' ELSE '2027-02-15' END END::timestamptz,
          platform=CASE WHEN $2 THEN CASE WHEN l.n%2=0 THEN 'East' ELSE 'West' END
            ELSE CASE WHEN l.n=1 THEN 'Tiny' WHEN l.n<=6 THEN 'Medium' ELSE 'Large' END END,
          interactions=2,views=CASE WHEN l.n>1 THEN 7 END
          FROM labeled l WHERE l.w=$1 AND r.workspace_id=l.w AND r.root_id=l.root AND l.n<=12`,[s.workspace,byMonth]);
        const full=(await signals(byMonth?"red":"mes")).packet.rows;
        assert.deepEqual(full.map((r:{interacciones:number})=>r.interacciones),[12,12]);
        const {packet,entries}=await signals(byMonth?"mes":"red");
        assert.equal(packet.rows.filter((r:{interacciones:number|null})=>r.interacciones===null).length,2);
        assert.deepEqual(packet.rows.map((r:{vistas:number|null})=>r.vistas).filter(Number.isFinite).sort(),[35,42]);
        assert.deepEqual(entries[0].snapshot,packet);
        await client.query(`UPDATE signal_studio_roots SET interactions=views,views=interactions
          WHERE workspace_id=$1 AND published_at>='2027-01-01'`,[s.workspace]);
        const inverse=(await signals(byMonth?"mes":"red")).packet.rows;
        assert.equal(inverse.filter((r:{vistas:number|null})=>r.vistas===null).length,2);
        assert.deepEqual(inverse.map((r:{interacciones:number|null})=>r.interacciones).filter(Number.isFinite).sort(),[35,42]);
      }
    });
    // One distinct calendar month per eligible root, including the overflow sentinel.
    await client.query(`UPDATE signal_studio_roots r SET platform='Reviews',conversation_segment='conversation',
      interactions=1,sentiment_score=0,
      published_at=timestamptz '2000-01-15 12:00 UTC'+(l.n-1)*interval '1 month'
      FROM labeled l WHERE l.w=$1 AND r.workspace_id=l.w AND r.root_id=l.root`,[s.workspace]);
    for(const metric of ["engagement","sentiment","reviews"] as const) {
      await t.test(metric+" permits 200 complete rows and rejects 201 in the database reader",async()=>{
        const months=async(to:string)=>{
          const f={periodo:{from:"2000-02-01",to}};
          return metric==="reviews" ? (await readReviews(pool,s,{...f,vista:"mes"})).months :
            readSignals(pool,s,f,"mes",metric);
        };
        assert.equal((await months("2016-09-30"))?.length,200);
        await assert.rejects(months("2016-10-31"),/demasiadas_filas/);
      });
    }
    await t.test("readSample bounds the final sort and retains rare strata across 100,000 mentions",async()=>{
      const {sampleSelection}=await import(new URL("data-mentions.ts",import.meta.url).href);
      await client.query(`CREATE TEMP TABLE ranking_input AS SELECT gen_random_uuid() root_id,
        CASE WHEN n=100000 THEN 'rare' ELSE 'red-'||(n%59) END stratum,
        repeat('synthetic ',100) body FROM generate_series(1,100000) n`);
      await client.query("ANALYZE ranking_input");
      const query=`WITH eligible AS (SELECT root_id,stratum FROM ranking_input),
        chosen AS (${sampleSelection("$1","$2")})
        SELECT hit.* FROM chosen JOIN ranking_input hit USING(root_id) ORDER BY chosen.turn,chosen.tie,root_id`;
      const params=[s.study,60];
      const plan=await client.query("EXPLAIN (ANALYZE, FORMAT JSON, TIMING OFF) "+query,params);
      const report=plan.rows[0]["QUERY PLAN"][0];
      t.diagnostic("readSample bounded ranking, 100000 rows, "+report["Execution Time"]+" ms");
      const sample=await client.query(query,params);
      assert.equal(sample.rowCount,60);
      assert.equal(new Set(sample.rows.map(row=>row.stratum)).size,60);
      assert.ok(sample.rows.some(row=>row.stratum==="rare"));
      const original=`SELECT * FROM ranking_input ORDER BY
        row_number() OVER (PARTITION BY stratum ORDER BY md5(root_id::text || $1::text),root_id),
        md5(stratum || $1::text),root_id LIMIT $2`;
      const baseline=await client.query("EXPLAIN (ANALYZE, FORMAT JSON, TIMING OFF) "+original,params);
      t.diagnostic("readSample original ranking, 100000 rows, "+baseline.rows[0]["QUERY PLAN"][0]["Execution Time"]+" ms");
      const expected=await client.query(original,params);
      assert.deepEqual(sample.rows.map(r=>r.root_id),expected.rows.map(r=>r.root_id));
    });
    assert.deepEqual(accepted,[],"the migrated schema must reject mutations and a foreign study");
  } finally {client.release();await pool.end();}
});
