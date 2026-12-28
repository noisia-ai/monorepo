import { claimExport, enqueueExport, exportStatus, finishExport } from "../conversation-exports";
import { consumeTopicRefresh, seedTopicRefresh, nextTopicRefresh } from "../signal-topic-refresh";
import { rebuildTopicFacts } from "../signal-topic-facts";
import { applySignalDisplayEditV1 } from "../signal-listening-display";
import assert from "node:assert/strict";
import test from "node:test";
import type { Pool, PoolClient } from "pg";
import { createProcessingPolicyIdentitiesV1 } from "./signal-processing-policy.fixture";
import { readTopicsDashboard } from "../signal-topics-dashboard";
import { mapHandle } from "../signal-listening-public";
import { readSignalDisplayMapV1, readSignalDisplayMentionsV1, readSignalTopicDetailStatsV1 } from "../signal-listening-display";

test("topic detail uses the map's cut and live display rights, deduplicates and isolates workspaces", {
  skip: process.env.NOISIA_MFP_PG_CI !== "true"
}, async () => {
  const { openDatabase } = await import(new URL("../../../scripts/dev-corpus/guard.mjs", import.meta.url).href);
  const pool: Pool = await openDatabase();
  const raw = await pool.connect();
  try {
    await raw.query("BEGIN");
    const { first, second, actors } = await createProcessingPolicyIdentitiesV1({ database: pool, scoped: raw });
    // Real workspace and grants. Shadow only the generated inputs and their provenance, in this session.
    await raw.query("SET LOCAL search_path=pg_temp,public,extensions");
    await raw.query("CREATE TEMP TABLE fixture AS SELECT $1::uuid w,gen_random_uuid() m,gen_random_uuid() c,gen_random_uuid() r,gen_random_uuid() b,gen_random_uuid() q", [first.workspace_id]);
    await raw.query(`
      CREATE TEMP TABLE signal_mass_labeling_maps AS SELECT w workspace_id,m id,NULL::uuid family_map_id,4001 root_count FROM fixture;
      CREATE TEMP TABLE signal_mass_labeling_selections(workspace_id uuid,map_id uuid);
      CREATE TEMP TABLE signal_listening_cycles AS SELECT w workspace_id,c id,m base_map_id,now() completed_at,'completed' status,'{"approval":0.5}'::jsonb policy FROM fixture;
      CREATE TEMP TABLE signal_listening_rounds AS SELECT c cycle_id,r id,1 round_no,NULL::jsonb review,
        '[{"theme_key":"group","name":{"en":"Group","es":"Grupo"}}]'::jsonb themes,
        (SELECT jsonb_agg(jsonb_build_object('topic_key',k,'theme_key','group','domain','category','localization',
          '{"original":{"name":"A","definition":"A"},"en":{"name":"A","definition":"A"},"es":{"name":"A","definition":"A"}}'::jsonb))
          FROM unnest(ARRAY['one','two']) k) catalog FROM fixture;
      CREATE TEMP TABLE signal_listening_round_topics AS SELECT r round_id,q question_id,'one' topic_key FROM fixture;
      CREATE TEMP TABLE signal_listening_answer_overrides(cycle_id uuid,question_id uuid,root_id uuid,input_sha bytea,belongs boolean);
      CREATE TEMP TABLE signal_listening_human_edits(id uuid,workspace_id uuid,root_id uuid,topic_key text,operation text,payload jsonb,created_at timestamptz);
      CREATE TEMP TABLE mentions AS SELECT n, w workspace_id,md5(n::text)::uuid id,md5(n::text)::uuid canonical_mention_id,
        CASE WHEN n%4=0 THEN 'Web' ELSE 'Other' END platform,NULL::text resolved_platform,'included' inclusion_status,
        timestamptz '2026-12-02 02:00:00+00' + (n%2) * interval '1 day' published_at,CASE WHEN n=1 THEN 'javascript:forbidden' END url,
        'es'::text language,'Ficticio'::text source_author_label,
        CASE WHEN n=2 THEN '{"row":{"views":"30"}}'::jsonb ELSE '{}'::jsonb END raw_metadata,
        CASE WHEN n=1 THEN '{"interactions":"14","likes":50}'::jsonb WHEN n=2 THEN '"bad"'::jsonb ELSE '{"likes":1,"shares":1}'::jsonb END engagement FROM fixture,generate_series(1,4001) n;
      CREATE TEMP TABLE signal_mass_labeling_items AS SELECT workspace_id,m map_id,id root_id,'sha256:aa' input_digest,'Text' text FROM pg_temp.mentions,fixture;
      CREATE TEMP VIEW signal_map_items_v1 AS SELECT * FROM pg_temp.signal_mass_labeling_items;
      CREATE TEMP TABLE signal_listening_answers AS SELECT workspace_id,q question_id,id root_id,decode('aa','hex') input_sha,0.9::real probability FROM pg_temp.mentions,fixture WHERE n<=4000;
      INSERT INTO pg_temp.signal_listening_human_edits SELECT gen_random_uuid(),workspace_id,id,'two','add_label','{}',now() FROM pg_temp.mentions WHERE n IN (1,4001);
      CREATE TEMP TABLE signal_mass_labeling_root_attributes AS SELECT m map_id,id root_id,CASE WHEN n<=2000 THEN 'MX' ELSE 'CA' END country,
        CASE WHEN n<=1000 THEN 'about' ELSE 'passing' END category_focus FROM pg_temp.mentions,fixture;
      -- Match the actual primary key in 0307. Otherwise the legacy lateral join scans a heap once per root.
      ALTER TABLE pg_temp.signal_mass_labeling_root_attributes ADD PRIMARY KEY(map_id,root_id);
      CREATE TEMP VIEW signal_map_attributes_v1 AS SELECT * FROM pg_temp.signal_mass_labeling_root_attributes;
      CREATE TEMP TABLE signal_mass_labeling_root_segments AS SELECT workspace_id,m map_id,id root_id,CASE WHEN n<=500 THEN 'conversation' ELSE 'advertising' END conversation_segment FROM pg_temp.mentions,fixture;
      CREATE TEMP VIEW signal_map_segments_v1 AS SELECT * FROM pg_temp.signal_mass_labeling_root_segments;
      ALTER TABLE pg_temp.signal_mass_labeling_root_segments ADD PRIMARY KEY(map_id,root_id);
      CREATE TEMP TABLE data_sources AS SELECT w workspace_id,q id,'active' status FROM fixture;
      CREATE TEMP TABLE import_batches AS SELECT w workspace_id,b id,q data_source_id,'completed' status FROM fixture;
      CREATE TEMP TABLE signal_mention_import_memberships AS SELECT w workspace_id,b import_batch_id,q data_source_id,id mention_id FROM pg_temp.mentions,fixture;
      CREATE TEMP TABLE signal_provenance_policy_bindings AS SELECT w workspace_id,c id,q data_source_id,b import_batch_id,r licensing_policy_id,m retention_policy_id,
        'active' status,now() effective_from,NULL::timestamptz effective_to,1 binding_version FROM fixture;
      CREATE TEMP TABLE signal_licensing_policies AS SELECT w workspace_id,r id,'active' status,now() effective_from,NULL::timestamptz effective_to FROM fixture;
      CREATE TEMP TABLE signal_retention_policies AS SELECT w workspace_id,m id,'active' status,'allowed' retention_state,'indefinite' retention_mode,
        NULL::timestamptz retain_until,now() effective_from,NULL::timestamptz effective_to FROM fixture;
      CREATE TEMP TABLE signal_licensing_policy_usages AS SELECT w workspace_id,r licensing_policy_id,p usage_purpose,'allowed' decision
        FROM fixture,unnest(ARRAY['client-derived-metrics','client-mention-list','client-text-or-excerpt']) p;`);
    // Keep each entrypoint inside the outer rollback, with temporary relations first.
    let cachedReads=0,slowReads=0;
    const query = (sql: string, values?: unknown[]) => {
      if (sql.includes("filtered AS MATERIALIZED")) {
        if (sql.includes("signal_topic_facts")) cachedReads++;
        else slowReads++;
      }
      if (sql.startsWith("SET LOCAL search_path")) return raw.query("SET LOCAL search_path=pg_temp,public,extensions");
      if (/^(BEGIN|COMMIT|ROLLBACK|SET TRANSACTION)/u.test(sql)) return raw.query("SELECT 1");
      return raw.query(sql, values);
    };
    const scoped = { query, release() {} } as unknown as PoolClient;
    const database = { connect: async () => scoped, query } as unknown as Pool;
    const detail = mapHandle(first.workspace_id, "t", "one");
    const access = { database, workspace_id: first.workspace_id, actor_user_id: actors.firstAdmin, detail,
      attributes: { category_focus: ["about" as const, "passing" as const] } };
    const start = performance.now();
    const stats = await readSignalTopicDetailStatsV1(access);
    const elapsed = performance.now() - start;
    console.log("MAP_DETAIL_MS", elapsed.toFixed(1));
    assert.equal(stats.total, 4000);
    assert.equal(stats.shareOfMap, 4000 / 4001);
    assert.deepEqual(stats.platforms, [{ label: "Other", value: 3000 }, { label: "Web", value: 1000 }]);
    assert.equal(stats.daily.length, 2);
    assert.equal((await readSignalDisplayMapV1({ ...access, team: false })).themes[0]!.topics[0]!.mentions, stats.total);
    assert.equal((await readSignalTopicDetailStatsV1({ ...access, detail: mapHandle(first.workspace_id, "g", "group") })).total, 4001);
    assert.equal((await readSignalTopicDetailStatsV1({ ...access, attributes: { ...access.attributes, countries: ["MX"] } })).total, 2000);
    assert.equal((await readSignalTopicDetailStatsV1({ ...access, attributes: { category_focus: ["about"] } })).total, 1000);
    assert.equal((await readSignalTopicDetailStatsV1({ ...access, segment: "conversation",
      period: { date_from: "2026-12-01", date_to: "2026-12-01", timezone: "America/Mexico_City" } })).total, 250);
    for (const actor_user_id of [actors.secondAdmin, actors.foreignAdmin, actors.suspended])
      await assert.rejects(readSignalTopicDetailStatsV1({ ...access, actor_user_id }), /listening_forbidden/);
    await assert.rejects(readSignalTopicDetailStatsV1({ ...access, workspace_id: second.workspace_id }), /listening_forbidden/);
    assert.equal((await readSignalTopicDetailStatsV1({ ...access, workspace_id: second.workspace_id, actor_user_id: actors.secondAdmin })).total, 0);
    const page = () => readSignalDisplayMentionsV1({ ...access, topic_key: detail, offset: 3999 });
    assert.equal((await page()).mentions.length, 1);
    const request = {database, workspace_id:first.workspace_id,actor_user_id:actors.firstAdmin,timezone:"UTC",
      range:{from:"2026-12-02",to:"2026-12-03"},compare:{from:"2026-12-02",to:"2026-12-02"},passing:true};
    const checkIncomplete = async () => {
      await raw.query("SAVEPOINT incomplete");
      await raw.query("DELETE FROM pg_temp.signal_mass_labeling_root_segments WHERE root_id=(SELECT id FROM pg_temp.mentions WHERE n=1)");
      await assert.rejects(readTopicsDashboard(request), {code:"workspace_topics_materialization_incomplete",status:503});
      await raw.query("ROLLBACK TO SAVEPOINT incomplete");
    };
    await checkIncomplete();
    assert.equal((await readTopicsDashboard(request)).current.mentions,500,"exclude advertising");
    await raw.query("UPDATE pg_temp.signal_mass_labeling_root_segments SET conversation_segment='conversation'");
    await raw.query("SAVEPOINT unassigned");
    await raw.query("DELETE FROM pg_temp.signal_listening_human_edits WHERE root_id=(SELECT id FROM pg_temp.mentions WHERE n=4001)");
    const partial=await readTopicsDashboard(request);
    assert.equal(partial.current.mentions,4001);
    assert.equal(partial.groups[0]!.current.mentions,4000);
    await raw.query("ROLLBACK TO SAVEPOINT unassigned");
    const dashboard=await readTopicsDashboard(request);
    assert.equal(dashboard.map_status,"ready");
    assert.equal(dashboard.current.mentions,4001);
    assert.equal(dashboard.groups[0]!.current.mentions,4001);
    assert.equal(dashboard.groups[0]!.topics[0]!.current.mentions,4000);
    assert.equal(dashboard.previous?.mentions,2000);
    assert.equal(dashboard.current.interactions,4000 * 2 + 12);
    assert.equal((await readTopicsDashboard({...request,passing:false})).current.mentions,1000);
    assert.equal((await readTopicsDashboard({...request,countries:["MX"],networks:["Web"],language:"es",author:"Ficticio"})).current.mentions,500);
    const sorted=await readTopicsDashboard({...request,detail,sort:"engagement"});
    assert.equal(sorted.mentions[0]!.interactions,14);
    assert.equal(sorted.mentions[0]!.url,null);
    assert.equal(sorted.more,true);
    const bundled = await readTopicsDashboard({...request,preview:detail,sort:"engagement"});
    assert.deepEqual(bundled.preview?.mentions, sorted.mentions);
    assert.equal("views" in sorted.mentions[0]!,false);
    const last = await readTopicsDashboard({...request,detail,sort:"engagement",offset:3999});
    assert.equal(last.mentions[0]?.views,30);
    const mention = (await raw.query("SELECT id FROM pg_temp.mentions WHERE n=1")).rows[0].id;
    assert.equal(sorted.mentions[0]!.editKey,mapHandle(first.workspace_id,"m",mention));
    const reader = await readTopicsDashboard({...request,detail,actor_user_id:actors.viewer});
    assert.equal(reader.editable,false);
    assert.equal(reader.mentions.length,10);
    assert.ok(reader.mentions.every(m => !("editKey" in m)));
    assert.doesNotMatch(JSON.stringify(reader),/root_id|editKey|[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-/u);
    assert.equal((await readTopicsDashboard({...request,detail,offset:3999})).mentions.length,1);
    assert.doesNotMatch(JSON.stringify(sorted),/workspace_id|topic_key|cycle_id|root_id|[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-/u);
    await assert.rejects(readTopicsDashboard({...request,detail:mapHandle(second.workspace_id,"t","one")}),/listening_topic_unavailable/);
    for (const actor_user_id of [actors.suspended,actors.foreignAdmin,actors.secondAdmin])
      await assert.rejects(readTopicsDashboard({...request,actor_user_id}),/listening_forbidden/);

    await raw.query("SAVEPOINT parity");
    const checks = [
      {...request,passing:false,compare:null}, {...request,range:null}, {...request,timezone:"America/Mexico_City"},
      {...request,range:{from:"2026-12-01",to:"2026-12-02"}}, {...request,compare:{from:"2026-11-30",to:"2026-12-03"}},
      {...request,networks:["Web"]}, {...request,countries:["MX"]}, {...request,language:"es"},
      {...request,author:"Ficticio"}, {...request,author:"missing"}, request, {...request,detail},
      {...request,detail,sort:"engagement" as const}, {...request,detail,offset:10},
      {...request,detail,actor_user_id:actors.viewer}, {...request,actor_user_id:actors.viewer},
    ];
    const reference=[];
    for(const input of checks) reference.push(await readTopicsDashboard(input));
    assert.equal(cachedReads,0);
    assert.ok((await raw.query("SELECT 1 FROM signal_map_refresh_queue WHERE workspace_id=$1 AND revision>completed_revision",[first.workspace_id])).rows.length);
    assert.equal(await consumeTopicRefresh(raw,first.workspace_id),"built");
    await raw.query("SET LOCAL enable_nestloop=on");
    const beforeCached=slowReads;
    for (const [i,input] of checks.entries()) assert.deepEqual(await readTopicsDashboard(input),reference[i]);
    await checkIncomplete();
    assert.equal(cachedReads,checks.length);
    assert.equal(slowReads,beforeCached);
    const target = { workspace_id: first.workspace_id, actor_id: actors.firstAdmin };
    const filters = { range: request.range, timezone: "UTC", passing: true, countries: ["MX"], networks: ["Web"], language: "es", author: "Ficticio" };
    const spec = { source: "topics", format: "xlsx", locale: "es", filters } as const;
    for (const actor_id of [actors.suspended, actors.alias, actors.readGrant, actors.commentGrant, actors.viewer, actors.secondAdmin, actors.foreignAdmin]) {
      assert.equal(await enqueueExport(database, {...target, actor_id}, spec), null);
    }
    const queuedExport = await enqueueExport(database, target, spec);
    assert.ok(queuedExport?.ticket);
    const job = await claimExport(database);
    assert.equal(job?.ticket, queuedExport.ticket);
    assert.ok(job && job.audience === "client_admin");
    const evidenceCount = async () => {
      let count = -1;
      await readTopicsDashboard({...request,...filters,readOnly:true}, {sink:async (client,_map,sql,params)=>{
        const result = await client.query(sql,params);
        count = result.rows.length;
        assert.ok(result.rows.every(row=>row.country==="MX" && row.platform==="Web"));
      }});
      return count;
    };
    assert.equal(await evidenceCount(),500);
    const bytes = Buffer.from("synthetic");
    assert.equal(await finishExport(database,job,bytes),true);
    const ready = await exportStatus(database,target,job.ticket);
    assert.ok(ready && "signature" in ready && ready.signature && ready.until);
    const proof = {signature:ready.signature,until:ready.until};
    assert.deepEqual(await exportStatus(database,target,job.ticket,proof),{bytes,format:"xlsx"});
    assert.equal(await exportStatus(database,target,job.ticket,{...proof,until:proof.until+1}),null);
    assert.equal(await exportStatus(database,target,job.ticket,{...proof,signature:"0".repeat(64)}),null);
    assert.equal(await exportStatus(database,{...target,actor_id:actors.internal},job.ticket,proof),null);
    assert.equal(await exportStatus(database,{workspace_id:second.workspace_id,actor_id:actors.secondAdmin},job.ticket,proof),null);
    await raw.query("SAVEPOINT export_grant");
    await raw.query("UPDATE user_brand_access SET revoked_at=now() WHERE user_id=$1",[target.actor_id]);
    assert.equal(await exportStatus(database,target,job.ticket,proof),null);
    await raw.query("ROLLBACK TO SAVEPOINT export_grant");
    const future={...request,range:{from:"2026-12-12",to:"2026-12-13"},compare:{from:"2026-12-12",to:"2026-12-12"}};
    assert.equal((await readTopicsDashboard(future)).current.mentions,0);
    assert.deepEqual(await readTopicsDashboard({...future,endAtLast:"previous"}),dashboard);
    assert.equal((await readTopicsDashboard({...future,endAtLast:"year"})).previous!.mentions,0);
    assert.equal((await readTopicsDashboard({...future,endAtLast:"fixed"})).previous!.mentions,0);
    const bundle=await readTopicsDashboard({...request,preview:detail,actor_user_id:actors.viewer});
    assert.deepEqual(bundle.preview,{topic:reader.groups[0]!.topics[0],mentions:reader.mentions,more:reader.more});
    assert.doesNotMatch(JSON.stringify(bundle),/root_id|editKey|[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-/u);
    await assert.rejects(readTopicsDashboard({...request,actor_user_id:actors.secondAdmin}), /listening_forbidden/);
    await raw.query("UPDATE pg_temp.signal_retention_policies SET retention_mode='until',retain_until=now()+interval '1 minute'");
    assert.equal((await readTopicsDashboard(request)).current.mentions,4001);
    assert.equal(slowReads,beforeCached);
    await raw.query("UPDATE pg_temp.signal_retention_policies SET retain_until=now()-interval '1 minute'");
    const denied=await readTopicsDashboard({...request,detail});
    assert.equal(denied.current.mentions,0);
    assert.deepEqual(denied.mentions,[]);
    assert.equal(slowReads,beforeCached+1);
    assert.equal(await exportStatus(database,target,job.ticket,proof),null);
    assert.equal(await evidenceCount(),0);
    await raw.query("ROLLBACK TO SAVEPOINT parity");
    await raw.query("SAVEPOINT queue_check");
    await seedTopicRefresh(database);
    const workspace = first.workspace_id;
    const consumeSelected=async()=>{
      const task=await nextTopicRefresh(database);
      assert.deepEqual(task,{workspace_id:workspace,step:"rebuildTopicFacts"});
      return consumeTopicRefresh(raw,workspace,undefined,task!.step);
    };
    assert.equal(await consumeSelected(),"built");
    assert.equal((await nextTopicRefresh(database))?.workspace_id,undefined);
    const queued = async () => (await raw.query("SELECT 1 FROM signal_map_refresh_queue WHERE workspace_id=$1",[workspace])).rowCount;
    assert.equal(await queued(),0);
    await raw.query("INSERT INTO signal_map_refresh_queue(workspace_id,reason) VALUES($1,'membership')",[workspace]);
    assert.equal((await nextTopicRefresh(database,[{workspace_id:workspace,step:"refreshStudioMap",cooling:true}]))?.step,"rebuildTopicFacts");
    assert.equal(await nextTopicRefresh(database,[{workspace_id:workspace,step:"rebuildTopicFacts",cooling:true}]),undefined);
    assert.equal((await nextTopicRefresh(database))?.workspace_id,workspace);
    assert.equal(await consumeSelected(),"built");
    assert.equal(await queued(),0);
    assert.equal(await consumeTopicRefresh(raw,workspace),"current");
    await raw.query("INSERT INTO signal_map_refresh_queue(workspace_id,reason,completed_revision) VALUES($1,'membership',1)",[workspace]);
    assert.equal(await consumeSelected(),"built");
    assert.equal(await queued(),0);
    await raw.query("UPDATE signal_topic_fact_states SET served_at=now()-interval '8 days' WHERE workspace_id=$1",[workspace]);
    assert.equal(await consumeSelected(),"expired");
    assert.equal((await raw.query("SELECT 1 FROM signal_topic_facts WHERE workspace_id=$1",[workspace])).rows.length,0);
    await seedTopicRefresh(database);
    assert.equal((await nextTopicRefresh(database))?.workspace_id,undefined);
    await raw.query("ROLLBACK TO SAVEPOINT queue_check");

    // Same temporary workspace, input and rights for both readers. Keep the smaller fixture intact afterwards.
    await raw.query("SAVEPOINT large_cut");
    await raw.query(`
      INSERT INTO pg_temp.mentions SELECT n,w,md5(n::text)::uuid,md5(n::text)::uuid,
        CASE n%3 WHEN 0 THEN 'Web' WHEN 1 THEN 'Other' ELSE 'News' END,NULL,'included',
        timestamptz '2026-12-02 02:00:00+00'+(n%30)*interval '1 day',NULL,'es','Ficticio','"2"'::jsonb
        FROM fixture,generate_series(4002,30000) n;
      UPDATE pg_temp.signal_mass_labeling_maps SET root_count=30000;
      INSERT INTO pg_temp.signal_mass_labeling_items SELECT workspace_id,m,id,'sha256:aa','Synthetic' FROM pg_temp.mentions,fixture WHERE n>4001;
      INSERT INTO pg_temp.signal_listening_answers SELECT workspace_id,q,id,decode('aa','hex'),0.9 FROM pg_temp.mentions,fixture WHERE n>4001;
      INSERT INTO pg_temp.signal_mass_labeling_root_attributes SELECT m,id,'MX','about' FROM pg_temp.mentions,fixture WHERE n>4001;
      INSERT INTO pg_temp.signal_mass_labeling_root_segments SELECT workspace_id,m,id,'conversation' FROM pg_temp.mentions,fixture WHERE n>4001;
      INSERT INTO pg_temp.signal_mention_import_memberships SELECT w,b,q,id FROM pg_temp.mentions,fixture WHERE n>4001;
      ANALYZE pg_temp.mentions;
      ANALYZE pg_temp.signal_listening_answers;
      ANALYZE pg_temp.signal_mass_labeling_items;
      ANALYZE pg_temp.signal_mass_labeling_root_attributes;
      ANALYZE pg_temp.signal_mention_import_memberships;`);
    const bench={...request,range:{from:"2026-12-02",to:"2026-12-31"},compare:{from:"2026-11-02",to:"2026-12-01"}};
    const before=performance.now();
    const old=await readSignalDisplayMapV1({...access,team:false});
    const beforeDetail=performance.now();
    const oldStats=await readSignalTopicDetailStatsV1(access);
    await readSignalDisplayMentionsV1({...access,topic_key:detail});
    const startOverview=performance.now();
    const overview=await readTopicsDashboard(bench);
    const startDetail=performance.now();
    const focused=await readTopicsDashboard({...bench,detail});
    const end=performance.now();
    console.log("TOPICS_30000_MS",...[beforeDetail-before,startOverview-beforeDetail,startDetail-startOverview,end-startDetail].map(v=>v.toFixed(1)));
    assert.equal(overview.current.mentions,30000);
    assert.equal(overview.groups[0]!.topics[0]!.current.mentions,old.themes[0]!.topics[0]!.mentions);
    assert.equal(focused.groups[0]!.topics[0]!.current.mentions,oldStats.total);
    assert.equal(focused.mentions.length,10);
    assert.ok(startDetail-startOverview<2000,"overview under two seconds");
    assert.ok(end-startDetail<1000,"detail including excerpts under one second");
    // Exercise the actual expensive join before any fact exists. Each root gets 35 distinct
    // questions from the 47-topic catalog. One or two answers are positive, not all 35.
    await raw.query(`
      SET LOCAL statement_timeout='180s';
      ALTER TABLE pg_temp.signal_listening_human_edits ADD COLUMN created_by_user_id uuid,
        ALTER COLUMN id SET DEFAULT gen_random_uuid(), ALTER COLUMN created_at SET DEFAULT clock_timestamp();
      INSERT INTO pg_temp.mentions SELECT n,w,md5(n::text)::uuid,md5(n::text)::uuid,
        (ARRAY['Web','News','Other','x','Forum'])[1+n%5],NULL,'included',
        timestamptz '2026-10-01 02:00:00+00'+(n%90)*interval '1 day',NULL,
        CASE WHEN n%7=0 THEN 'en' ELSE 'es' END,'Ficticio','"3"'::jsonb
        FROM fixture,generate_series(30001,90000) n;
      UPDATE pg_temp.signal_mass_labeling_maps SET root_count=90000;
      INSERT INTO pg_temp.signal_mass_labeling_items SELECT workspace_id,m,id,'sha256:aa','Synthetic' FROM pg_temp.mentions,fixture WHERE n>30000;
      INSERT INTO pg_temp.signal_mass_labeling_root_attributes SELECT m,id,'MX','about' FROM pg_temp.mentions,fixture WHERE n>30000;
      INSERT INTO pg_temp.signal_mass_labeling_root_segments SELECT workspace_id,m,id,'conversation' FROM pg_temp.mentions,fixture WHERE n>30000;
      INSERT INTO pg_temp.signal_mention_import_memberships SELECT w,b,q,id FROM pg_temp.mentions,fixture WHERE n>30000;
      CREATE UNIQUE INDEX ON pg_temp.mentions(workspace_id,id);
      CREATE UNIQUE INDEX ON pg_temp.signal_mass_labeling_items(map_id,root_id);
      UPDATE pg_temp.signal_listening_rounds SET round_no=10,
        themes=(SELECT jsonb_agg(jsonb_build_object('theme_key','group'||g,'name',jsonb_build_object('en','Group '||g,'es','Grupo '||g))) FROM generate_series(0,6) g),
        catalog=(SELECT jsonb_agg(jsonb_build_object('topic_key','topic'||k,'theme_key','group'||(k%7),'domain','category',
          'localization',jsonb_build_object('en',jsonb_build_object('name','Topic '||k,'definition','A'),
            'es',jsonb_build_object('name','Tema '||k,'definition','A')))) FROM generate_series(0,46) k);
      INSERT INTO pg_temp.signal_listening_rounds SELECT c,gen_random_uuid(),i,NULL,'[]','[]' FROM fixture,generate_series(1,9) i;
      TRUNCATE pg_temp.signal_listening_round_topics,pg_temp.signal_listening_answers;
      INSERT INTO pg_temp.signal_listening_round_topics SELECT r,md5('q'||i)::uuid,'topic'||i FROM fixture,generate_series(0,46) i;
      INSERT INTO pg_temp.signal_listening_answers
        SELECT workspace_id,md5('q'||((n+i)%47))::uuid,id,decode('aa','hex'),
          CASE WHEN i=0 OR (i=3 AND n%11=0) THEN 0.9 ELSE 0.1 END
        FROM pg_temp.mentions CROSS JOIN generate_series(0,34) i;
      CREATE UNIQUE INDEX ON pg_temp.signal_listening_answers(question_id,root_id);
      CREATE INDEX ON pg_temp.signal_listening_answers(workspace_id,root_id);
      INSERT INTO pg_temp.signal_listening_human_edits(workspace_id,topic_key,operation,payload)
        SELECT w,'topic0','merge_topics','{"source_topic_key":"topic46"}' FROM fixture;
      INSERT INTO pg_temp.signal_listening_human_edits(workspace_id,topic_key,root_id,operation,payload)
        SELECT workspace_id,'topic1',id,'add_label','{}' FROM pg_temp.mentions WHERE n%997=0;
      ANALYZE pg_temp.mentions;
      ANALYZE pg_temp.signal_listening_answers;
      ANALYZE pg_temp.signal_listening_rounds;
      ANALYZE pg_temp.signal_listening_round_topics;
      ANALYZE pg_temp.signal_mass_labeling_items;
      ANALYZE pg_temp.signal_mass_labeling_root_attributes;
      ANALYZE pg_temp.signal_mention_import_memberships;`);
    assert.equal((await raw.query("SELECT count(*)::int n FROM pg_temp.signal_listening_answers")).rows[0].n,3150000);
    const large = {...bench,range:{from:"2026-10-01",to:"2026-12-31"}};
    const selected = {...large,detail:mapHandle(first.workspace_id,"t","topic0")};
    const baseline = performance.now();
    const expected = await readTopicsDashboard(large);
    const split = performance.now();
    const example = await readTopicsDashboard(selected);
    const rebuild = performance.now();
    console.log("TOPICS_3150000_BASE_MS",(split-baseline).toFixed(1),(rebuild-split).toFixed(1));
    assert.equal(expected.current.mentions,90000);
    assert.equal(expected.groups.length,7);
    assert.equal(example.mentions.length,10);
    assert.ok(split-baseline>1000,"the fixture must reproduce the expensive membership join");
    assert.equal(await consumeTopicRefresh(raw,first.workspace_id),"built");
    console.log("TOPICS_REBUILD_MS",(performance.now()-rebuild).toFixed(1));
    assert.equal((await raw.query("SELECT count(*)::int n FROM signal_topic_facts WHERE workspace_id=$1",[first.workspace_id])).rows[0].n,90000);
    const root=(await raw.query("SELECT id FROM pg_temp.mentions WHERE n=47")).rows[0].id;
    await raw.query("SET LOCAL enable_nestloop=on");
    const cold=performance.now();
    const served=await readTopicsDashboard(large);
    const tapped=performance.now();
    const opened=await readTopicsDashboard(selected);
    const done=performance.now();
    console.log("TOPICS_3150000_FACT_MS",(tapped-cold).toFixed(1),(done-tapped).toFixed(1));
    const combined=await readTopicsDashboard({...large,preview:"first",endAtLast:"previous"});
    const combinedMs=performance.now()-done;
    console.log("TOPICS_COMBINED_MS",combinedMs.toFixed(1));
    assert.equal((await raw.query("SHOW enable_nestloop")).rows[0].enable_nestloop,"on");
    assert.ok(combinedMs<1000,"90k automatic period and first detail under one second");
    // The cached join must apply the live segment fence to every consumer,
    // including the implicit period and the preview, even before ANALYZE.
    await raw.query("SAVEPOINT segment_cut");
    try {
      await raw.query("UPDATE pg_temp.signal_mass_labeling_root_segments SET conversation_segment='advertising'");
      const excluded=await readTopicsDashboard({...large,preview:"first",endAtLast:"previous"});
      assert.equal(excluded.current.mentions,0);
      assert.equal(excluded.last,null);
      assert.deepEqual(excluded.options.networks,[]);
      assert.equal(excluded.preview?.mentions.length ?? 0,0);
    } finally {
      await raw.query("ROLLBACK TO SAVEPOINT segment_cut");
    }
    const firstTopic=served.groups[0]!.topics[0]!;
    const firstPage=await readTopicsDashboard({...large,detail:firstTopic.key});
    assert.deepEqual(combined.preview,{topic:firstPage.groups[0]!.topics[0],mentions:firstPage.mentions,more:firstPage.more});
    assert.deepEqual(served,expected);
    assert.deepEqual(opened,example);
    assert.ok(tapped-cold<1000,"90k overview under one second");
    assert.ok(done-tapped<500,"90k detail under half a second");
    const startEdit=performance.now();
    await applySignalDisplayEditV1({...request,edit:{operation:"move_label",root_id:mapHandle(first.workspace_id,"m",root),
      from_topic_key:selected.detail,to_topic_key:mapHandle(first.workspace_id,"t","topic1")}});
    console.log("TOPICS_EDIT_MS",(performance.now()-startEdit).toFixed(1));
    assert.deepEqual((await raw.query("SELECT topic_keys FROM signal_topic_facts WHERE workspace_id=$1 AND root_id=$2",[first.workspace_id,root])).rows[0].topic_keys,["topic1"]);
    assert.equal(await rebuildTopicFacts(raw,first.workspace_id),"current");
    const afterEdit=await readTopicsDashboard(selected);
    assert.equal(afterEdit.groups[0]!.topics[0]!.current.mentions,example.groups[0]!.topics[0]!.current.mentions-1);
    await raw.query("ROLLBACK TO SAVEPOINT large_cut");
    await raw.query("UPDATE pg_temp.signal_licensing_policy_usages SET decision='denied' WHERE usage_purpose='client-text-or-excerpt'");
    assert.equal((await page()).total, 0);
    assert.deepEqual((await readTopicsDashboard({...request,detail})).mentions,[]);
    assert.equal((await readTopicsDashboard({...request,author:"Ficticio"})).current.mentions,0);
    assert.equal((await readSignalTopicDetailStatsV1(access)).total, 4000);
    await raw.query("UPDATE pg_temp.signal_retention_policies SET retention_state='blocked'");
    assert.deepEqual(await readSignalTopicDetailStatsV1(access), { total: 0, shareOfMap: null, daily: [], platforms: [] });
    assert.equal((await readTopicsDashboard(request)).current.mentions,0);
    assert.ok(elapsed < 1000, "4000 mentions must take less than one second");
  } finally {
    await raw.query("ROLLBACK");
    raw.release();
    await pool.end();
  }
});
