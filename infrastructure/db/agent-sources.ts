import type {PoolClient, Pool} from "pg";
import {loadSignalWorkspaceCapabilitiesStoreV1} from "./signal-workspace-capabilities";

type Approval={brand:string;engagement:string;revision:number;actor:string};
export type PreparedFile={slot:string;label:string;query:string};

/** The authenticated approval transaction already owns the engagement lock.
 * Do not let a supplied workspace, category or account select the target. */
export async function approvedSourceContext(db:PoolClient,scope:Approval) {
  const row=(await db.query<{
    conversation:string;workspace:string;organization:string;slug:string;zone:string;name:string;industry:string|null;
    aliases:unknown;prepared:number|null;actor_org:string|null;
  }>(`SELECT c.id conversation,w.id workspace,w.organization_id organization,w.slug,w.timezone zone,
      b.name,b.industry,u.organization_id actor_org,p.metadata->'aliases' aliases,
      (j.journal#>>'{preparedSources,revision}')::int prepared
    FROM brand_engagements e JOIN brands b ON b.id=e.brand_id AND b.status='active'
    JOIN signal_workspaces w ON w.organization_id=b.organization_id AND w.brand_id=b.id AND w.status='active'
    JOIN brand_onboarding_conversations c ON c.engagement_id=e.id AND c.brand_id=b.id AND c.status<>'discarded'
    JOIN onboarding_agent_sessions j ON j.conversation_id=c.id
    JOIN users u ON u.id=$4 AND u.status='active' AND u.user_type='noisia_internal'
    JOIN brand_os_profiles p ON p.brand_id=b.id AND p.organization_id=b.organization_id AND p.status='active'
    WHERE e.id=$1 AND b.id=$2 AND e.status='approved' AND e.approved_revision=$3 AND e.approved_by_user_id=$4
      AND e.approved_revision=(SELECT max(revision) FROM brand_engagement_brief_revisions WHERE engagement_id=e.id)
    ORDER BY p.version DESC,w.id LIMIT 1 FOR UPDATE OF j FOR SHARE OF b,w,u,p`,
    [scope.engagement,scope.brand,scope.revision,scope.actor])).rows[0];
  if(!row || row.prepared===scope.revision) return null;
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",["workspace-manual-import-setup:"+row.workspace]);
  const caps=await loadSignalWorkspaceCapabilitiesStoreV1({queryable:db,workspace_id:row.workspace,
    actor_user_id:scope.actor,lock_authority:true});
  if(!caps.can_import_mentions || !caps.can_execute_topics) throw Error("source_access_denied");
  return {...row,process:caps.can_request_processing};
}

export async function recordSourcePreparation(db:PoolClient,conversation:string,revision:number,plan:number,files:PreparedFile[]){
  await db.query(`UPDATE onboarding_agent_sessions SET revision=revision+1,updated_at=clock_timestamp(),
    journal=jsonb_set(journal,'{preparedSources}',$2::jsonb) WHERE conversation_id=$1`,
    [conversation,JSON.stringify({revision,plan,files})]);
}

/** Read only the structured query preview, never session material. */
export async function preparedSourceFiles(db:Pick<Pool,"query">,workspace:string,actor:string){
  const caps=await loadSignalWorkspaceCapabilitiesStoreV1({queryable:db,workspace_id:workspace,actor_user_id:actor});
  if(!caps.can_import_mentions || !caps.can_execute_topics) return [];
  const row=(await db.query<{files:PreparedFile[]}>(`SELECT j.journal#>'{preparedSources,files}' files
    FROM signal_workspaces w JOIN brands b ON b.id=w.brand_id AND b.organization_id=w.organization_id
    JOIN brand_engagements e ON e.brand_id=b.id AND e.status='approved'
    JOIN brand_onboarding_conversations c ON c.engagement_id=e.id AND c.brand_id=e.brand_id AND c.status<>'discarded'
    JOIN onboarding_agent_sessions j ON j.conversation_id=c.id
    JOIN signal_acquisition_plans p ON p.workspace_id=w.id AND p.status='current'
    JOIN users u ON u.id=$2 AND u.status='active' AND u.user_type='noisia_internal'
    WHERE w.id=$1 AND w.status='active' AND b.status='active'
      AND j.journal#>>'{preparedSources,plan}'=p.plan_version::text
      AND j.journal#>>'{preparedSources,revision}'=e.approved_revision::text
      AND e.approved_revision=(SELECT max(revision) FROM brand_engagement_brief_revisions WHERE engagement_id=e.id)
    ORDER BY e.approved_at DESC LIMIT 1`,[workspace,actor])).rows[0];
  return row?.files??[];
}
