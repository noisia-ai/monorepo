import test from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { compileSignalListeningConfigurationV1, compileSignalStudyAxesV1, signalListeningBaseConfigurationV1,
  SIGNAL_STUDY_TB_TEMPLATE_V3_14 as methodology } from "@noisia/query-engine";
import { answerCut } from "./data-study";

test("the monthly cut excludes named competitors just like the engine",{
  skip:process.env.NOISIA_MFP_PG_CI!=="true" || process.env.GITHUB_ACTIONS!=="true",
},async()=>{
  const url=new URL(process.env.DATABASE_URL ?? "postgresql://unset");
  assert.ok(["127.0.0.1","localhost"].includes(url.hostname));
  assert.equal(url.pathname,"/noisia_mfp_ci");
  const pool=new pg.Pool({connectionString:url.href});
  const db=await pool.connect();
  try {
    // The migration smoke explicitly places public before pg_temp. Only use the
    // synthetic session tables, including inside the production joins.
    await db.query("SET search_path = pg_temp, pg_catalog");
    const configuration=signalListeningBaseConfigurationV1({category:"water",lexicon_terms:["water"],candidate_language:"en",defined_topics:[]});
    const subject={kind:"own_brand" as const,name:"Demo",category:"water",own_brand:"Demo",competitors:["Rival"],alternatives:[]};
    const axes=compileSignalStudyAxesV1(methodology,subject);
    const {base}=compileSignalListeningConfigurationV1(configuration);
    await db.query(`CREATE TEMP TABLE signal_studies AS SELECT 'study' id,'w' workspace_id,'completed' status,
      '{}'::jsonb state,1 configuration_id,1 lexicon_revision,$1::jsonb methodology,$2::jsonb subject,$3::jsonb cut`,
      [methodology,subject,{promotion_max:0.5,start_at:null,end_at:null}]);
    await db.query("CREATE TEMP TABLE signal_listening_configurations AS SELECT 'w' workspace_id,1 id,$1::jsonb configuration",[configuration]);
    await db.query(`CREATE TEMP TABLE signal_listening_questions AS
      SELECT 'w' workspace_id,* FROM unnest($1::text[]) WITH ORDINALITY AS q(question_digest,id)`,
      [[base.voice,base.promotion,axes.target,axes.use,axes.direction].map(q=>q.question_digest)]);
    await db.query(`
      CREATE TEMP TABLE signal_mass_labeling_items AS SELECT 'w' workspace_id,1 map_id,root_id,'sha256:aa' input_digest,
        now() published_at FROM generate_series(1,5) root_id;
      CREATE TEMP VIEW signal_map_items_v1 AS SELECT * FROM pg_temp.signal_mass_labeling_items;
      CREATE TEMP TABLE signal_mass_labeling_category_matches AS SELECT workspace_id,root_id,1 policy_revision,true matched FROM signal_mass_labeling_items;
      CREATE TEMP TABLE signal_mass_labeling_root_segments AS SELECT map_id,root_id,false hashtag_only FROM signal_mass_labeling_items;
      CREATE TEMP VIEW signal_map_segments_v1 AS SELECT * FROM pg_temp.signal_mass_labeling_root_segments;
      CREATE TEMP TABLE signal_study_motives AS SELECT 'study' study_id,6 question_id,'m' motive_key;
      CREATE TEMP TABLE signal_listening_answers AS SELECT workspace_id,root_id,decode('aa','hex') input_sha,question_id,
        CASE WHEN question_id=2 THEN 0 ELSE 1 END::real probability,'{"trigger":1}'::jsonb probabilities,
        CASE question_id WHEN 1 THEN 'individual' WHEN 3 THEN
          (ARRAY['own_brand','competitor_brand_s02','competitor_as_product_s02','competitor_brand','competitor_as_product'])[root_id]
          WHEN 4 THEN 'literal' WHEN 5 THEN 'trigger' END choice
        FROM signal_mass_labeling_items CROSS JOIN generate_series(1,6) question_id`);
    const params:unknown[]=[];
    const cut=await answerCut(db,{workspace:"w",study:"study",actor:"a",team:true,organization:"o",brand:"b"},v=>"$"+params.push(v),true);
    const result=await db.query(`SELECT item.root_id,${cut.direction} movement FROM signal_mass_labeling_items item
      JOIN signal_mass_labeling_items r USING(workspace_id,root_id) ${cut.joins} WHERE ${cut.where}`,params);
    assert.deepEqual(result.rows,[{root_id:1,movement:"up"}]);
  } finally { db.release(); await pool.end(); }
});
