import {randomUUID} from "node:crypto";
import assert from "node:assert/strict";
import {withBrandContextSyntheticRollbackV1} from "../../infrastructure/db/migrations/signal-brand-context.rollback.fixture";
import {seed,processingBatch,sha} from "../../infrastructure/db/migrations/signal-import-finalization.synthetic.fixture";
import {createBrandEngagementV1,approveBrandEngagementBriefV1,retryApprovedSourcesV1,reviewManagedBrief} from "../../infrastructure/db/brand-engagements";
import {openBrandOnboardingConversationV1,appendBrandOnboardingEventsV1,
  linkBrandOnboardingConversationWithClientV1} from "../../infrastructure/db/brand-onboarding-conversations";
import {onboardingJournal} from "../../infrastructure/db/onboarding-agent";
import {prepareWorkspaceManualImportV1} from "../../apps/studio/src/lib/data-os/workspace-manual-import-setup";
import {approvedQueryTarget,pendingSourceApproval,preparedSourceFiles} from "../../infrastructure/db/agent-sources";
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
        await linkBrandOnboardingConversationWithClientV1(db,{...turn,brand_id:brand});
        // What the agent drafted for the brief is on the conversation's sheet. The first brief opens with it, as the
        // agent's proposal, instead of leaving it behind.
        await appendBrandOnboardingEventsV1({...turn,events:[{author:"agent",kind:"message",payload:{text:"Drafted the brief"}}],
          sheet:{source:"agent",changes:[{key:"brief.decision",value:"Decide on a synthetic opening"}]}});
        // Two conversations that must not hand this brief off: a colleague's on this brand, and this person's on
        // another brand. Both are open, recent and managed. Counting either would leave no single conversation, and
        // the brief would open empty.
        const colleague=randomUUID(),elsewhere=randomUUID(),theirs=randomUUID(),mineElsewhere=randomUUID();
        await db.query(`INSERT INTO users(id,email,full_name,user_type,primary_role,organization_id,status)
          VALUES($1::uuid,$2,'Second operator','noisia_internal','noisia_admin',$3::uuid,'active')`,
        [colleague,`${colleague.slice(0,8)}@example.test`,organization]);
        await db.query(`INSERT INTO brands(id,organization_id,slug,name,display_name,countries,status)
          VALUES($1::uuid,$2::uuid,$3,'Other brand','Other brand',ARRAY['MX']::char(2)[],'active')`,
        [elsewhere,organization,`brand-${elsewhere.slice(0,8)}`]);
        for(const [id,owner,onBrand] of [[theirs,colleague,brand],[mineElsewhere,actor,elsewhere]] as const){
          await db.query(`INSERT INTO brand_onboarding_conversations(id,opened_by_user_id,brand_id,locale,created_at,linked_at,sheet)
            VALUES($1,$2,$3,'en-US',clock_timestamp(),clock_timestamp(),
              jsonb_build_object('brief.decision',jsonb_build_object('value','Not this one','source','agent','seq',1)))`,
          [id,owner,onBrand]);
          await onboardingJournal(db,{conversation:id,owner}).save("0",{tools:{}},null);
        }
        const engagement=await createBrandEngagementV1({database,...request,linkManagedOnboarding:true,kind:"brand_study",
          title:"Synthetic",template_key:"brand_study",template_version:1,answers:{},
          draftFromOnboarding:sheet=>({answers:{company:"Import brand",decision:String(sheet["brief.decision"]?.value)},
            field_sources:{decision:{by:"agent"}}})});
        const drafted=(await db.query(`SELECT answers,field_sources,provenance FROM brand_engagement_brief_revisions
          WHERE engagement_id=$1 AND revision=1`,[engagement.id])).rows[0];
        assert.deepEqual([drafted.answers.decision,drafted.field_sources.decision.by,drafted.provenance],
          ["Decide on a synthetic opening","agent","agent"]);
        // Neither of the other two was tied to the brief, and both stay open for their own first brief.
        assert.deepEqual((await db.query(`SELECT engagement_id,status FROM brand_onboarding_conversations
          WHERE id=ANY($1::uuid[]) ORDER BY id`,[[theirs,mineElsewhere]])).rows.map(row=>[row.engagement_id,row.status]),
        [[null,"open"],[null,"open"]]);
        // Two creations at once are not exercised here: this harness runs on one connection inside one transaction.
        // The candidate rows are read FOR UPDATE, so the later creation waits, finds the conversation already tied
        // and opens empty, which is the sequential case asserted below with `second`.
        // An older managed session can still be open for the same person and brand.
        // Recent journal activity must not extend its original handoff.
        const stale=randomUUID();
        await db.query(`INSERT INTO brand_onboarding_conversations
          (id,opened_by_user_id,brand_id,locale,created_at,linked_at)
          VALUES($1,$2,$3,'en-US',clock_timestamp()-interval '26 hours',clock_timestamp()-interval '25 hours')`,
          [stale,actor,brand]);
        await onboardingJournal(db,{conversation:stale,owner:actor}).save("0",{tools:{}},null);
        // No conversation hands a second brief off: nothing is asked of the sheet, and it starts empty.
        const second=await createBrandEngagementV1({database,...request,linkManagedOnboarding:true,kind:"brand_study",
          title:"Second",template_key:"brand_study",template_version:1,
          draftFromOnboarding:()=>{throw new Error("no conversation hands this brief off");}});
        // The conversation was already handed off to the first brief: the second starts empty and is the person's.
        const later=(await db.query(`SELECT answers,provenance FROM brand_engagement_brief_revisions
          WHERE engagement_id=$1 AND revision=1`,[second.id])).rows[0];
        assert.deepEqual([later.answers,later.provenance],[{},"human"]);
        assert.equal((await db.query("SELECT engagement_id::text FROM brand_onboarding_conversations WHERE id=$1",[opened.id])).rows[0].engagement_id,engagement.id);
        const review=(id:string)=>reviewManagedBrief(database,actor,id,async scope=>({result:scope.brand}));
        assert.equal(await review(engagement.id),brand);
        assert.equal((await db.query("SELECT engagement_id FROM brand_onboarding_conversations WHERE id=$1",[stale])).rows[0].engagement_id,null);
        await assert.rejects(review(second.id),/engagement_not_found/);
        const approve=()=>retryApprovedSourcesV1({...request,database,engagement_id:engagement.id,
          revision:1,prepareSources:prepareApprovedSources});
        await approveBrandEngagementBriefV1({...request,database,engagement_id:engagement.id,revision:1});
        let tries=0;
        await retryApprovedSourcesV1({...request,database,engagement_id:engagement.id,revision:1,
          prepareSources:async()=>{tries++;throw Error("temporary");}});
        assert.equal(tries,2);
        assert.equal((await db.query("SELECT status FROM brand_engagements WHERE id=$1",[engagement.id])).rows[0].status,"approved");
        await approve();await approve();
        assert.equal((await pendingSourceApproval(database,workspace,actor))?.revision,1);
        assert.equal(await pendingSourceApproval(database,workspace,randomUUID()),undefined);
        await db.query("BEGIN");
        const authority=(await db.query("SELECT slug,timezone FROM signal_workspaces WHERE id=$1",[workspace])).rows[0];
        await prepareWorkspaceManualImportV1({queryable:db,access:"manual-import",idempotencyKey:randomUUID(),
          workspace:{contractVersion:"signal-backend-v1",id:workspace,organizationId:organization,
            name:"Import brand",slug:authority.slug,subject:{type:"brand",id:brand},timezone:authority.timezone,status:"active",corpora:[]},
          actor:{id:actor,userType:"noisia_internal",organizationId:organization},
          input:{contract_version:"signal-workspace-manual-import-setup-v1",provider:"sentione",
            category_name:"Synthetic services",source_name:"Synthetic listening",
            rights:{storage_and_analysis:true,external_ai_processing:false,retention_until:null}}});
        await db.query("COMMIT");
        assert.ok(await approvedQueryTarget(db,workspace,authority.timezone));
        // Exercise a client approval while there are still no governed queries.
        await db.query("BEGIN");
        const customer=randomUUID();
        await db.query("INSERT INTO users(id,email,user_type,primary_role,organization_id,status) VALUES($1,$2,'client','client_admin',$3,'active')",[customer,customer+"@example.invalid",organization]);
        await db.query("INSERT INTO user_brand_access(user_id,brand_id,access_level) VALUES($1,$2,'admin')",[customer,brand]);
        const owner={database,brand_id:brand,actor_user_id:customer,chat:true};
        const brief=await createBrandEngagementV1({...owner,kind:"brand_study",template_key:"brand_study",template_version:1,title:"Customer"});
        const approval={...owner,engagement_id:brief.id,revision:1};
        process.env.NOISIA_CONNECTOR_TRAFFIC_ENABLED="true";
        await approveBrandEngagementBriefV1(approval);
        const notices:string[]=[];
        const warn=console.warn;
        try{
          console.warn=(value)=>notices.push(String(value));
          // A disabled connector prevents preparation but must not silence the pending notice.
          process.env.NOISIA_CONNECTORS_ENABLED="false";
          await retryApprovedSourcesV1({...approval,prepareSources:prepareApprovedSources});
        }finally{console.warn=warn;process.env.NOISIA_CONNECTORS_ENABLED="true";}
        assert.deepEqual(notices,["approved_source_preparation_pending"],"incomplete preparation must be visible to operators");
        const {sourceActor}=await import("../../infrastructure/db/source-authority");
        const service=await db.query("SELECT organization_id FROM users WHERE id=$1",[sourceActor]);
        assert.deepEqual(service.rows,[{organization_id:null}]);
        await retryApprovedSourcesV1({...approval,prepareSources:prepareApprovedSources});
        const state=(await db.query(`SELECT j.journal->'preparedSources' prepared FROM brand_onboarding_conversations c
         JOIN onboarding_agent_sessions j ON j.conversation_id=c.id WHERE c.engagement_id=$1`,[brief.id])).rows[0]?.prepared;
        assert.equal(state?.pending,false);
        assert.ok(state.files.length>0);
        assert.ok((await db.query("SELECT FROM signal_acquisition_query_versions WHERE workspace_id=$1 AND created_by_user_id=$2 AND status='current' AND provider_key='sentione'",[workspace,sourceActor])).rowCount);
        await db.query("ROLLBACK");
        process.env.NOISIA_CONNECTOR_TRAFFIC_ENABLED="false";
        await retryApprovedSourcesV1({...request,database,engagement_id:engagement.id,revision:1,
          prepareSources:async(client,scope)=>{
            if(++tries===3)throw Error("retry");
            await prepareApprovedSources(client,scope).catch(error=>{
              console.error("synthetic preparation failure",error instanceof Error?error.message:"unknown");
              throw error;
            });
          }});
        assert.equal(tries,4);
        await approve();
        assert.equal(await pendingSourceApproval(database,workspace,actor),undefined);
        const versions=await db.query(`SELECT q.slot_id FROM signal_acquisition_query_versions q
          JOIN brand_engagement_brief_revisions r ON r.id=q.origin_reference_id AND r.engagement_id=$2 AND r.revision=1
          JOIN signal_acquisition_query_review_events v ON v.query_version_id=q.id AND v.decision='approved'
          WHERE q.workspace_id=$1 AND q.status='current' AND q.provider_schema_version='sentione-listen-v2'`,[workspace,engagement.id]);
        assert.equal(versions.rowCount,3);
        assert.equal(new Set(versions.rows.map(r=>r.slot_id)).size,3);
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
