import {laterWriterXid} from "./signal-incremental-writer.fixture";
import { rebuildTopicFacts } from "../signal-topic-facts";
import assert from "node:assert/strict";
import test from "node:test";
import type { Pool, PoolClient } from "pg";
import { createProcessingPolicyIdentitiesV1 } from "./signal-processing-policy.fixture";
import { readTopicsDashboard } from "../signal-topics-dashboard";

test("A15 | append publishes the same labels, metrics and permissions as a complete build", {
  skip: process.env.NOISIA_MFP_PG_CI !== "true", timeout: 900_000
},async()=>{
  const {openDatabase} = await import(new URL("../../../scripts/dev-corpus/guard.mjs",import.meta.url).href);
  const pool:Pool = await openDatabase();
  const raw = await pool.connect();
  const writes:number[]=[];
  try {
    for (const count of [100000,1000000]) {
    await raw.query("BEGIN ISOLATION LEVEL REPEATABLE READ");
    assert.match((await raw.query("SHOW server_version")).rows[0].server_version,/^17[.]/);
    const { first, actors } = await createProcessingPolicyIdentitiesV1({database:pool,scoped:raw});
    await raw.query("SET LOCAL search_path=pg_temp,public,extensions");
    await raw.query("CREATE TEMP TABLE fixture AS SELECT $1::uuid w,gen_random_uuid() m,gen_random_uuid() c,gen_random_uuid() r,gen_random_uuid() b,gen_random_uuid() q", [first.workspace_id]);
    await raw.query(`
      CREATE TEMP TABLE signal_mass_labeling_maps AS SELECT w workspace_id,m id,NULL::uuid family_map_id,${count} root_count,NULL::uuid extends_map_id,NULL::jsonb extension FROM fixture;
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
        CASE WHEN n=1 THEN '{"interactions":"14","likes":50}'::jsonb WHEN n=2 THEN '"bad"'::jsonb ELSE '{"likes":1,"shares":1}'::jsonb END engagement FROM fixture,generate_series(1,${count}+100) n;
      CREATE TEMP TABLE signal_mass_labeling_items AS SELECT workspace_id,m map_id,id root_id,'sha256:aa' input_digest,'Text' text,n ordinal FROM pg_temp.mentions,fixture WHERE n<=${count};
      CREATE TEMP VIEW signal_map_items_v1 AS SELECT * FROM pg_temp.signal_mass_labeling_items;
      CREATE TEMP TABLE signal_listening_answers AS SELECT workspace_id,q question_id,id root_id,decode('aa','hex') input_sha,0.9::real probability FROM pg_temp.mentions,fixture WHERE n%3<>0;
      INSERT INTO pg_temp.signal_listening_human_edits SELECT gen_random_uuid(),workspace_id,id,'two','add_label','{}',now() FROM pg_temp.mentions WHERE n IN (1,4001);
      CREATE TEMP TABLE signal_mass_labeling_root_attributes AS SELECT workspace_id,m map_id,id root_id,CASE WHEN n<=2000 THEN 'MX' ELSE 'CA' END country,'provider'::text country_source,
        CASE WHEN n<=1000 THEN 'about' ELSE 'passing' END category_focus FROM pg_temp.mentions,fixture;
      -- Match the actual primary key in 0307. Otherwise the legacy lateral join scans a heap once per root.
      ALTER TABLE pg_temp.signal_mass_labeling_root_attributes ADD PRIMARY KEY(map_id,root_id);
      CREATE TEMP VIEW signal_map_attributes_v1 AS SELECT * FROM pg_temp.signal_mass_labeling_root_attributes;
      CREATE TEMP TABLE signal_mass_labeling_root_segments AS SELECT workspace_id,m map_id,id root_id,'conversation'::text conversation_segment FROM pg_temp.mentions,fixture;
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
    const query = (sql: string, values?: unknown[]) => {
      if (sql.startsWith("SET LOCAL search_path")) return raw.query("SET LOCAL search_path=pg_temp,public,extensions");
      if (/^(BEGIN|COMMIT|ROLLBACK|SET TRANSACTION)/u.test(sql)) return raw.query("SELECT 1");
      return raw.query(sql, values);
    };
    const scoped = { query, release() {} } as unknown as PoolClient;
    const database = { connect: async () => scoped, query } as unknown as Pool;
    const request = {database, workspace_id:first.workspace_id,actor_user_id:actors.firstAdmin,timezone:"UTC",
      range:{from:"2026-12-02",to:"2026-12-03"},compare:{from:"2026-12-02",to:"2026-12-02"},passing:true};

    const w=first.workspace_id;
    await raw.query(`CREATE TEMP TABLE signal_root_changes(workspace_id uuid,root_id uuid,kind text,writing_xid xid8);
      CREATE TEMP TABLE signal_topic_fact_states (LIKE public.signal_topic_fact_states INCLUDING ALL);
      ALTER TABLE pg_temp.signal_topic_fact_states ADD COLUMN IF NOT EXISTS dependencies jsonb, ADD COLUMN IF NOT EXISTS fact_snapshot pg_snapshot;
      CREATE TEMP TABLE signal_topic_facts (LIKE public.signal_topic_facts INCLUDING ALL);
      ALTER TABLE pg_temp.signal_topic_facts ADD FOREIGN KEY(workspace_id,map_id) REFERENCES pg_temp.signal_topic_fact_states(workspace_id,map_id) ON DELETE CASCADE;
      CREATE TEMP TABLE signal_map_refresh_queue(workspace_id uuid,reason text,revision bigint);
      CREATE UNIQUE INDEX ON pg_temp.mentions(id);
      CREATE INDEX ON pg_temp.mentions(canonical_mention_id);
      CREATE UNIQUE INDEX ON pg_temp.signal_mass_labeling_items(map_id,root_id);
      CREATE UNIQUE INDEX ON pg_temp.signal_mass_labeling_items(map_id,ordinal);
      CREATE UNIQUE INDEX ON pg_temp.signal_listening_answers(root_id,question_id);
      CREATE INDEX ON pg_temp.signal_mention_import_memberships(mention_id);
      ANALYZE pg_temp.mentions; ANALYZE pg_temp.signal_listening_answers; ANALYZE pg_temp.signal_mention_import_memberships;`);
    const build=async()=>{
      const start=performance.now();
      assert.equal(await rebuildTopicFacts(raw,w),"built");
      await raw.query("DELETE FROM pg_temp.signal_map_refresh_queue");
      return Math.round(performance.now()-start);
    };
    const cold=await build();
    // The immutable child has the inherited roots and a prefix of 100 new ones.
    await raw.query(`ALTER TABLE fixture ADD COLUMN child uuid DEFAULT gen_random_uuid();
      INSERT INTO pg_temp.signal_mass_labeling_maps SELECT w,child,m,${count}+100,m,
        '{"new":100,"copied":${count},"retired":0,"changed":0}' FROM fixture;
      INSERT INTO pg_temp.signal_mass_labeling_selections SELECT w,child FROM fixture;
      INSERT INTO pg_temp.signal_mass_labeling_items SELECT w,child,id,'sha256:aa','Text',
        CASE WHEN n>${count} THEN n-${count} ELSE n+100 END FROM fixture,pg_temp.mentions;
      UPDATE pg_temp.signal_mass_labeling_root_attributes SET map_id=(SELECT child FROM fixture);
      UPDATE pg_temp.signal_mass_labeling_root_segments SET map_id=(SELECT child FROM fixture);
      INSERT INTO pg_temp.signal_root_changes SELECT w,id,'mention','${await laterWriterXid()}'::xid8 FROM fixture,pg_temp.mentions WHERE n>${count};
      INSERT INTO pg_temp.signal_map_refresh_queue SELECT w,'membership',1 FROM fixture;
      ANALYZE pg_temp.signal_mass_labeling_items; ANALYZE pg_temp.signal_mass_labeling_root_attributes;
      ANALYZE pg_temp.signal_mass_labeling_root_segments; ANALYZE pg_temp.signal_topic_facts;
      CREATE TEMP TABLE kept AS SELECT root_id,ctid saved FROM pg_temp.signal_topic_facts;`);
    const warm=await build();
    const remaining=(await raw.query("SELECT count(*)::int n FROM pg_temp.signal_topic_facts f JOIN kept k ON f.root_id=k.root_id AND f.ctid=k.saved")).rows[0].n;
    writes.push(count+100-remaining);
    const shown=await readTopicsDashboard(request);
    assert.equal(shown.current.mentions,count+100);
    await assert.rejects(readTopicsDashboard({...request,actor_user_id:actors.foreignAdmin}),/forbidden/);
    await raw.query(`CREATE TEMP TABLE expected AS SELECT root_id,topic_keys,metrics,evidence,published_at,platform,country,
      lang,author,amount,category_focus,names_category,conversation FROM pg_temp.signal_topic_facts;
      SAVEPOINT warm; DELETE FROM pg_temp.signal_topic_fact_states`);
    const full=await build();
    console.log("A15 facts",JSON.stringify({count,cold,full,warm,retained:remaining}));
    assert.deepEqual(await readTopicsDashboard(request),shown);
    assert.equal((await raw.query(`SELECT FROM expected e FULL JOIN pg_temp.signal_topic_facts f USING(root_id)
      WHERE to_jsonb(e) IS DISTINCT FROM (to_jsonb(f)-'workspace_id'-'map_id') LIMIT 1`)).rowCount,0);
    await raw.query("ROLLBACK TO SAVEPOINT warm");
    await raw.query(`INSERT INTO signal_root_changes SELECT w,id,'mention','${await laterWriterXid()}'::xid8 FROM fixture,pg_temp.mentions WHERE n=2;
      DELETE FROM pg_temp.mentions WHERE n=2;
      INSERT INTO pg_temp.signal_map_refresh_queue SELECT w,'membership',1 FROM fixture`);
    await build();
    assert.equal((await raw.query("SELECT FROM pg_temp.signal_topic_facts WHERE root_id=md5('2')::uuid")).rowCount,0);
    await raw.query("UPDATE pg_temp.signal_licensing_policy_usages SET decision='denied'");
    await build();
    assert.equal((await raw.query("SELECT FROM pg_temp.signal_topic_facts WHERE metrics OR evidence OR author IS NOT NULL LIMIT 1")).rowCount,0);
    assert.equal((await readTopicsDashboard(request)).current.mentions,0);
    await raw.query("ROLLBACK");
    }
    assert.deepEqual(writes,[100,100]);
  } finally { await raw.query("ROLLBACK"); raw.release(); await pool.end(); }
});
