import {laterWriterXid} from "./signal-incremental-writer.fixture";
import assert from "node:assert/strict";
import test from "node:test";
import pg from "pg";
import {refreshSignalMentionAttributesV1} from "../signal-mention-attributes-store";
import {countSignalMentionAttributesV1, type SignalMentionAttributeSourcesV1} from "../signal-mention-attributes";

test("A15 | only changed roots are resolved again, including country and focus corrections", {
  skip:process.env.NOISIA_MFP_PG_CI!=="true", timeout:600000,
},async()=>{
  const url=new URL(process.env.DATABASE_URL!);
  assert.equal(url.hostname,"127.0.0.1");
  assert.equal(url.pathname,"/noisia_mfp_ci");
  const db=new pg.Client({connectionString:url.href});
  await db.connect();
  const workspace_id="00000000-0000-4000-8000-000000000001", map_id="00000000-0000-4000-8000-000000000002";
  const sources:SignalMentionAttributeSourcesV1={workspace_id,map_id,market:null,pages:{},pages_study_id:null,
    focus_question_id:8,focus_thread_question_id:9,focus_leaving:[],focus_all_roots:true,focus_lines:null};
  try{
    const q=db.query.bind(db);
    assert.match((await q("SHOW server_version")).rows[0].server_version,/^17[.]/);
    await q("SET search_path=pg_temp,public,extensions");
    const scanned:number[]=[],extended:number[]=[];
    for(const n of [100000,1000000]){
      await q("BEGIN");
      await q(`CREATE TEMP TABLE signal_mass_labeling_maps AS SELECT '${workspace_id}'::uuid workspace_id,
          '${map_id}'::uuid id,${n} root_count,NULL::uuid extends_map_id,NULL::jsonb extension;
        CREATE TEMP TABLE signal_mass_labeling_items AS SELECT workspace_id,id map_id,md5(i::text)::uuid root_id,
          i ordinal,'sha256:aa' input_digest FROM signal_mass_labeling_maps,generate_series(1,${n}) i;
      CREATE TEMP VIEW signal_map_items_v1 AS SELECT * FROM pg_temp.signal_mass_labeling_items;
        CREATE UNIQUE INDEX ON signal_mass_labeling_items(map_id,root_id);
        CREATE TEMP TABLE mentions AS SELECT workspace_id,root_id id,'CA'::text country,NULL::text url FROM signal_mass_labeling_items;
        CREATE UNIQUE INDEX ON mentions(id);
        CREATE TEMP TABLE signal_listening_answers(workspace_id uuid,root_id uuid,question_id bigint,choice text,probabilities jsonb,input_sha bytea);
        CREATE UNIQUE INDEX ON signal_listening_answers(question_id,root_id);
        CREATE TEMP TABLE signal_mass_labeling_root_attributes(LIKE public.signal_mass_labeling_root_attributes INCLUDING ALL);
        CREATE TEMP TABLE signal_mass_labeling_attribute_states(LIKE public.signal_mass_labeling_attribute_states INCLUDING ALL);
        ALTER TABLE pg_temp.signal_mass_labeling_attribute_states ADD COLUMN IF NOT EXISTS attribute_snapshot pg_snapshot;
        CREATE TEMP TABLE signal_root_changes(workspace_id uuid,root_id uuid,kind text,writing_xid xid8);
        ANALYZE signal_mass_labeling_items; ANALYZE mentions;`);
      await q("CREATE TEMP TABLE signal_attribute_layers(LIKE public.signal_attribute_layers INCLUDING ALL)");
      await q("SET LOCAL search_path=pg_catalog");
      const attrs=(await q("SELECT pg_get_viewdef('public.signal_map_attributes_v1'::regclass,false) sql")).rows[0].sql;
      await q("SET LOCAL search_path=pg_temp,public,extensions");
      await q("CREATE TEMP VIEW signal_map_attributes_v1 AS "+attrs.replaceAll("public.","pg_temp."));
      const measured:number[]=[];
      const query=async(sql:string,params:unknown[])=>{
        if(/^(BEGIN|COMMIT|ROLLBACK|SET LOCAL search_path)/.test(sql))return q("SELECT 1");
        const result=await q(sql,params);
        if(result.rows[0]?.written!==undefined)measured.push(result.rows[0].mentions);
        return result;
      };
      const database={query,connect:async()=>({query,release(){}})} as never;
      const refresh=()=>refreshSignalMentionAttributesV1({database,workspace_id,map_id,parts:{sources:async()=>sources}});
      const cold=performance.now();
      assert.equal((await refresh()).written,n);
      const before=Math.round(performance.now()-cold);
      await q(`INSERT INTO signal_root_changes SELECT workspace_id,root_id,'mention','${await laterWriterXid()}'::xid8
          FROM signal_mass_labeling_items WHERE ordinal<=100;
        UPDATE mentions SET country='ES' WHERE id IN (SELECT root_id FROM signal_root_changes);
        INSERT INTO signal_listening_answers SELECT workspace_id,root_id,8,'about','{"about":0.75}',decode('aa','hex') FROM signal_root_changes;
        ANALYZE signal_mass_labeling_root_attributes`);
      const start=performance.now(),after=await refresh();
      const ms=Math.round(performance.now()-start);
      assert.equal(after.mentions,n);
      assert.equal(after.written,100);
      scanned.push(measured.at(-1)!);
      console.log("A15 attributes",JSON.stringify({n,before,ms,measured}));
      const expected=await countSignalMentionAttributesV1(db as never,sources);
      const state=(await q("SELECT * FROM signal_mass_labeling_attribute_states")).rows[0];
      for(const key of ["countries","mentions","country_sources","category_focus","focus_asked"] as const)
        assert.deepEqual(state[key],expected[key]);
      assert.equal((await refresh()).written,0);
      // A direct child should not resolve every country and focus again.
      const child="00000000-0000-4000-8000-000000000003";
      await q(`DELETE FROM pg_temp.signal_root_changes;
        INSERT INTO signal_mass_labeling_maps SELECT workspace_id,'${child}',root_count+100,id,
          '{"changed":0,"new":100,"copied":${n},"retired":0}' FROM signal_mass_labeling_maps;
        INSERT INTO signal_mass_labeling_items SELECT workspace_id,'${child}',root_id,ordinal+100,input_digest
          FROM signal_mass_labeling_items WHERE map_id='${map_id}';
        INSERT INTO signal_mass_labeling_items SELECT '${workspace_id}','${child}',md5('new'||i)::uuid,i,'sha256:cc'
          FROM generate_series(1,100) i;
        INSERT INTO mentions SELECT workspace_id,root_id,'ES',NULL FROM signal_mass_labeling_items
          WHERE map_id='${child}' AND ordinal<=100;
        INSERT INTO signal_root_changes SELECT workspace_id,root_id,'mention','${await laterWriterXid()}'::xid8
          FROM signal_mass_labeling_items WHERE map_id='${child}' AND ordinal<=100;
        ANALYZE pg_temp.signal_mass_labeling_items; ANALYZE pg_temp.mentions`);
      const next={...sources,map_id:child};
      const begin=performance.now();
      const result=await refreshSignalMentionAttributesV1({database,workspace_id,map_id:child,parts:{sources:async()=>next}});
      const resolved=measured.at(-1)!;
      console.log("A15 inherited attributes",JSON.stringify({n,ms:Math.round(performance.now()-begin),resolved}));
      assert.equal(result.mentions,n+100);
      assert.equal(result.written,100);
      const written=await q("SELECT count(*)::int n FROM pg_temp.signal_mass_labeling_root_attributes WHERE map_id=$1",[child]);
      assert.equal(written.rows[0].n,100,"new attributes cannot copy historical rows");
      extended.push(resolved);
      const childCounts=await countSignalMentionAttributesV1(db as never,next);
      const actual=(await q("SELECT * FROM signal_mass_labeling_attribute_states WHERE map_id=$1",[child])).rows[0];
      for(const key of ["countries","mentions","country_sources","category_focus","focus_asked"] as const)
        assert.deepEqual(actual[key],childCounts[key]);
      // A later change to the previous map cannot alter a published child.
      const root=(await q("SELECT root_id FROM signal_mass_labeling_items WHERE map_id=$1 AND ordinal=1",[map_id])).rows[0].root_id;
      await q("UPDATE mentions SET country='DE' WHERE id=$1",[root]);
      await q("INSERT INTO signal_root_changes VALUES($1,$2,'mention',$3::xid8)",[workspace_id,root,await laterWriterXid()]);
      await refresh();
      const visible=await q("SELECT map_id,country FROM signal_map_attributes_v1 WHERE root_id=$1 ORDER BY map_id",[root]);
      assert.deepEqual(visible.rows,[{map_id,country:"DE"},{map_id:child,country:"ES"}]);
      // Joining a few mentions must seek them, both new ones and inherited ones.
      // Rows read is stable across machines; the elapsed time is not.
      await q("ANALYZE pg_temp.signal_mass_labeling_root_attributes");
      await q("SET LOCAL enable_hashjoin=off");
      await q("SET LOCAL enable_mergejoin=off");
      for(const target of [map_id,child]){
        const result=(await q(`EXPLAIN (ANALYZE,FORMAT JSON) SELECT count(kept.root_id) FROM (
            SELECT root_id FROM signal_mass_labeling_items WHERE map_id='${target}' AND (ordinal<=3 OR ordinal BETWEEN 101 AND 105)) item
          LEFT JOIN signal_map_attributes_v1 kept ON kept.map_id='${target}' AND kept.root_id=item.root_id`)).rows[0];
        let read=0;
        const visit=(node:Record<string,any>)=>{
          if(node["Relation Name"]==="signal_mass_labeling_root_attributes")
            read+=(node["Actual Rows"]+(node["Rows Removed by Filter"]??0))*node["Actual Loops"];
          for(const next of node.Plans??[])visit(next);
        };
        visit(result["QUERY PLAN"][0].Plan);
        console.log("A15 attribute lookup",JSON.stringify({n,inherited:target===child,read}));
        assert.ok(read>0&&read<=100,`an attribute lookup read ${read} rows for eight mentions`);
      }
      await q("ROLLBACK");
    }
    assert.deepEqual({scanned,extended},{scanned:[100,100],extended:[100,100]});
  } finally {await db.end();}
});
