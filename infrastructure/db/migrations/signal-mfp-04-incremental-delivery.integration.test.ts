import {laterWriterXid} from "./signal-incremental-writer.fixture";
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import type {Pool,PoolClient} from "pg";
import {createProcessingPolicyIdentitiesV1} from "./signal-processing-policy.fixture";
import {prepareWorkspaceCorpusTextChunksV1 as prepare, SIGNAL_WORKSPACE_EMBEDDING_PROFILE_V1 as profile,
  signalCategoryFocusStateV1,signalListeningBaseConfigurationV1} from "@noisia/query-engine";
import * as store from "../signal-workspace-corpus-preparation";
import {stageEmbeddingGaps} from "../signal-embedding-gaps";
import {quoteSignalWorkspaceEmbeddingsStoreV1} from "../signal-workspace-embeddings-management";
import {extendMassLabelingMapV1} from "../signal-mass-labeling-extension";
import {focusQuestions,listeningFocusSource} from "../signal-listening-focus";
import {refreshSignalMentionAttributesV1} from "../signal-mention-attributes-store";
import {rebuildTopicFacts} from "../signal-topic-facts";
import {readTopicsDashboard} from "../signal-topics-dashboard";

// One continuous synthetic data set. The scale tests for each individual
// stage separately exercise distinct historical assets and cold rebuilds.
// Hold the auth records in the same rollback, using the real policy helpers.
test("A15 | visibility from the new import to the authorized dashboard",{
  skip:process.env.NOISIA_MFP_PG_CI!=="true",timeout:1_580_000,
},async()=>{
  const {openDatabase}=await import(new URL("../../../scripts/dev-corpus/guard.mjs",import.meta.url).href);
  const pool:Pool=await openDatabase(), raw=await pool.connect();
  const q=raw.query.bind(raw);
  try {
    assert.match((await q("SHOW server_version")).rows[0].server_version,/^17[.]/);
    for(const n of [100000,1000000]){
      await q("BEGIN ISOLATION LEVEL REPEATABLE READ");
      const {first,actors}=await createProcessingPolicyIdentitiesV1({database:pool,scoped:raw});
      const w=first.workspace_id,actor=actors.internal,parent=randomUUID(),previous=randomUUID(),prep=randomUUID();
      const query=(sql:string,params?:unknown[])=>/^(BEGIN|COMMIT|ROLLBACK|SET TRANSACTION|SET LOCAL search_path)/.test(sql)
        ? q("SELECT 1") : q(sql,params);
      const database={query,connect:async()=>({query,release(){}})} as unknown as Pool;
      const access={workspace_id:w,actor_user_id:actor,database};
      const configuration=signalListeningBaseConfigurationV1({category:"Synthetic",lexicon_terms:["synthetic"],candidate_language:"en",defined_topics:[]});
      const [post,reply]=focusQuestions(configuration);
      const sha=signalCategoryFocusStateV1({text:"synthetic observation",lexicon_terms:configuration.lexicon_terms}).input_digest.slice(7);
      const catalog=Array.from({length:8},(_,i)=>({topic_key:"topic_"+i,name:"Group "+i,definition:"Synthetic definition "+i}));
      await q(`SET LOCAL search_path=pg_temp,public,extensions;
        SET LOCAL statement_timeout='10min';
        CREATE TEMP TABLE signal_corpus_preparation_input_state(LIKE public.signal_corpus_preparation_input_state INCLUDING ALL);
        CREATE TEMP TABLE signal_corpus_preparation_runs(LIKE public.signal_corpus_preparation_runs INCLUDING ALL);
        CREATE TEMP TABLE signal_corpus_preparation_items(LIKE public.signal_corpus_preparation_items INCLUDING ALL);
        CREATE TEMP TABLE signal_corpus_text_assets(LIKE public.signal_corpus_text_assets INCLUDING ALL);
        INSERT INTO signal_corpus_preparation_input_state(workspace_id,input_revision) VALUES('${w}',1);
        CREATE TEMP TABLE import_batches (
        id uuid PRIMARY KEY,workspace_id uuid,data_source_id uuid,status text,record_count integer,
        included_count integer,excluded_count integer,duplicate_count integer,
        provider_observation_projection_state text,provider_observation_count bigint,source_file_hash text,acquisition_slot_id uuid,acquisition_plan_digest text,acquisition_slot_digest text,capture_timezone text,capture_period_start timestamptz,capture_period_end timestamptz,created_at timestamptz,imported_by_user_id uuid
      );
      CREATE TEMP TABLE mentions (
        id uuid PRIMARY KEY,workspace_id uuid,canonical_mention_id uuid,inclusion_status text,text_clean text,exclusion_reason text,published_at timestamptz,language text,country text,platform text,url text
      );
      CREATE INDEX ON mentions(workspace_id,id);
      CREATE TEMP TABLE signal_mention_import_memberships (
        workspace_id uuid,import_batch_id uuid,data_source_id uuid,mention_id uuid
      );
      CREATE INDEX ON signal_mention_import_memberships(import_batch_id,mention_id);
      CREATE TEMP TABLE signal_provider_mention_observations (
        id uuid,workspace_id uuid,import_batch_id uuid,data_source_id uuid,mention_id uuid
      );
      CREATE TEMP TABLE data_sources (id uuid,workspace_id uuid,status text);
      CREATE TEMP TABLE signal_provenance_policy_bindings (
        id uuid,workspace_id uuid,data_source_id uuid,import_batch_id uuid,status text,
        effective_from timestamptz,effective_to timestamptz,binding_version integer,
        retention_policy_id uuid,licensing_policy_id uuid
      );
      CREATE TEMP TABLE signal_retention_policies (
        id uuid,workspace_id uuid,status text,effective_from timestamptz,effective_to timestamptz,
        retention_state text,retention_mode text,retain_until timestamptz
      );
      CREATE TEMP TABLE signal_licensing_policies (
        id uuid,workspace_id uuid,status text,effective_from timestamptz,effective_to timestamptz
      );
      CREATE TEMP TABLE signal_licensing_policy_usages (
        workspace_id uuid,licensing_policy_id uuid,usage_purpose text,decision text
      );
      CREATE TEMP TABLE signal_mention_attributions (
        workspace_id uuid,mention_id uuid,import_batch_id uuid,data_source_id uuid,
        id uuid,scope text,entity_type text,entity_id uuid,policy_version text,model_version text,attribution_basis text,is_current boolean,review_status text,eligibility_status text
      );

      INSERT INTO data_sources VALUES('${w}','${w}','active');
      INSERT INTO signal_retention_policies VALUES('${w}','${w}','active',now()-interval '1 day',NULL,'allowed','indefinite',NULL);
      INSERT INTO signal_licensing_policies VALUES('${w}','${w}','active',now()-interval '1 day',NULL);
      INSERT INTO signal_licensing_policy_usages VALUES('${w}','${w}','llm-processing','allowed');
      INSERT INTO signal_provenance_policy_bindings VALUES('${w}','${w}','${w}',null,'active',
        now()-interval '1 day',null,1,'${w}','${w}');
        ALTER TABLE mentions ADD COLUMN text_raw text,ADD COLUMN content_type text DEFAULT 'post',ADD COLUMN raw_metadata jsonb DEFAULT '{}',
          ADD COLUMN resolved_platform text,ADD COLUMN source_author_label text,ADD COLUMN engagement jsonb DEFAULT '{}';
        CREATE INDEX ON mentions(canonical_mention_id);
        CREATE INDEX ON signal_mention_import_memberships(mention_id);
        INSERT INTO signal_licensing_policy_usages SELECT '${w}','${w}',p,'allowed'
          FROM unnest(ARRAY['client-derived-metrics','client-mention-list','client-text-or-excerpt']) p;
        CREATE TEMP TABLE signal_workspace_features AS SELECT '${w}'::uuid workspace_id,'mass_labeling' feature;
        CREATE TEMP TABLE signal_mass_labeling_selections AS SELECT '${w}'::uuid workspace_id,'${parent}'::uuid map_id;
        CREATE TEMP TABLE signal_mass_labeling_maps AS SELECT '${parent}'::uuid id,'${w}'::uuid workspace_id,gen_random_uuid() source_engine_execution_id,
          '${previous}'::uuid preparation_run_id,1::bigint input_revision,'${profile.config_digest}' embedding_config_digest,'sha256:'||repeat('a',64) map_digest,
          'context' entity_context_digest,gen_random_uuid() assignments_artifact_id,'a' assignments_digest,'${JSON.stringify(catalog)}'::jsonb catalog,
          ${n}::int root_count,gen_random_uuid() created_by_user_id,NULL::uuid consolidation_artifact_id,NULL::text consolidation_digest,
          NULL::uuid extends_map_id,NULL::uuid family_map_id,NULL::jsonb extension,now() created_at;
        CREATE TEMP TABLE signal_mass_labeling_topics AS SELECT '${w}'::uuid workspace_id,'${parent}'::uuid map_id,'topic_'||k topic_key,
          'd' definition_digest,'[]'::jsonb group_ids,array_fill(1::real,ARRAY[1024])::vector(1024) centroid FROM generate_series(0,7) k;
        CREATE TEMP TABLE signal_mass_labeling_product_estimates(workspace_id uuid,map_id uuid PRIMARY KEY,root_count int,input_characters bigint);
        CREATE TEMP TABLE signal_mass_labeling_items(LIKE public.signal_mass_labeling_items INCLUDING ALL);
        CREATE TEMP TABLE signal_mass_labeling_results(LIKE public.signal_mass_labeling_results INCLUDING ALL);
        CREATE TEMP TABLE signal_mass_labeling_study_interest_results(LIKE public.signal_mass_labeling_study_interest_results INCLUDING ALL);
        CREATE TEMP TABLE signal_mass_labeling_overrides(LIKE public.signal_mass_labeling_overrides INCLUDING ALL);
        CREATE TEMP TABLE signal_mass_labeling_localizations(LIKE public.signal_mass_labeling_localizations INCLUDING ALL);
        CREATE TEMP TABLE signal_mass_labeling_root_segments(LIKE public.signal_mass_labeling_root_segments INCLUDING ALL);
        CREATE TEMP TABLE signal_mass_labeling_topic_probabilities(LIKE public.signal_mass_labeling_topic_probabilities INCLUDING ALL);
        CREATE TEMP TABLE signal_root_changes(workspace_id uuid,root_id uuid,kind text,writing_xid xid8);
        CREATE TEMP TABLE signal_mass_labeling_category_matches(workspace_id uuid,root_id uuid,policy_revision int,matched boolean);
        CREATE TEMP TABLE signal_mass_labeling_root_attributes(LIKE public.signal_mass_labeling_root_attributes INCLUDING ALL);
        CREATE TEMP TABLE signal_mass_labeling_attribute_states(LIKE public.signal_mass_labeling_attribute_states INCLUDING ALL);
        CREATE TEMP TABLE signal_listening_answers(workspace_id uuid,root_id uuid,question_id bigint,input_sha bytea,probability real,choice text,probabilities jsonb);
        CREATE UNIQUE INDEX ON signal_listening_answers(question_id,root_id);
        CREATE TEMP TABLE signal_listening_configurations(id uuid,workspace_id uuid,configuration jsonb);
        CREATE TEMP TABLE signal_listening_runs AS SELECT '${w}'::uuid workspace_id,'completed'::text status,'listening'::text kind,
          '{"map_id":"${parent}","lexicon_revision":4,"configuration_id":"${parent}","category_focus":"all_roots_v1"}'::jsonb plan,
          '{"stream":{"roots_failed":0},"category_focus":"all_roots_v1"}'::jsonb receipt,pg_current_snapshot() input_snapshot,now() completed_at;
        CREATE TEMP TABLE fixture AS SELECT '${w}'::uuid w,'${parent}'::uuid m,gen_random_uuid() c,gen_random_uuid() r;
        CREATE TEMP TABLE signal_listening_cycles AS SELECT w workspace_id,c id,m base_map_id,now() completed_at,'completed' status,'{"approval":0.5}'::jsonb policy FROM fixture;
      CREATE TEMP TABLE signal_listening_rounds AS SELECT c cycle_id,r id,1 round_no,NULL::jsonb review,
        '[{"theme_key":"group","name":{"en":"Group","es":"Grupo"}}]'::jsonb themes,
        (SELECT jsonb_agg(jsonb_build_object('topic_key',k,'theme_key','group','domain','category','localization',
          '{"original":{"name":"A","definition":"A"},"en":{"name":"A","definition":"A"},"es":{"name":"A","definition":"A"}}'::jsonb))
          FROM unnest(ARRAY['one','two']) k) catalog FROM fixture;
      CREATE TEMP TABLE signal_listening_round_topics AS SELECT r round_id,10::bigint question_id,'one' topic_key FROM fixture;
      CREATE TEMP TABLE signal_listening_answer_overrides(cycle_id uuid,question_id bigint,root_id uuid,input_sha bytea,belongs boolean);
      CREATE TEMP TABLE signal_listening_human_edits(id uuid,workspace_id uuid,root_id uuid,topic_key text,operation text,payload jsonb,created_at timestamptz);
        CREATE TEMP TABLE signal_topic_fact_states(LIKE public.signal_topic_fact_states INCLUDING ALL);
        CREATE TEMP TABLE signal_topic_day_bins(LIKE public.signal_topic_day_bins INCLUDING ALL);
        ALTER TABLE pg_temp.signal_topic_day_bins ADD FOREIGN KEY(workspace_id,map_id) REFERENCES pg_temp.signal_topic_fact_states(workspace_id,map_id) ON DELETE CASCADE;
        CREATE TEMP TABLE signal_topic_facts(LIKE public.signal_topic_facts INCLUDING ALL);
        ALTER TABLE pg_temp.signal_topic_facts ADD FOREIGN KEY(workspace_id,map_id) REFERENCES pg_temp.signal_topic_fact_states(workspace_id,map_id) ON DELETE CASCADE;
        CREATE TEMP TABLE signal_map_refresh_queue(workspace_id uuid,reason text,revision bigint);
        CREATE TEMP TABLE signal_embedding_gaps(LIKE public.signal_embedding_gaps INCLUDING ALL);
        CREATE TEMP TABLE signal_workspace_chunk_embeddings(workspace_id uuid,config_digest text,chunk_sha256 text,embedding vector(1024));
        CREATE UNIQUE INDEX ON signal_workspace_chunk_embeddings(workspace_id,config_digest,chunk_sha256);
        CREATE TEMP TABLE signal_workspace_embedding_runs AS SELECT '${w}'::uuid workspace_id,gen_random_uuid() id,
          '${previous}'::uuid preparation_run_id,'completed' status,1::bigint input_revision,'corpus' input_contract,
          '${profile.config_digest}' config_digest,NULL::uuid actor_user_id,NULL::text error_code,now() created_at,0::bigint hard_cap_micro_usd,
          '{"eligible_roots":${n},"completed_roots":${n},"total_chunk_references":${n},"total_asset_chunks":1,
            "processed_chunk_references":${n},"processed_asset_chunks":1}'::jsonb counts;`);
      // Rebind the deployed projection to these isolated tables. This
      // includes the real ancestor join and display correction selection.
      await q("CREATE TEMP TABLE signal_map_layers(LIKE public.signal_map_layers INCLUDING ALL)");
      for(const name of ["sources","pins","items","results","probabilities","segments"]){
        await q("SET LOCAL search_path=pg_catalog");
        const view=(await q("SELECT pg_get_viewdef($1::regclass,false) sql",["public.signal_map_"+name+"_v1"])).rows[0].sql;
        await q("SET LOCAL search_path=pg_temp,public,extensions");
        await q("CREATE TEMP VIEW signal_map_"+name+"_v1 AS "+view.replaceAll("public.","pg_temp."));
      }
      await q("CREATE TEMP TABLE signal_attribute_layers(LIKE public.signal_attribute_layers INCLUDING ALL)");
      await q("SET LOCAL search_path=pg_catalog");
      const attrs=(await q("SELECT pg_get_viewdef('public.signal_map_attributes_v1'::regclass,false) sql")).rows[0].sql;
      await q("SET LOCAL search_path=pg_temp,public,extensions");
      await q("CREATE TEMP VIEW signal_map_attributes_v1 AS "+attrs.replaceAll("public.","pg_temp."));
      await q("CREATE TEMP TABLE signal_manifest_display(LIKE public.signal_manifest_display INCLUDING ALL)");
      await q("SET LOCAL search_path=pg_catalog");
      const definition=(await q("SELECT pg_get_viewdef('public.signal_corpus_manifest_v1'::regclass,false) sql")).rows[0].sql;
      await q("SET LOCAL search_path=pg_temp,public,extensions");
      await q("CREATE TEMP VIEW signal_corpus_manifest_v1 AS "+definition.replaceAll("public.","pg_temp."));
      await q("INSERT INTO signal_listening_configurations VALUES($1,$2,$3)",[parent,w,configuration]);
      async function load(id:string,offset:number,size:number){
        await q(`INSERT INTO import_batches(id,workspace_id,data_source_id,status,record_count,included_count,excluded_count,
            duplicate_count,provider_observation_projection_state,provider_observation_count,created_at,imported_by_user_id)
          VALUES('${id}','${w}','${w}','completed',${size},${size},0,0,'ready',0,now(),'${actor}');
          WITH added AS (INSERT INTO mentions(id,workspace_id,canonical_mention_id,inclusion_status,text_clean,
            published_at,country,language,platform)
            SELECT md5(i::text)::uuid,'${w}',md5(i::text)::uuid,'included',
              CASE WHEN i<=${n} THEN 'synthetic observation' ELSE 'synthetic addition '||i END,
              '2026-12-02 12:00Z','CA','en','Web' FROM generate_series(${offset+1},${offset+size}) i RETURNING id)
          INSERT INTO signal_mention_import_memberships SELECT '${w}','${id}','${w}',id FROM added;
          UPDATE signal_corpus_preparation_input_state SET input_revision=${offset?2:1},
            append_from=1,append_through=${offset?2:1};`);
      }
      async function snapshot(id:string) {
        await q("INSERT INTO signal_corpus_preparation_runs(id,workspace_id,actor_user_id,worker_job_id) VALUES($1,$2,$3,$4)",[id,w,actor,id]);
        const claim=await store.claimSignalWorkspaceCorpusPreparationRunV1({database,run_id:id,worker_job_id:id,lease_seconds:600});
        assert.ok(claim);
        let lease=await store.snapshotSignalWorkspaceCorpusPreparationV1({database,lease:claim});
        for(;;){
          const result=await store.advanceCorpusPreparationV1({database,lease,prepare});
          lease=result.lease;
          if(result.done)break;
        }
        assert.equal((await store.finishSignalWorkspaceCorpusPreparationV1({database,lease})).status,"completed");
        const computed=(await q("SELECT count(*)::int n FROM pg_temp.corpus_preparation_snapshot_roots")).rows[0].n;
        // The wrapper holds the outer transaction for rollback.
        await q("DROP TABLE pg_temp.corpus_preparation_snapshot_sources,pg_temp.corpus_preparation_snapshot_roots");
        return computed;
      }
      const acceptAnswers=async(map:string,limit:number)=>{
        // Fixed local answers for the same questions, never a provider request.
        await q(`INSERT INTO signal_listening_answers
          SELECT workspace_id,root_id,10,decode(substr(input_digest,8),'hex'),0.9,NULL,NULL
          FROM signal_mass_labeling_items WHERE map_id='${map}' AND ordinal<=${limit};
          INSERT INTO signal_mass_labeling_root_segments(workspace_id,map_id,root_id,hashtag_only,candidate_count)
            SELECT workspace_id,map_id,root_id,false,jsonb_array_length(candidates) FROM signal_mass_labeling_items WHERE map_id='${map}';`);
      };
      const attributes=(map_id:string)=>refreshSignalMentionAttributesV1({database,workspace_id:w,map_id,
        parts:{sources:async()=>({workspace_id:w,map_id,market:null,pages:{},pages_study_id:null,
          focus_question_id:8,focus_thread_question_id:9,focus_all_roots:true,focus_leaving:[],focus_lines:null})}});
      const publish=async()=>{
        assert.equal(await rebuildTopicFacts(raw,w),"built");
        await q("DELETE FROM pg_temp.signal_map_refresh_queue; SET LOCAL enable_nestloop=on");
      };
      await load(randomUUID(),0,n);
      await q("ANALYZE pg_temp.mentions; ANALYZE pg_temp.signal_mention_import_memberships; ANALYZE pg_temp.import_batches");
      await snapshot(previous);
      await q(`INSERT INTO signal_mass_labeling_items
          SELECT workspace_id,'${parent}',root_id,row_number() OVER(ORDER BY root_id),fingerprint,fingerprint,0,fingerprint,
            'synthetic observation','[1]' FROM signal_corpus_preparation_items;
        INSERT INTO signal_mass_labeling_results(workspace_id,map_id,root_id,run_id,call_id,status,probabilities)
          SELECT workspace_id,map_id,root_id,'${previous}',root_id,'labeled','{}' FROM signal_mass_labeling_items;
        INSERT INTO signal_workspace_chunk_embeddings SELECT workspace_id,'${profile.config_digest}',
          chunks->'chunks'->0->>'sha256',array_fill(1::real,ARRAY[1024])::vector(1024) FROM signal_corpus_text_assets;
        INSERT INTO signal_listening_answers SELECT workspace_id,root_id,8,decode('${sha}','hex'),0.9,'about','{"about":0.9}'
          FROM signal_mass_labeling_items;
        ANALYZE pg_temp.signal_mass_labeling_items; ANALYZE pg_temp.signal_mass_labeling_results;`);
      // A sealed, fully selected historical map. The isolated bulk fixture
      // populates this derivative from its actual settled receipt count.
      await q("CREATE TEMP TABLE signal_map_receipt_seals(LIKE public.signal_map_receipt_seals INCLUDING ALL)");
      await q(`INSERT INTO signal_map_receipt_seals SELECT workspace_id,map_id FROM signal_mass_labeling_results
        WHERE status<>'error' GROUP BY workspace_id,map_id HAVING count(*)=$1`,[n]);
      await acceptAnswers(parent,n);
      await q("ANALYZE pg_temp.signal_listening_answers; ANALYZE pg_temp.signal_mass_labeling_root_segments");
      await attributes(parent);
      await q("ANALYZE pg_temp.signal_mass_labeling_root_attributes");
      await publish();
      assert.equal((await q("SELECT count(*)::int n FROM pg_temp.signal_topic_facts")).rows[0].n,n);
      await q("ANALYZE pg_temp.signal_topic_facts");
      const retained=await q("SELECT ctid FROM pg_temp.signal_topic_facts WHERE root_id=md5('9000')::uuid");
      const stages:Record<string,number>={};
      const start=performance.now();
      let last=start;
      function mark(name:string){
        const now=performance.now();stages[name]=Math.round(now-last);last=now;
        console.log("A15 delivery",n,name,stages[name]);
      }
      const batch=randomUUID();
      await load(batch,n,100);
      // A metadata refresh can finish between two daily imports. It must
      // update the manifest and the facts, without reopening old text.
      const edited=await q(`WITH touched AS (
        UPDATE pg_temp.mentions SET language='es',country='ES'
        WHERE id IN (SELECT md5(i::text)::uuid FROM generate_series(1,718) i)
        RETURNING workspace_id,id
      ) INSERT INTO pg_temp.signal_root_changes
        SELECT workspace_id,id,'mention',$1::xid8 FROM touched`,[await laterWriterXid()]);
      assert.equal(edited.rowCount,718);
      await q("INSERT INTO signal_root_changes SELECT workspace_id,mention_id,'mention',$2::xid8 FROM signal_mention_import_memberships WHERE import_batch_id=$1",[batch,await laterWriterXid()]);
      mark("import");
      const resolved=await snapshot(prep);
      console.log("A15 snapshot roots",n,resolved);
      assert.equal(resolved,100);
      mark("preparation");
      const quote=await quoteSignalWorkspaceEmbeddingsStoreV1({...access,profile});
      assert.equal(quote.preparation_run_id,prep);
      assert.equal(quote.missing_asset_chunks,100);
      mark("quote");
      const pending=await stageEmbeddingGaps(raw,randomUUID(),quote);
      assert.equal(pending.chunks,100);
      mark("reservation");
      await q(`INSERT INTO signal_workspace_chunk_embeddings SELECT t.workspace_id,'${profile.config_digest}',
          t.chunks->'chunks'->g.chunk_index->>'sha256',array_fill(1::real,ARRAY[1024])::vector(1024)
          FROM signal_embedding_gaps g JOIN signal_corpus_text_assets t ON t.text_sha256=g.asset_sha256 AND t.workspace_id=g.workspace_id`);
      mark("vectors");
      const child=await extendMassLabelingMapV1({...access,parts:{context:async()=>({digest:"context"})}});
      assert.equal(child.extension.classification.pending,100);
      mark("extension");
      const id=child.map_id;
      // In this isolated fixture the deterministic classifier always returns the first topic.
      const classified=await q(`INSERT INTO signal_mass_labeling_results(workspace_id,map_id,root_id,run_id,call_id,status,probabilities)
        SELECT workspace_id,map_id,root_id,$2,root_id,'labeled','{}' FROM signal_mass_labeling_items WHERE map_id=$1 AND ordinal<=100`,[id,prep]);
      assert.equal(classified.rowCount,100);
      await acceptAnswers(id,100);
      mark("classification");
      const source=listeningFocusSource(raw,{workspace:w,map:id,revision:4,configuration,incremental:true},
        new Map([[post.question_digest,8],[reply.question_digest,9]]));
      const requests=await source.next(128);
      assert.equal(requests.length,100);
      assert.equal((await source.next(128)).length,0);
      await q(`INSERT INTO signal_listening_answers SELECT $1,root_id,8,decode(substr(input_digest,8),'hex'),0.9,'about','{"about":0.9}'
        FROM jsonb_to_recordset($2::jsonb) a(root_id uuid,input_digest text)`,
        [w,JSON.stringify(requests.map(({root_id,input_digest})=>({root_id,input_digest})))]);
      mark("listening");
      const kept=await attributes(id);
      assert.equal(kept.mentions,n+100);
      assert.equal(kept.written,818);
      mark("attributes");
      await q("UPDATE signal_mass_labeling_selections SET map_id=$1",[id]);
      await q("INSERT INTO signal_map_refresh_queue VALUES($1,'membership',1)",[w]);
      await publish();
      mark("publication");
      const zone=(await q("SELECT timezone FROM signal_workspaces WHERE id=$1",[w])).rows[0].timezone;
      const args={database,workspace_id:w,actor_user_id:actors.firstAdmin,timezone:zone,passing:true,
        range:{from:"2026-12-02",to:"2026-12-03"},compare:{from:"2026-12-01",to:"2026-12-01"}};
      const visible=await readTopicsDashboard(args);
      mark("dashboard");
      const total=Math.round(performance.now()-start);
      console.log("A15 delivery total",JSON.stringify({n,total,stages}));
      assert.equal(visible.current.mentions,n+100);
      const still=await q("SELECT ctid FROM pg_temp.signal_topic_facts WHERE root_id=md5('9000')::uuid");
      assert.deepEqual(still.rows,retained.rows,"publishing must preserve an unchanged physical fact");
      const daily=await q("SELECT sum(mentions)::int seen,count(*)::int cells FROM pg_temp.signal_topic_day_bins");
      assert.equal(daily.rows[0].seen,n+100);
      console.log("A15 visible bins",n,daily.rows[0].cells);
      assert.ok(daily.rows[0].cells<=4);
      // Turn off the aggregate for a full root-level read of the same snapshot.
      await q("SAVEPOINT detail_equivalence");
      await q("UPDATE signal_topic_fact_states SET dependencies=dependencies-'zone'");
      assert.deepEqual(await readTopicsDashboard(args),visible);
      await q("ROLLBACK TO SAVEPOINT detail_equivalence");
      const refreshed=await q("SELECT count(*)::int n FROM pg_temp.signal_topic_facts WHERE lang='es' AND country='ES'");
      assert.equal(refreshed.rows[0].n,718);
      if(n===100000)assert.ok(total<300000);
      await assert.rejects(readTopicsDashboard({...args,actor_user_id:actors.foreignAdmin}),/forbidden/);
      if(n===100000){
        await q("SAVEPOINT revoked");
        await q(`INSERT INTO signal_root_changes SELECT workspace_id,id,'mention','${await laterWriterXid()}'::xid8
          FROM pg_temp.mentions WHERE id=md5('2')::uuid;
          DELETE FROM pg_temp.mentions WHERE id=md5('2')::uuid;
          INSERT INTO signal_map_refresh_queue SELECT w,'membership',1 FROM fixture`);
        await publish();
        assert.equal((await readTopicsDashboard(args)).current.mentions,n+99);
        await q("UPDATE pg_temp.signal_licensing_policy_usages SET decision='denied'");
        await publish();
        assert.equal((await readTopicsDashboard(args)).current.mentions,0);
        assert.equal((await q("SELECT FROM pg_temp.signal_topic_day_bins LIMIT 1")).rowCount,0);
        await q("ROLLBACK TO SAVEPOINT revoked");
      }
      await q("DELETE FROM pg_temp.signal_topic_fact_states");
      await publish();
      assert.deepEqual(await readTopicsDashboard(args),visible);
      // Repeat the preparation without an append checkpoint, then compare
      // the complete immutable payload, including rights and attribution.
      await q("UPDATE pg_temp.signal_corpus_preparation_input_state SET append_from=NULL,append_through=NULL");
      const control=randomUUID(),cold=performance.now();
      assert.equal(await snapshot(control),n+100);
      console.log("A15 full preparation",n,Math.round(performance.now()-cold));
      const diff=await q(`WITH a AS (SELECT * FROM signal_corpus_manifest_v1 WHERE run_id=$1),
          b AS (SELECT * FROM signal_corpus_preparation_items WHERE run_id=$2)
        SELECT FROM a FULL JOIN b USING(root_id) WHERE
          (a.workspace_id,a.asset_sha256,a.chunk_policy_version,a.disposition,a.root_metadata,a.provenance,a.semantic_eligible,a.fingerprint)
          IS DISTINCT FROM
          (b.workspace_id,b.asset_sha256,b.chunk_policy_version,b.disposition,b.root_metadata,b.provenance,b.semantic_eligible,b.fingerprint)
        LIMIT 1`,[prep,control]);
      assert.equal(diff.rowCount,0);
      const prior=await q("SELECT count(*)::int n FROM signal_corpus_manifest_v1 WHERE run_id=$1 AND root_metadata->>'country'='ES'",[previous]);
      assert.equal(prior.rows[0].n,0,"edits must not rewrite the previous manifest");
      const written=await q(`SELECT count(*)::int n FROM pg_temp.signal_corpus_preparation_items
        WHERE run_id=$1`,[prep]);
      console.log("A15 physical manifest",n,written.rows[0].n);
      assert.equal(written.rows[0].n,100,"a new preparation must not copy its parent's rows");
      const physical=(await q(`SELECT
        (SELECT count(*)::int FROM pg_temp.signal_mass_labeling_items WHERE map_id=$1) items,
        (SELECT count(*)::int FROM pg_temp.signal_mass_labeling_results WHERE map_id=$1) results,
        (SELECT count(*)::int FROM pg_temp.signal_mass_labeling_root_attributes WHERE map_id=$1) attributes`,[id])).rows[0];
      console.log("A15 daily writes",n,JSON.stringify(physical));
      assert.deepEqual(physical,{items:100,results:100,attributes:818});
      await q("ROLLBACK");
    }
  } finally {await q("ROLLBACK");raw.release();await pool.end();}
});
