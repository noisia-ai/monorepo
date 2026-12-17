import {businessFeature} from "@noisia/db/noisia-features";
import {approvedQueryTarget,approvedSourceContext, recordSourcePreparation, startApprovedConnector} from "@noisia/db";
import {loadSignalAcquisitionLiveAuthorityV1,loadSignalAcquisitionPlanV1,reconcileSignalAcquisitionPlanDraftV1,
  createApprovedBriefQueryV1,reviewSignalAcquisitionQueryVersionV1,promoteSignalAcquisitionPlanV1} from "@/lib/data-os/signal-acquisition-plan";
import {executeSignalGovernanceControlCommandV1} from "@/lib/data-os/signal-governance-control-plane";
import {featureEnabled} from "@/lib/business-features";
import {managedSettings} from "./managed-transport";
import {briefEnabled} from "./brief-session";
import {planCapture,sourceQueries} from "./source-plan";

export function sourcesEnabled(){
  return briefEnabled() && process.env.NOISIA_AGENT_SOURCES_ENABLED==="true" && process.env.NOISIA_CONNECTORS_ENABLED==="true";
}

// One whole step is the conservative estimate for a new source proposal.
// Absence or drift skips just the optional agent step, never the human save.
export async function sourceEstimate(organization:string){
  if(!sourcesEnabled() || !await featureEnabled("connectors",organization))return;
  try{return managedSettings("fuentes").cents;}catch{return;}
}

export async function proposeApprovedSources(input:{workspace:string;organization:string;actor:string;brand:string;engagement:string;revision:number},displayed:unknown,pause?:string){
  const cents=await sourceEstimate(input.organization);
  if(!cents || displayed!==String(cents))return false;
  const {proposeSources}=await import("./brand-skills");
  const {engagement,revision,...scope}=input;
  return proposeSources({...scope,team:true},engagement,revision,pause);
}

export async function prepareApprovedSources(...[db,scope]:Parameters<typeof approvedSourceContext>){
  if(!sourcesEnabled())return;
  const row=await approvedSourceContext(db,scope);
  if(!row || !await businessFeature(db,"connectors",row.organization))return;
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
  const source=await approvedQueryTarget(db,row.workspace,row.zone);
  const identity={name:row.name,aliases:row.aliases,competitors:live.competitors,categories};
  const hasQueries=plan.current_slots.some(slot=>slot.query_versions.some(q=>q.status==="current"));
  if(!plan.current_plan || (source && !hasQueries)){
    const versionKey=key+":"+(plan.current_plan?.version??0);
    const reconciled=await reconcileSignalAcquisitionPlanDraftV1({...args,idempotencyKey:versionKey+":plan",
      expectedCurrentVersion:plan.current_plan?.version??null,expectedBrandOsRevision:live.profile.version});
    if(source){
      for(const file of sourceQueries(identity,reconciled.slots)){
        const step=versionKey+":"+file.slot;
        const terms=file.query.slice(1,-1).split('" OR "');
        const created=await createApprovedBriefQueryV1({...args,idempotencyKey:step+":query",slotKey:file.slot,
          input:{provider:"sentione",source_key:source.source_key,provider_syntax_version:"lql-v2",
            provider_schema_version:"sentione-listen-v2",query_text:file.query,cadence:"manual",
            structured_terms:{include:terms,aliases:[],exclude:[]},
            default_period:{start:source.start,end:source.end,timezone:row.zone}}},row.revision_id);
        await reviewSignalAcquisitionQueryVersionV1({...args,idempotencyKey:step+":review",slotKey:file.slot,
          queryVersion:created.query_version,decision:"approved",
          evidence:"Literal identity terms derived from approved onboarding brief revision "+scope.revision});
      }
    }
    const updated=await loadSignalAcquisitionPlanV1(args);
    const draft=updated.draft_plan;
    if(!draft || !updated.readiness.ready_to_promote)throw Error("source_plan_blocked");
    const time=await db.query<{now:string}>("SELECT clock_timestamp()::text AS now");
    await promoteSignalAcquisitionPlanV1({...args,idempotencyKey:versionKey+":activate",expectedDraftVersion:draft.version,
      expectedDraftRevision:draft.draft_revision,expectedDraftDigest:draft.draft_digest,effectiveFrom:time.rows[0]!.now,
      evidence:"Approved onboarding brief. Brand OS defines the listening spaces. No license or external project inferred."});
    plan=await loadSignalAcquisitionPlanV1(args);
  }
  if(!plan.current_plan || plan.state!=="current")throw Error("source_plan_unavailable");
  const files=sourceQueries(identity,plan.current_slots);
  const waiting=await planCapture(files,row.process && plan.readiness.ready_for_import,
    slot=>startApprovedConnector(db,{workspace:workspace.id,actor:scope.actor},slot));
  await recordSourcePreparation(db,row.conversation,scope.revision,plan.current_plan.version,waiting,!source && !hasQueries);
}
