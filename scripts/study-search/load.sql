\set ON_ERROR_STOP on
\timing on
BEGIN;
SET LOCAL maintenance_work_mem='256MB';
SELECT set_config('byf.lo',:lo::text,true);
DO $$ BEGIN IF inet_client_addr() IS NOT NULL OR NOT EXISTS(SELECT FROM study_search_fixture) OR current_database()<>'noisia_mfp_ci' OR (SELECT count(*) FROM signal_studio_roots)<>current_setting('byf.lo')::int THEN RAISE EXCEPTION 'fixture'; END IF; END $$;
SET LOCAL session_replication_role=replica;
CREATE TEMP TABLE bulk ON COMMIT DROP AS SELECT *, 'sha256:'||encode(sha256(convert_to(body,'UTF8')),'hex') asset
FROM (SELECT n,gen_random_uuid() root, '2026-01-01T12:00Z'::timestamptz+(n%365)*interval '1 day' dt,
CASE WHEN n%4=0 THEN 'Rostizado al horno ' ELSE 'otro ' END||repeat('contenido de prueba en español para ilustrar la espera del pedido en la fila de la sucursal ',CASE WHEN n%4=0 THEN 14 ELSE 39 END)||n body
FROM generate_series(:lo+1,:hi) n) t;
INSERT INTO mentions(id,workspace_id,data_source_id,source_file_id,canonical_mention_id,
provider_record_id,external_id,source_system,text_hash,text_clean,text_clean_sha256,text_length,published_at,platform,inclusion_status,quality_score)
SELECT root,w,src,batch,root,root::text,root::text,'listening_csv',substr(asset,8),body,asset,length(body),dt,'Web','included',7 FROM bulk,study_search_fixture;
INSERT INTO signal_mass_labeling_items(workspace_id,map_id,root_id,ordinal,input_digest,root_fingerprint,chunk_index,chunk_sha256,text,candidates)
SELECT w,mp,root,n,asset,asset,0,asset,body,'[{"topic_key":"topic1"}]' FROM bulk,study_search_fixture;
INSERT INTO signal_mass_labeling_root_attributes(workspace_id,map_id,root_id,country,country_source,category_focus)
SELECT w,mp,root,'MX','provider','about' FROM bulk,study_search_fixture;
INSERT INTO signal_studio_roots(workspace_id,root_id,published_at,lang,raw_platform,metrics,evidence,resolution_state,conversation_segment,
category_focus,names_category,relevance,has_concept,terms,population_hash,text_valid,llm,interactions,views)
SELECT w,root,dt,'es','Web',true,true,'resolved','conversation','about',true,'relevant',true,'{}',n,true,true,n,n*3 FROM bulk,study_search_fixture;

INSERT INTO signal_listening_answers(workspace_id,question_id,root_id,input_sha,probability,choice,run_id)
SELECT w,q.id,i.root_id,decode(substr(i.input_digest,8),'hex'),1,'individual',run.id FROM study_search_fixture
JOIN signal_mass_labeling_items i ON i.workspace_id=w AND i.map_id=mp AND i.ordinal>:lo
JOIN signal_listening_questions q ON q.workspace_id=w AND q.label='voice'
JOIN signal_listening_runs run ON run.workspace_id=w;

INSERT INTO signal_mention_import_memberships(workspace_id,mention_id,import_batch_id,data_source_id)
SELECT w,root_id,batch,src from signal_mass_labeling_items,study_search_fixture WHERE map_id=mp and ordinal>:lo;
INSERT INTO signal_import_root_facts(workspace_id,root_id,published_at,lang,platform,metrics,evidence,text_valid,population_hash)
SELECT workspace_id,root_id,published_at,lang,raw_platform,metrics,evidence,text_valid,population_hash from signal_studio_roots where interactions>:lo on conflict do nothing;
COMMIT;
ANALYZE;
select count(*),count(distinct date_trunc('month',published_at)) months,count(*) filter(where text_clean ilike '%rostizado%') hits from mentions where workspace_id=(select w from study_search_fixture);
