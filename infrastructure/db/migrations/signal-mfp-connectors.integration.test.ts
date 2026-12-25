import assert from "node:assert/strict";
import {createHash,randomUUID} from "node:crypto";
import test from "node:test";
import { discardAcquisitionDraft } from "../acquisition-draft";
import type {Pool} from "pg";
import { buildSignalWorkspaceIncrementalRootDeltaV1,signalQualityPolicyDefinitionHashV1, signalRetentionPolicyDefinitionHashV1,
  signalProvenancePolicyBindingDefinitionHashV1 } from "@noisia/query-engine";
import { withBrandContextSyntheticRollbackV1 } from "./signal-brand-context.rollback.fixture";
import { seed, dispatchAndBegin, processingBatch } from "./signal-import-finalization.synthetic.fixture";
import { startApprovedConnector,connectorStatus,connectorCommand,connectorObject,scheduleConnectors,dueConnectors,reserveConnector,settleConnector } from "../signal-connectors";
import {createSignalSentioneCsvIngester} from "../sentione-csv-ingest";
import type { ConnectorAdapter } from "../signal-connector-contract";
const sha=(value:string)=>"sha256:"+createHash("sha256").update(value).digest("hex");

for(const scenario of ["renewed","renewedInstagram","authLong","weeklyGap","manualGap","circuit","legacyLicense","facebook","maps","inFlight","disabledQueue","noContext","badTerm","badTag","overlap","partialManual","legacyInvalid","invalidManual","retiredSlot","dailyHuman","human","draft","newerDraft","oldDraft","brandDraft","recovery","noAccount","manyAccounts","missingProfile","missingSnapshot","newPlan","sentione","monid","client","multiple","cadence","over","review","supersede","unverified","clientWait","running","rejected","oversized"] as const) {
const human=scenario==="retiredSlot" || scenario==="dailyHuman" || scenario==="human" || scenario==="newerDraft" || scenario==="oldDraft" || scenario==="brandDraft" || scenario==="draft" || scenario==="recovery";
const provider=human || scenario==="sentione"?"sentione":"monid";
const cases={
  renewedInstagram:"a licensed Instagram hashtag resumes the same period once",
  renewed:"a license successor may reclaim exactly one lost term and only read an existing paid checkpoint",
  authLong:"resume a free service outage after three retries and keep paid pages",
  weeklyGap:"a weekly connector buys only the missing cursor once",
  manualGap:"Continue repairs a sealed partial import without buying its first page",
  circuit:"two paid format failures stop this network",
  facebook:"a free failed week is deferred without losing or repurchasing later weeks",
  legacyLicense:"upgrade an immutable Monid license and reconnect historical imports",
  maps:"a saved English Maps probe reaches place discovery with the approved market",
  disabledQueue:"skip nine disabled brands before limiting recovery",
  noContext:"rotate an approval even if recovery returns false",
  badTerm:"refuse a control character before approving a chat brief",
  badTag:"refuse empty Instagram hashtags on manual approval with default networks",
  overlap:"remove a generated query after a manual Monid query covers its whole network",
  partialManual:"keep the operator's X query and generate only TikTok",
  invalidManual:"reject invalid collection before manual approval",
  legacyInvalid:"rotate failed recovery attempts and display a repairable cause",
  retiredSlot:"keep the human slot retired and use an active slot for Monid",
  dailyHuman:"retain and renew an approved daily SentiOne grant across replacements",
  inFlight:"finish paid pages of a superseded plan during send and import",
  human:"carry human SentiOne queries through two Monid approvals",
  draft:"preserve a newer human draft",
  newerDraft:"recover without touching a draft written after approval",
  oldDraft:"recover an approved brief despite an older draft",
  brandDraft:"unblock a draft from a superseded brand version",
  recovery:"retry an older approval once without asking the person again",
  noAccount:"explain missing account",
  manyAccounts:"explain ambiguous accounts",
  missingProfile:"explain missing profile",
  missingSnapshot:"explain missing snapshot",
  newPlan:"replace generated queries on a second approval",

  sentione:"a capture pauses, resumes and seals one server import",
  monid:"team approval starts Monid, incremental processing, vocabulary and history",
  client:"client approval creates the connection, runs incremental processing and covers 90 days",
  multiple:"approval creates one query per network without any preconfigured source",
  cadence:"only the switch schedules daily capture after history, with the adopted vocabulary",
  over:"the team can resume an over-reservation pause",
  review:"the team can resolve uncertain captures without resending",
  supersede:"approval cancels a previous plan and its queued work",
  unverified:"verification after approval starts the first capture without another approval",
  clientWait:"a client approval without Monid explains the wait to the team only",
  running:"a stuck Monid run stops after five recovery failures",
  rejected:"local rejection releases the reservation without charging",
  oversized:"a page may not deliver more rows than reserved"
};
test(scenario+": "+cases[scenario],{
  skip:process.env.NOISIA_MFP_PG_CI!=="true"
},async()=>{
  const {openDatabase}=await import(new URL("../../../scripts/dev-corpus/guard.mjs",import.meta.url).href);
  const physical:Pool=await openDatabase(),connection=await physical.connect();
  const old=process.env.NOISIA_CONNECTOR_TRAFFIC_ENABLED;
  try {
    process.env.NOISIA_CONNECTOR_TRAFFIC_ENABLED="true";
    const account=randomUUID();
    await withBrandContextSyntheticRollbackV1({
      client:connection,
      verify:async db=>{
        const rows=await db.query("SELECT 1 FROM signal_connector_accounts WHERE id=$1",[account]);
        assert.equal(rows.rowCount,0);
      },
      run:async({database:pool,scoped:client})=>{
        const monid=provider==="monid";
        await client.query("BEGIN");
        const fixture=await seed(client);
        const {workspace,organization,actor,brand}=fixture;
        const revision=randomUUID(),source=randomUUID(),quality=randomUUID(),retention=randomUUID(),license=randomUUID();
        const fresh=["facebook","maps","inFlight","disabledQueue","noContext","badTerm","badTag"].includes(scenario) || scenario==="invalidManual" || scenario==="legacyInvalid" || scenario==="newPlan" || scenario==="noAccount" || scenario==="manyAccounts" || scenario==="missingProfile" || scenario==="missingSnapshot" || scenario==="multiple" || scenario==="cadence";
        if(scenario==="multiple")await client.query("UPDATE brands SET industry='Retail',industry_sub='Grocery' WHERE id=$1",[brand]);
        if(!fresh){
        await client.query(`INSERT INTO data_sources(id,workspace_id,organization_id,brand_id,source_type,provider,
          connection_method,name,source_contract_version,status,visibility)
          VALUES($1,$2,$3,$4,'social-listening',$5,$6,'Synthetic connector',
            'signal-data-source-connector-v1','active','internal')`,[source,workspace,organization,brand,provider,monid?"api":"csv"]);

        const qualityHash = signalQualityPolicyDefinitionHashV1({ workspace_id: workspace,
          policy_key: "h1-quality", policy_version: 1, min_quality_score: null,
          required_quality_flags: [], forbidden_quality_flags: [], canonical_root_disposition: "evaluate" });
        const retentionHash = signalRetentionPolicyDefinitionHashV1({ workspace_id: workspace,
          policy_key: "h1-retention", policy_version: 1, retention_state: "allowed",
          retention_mode: "indefinite", retain_until: null, expiry_action: "block_use",
          approval_evidence_hash: sha("retention approval") });
        const bindingHash = signalProvenancePolicyBindingDefinitionHashV1({ workspace_id: workspace,
          data_source_id: source, import_batch_id: null, binding_version: 1,
          quality_policy_id: quality, retention_policy_id: retention, licensing_policy_id: license });
        await client.query(`INSERT INTO signal_quality_policies(id,organization_id,workspace_id,policy_key,policy_version,
          status,definition_hash,created_by_user_id,activated_by_user_id,activated_at,creation_idempotency_key)
          VALUES($1,$2,$3,'h1-quality',1,'active',$4,$5,$5,now(),$4)`, [quality, organization, workspace, qualityHash, actor]);
        await client.query(`INSERT INTO signal_retention_policies(id,organization_id,workspace_id,policy_key,
          policy_version,status,retention_state,retention_mode,expiry_action,approval_evidence_hash,
          definition_hash,created_by_user_id,approved_by_user_id,approved_at,creation_idempotency_key)
          VALUES($1,$2,$3,'h1-retention',1,'active','allowed','indefinite','block_use',$4,$5,$6,$6,now(),$5)`,
          [retention, organization, workspace, sha("retention approval"), retentionHash, actor]);
        await client.query(`INSERT INTO signal_licensing_policies(id,organization_id,workspace_id,policy_key,
          policy_version,status,approval_evidence_hash,definition_hash,created_by_user_id,
          approved_by_user_id,approved_at,creation_idempotency_key)
          VALUES($1,$2,$3,$7,1,'draft',$4,$5,$6,NULL,NULL,$5)`,
          [license, organization, workspace, sha("license approval"), sha("license"), actor,scenario==="legacyLicense" || (scenario==="renewed" || scenario==="renewedInstagram")?"monid-license":"h1-license"]);
        await client.query(`INSERT INTO signal_licensing_policy_usages(workspace_id,licensing_policy_id,usage_purpose,decision)
          VALUES($1,$2,'client-derived-metrics','allowed'),($1,$2,'client-mention-list',$3),
          ($1,$2,'client-text-or-excerpt',$3),($1,$2,'llm-processing','allowed')`, [workspace, license,scenario==="legacyLicense"?"prohibited":"allowed"]);
        await client.query(`UPDATE signal_licensing_policies SET
          definition_hash=signal_licensing_policy_definition_hash(id) WHERE id=$1`, [license]);
        await client.query(`UPDATE signal_licensing_policies SET status='active',
          approved_by_user_id=$2, approved_at=now() WHERE id=$1`, [license, actor]);
        await client.query(`INSERT INTO signal_provenance_policy_bindings(workspace_id,data_source_id,binding_version,
          status,quality_policy_id,retention_policy_id,licensing_policy_id,definition_hash,created_by_user_id,
          activated_by_user_id,activated_at,creation_idempotency_key)
          VALUES($1,$2,1,'active',$3,$4,$5,$6,$7,$7,now(),$6)`,
          [workspace, source, quality, retention, license, bindingHash, actor]);
        }
        const query=randomUUID(),plan=randomUUID(),profile=randomUUID(),slot=randomUUID();
        if(scenario!=="missingProfile")await client.query(`INSERT INTO brand_os_profiles(id,organization_id,brand_id,name,status,version,metadata)
          VALUES($1,$2,$3,'Synthetic','active',1,jsonb_build_object('snapshot_hash',$4::text))`,[profile,organization,brand,scenario==="missingSnapshot"?null:sha("profile")]);
        if(!fresh){
        await client.query(`INSERT INTO signal_governance_control_operations(workspace_id,actor_user_id,action,request_digest,idempotency_key,status)
          VALUES($1,$2,'reconcile-acquisition-plan',$3,$3,'in_progress')`,[workspace,actor,sha("plan")]);
        await client.query(`INSERT INTO signal_acquisition_plans(id,workspace_id,plan_version,status,brand_os_profile_id,
          brand_os_profile_version,brand_os_digest,identity_catalog_digest,draft_digest,created_by_user_id,creation_idempotency_key,request_digest,created_at)
          VALUES($1,$2,1,'draft',$3,1,$4,$5,$5,$6,$5,$5,now()+$7::interval)`,[plan,workspace,profile,sha("profile"),sha("plan"),actor,scenario==="draft"?"1 hour":"0"]);
        if (scenario==="draft") {
          // Exercise the real comparison and the discard trigger, then restore
          // the draft for the existing provisioning and publication checks.
          await client.query("BEGIN");
          try {
            const row=(await client.query("SELECT draft_revision,draft_digest FROM signal_acquisition_plans WHERE id=$1",[plan])).rows[0];
            const expected={workspaceId:workspace,actorId:actor,version:1,revision:row.draft_revision,digest:row.draft_digest};
            for (const stale of [{workspaceId:randomUUID()},{version:2},{revision:expected.revision+1},{digest:sha("stale")}]) {
              assert.equal(await discardAcquisitionDraft(client,{...expected,...stale}),false);
            }
            assert.equal(await discardAcquisitionDraft(client,expected),true);
            assert.equal(await discardAcquisitionDraft(client,expected),false);
            assert.deepEqual((await client.query("SELECT status,retired_by_user_id FROM signal_acquisition_plans WHERE id=$1",[plan])).rows,
              [{status:"discarded",retired_by_user_id:actor}]);
          } finally { await client.query("ROLLBACK"); }
        }
        await client.query(`INSERT INTO signal_acquisition_slots(id,workspace_id,plan_id,slot_key,slot_version,scope,entity_type,entity_id,
          entity_revision_digest,label,desired_state,position,definition_hash,created_by_user_id)
          VALUES($1,$2,$3,'primary-brand',1,'primary_brand','brand',$4,$5,'Synthetic',$7,1,$5,$6)`,[slot,workspace,plan,brand,sha("slot"),actor,scenario==="retiredSlot"?"retired":"active"]);
        await client.query(`INSERT INTO signal_governance_control_operations(workspace_id,actor_user_id,action,request_digest,idempotency_key,status)
          VALUES($1,$2,'create-acquisition-query',$3,$3,'in_progress')`,[workspace,actor,sha("query")]);
        await client.query(`INSERT INTO signal_acquisition_query_versions(id,workspace_id,plan_id,slot_id,query_key,query_version,
          data_source_id,provider_key,provider_syntax_version,provider_schema_version,query_text_private,structured_terms,query_hash,
          definition_hash,cadence,default_period_start,default_period_end,timezone,status,effective_from,origin_kind,created_by_user_id,
          creation_idempotency_key,request_digest) VALUES($1,$2,$3,$4,$5,1,$6,$9,$10,$11,'synthetic',
          CASE WHEN $9='monid' THEN jsonb_build_object('network',$13::text) ELSE '{}'::jsonb END,$7,$7,'${scenario==='weeklyGap'?'weekly':'daily'}',current_date-(CASE WHEN $9='monid' THEN 120 ELSE 30 END),current_date,'UTC',$12,now(),'operator',$8,$7,$7)`,
          [query,workspace,plan,slot,"query-sha256-"+sha("q").slice(7),source,sha("query"),actor,provider,
            monid?"keyword-v1":"lql-v2",monid?"monid-v1":"sentione-listen-v2",scenario==="dailyHuman"?"draft":"current",scenario==="partialManual"?"x":scenario==="renewedInstagram"?"instagram":"tiktok"]);
        if(scenario==="overlap"){
          await client.query(`INSERT INTO signal_governance_control_operations(workspace_id,actor_user_id,action,request_digest,idempotency_key,status)
            VALUES($1,$2,'create-acquisition-query',$3,$3,'in_progress')`,[workspace,actor,sha("old")]);
          await client.query(`INSERT INTO signal_acquisition_query_versions(workspace_id,plan_id,slot_id,query_key,query_version,
            data_source_id,provider_key,provider_syntax_version,provider_schema_version,query_text_private,structured_terms,query_hash,
            definition_hash,cadence,default_period_start,default_period_end,timezone,status,effective_from,origin_kind,origin_reference_id,
            created_by_user_id,creation_idempotency_key,request_digest)
            SELECT workspace_id,plan_id,slot_id,$2,1,data_source_id,provider_key,provider_syntax_version,provider_schema_version,
            'Nube',structured_terms,$3,$3,cadence,default_period_start,default_period_end,timezone,status,effective_from,
            origin_kind,$4,created_by_user_id,$3,$3 FROM signal_acquisition_query_versions WHERE id=$1`,
            [query,"query-sha256-"+sha("old").slice(7),sha("old"),revision]);
        }
  if (scenario==="dailyHuman") {
    const op = randomUUID();
    await client.query(
      `INSERT INTO signal_governance_control_operations(id,workspace_id,actor_user_id,action,request_digest,idempotency_key,status)
      VALUES($1,$2,$3,'review-acquisition-query',$4,$4,'in_progress')`,
      [op, workspace, actor, sha("review")],
    );
    await client.query(
      `INSERT INTO signal_acquisition_query_review_events(workspace_id,query_version_id,operation_id,decision,
      evidence,evidence_hash,decided_by_user_id,event_hash) VALUES ($1,$2,$3,'approved','ok',$4,$5,$4)`,
      [workspace, query, op, sha("ok"), actor],
    );
    await client.query("UPDATE signal_acquisition_query_versions SET status='current' WHERE id=$1", [query]);
  }

        if(scenario!=="draft")await client.query(`UPDATE signal_acquisition_plans SET status='current',definition_hash=draft_digest,
          effective_from=now(),promoted_at=now(),promoted_by_user_id=$2 WHERE id=$1`,[plan,actor]);
        }
        await client.query(`INSERT INTO signal_connector_accounts(id,provider,account_key,credential_fingerprint,active,
          cycle_start,cycle_end,request_limit,delivery_limit,byte_limit,window_limit,parallelism,page_micro_usd,
          tranche_micro_usd,tariff_revision) VALUES($1,$4,$2,$3,true,now()-interval '1 day',now()+interval '1 day',
          100,10000,1000000000,100,2,$5,$6,1)`,[account,randomUUID(),sha(account).slice(7),provider,monid?1000:1,scenario==="multiple"?100000:monid?7200:1]);
        if(!fresh)await client.query(`INSERT INTO signal_connector_connections(workspace_id,organization_id,brand_id,account_id,data_source_id,
          query_id,binding_id,rights_hash,project_ref,coverage_verified,active,expires_at,revision)
          SELECT $1,$2,$3,$4,$5,$6,id,definition_hash,$7,true,true,now()+interval '1 day',1 FROM signal_provenance_policy_bindings
          WHERE workspace_id=$1 AND data_source_id=$5`,[workspace,organization,brand,account,source,query,scenario==="partialManual"?"x":scenario==="renewedInstagram"?"instagram":monid?"tiktok":"123"]);
        if(monid) await client.query(`UPDATE signal_connector_connections SET filters='{"comments":{"topPosts":1,"perPost":1}}' WHERE query_id=$1`,[query]);
        await client.query("COMMIT");
        const checkLicense=async(version: number)=>{
          const result=await client.query(`SELECT l.policy_version,l.definition_hash=signal_licensing_policy_definition_hash(l.id) valid,
            array_agg(u.usage_purpose ORDER BY u.usage_purpose) FILTER(WHERE u.decision='allowed') allowed
            FROM signal_licensing_policies l JOIN signal_licensing_policy_usages u
              ON u.workspace_id=l.workspace_id AND u.licensing_policy_id=l.id
            WHERE l.workspace_id=$1 AND l.policy_key='monid-license' AND l.status='active' GROUP BY l.id`,[workspace]);
          assert.deepEqual(result.rows,[{policy_version:version,valid:true,allowed:[
            "client-derived-metrics","client-mention-list","client-text-or-excerpt","internal-qa","llm-processing"]}]);
        };
        if(scenario==="legacyLicense"){
          const {readFile}=await import("node:fs/promises");
          const sql=await readFile(new URL("./0409_monid_mention_rights.sql",import.meta.url),"utf8");
          await client.query("DELETE FROM signal_studio_pending WHERE workspace_id=$1",[workspace]);
          await client.query(sql);
          const pending=await client.query("SELECT 1 FROM signal_studio_pending WHERE workspace_id=$1",[workspace]);
          assert.ok(pending.rowCount,"refresh existing mentions on the next Studio projection");
          await client.query(sql);
          await checkLicense(2);
          const rows=await client.query(`SELECT b.binding_version,b.quality_policy_id,b.retention_policy_id,
            b.definition_hash=c.rights_hash valid,c.active,c.coverage_verified FROM signal_connector_connections c
            JOIN signal_provenance_policy_bindings b ON b.id=c.binding_id AND b.workspace_id=c.workspace_id
              AND b.data_source_id=c.data_source_id AND b.status='active'
            JOIN signal_licensing_policies l ON l.id=b.licensing_policy_id AND l.status='active'
            WHERE c.workspace_id=$1 AND c.query_id=$2`,[workspace,query]);
          assert.deepEqual(rows.rows,[{binding_version:2,quality_policy_id:quality,retention_policy_id:retention,
            valid:true,active:true,coverage_verified:true}]);
          const old=await client.query(`SELECT l.status,u.decision,b.status binding FROM signal_licensing_policies l
            JOIN signal_licensing_policy_usages u ON u.licensing_policy_id=l.id AND u.usage_purpose='client-text-or-excerpt'
            JOIN signal_provenance_policy_bindings b ON b.licensing_policy_id=l.id WHERE l.id=$1`,[license]);
          assert.deepEqual(old.rows,[{status:"retired",decision:"prohibited",binding:"retired"}]);
          return;
        }
        const scope={workspace,actor};
        if((scenario==="renewed" || scenario==="renewedInstagram") || scenario==="overlap" || scenario==="partialManual" || human || fresh || scenario==="over" || scenario==="review" || scenario==="supersede" || scenario==="monid" || scenario==="client" || scenario==="unverified" || scenario==="clientWait"){
          await client.query("BEGIN");
          const previous=[process.env.NOISIA_CONNECTORS_ENABLED,process.env.NOISIA_AGENT_SOURCES_ENABLED,process.env.NOISIA_WORKSPACE_NUMERIC_PRODUCER_ENABLED];
          process.env.NOISIA_WORKSPACE_NUMERIC_PRODUCER_ENABLED="true";
          process.env.NOISIA_CONNECTORS_ENABLED=process.env.NOISIA_AGENT_SOURCES_ENABLED="true";
          try{
            const {advanceSourcePlans,continueSourcePlan,sourcePanel,sourceTool}=await import("../source-plans");
            const {approveBrandEngagementBriefV1}=await import("../brand-engagements");
            const {monidConnector}=await import("../../../services/workers/src/providers/monid");
            const engagement=randomUUID(),conversation=randomUUID();
            const s={...scope,brand,organization,engagement,revision:1};
            // Synthetic classifier projection. The import and plan remain the
            // real migrated tables. No classifier, embeddings or queue needed.
            const focus=async()=>{
              await client.query(`SET LOCAL search_path=pg_temp,public; CREATE TEMP TABLE signal_studio_roots(
                workspace_id uuid,root_id uuid,category_focus text,lang text,metrics boolean,evidence boolean,
                text_valid boolean,primary key(workspace_id,root_id)) ON COMMIT DROP`);
              await client.query(`INSERT INTO pg_temp.signal_studio_roots
                SELECT workspace_id,id,'about',language,true,true,true FROM mentions WHERE workspace_id=$1`,[workspace]);
            };
            const owner=scenario==="client" || scenario==="multiple" || scenario==="clientWait"?randomUUID():actor;
            if(scenario==="unverified")await client.query("UPDATE signal_connector_connections SET coverage_verified=false WHERE query_id=$1",[query]);
            if(owner!==actor) {
              await client.query("INSERT INTO users(id,email,user_type,primary_role,organization_id,status) VALUES($1,$2,'client','client_admin',$3,'active')",[owner,owner+"@example.invalid",organization]);
              await client.query("INSERT INTO user_brand_access(user_id,brand_id,access_level) VALUES($1,$2,'admin')",[owner,brand]);
              await client.query("DELETE FROM signal_connector_connections WHERE query_id=$1",[query]);
            }
            await client.query(`INSERT INTO brand_engagements(id,brand_id,kind,title,created_by_user_id)
              VALUES($1,$2,'brand_study','Synthetic engagement',$3)`,[engagement,brand,owner]);
            await client.query(`INSERT INTO brand_engagement_brief_revisions(id,engagement_id,revision,template_key,template_version,
              answers,content_digest,provenance,created_by_user_id) VALUES($1,$2,1,'synthetic',1,$3,$4,'human',$5)`,
              [revision,engagement,scenario==="renewedInstagram"?{networks:["instagram"],keywords:"#NubeMéxico",markets:"México",history_months:["m3"]}:scenario==="facebook"?{networks:["facebook"],markets:"México",keywords:"Nube",history_months:["m1"]}:scenario==="maps"?{networks:["google_maps"],markets:"México",keywords:"NUB, NUB México",history_months:["m1"]}:scenario==="badTag"?{keywords:"!!!"}:scenario==="badTerm"?{keywords:"one\u0001two",networks:["x"]}:
                {...(scenario==="review"?{markets:"México"}:{}),networks:scenario==="partialManual"?["x","tiktok"]:scenario==="legacyInvalid" || scenario==="invalidManual"?[]:scenario==="multiple"?["tiktok","x","instagram","facebook"]:["tiktok"],keywords:"Nube",history_months:["m3"]},sha("Nube"),owner]);
            await client.query(`INSERT INTO brand_onboarding_conversations(id,opened_by_user_id,brand_id,engagement_id,locale,linked_at)
              VALUES($1,$2,$3,$4,$5,now())`,[conversation,owner,brand,engagement,scenario==='maps'?'en-US':'es-MX']);
            await client.query("INSERT INTO onboarding_agent_sessions(conversation_id) VALUES($1)",[conversation]);
            if(scenario==="clientWait")await client.query("UPDATE signal_connector_accounts SET active=false WHERE id=$1",[account]);
            if(scenario==="noAccount")await client.query("UPDATE signal_connector_accounts SET active=false WHERE id=$1",[account]);
            if(human || scenario==="manyAccounts")await client.query(`INSERT INTO signal_connector_accounts(id,provider,account_key,credential_fingerprint,active,
              cycle_start,cycle_end,request_limit,delivery_limit,byte_limit,window_limit,parallelism,page_micro_usd,tranche_micro_usd,tariff_revision)
              VALUES(gen_random_uuid(),'monid',$1,$2,true,now()-interval '1 day',now()+interval '1 day',100,10000,1000000000,100,2,1000,7200,1)`,[randomUUID(),sha("monid").slice(7)]);
            async function addDraft(offset: string) {
              await client.query(`INSERT INTO signal_governance_control_operations(workspace_id,actor_user_id,action,request_digest,idempotency_key,status)
                VALUES($1,$2,'reconcile-acquisition-plan',$3,$3,'in_progress')`,[workspace,actor,sha("edit")]);
              await client.query(`INSERT INTO signal_acquisition_plans(workspace_id,plan_version,status,brand_os_profile_id,
                brand_os_profile_version,brand_os_digest,identity_catalog_digest,draft_digest,created_by_user_id,creation_idempotency_key,request_digest,supersedes_plan_id,created_at)
                VALUES($1,2,'draft',$2,1,$3,$4,$4,$5,$4,$4,$6,clock_timestamp()+$7::interval)`,
                [workspace,profile,sha("profile"),sha("edit"),actor,plan,offset]);
            }
            if(scenario==="oldDraft" || scenario==="brandDraft"){
              await addDraft(scenario==="oldDraft"?"-2 days":"1 hour");
              if(scenario==="brandDraft"){
                await client.query("UPDATE brand_os_profiles SET status='retired' WHERE id=$1",[profile]);
                await client.query(`INSERT INTO brand_os_profiles(organization_id,brand_id,name,status,version,metadata)
                  VALUES($1,$2,'Synthetic','active',2,jsonb_build_object('snapshot_hash',$3::text))`,[organization,brand,sha("v2")]);
              }
            }
            if(scenario==="recovery" || scenario==="oldDraft" || scenario==="newerDraft")process.env.NOISIA_AGENT_SOURCES_ENABLED="false";
            const approval={database:pool,actor_user_id:owner,brand_id:brand,engagement_id:engagement,revision:1,chat:true};
            if(scenario==="badTag" || scenario==="badTerm"){
              process.env.NOISIA_AGENT_SOURCES_ENABLED="false";
              await assert.rejects(approveBrandEngagementBriefV1({...approval,chat:scenario==="badTerm"}),
                {code:"engagement_brief_invalid",status:422});
              assert.equal((await client.query("SELECT approved_revision FROM brand_engagements WHERE id=$1",[engagement])).rows[0].approved_revision,null);
              return;
            }
            if(scenario==="disabledQueue" || scenario==="noContext"){
              await client.query("UPDATE brand_engagements SET status='approved',approved_revision=1,approved_by_user_id=$2,approved_at=now() WHERE id=$1",[engagement,actor]);
              if(scenario==="noContext"){
                const {sourceActor}=await import("../source-authority");
                await client.query("UPDATE users SET status='suspended' WHERE id=$1",[sourceActor]);
                await advanceSourcePlans(pool);
                const wait=(await client.query("SELECT journal->'sourceWait' wait FROM onboarding_agent_sessions WHERE conversation_id=$1",[conversation])).rows[0].wait;
                assert.ok(wait?.attempted && wait.revision===revision);
                return;
              }
              const disabled=randomUUID();
              await client.query("INSERT INTO organizations(id,slug,legal_name,display_name,status) VALUES($1,$2,'Disabled','Disabled','active')",[disabled,"disabled-"+disabled.slice(0,8)]);
              await client.query("INSERT INTO noisia_features(feature,organization_id,enabled) VALUES('connectors',$1,false)",[disabled]);
              for(let i=0;i<9;i++){
                const b=randomUUID(),e=randomUUID(),c=randomUUID();
                await client.query(`INSERT INTO brands(id,organization_id,slug,name,display_name,countries,status)
                  VALUES($1,$2,$3,'Disabled','Disabled',ARRAY['MX']::char(2)[],'active')`,[b,disabled,"disabled-"+b.slice(0,8)]);
                await client.query("INSERT INTO brand_engagements(id,brand_id,kind,title,created_by_user_id) VALUES($1,$2,'brand_study','Disabled',$3)",[e,b,actor]);
                await client.query(`INSERT INTO brand_engagement_brief_revisions(engagement_id,revision,template_key,template_version,answers,content_digest,provenance,created_by_user_id)
                  VALUES($1,1,'synthetic',1,'{}',$2,'human',$3)`,[e,sha(e),actor]);
                await client.query("UPDATE brand_engagements SET status='approved',approved_revision=1,approved_by_user_id=$2,approved_at=now()-interval '1 day' WHERE id=$1",[e,actor]);
                await client.query("INSERT INTO brand_onboarding_conversations(id,opened_by_user_id,brand_id,engagement_id,locale,linked_at) VALUES($1,$2,$3,$4,'es-MX',now())",[c,actor,b,e]);
                await client.query("INSERT INTO onboarding_agent_sessions(conversation_id) VALUES($1)",[c]);
              }
              await advanceSourcePlans(pool);
              assert.equal((await client.query("SELECT FROM signal_source_plans WHERE revision_id=$1",[revision])).rowCount,1);
              assert.equal((await client.query("SELECT FROM signal_source_plans p JOIN signal_workspaces w ON w.id=p.workspace_id WHERE w.organization_id=$1",[disabled])).rowCount,0);
              return;
            }
            if(scenario==="invalidManual"){
              await assert.rejects(approveBrandEngagementBriefV1({...approval,chat:false}),{code:"engagement_brief_invalid"});
              return;
            }
            if(scenario==="legacyInvalid"){
              await client.query("UPDATE brand_engagements SET status='approved',approved_revision=1,approved_by_user_id=$2,approved_at=now() WHERE id=$1",[engagement,actor]);
              await advanceSourcePlans(pool);
              const wait=(await client.query("SELECT journal->'sourceWait' wait FROM onboarding_agent_sessions WHERE conversation_id=$1",[conversation])).rows[0].wait;
              assert.ok(wait?.attempted,"even failed preparations must rotate");
              assert.equal(wait.revision,revision);
              assert.equal((await sourcePanel(pool,workspace,actor))?.view.issue,"invalidCollection");
              return;
            }
            if(scenario==="dailyHuman"){
              await client.query("UPDATE signal_connector_connections SET auto_actor=$2,auto_until=now()+interval '15 days' WHERE query_id=$1",[query,actor]);
              await (await import("../continuous-ingestion")).setIngestion(pool,s,true);
              await client.query("UPDATE signal_connector_connections SET daily_until=now()+interval '2 days' WHERE query_id=$1",[query]);
            }
            assert.equal((await approveBrandEngagementBriefV1(approval)).newlyApproved,true);
            if(scenario==="multiple")await checkLicense(1);
            assert.equal((await approveBrandEngagementBriefV1(approval)).newlyApproved,false);
            if(scenario==="overlap"){
              const {rows}=await client.query(`SELECT q.origin_reference_id origin,c.active FROM signal_acquisition_query_versions q
                JOIN signal_acquisition_plans p ON p.id=q.plan_id LEFT JOIN signal_connector_connections c ON c.query_id=q.id
                WHERE q.workspace_id=$1 AND p.status='current' AND q.status='current'`,[workspace]);
              assert.deepEqual(rows,[{origin:null,active:true}]);
              return;
            }
            if(scenario==="partialManual"){
              const {rows}=await client.query(`SELECT q.structured_terms->>'network' network,q.carried_from_query_version_id prior,c.active
                FROM signal_acquisition_query_versions q JOIN signal_acquisition_plans p ON p.id=q.plan_id
                LEFT JOIN signal_connector_connections c ON c.query_id=q.id
                WHERE q.workspace_id=$1 AND p.status='current' AND q.status='current' ORDER BY 1`,[workspace]);
              assert.deepEqual(rows,[{network:"tiktok",prior:null,active:true},{network:"x",prior:query,active:true}]);
              return;
            }
            if(scenario==="facebook"){
              const run=(await client.query("SELECT id,from_at,until_at FROM signal_connector_runs WHERE workspace_id=$1",[workspace])).rows[0];
              assert.ok(run);
              const dates:string[]=[];
              const route=monidConnector(account,{sleep:async()=>{},send:async({init})=>{
                const {startDate}=JSON.parse(String(init.body)).input.body;
                dates.push(startDate);
                const failed=dates.length===2 || dates.length===3;
                return Response.json({runId:"s"+dates.length,status:"COMPLETED",cost:{value:failed?0:0.001},
                  providerResponse:{httpStatus:failed?504:200},output:failed?null:{data:[{id:startDate,text:"Synthetic entry "+dates.length,
                    createdAt:Date.parse(startDate)+86399000}]}});
              }});
              for(let n=0;n<15;n++){
                await client.query("UPDATE signal_connector_runs SET due_at=now(),ceiling=200000 WHERE id=$1",[run.id]);
                const job=(await dueConnectors(pool)).find(j=>j.id===run.id);
                if(!job)break;
                const attempt=await reserveConnector(pool,job,new Map([[route.format,route]]));
                assert.ok(attempt);
                await settleConnector(pool,attempt,await route.fetch(attempt.input).then(page=>({page}),e=>({error:e.kind,microUsd:e.microUsd})));
                if(n===0){
                  await client.query("UPDATE signal_source_plans SET next_check=now() WHERE revision_id=$1",[revision]);
                  await advanceSourcePlans(pool);
                }
              }
              const expected:string[]=[];
              for(let d=Date.parse(run.from_at.toISOString().slice(0,10));d<+run.until_at;d+=7*86400000)
                expected.push(new Date(d).toISOString().slice(0,10));
              assert.ok(expected.length>=4);
              assert.deepEqual(dates,[expected[0],expected[1],expected[1],...expected.slice(2),expected[1]]);
              const closed=(await client.query("SELECT status,page,reason FROM signal_connector_runs WHERE id=$1",[run.id])).rows[0];
              assert.deepEqual(closed,{status:"importing",page:expected.length,reason:null});
              return;
            }
            if(scenario==="maps"){
              const original=(await client.query("SELECT source_step,query_id,actor_id FROM signal_connector_runs WHERE workspace_id=$1",[workspace])).rows[0];
              assert.equal(original.source_step.language,"es");
              const step={...original.source_step,language:"en",from:new Date(Date.parse(original.source_step.from)+1).toISOString()};
              const {network,probe,term,language}=step;
              assert.deepEqual({network,probe,term,language},{network:"maps",probe:"initial",term:"NUB",language:"en"});
              const requests:Record<string,unknown>[]=[];
              const adapter=monidConnector(account,{send:async({init})=>{
                requests.push(JSON.parse(String(init.body)).input.body);
                return Response.json({runId:"synthetic",cost:{value:"0.0002"},output:{places:[{place_id:"synthetic"}]}});
              },sleep:async()=>{}});
              await client.query("BEGIN");
              try{
                const run=(await client.query("SELECT id FROM signal_connector_runs WHERE workspace_id=$1",[workspace])).rows[0].id;
                let i=0;
                const maps=monidConnector(account,{sleep:async()=>{},send:async()=>Response.json({
                  status:"COMPLETED",runId:"p"+i,cost:{value:0.0002},output:i?
                    {reviews:[{review_id:"saved"+i,date:new Date(Date.parse(original.source_step.from)+i*60000).toISOString(),text:"Saved review "+i}]}:
                    {places:Array.from({length:9},(_,n)=>({place_id:"place"+n,name:"Synthetic "+n}))}
                })});
                for(;i<=8;i++){
                  const job=(await dueConnectors(pool)).find(j=>j.id===run);
                  assert.ok(job,"the next place must be scheduled");
                  const hold=await reserveConnector(pool,job,new Map([[maps.format,maps]]));
                  assert.ok(hold);
                  if(i===8)break;
                  await settleConnector(pool,hold,{page:await maps.fetch(hold.input)});
                  if(i===1){
                    await client.query("UPDATE signal_source_plans SET next_check=now() WHERE revision_id=$1",[revision]);
                    await advanceSourcePlans(pool);
                  }
                }
                await client.query("UPDATE signal_connector_runs SET lease_until=now()-interval '1 minute' WHERE id=$1",[run]);
                await dueConnectors(pool);
                await dueConnectors(pool);
                const lost=(await client.query("SELECT status,reason,page FROM signal_connector_runs WHERE id=$1",[run])).rows[0];
                assert.deepEqual(lost,{status:"importing",reason:"incomplete",page:8},"seal the eight saved pages even without a receipt");
                const b=(await client.query("SELECT * FROM import_batches WHERE connector_run_id=$1",[run])).rows[0];
                await dispatchAndBegin(client,b.id,b.worker_job_id);
                const reader=createSignalSentioneCsvIngester(pool);
                const stored=await connectorObject(pool,b.id,workspace,b.data_source_id);
                const inspection=await reader.inspectSentioneCsvStream({connectorFormat:stored.format,stream:stored.stream});
                const imported=await reader.ingestSentioneCsvStream({workspaceId:workspace,dataSourceId:b.data_source_id,
                  importBatchId:b.id,sourceFileName:"monid-v1",sourceTimezone:"UTC",connectorFormat:stored.format,
                  stream:(await connectorObject(pool,b.id,workspace,b.data_source_id)).stream});
                assert.equal(imported.stats.included_count,7);
                await client.query("SELECT * FROM complete_signal_workspace_import_v1($1,$2,$3,7,7,0,0,$4)",
                  [b.id,b.worker_job_id,imported.fileHash,inspection.sizeBytes]);
                await dueConnectors(pool);
                await scheduleConnectors(pool);
                assert.equal((await sourcePanel(pool,workspace,actor))!.view.gaps[0]?.term,"NUB");
                assert.equal((await client.query("SELECT FROM signal_connector_attempts WHERE run_id=$1",[run])).rowCount,9);
                assert.equal((await client.query("SELECT FROM signal_connector_receipts rc JOIN signal_connector_attempts a ON a.id=rc.attempt_id WHERE a.run_id=$1 AND rc.outcome='reserved_maximum'",[run])).rowCount,1);
              }finally{await client.query("ROLLBACK");}
              // A16. The place is part of the review, even when the review does
              // not name the business or belongs to a different category.
              await client.query("BEGIN");
              try {
                const responses:unknown[]=[{places:[
                  {place_id:"p",name:"Sample North",category:"Bakery",city:"North"},
                  {place_id:"q",name:"Sample South",category:"Stationery",address:"South"},
                  {place_id:"r"}]}];
                const run=(await client.query("SELECT id FROM signal_connector_runs WHERE workspace_id=$1",[workspace])).rows[0].id;
                const maps=monidConnector(account,{sleep:async()=>{},send:async()=>Response.json({
                  status:"COMPLETED",runId:"maps",cost:{value:0.0002},output:responses.shift()
                })});
                for(let i=0;i<4;i++){
                  const job=(await dueConnectors(pool)).find(j=>j.id===run);
                  assert.ok(job,JSON.stringify((await client.query("SELECT page,reason,status FROM signal_connector_runs WHERE id=$1",[run])).rows));
                  const held=await reserveConnector(pool,job,new Map([[maps.format,maps]]));
                  assert.ok(held);
                  if(i) responses.push({reviews:[{review_id:"r"+i,date:new Date(Date.parse(held.input.from)+i*60000).toISOString(),text:"Nice service "+i}]});
                  await settleConnector(pool,held,{page:await maps.fetch(held.input)});
                  if(i===1){
                    await client.query("UPDATE signal_source_plans SET next_check=now() WHERE revision_id=$1",[revision]);
                    await advanceSourcePlans(pool);
                  }
                }
                const b=(await client.query("SELECT id,worker_job_id,data_source_id FROM import_batches WHERE connector_run_id=$1",[run])).rows[0];
                assert.ok(b);
                await dispatchAndBegin(client,b.id,b.worker_job_id);
                const reader=createSignalSentioneCsvIngester(pool);
                const stored=await connectorObject(pool,b.id,workspace,b.data_source_id);
                const inspection=await reader.inspectSentioneCsvStream({connectorFormat:stored.format,stream:stored.stream});
                const imported=await reader.ingestSentioneCsvStream({workspaceId:workspace,dataSourceId:b.data_source_id,
                  importBatchId:b.id,sourceFileName:"monid-v1",sourceTimezone:"UTC",connectorFormat:stored.format,
                  stream:(await connectorObject(pool,b.id,workspace,b.data_source_id)).stream});
                assert.equal(imported.stats.record_count,3);
                await client.query("SELECT * FROM complete_signal_workspace_import_v1($1,$2,$3,3,3,0,0,$4)",
                  [b.id,b.worker_job_id,imported.fileHash,inspection.sizeBytes]);
                const read=async()=> (await client.query(`SELECT content_type,title,raw_metadata#>>'{row,context}' context
                  FROM mentions WHERE workspace_id=$1 AND source_file_id=$2 ORDER BY published_at`,[workspace,b.id])).rows;
                const records=await read();
                assert.deepEqual(records.map(r=>r.content_type),["review","review","review"]);
                assert.deepEqual(records.map(r=>r.context),["Sample North · Bakery · North","Sample South · Stationery · South",""]);
                assert.equal(records[0].title,records[0].context);
                const {SIGNAL_CATEGORY_FOCUS_TEXT_SQL_V1}=await import("../signal-focus-input");
                const inputs=await client.query(`SELECT ${SIGNAL_CATEGORY_FOCUS_TEXT_SQL_V1} input FROM mentions mention
                  CROSS JOIN (SELECT ''::text AS text) item WHERE workspace_id=$1 AND source_file_id=$2 ORDER BY published_at`,[workspace,b.id]);
                const judge=(text:string)=>text.includes("Bakery")?"about":"other_sense";
                assert.deepEqual(inputs.rows.map(r=>judge(r.input)),["about","other_sense","other_sense"]);
                assert.match(inputs.rows[1].input,/Stationery.*Nice service/s);
                assert.equal(inputs.rows[2].input,"Nice service 3");
                const {backfillMonidReviews}=await import("../monid-backfill");
                await client.query(`UPDATE mentions SET content_type='post',title=NULL,raw_metadata=raw_metadata#-'{row,context}'
                  WHERE workspace_id=$1 AND source_file_id=$2`,[workspace,b.id]);
                assert.equal((await backfillMonidReviews(client,workspace)).recoverable,2);
                assert.equal((await backfillMonidReviews(client,randomUUID(),true)).written,0);
                assert.equal((await backfillMonidReviews(client,workspace,true)).written,2);
                assert.equal((await backfillMonidReviews(client,workspace,true)).written,0);
                assert.deepEqual((await read()).slice(0,2),records.slice(0,2));
                assert.equal((await read())[2].context,null);
              } finally { await client.query("ROLLBACK"); }
              // Simulate a legacy term rejected before a provider attempt.
              await client.query("BEGIN");
              try {
                await client.query(`UPDATE signal_source_plans SET state=jsonb_set(state,'{language}','"en"') WHERE revision_id=$1`,[revision]);
                const fail=new Map([[adapter.format,{...adapter,supports:()=>false}]]);
                const tick=async()=>{
                  await client.query("UPDATE signal_source_plans SET next_check=now() WHERE revision_id=$1",[revision]);
                  await advanceSourcePlans(pool);
                };
                await reserveConnector(pool,(await dueConnectors(pool))[0]!,fail);
                assert.equal((await sourcePanel(pool,workspace,actor))?.view.mapsScope,true);
                await tick();
                const retry=(await client.query("SELECT id,source_step FROM signal_connector_runs WHERE workspace_id=$1 AND status='queued'",[workspace])).rows;
                assert.deepEqual(retry.map(r=>[r.source_step.term,r.source_step.retry,r.source_step.language]),[["NUB",1,"es"]]);
                await tick();
                assert.equal((await client.query("SELECT 1 FROM signal_connector_runs WHERE workspace_id=$1 AND status='queued'",[workspace])).rowCount,1);
              } finally { await client.query("ROLLBACK"); }
              // A paid place without any reviews cannot leave a candidate
              // pending forever or prevent the next term from running.
              await client.query("BEGIN");
              try {
                await client.query("UPDATE signal_connector_runs SET status='empty' WHERE workspace_id=$1",[workspace]);
                const tick=async()=>{
                  await client.query("UPDATE signal_source_plans SET next_check=now() WHERE revision_id=$1",[revision]);
                  await advanceSourcePlans(pool);
                };
                for(const consulta of ["synthetic north","synthetic south"])
                  await sourceTool(pool,s,"fuentes__probar",{red:"maps",consulta});
                await tick();
                const id=(await client.query("SELECT id FROM signal_connector_runs WHERE workspace_id=$1 AND source_step->>'probe'='candidate'",[workspace])).rows[0]?.id;
                assert.ok(id);
                const failed=monidConnector(account,{sleep:async()=>{},send:async()=>Response.json({
                  runId:"reviews",status:"COMPLETED",cost:{value:0},output:null,providerResponse:{httpStatus:504}
                })});
                for(const route of [adapter,failed,failed,failed]){
                  await client.query("UPDATE signal_connector_runs SET due_at=now() WHERE id=$1",[id]);
                  const job=(await dueConnectors(pool)).find(j=>j.id===id);
                  assert.ok(job);
                  const attempt=await reserveConnector(pool,job,new Map([[route.format,route]]));
                  assert.ok(attempt);
                  await settleConnector(pool,attempt,await route.fetch(attempt.input).then(page=>({page}),
                    e=>({error:e.kind,microUsd:e.microUsd,terminal:e.terminal})));
                }
                assert.equal((await client.query("SELECT status FROM signal_connector_runs WHERE id=$1",[id])).rows[0].status,"partial");
                await tick();
                const channel=(await sourcePanel(pool,workspace,actor))!.view.channels[0]!;
                assert.deepEqual(channel.pending,["synthetic south"]);
                assert.equal((await client.query("SELECT source_step->>'term' term FROM signal_connector_runs WHERE workspace_id=$1 AND status='queued'",[workspace])).rows[0]?.term,"synthetic south");
              } finally { await client.query("ROLLBACK"); requests.length=0; }
              for (const status of [401,403]) {
                await client.query("BEGIN");
                try {
                  await client.query("UPDATE signal_connector_runs SET status='empty' WHERE workspace_id=$1",[workspace]);
                  await sourceTool(pool,s,"fuentes__probar",{red:"maps",consulta:"new sector"});
                  const tick=async()=>{
                    await client.query("UPDATE signal_source_plans SET next_check=now() WHERE revision_id=$1",[revision]);
                    await advanceSourcePlans(pool);
                  };
                  await tick();
                  const service=monidConnector(account,{sleep:async()=>{},send:async()=>status===401?
                    Response.json({cost:{value:0}},{status}):Response.json({runId:"failed",cost:{value:0},status:"COMPLETED",providerResponse:{httpStatus:status}})});
                  const job=(await dueConnectors(pool))[0]!;
                  const held=await reserveConnector(pool,job,new Map([[service.format,service]]));
                  assert.ok(held);
                  await settleConnector(pool,held,await service.fetch(held.input).then(page=>({page}),e=>({error:e.kind,microUsd:e.microUsd})));
                  await tick();
                  const channel=(await sourcePanel(pool,workspace,actor))!.view.channels[0]!;
                  assert.deepEqual(channel.pending,["new sector"]);
                  const state=(await client.query("SELECT status,reason,due_at>now() deferred FROM signal_connector_runs WHERE id=$1",[job.id])).rows[0];
                  assert.deepEqual(state,{status:"waiting",reason:"service",deferred:true});
                  await client.query("UPDATE signal_connector_runs SET due_at=now() WHERE id=$1",[job.id]);
                  const retry=await reserveConnector(pool,(await dueConnectors(pool))[0]!,new Map([[adapter.format,adapter]]));
                  assert.ok(retry);
                  assert.equal(retry.input.query,"new sector");
                  await settleConnector(pool,retry,{page:await adapter.fetch(retry.input)});
                } finally {await client.query("ROLLBACK");requests.length=0;}
              }
              // A previously sealed English probe remains valid after the language fix.
              await client.query("UPDATE signal_connector_runs SET status='failed',reason='scope' WHERE workspace_id=$1",[workspace]);
              const {queueSourceStep}=await import("../signal-connectors");
              const previous=await queueSourceStep(client,{workspace,actor:original.actor_id},revision,original.query_id,step);
              assert.ok(previous);
              const decisions:boolean[]=[];
              const check={...adapter,supports:(input:Parameters<typeof adapter.supports>[0])=>{
                decisions.push(adapter.supports(input));
                assert.ok(adapter.supports({...input,filters:{location:"México"}}));
                return decisions.at(-1)!;
              }};
              const held=await reserveConnector(pool,(await dueConnectors(pool)).find(job=>job.id===previous)!,new Map([[adapter.format,check]]));
              const result=(await client.query(`SELECT status,reason,(SELECT count(*)::int FROM signal_connector_attempts WHERE run_id=r.id) attempts
                FROM signal_connector_runs r WHERE workspace_id=$1 AND r.id=$2`,[workspace,previous])).rows[0];
              assert.deepEqual(decisions,[true],JSON.stringify(result));
              assert.ok(held);
              assert.equal(result.attempts,1);
              const places=await adapter.fetch(held.input);
              assert.ok(places.cursor);
              assert.deepEqual(requests,[{query:"NUB",location:"México",limit:20}]);
              return;
            }
            if(scenario==="inFlight"){
              let when=0;
              const adapter=monidConnector(account,{send:async()=>Response.json({runId:"synthetic",cost:{value:"0.00038"},
                output:{data:[{id:"test",text:"Nube #Alba",language:"en",region:"PE",createdAt:when,url:"https://example.test/nube"}]}}),sleep:async()=>{}});
              const held=await reserveConnector(pool,(await dueConnectors(pool))[0]!,new Map([[adapter.format,adapter]]));
              assert.ok(held);
              when=Date.parse(held.input.from)+1;
              const page=await adapter.fetch(held.input);
              for(const phase of ["pendingSend","pendingImport","serviceSend","serviceImport","humanSend","humanImport","humanLate"]){
                const importing=phase.endsWith("Import");
                await client.query("BEGIN");
                if(importing){
                  await settleConnector(pool,held,{page});
                  await client.query("UPDATE signal_source_plans SET next_check=now() WHERE revision_id=$1",[revision]);
                  await advanceSourcePlans(pool);
                  assert.equal((await client.query("SELECT status FROM signal_connector_runs WHERE id=$1",[held.run.id])).rows[0].status,"importing");
                }
                if(phase.startsWith("human")){
                  const next=(await client.query("SELECT id FROM signal_acquisition_plans WHERE workspace_id=$1 AND status='current'",[workspace])).rows[0].id;
                  await client.query(`INSERT INTO signal_governance_control_operations(workspace_id,actor_user_id,action,request_digest,idempotency_key,status)
                    VALUES($1,$2,'reconcile-acquisition-plan',$3,$3,'in_progress')`,[workspace,actor,sha("edit")]);
                  const edit=randomUUID();
                  await client.query(`INSERT INTO signal_acquisition_plans(id,workspace_id,plan_version,status,brand_os_profile_id,
                    brand_os_profile_version,brand_os_digest,identity_catalog_digest,draft_digest,created_by_user_id,creation_idempotency_key,request_digest,supersedes_plan_id)
                    VALUES($1,$2,2,'draft',$3,1,$4,$5,$5,$6,$5,$5,$7)`,[edit,workspace,profile,sha("profile"),sha("edit"),actor,next]);
                  await client.query(`UPDATE signal_acquisition_plans SET status='retired',retired_at=CASE WHEN $3 THEN
                    (SELECT sent_at-interval '1 microsecond' FROM signal_connector_attempts WHERE id=$4) ELSE clock_timestamp() END,
                    effective_to=now(),retired_by_user_id=$2 WHERE id=$1`,[next,actor,phase==="humanLate",held.token]);
                  await client.query(`UPDATE signal_acquisition_plans SET status='current',definition_hash=draft_digest,
                    effective_from=now(),promoted_at=now(),promoted_by_user_id=$2 WHERE id=$1`,[edit,actor]);
                } else {
                await client.query(`INSERT INTO brand_engagement_brief_revisions(engagement_id,revision,template_key,template_version,
                  answers,content_digest,provenance,created_by_user_id) VALUES($1,2,'synthetic',1,$2,$3,'human',$4)`,
                  [engagement,{networks:["x"],keywords:"Sol",history_months:["m3"]},sha("changed"),owner]);
                if(phase.startsWith("pending")){
                  // Fail the actual preparation after cancellation. Forward only this
                  // inner savepoint rollback, keeping the fixture's outer fence.
                  const database={connect:async()=>({
                    release:()=>{},
                    query:(sql:string,args:unknown[])=>{
                      if(sql==="ROLLBACK TO SAVEPOINT brief_sources")return connection.query(sql);
                      if(sql.includes("INSERT INTO signal_source_plans"))throw new Error("synthetic setup failure");
                      return client.query(sql,args);
                    }
                  })} as unknown as Pool;
                  await approveBrandEngagementBriefV1({...approval,revision:2,database});
                  assert.equal((await client.query("SELECT approved_revision FROM brand_engagements WHERE id=$1",[engagement])).rows[0].approved_revision,2);
                  assert.equal((await client.query("SELECT revision_id FROM signal_source_plans WHERE workspace_id=$1 AND NOT state?'cancelled'",[workspace])).rows[0].revision_id,revision);
                }else await approveBrandEngagementBriefV1({...approval,revision:2});
                }
                if(phase==="serviceSend")await client.query("UPDATE signal_connector_runs SET cursor_private=$2 WHERE id=$1",
                  [held.run.id,"monid-work-v1:"+JSON.stringify({current:null,pending:[{term:0,cursor:"pending"}],gaps:[],revisiting:false})]);
                if(!importing)await settleConnector(pool,held,{page:{...page,cursor:phase==="serviceSend"?null:"no-more-pages"}});
                if(phase==="humanLate"){
                  assert.deepEqual(
                    (await client.query("SELECT status,reason FROM signal_connector_runs WHERE id=$1",[held.run.id])).rows,
                    [{status:"failed",reason:"authority"}],
                  );
                  assert.equal((await client.query("SELECT FROM import_batches WHERE connector_run_id=$1",[held.run.id])).rowCount,0);
                  await client.query("ROLLBACK");
                  continue;
                }
                await complete(held.run.id,1,0,true);
                assert.deepEqual((await client.query("SELECT status,page FROM signal_connector_runs WHERE source_revision_id=$1",[revision])).rows,[{status:phase==="serviceSend"?"partial":"accepted",page:1}]);
                await client.query("ROLLBACK");
              }
              return;
            }
            if(scenario==="newerDraft"){
              await addDraft("0");
              const pending = () => client.query("SELECT * FROM signal_acquisition_plans WHERE workspace_id=$1 AND status='draft'", [workspace]);
              const before = await pending();
              process.env.NOISIA_AGENT_SOURCES_ENABLED="true";
              await advanceSourcePlans(pool);
              await advanceSourcePlans(pool);
              assert.deepEqual((await pending()).rows,before.rows);
              const panel=(await sourcePanel(pool,workspace,actor))!.view;
              assert.equal(panel.issue,null);
              assert.equal(panel.draftPreserved,true);
              // Even if the current plan is retired in the same transaction,
              // a stale browser must not publish over a newer version.
              await client.query("BEGIN");
              try {
                await client.query(`UPDATE signal_acquisition_plans SET status='retired',retired_at=clock_timestamp(),
                  retired_by_user_id=$2,effective_to=clock_timestamp() WHERE workspace_id=$1 AND status='current'`,[workspace,actor]);
                await assert.rejects(client.query(`UPDATE signal_acquisition_plans SET status='current',definition_hash=draft_digest,
                  promoted_at=clock_timestamp(),promoted_by_user_id=$2,effective_from=clock_timestamp()
                  WHERE workspace_id=$1 AND status='draft'`,[workspace,actor]),{code:"40001"});
              } finally { await client.query("ROLLBACK"); }
              assert.equal((await client.query("SELECT FROM signal_connector_runs WHERE source_revision_id=$1 AND status='queued'",[revision])).rowCount,1);
              return;
            }
            if(scenario==="oldDraft" || scenario==="brandDraft"){
              if(scenario==="oldDraft"){
                assert.equal((await client.query("SELECT FROM signal_source_plans WHERE revision_id=$1",[revision])).rowCount,0);
                process.env.NOISIA_AGENT_SOURCES_ENABLED="true";
                await advanceSourcePlans(pool);
                await advanceSourcePlans(pool);
              }
              const started=await client.query("SELECT FROM signal_connector_runs WHERE source_revision_id=$1 AND status='queued'",[revision]);
              assert.equal(started.rowCount,1,"Fuentes starts once without manual publication");
              const {sourceActor}=await import("../source-authority");
              const history=await client.query(`SELECT plan_version,status,retired_by_user_id,promoted_at FROM signal_acquisition_plans
                WHERE workspace_id=$1 ORDER BY plan_version`,[workspace]);
              assert.deepEqual(history.rows.map(r=>[r.plan_version,r.status]),[[1,"retired"],[2,"discarded"],[3,"current"]]);
              assert.equal(history.rows[1].retired_by_user_id,sourceActor);
              assert.equal(history.rows[1].promoted_at,null);
              return;
            }
            if(scenario==="noAccount" || scenario==="manyAccounts" || scenario==="missingProfile" || scenario==="missingSnapshot" || scenario==="draft"){
              assert.equal((await sourcePanel(pool,workspace,actor))?.view.issue,scenario==="draft"?"draftBlocked":scenario);
              assert.equal((await client.query("SELECT FROM signal_source_plans WHERE workspace_id=$1",[workspace])).rowCount,0);
              if(scenario!=="draft")return;
              assert.deepEqual((await client.query("SELECT id,status FROM signal_acquisition_plans WHERE workspace_id=$1",[workspace])).rows,[{id:plan,status:"draft"}]);
              await client.query(`UPDATE signal_acquisition_plans SET status='current',definition_hash=draft_digest,
                effective_from=now(),promoted_at=now(),promoted_by_user_id=$2 WHERE id=$1`,[plan,actor]);
            }
            if(human || scenario==="newPlan"){
              if(scenario==="recovery" || scenario==="draft"){
                process.env.NOISIA_AGENT_SOURCES_ENABLED="true";
                assert.equal((await client.query("SELECT FROM signal_source_plans WHERE workspace_id=$1",[workspace])).rowCount,0);
                await advanceSourcePlans(pool);
                await advanceSourcePlans(pool);
              }
              const {sourceActor}=await import("../source-authority");
              for(const n of [1,2]){
                if(n===2){
                  await client.query(`INSERT INTO brand_engagement_brief_revisions(engagement_id,revision,template_key,template_version,
                    answers,content_digest,provenance,created_by_user_id) VALUES($1,2,'synthetic',1,$2,$3,'human',$4)`,
                    [engagement,{networks:["instagram","x"],keywords:"Sol",history_months:["m1"]},sha("Sol"),owner]);
                  await approveBrandEngagementBriefV1({...approval,revision:n});
                  assert.equal((await approveBrandEngagementBriefV1({...approval,revision:n})).newlyApproved,false);
                }
                const plans=(await client.query("SELECT id,status,created_by_user_id FROM signal_acquisition_plans WHERE workspace_id=$1 ORDER BY plan_version",[workspace])).rows;
                assert.equal(plans.length,n+Number(human),"one successor for each approval");
                assert.equal(plans.at(-1).created_by_user_id,sourceActor);
                assert.ok(plans.slice(0,-1).every(p=>p.status==="retired"));
                const next=plans.at(-1).id;
                const monid=await client.query(`SELECT q.structured_terms->>'network' network FROM signal_acquisition_query_versions q
                  JOIN brand_engagement_brief_revisions b ON b.id=q.origin_reference_id AND b.revision=$2
                  WHERE plan_id=$1 AND provider_key='monid' ORDER BY 1`,[next,n]);
                assert.deepEqual(monid.rows.map(x=>x.network),n===1?["tiktok"]:["instagram","x"]);
                if(scenario==="retiredSlot"){
                  if(n===2){
                    const chain=await client.query(`SELECT s.slot_version,p.slot_version prior FROM signal_acquisition_slots s
                      LEFT JOIN signal_acquisition_slots p ON p.id=s.supersedes_slot_id
                      WHERE s.plan_id=$1 AND s.slot_key='primary-brand' ORDER BY 1`,[next]);
                    assert.deepEqual(chain.rows,[{slot_version:4,prior:3},{slot_version:5,prior:4}]);
                  }
                  const slots=await client.query(`SELECT q.provider_key,s.desired_state FROM signal_acquisition_query_versions q
                    JOIN signal_acquisition_slots s ON s.id=q.slot_id WHERE q.plan_id=$1 ORDER BY 1`,[next]);
                  assert.deepEqual(slots.rows.map(x=>x.desired_state),[...Array(n).fill("active"),"retired"]);
                  if(n===1)assert.equal((await sourcePanel(pool,workspace,actor))?.view.slotNotice,true);
                }
                if(scenario==="dailyHuman"){
                  const daily=async()=> (await client.query(`SELECT c.daily_grant=prior.daily_grant AS same,c.daily_until>now() live,
                    c.daily_until>now()+interval '7 days' renewed FROM signal_connector_connections c
                    JOIN signal_acquisition_query_versions q ON q.id=c.query_id JOIN signal_connector_connections prior ON prior.query_id=$1
                    WHERE q.plan_id=$2 AND q.provider_key='sentione'`,[query,next])).rows[0];
                  assert.deepEqual(await daily(),{same:true,live:true,renewed:n===2});
                  await (await import("../continuous-ingestion")).refreshIngestion(pool);
                  assert.deepEqual(await daily(),{same:true,live:true,renewed:true});
                  await client.query("BEGIN");
                  await scheduleConnectors(pool);
                  assert.equal((await client.query(`SELECT FROM signal_connector_runs r
                    JOIN signal_acquisition_query_versions q ON q.id=r.query_id
                    WHERE q.plan_id=$1 AND q.provider_key='sentione' AND r.daily_grant IS NOT NULL
                      AND r.status='queued' AND r.automatic`,[next])).rowCount,1);
                  await client.query("ROLLBACK");
                }
                if(human){
                  const carried=await client.query(`SELECT q.definition_hash,q.data_source_id,q.query_text_private,q.cadence,s.label,c.project_ref,c.active
                    FROM signal_acquisition_query_versions q JOIN signal_acquisition_slots s ON s.id=q.slot_id
                    LEFT JOIN signal_connector_connections c ON c.query_id=q.id WHERE q.plan_id=$1 AND q.provider_key='sentione'`,[next]);
                  assert.deepEqual(carried.rows,[{definition_hash:sha("query"),data_source_id:source,query_text_private:"synthetic",cadence:"daily",label:"Synthetic",project_ref:"123",active:true}]);
                }
                assert.equal((await client.query("SELECT FROM signal_connector_runs WHERE workspace_id=$1 AND status='queued'",[workspace])).rowCount,n);
                assert.equal((await sourcePanel(pool,workspace,actor))?.view.issue,null);
                if(scenario==="human" && n===1){
                  // A person can remove Monid. The clock must not put it back.
                  await client.query("BEGIN");
                  await client.query(`INSERT INTO signal_governance_control_operations(workspace_id,actor_user_id,action,request_digest,idempotency_key,status)
                    VALUES($1,$2,'reconcile-acquisition-plan',$3,$3,'in_progress')`,[workspace,actor,sha("edit")]);
                  const edit=randomUUID();
                  await client.query(`INSERT INTO signal_acquisition_plans(id,workspace_id,plan_version,status,brand_os_profile_id,
                    brand_os_profile_version,brand_os_digest,identity_catalog_digest,draft_digest,created_by_user_id,creation_idempotency_key,request_digest,supersedes_plan_id)
                    VALUES($1,$2,3,'draft',$3,1,$4,$5,$5,$6,$5,$5,$7)`,[edit,workspace,profile,sha("profile"),sha("edit"),actor,next]);
                  await client.query(`UPDATE signal_acquisition_plans SET status='retired',retired_at=now(),effective_to=now(),retired_by_user_id=$2 WHERE id=$1`,[next,actor]);
                  await client.query(`UPDATE signal_acquisition_plans SET status='current',definition_hash=draft_digest,
                    effective_from=now(),promoted_at=now(),promoted_by_user_id=$2 WHERE id=$1`,[edit,actor]);
                  await client.query("UPDATE signal_source_plans SET next_check=now() WHERE revision_id=$1",[revision]);
                  await advanceSourcePlans(pool);
                  assert.equal((await sourcePanel(pool,workspace,actor))?.view.issue,"edited");
                  assert.equal((await client.query("SELECT id FROM signal_acquisition_plans WHERE workspace_id=$1 AND status='current'",[workspace])).rows[0].id,edit);
                  await client.query("ROLLBACK");
                }
              }
              return;
            }
            if(scenario==="clientWait"){
              const {loadSignalWorkspaceCapabilitiesStoreV1}=await import("../signal-workspace-capabilities");
              const {sourceActor}=await import("../source-authority");
              const caps=await loadSignalWorkspaceCapabilitiesStoreV1({queryable:client,workspace_id:workspace,actor_user_id:sourceActor});
              assert.equal(caps.can_request_processing,false,"a past approval cannot grant general service access");
              // The real Studio fallback runs in signal-mfp-agent-sources with its application aliases.
              assert.equal((await sourcePanel(pool,workspace,actor))?.view.issue,"noAccount");
              await assert.rejects(sourcePanel(pool,workspace,owner));
              assert.equal((await dueConnectors(pool)).length,0);
              return;
            }
            if(scenario==="unverified"){
              assert.equal((await dueConnectors(pool)).length,0);
              await client.query("UPDATE signal_connector_connections SET coverage_verified=true WHERE query_id=$1",[query]);
              await client.query("UPDATE signal_source_plans SET next_check=now() WHERE revision_id=$1",[revision]);
              await advanceSourcePlans(pool);
              assert.equal((await dueConnectors(pool)).length,1,"late verification starts the first capture");
              return;
            }
            if(fresh){
              const targets=(await client.query(`SELECT q.id,c.project_ref,q.query_text_private,q.cadence,c.auto_actor
                FROM signal_connector_connections c JOIN signal_acquisition_query_versions q ON q.id=c.query_id
                JOIN signal_provenance_policy_bindings b ON b.id=c.binding_id AND b.data_source_id=q.data_source_id
                WHERE c.workspace_id=$1 AND c.brand_id=$2 AND c.source_revision_id=$3 AND b.status='active'`,[workspace,brand,revision])).rows;
              if(scenario==="cadence"){
                assert.deepEqual(targets.map(r=>[r.cadence,r.auto_actor]),[["manual",null]]);
                const categories=async()=>(await client.query(`SELECT canonical_name FROM intelligence_entities
                  WHERE brand_id=$1 AND entity_type='category' AND status='active'`,[brand])).rows;
                assert.deepEqual(await categories(),[],"no industry must not create an invented category");
                const {provisionMonid}=await import("../source-provision");
                const {state}=(await client.query("SELECT state FROM signal_source_plans WHERE revision_id=$1",[revision])).rows[0];
                await client.query("UPDATE brands SET industry='Retail' WHERE id=$1",[brand]);
                await client.query("BEGIN");
                await provisionMonid(client,workspace,revision,state);
                assert.deepEqual(await categories(),[{canonical_name:"Retail"}],"an unchanged plan picks up a late category");
                await client.query("ROLLBACK");
                await client.query("UPDATE signal_source_plans SET next_check=now() WHERE revision_id=$1",[revision]);
                await advanceSourcePlans(pool);
                assert.deepEqual(await categories(),[{canonical_name:"Retail"}],"the worker retries without replacing the plan");
                assert.equal((await client.query("SELECT FROM signal_acquisition_plans WHERE workspace_id=$1",[workspace])).rowCount,1);
                await scheduleConnectors(pool);
                assert.equal((await client.query("SELECT FROM signal_connector_runs WHERE workspace_id=$1 AND automatic",[workspace])).rowCount,0);
                const {setIngestion}=await import("../continuous-ingestion");
                const {decide}=await import("../source-discovery");
                const sw={workspace,actor,brand,organization};
                await setIngestion(pool,sw,true);
                await scheduleConnectors(pool);
                assert.equal((await client.query("SELECT FROM signal_connector_runs WHERE workspace_id=$1 AND automatic",[workspace])).rowCount,0);
                const plan=(await client.query("SELECT state FROM signal_source_plans WHERE revision_id=$1",[revision])).rows[0].state;
                const channel=plan.channels[0];
                const end=new Date(Date.now()-12*3600000);
                plan.windows=[{...plan.windows[0],until:end.toISOString()}];
                // A successful trial adds a term without modifying the immutable query row.
                decide(channel,{fresh:8,relevant:7,texts:[]},"Alba","synthetic");
                assert.deepEqual(channel.versions.at(-1).terms,["Nube","Alba"]);
                await client.query("UPDATE signal_source_plans SET state=$2 WHERE revision_id=$1",[revision,plan]);
                await client.query("BEGIN");
                await client.query("UPDATE signal_connector_runs SET status='partial',reason='incomplete',until_at=$2 WHERE source_revision_id=$1",[revision,end]);
                await scheduleConnectors(pool);
                const continued=await client.query("SELECT from_at FROM signal_connector_runs WHERE workspace_id=$1 AND automatic",[workspace]);
                assert.equal(continued.rowCount,1,"a gap cannot suppress the new daily window");
                assert.equal(+continued.rows[0].from_at,+end,"daily starts after the attempted history, not over the hole");
                await client.query("ROLLBACK");
                await client.query("BEGIN");
                try {
                  await client.query("UPDATE signal_connector_runs SET status='empty',until_at=$2 WHERE source_revision_id=$1",[revision,end]);
                  await scheduleConnectors(pool);
                  const daily=(await client.query("SELECT * FROM signal_connector_runs WHERE workspace_id=$1 AND automatic",[workspace])).rows[0];
                  const gapCursor=JSON.stringify({start:+end,phase:"posts",seen:[],dry:0,parents:[],taken:0,retry:0,backup:false,token:15,singleInterval:true});
                  const work={current:null,revisiting:false,pending:[],gaps:[{term:1,cursor:gapCursor,retryable:true}]};
                  await client.query(`UPDATE signal_connector_runs SET status='partial',reason='incomplete',cursor_private=$2,
                    commanded_at=now()-interval '2 days',until_at=now()-interval '1 hour' WHERE id=$1`,[daily.id,"monid-work-v1:"+JSON.stringify(work)]);
                  await scheduleConnectors(pool);
                  await scheduleConnectors(pool);
                  const jobs=(await client.query(`SELECT repair_of,from_at,daily_term FROM signal_connector_runs
                    WHERE workspace_id=$1 AND status='queued'`,[workspace])).rows;
                  assert.equal(jobs.length,2,"new daily work and one isolated gap");
                  assert.equal(jobs.find(r=>r.repair_of===daily.id)?.daily_term,1);
                  assert.ok(+jobs.find(r=>!r.repair_of).from_at > +end,"the daily window must not overlap the lost one");
                  const view=(await sourcePanel(pool,workspace,actor))!.view;
                  assert.equal(view.gaps[0]?.term,"Alba","an unresolved earlier period stays visible");
                } finally {await client.query("ROLLBACK");}
                await client.query("BEGIN");
                try {
                  const three=structuredClone(plan);
                  decide(three.channels[0],{fresh:8,relevant:7,texts:[]},"Brisa","synthetic");
                  await client.query("UPDATE signal_source_plans SET state=$2 WHERE revision_id=$1",[revision,three]);
                  await client.query("UPDATE signal_connector_runs SET status='empty',until_at=$2 WHERE source_revision_id=$1",[revision,end]);
                  await scheduleConnectors(pool);
                  const run=(await client.query("SELECT id FROM signal_connector_runs WHERE workspace_id=$1 AND automatic",[workspace])).rows[0];
                  const terms:string[]=[];
                  const adapter=monidConnector(account,{sleep:async()=>{},send:async()=>{
                    const failed=terms.length>1 && terms.length<=5;
                    return Response.json({runId:"s"+terms.length,status:"COMPLETED",cost:{value:failed?0:0.001},
                      providerResponse:{httpStatus:failed?504:200},output:failed?null:{data:[{id:"s"+terms.length,
                        text:"Entry "+terms.length,createdAt:+end+60000}],cursor:terms.length===1?10:null}});
                  }});
                  for(let n=0;n<10;n++){
                    await client.query("UPDATE signal_connector_runs SET due_at=now(),ceiling=90000 WHERE id=$1",[run.id]);
                    const job=(await dueConnectors(pool)).find(j=>j.id===run.id);
                    if(!job)break;
                    const hold=await reserveConnector(pool,job,new Map([[adapter.format,adapter]]));
                    assert.ok(hold);
                    terms.push(hold.input.query);
                    await settleConnector(pool,hold,await adapter.fetch(hold.input).then(page=>({page}),e=>({error:e.kind,microUsd:e.microUsd})));
                  }
                  assert.deepEqual(terms,["Nube","Nube","Nube","Nube","Nube","Alba","Brisa","Nube"]);
                  const saved=(await client.query("SELECT status,reason,page FROM signal_connector_runs WHERE id=$1",[run.id])).rows[0];
                  assert.deepEqual(saved,{status:"importing",reason:null,page:4});
                  await client.query("UPDATE signal_connector_runs SET status='partial',reason='incomplete',commanded_at=now()-interval '2 days' WHERE id=$1",[run.id]);
                  await scheduleConnectors(pool);
                  assert.equal((await client.query("SELECT id FROM signal_connector_runs WHERE workspace_id=$1 AND automatic",[workspace])).rowCount,1,
                    "an unresolved daily gap cannot trigger a full paid replay");
                } finally {await client.query("ROLLBACK");}
                await client.query("UPDATE signal_connector_runs SET status='empty',until_at=$2 WHERE source_revision_id=$1",[revision,end]);
                await client.query("BEGIN");
                try {
                  await client.query(`UPDATE signal_connector_runs SET status='accepted',source_step=jsonb_set(source_step,'{term}','"Alba"'),
                    term_counts='{"0":{"language":"es","received":4,"matches":3,"requested":1}}' WHERE source_revision_id=$1`,[revision]);
                  await scheduleConnectors(pool);
                  const priority=await client.query("SELECT daily_plan->'terms' terms FROM signal_connector_runs WHERE workspace_id=$1 AND automatic",[workspace]);
                  assert.deepEqual(priority.rows[0]?.terms,["Alba","Nube"],"prioritize plan language on the next TikTok capture");
                } finally { await client.query("ROLLBACK"); }
                await scheduleConnectors(pool);
                const daily=(await client.query("SELECT * FROM signal_connector_runs WHERE workspace_id=$1 AND automatic",[workspace])).rows;
                assert.equal(daily.length,1,"the approved source connection must be eligible without a second human review");
                assert.equal(+daily[0].from_at,+end);
                // Fork the scenario within the fixture transaction. A new brief invalidates
                // the previous pause before the new historical plan is even attached.
                await pool.query("BEGIN");
                try {
                  const replacement=randomUUID();
                  await client.query("UPDATE signal_connector_runs SET status='paused_budget',reason='ceiling' WHERE id=$1",[daily[0].id]);
                  await client.query(`INSERT INTO brand_engagement_brief_revisions(id,engagement_id,revision,template_key,template_version,
                    answers,content_digest,provenance,created_by_user_id)
                    SELECT $2,engagement_id,2,template_key,template_version,answers,$3,provenance,created_by_user_id
                      FROM brand_engagement_brief_revisions WHERE id=$1`,[revision,replacement,sha("revised")]);
                  const closed=(await client.query("SELECT status,reason FROM signal_connector_runs WHERE id=$1",[daily[0].id])).rows[0];
                  assert.deepEqual(closed,{status:"failed",reason:"authority_changed"});
                  await client.query("UPDATE brand_engagements SET approved_revision=2 WHERE id=$1",[engagement]);
                  await client.query(`INSERT INTO signal_source_plans(workspace_id,revision_id,actor_id,state)
                      SELECT workspace_id,$2,actor_id,state FROM signal_source_plans WHERE revision_id=$1`,[revision,replacement]);
                  await client.query("UPDATE signal_connector_connections SET source_revision_id=$2 WHERE source_revision_id=$1",[revision,replacement]);
                  await client.query(`INSERT INTO signal_connector_runs(workspace_id,connection_id,query_id,actor_id,business_key,authority_hash,
                    mode,from_at,until_at,partial,ceiling,status,source_revision_id,source_step,source_expiry)
                    SELECT workspace_id,connection_id,query_id,actor_id,$3,authority_hash,mode,from_at,until_at,partial,ceiling,
                      status,$2,source_step,source_expiry FROM signal_connector_runs WHERE source_revision_id=$1 LIMIT 1`,
                    [revision,replacement,randomUUID()]);
                  await scheduleConnectors(pool);
                  const next=(await client.query("SELECT * FROM signal_connector_runs WHERE workspace_id=$1 AND automatic AND status='queued'",[workspace])).rows;
                  assert.equal(next.length,1);
                  assert.equal(next[0].daily_plan.revision,replacement);
                  assert.equal(+next[0].from_at,+end);
                } finally {await pool.query("ROLLBACK");}

                const sent:string[]=[];
                const adapter=monidConnector(account,{send:async()=>Response.json({runId:"synthetic"+sent.length,cost:{value:0},
                  output:{data:[{id:"new"+sent.length,text:"Alba #albadulce "+sent.length,language:"es",region:"PE",
                    createdAt:+end+60000,url:"https://example.test/new"+sent.length}]}}),sleep:async()=>{}});
                for(const term of ["Nube","Alba"]){
                  const job=(await dueConnectors(pool)).find(j=>j.id===daily[0].id);
                  assert.ok(job);
                  const hold=await reserveConnector(pool,job,new Map([[adapter.format,adapter]]));
                  assert.ok(hold);
                  assert.equal(hold.input.query,term);
                  assert.equal(hold.input.language,"es");
                  sent.push(hold.input.query);
                  await settleConnector(pool,hold,{page:await adapter.fetch(hold.input)});
                }
                assert.deepEqual(sent,["Nube","Alba"]);
                await complete(daily[0].id,2,0);
                const summaries=(await sourcePanel(pool,workspace,actor))!.view.captures;
                assert.deepEqual(summaries?.filter(c=>c.network==="tiktok" && c.requested>0)
                  .map(c=>[c.term,c.requested,c.received,c.fresh,c.duplicates,c.language,c.matches]).sort(),[
                  ["Alba",1,1,1,0,"es",1],["Nube",1,1,1,0,"es",1]
                ],"one summary per daily term");
                await focus();
                // Both mentions contain only the newly learned term. Restoring
                // the brief before review must remove that anchor immediately.
                await client.query("BEGIN");
                try {
                  await sourceTool(pool,s,"fuentes__ajustar",{red:"tiktok",version:2,restaurar:1,motivo:"fixture"});
                  await client.query("UPDATE signal_source_plans SET next_check=now() WHERE revision_id=$1",[revision]);
                  await advanceSourcePlans(pool);
                  const reverted=await sourceTool(pool,s,"fuentes__vocabulario") as {tiktok:{include:unknown[]}};
                  assert.deepEqual(reverted.tiktok.include,[],"reverted terms cannot anchor suggestions");
                } finally {await client.query("ROLLBACK");}
                await client.query("BEGIN");
                await setIngestion(pool,sw,false);
                await client.query("UPDATE signal_source_plans SET next_check=now() WHERE revision_id=$1",[revision]);
                await advanceSourcePlans(pool);
                assert.equal((await client.query("SELECT FROM signal_connector_runs WHERE workspace_id=$1 AND source_step->>'probe'='candidate'",[workspace])).rowCount,0,
                  "a disabled grant must not fund a new vocabulary trial");
                await client.query("ROLLBACK");
                await client.query("UPDATE signal_source_plans SET next_check=now() WHERE revision_id=$1",[revision]);
                await advanceSourcePlans(pool);
                const reviewed=(await client.query("SELECT status,source_reviewed_at FROM signal_connector_runs WHERE id=$1",[daily[0].id])).rows[0];
                assert.equal(reviewed.status,"accepted");
                assert.ok(reviewed.source_reviewed_at,"Fuentes learns from the daily batch");
                const vocabulary=await sourceTool(pool,s,"fuentes__vocabulario");
                assert.equal((vocabulary as {tiktok:{include:{term:string}[]}}).tiktok.include[0]?.term,"#albadulce");
                await client.query("UPDATE signal_source_plans SET next_check=now() WHERE revision_id=$1",[revision]);
                await advanceSourcePlans(pool);
                const probes=await client.query("SELECT source_step FROM signal_connector_runs WHERE workspace_id=$1 AND source_step->>'probe'='candidate'",[workspace]);
                assert.equal(probes.rowCount,1);
                assert.equal(probes.rows[0].source_step.term,"#albadulce");
                assert.equal(probes.rows[0].source_step.dailyGrant,String(daily[0].daily_grant));
                await setIngestion(pool,sw,false);
                assert.equal((await client.query("SELECT source_revision_id FROM signal_connector_connections WHERE query_id=$1",[targets[0].id])).rows[0].source_revision_id,revision);
                return;
              }
              const {loadMassLabelingProductCategoryContextV2}=await import("../signal-mass-labeling-product");
              const context=await loadMassLabelingProductCategoryContextV2({database:pool,workspace_id:workspace,actor_user_id:actor});
              assert.equal(context.category,"Grocery","the first editorial consolidation needs the brand category");
              assert.equal(new Set(targets.map(r=>r.id)).size,4);
              assert.ok(targets.every(r=>r.query_text_private.includes("Nube")));
              assert.deepEqual(targets.map(r=>r.project_ref).sort(),["facebook","instagram","tiktok","x"]);
              assert.equal((await dueConnectors(pool)).length,4);
              return;
            }
            if(scenario==="over"){
              await client.query("UPDATE signal_connector_runs SET status='paused_budget',reason='over_reservation' WHERE source_revision_id=$1",[revision]);
              assert.equal((await sourcePanel(pool,workspace,actor))?.view.continueGrant,1);
              await continueSourcePlan(pool,s,revision,1);
              assert.equal((await dueConnectors(pool)).length,1);
              return;
            }
            if(scenario==="renewed" || scenario==="renewedInstagram"){
              const {readFile}=await import("node:fs/promises");
              const upgrade=await readFile(new URL("./0409_monid_mention_rights.sql",import.meta.url),"utf8");
              for(const mode of ["retired","checkpoint","free"]){
                await client.query("BEGIN");
                try{
                  const original=(await client.query("SELECT * FROM signal_connector_runs WHERE workspace_id=$1",[workspace])).rows[0];
                  if(scenario==="renewedInstagram"){
                    assert.equal(original.source_step.network,"instagram");
                    assert.equal(original.source_step.term,"#NubeMéxico");
                  }
                  const calls:string[]=[];
                  const mon=monidConnector(account,{sleep:async()=>{},send:async({init})=>{
                    calls.push(init.method!);
                    return Response.json({runId:"known",status:"COMPLETED",cost:{value:0.001},output:{data:[
                      {id:"licensed",text:"Synthetic licensed item",createdAt:+original.from_at+1000}
                    ]}});
                  }});
                  const registry=new Map([[mon.format,mon]]);
                  const reserve=async()=>{
                    await client.query("UPDATE signal_connector_runs SET due_at=now() WHERE workspace_id=$1",[workspace]);
                    const job=(await dueConnectors(pool))[0];
                    return job?reserveConnector(pool,job,registry):null;
                  };
                  if(mode==="checkpoint"){
                    const hold=await reserve();
                    assert.ok(hold);
                    await hold.input.checkpoint!({runId:"known",microUsd:"1000"});
                    // A purchase predating 0414 has a ledger but no counters.
                    await client.query("UPDATE signal_connector_runs SET term_counts='{}' WHERE id=$1",[original.id]);
                    await client.query("UPDATE signal_connector_runs SET lease_until=now()-interval '1 second' WHERE id=$1",[original.id]);
                    await dueConnectors(pool);
                  }
                  await client.query(upgrade);
                  assert.equal(await reserve(),null,"the retired seal cannot authorize a new purchase");
                  assert.equal((await client.query("SELECT reason FROM signal_connector_runs WHERE id=$1",[original.id])).rows[0].reason,"scope");
                  if(mode==="retired") await client.query("UPDATE signal_connector_connections SET active=false WHERE workspace_id=$1",[workspace]);
                  await scheduleConnectors(pool);
                  await scheduleConnectors(pool);
                  const current=await reserve();
                  if(mode==="retired"){assert.equal(current,null);continue;}
                  assert.equal(current?.input.query,original.source_step.term,"recover the same term under renewed rights");
                  assert.equal(current!.input.from,original.from_at.toISOString());
                  assert.equal(current!.input.until,original.until_at.toISOString());
                  await settleConnector(pool,current!,{page:await mon.fetch(current!.input)});
                  await scheduleConnectors(pool);
                  assert.deepEqual(calls,[mode==="checkpoint"?"GET":"POST"]);
                  const summary=(await sourcePanel(pool,workspace,actor))!.view.captures[0];
                  assert.equal(summary?.requested,1,"include the original reservation exactly once, including pre-0414");
                  assert.equal((await client.query("SELECT FROM signal_connector_attempts WHERE workspace_id=$1",[workspace])).rowCount,1);
                  assert.equal((await client.query("SELECT FROM signal_connector_runs WHERE workspace_id=$1 AND status='queued'",[workspace])).rowCount,0);
                } finally {await client.query("ROLLBACK");}
              }
              return;
            }
            if(scenario==="review"){
              const {resolveSourceRun}=await import("../source-plans");
              await client.query("BEGIN");
              try {
                await client.query(`INSERT INTO signal_connector_runs(workspace_id,connection_id,query_id,actor_id,business_key,
                  authority_hash,mode,from_at,until_at,partial,ceiling,status,reason,source_revision_id,source_step,source_expiry,created_at)
                  SELECT workspace_id,connection_id,query_id,actor_id,$2,authority_hash,mode,from_at,until_at,partial,ceiling,
                    'failed','provider_exhausted',source_revision_id,jsonb_set(source_step,'{term}','"previous"'),source_expiry,
                    created_at-interval '2 days' FROM signal_connector_runs WHERE workspace_id=$1 LIMIT 1`,[workspace,randomUUID()]);
                const channel=async()=> (await sourcePanel(pool,workspace,actor))!.view.channels[0]!;
                await client.query("UPDATE signal_connector_runs SET reason='scope' WHERE workspace_id=$1 AND status='failed'",[workspace]);
                const active=(await sourcePanel(pool,workspace,actor))!.view;
                assert.equal(active.channels[0]?.progress,"collecting");
                assert.ok(!active.runs.some(r=>r.term==="previous"),"previous scope failure must not be presented as a current incomplete term");
                await client.query("UPDATE signal_connector_runs SET status='empty' WHERE workspace_id=$1 AND status='queued'",[workspace]);
                assert.equal((await channel()).progress,"empty","an old failed search should not hide the latest success");
                await client.query(`UPDATE signal_connector_runs SET status='accepted',source_summary='{"raw":8,"fresh":0}'
                  WHERE workspace_id=$1 AND status='empty'`,[workspace]);
                assert.equal((await channel()).progress,"duplicates");
                const {rows:[window]}=await client.query(`UPDATE signal_connector_runs SET status='partial',reason='incomplete'
                  WHERE workspace_id=$1 AND status='accepted' RETURNING from_at,until_at`,[workspace]);
                const gap=await channel();
                assert.equal(gap.progress,"partial");
                assert.deepEqual(gap.incomplete,{from:window.from_at.toISOString(),until:window.until_at.toISOString()});
              } finally {await client.query("ROLLBACK");}
              await client.query("BEGIN");
              const calls:string[]=[];
              let anchor=0;
              const downloaded=monidConnector(account,{sleep:async()=>{},send:async({init})=>{
                calls.push(init.method!);
                if(calls.length===1) return Response.json({runId:"large"},{status:202});
                if(calls.length===2) return Response.json({status:"COMPLETED",providerResponse:{httpStatus:200},
                  cost:{value:0.00188},output:{data:{download_link:"https://sfs.monid.ai/synthetic"}}});
                return Response.json({success:true,cursor:30,search_item_list:Array.from({length:30},(_,n)=>({
                  aweme_id:String(100+n),create_time:Math.floor(anchor/1000)+(n<15?60:-60),
                  desc:"Synthetic entry number "+n,author:{nickname:"Synthetic",bio:"a".repeat(40000)},
                  statistics:{digg_count:n},url:"https://example.test/"+n,
                }))});
              }});
              const big=await reserveConnector(pool,(await dueConnectors(pool))[0]!,new Map([[downloaded.format,downloaded]]));
              assert.ok(big);
              assert.equal(big.input.proxyRegion,"MX");
              anchor=Date.parse(big.input.from);
              const page=await downloaded.fetch(big.input);
              assert.ok(page.bytes>1200000 && page.bytes<1250000);
              assert.deepEqual([page.delivered,page.rows.length,page.archive?.rows.length],[30,15,30]);
              await settleConnector(pool,big,{page});
              assert.deepEqual(calls,["POST","GET","GET"]);
              const persisted=await client.query(`SELECT r.reason,p.row_count,rc.deliveries,rc.micro_usd,rc.bytes,
                r.recovery_cursor IS NULL cleared,jsonb_array_length(p.source_archive->'rows') archived
                FROM signal_connector_pages p JOIN signal_connector_runs r ON r.id=p.run_id
                JOIN signal_connector_receipts rc ON rc.attempt_id=p.attempt_id WHERE p.attempt_id=$1`,[big.token]);
              assert.deepEqual(persisted.rows,[{reason:"sample_review",row_count:15,deliveries:"30",micro_usd:"1880",
                bytes:String(page.bytes),cleared:true,archived:30}]);
              await client.query("ROLLBACK");
              await client.query("BEGIN");
              const adapter=monidConnector(account,{send:async()=>{throw Error("unexpected request")},sleep:async()=>{}});
              const registry=new Map([[adapter.format,adapter]]);
              const held=await reserveConnector(pool,(await dueConnectors(pool))[0]!,registry);
              assert.ok(held);
              const retry=()=>resolveSourceRun(pool,s,revision,held.run.id,"retry");
              await client.query("BEGIN");
              await settleConnector(pool,held,{error:"uncertain"});
              await assert.rejects(retry(),"do not repurchase a page with an unknown outcome");
              await client.query("ROLLBACK");
              const checkpoint={runId:"synthetic",microUsd:"380"};
              await held.input.checkpoint!(checkpoint);
              await client.query("UPDATE signal_connector_runs SET status='reconciliation_required',reason='recover' WHERE id=$1",[held.run.id]);
              // Existing five-try reconciliations retain the exact paid attempt. The
              // plan may spend on the other route only after the last free read.
              for(const available of [true,false]){
                await client.query("BEGIN");
                await client.query("UPDATE signal_connector_runs SET failures=5,ceiling=20000 WHERE id=$1",[held.run.id]);
                const calls:string[]=[];
                const rescue=monidConnector(account,{sleep:async()=>{},send:async({init})=>{
                  calls.push(init.method==="GET"?"GET":JSON.parse(String(init.body)).provider);
                  if(!available && init.method==="GET")throw Error("offline");
                  return Response.json({status:"COMPLETED",cost:{value:0.00038},runId:"synthetic",
                    output:{data:[{id:"result",text:"A synthetic test entry",createdAt:Date.parse(held.input.from)+60000}]}});
                }});
                const inspect=async():Promise<{reason:string;status:string;seconds:number}>=> (await client.query(`SELECT status,reason,
                  CASE WHEN isfinite(due_at) THEN extract(epoch FROM due_at-now())::integer END seconds FROM signal_connector_runs WHERE id=$1`,[held.run.id])).rows[0];
                assert.equal((await dueConnectors(pool)).length,0);
                const first=await inspect();
                assert.equal(first.status,"waiting");
                const projected=(await sourcePanel(pool,workspace,actor))!.view.channels[0]!;
                assert.equal(projected.progress,"recover");
                assert.ok(!("recipe" in projected));
                assert.ok(first.seconds>0);
                const next=async():ReturnType<typeof reserveConnector>=>{
                  await client.query("UPDATE signal_connector_runs SET due_at=now() WHERE id=$1",[held.run.id]);
                  const job=(await dueConnectors(pool)).find(j=>j.id===held.run.id);
                  assert.ok(job);
                  return reserveConnector(pool,job,new Map([[rescue.format,rescue]]));
                };
                const read=async()=>{
                  const got=await next();
                  assert.ok(got);
                  if(got.input.recovery)assert.equal(got.token,held.token);
                  const result=await rescue.fetch(got.input).then(page=>({page}),e=>({error:e.kind,microUsd:e.microUsd}));
                  await settleConnector(pool,got,result);
                };
                await read();
                if(!available){
                  assert.ok((await inspect()).seconds>first.seconds);
                  await read();
                  assert.equal((await inspect()).reason,"backup");
                  assert.equal((await sourcePanel(pool,workspace,actor))!.view.channels[0]?.progress,"backup");
                  await client.query("BEGIN");
                  await client.query("UPDATE signal_connector_runs SET ceiling=7200 WHERE id=$1",[held.run.id]);
                  assert.equal(await next(),null);
                  assert.equal((await inspect()).status,"paused_budget");
                  await client.query("ROLLBACK");
                  await read();
                }
                assert.equal((await inspect()).reason,"sample_review");
                assert.deepEqual(calls,available?["GET"]:["GET","GET","unlimitedscrapers"]);
                const receipts:{rows:{micro_usd:string}[]}=await client.query(`SELECT rc.micro_usd FROM signal_connector_receipts rc
                  JOIN signal_connector_attempts a ON a.id=rc.attempt_id WHERE a.run_id=$1`,[held.run.id]);
                assert.deepEqual(receipts.rows.map(r=>r.micro_usd),available?["380"]:["380","380"]);
                await client.query("ROLLBACK");
              }
              await assert.rejects(resolveSourceRun(pool,{...s,actor:randomUUID()},revision,held.run.id,"retry"));
              await retry();
              await assert.rejects(retry());
              const again=await reserveConnector(pool,(await dueConnectors(pool))[0]!,registry);
              assert.equal(again?.token,held.token);
              assert.deepEqual(again?.input.recovery,checkpoint);
              assert.equal(again?.input.from,held.input.from);
              assert.equal(again?.input.until,held.input.until);
              assert.equal((await client.query("SELECT FROM signal_connector_attempts WHERE run_id=$1",[held.run.id])).rowCount,1);
              await client.query("ROLLBACK");
              const id=(await client.query("UPDATE signal_connector_runs SET status='reconciliation_required',reason='uncertain' WHERE source_revision_id=$1 RETURNING id",[revision])).rows[0].id;
              const view=(await sourcePanel(pool,workspace,actor))!.view;
              assert.deepEqual(view.review,[{id,network:"tiktok",retryable:true}]);
              await assert.rejects(resolveSourceRun(pool,{...s,actor:randomUUID()},revision,id));
              await resolveSourceRun(pool,s,revision,id);
              await client.query("UPDATE signal_source_plans SET next_check=now() WHERE revision_id=$1",[revision]);
              await advanceSourcePlans(pool);
              assert.equal((await dueConnectors(pool)).length,0);
              assert.deepEqual((await sourcePanel(pool,workspace,actor))?.view.review,[]);
              return;
            }
            if(scenario==="supersede"){
              await client.query(`INSERT INTO brand_engagement_brief_revisions(engagement_id,revision,template_key,template_version,
                answers,content_digest,provenance,created_by_user_id) VALUES($1,2,'synthetic',1,$2,$3,'human',$4)`,
                [engagement,{networks:["tiktok"],keywords:"Nube",history_months:["m3"]},sha("again"),owner]);
              await client.query("BEGIN");
              await client.query("UPDATE signal_connector_accounts SET active=false WHERE id=$1",[account]);
              await approveBrandEngagementBriefV1({...approval,revision:2});
              assert.deepEqual((await client.query("SELECT status,reason FROM signal_connector_runs WHERE source_revision_id=$1",[revision])).rows,
                [{status:"failed",reason:"superseded"}]);
              const waiting=(await sourcePanel(pool,workspace,actor))!.view;
              assert.equal(waiting.issue,"noAccount");
              assert.equal(waiting.replaced,true);
              await client.query("ROLLBACK");
              await approveBrandEngagementBriefV1({...approval,revision:2});
              const old=await client.query("SELECT status,reason FROM signal_connector_runs WHERE source_revision_id=$1",[revision]);
              assert.deepEqual(old.rows,[{status:"failed",reason:"superseded"}]);
              assert.equal((await sourcePanel(pool,workspace,actor))?.view.replaced,true);
              assert.equal((await dueConnectors(pool)).length,1);
              return;
            }
            const planned=await client.query(`SELECT p.actor_id,u.primary_role,r.actor_id run_actor FROM signal_source_plans p
              JOIN signal_connector_runs r USING(workspace_id) JOIN users u ON u.id=p.actor_id
              WHERE p.revision_id=$1 AND r.source_revision_id=p.revision_id`,[revision]);
            assert.equal(planned.rowCount,1,"approval starts a plan without chat or manual binding");
            const service=planned.rows[0].actor_id;
            assert.notEqual(service,owner);
            assert.equal(planned.rows[0].run_actor,service);
            assert.equal(planned.rows[0].primary_role,"source_service");
            const windows=(await sourcePanel(pool,workspace,actor))!.view.windows;
            assert.equal(windows.length,3);
            assert.equal(Date.parse(windows[0]!.until)-Date.parse(windows[2]!.from),90*86400000);
            assert.ok(windows.every(w=>Date.parse(w.until)-Date.parse(w.from)===30*86400000));
            await assert.rejects(sourceTool(pool,{...s,workspace:randomUUID()},"fuentes__estado"));
            // Run the real numeric admission and root delta with local one-chunk manifests.
            // The fixture has no paid model, embeddings or editorial authorization.
            const {admitSignalWorkspaceNumericUpdateV1}=await import("../signal-workspace-numeric-producer");
            const manifest=async()=>(await client.query(`SELECT id,text_clean FROM mentions WHERE workspace_id=$1
              AND canonical_mention_id=id AND inclusion_status='included' ORDER BY id`,[workspace])).rows.map(m=>({
                root_id:m.id,root_fingerprint:sha(m.id),asset_sha256:sha(m.text_clean),expected_chunks:1,
                chunk_coverage_digest:sha(m.text_clean),correction_digest:sha("")
              }));
            let prior=await manifest();
            const updates:number[]=[];
            const admit:typeof admitSignalWorkspaceNumericUpdateV1=async args=>{
              const result=await admitSignalWorkspaceNumericUpdateV1(args);
              assert.equal(args.workspace_id,workspace);
              assert.equal(result.admitted,false);
              const after=await manifest();
              const delta=buildSignalWorkspaceIncrementalRootDeltaV1(prior,after);
              if(after.length>prior.length) {
                const plan=await sourcePanel(pool,workspace,actor);
                if(!prior.length)assert.deepEqual(plan?.view.channels[0]?.pending,[]);
                updates.push(delta.filter(r=>r.transition==="added").length);
              }
              prior=after;
              return result;
            };
            const tick=async(observe=true)=>{
              await client.query("UPDATE signal_source_plans SET next_check=now() WHERE revision_id=$1",[revision]);
              await advanceSourcePlans(pool,observe?admit:undefined);
            };
            await client.query("BEGIN");
            await assert.rejects(client.query("UPDATE users SET last_login_at=now() WHERE id=$1",[service]),{code:"23514"});
            await client.query("ROLLBACK");
            await client.query("BEGIN");
            await client.query("UPDATE signal_connector_connections SET coverage_verified=false WHERE query_id=$1",[query]);
            await tick();
            assert.equal((await sourcePanel(pool,workspace,actor))!.view.channels[0]!.connected,false);
            await client.query("UPDATE signal_connector_connections SET coverage_verified=true,source_revision_id=NULL WHERE query_id=$1",[query]);
            await tick();
            assert.equal((await sourcePanel(pool,workspace,actor))!.view.channels[0]!.connected,true);
            await client.query("ROLLBACK");
            await client.query("BEGIN");
            if(scenario==="client"){
              await client.query("UPDATE users SET primary_role='insights_manager' WHERE id=$1",[actor]);
              assert.ok(await sourcePanel(pool,workspace,actor));
              await client.query("UPDATE users SET primary_role='analyst' WHERE id=$1",[actor]);
              await assert.rejects(sourcePanel(pool,workspace,actor));
            }else{
              const {readSourceLimits,setSourceLimit}=await import("../source-authority");
              const current=async()=>(await readSourceLimits(client)).find(l=>l.organization===organization)!;
              assert.equal((await current()).cap,"50000000");
              assert.equal(await setSourceLimit(client,service,organization,organization,4000),null);
              const version=await setSourceLimit(client,actor,organization,organization,4000);
              assert.ok(version);
              assert.equal(await setSourceLimit(client,actor,organization,organization,9000),null);
              assert.equal((await current()).cap,"4000");
              const adapter=monidConnector(account,{send:async()=>{throw Error("unexpected transport")},sleep:async()=>{}});
              const reserve=async()=>reserveConnector(pool,(await dueConnectors(pool))[0]!,new Map([[adapter.format,adapter]]));
              assert.ok(await reserve()===null,"plan limit blocks before the first request");
              const paused=(await sourcePanel(pool,workspace,actor))!;
              assert.equal(paused.view.continueGrant,1);
              await continueSourcePlan(pool,s,revision,1);
              await assert.rejects(continueSourcePlan(pool,s,revision,1));
              assert.ok(await reserve());
            }
            await client.query("ROLLBACK");
            await client.query("BEGIN");
            for(let retry=0;retry<=3;retry++){
              const failed=await client.query(`UPDATE signal_connector_runs SET status='failed',reason='server'
                WHERE workspace_id=$1 AND status='queued' RETURNING id`,[workspace]);
              assert.equal(failed.rowCount,1);
              await tick();
              const queued=(await client.query(`SELECT extract(epoch FROM due_at-now())::integer seconds
                FROM signal_connector_runs WHERE workspace_id=$1 AND status='queued' ORDER BY created_at DESC`,[workspace])).rows;
              if(retry<3)assert.deepEqual(queued,[{seconds:60*2**retry}]);
            }
            const incomplete=(await sourcePanel(pool,workspace,actor))!.view.runs.filter(r=>r.status==="failed");
            assert.deepEqual(incomplete,[{network:"tiktok",term:"Nube",...windows[0],status:"failed"}]);
            await client.query("ROLLBACK");
            const capture=async(term:string,words:string[])=>{
              const jobs=await dueConnectors(pool);assert.equal(jobs.length,1);
              let when=0;
              const adapter=monidConnector(account,{send:async()=>Response.json({runId:"synthetic",cost:{value:"0.00038"},output:{data:
                words.map((text,i)=>({id:term+i,text,language:"es",region:"PE",createdAt:when,
                  url:"https://example.test/"+term+(term==="Nube"?Math.min(i,1):i)}))}}),sleep:async()=>{}});
              const held=await reserveConnector(pool,jobs[0]!,new Map([[adapter.format,adapter]]));
              assert.ok(held);assert.equal(held.input.language,"es");assert.equal(held.input.query,term);assert.deepEqual(held.input.filters,{});
              const {deleteSettledOutputs}=await import("../../../services/workers/src/providers/monid-storage");
              const deleted:string[]=[];
              const sweep=()=>deleteSettledOutputs(pool,{
                put:async()=>{throw Error("unexpected upload")},get:async()=>{throw Error("unexpected download")},
                deleteMonidOutput:async({execution_id})=>{deleted.push(execution_id)}
              });
              await held.input.trackOutput!(sha("reference"),30);
              await sweep();
              assert.deepEqual(deleted,[],"retain storage for an unsettled attempt");
              when=Date.parse(held.input.from)+1;
              await settleConnector(pool,held,{page:await adapter.fetch(held.input)});
              await client.query("BEGIN");
              const warn=console.warn,warnings:unknown[]=[];
              try {
                console.warn=(...args)=>{warnings.push(args)};
                for(const minutes of [5,10,20,40,80,160,320,640,1280,1440,1440]){
                  await client.query("UPDATE signal_monid_outputs SET next_check=now() WHERE attempt_id=$1",[held.token]);
                  await deleteSettledOutputs(pool,{
                    put:async()=>{throw Error("unexpected upload")},get:async()=>{throw Error("unexpected download")},
                    deleteMonidOutput:async()=>{throw Error("unavailable")}
                  });
                  const delay:{rows:{seconds:number}[]}=await client.query("SELECT extract(epoch FROM next_check-now())::int seconds FROM signal_monid_outputs WHERE attempt_id=$1",[held.token]);
                  assert.equal(delay.rows[0]!.seconds,minutes*60,"increase deletion backoff up to one day");
                }
                assert.equal(warnings.length,1,"one warning per object");
              } finally { console.warn=warn;await client.query("ROLLBACK"); }
              await sweep();await sweep();
              assert.deepEqual(deleted,[held.token]);
              assert.equal((await dueConnectors(pool)).length,0);
              await tick();
              return held.run.id;
            };
            const run=await capture("Nube",[1,2,3].map(n=>"Nube cosas vingadores joke logistics #Alejandro #nubepan "+n));
            async function complete(id:string,count:number,duplicates:number,mismatch=false){
              const sealed=(await client.query("SELECT id,worker_job_id,data_source_id FROM import_batches WHERE connector_run_id=$1",[id])).rows[0];
              const source=sealed?.data_source_id;
              assert.ok(sealed,"the last probe page is sealed without a second reservation");
              await dispatchAndBegin(client,sealed.id,sealed.worker_job_id);
              const reader=createSignalSentioneCsvIngester(pool);
              const stored=await connectorObject(pool,sealed.id,workspace,source);
              const inspection=await reader.inspectSentioneCsvStream({connectorFormat:stored.format,stream:stored.stream});
              const imported=await reader.ingestSentioneCsvStream({workspaceId:workspace,dataSourceId:source,
                importBatchId:sealed.id,sourceFileName:"monid-v1",sourceTimezone:"UTC",connectorFormat:stored.format,
                stream:(await connectorObject(pool,sealed.id,workspace,source)).stream});
              const stats=imported.stats;
              assert.equal(stats.duplicate_count,duplicates);
              assert.equal(stats.included_count,count);
              const inputRevision=async()=>Number((await client.query("SELECT input_revision FROM signal_corpus_preparation_input_state WHERE workspace_id=$1",[workspace])).rows[0]?.input_revision??0);
              const before=await inputRevision();
              await client.query("SELECT * FROM complete_signal_workspace_import_v1($1,$2,$3,$4,$5,$6,$7,$8)",
                [sealed.id,sealed.worker_job_id,imported.fileHash,stats.record_count,stats.included_count,stats.excluded_count,stats.duplicate_count,inspection.sizeBytes]);
              assert.ok(await inputRevision()>before);
              assert.equal((await client.query(`SELECT id FROM mentions WHERE workspace_id=$1 AND source_file_id=$2
                AND country='PE' AND quality_flags->>'language_mismatch'=$3`,[workspace,sealed.id,String(mismatch)])).rowCount,count);
              await dueConnectors(pool);
            }
            await complete(run,2,1);
            const captureStats=(await sourcePanel(pool,workspace,actor))!.view.captures?.find(c=>c.term==="Nube");
            assert.deepEqual([captureStats?.received,captureStats?.fresh,captureStats?.duplicates,captureStats?.matches],[3,2,1,3]);
            await client.query("BEGIN");
            try {
              await client.query("UPDATE signal_connector_runs SET term_counts='{}' WHERE id=$1",[run]);
              const legacy=(await sourcePanel(pool,workspace,actor))!.view.captures.find(c=>c.term==="Nube");
              assert.deepEqual([legacy?.received,legacy?.fresh,legacy?.duplicates,legacy?.matches],[3,2,1,null]);
            } finally {await client.query("ROLLBACK");}
            await client.query("BEGIN");
            try {
              await tick(false);
              assert.equal((await client.query("SELECT source_reviewed_at FROM signal_connector_runs WHERE id=$1",[run])).rows[0].source_reviewed_at,
                null,"an unclassified batch must be revisited after category focus arrives");
            } finally {await client.query("ROLLBACK");}
            await focus();
            for(const wrong of ["other_sense","passing","en"]){
              await client.query("BEGIN");
              try {
                if(wrong==="en") await client.query("UPDATE mentions SET language='en' WHERE workspace_id=$1",[workspace]);
                else await client.query("UPDATE signal_studio_roots SET category_focus=$1",[wrong]);
                await tick(false);
                assert.equal((await client.query("SELECT FROM signal_connector_runs WHERE workspace_id=$1 AND source_step->>'probe'='candidate'",[workspace])).rowCount,0,
                  "no paid trial for "+wrong);
              } finally {await client.query("ROLLBACK");}
            }
            await client.query("BEGIN");
            await client.query(`INSERT INTO brand_engagement_brief_revisions(engagement_id,revision,template_key,template_version,
              answers,content_digest,provenance,created_by_user_id) VALUES($1,2,'synthetic',1,$2,$3,'human',$4)`,
              [engagement,{networks:["tiktok"],keywords:"Nube",history_months:["m3"]},sha("again"),owner]);
            await approveBrandEngagementBriefV1({...approval,revision:2});
            const cached=monidConnector(account,{send:async()=>{throw Error("repeat purchase")},sleep:async()=>{}});
            const repeat=await reserveConnector(pool,(await dueConnectors(pool))[0]!,new Map([[cached.format,cached]]));
            assert.equal(repeat?.price,"0","an identical provider window survives reapproval");
            await client.query("ROLLBACK");
            await client.query("BEGIN");
            await client.query("UPDATE signal_source_plans SET state=jsonb_set(state,'{channels}','[]') WHERE revision_id=$1",[revision]);
            await tick(false);
            assert.ok((await client.query("SELECT source_reviewed_at FROM signal_connector_runs WHERE id=$1",[run])).rows[0].source_reviewed_at);
            await client.query("ROLLBACK");
            // TikTok sends the same relative-window body for both months.
            // Re-filter from stored normalized rows even after losing the worker.
            await client.query("BEGIN");
              await client.query("UPDATE signal_connector_runs SET status='failed',reason='scope' WHERE workspace_id=$1",[workspace]);
            const {queueSourceStep}=await import("../signal-connectors");
            const older=(await sourcePanel(pool,workspace,actor))!.view.windows[1]!;
            const replayId=await queueSourceStep(client,{workspace,actor:service},revision,query,{...older,network:"tiktok",term:"Nube",
              version:1,language:"es",backup:false});
            const local=monidConnector(account,{send:async()=>{throw Error("unexpected transport")},sleep:async()=>{}});
            const takeLocal=async()=>{
              const job=(await dueConnectors(pool)).find(job=>job.id===replayId)!;
              return reserveConnector(pool,job,new Map([[local.format,local]]));
            };
            const held=await takeLocal();
            assert.equal(held?.price,"0");
            await client.query("UPDATE signal_connector_runs SET lease_until=now()-interval '1 minute' WHERE id=$1",[replayId]);
            const resumed=await takeLocal();assert.ok(resumed);
            assert.equal(resumed.token,held?.token);
            await settleConnector(pool,resumed,{page:await local.fetch(resumed.input)});
            const localReceipt=(await client.query("SELECT requests,micro_usd,outcome FROM signal_connector_receipts WHERE attempt_id=$1",[resumed.token])).rows[0];
            assert.deepEqual(localReceipt,{requests:0,micro_usd:"0",outcome:"reused_page"});
            await client.query("ROLLBACK");
            await tick();
            assert.deepEqual(updates,[2],"the incremental pass runs before the candidate probe");
            const candidateRun=await capture("#nubepan",Array.from({length:5},(_,i)=>"Nube #nubepan "+(i+20)));
            const panel=await sourcePanel(pool,workspace,actor);
            assert.deepEqual(panel?.view.channels[0]?.versions.at(-1)?.terms,["Nube","#nubepan"]);
            const change=panel?.view.channels[0]?.versions.at(-1);
            assert.ok(change?.changedAt && Number.isFinite(Date.parse(change.changedAt)));
            assert.match(change.reason,/^cooccurrence /);
            assert.deepEqual(change.added,["#nubepan"]);
            assert.equal(panel?.view.daily[0]?.count,2);
            await client.query("BEGIN");
            await complete(candidateRun,5,0);
            await tick();
            assert.deepEqual(updates,[2,5]);
            // The third window is outside TikTok's relative cutoff and uses a different request.
            const archive=monidConnector(account,{send:async()=>Response.json({
              runId:"historic",cost:{value:"0.00038"},output:{data:[]}}),sleep:async()=>{}});
            const periods=[];
            for(let index=0;index<4;index++){
              const jobs=await dueConnectors(pool);
              assert.equal(jobs.length,1);
              const connector=index<2?local:archive;
              const history=await reserveConnector(pool,jobs[0]!,new Map([[connector.format,connector]]));
              assert.ok(history);
              assert.equal(history.input.language,"es");
              periods.push([history.input.from,history.input.query]);
              assert.equal(history.price,index<2?"0":"7200");
              await settleConnector(pool,history,{page:await connector.fetch(history.input)});
              await tick();
            }
            assert.deepEqual(periods,windows.slice(1).flatMap(w=>[[w.from,"Nube"],[w.from,"#nubepan"]]));
            assert.equal((await dueConnectors(pool)).length,0);
            await client.query("ROLLBACK");
            await sourceTool(pool,s,"fuentes__ajustar",{red:"tiktok",version:2,restaurar:1,motivo:"fixture"});
            const restored=(await sourcePanel(pool,workspace,actor))?.view.channels[0]?.versions.at(-1);
            assert.deepEqual(restored?.terms,["Nube"]);
            assert.ok(restored.changedAt);
            assert.equal(restored.reason,"revert 1");
            assert.equal((await client.query("SELECT 1 FROM signal_connector_attempts WHERE workspace_id=$1",[workspace])).rowCount,2);
          }finally{
            for(const [i,key] of ["NOISIA_CONNECTORS_ENABLED","NOISIA_AGENT_SOURCES_ENABLED","NOISIA_WORKSPACE_NUMERIC_PRODUCER_ENABLED"].entries()){
              if(previous[i]===undefined)delete process.env[key];else process.env[key]=previous[i];
            }
            await client.query("ROLLBACK");
          }
        }
        if(scenario==="client")return;
        const status=async()=> (await connectorStatus(pool,scope)).slots[0]!;
        const realTime=Date.now;
        const quotedAt=Math.floor(realTime()/60_000)*60_000-60_000;
        const cmd={key:randomUUID(),query,mode:"incremental" as const,quote:""};
        try {
          Date.now=()=>quotedAt+30_000;
          cmd.quote=(await status()).quote!.quote;
        } finally {Date.now=realTime;}
        await assert.rejects(connectorCommand(pool,{...scope,workspace:randomUUID()},cmd));
        await client.query("BEGIN");
        const flag=process.env.NOISIA_CONNECTORS_ENABLED;
        process.env.NOISIA_CONNECTORS_ENABLED="true";
        try{
          assert.equal(await startApprovedConnector(client,scope,"primary-brand"),false);
          await client.query("UPDATE signal_connector_connections SET auto_actor=$2,auto_until=now()+interval '1 day' WHERE query_id=$1",[query,actor]);
          assert.equal(await startApprovedConnector(client,scope,"other"),false);
          assert.equal(await startApprovedConnector(client,scope,"primary-brand"),true);
          assert.equal(await startApprovedConnector(client,scope,"primary-brand"),false);
        }finally{
          if(flag===undefined)delete process.env.NOISIA_CONNECTORS_ENABLED;else process.env.NOISIA_CONNECTORS_ENABLED=flag;
          await client.query("ROLLBACK");
        }
        let id:string;
        try {
          Date.now=()=>quotedAt+61_000;
          const started=await connectorCommand(pool,scope,cmd); assert.ok(started); id=started;
        } finally {Date.now=realTime;}
        assert.equal(await connectorCommand(pool,scope,cmd),id);
        if(monid){
          const {monidConnector}=await import("../../../services/workers/src/providers/monid");
          if(scenario!=="monid") {
            let posts=0;
            const adapter=monidConnector(account,{send:async({init})=>{
              if(init.method==="POST") posts++;
              return Response.json({status:"RUNNING",runId:"forever"},{status:202});
            },sleep:async()=>{}});
            const take=async()=>{
              await client.query("UPDATE signal_connector_runs SET due_at=now() WHERE id=$1",[id]);
              const job=(await dueConnectors(pool)).find(x=>x.id===id);
              assert.ok(job);
              const held=await reserveConnector(pool,job,new Map([[adapter.format,adapter]]));
              assert.ok(held);
              return held;
            };
            if(["authLong","weeklyGap","manualGap","circuit"].includes(scenario)){
              await client.query("UPDATE signal_connector_runs SET ceiling=100000 WHERE id=$1",[id]);
              const first=await take();
              const cursor=JSON.stringify({start:Date.parse(first.input.from),phase:"posts",seen:[],dry:0,parents:[],taken:0,retry:0,backup:false,token:42});
              const recorded=monidConnector(account,{sleep:async()=>{},send:async()=>Response.json({runId:"synthetic",cost:{value:0.001},output:{data:[
                {id:"paid",text:"Synthetic paid entry",createdAt:quotedAt-3600000}
              ]}})});
              await settleConnector(pool,first,{page:{...await recorded.fetch(first.input),cursor}});
              const current=async()=> (await client.query("SELECT status,reason FROM signal_connector_runs WHERE id=$1",[id])).rows[0];
              if(scenario==="authLong"){
                for(let i=0;i<4;i++)await settleConnector(pool,await take(),{error:"service",microUsd:"0"});
                assert.equal((await current()).status,"importing","seal paid pages on a long outage");
              } else if(scenario==="circuit"){
                for(let i=0;i<2;i++) await settleConnector(pool,await take(),{error:"uncertain",terminal:true,microUsd:"100"});
                assert.equal((await current()).reason,"format_fault","the circuit must break on the second charged malformed response");
                assert.equal((await current()).status,"importing");
                return;
              } else {
                for(let i=0;i<2;i++)await settleConnector(pool,await take(),{error:"exhausted",microUsd:"0"});
                assert.equal((await current()).status,"importing");
              }
              const batch=(await client.query("SELECT * FROM import_batches WHERE connector_run_id=$1",[id])).rows[0];
              assert.ok(batch,"paid pages saved before recovery");
              await dispatchAndBegin(client,batch.id,batch.worker_job_id);
              const reader=createSignalSentioneCsvIngester(pool);
              const obj=await connectorObject(pool,batch.id,workspace,source);
              const inspection=await reader.inspectSentioneCsvStream({connectorFormat:obj.format,stream:obj.stream});
              const loaded=await reader.ingestSentioneCsvStream({workspaceId:workspace,dataSourceId:source,
                importBatchId:batch.id,sourceFileName:"monid-v1",sourceTimezone:"UTC",connectorFormat:obj.format,
                stream:(await connectorObject(pool,batch.id,workspace,source)).stream});
              assert.equal(loaded.stats.record_count,1);
              await client.query("SELECT * FROM complete_signal_workspace_import_v1($1,$2,$3,1,1,0,0,$4)",
                [batch.id,batch.worker_job_id,loaded.fileHash,inspection.sizeBytes]);
              await dueConnectors(pool);
              assert.equal((await current()).status,"partial");
              if(scenario==="manualGap"){
                const offer=(await status()).quote;
                assert.equal(offer?.resume,id,"manual Continue must be available");
                const command={...cmd,resume:id,quote:offer!.quote,key:randomUUID()};
                const repair=await connectorCommand(pool,scope,command);
                assert.notEqual(repair,id);
                assert.equal(await connectorCommand(pool,scope,command),repair);
              }else{
                if(scenario==="weeklyGap"){
                  await client.query("UPDATE signal_connector_connections SET auto_actor=$2,auto_until=now()+interval '1 day' WHERE query_id=$1",[query,actor]);
                  await client.query("UPDATE signal_connector_runs SET automatic=true,commanded_at=now()-interval '8 days' WHERE id=$1",[id]);
                }
                await scheduleConnectors(pool);
                await scheduleConnectors(pool);
              }
              await client.query("UPDATE signal_connector_runs SET due_at=now() WHERE workspace_id=$1",[workspace]);
              const jobs=(await dueConnectors(pool)).filter(j=>j.id!==id);
              assert.equal(jobs.length,1,"one durable recovery job");
              const rescue=await reserveConnector(pool,jobs[0]!,new Map([[adapter.format,adapter]]));
              assert.equal(JSON.parse(rescue?.input.cursor??"{}").token,42,"recovery never starts at page one");
              assert.equal(rescue!.input.until,first.input.until);
              await settleConnector(pool,rescue!,{page:{rows:[],cursor:null,delivered:0,bytes:0,microUsd:"0"}});
              await scheduleConnectors(pool);
              assert.equal((await client.query("SELECT FROM signal_connector_runs WHERE workspace_id=$1 AND from_at=$2",[workspace,first.input.from])).rowCount,2);
              return;
            }
            const held=await take();
            if(scenario==="rejected") {
              await assert.rejects(adapter.fetch({...held.input,query:""}),{kind:"rejected"});
              await settleConnector(pool,held,{error:"rejected"});
              assert.equal((await status()).status,"failed");
              const receipt=await client.query("SELECT micro_usd,requests FROM signal_connector_receipts WHERE attempt_id=$1",[held.token]);
              assert.deepEqual(receipt.rows,[{micro_usd:"0",requests:0}]);
              assert.equal(posts,0);
            } else if(scenario==="oversized") {
              await settleConnector(pool,held,{page:{rows:[],cursor:null,delivered:adapter.maxRows+1,bytes:10,microUsd:"1"}});
              assert.equal((await status()).status,"reconciliation_required");
              assert.equal((await client.query("SELECT FROM signal_connector_pages WHERE run_id=$1",[id])).rowCount,0);
            } else {
              await client.query("BEGIN");
              try {
                await held.input.checkpoint!({runId:"known",microUsd:"10"});
                // A deterministic close failure rolls back, then this same lease expires.
                for(let n=0;n<10;n++){
                  await client.query("UPDATE signal_connector_runs SET lease_until=now()-interval '1 second' WHERE id=$1",[id]);
                  await dueConnectors(pool);
                  if((await status()).status==="reconciliation_required")break;
                  assert.equal((await take()).token,held.token);
                }
                for(let n=0;n<3;n++)await dueConnectors(pool);
                const final=(await client.query("SELECT status,reason FROM signal_connector_runs WHERE id=$1",[id])).rows[0];
                assert.deepEqual(final,{status:"reconciliation_required",reason:"settlement_failed"});
                assert.equal((await client.query("SELECT FROM signal_connector_attempts WHERE run_id=$1",[id])).rowCount,1);
              } finally {await client.query("ROLLBACK");}
              for(let n=0;n<=5;n++){
                const attempt=n?await take():held;
                assert.equal(attempt.token,held.token);
                await assert.rejects(adapter.fetch(attempt.input),{kind:"uncertain"});
                await settleConnector(pool,attempt,{error:"uncertain"});
                assert.equal((await status()).status,n===5?"reconciliation_required":"waiting");
              }
              assert.equal(posts,1);
              assert.equal((await client.query("SELECT FROM signal_connector_attempts WHERE run_id=$1",[id])).rowCount,1);
            }
            return;
          }
          // Exhaustion after a paid page must still seal and import that page.
          for (const partial of [false,true]) {
            await client.query("BEGIN");
            await client.query("UPDATE signal_connector_runs SET ceiling=20000 WHERE id=$1",[id]);
            const data = [{aweme_id:"first",create_time:Math.floor(quotedAt/1000)-3600,desc:"Synthetic paid historical entry"}];
            const responses = [
              {runId:"paid",status:"COMPLETED",cost:{value:0.00188},output:{search_item_list:data,cursor:2}},
              ...Array.from({length:5},()=>partial
                ? {runId:"free",status:"COMPLETED",cost:{value:0},output:null,providerResponse:{httpStatus:504}}
                : {runId:"end",status:"COMPLETED",cost:{value:0},output:{data:[]}})
            ];
            const adapter=monidConnector(account,{sleep:async()=>{},send:async()=>Response.json(responses.shift()!)});
            for(let n=0;n<(partial?6:2);n++){
              await client.query("UPDATE signal_connector_runs SET due_at=now() WHERE id=$1",[id]);
              const job=(await dueConnectors(pool)).find(j=>j.id===id);
              assert.ok(job);
              const held=await reserveConnector(pool,job,new Map([[adapter.format,adapter]]));
              assert.ok(held);
              const result=await adapter.fetch(held.input).then(page=>({page}),e=>({error:e.kind,microUsd:e.microUsd}));
              await settleConnector(pool,held,result);
            }
            const sealed=(await client.query("SELECT id,worker_job_id FROM import_batches WHERE connector_run_id=$1",[id])).rows[0];
            assert.ok(sealed,"paid pages imported");
            await dispatchAndBegin(client,sealed.id,sealed.worker_job_id);
            const reader=createSignalSentioneCsvIngester(pool);
            const stored=await connectorObject(pool,sealed.id,workspace,source);
            const inspection=await reader.inspectSentioneCsvStream({connectorFormat:stored.format,stream:stored.stream});
            const imported=await reader.ingestSentioneCsvStream({workspaceId:workspace,dataSourceId:source,
              importBatchId:sealed.id,sourceFileName:"monid-v1",sourceTimezone:"UTC",connectorFormat:stored.format,
              stream:(await connectorObject(pool,sealed.id,workspace,source)).stream});
            assert.equal(imported.stats.record_count,1);
            await client.query("SELECT * FROM complete_signal_workspace_import_v1($1,$2,$3,1,1,0,0,$4)",
              [sealed.id,sealed.worker_job_id,imported.fileHash,inspection.sizeBytes]);
            await dueConnectors(pool);
            assert.equal((await status()).status,partial?"partial":"accepted");
            await client.query("ROLLBACK");
          }
          // A lost worker, a failed download and a second worker all share a single paid attempt.
          await client.query("BEGIN");
          const calls:string[]=[];
          const responses=[
            Response.json({runId:"recover"},{status:202}),
            Response.json({status:"COMPLETED",cost:{value:"0.00720001"},output:{data:{download_link:"https://sfs.monid.ai/paid"}}}),
            Response.json({},{status:502}),
            Response.json({status:"COMPLETED",output:{data:[{id:"kept",text:"synthetic",createdAt:quotedAt-3600000,url:"https://example.test/v"},{}]}})
          ];
          const recovery=monidConnector(account,{send:async({init})=>{
            calls.push(init.method!);
            return responses.shift()!;
          },sleep:async()=>{
            const current=(await client.query("SELECT recovery_cursor FROM signal_connector_runs WHERE id=$1",[id])).rows[0];
            assert.equal(JSON.parse(current.recovery_cursor).runId,"recover");
            throw Error("worker lost");
          }});
          const recover=async()=>{
            const job=(await dueConnectors(pool)).find(x=>x.id===id)!;
            const held=await reserveConnector(pool,job,new Map([[recovery.format,recovery]]));
            assert.ok(held);
            assert.equal(held.price,"7200");
            return held;
          };
          const bought=await recover();
          await assert.rejects(recovery.fetch(bought.input),{kind:"uncertain"});
          await client.query("UPDATE signal_connector_runs SET lease_until=now()-interval '1 minute' WHERE id=$1",[id]);
          const again=await recover();
          assert.equal(again.token,bought.token);
          await assert.rejects(recovery.fetch(again.input),{kind:"uncertain",microUsd:"7201"});
          await settleConnector(pool,again,{error:"uncertain",microUsd:"7201"});
          assert.equal((await status()).status,"waiting");
          await client.query("UPDATE signal_connector_runs SET due_at=now() WHERE id=$1",[id]);
          const last=await recover();
          assert.equal(last.token,bought.token);
          await client.query("BEGIN");
          await settleConnector(pool,last,{error:"missing_run",microUsd:"7201"});
          await dueConnectors(pool);
          assert.equal((await status()).status,"reconciliation_required");
          await client.query("ROLLBACK");
          await settleConnector(pool,last,{page:await recovery.fetch(last.input)});
          assert.deepEqual(calls,["POST","GET","GET","GET"]);
          assert.equal((await status()).status,"paused_budget");
          assert.equal((await dueConnectors(pool)).some(x=>x.id===id),false);
          const charged=await client.query(`SELECT receipt.outcome,receipt.micro_usd,receipt.skipped_rows,p.row_count
            FROM signal_connector_attempts att LEFT JOIN signal_connector_receipts receipt ON receipt.attempt_id=att.id
            LEFT JOIN signal_connector_pages p ON p.attempt_id=att.id WHERE att.run_id=$1`,[id]);
          assert.deepEqual(charged.rows,[{outcome:"over_reservation",micro_usd:"7201",skipped_rows:1,row_count:1}]);
          await client.query("ROLLBACK");
          const replies=[
            Response.json({cost:{value:0}},{status:503}),
            Response.json({runId:"synthetic-posts",cost:{value:0.00038},output:{data:[{id:"v",create_time:Math.floor(quotedAt/1000)-3600,
              text:"Synthetic connector import with sufficient text",author_location:"Madrid, España",url:"https://example.test/v",author:"Ada",comment_count:5}]}}),
            Response.json({runId:"synthetic-comments",cost:{value:"0.000012"},output:{data:{comments:[{commentId:"c",text:"ok",
              createdAt:quotedAt-1800000,region:"PE",like_count:3}]}}})
          ];
          const synthetic=monidConnector(account,{send:async()=>replies.shift()!,sleep:async()=>{}});
          const registry=new Map([[synthetic.format,synthetic]]);
          const take=async()=>reserveConnector(pool,(await dueConnectors(pool)).find(x=>x.id===id)!,registry);
          const send=async()=>{
            const held=await take();
            assert.ok(held);
            assert.equal(held.input.axis,"publishedAt");
            assert.ok(Date.parse(held.input.from)<quotedAt-28*86400000);
            const result={page:await held.adapter.fetch(held.input)};
            await settleConnector(pool,held,result);
            await settleConnector(pool,held,result);
          };
          await send();
          assert.equal((await status()).status,"waiting");
          assert.equal((await dueConnectors(pool)).some(x=>x.id===id),false);
          await client.query("UPDATE signal_connector_runs SET due_at=now() WHERE id=$1",[id]);
          await send();
          assert.equal(await take(),null);
          const pause=await status();
          assert.equal(pause.status,"paused_budget");
          assert.equal(pause.spent,"380");
          await connectorCommand(pool,scope,{...cmd,key:randomUUID(),quote:pause.quote!.quote,resume:id});
          await send();
          assert.equal((await status()).spent,"392");
          assert.equal(replies.length,0);
          const usage=await client.query(`SELECT count(*)::int n,(sum(actual_cents)*10000)::int cost FROM noisia_usage_events
            WHERE workspace_id=$1 AND feature='fuentes' AND sent_at IS NULL`,[workspace]);
          assert.deepEqual(usage.rows,[{n:3,cost:392}]);
          const {id:batch,worker_job_id:job}= (await client.query("SELECT id,worker_job_id FROM import_batches WHERE connector_run_id=$1 AND source_system='monid'",[id])).rows[0];
          await dispatchAndBegin(client,batch,job);
          const reader=createSignalSentioneCsvIngester(pool);
          const stored=await connectorObject(pool,batch,workspace,source);
          const inspection=await reader.inspectSentioneCsvStream({connectorFormat:stored.format,stream:stored.stream});
          assert.equal(inspection.validationError,null);
          const imported=await reader.ingestSentioneCsvStream({workspaceId:workspace,dataSourceId:source,
            importBatchId:batch,sourceFileName:"monid-v1",sourceTimezone:"UTC",connectorFormat:stored.format,
            stream:(await connectorObject(pool,batch,workspace,source)).stream});
          const stats=imported.stats;
          assert.equal(stats.record_count,2);
          await client.query("SELECT * FROM complete_signal_workspace_import_v1($1,$2,$3,$4,$5,$6,$7,$8)",
            [batch,job,imported.fileHash,stats.record_count,stats.included_count,stats.excluded_count,stats.duplicate_count,inspection.sizeBytes]);
          await dueConnectors(pool);
          assert.equal((await status()).status,"accepted");
          const obs=await client.query(`SELECT thread_role,provider_thread_key_hash,likes_count,country_code,language_code,author_ref_hash
            FROM signal_provider_mention_observations WHERE import_batch_id=$1 AND provider_key='monid'
              AND provider_schema_version='monid-v1' ORDER BY thread_role`,[batch]);
          assert.deepEqual(obs.rows.map(r=>r.thread_role),["reply","root"]);
          assert.ok(obs.rows[1].author_ref_hash && obs.rows[1].provider_thread_key_hash);
          assert.equal(obs.rows[0].provider_thread_key_hash,obs.rows[1].provider_thread_key_hash);
          assert.equal(Number(obs.rows[0].likes_count),3);
          assert.equal(obs.rows[0].country_code,"PE");
          assert.deepEqual([obs.rows[1].language_code,obs.rows[1].country_code],["en","ES"]);
          const saved=await client.query("SELECT language,country FROM mentions WHERE workspace_id=$1 AND source_file_id=$2 AND country='ES'",[workspace,batch]);
          assert.deepEqual(saved.rows,[{language:"en",country:"ES"}]);

          // Historical import: missing labels, some retained evidence, and no usable location on the reply.
          await client.query(`UPDATE mentions SET
              raw_metadata=jsonb_set(raw_metadata,'{row}',CASE WHEN country='ES'
                THEN '{"author":{"location":"Madrid, España"},"brief language":"es"}' ELSE '{"brief language":"es"}' END::jsonb),
              language=CASE WHEN country='PE' THEN 'pt' END,country=NULL
            WHERE workspace_id=$1 AND source_file_id=$2`,[workspace,batch]);
          const {backfillMonidLabels}=await import("../monid-backfill");
          const preview=await backfillMonidLabels(client,workspace);
          assert.equal(preview.changed,1);
          assert.equal(preview.written,0);
          assert.equal(preview.missingCountry,1);
          assert.equal((await backfillMonidLabels(client,randomUUID(),true)).scanned,0);
          assert.equal((await backfillMonidLabels(client,workspace,true)).written,1);
          assert.equal((await backfillMonidLabels(client,workspace,true)).written,0);
          const filled=await client.query(`SELECT language,country,quality_flags->>'language_mismatch' mismatch
            FROM mentions WHERE workspace_id=$1 AND source_file_id=$2 ORDER BY language`,[workspace,batch]);
          assert.deepEqual(filled.rows,[{language:"en",country:"ES",mismatch:"true"},{language:"pt",country:null,mismatch:null}]);
          return;
        }
        const adapter:ConnectorAdapter={provider:"sentione",format:"sentione-listen-v2",adapter:"listen-search-v2",syntax:"lql-v2",
          parallel:2,maxRows:50,maxBytes:10000,count:false,days:7,supports:()=>true,fetch:async()=>{throw Error("network");}};
        const adapters=new Map([[adapter.format,adapter]]);
        const next=async()=>reserveConnector(pool,(await dueConnectors(pool)).find(x=>x.id===id)!,adapters);
        await client.query("BEGIN");
        const unavailable=(await dueConnectors(pool)).find(x=>x.id===id)!;
        assert.equal(await reserveConnector(pool,unavailable,new Map()),null);
        assert.equal((await status()).status,"waiting");
        assert.equal((await client.query("SELECT 1 FROM signal_connector_attempts WHERE run_id=$1",[id])).rowCount,0);
        await client.query("ROLLBACK");
        // Simulate revocation while the provider is responding. Charge the
        // receipt, but never retain the payload or schedule an import.
        await client.query("BEGIN");
        await client.query("UPDATE signal_connector_connections SET auto_actor=$2,auto_until=now()+interval '1 day' WHERE query_id=$1",[query,actor]);
        await client.query("UPDATE signal_connector_runs SET automatic=true WHERE id=$1",[id]);
        const held=await next();
        assert.equal(held?.input.windowAnchor,new Date(quotedAt).toISOString());
        assert.ok(held);
        await client.query("UPDATE signal_connector_connections SET auto_actor=NULL,auto_until=NULL WHERE query_id=$1",[query]);
        await settleConnector(pool,held,{page:{rows:[],bytes:10,delivered:1,cursor:null}});
        assert.equal((await status()).status,"failed");
        assert.equal((await status()).spent,"1");
        assert.equal((await client.query("SELECT 1 FROM signal_connector_pages WHERE run_id=$1",[id])).rowCount,0);
        await client.query("ROLLBACK");
        await client.query("BEGIN");
        for(let i=0;i<2;i++) {
          const request=await next();
          assert.ok(request);
          await settleConnector(pool,request,{error:"server"});
          const backoff=(await client.query("SELECT extract(epoch FROM due_at-now()) seconds FROM signal_connector_runs WHERE id=$1",[id])).rows[0];
          assert.ok(Number(backoff.seconds)>=2**(i+1));
          await client.query("UPDATE signal_connector_runs SET due_at=now() WHERE id=$1",[id]);
        }
        const orphan=await next();
        assert.ok(orphan);
        await client.query("UPDATE signal_connector_runs SET lease_until=now()-interval '2 minutes' WHERE id=$1",[id]);
        await dueConnectors(pool);
        const failed=await status();
        assert.equal(failed.status,"failed");
        assert.equal(failed.spent,"1");
        assert.equal(failed.quote?.resume,id);
        await connectorCommand(pool,scope,{...cmd,key:randomUUID(),quote:failed.quote!.quote,resume:id});
        assert.ok(await next());
        await client.query("ROLLBACK");
        await client.query("BEGIN");
        await client.query("UPDATE signal_connector_accounts SET cycle_start=now()-interval '4 months',cycle_end=now()-interval '2 months' WHERE id=$1",[account]);
        await dueConnectors(pool);
        assert.equal((await client.query("SELECT 1 FROM signal_connector_accounts WHERE id=$1 AND cycle_start<=now() AND cycle_end>now()",[account])).rowCount,1);
        await client.query("ROLLBACK");
        const first=await next();
        assert.ok(first);
        const row={id:"demo",text:"Synthetic connector import with sufficient text",published:first.input.from,type:"post",platform:"forum"};
        await settleConnector(pool,first,{page:{rows:[row],bytes:800,delivered:1,cursor:"next"}});
        assert.equal((await status()).partial,true);
        const original=Date.now;
        Date.now=()=>original()+5*60_000;
        try {
          await client.query("BEGIN");
          process.env.CONNECTOR_TEST_MAX_MENTIONS_PER_SLOT="50";
          assert.equal(await next(),null);
          const capped=await status();
          assert.equal(capped.status,"paused_budget");
          assert.equal(capped.quote?.from,first.input.from);
          await connectorCommand(pool,scope,{...cmd,key:randomUUID(),quote:capped.quote!.quote,resume:id});
          assert.equal((await next())?.input.cursor,"next");
          await client.query("ROLLBACK");
        } finally {Date.now=original;delete process.env.CONNECTOR_TEST_MAX_MENTIONS_PER_SLOT;}
        assert.equal(await next(),null);
        const paused=await status();
        assert.equal(paused.status,"paused_budget");
        const resume={...cmd,key:randomUUID(),quote:paused.quote!.quote,resume:id};
        const other={workspace,actor:randomUUID()};
        await assert.rejects(connectorCommand(pool,other,resume));
        await client.query(`INSERT INTO users(id,email,full_name,user_type,primary_role,organization_id,status)
          VALUES($1,$2,'Second operator','noisia_internal','noisia_admin',$3,'active')`,
          [other.actor,other.actor+"@example.test",organization]);
        assert.equal((await connectorStatus(pool,other)).slots[0]?.quote?.resume,id);
        await client.query("BEGIN");
        await client.query("UPDATE signal_connector_connections SET auto_actor=$2,auto_until=now()+interval '1 day' WHERE query_id=$1",[query,other.actor]);
        await scheduleConnectors(pool);
        assert.equal((await status()).status,"paused_budget");
        await client.query("UPDATE signal_connector_runs SET commanded_at=now()-interval '2 days' WHERE id=$1",[id]);
        await scheduleConnectors(pool);
        await scheduleConnectors(pool);
        assert.deepEqual((await client.query("SELECT actor_id,automatic,tranche,status FROM signal_connector_runs WHERE id=$1",[id])).rows,
          [{actor_id:actor,automatic:false,tranche:1,status:"paused_budget"}]);
        assert.equal((await status()).quote?.resume,id);
        await client.query("ROLLBACK");
        await connectorCommand(pool,other,resume);
        assert.equal(await connectorCommand(pool,other,resume),id);
        const second=await next();
        assert.equal(second!.input.cursor,"next");
        await settleConnector(pool,second!,{page:{rows:[row],bytes:800,delivered:1,cursor:null}});
        assert.equal((await status()).status,"importing");
        const batches=await client.query("SELECT id,worker_job_id FROM import_batches WHERE connector_run_id=$1",[id]);
        assert.equal(batches.rowCount,1);
        const batch=batches.rows[0].id;
        const obj=await connectorObject(pool,batch,workspace,source);
        const checked=await createSignalSentioneCsvIngester(pool).inspectSentioneCsvStream({stream:obj.stream,connectorFormat:obj.format});
        assert.equal(checked.validationError,null);
        await assert.rejects(connectorObject(pool,batch,workspace,randomUUID()));
        assert.equal((await status()).delivered,"2");
        assert.equal((await status()).spent,"2");
        const job=batches.rows[0].worker_job_id;
        await dispatchAndBegin(client,batch,job);
        await client.query("BEGIN");
        await client.query("SELECT fail_signal_workspace_import_v1($1,$2,'synthetic','{}',0,0)",[batch,job]);
        await dueConnectors(pool);
        const retry=(await status()).quote!;
        assert.equal(retry.pageMicroUsd,"0");
        const recovered=await connectorCommand(pool,scope,{...cmd,key:randomUUID(),quote:retry.quote,resume:id});
        const replay=(await client.query("SELECT id FROM import_batches WHERE connector_run_id=$1",[recovered])).rows[0];
        const copy=await connectorObject(pool,replay.id,workspace,source);
        assert.equal((await createSignalSentioneCsvIngester(pool).inspectSentioneCsvStream({stream:copy.stream,
          connectorFormat:copy.format})).fileHash,checked.fileHash);
        await client.query("ROLLBACK");
        const reader=createSignalSentioneCsvIngester(pool);
        const stored=await connectorObject(pool,batch,workspace,source);
        const imported=await reader.ingestSentioneCsvStream({workspaceId:workspace,dataSourceId:source,
          importBatchId:batch,sourceFileName:"connector.csv",sourceTimezone:"UTC",connectorFormat:stored.format,stream:stored.stream});
        const stats=imported.stats;
        assert.equal(stats.duplicate_count,1);
        const accepted=await client.query("SELECT * FROM complete_signal_workspace_import_v1($1,$2,$3,$4,$5,$6,$7,$8)",
          [batch,job,imported.fileHash,stats.record_count,stats.included_count,stats.excluded_count,stats.duplicate_count,checked.sizeBytes]);
        assert.equal(accepted.rows[0].accepted,true);
        await dueConnectors(pool);
        assert.equal((await status()).status,"accepted");
        const csv="id,Content of posts,Created,Platform\ndemo,Completely different synthetic edit from manual upload,"+row.published+",forum\n";
        const manual=await processingBatch(client,fixture,csv,"manual.csv");
        const deduped=await reader.ingestSentioneCsvStream({workspaceId:workspace,dataSourceId:fixture.source,
          importBatchId:manual.id,sourceFileName:"manual.csv",sourceTimezone:"UTC",stream:new Response(csv).body!});
        assert.equal(deduped.stats.duplicate_count,1);
        const roots=await client.query("SELECT external_id FROM mentions WHERE workspace_id=$1 AND provider_record_id='demo'",[workspace]);
        assert.deepEqual(roots.rows,[{external_id:workspace+":demo"}]);
      }
    });
  } finally {
    if(old===undefined) delete process.env.NOISIA_CONNECTOR_TRAFFIC_ENABLED;else process.env.NOISIA_CONNECTOR_TRAFFIC_ENABLED=old;
    connection.release();await physical.end();
  }
});
}

test("Monid label scan starts from batch memberships and reads only owned rows across pages", {
  skip:process.env.NOISIA_MFP_PG_CI!=="true"
}, async()=>{
  const {openDatabase}=await import(new URL("../../../scripts/dev-corpus/guard.mjs",import.meta.url).href);
  const {backfillMonidLabels}=await import("../monid-backfill");
  const physical:Pool=await openDatabase(), db=await physical.connect();
  const workspace=randomUUID(), source=randomUUID(), batch=randomUUID();
  try {
    await db.query("BEGIN");
    await db.query(`
      SET LOCAL search_path=pg_temp;
      CREATE TEMP TABLE import_batches(id uuid PRIMARY KEY,workspace_id uuid,data_source_id uuid,source_system text,
        provider_schema_version text,status text) ON COMMIT DROP;
      CREATE TEMP TABLE mentions(id uuid PRIMARY KEY,workspace_id uuid,source_file_id uuid,data_source_id uuid,
        text_raw text,text_clean text,title text,language text,country text,raw_metadata jsonb) ON COMMIT DROP;
      CREATE TEMP TABLE signal_mention_import_memberships(import_batch_id uuid,mention_id uuid,workspace_id uuid,
        PRIMARY KEY(import_batch_id,mention_id)) ON COMMIT DROP`);
    await db.query("INSERT INTO import_batches VALUES($1,$2,$3,'monid','monid-v1','completed')",[batch,workspace,source]);
    await db.query(`INSERT INTO mentions(id,workspace_id,source_file_id,data_source_id,text_raw,language)
      SELECT gen_random_uuid(),$1,CASE WHEN n<=4000 THEN $2::uuid ELSE gen_random_uuid() END,$3,'🌤️','es'
      FROM generate_series(1,93000) n`,[workspace,batch,source]);
    // Include an unrelated original subsequently seen as a duplicate.
    await db.query(`INSERT INTO signal_mention_import_memberships
      SELECT $1,id,workspace_id FROM mentions WHERE source_file_id=$1 OR id=(SELECT id FROM mentions WHERE source_file_id<>$1 LIMIT 1)`,[batch]);
    await db.query("ANALYZE pg_temp.mentions");
    await db.query("ANALYZE pg_temp.signal_mention_import_memberships");
    let lookups=0;
    const traced={query:async(sql:string,values:unknown[])=>{
      if(sql.includes("m.raw_metadata")) {
        const plan=await db.query("EXPLAIN (FORMAT JSON,ANALYZE) "+sql,values);
        const explain=JSON.stringify(plan.rows);
        assert.ok(explain.includes("signal_mention_import_memberships"),"use the batch index for pagination");
        assert.ok(!explain.match(/"Node Type":"Seq Scan"[^{}]*"Relation Name":"mentions"/u),"avoid a workspace scan per page");
        lookups++;
      }
      return db.query(sql,values);
    }};
    const report=await backfillMonidLabels(traced as Pick<Pool,"query">,workspace);
    assert.equal(report.scanned,4000);
    assert.equal(report.missingCountry,4000);
    assert.ok(lookups>=8);
  } finally {
    await db.query("ROLLBACK");
    db.release();
    await physical.end();
  }
});
