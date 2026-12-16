import {approvedSourceContext, recordSourcePreparation, startApprovedConnector} from "@noisia/db";
import {loadSignalAcquisitionLiveAuthorityV1,loadSignalAcquisitionPlanV1,reconcileSignalAcquisitionPlanDraftV1,
  promoteSignalAcquisitionPlanV1} from "@/lib/data-os/signal-acquisition-plan";
import {executeSignalGovernanceControlCommandV1} from "@/lib/data-os/signal-governance-control-plane";
import {briefEnabled} from "./brief-session";
import {planCapture,sourceQueries} from "./source-plan";

export function sourcesEnabled(){
  return briefEnabled() && process.env.NOISIA_AGENT_SOURCES_ENABLED==="true" && process.env.NOISIA_CONNECTORS_ENABLED==="true";
}

export async function prepareApprovedSources(...[db,scope]:Parameters<typeof approvedSourceContext>){
  if(!sourcesEnabled())return;
  const row=await approvedSourceContext(db,scope);
  if(!row)return;
  const workspace={contractVersion:"signal-backend-v1" as const,id:row.workspace,organizationId:row.organization,
    name:row.name,slug:row.slug,subject:{type:"brand" as const,id:scope.brand},timezone:row.zone,status:"active",corpora:[]};
  const actor={id:scope.actor,userType:"noisia_internal",organizationId:row.actor_org};
  const args={queryable:db,workspace,actor};
  const key="approved-brief:"+scope.engagement+":"+scope.revision;
  let plan=await loadSignalAcquisitionPlanV1(args);
  // No silent promotion of an operator's draft or replacement of existing rights.
  if(plan.draft_plan || plan.state==="stale")return;
  let live=await loadSignalAcquisitionLiveAuthorityV1(db,workspace);
  if(!live.entities.some(item=>item.entity_type==="category")){
    if(!row.industry?.trim())return;
    await executeSignalGovernanceControlCommandV1({...args,idempotencyKey:key+":category",
      command:{action:"upsert-identity",entity_type:"category",canonical_name:row.industry,external_id:null}});
    live=await loadSignalAcquisitionLiveAuthorityV1(db,workspace);
  }
  const categories=live.entities.filter(e=>e.entity_type==="category");
  if(categories.length!==1)return;
  if(!plan.current_plan){
    const reconciled=await reconcileSignalAcquisitionPlanDraftV1({...args,idempotencyKey:key+":plan",
      expectedCurrentVersion:null,expectedBrandOsRevision:live.profile.version});
    const draft=reconciled.draft_plan;
    if(!draft || !reconciled.readiness.ready_to_promote)throw Error("source_plan_blocked");
    const time=await db.query<{now:string}>("SELECT clock_timestamp()::text AS now");
    await promoteSignalAcquisitionPlanV1({...args,idempotencyKey:key+":activate",expectedDraftVersion:draft.version,
      expectedDraftRevision:draft.draft_revision,expectedDraftDigest:draft.draft_digest,effectiveFrom:time.rows[0]!.now,
      evidence:"Approved onboarding brief. Brand OS defines the listening spaces. No license or external project inferred."});
    plan=await loadSignalAcquisitionPlanV1(args);
  }
  if(!plan.current_plan || plan.state!=="current")throw Error("source_plan_unavailable");
  const files=sourceQueries({name:row.name,aliases:row.aliases,competitors:live.competitors,categories},plan.current_slots);
  const waiting=await planCapture(files,row.process && plan.readiness.ready_for_import,
    slot=>startApprovedConnector(db,{workspace:workspace.id,actor:scope.actor},slot));
  await recordSourcePreparation(db,row.conversation,scope.revision,plan.current_plan.version,waiting);
}
