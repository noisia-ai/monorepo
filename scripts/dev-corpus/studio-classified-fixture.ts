// Only the isolated CI database. Create finished synthetic receipts in bulk rather
// than running any workers. No provider client, credentials or real text.
import assert from "node:assert/strict";
import { seed, processingBatch, addRoots, complete, sha } from "../../infrastructure/db/migrations/signal-import-finalization.synthetic.fixture";
import { grantSyntheticImportRights } from "../../infrastructure/db/migrations/signal-client-workspace-entry.synthetic.fixture";
import { loadFacetEntityContextV1 } from "../../infrastructure/db/signal-mention-facets";
import { signalListeningInternalsV1 } from "../../infrastructure/db/signal-listening-configuration";
import { massLabelingStudyInterestDigestV1 } from "../../infrastructure/db/signal-mass-labeling-study-policy";
import { compileSignalListeningConfigurationV1, entityContextDigestV1 } from "../../packages/query-engine/src/index";
type PoolClient = Parameters<typeof seed>[0];

export async function populate(client: PoolClient, scale: number, cold = false, shortVoices = false, legacyRelevance = true) {
  assert.equal(process.env.GITHUB_ACTIONS, "true");
  assert.equal(process.env.NOISIA_MFP_PG_CI, "true");
  assert.equal((await client.query("SELECT current_database() db")).rows[0].db,"noisia_mfp_ci");
  const q = async (sql:string, params?:unknown[])=>{
    try {return await client.query(sql,params)}
    catch(error){console.error("SCALE_SQL",sql.trim().split("\n")[0]?.slice(0,110));throw error}
  };
  const size = Math.round(102000 * scale);
  const months = ["2026-09-01","2026-10-01","2026-11-01"];
  await q("BEGIN");
  const f = await seed(client);
  await q(`INSERT INTO brand_os_profiles(organization_id,brand_id,name,status,version,metadata)
    VALUES ($1,$2,'Synthetic profile','active',1,jsonb_build_object('snapshot_hash','sha256:'||repeat('a',64)))`,[f.organization,f.brand]);
  const context = await loadFacetEntityContextV1(client,f.workspace);
  const backgrounds: typeof f[] = [];
  for(let i=0;i<(cold?13:4);i++){
    const bg=await seed(client);
    backgrounds.push(bg);
    if(cold){
      await q(`INSERT INTO brand_os_profiles(organization_id,brand_id,name,status,version,metadata)
        VALUES ($1,$2,'Synthetic profile','active',1,jsonb_build_object('snapshot_hash','sha256:'||repeat('a',64)))`,[bg.organization,bg.brand]);
      await processingBatch(client,bg,"synthetic finalization","studio.csv");
      await grantSyntheticImportRights(client.query.bind(client),bg.organization,bg.workspace,bg.actor,bg.source);
    }
  }
  const batch = await processingBatch(client,f,"synthetic finalization","studio.csv");
  await addRoots(client,f,batch,size);
  assert.equal((await complete(client,batch,size)).rows[0].accepted,true);
  await grantSyntheticImportRights(client.query.bind(client),f.organization,f.workspace,f.actor,f.source);
  await q("COMMIT");
  console.log("SCALE_IMPORT",size);
  await q("BEGIN");
  // Only bulk fixture creation bypasses worker side effects and foreign keys
  // to unrelated billing and editorial receipts. Restore origin before any test.
  await q("SET LOCAL session_replication_role=replica");
  await q(`CREATE TEMP TABLE cuts AS SELECT w.id w,w.brand_id brand,actor.id actor,src.id src,
      row_number() OVER(ORDER BY (w.id=$1) DESC,w.id)::int slot, gen_random_uuid() mp,
      gen_random_uuid() prep, gen_random_uuid() emb,gen_random_uuid() gen,gen_random_uuid() engine,
      gen_random_uuid() run,gen_random_uuid() labeler,gen_random_uuid() cy,gen_random_uuid() rnd,
      gen_random_uuid() listen,gen_random_uuid() pop,gen_random_uuid() cfg,gen_random_uuid() tax,
      $3::text digest,$4::text entity,CASE WHEN w.id=$1 THEN $5::uuid ELSE coalesce((SELECT id FROM import_batches WHERE workspace_id=w.id LIMIT 1),gen_random_uuid()) END batch,
      greatest(1,state.input_revision) rev
    FROM signal_workspaces w JOIN users actor ON actor.organization_id=w.organization_id
    JOIN data_sources src ON src.workspace_id=w.id
    JOIN signal_corpus_preparation_input_state state ON state.workspace_id=w.id
    WHERE w.id=ANY($2::uuid[])`,[f.workspace,[f,...backgrounds].map(x=>x.workspace),sha("synthetic"),entityContextDigestV1(context),batch.id]);
  assert.equal((await q("TABLE cuts")).rowCount,backgrounds.length+1);
  await q(`INSERT INTO signal_entity_context_versions(workspace_id,version_no,digest,context,diff,affected_mode,affected_count)
    SELECT w,1,entity,$1,'{}','full',0 FROM cuts`,[JSON.stringify(context)]);
  await q(`CREATE TEMP TABLE roots AS
    SELECT row_number() OVER(ORDER BY id)::int n,id root,1 slot FROM mentions WHERE workspace_id=$1`,[f.workspace]);
  if (cold) {
    // Interleave all brands across the receipts and the physical heaps.
    await q(`INSERT INTO roots SELECT n,gen_random_uuid(),CASE
      WHEN r<960 THEN 2 WHEN r<1740 THEN 3 WHEN r<2210 THEN 4 ELSE 5+r%10 END
      FROM generate_series(102001,520000) n CROSS JOIN LATERAL(SELECT (n-102001)%4180 r) k`);
    await q(`UPDATE import_batches b SET status='completed',ingestion_phase='completed',
      completed_at=now(),record_count=cnt,included_count=cnt,excluded_count=0,duplicate_count=0,
      source_file_hash=repeat('e',64),processed_bytes=expected_file_size_bytes,progress_record_count=cnt
      FROM cuts JOIN (SELECT slot,count(*)::int cnt FROM roots GROUP BY slot) totals USING(slot)
      WHERE b.id=cuts.batch AND slot>1`);
  } else await q(`INSERT INTO roots SELECT n,gen_random_uuid(),2+(n-$1-1)%4 FROM generate_series($1::int+1,$2::int) n`,[size,Math.round(520000*scale)]);
  await q(`UPDATE mentions m SET published_at=$1::date+(n%91),platform=(ARRAY['Web','News','Forum','Other'])[1+n%4],
    content_type=CASE WHEN n%7=0 THEN 'comment' ELSE 'post' END,language=CASE WHEN n%5=0 THEN 'en' ELSE 'es' END FROM roots WHERE root=m.id AND slot=1`,[months[0]]);
  await q(`INSERT INTO mentions(id,workspace_id,data_source_id,source_file_id,canonical_mention_id,
    provider_record_id,external_id,source_system,text_hash,text_clean,text_clean_sha256,text_length,published_at,platform,inclusion_status,quality_score)
    SELECT root,w,src,batch,root,root::text,root::text,'listening_csv',encode(sha256(convert_to(root::text,'UTF8')),'hex'),repeat('synthetic ',130)||n,'sha256:'||encode(sha256(convert_to(repeat('synthetic ',130)||n,'UTF8')),'hex'),1300,
    date '2026-09-01'+(n%91),'web','included',7 FROM roots JOIN cuts USING(slot) WHERE slot>1`);
  await q(`INSERT INTO signal_mention_import_memberships(workspace_id,mention_id,import_batch_id,data_source_id)
    SELECT w,root,CASE WHEN k=1 THEN batch ELSE md5(batch::text)::uuid END,src FROM roots JOIN cuts USING(slot)
    CROSS JOIN generate_series(1,2) k WHERE slot>1 AND (k=1 OR n<=$1)`,[size+Math.round(280000*scale)]);
  await q(`INSERT INTO signal_population_definitions(id,workspace_id,population_key,version,purpose,status,allowed_scopes,definition_hash)
    SELECT pop,w,'classified',1,'operational','active',ARRAY['primary_brand'],digest FROM cuts
    WHERE NOT EXISTS(SELECT FROM signal_population_definitions WHERE workspace_id=w AND purpose='operational' AND status='active')`);
  await q(`INSERT INTO signal_workspace_population_pointers(workspace_id,purpose,population_id)
    SELECT workspace_id,'operational',id FROM signal_population_definitions WHERE workspace_id IN (SELECT w FROM cuts)
      AND purpose='operational' AND status='active' ON CONFLICT DO NOTHING`);
  await q(`INSERT INTO signal_population_memberships(population_id,workspace_id,mention_id,membership_reason)
    SELECT population_id,w,root,'synthetic' FROM roots JOIN cuts USING(slot)
    JOIN signal_workspace_population_pointers p ON p.workspace_id=w AND purpose='operational' ON CONFLICT DO NOTHING`);
  if (shortVoices) await q(`WITH voices AS (
    SELECT root,'synthetic content '||n AS body FROM roots WHERE slot=1 AND n IN (1,2,7)
  ) UPDATE mentions m SET text_clean=body,text_length=length(body),
    text_clean_sha256='sha256:'||encode(sha256(convert_to(body,'UTF8')),'hex')
    FROM voices WHERE m.id=root`);
  await q(`CREATE TEMP TABLE corpus AS SELECT n,root,w,slot,mp,prep,run,listen,actor,digest,
    'sha256:'||encode(sha256(convert_to(text_clean,'UTF8')),'hex') asset,text_clean,gen_random_uuid() call
    FROM roots JOIN cuts USING(slot) JOIN mentions ON id=root`);
  await q(`INSERT INTO signal_corpus_preparation_runs(id,workspace_id,actor_user_id,status,phase,input_revision,worker_job_id,completed_at,counts)
    SELECT prep,w,actor,'completed','complete',rev,prep::text,now(),
      jsonb_build_object('total_roots',cnt,'processed_roots',cnt,'eligible_roots',cnt,'excluded_roots',0,'rights_blocked_roots',0,
        'missing_text_roots',0,'inclusion_pending_roots',0,'reused_roots',0,'new_roots',cnt,'changed_roots',0,'removed_roots',0,'chunk_count',cnt)
    FROM cuts JOIN (SELECT slot,count(*) cnt FROM roots GROUP BY slot) totals USING(slot)`);
  await q(`INSERT INTO signal_corpus_text_assets(workspace_id,text_sha256,chunk_policy_version,full_text)
    SELECT w,asset,'corpus-text-chunks-v1',text_clean FROM corpus WHERE n<=$1 ON CONFLICT DO NOTHING`,[Math.round(346000*scale)]);
  await q(`INSERT INTO signal_corpus_preparation_items(workspace_id,run_id,root_id,asset_sha256,disposition,root_metadata,provenance,semantic_eligible,fingerprint)
    SELECT w,prep,root,asset,'eligible','{}','[]',true,asset FROM corpus`);
  await q(`INSERT INTO signal_workspace_embedding_runs(id,workspace_id,preparation_run_id,actor_user_id,input_revision,profile,config_digest,
    quote_digest,request_keys,hard_cap_micro_usd,estimated_upper_micro_usd,status,counts,worker_job_id,completed_at)
    SELECT emb,w,prep,actor,rev,jsonb_build_object('config_digest',digest,'provider','voyage','model','voyage-4-large','dimensions',1024,
      'input_type','document','truncation',false,'chunk_policy_version','corpus-text-chunks-v1','rate_micro_usd_per_million_tokens',120000),digest,digest,'{}',0,0,'completed',jsonb_build_object('eligible_roots',cnt),emb::text,now()
    FROM cuts JOIN (SELECT slot,count(*) cnt FROM roots GROUP BY slot) totals USING(slot)`);
  await q(`INSERT INTO signal_workspace_chunk_embeddings(workspace_id,config_digest,chunk_sha256,call_id,response_index,embedding)
    SELECT w,digest,asset,call,0,array_fill(0.03125::real,ARRAY[1024])::vector FROM corpus WHERE n<=$1`,[Math.round(430000*scale)]);
  await q(`INSERT INTO signal_classification_generations(id,workspace_id,taxonomy_profile_id,generation_key,generation_version,status,
    input_population_digest,identity_catalog_digest,denominator,operation_id,created_by_user_id,definition_digest,finalized_digest,finalized_at,
    input_contract,preparation_run_id,embedding_run_id,input_revision,input_snapshot,input_digest)
    SELECT gen,w,tax,'synthetic',1,'ready',digest,digest,cnt,gen_random_uuid(),actor,digest,digest,now(),
      'workspace-topic-classification-v1',prep,emb,rev,'{}',digest FROM cuts JOIN (SELECT slot,count(*) cnt FROM roots GROUP BY slot) totals USING(slot)`);
  await q(`INSERT INTO signal_topic_catalog_executions(id,workspace_id,taxonomy_profile_id,actor_user_id,intent,idempotency_key,request_digest,status,
    population_digest,identity_catalog_digest,definition_digest,denominator,generation_id,input_contract,embedding_run_id,preparation_run_id,
    input_revision,embedding_config_digest,input_snapshot,input_digest,expected_chunks,processed_roots,processed_chunks,completed_at)
    SELECT engine,w,tax,actor,'search',engine::text,digest,'ready',digest,digest,digest,cnt,gen,
      'workspace-topic-classification-v1',emb,prep,rev,digest,'{}',digest,cnt,cnt,cnt,now()
    FROM cuts JOIN (SELECT slot,count(*) cnt FROM roots GROUP BY slot) totals USING(slot)`);
  await q(`INSERT INTO signal_study_lexicon_matches(study_id,root_id)
    SELECT md5(mp::text||k)::uuid,root FROM corpus CROSS JOIN generate_series(1,2) k WHERE k=1 OR n<=$1`,[Math.round(283000*scale)]);
  await q(`INSERT INTO signal_semantic_review_projection_items(workspace_id,generation,mention_id,queue_state,published_at,platform,
    excerpt,candidate_resolution,context_hash,projection_hash)
    SELECT w,1,root,'unresolved',date '2026-09-01'+n%91,'Web',left(text_clean,320),'insufficient_context',digest,asset
    FROM corpus WHERE n<=$1`,[Math.round(437000*scale)]);
  await q(`INSERT INTO signal_provider_mention_observations(workspace_id,data_source_id,import_batch_id,mention_id,provider_key,
    provider_record_key_hash,provider_schema_version,provider_header_hash,observation_version,observation_hash,published_at,platform,provider_thread_key_hash,engagement_total,views_count)
    SELECT c.w,src,batch,root,'sentione','sha256:'||encode(sha256(convert_to('finalization-'||root,'UTF8')),'hex'),
    'sentione-csv-47-v1',c.digest,k,asset,date '2026-09-01'+n%91,'Web',
    CASE WHEN n%19<>0 THEN 'sha256:'||md5((n/4)::text)||md5((n/4)::text) END,n%73,n%400
    FROM corpus c JOIN cuts USING(slot) CROSS JOIN generate_series(1,2) k WHERE k=1 OR n<=$1`,[Math.round(156000*scale)]);
  await q(`INSERT INTO signal_mention_attributions(workspace_id,mention_id,data_source_id,import_batch_id,scope,entity_type,
    entity_id,attribution_source,policy_version)
    SELECT w,root,src,CASE WHEN k=1 THEN batch ELSE md5(batch::text)::uuid END,'primary_brand','brand',brand,'fixture','synthetic'
    FROM roots JOIN cuts USING(slot) CROSS JOIN generate_series(1,2) k WHERE slot>1 AND (k=1 OR n<=$1)`,[size+Math.round(108000*scale)]);
  console.log("SCALE_PREPARED");
  await q(`INSERT INTO signal_workspace_features(workspace_id,feature,enabled_by) SELECT w,'mass_labeling',actor FROM cuts ON CONFLICT DO NOTHING`);
  const catalog=Array.from({length:32},(_,i)=>({topic_key:"topic"+i,name:"Topic "+i,definition:"Synthetic definition "+i,definition_digest:sha(String(i))}));
  await q(`CREATE TEMP TABLE labeled AS SELECT *,row_number() OVER(PARTITION BY mp ORDER BY n)::int ord
    FROM corpus WHERE n<=$1`,[Math.round(299000*scale)]);
  await q(`INSERT INTO signal_mass_labeling_maps(id,workspace_id,source_engine_execution_id,preparation_run_id,input_revision,
    embedding_config_digest,map_digest,entity_context_digest,consolidation_artifact_id,consolidation_digest,assignments_artifact_id,
    assignments_digest,catalog,root_count,created_by_user_id)
    SELECT mp,w,engine,prep,rev,digest,digest,entity,gen_random_uuid(),digest,gen_random_uuid(),digest,$1,cnt,actor
    FROM cuts JOIN (SELECT slot,count(*) cnt FROM labeled GROUP BY slot) totals USING(slot)`,[JSON.stringify(catalog)]);
  await q(`INSERT INTO signal_mass_labeling_topics(workspace_id,map_id,topic_key,definition_digest,centroid,group_ids)
    SELECT w,mp,t->>'topic_key',t->>'definition_digest',array_fill(0.03125::real,ARRAY[1024])::vector,ARRAY['synthetic']
    FROM cuts CROSS JOIN jsonb_array_elements($1::jsonb) t`,[JSON.stringify(catalog)]);
  await q(`INSERT INTO signal_labeler_versions(id,kind,provider,model,prompt_digest,schema_digest,labeler_digest,identity)
    SELECT labeler,'mass_labeling','typesafe','jev-1.13.0',digest,digest,'sha256:'||md5(w::text)||md5(w::text),
    '{"params":{"request_version":"mass-labeling-jev-v2","category":"Synthetic"}}' FROM cuts`);
  await q(`INSERT INTO signal_labeling_runs(id,workspace_id,kind,labeler_version_id,preparation_run_id,entity_context_digest,status,estimated_micro_usd,
    idempotency_key,request_digest,actor_user_id,completed_at,entity_context_version_no)
    SELECT run,w,'mass_labeling',labeler,prep,entity,'completed',0,run::text,digest,actor,now(),1 FROM cuts`);
  await q(`INSERT INTO signal_mass_labeling_runs(workspace_id,map_id,run_id) SELECT w,mp,run FROM cuts`);
  await q(`INSERT INTO signal_mass_labeling_selections(workspace_id,map_id,selected_topic_keys,revision,selected_by_user_id)
    SELECT w,mp,$1,1,actor FROM cuts`,[catalog.map(t=>t.topic_key)]);
  await q(`INSERT INTO signal_mass_labeling_items(workspace_id,map_id,root_id,ordinal,input_digest,root_fingerprint,chunk_index,chunk_sha256,text,candidates)
    SELECT w,mp,root,ord,asset,asset,0,asset,text_clean,
      (SELECT jsonb_agg(jsonb_build_object('topic_key','topic'||((n+k)%32))) FROM generate_series(0,7) k)
    FROM labeled`);
  await q(`INSERT INTO signal_mass_labeling_root_segments(workspace_id,map_id,root_id,hashtag_only,promotion_probability,candidate_count)
    SELECT w,mp,root,n%29=0,CASE WHEN n%11=0 THEN .9 ELSE .1 END,8 FROM labeled`);
  await q(`INSERT INTO signal_mass_labeling_root_attributes(workspace_id,map_id,root_id,country,country_source,category_focus)
    SELECT w,mp,root,CASE WHEN n%4=0 THEN 'US' ELSE 'MX' END,'provider','about' FROM labeled`);
  await q(`INSERT INTO signal_mass_labeling_topic_probabilities(workspace_id,map_id,root_id,concept_key,candidate_ordinal,probability)
    SELECT w,mp,root,'topic'||((n+k)%32),k,CASE WHEN k=0 OR k=1 AND n%5=0 THEN .9 ELSE .1 END
    FROM labeled CROSS JOIN generate_series(0,7) k`);
  await q(`INSERT INTO signal_labeling_calls(id,run_id,workspace_id,provider,model,transport,custom_id,request_digest,request,inputs,status,reserved_micro_usd,
    settled_micro_usd,raw_sha256,raw_storage_key,raw_size_bytes,results_applied,budget_date,budget_timezone)
    SELECT call,run,w,'typesafe','jev-1.13.0','sync',call::text,asset,'{}','[]','settled',0,0,asset,'fixture',2,true,current_date,'UTC'
    FROM labeled WHERE n<=$1`,[Math.round(275000*scale)]);
  await q(`INSERT INTO signal_mass_labeling_results(workspace_id,map_id,root_id,run_id,call_id,status,probabilities)
    SELECT w,mp,root,run,call,'labeled','{"spam":{"noul":0.1},"relevance":{"noul":0.9},"voice":{"choice":"individual","noul":0.9},"trigger_barrier":{"choice":"trigger","probabilities":{"trigger":0.9}},"promotion":{"noul":0.1}}'::jsonb - $2::text[]
    FROM labeled WHERE n<=$1`,[Math.round(275000*scale),legacyRelevance ? [] : ['relevance','spam']]);
  const interests=Array.from({length:5},(_,n)=>({key:"study"+n,name:"Subject "+n,definition:"Synthetic subject "+n,active:true}));
  await q(`INSERT INTO signal_mass_labeling_study_policies(workspace_id,revision,category,lexicon_terms,candidate_language,
    interests,lexicon_provenance,created_by_user_id) SELECT w,1,'Synthetic',ARRAY['synthetic'],'en',$1,'analyst',actor FROM cuts`,[JSON.stringify(interests)]);
  await q(`INSERT INTO signal_mass_labeling_study_interest_results(workspace_id,map_id,interest_key,definition_digest,root_id,input_digest,
    probability,request_digest,response_digest,usage,created_by_user_id)
    SELECT w,mp,'study'||(k-1),($1::text[])[k],root,asset,CASE WHEN n%5=k-1 THEN .91 ELSE .08 END,digest,asset,'{}',actor
    FROM labeled CROSS JOIN generate_series(1,5) k WHERE n<=$2`,[interests.map(massLabelingStudyInterestDigestV1),Math.round(260000*scale)]);
  await q(`INSERT INTO signal_mass_labeling_category_matches(workspace_id,policy_revision,root_id,matched)
    SELECT w,1,root,n%7<>0 FROM labeled`);
  console.log("SCALE_CLASSIFIED");
  const {configuration,configuration_digest} = await signalListeningInternalsV1.compose(client,f.workspace,[{
    key:"use",text:"Synthetic use",active:true,scope:"all",origin:"brand_os",human_locked:false,
    options:[{key:"yes",definition:"In use"},{key:"other",definition:"Other"}]}]);
  const choice=compileSignalListeningConfigurationV1(configuration).choices[0]!;
  await q(`INSERT INTO signal_listening_configurations(id,workspace_id,revision,configuration,configuration_digest,provenance)
    SELECT cfg,w,1,$1,$2,'migration' FROM cuts`,[JSON.stringify(configuration),configuration_digest]);
  await q(`INSERT INTO signal_listening_cycles(id,workspace_id,base_map_id,configuration_id,lexicon_revision,policy,status,cap_micro_usd,completed_at)
    SELECT cy,w,mp,cfg,1,'{"approval":0.7}','completed',1,now() FROM cuts`);
  await q(`INSERT INTO signal_listening_rounds(id,cycle_id,workspace_id,round_no,step,catalog)
    SELECT rnd,cy,w,1,'reviewed',$1 FROM cuts`,[JSON.stringify(catalog.map(t=>({...t,theme_key:"group",domain:"category",
      localization:{original_language:"en",original:{name:t.name,definition:t.definition},en:{name:t.name,definition:t.definition},
        es:{name:t.name,definition:t.definition}}}))) ]);
  await q(`INSERT INTO signal_listening_runs(id,workspace_id,kind,plan,status,cap_micro_usd,completed_at)
    SELECT listen,w,'listening','{}','completed',1,now() FROM cuts`);
  await q(`INSERT INTO signal_listening_questions(workspace_id,question_digest,kind,model,wire,label)
    SELECT w,CASE WHEN k=0 THEN $1 ELSE 'sha256:'||md5(k::text)||md5(k::text) END,
    CASE WHEN k=0 THEN 'choice' ELSE 'noul' END,'jev-1.13.0','{}',CASE WHEN k=0 THEN 'question:use' ELSE 'topic'||(k-1) END
    FROM cuts CROSS JOIN generate_series(0,32) k`,[choice.question_digest]);
  await q(`INSERT INTO signal_listening_round_topics(round_id,topic_key,question_id)
    SELECT rnd,label,id FROM cuts JOIN signal_listening_questions ON workspace_id=w WHERE kind='noul'`);
  await q(`INSERT INTO signal_listening_answers(workspace_id,question_id,root_id,input_sha,probability,choice,run_id)
    SELECT w,id,root,decode(substr(asset,8),'hex'),CASE WHEN label='topic'||(n%32) THEN .9 ELSE .1 END,
      CASE WHEN kind='choice' THEN CASE WHEN n%3=0 THEN 'yes' ELSE 'other' END END,listen
    FROM labeled JOIN signal_listening_questions ON workspace_id=w
    WHERE n<=$1 OR label IN ('topic0','topic1','topic2','topic3','topic4','topic5','topic6','topic7','topic8','topic9','topic10','topic11','question:use')`,[size]);
  await q("COMMIT");
  return {...f,workspaces:[f,...backgrounds].map(row=>row.workspace)};
}
