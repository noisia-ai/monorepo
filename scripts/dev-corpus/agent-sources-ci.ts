import {randomUUID} from "node:crypto";
import assert from "node:assert/strict";
import {withBrandContextSyntheticRollbackV1} from "../../infrastructure/db/migrations/signal-brand-context.rollback.fixture";
import {seed,processingBatch,sha} from "../../infrastructure/db/migrations/signal-import-finalization.synthetic.fixture";
import {createBrandEngagementWithClientV1,approveBrandEngagementBriefV1} from "../../infrastructure/db/brand-engagements";
import {openBrandOnboardingConversationV1,appendBrandOnboardingEventsV1,
  linkBrandOnboardingConversationWithClientV1} from "../../infrastructure/db/brand-onboarding-conversations";
import {onboardingJournal} from "../../infrastructure/db/onboarding-agent";
import {preparedSourceFiles} from "../../infrastructure/db/agent-sources";
import {createSignalSentioneCsvIngester} from "../../infrastructure/db/sentione-csv-ingest";
import {prepareApprovedSources} from "../../apps/studio/src/lib/agent-tools/approved-sources";
import {createTypesafeJevClientV1,validateJevResponseV1} from "../../services/workers/src/providers/typesafe-jev";

async function main(){
  assert.ok(process.env.NOISIA_MFP_PG_CI==="true" && process.env.GITHUB_ACTIONS==="true");
  process.env.NOISIA_AGENT_ENABLED=process.env.NOISIA_AGENT_BRIEF_ENABLED=process.env.NOISIA_AGENT_TOOLS_ENABLED="true";
  process.env.NOISIA_AGENT_SOURCES_ENABLED=process.env.NOISIA_CONNECTORS_ENABLED="true";
  process.env.NOISIA_CONNECTOR_TRAFFIC_ENABLED="false";
  const {openDatabase}=await import("./guard.mjs");
  const pool=await openDatabase(),client=await pool.connect();
  const competitor=randomUUID();
  try{
    await withBrandContextSyntheticRollbackV1({client,
      verify:async db=>assert.equal((await db.query("SELECT id FROM brand_seeds WHERE id=$1",[competitor])).rowCount,0),
      run:async({scoped:db,database})=>{
        const fixture=await seed(db);
        const {brand,organization,actor,workspace}=fixture;
        const opened=await openBrandOnboardingConversationV1({database,actor_user_id:actor,locale:"en-US"});
        const turn={database,conversation_id:opened.id,actor_user_id:actor};
        await appendBrandOnboardingEventsV1({...turn,events:[{author:"person",kind:"message",payload:{text:"Import brand"}}],
          sheet:{source:"person",changes:[{key:"name",value:"Import brand"}]}});
        await onboardingJournal(db,{conversation:opened.id,owner:actor}).save("0",{tools:{}},null);
        await db.query("UPDATE brands SET industry='Synthetic services' WHERE id=$1",[brand]);
        await db.query(`INSERT INTO brand_os_profiles(organization_id,brand_id,name,status,version,metadata)
          VALUES($1,$2,'Synthetic profile','active',1,jsonb_build_object('snapshot_hash',$3::text))`,[organization,brand,sha("profile")]);
        await db.query("INSERT INTO brand_seeds(id,canonical_name,active) VALUES($1,'Synthetic rival',true)",[competitor]);
        await db.query(`INSERT INTO competitors(brand_id,competitor_brand_seed_id,status,effective_from,updated_at)
          VALUES($1,$2,'current',clock_timestamp(),clock_timestamp())`,[brand,competitor]);
        const request={brand_id:brand,actor_user_id:actor};
        const engagement=await createBrandEngagementWithClientV1(db,{...request,kind:"brand_study",
          title:"Synthetic",template_key:"brand_study",template_version:1,answers:{company:"Import brand"}});
        await linkBrandOnboardingConversationWithClientV1(db,{...turn,brand_id:brand,engagement_id:engagement.id});
        const approve=()=>approveBrandEngagementBriefV1({...request,database,engagement_id:engagement.id,
          revision:1,prepareSources:prepareApprovedSources});
        await approve();await approve();
        const files=await preparedSourceFiles(database,workspace,actor);
        assert.deepEqual(files.map(f=>f.query).sort(),['"Import brand"','"Synthetic rival"','"Synthetic services"']);
        assert.deepEqual(await preparedSourceFiles(database,workspace,randomUUID()),[]);
        assert.equal((await db.query("SELECT id FROM signal_connector_runs WHERE workspace_id=$1",[workspace])).rowCount,0);
        const text="Synthetic support experience for "+files.find(f=>f.slot==="primary-brand")!.label;
        const csv="id,Content of posts,Created,Platform\n1,"+text+",2026-12-01T12:00:00Z,forum\n";
        const batch=await processingBatch(db,fixture,csv,"synthetic.csv");
        const result=await createSignalSentioneCsvIngester(database).ingestSentioneCsvStream({workspaceId:workspace,
          dataSourceId:fixture.source,importBatchId:batch.id,sourceFileName:"synthetic.csv",sourceTimezone:"UTC",stream:new Response(csv).body!});
        assert.equal(result.stats.included_count,1);
        await db.query("SELECT * FROM complete_signal_workspace_import_v1($1,$2,$3,1,1,0,0,$4)",
          [batch.id,batch.job,result.fileHash,Buffer.byteLength(csv)]);
        const mentions=await db.query("SELECT text_clean FROM mentions WHERE source_file_id=$1 AND workspace_id=$2",[batch.id,workspace]);
        assert.equal(mentions.rowCount,1);
        const requestJev={model:"jev-1.13.0",state:mentions.rows[0].text_clean,
          questions:{support:{type:"noul" as const,instructions:"Support?"}}};
        const fake=createTypesafeJevClientV1({enabled:true,api_key:"synthetic",fetch:async(_url,init)=>{
          assert.match(String(init?.body),/support experience/iu);
          return Response.json({model:requestJev.model,usage:{input_tokens:10,output_tokens:1},
            answers:{support:{type:"noul",noul:0.95}}});
        }});
        const receipt=await fake.evaluate(requestJev);
        assert.equal(validateJevResponseV1(requestJev,receipt).answers.support?.type,"noul");
      }
    });
  }finally{client.release();await pool.end();}
}
void main();
