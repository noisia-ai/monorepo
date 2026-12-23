import {canManageSources,sourceActor} from "./source-authority";
import type {PoolClient, Pool} from "pg";
import {loadSignalWorkspaceCapabilitiesStoreV1} from "./signal-workspace-capabilities";

type Approval={brand:string;engagement:string;revision:number;actor:string};
type Collection = ReturnType<typeof import("./brief-collection").briefCollection>;
export type PreparedFile={slot:string;label:string;query:string;collection?:Collection};

/** The post-commit retry holds the engagement lock and revalidates the exact revision.
 * Do not let a supplied workspace, category or account select the target. */
export async function approvedSourceContext(db:PoolClient,scope:Approval,mode: 'prepare'|'read'|'recover'|'panel'='prepare') {
  const row=(await db.query<{
    role:string;conversation:string;locale:"es-MX"|"en-US";workspace:string;organization:string;slug:string;zone:string;name:string;industry:string|null;
    collection:Collection|null;approved_day:string;
    revision_id:string;aliases:unknown;prepared:number|null;actor_org:string|null;
  }>(`SELECT rev.id revision_id,c.id conversation,c.locale,w.id workspace,w.organization_id organization,w.slug,w.timezone zone,
      (e.approved_at AT TIME ZONE w.timezone)::date::text approved_day,
      b.name,b.industry,u.primary_role role,u.organization_id actor_org,p.metadata->'aliases' aliases,
      CASE WHEN j.journal#>>'{approvedBrief,revision}'=e.approved_revision::text
        THEN j.journal#>'{approvedBrief,collection}' END collection,
      CASE WHEN j.journal#>>'{preparedSources,pending}' IS DISTINCT FROM 'true'
        THEN (j.journal#>>'{preparedSources,revision}')::int END prepared
    FROM brand_engagements e
    JOIN brand_engagement_brief_revisions rev ON rev.engagement_id=e.id AND rev.revision=e.approved_revision
    JOIN brands b ON b.id=e.brand_id AND b.status='active'
    JOIN signal_workspaces w ON w.organization_id=b.organization_id AND w.brand_id=b.id AND w.status='active'
    JOIN brand_onboarding_conversations c ON c.engagement_id=e.id AND c.brand_id=b.id AND c.status<>'discarded'
    JOIN onboarding_agent_sessions j ON j.conversation_id=c.id
    JOIN users u ON u.id=$4 AND u.status='active' AND u.user_type='noisia_internal'
    LEFT JOIN LATERAL (SELECT metadata,version FROM brand_os_profiles
      WHERE brand_id=b.id AND organization_id=b.organization_id AND status='active'
      ORDER BY version DESC LIMIT 1 ${mode==="panel"?"":"FOR SHARE"}) p ON true
    WHERE ($5 OR p.version IS NOT NULL) AND e.id=$1 AND b.id=$2 AND e.status='approved' AND e.approved_revision=$3
      AND e.approved_revision=(SELECT max(revision) FROM brand_engagement_brief_revisions WHERE engagement_id=e.id)
    ORDER BY p.version DESC,w.id LIMIT 1 ${mode==="panel"?"":"FOR UPDATE OF j FOR SHARE OF b,w,u"}`,
    [scope.engagement,scope.brand,scope.revision,scope.actor,mode==="recover" || mode==="panel"])).rows[0];
  if(!row || (mode==='prepare' && row.prepared===scope.revision)) return null;
  if(mode!=="panel")await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",["workspace-manual-import-setup:"+row.workspace]);
  const caps=await loadSignalWorkspaceCapabilitiesStoreV1({queryable:db,workspace_id:row.workspace,
    actor_user_id:scope.actor,lock_authority:mode!=="panel",source:{workspace:row.workspace,revision:row.revision_id}});
  const management=(mode==="read" || mode==="panel") && scope.actor!==sourceActor;
  const authorized=management ? canManageSources({userType:"noisia_internal",primaryRole:row.role}) : caps.can_request_processing;
  if(!authorized || !caps.can_import_mentions || !caps.can_execute_topics) throw Error("source_access_denied");
  return {...row,process:caps.can_request_processing};
}

export async function recordSourcePreparation(db:PoolClient,conversation:string,revision:number,plan:number,files:PreparedFile[],pending:boolean){
  await db.query(`UPDATE onboarding_agent_sessions SET revision=revision+1,updated_at=clock_timestamp(),
    journal=jsonb_set(journal,'{preparedSources}',$2::jsonb) WHERE conversation_id=$1`,
    [conversation,JSON.stringify({revision,plan,files,pending})]);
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

// Never infer source rights or select arbitrarily among multiple accounts.
export async function approvedQueryTarget(db:PoolClient,workspace:string,zone:string,months?:number,approvedDay?:string) {
  const targets=await db.query<{source_key:string;start:string;end:string}>(`
    SELECT DISTINCT d.source_key,
      CASE WHEN $3::int IS NULL THEN (statement_timestamp() AT TIME ZONE $2)::date-6
        ELSE (($4::date+1) - make_interval(months => $3))::date END::text AS start,
      CASE WHEN $3::int IS NULL THEN (statement_timestamp() AT TIME ZONE $2)::date ELSE $4::date END::text AS "end"
    FROM data_sources d JOIN signal_provenance_policy_bindings b
      ON b.workspace_id=d.workspace_id AND b.data_source_id=d.id
    WHERE d.workspace_id=$1 AND d.provider='sentione' AND d.status='active'
      AND d.source_contract_version='signal-data-source-connector-v1'
      AND b.import_batch_id IS NULL AND b.status='active' AND b.effective_from<=statement_timestamp()
      AND (b.effective_to IS NULL OR b.effective_to>statement_timestamp()) LIMIT 2`,[workspace,zone,months??null,approvedDay??null]);
  return targets.rows.length===1?targets.rows[0]:undefined;
}

export async function pendingSourceApproval(db:Pick<Pool,"query">,workspace:string,actor:string) {
  const row=await sourceApprovalForDisplay(db,workspace,actor,false);
  if(!row)return;
  return {brand_id:row.brand_id,engagement_id:row.engagement_id,revision:row.revision};
}

// The status panel may also show a completed proposal. Preparation still
// requires the separate locked check for a pending approval on every write.
export async function sourceApprovalForDisplay(db:Pick<Pool,"query">,workspace:string,actor:string,includeReady=true) {
  // This is the current operator, independently of who approved the brief.
  // Recheck under lock in approvedSourceContext before preparing anything.
  const caps = await loadSignalWorkspaceCapabilitiesStoreV1({
    queryable: db, workspace_id: workspace, actor_user_id: actor,
  });
  if (!caps.can_request_processing || !caps.can_import_mentions || !caps.can_execute_topics) return undefined;
  return (await db.query<{brand_id:string;engagement_id:string;revision:number;ready:boolean}>(`
    SELECT e.brand_id,e.id engagement_id,e.approved_revision revision,
      (j.journal#>>'{preparedSources,revision}'=e.approved_revision::text AND
       j.journal#>>'{preparedSources,pending}' IS DISTINCT FROM 'true') IS TRUE ready
    FROM signal_workspaces w
    JOIN brand_engagements e ON e.brand_id=w.brand_id AND e.status='approved'
    JOIN brand_onboarding_conversations c ON c.engagement_id=e.id AND c.brand_id=e.brand_id
    JOIN onboarding_agent_sessions j ON j.conversation_id=c.id
    WHERE w.id=$1 AND w.status='active' AND c.status<>'discarded'
      AND e.approved_revision=(SELECT max(revision) FROM brand_engagement_brief_revisions WHERE engagement_id=e.id)
      AND (($2::boolean AND j.journal->>'sourceClaim'=e.approved_revision::text)
        OR (j.journal#>>'{preparedSources,revision}') IS DISTINCT FROM e.approved_revision::text
        OR j.journal#>>'{preparedSources,pending}'='true')
    ORDER BY ready,e.approved_at DESC LIMIT 1`,[workspace,includeReady])).rows[0];
}
