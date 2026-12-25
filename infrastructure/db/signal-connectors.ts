import {sourceActor,sourceBudgetAllows,replacedSourceApproval,sentSourcePageBefore} from "./source-authority";
import {catalog,type Network,latest,prioritizeTikTok,summarize,type SourceStep,type Plan as SourcePlan} from "./source-discovery";
import {samplingLanguage,samplingRegion} from "./source-market";
import {briefCollection} from "./brief-collection";
import { ingestionErrorCode, refreshIngestion } from "./continuous-ingestion";
import {businessFeature} from "./noisia-features";
import { createHash, randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { loadSignalWorkspaceCapabilitiesStoreV1 } from "./signal-workspace-capabilities";
import { connectorReceiptOutcome, connectorCycleLimits, connectorDigest, connectorPart, monidRecordId, connectorTestLimit, connectorWindow, reservationDecision,
  type ConnectorInput, type ConnectorPage, type ConnectorRegistry } from "./signal-connector-contract";

type Scope={workspace:string;actor:string};
type Mode="incremental"|"backfill";
type Authority={
  lineage:string[];superseded?:boolean;brand:string;bound:boolean;source_revision_id:string|null;
  organization:string; workspace:string; connection:string; account:string; query_id:string; plan:string; slot:string;
  provider:string; format:string; syntax:string; query:string; project:string; market:string|null; filters:Record<string,unknown>;
  fingerprint:string; enterprise:boolean; start:Date; end:Date; previous:Date|null; interrupted:Date|null; history:Date|null; revision:number;
  rights:string; expiry:Date; tariff:number; price:string; tranche:string; cycle:Date; reset:Date;
  request_limit:string; delivery_limit:string; byte_limit:string; window_limit:number; parallelism:number;
  markets:unknown;
  definition:string; zone:string; cadence:string; auto_actor:string|null; auto_until:Date|null;daily_grant:string|null;brief:string|null;
};
type DailyPlan={revision:string;version:number;terms:string[];backup:boolean;language:string};
type Run={renewed_authority_hash:string|null;repair_of:string|null;daily_plan:DailyPlan|null;daily_term:number;daily_grant:string|null;source_revision_id:string|null;source_step:SourceStep|null;recovery_cursor:string|null;quoted_at:Date;partial:boolean;reason:string|null;automatic:boolean;id:string;workspace_id:string;actor_id:string;query_id:string;authority_hash:string;connection_id:string;
  mode:Mode;page:number;generation:string;tranche:number;ceiling:string;business_key:string;
  status:string;cursor_private:string|null;from_at:Date;until_at:Date;lease:string;failures:number};
type Command={query:string;mode:Mode;quote:string;key:string;resume?:string};
export class ConnectorUnavailable extends Error {
  constructor(){super("connector_unavailable");}
}
function requireFact(value:unknown):asserts value {
  if(!value) throw new ConnectorUnavailable();
}
async function transaction<T>(pool:Pick<Pool,"connect"|"query">, fn:(db:PoolClient)=>Promise<T>) {
  const db=await pool.connect();
  try {
    await db.query("BEGIN");
    const result=await fn(db);
    await db.query("COMMIT");
    return result;
  } catch(e) {await db.query("ROLLBACK");throw e;}
  finally {db.release();}
}

async function permitted(db:PoolClient,s:Scope,write:boolean,revision?:string|null,finishing?:Run) {
  const cap=await loadSignalWorkspaceCapabilitiesStoreV1({queryable:db,workspace_id:s.workspace,
    source:revision?{workspace:s.workspace,revision,finishingRun:finishing?.id}:undefined,
    actor_user_id:s.actor,lock_authority:write});
  requireFact(cap.can_import_mentions && cap.can_execute_topics);
  return cap.can_request_processing;
}

const targets=(finishing=false)=>`
  FROM signal_workspaces w
  JOIN signal_acquisition_plans p ON p.workspace_id=w.id AND (p.status='current' ${finishing?"OR p.status='retired'":""})
  JOIN signal_acquisition_slots s ON s.plan_id=p.id AND s.workspace_id=w.id AND s.desired_state='active'
    AND NOT EXISTS (SELECT 1 FROM signal_acquisition_slots newer WHERE newer.plan_id=p.id
      AND newer.slot_key=s.slot_key AND newer.slot_version>s.slot_version)
  JOIN signal_acquisition_query_versions q ON q.workspace_id=w.id AND q.plan_id=p.id AND q.slot_id=s.id AND q.status='current'
  JOIN data_sources d ON d.workspace_id=w.id AND d.id=q.data_source_id AND d.provider=q.provider_key
    AND d.source_contract_version='signal-data-source-connector-v1' AND d.status='active'
  LEFT JOIN LATERAL (
    SELECT decision FROM signal_acquisition_query_review_events e WHERE e.workspace_id=w.id AND e.query_version_id=q.id
    ORDER BY event_sequence DESC LIMIT 1
  ) review ON true`;

const targetSql=targets();

// Only settlement and reading the sealed object can finish a superseded run.
// Take the account lock before looking up the replacement, so a concurrent
// approval cannot leave us with a stale snapshot of the plan.
async function finishingSuperseded(db:PoolClient,r:Run){
  if(!r.source_revision_id || !r.source_step || r.actor_id!==sourceActor)return false;
  await db.query(`SELECT a.id FROM signal_connector_accounts a JOIN signal_connector_connections c ON c.account_id=a.id
    WHERE c.id=$1 AND c.workspace_id=$2 FOR UPDATE OF a`,[r.connection_id,r.workspace_id]);
  // Human publication locks only the plan. Wait for it without filtering on
  // status, then read the committed status in the next statement.
  await db.query(`SELECT plan.id FROM signal_acquisition_query_versions q
    JOIN signal_acquisition_plans plan ON plan.workspace_id=q.workspace_id AND plan.id=q.plan_id
    WHERE q.workspace_id=$1 AND q.id=$2 FOR SHARE OF plan`,[r.workspace_id,r.query_id]);
  return !!(await db.query(`SELECT FROM signal_source_plans p JOIN signal_connector_runs r
      ON r.workspace_id=p.workspace_id AND r.source_revision_id=p.revision_id AND r.actor_id=p.actor_id
    JOIN signal_acquisition_query_versions q ON q.workspace_id=r.workspace_id AND q.id=r.query_id
    JOIN signal_acquisition_plans plan ON plan.workspace_id=q.workspace_id AND plan.id=q.plan_id
    JOIN brand_engagement_brief_revisions v ON v.id=p.revision_id
    JOIN signal_workspaces w ON w.id=r.workspace_id
    JOIN brand_engagements e ON e.id=v.engagement_id AND e.brand_id=w.brand_id
    WHERE p.workspace_id=$1 AND p.revision_id=$2 AND r.id=$3 AND r.actor_id=$4
      AND r.status IN ('sending','importing') AND (
        (plan.status='current' AND ${replacedSourceApproval}) OR
        (plan.status='retired' AND ${sentSourcePageBefore("plan.retired_at")}))`,
    [r.workspace_id,r.source_revision_id,r.id,r.actor_id])).rowCount;
}

// Account before plan, as in provisionMonid. The importer can overlap
// retirement of the old plan and creation of its successor's connections.
async function authority(db:PoolClient,s:Scope,query:string,mode:Mode,write:boolean,automatic=false,revision?:string|null,finishing?:Run) {
  const canRequest=await permitted(db,s,write,revision,finishing);
  requireFact(!write || canRequest || automatic);
  // Approval owns the engagement before it locks the account. Take the same
  // order for rolling captures, then check the revision against the locked connection.
  const brief=automatic?(await db.query<{id:string;answers:Record<string,unknown>}>(`
    SELECT rev.id,rev.answers FROM signal_connector_connections c
    JOIN signal_acquisition_query_versions q ON q.id=c.query_id AND q.workspace_id=c.workspace_id
    JOIN brand_engagement_brief_revisions rev ON rev.id=coalesce(c.source_revision_id,q.origin_reference_id)
    JOIN brand_engagements e ON e.id=rev.engagement_id AND e.brand_id=c.brand_id
      AND e.status='approved' AND e.approved_revision=rev.revision
    WHERE c.workspace_id=$1 AND c.query_id=$2 AND c.daily_grant IS NOT NULL FOR SHARE OF e`,
    [s.workspace,query])).rows[0]:undefined;
  const superseded=finishing && await finishingSuperseded(db,finishing);
  const a=(await db.query<Authority>(`
    SELECT (SELECT rev.id FROM brand_engagement_brief_revisions rev JOIN brand_engagements e ON e.id=rev.engagement_id
      WHERE rev.id=c.source_revision_id AND e.brand_id=w.brand_id AND e.status='approved' AND e.approved_revision=rev.revision
        AND NOT EXISTS (SELECT 1 FROM brand_engagement_brief_revisions later WHERE later.engagement_id=e.id AND later.revision>rev.revision)
      ) source_revision_id,c.source_revision_id IS NOT NULL AS bound,w.brand_id brand,w.organization_id organization,w.id workspace,c.id connection,a.id account,q.id query_id,p.id plan,s.id slot,
      a.provider,q.provider_schema_version format,q.provider_syntax_version syntax,q.query_text_private query,
      CASE WHEN c.project_ref='maps' AND a.provider='monid' THEN (
        SELECT btrim(rev.answers->>'markets')
        FROM brand_engagement_brief_revisions rev JOIN brand_engagements e ON e.id=rev.engagement_id
        WHERE rev.id=c.source_revision_id AND e.brand_id=w.brand_id
          AND e.status='approved' AND e.approved_revision=rev.revision
          AND jsonb_typeof(rev.answers->'markets')='string'
          AND length(btrim(rev.answers->>'markets')) BETWEEN 1 AND 200
          AND rev.answers->>'markets' !~ '[[:cntrl:]]'
      ) END market,
      c.project_ref project,c.filters,a.credential_fingerprint fingerprint,a.enterprise,
      (q.default_period_start::timestamp AT TIME ZONE q.timezone) AS start,
      ((q.default_period_end+1)::timestamp AT TIME ZONE q.timezone) AS end,
      lineage.ids lineage,
      (SELECT max(r.until_at) FROM signal_connector_runs r
        WHERE r.workspace_id=w.id AND r.connection_id=ANY(lineage.ids) AND r.mode=$3 AND r.source_revision_id IS NULL
        AND r.repair_of IS NULL AND (r.status IN ('accepted','empty') OR
          (r.status='partial' AND r.reason IN ('incomplete','service_gap','format_fault')))) previous,
      (SELECT max(r.until_at) FROM signal_connector_runs r
        WHERE r.workspace_id=w.id AND r.connection_id=ANY(lineage.ids) AND r.daily_grant IS NOT NULL
          AND r.repair_of IS NULL AND ((r.status='failed' AND r.reason='authority_changed')
            OR r.status='partial')) interrupted,
      (SELECT max(h.until_at) FROM signal_connector_runs h WHERE h.workspace_id=w.id
        AND h.connection_id=ANY(lineage.ids) AND h.daily_grant IS NULL AND h.source_revision_id IS NOT DISTINCT FROM c.source_revision_id
        AND h.repair_of IS NULL AND (h.status IN ('accepted','empty') OR
          (h.status='partial' AND h.reason IN ('incomplete','service_gap','format_fault')))) history,c.revision,b.definition_hash rights,
      least(c.expires_at,b.effective_to,t.retain_until,t.effective_to,l.effective_to,g.effective_to) expiry,
      a.tariff_revision tariff,a.page_micro_usd price,a.tranche_micro_usd tranche,
      a.cycle_start cycle,a.cycle_end reset,a.request_limit,a.delivery_limit,a.byte_limit,a.window_limit,a.parallelism,
      (SELECT rev.answers->'markets' FROM brand_engagement_brief_revisions rev
        JOIN brand_engagements e ON e.id=rev.engagement_id AND e.brand_id=w.brand_id
        WHERE rev.id=coalesce(c.source_revision_id,q.origin_reference_id)
          AND e.status='approved' AND e.approved_revision=rev.revision AND a.provider='monid') markets,
      q.definition_hash definition,q.timezone zone,q.cadence,coalesce(grant_row.actor_id,c.auto_actor) auto_actor,coalesce(c.daily_until,c.auto_until) auto_until,c.daily_grant,coalesce(c.source_revision_id,q.origin_reference_id) brief
    `+targets(superseded)+`
    JOIN signal_connector_connections c ON c.workspace_id=w.id AND c.organization_id=w.organization_id
      AND c.brand_id=w.brand_id AND c.query_id=q.id AND c.data_source_id=d.id AND c.active
    -- Reconciliation can copy an immutable query to a new category catalog.
    -- Reuse coverage only across exact copies with the same provider authority.
    CROSS JOIN LATERAL (
      WITH RECURSIVE chain(id,prior) AS (
        SELECT c.id,q.carried_from_query_version_id
        UNION
        SELECT old.id,prev.carried_from_query_version_id FROM chain
        JOIN signal_acquisition_query_versions prev ON prev.id=chain.prior AND prev.workspace_id=w.id
          AND prev.definition_hash=q.definition_hash AND prev.query_hash=q.query_hash AND prev.query_key=q.query_key
          AND prev.data_source_id=q.data_source_id AND prev.provider_key=q.provider_key AND prev.structured_terms=q.structured_terms
          AND prev.query_text_private=q.query_text_private
        JOIN signal_connector_connections old ON old.query_id=prev.id AND old.workspace_id=w.id AND old.active
          AND old.account_id=c.account_id AND old.project_ref=c.project_ref AND old.binding_id=c.binding_id
          AND old.rights_hash=c.rights_hash AND old.filters=c.filters AND old.revision=c.revision
          AND old.source_revision_id IS NOT DISTINCT FROM c.source_revision_id
      ) SELECT array_agg(id) ids FROM chain
    ) lineage
    LEFT JOIN signal_ingestion_changes grant_row ON grant_row.id=c.daily_grant AND grant_row.workspace_id=w.id AND grant_row.enabled
    JOIN signal_connector_accounts a ON a.id=c.account_id AND a.provider=q.provider_key AND a.active
    JOIN signal_provenance_policy_bindings b ON b.id=c.binding_id AND b.definition_hash=c.rights_hash
      AND b.workspace_id=w.id AND b.data_source_id=d.id AND b.import_batch_id IS NULL
    JOIN signal_quality_policies g ON g.id=b.quality_policy_id AND g.workspace_id=w.id
    JOIN signal_retention_policies t ON t.id=b.retention_policy_id AND t.workspace_id=w.id
    JOIN signal_licensing_policies l ON l.id=b.licensing_policy_id AND l.workspace_id=w.id
    WHERE w.id=$1 AND q.id=$2 ${superseded?"AND c.id=$4 AND a.provider='monid'":""} AND w.status='active' AND c.coverage_verified AND c.expires_at>now()
      AND COALESCE(review.decision,'approved')='approved'
      AND q.default_period_start IS NOT NULL AND q.default_period_end IS NOT NULL
      AND p.brand_os_digest=(SELECT metadata->>'snapshot_hash' FROM brand_os_profiles
        WHERE brand_id=w.brand_id AND organization_id=w.organization_id AND status='active' ORDER BY version DESC LIMIT 1)
      AND a.cycle_start<=now() AND a.cycle_end>now()
      AND b.status='active' AND g.status='active' AND t.status='active' AND l.status='active'
      AND greatest(b.effective_from,g.effective_from,t.effective_from,l.effective_from)<=now()
      AND least(c.expires_at,b.effective_to,t.retain_until,t.effective_to,l.effective_to,g.effective_to)>now()
    `+(write?" FOR UPDATE OF a FOR SHARE OF c,p,s,q,d,b,g,t,l":""),[s.workspace,query,mode,
      ...(superseded?[finishing.connection_id]:[])])).rows[0];
  requireFact(a);
  if(automatic && a.daily_grant && a.bound) requireFact(a.source_revision_id);
  if(automatic && a.daily_grant && a.brief) {
    if(a.bound || brief)requireFact(brief?.id===a.brief);
    if(brief){
      let settings;
      try {settings=briefCollection(brief.answers).comments;} catch {throw new ConnectorUnavailable()}
      const filters={...a.filters};
      delete filters.comments;
      if(typeof settings==="object" && (a.provider!=="monid" || catalog[a.project as Network]?.comments))
        filters.comments={topPosts:settings.top_posts,perPost:settings.comments_per_post};
      a.filters=filters;
    }
  }
  if(automatic && a.daily_grant) {
    // This grants no manual processing rights to the insights manager.
    requireFact((await db.query(`SELECT 1 FROM signal_ingestion_changes g JOIN users u ON u.id=g.actor_id
      JOIN users requester ON requester.id=$3 AND requester.status='active' AND requester.user_type='noisia_internal'
        AND requester.primary_role IN ('noisia_admin','admin','founder','insights_manager')
        AND (requester.organization_id IS NULL OR requester.organization_id=g.organization_id)
      WHERE g.id=$1 AND g.workspace_id=$2 AND g.enabled
        AND u.status='active' AND u.user_type='noisia_internal'
        AND u.primary_role IN ('noisia_admin','admin','founder','insights_manager')
        AND (u.organization_id IS NULL OR u.organization_id=g.organization_id)
        AND EXISTS(SELECT 1 FROM signal_workspaces w JOIN brands b ON b.id=w.brand_id AND b.organization_id=w.organization_id
          JOIN organizations o ON o.id=w.organization_id WHERE w.id=g.workspace_id AND w.brand_id=g.brand_id
          AND w.organization_id=g.organization_id AND o.status='active')`,[a.daily_grant,s.workspace,s.actor])).rowCount);
  } else requireFact(!write || canRequest);
  if(superseded){
    a.source_revision_id=finishing.source_revision_id;
    a.superseded=true;
  }
  return a;
}
// JSONB may reorder keys. Seal an ordered projection of every execution parameter.
function sourceSeal(a:Authority,revision:string,t:SourceStep){
  return connectorDigest([seal(a),revision,t.network,t.version,t.term,t.backup,t.from,t.until,
    t.comments?.topPosts,t.comments?.perPost,t.language,t.probe,t.reason,...(t.dailyGrant?[t.dailyGrant]:[])]);
}
function stillAuthorized(r:Run,a:Authority) {
  if(r.reason==="authority_changed") return false;
  if(r.source_step) return !!r.source_revision_id && r.source_revision_id===a.source_revision_id
    && (r.renewed_authority_hash??r.authority_hash)===sourceSeal(a,r.source_revision_id,r.source_step)
    && +r.from_at===Date.parse(r.source_step.from) && +r.until_at===Date.parse(r.source_step.until);
  return (!r.daily_plan || r.daily_plan.revision===a.source_revision_id) && seal(a,r.daily_plan) === r.authority_hash && (!r.automatic ||
    ((!r.daily_grant || r.daily_grant===a.daily_grant) && a.auto_actor === r.actor_id && a.auto_until !== null && +a.auto_until > Date.now()));
}

// requestKey hashes the normalized provider body, including its actual
// date filter. Local date windows are always reapplied on replay.
function pageKey(a:Authority,input:ConnectorInput,request:string){
  return connectorDigest([a.workspace,a.brand,a.account,a.rights,a.project,a.format,a.syntax,input.query,input.backup,request]);
}
// Use only results from this approval. The order belongs to a new run,
// never to the saved query or to a cursor already being consumed.
export async function tikTokTerms(db:PoolClient,workspace:string,revision:string,language:string,terms:string[]) {
  if(terms.length<2)return terms;
  const history=await db.query<{term:string;received:number;matches:number}>(`
    SELECT coalesce(r.source_step->>'term',r.daily_plan->'terms'->>(e.key::int)) term,
      (e.value->>'received')::int received,(e.value->>'matches')::int matches
    FROM signal_connector_runs r
    JOIN signal_connector_connections c ON c.workspace_id=r.workspace_id AND c.id=r.connection_id
    CROSS JOIN LATERAL jsonb_each(r.term_counts) e
    WHERE r.workspace_id=$1 AND c.project_ref='tiktok' AND r.status IN ('accepted','partial')
      AND (r.source_revision_id=$2 OR r.daily_plan->>'revision'=$2::uuid::text)
      AND (r.source_expiry IS NULL OR r.source_expiry>now()) AND e.value->>'language'=$3
      AND (e.value->>'received')::int>0`,[workspace,revision,language]);
  return prioritizeTikTok(terms,history.rows);
}

// Snapshot adopted terms once. Later trials cannot change a paid run mid-page.
async function dailySource(db:PoolClient,a:Authority):Promise<DailyPlan> {
  const plan=(await db.query<{state:SourcePlan}>(`SELECT state FROM signal_source_plans p
    WHERE workspace_id=$1 AND revision_id=$2 AND state->'targets'->$3::text->>'query'=$4::text
      AND jsonb_array_length(state->'windows')>0
      -- This is a scheduling frontier, not proof of complete coverage.
      -- A separate recovery lane owns gaps in already attempted windows.
      AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(state->'windows') w
        WHERE NOT EXISTS (SELECT 1 FROM signal_connector_runs h
          WHERE h.workspace_id=p.workspace_id AND h.source_revision_id=p.revision_id
          AND h.connection_id=ANY($5::uuid[]) AND h.repair_of IS NULL
          AND (h.status IN ('accepted','empty') OR (h.status='partial' AND h.reason IN ('incomplete','service_gap','format_fault')))
          AND h.from_at=(w->>'from')::timestamptz AND h.until_at=(w->>'until')::timestamptz))`,
    [a.workspace,a.source_revision_id,a.project,a.query_id,a.lineage])).rows[0]?.state;
  const channel=plan?.channels.find(c=>c.network===a.project);
  requireFact(a.source_revision_id && plan && channel && latest(channel)?.terms.length);
  const {terms:adopted,backup}=latest(channel);
  const terms=a.project==="tiktok"?await tikTokTerms(db,a.workspace,a.source_revision_id,plan.language,adopted):adopted;
  return {revision:a.source_revision_id,version:channel.versions.length,terms,backup,language:plan.language};
}
function seal(a:Authority,daily?:DailyPlan|null) {
  const base=connectorDigest([a.workspace,a.connection,a.account,a.query_id,a.definition,a.format,a.syntax,
    a.project,a.filters,a.rights,a.revision,a.enterprise,a.tariff,a.price,a.tranche,a.expiry]);
  return daily?connectorDigest([base,daily.revision,daily.version,daily.terms,daily.backup,daily.language]):base;
}
function windowFor(a:Authority,mode:Mode,time:number) {
  const limited=!a.enterprise && a.provider!=="monid";
  if(mode==="backfill" && limited) return null;
  const window=connectorWindow(+a.start,+a.end,time,limited?7:null,a.previous?+a.previous:undefined);
  if (!window) return null;
  return {...window,partial:window.partial || a.provider==="rapidapi" || a.provider==="monid"};
}
function dailyWindow(a:Authority,at:number) {
  const end=at-600_000;
  const history=a.history && (!a.previous || a.history>=a.previous) ? +a.history : null;
  if((history ?? (a.previous && +a.previous) ?? 0)>=end)return null;
  // Keep the late-publication overlap on ordinary days. After an outage
  // process the oldest uncovered week first and advance only after success.
  const recent=end-48*3_600_000;
  // The ten-minute provider delay applies to the end only. Do not add
  // ten minutes of overlap to the last week of a catch-up chain.
  const restart=a.previous && (+a.previous<=at-2*86400000 || (a.interrupted && a.interrupted>=a.previous));
  const from=Math.max(+a.start,history ?? (a.previous?(restart?+a.previous:Math.min(+a.previous,recent)):recent));
  if(from>=end)return null;
  const until=Math.min(end,from+7*86400000);
  return {from:new Date(from).toISOString(),until:new Date(until).toISOString(),
    partial:false,overlap:!!a.previous && +a.previous>from};
}
function estimate(a:Authority,mode:Mode,at:number,paused?:Run,automatic=false) {
  if(paused?.status==="partial" && !repairInput(paused)) return null;
  if(paused?.status==="failed" && ["provider_exhausted","format_fault","closed"].includes(paused.reason??""))return null;
  const period=paused?{from:paused.from_at.toISOString(),until:paused.until_at.toISOString(),partial:paused.partial,overlap:!!a.previous && paused.from_at<a.previous}:automatic && a.daily_grant && mode==="incremental"?dailyWindow(a,at):windowFor(a,mode,at);
  if (!period) return null;
  const replay=paused?.reason==="import_failed";
  return {...period,resume:paused?.id,pageMicroUsd:replay?"0":a.price,ceilingMicroUsd:replay?"0":a.tranche,mode,
    quote:connectorDigest([seal(a),mode,period,paused?.id,paused?.tranche,at])};
}
const clock=()=>Math.floor(Date.now()/60_000)*60_000;
export async function connectorStatus(pool:Pick<Pool,"connect"|"query">,s:Scope) {
  return transaction(pool,async db=>{
    await permitted(db,s,false);
    const targets=(await db.query<{id:string;slot_key:string;label:string;query:string;format:string;version:number;coverage:boolean|null;
      status:string|null;run:string|null;mode:Mode;page:number;delivered:string;spent:string;partial:boolean;records:number|null;duplicates:number|null}>(`
      SELECT q.id,s.slot_key,s.label,q.query_text_private query,q.query_version version,q.provider_schema_version format,
        c.coverage_verified coverage,last_run.status,last_run.id run,last_run.mode,last_run.page,last_run.partial,
        imp.record_count records,imp.duplicate_count duplicates,
        (SELECT sum(rc.deliveries) FROM signal_connector_attempts atp JOIN signal_connector_receipts rc ON rc.attempt_id=atp.id WHERE atp.run_id=last_run.id) delivered,
        (SELECT sum(rc.micro_usd) FROM signal_connector_attempts atp JOIN signal_connector_receipts rc ON rc.attempt_id=atp.id WHERE atp.run_id=last_run.id) spent
      `+targetSql+`
      LEFT JOIN signal_connector_connections c ON c.query_id=q.id AND c.workspace_id=w.id AND c.active
      LEFT JOIN LATERAL (SELECT * FROM signal_connector_runs r WHERE r.workspace_id=w.id AND r.query_id=q.id
        ORDER BY (r.status NOT IN ('failed','accepted','empty','partial')) DESC,r.created_at DESC LIMIT 1) last_run ON true
      LEFT JOIN import_batches imp ON imp.workspace_id=w.id AND imp.connector_run_id=last_run.id
      WHERE w.id=$1 AND COALESCE(review.decision,'approved')='approved' ORDER BY s.position,q.id`,[s.workspace])).rows;
    const slots=[];
    for(const t of targets) {
      let quote=null;
      if(t.coverage && process.env.NOISIA_CONNECTOR_TRAFFIC_ENABLED==="true" && ["sentione-listen-v2","monid-v1"].includes(t.format)) {
        try {
          const prior=t.run && ["paused_budget","failed","partial"].includes(t.status??"")
            ?(await db.query<Run>("SELECT * FROM signal_connector_runs WHERE id=$1 AND workspace_id=$2",[t.run,s.workspace])).rows[0]:undefined;
          const a=await authority(db,s,t.id,t.mode??"incremental",true,!!prior?.daily_grant && prior.automatic);
          if(prior && !prior.source_step && stillAuthorized(prior,a))
            quote=estimate(a,prior.mode,clock(),prior);
          else if(!t.status || ["accepted","empty","failed","partial"].includes(t.status))
            quote=estimate(a,t.mode??"incremental",clock());
        } catch(e) {if(!(e instanceof ConnectorUnavailable)) throw e;}
      }
      slots.push({...t,status:t.status??(quote?"ready":"upload"),quote,count:null});
    }
    return {slots,brandVolume:null};
  });
}

export async function connectorCommand(pool:Pick<Pool,"connect"|"query">,s:Scope,cmd:Command,automatic=false) {
  return transaction(pool,db=>commandInTransaction(db,s,cmd,automatic));
}

// Use this predicate both when listing work and under the account lock.
// Only a successful, still-stale window can skip the normal cooldown.
const dailyCooldown=`r.daily_grant IS NOT NULL AND r.commanded_at>now()-interval '1 day'
  AND r.reason IS DISTINCT FROM 'authority_changed'
  AND (r.status NOT IN ('accepted','empty') OR r.until_at>=now()-interval '2 days')`;

async function commandInTransaction(db:PoolClient,s:Scope,cmd:Command,automatic:boolean,expectedGrant?:string|null) {
    // Only a saved automatic run may select daily authority on a manual
    // Continue. The request never supplies the filters or the grant.
    const continuing=!!cmd.resume && !!(await db.query(
      `SELECT 1 FROM signal_connector_runs WHERE workspace_id=$1 AND id=$2 AND query_id=$3
        AND mode=$4 AND automatic AND daily_grant IS NOT NULL`,[s.workspace,cmd.resume,cmd.query,cmd.mode])).rowCount;
    const a=await authority(db,s,cmd.query,cmd.mode,true,automatic || continuing);
    if(!await businessFeature(db,"connectors",a.organization))throw new ConnectorUnavailable();
    if(expectedGrant!==undefined) requireFact(a.daily_grant===expectedGrant);
    if(automatic) requireFact(a.auto_actor===s.actor && a.auto_until && +a.auto_until>Date.now());
    const hash=connectorDigest([cmd.query,cmd.mode,cmd.quote,cmd.resume]);
    const prior=(await db.query("SELECT request_hash,run_id FROM signal_connector_commands WHERE workspace_id=$1 AND actor_id=$2 AND command_key=$3",
      [s.workspace,s.actor,cmd.key])).rows[0];
    if(prior) {requireFact(hash===prior.request_hash);return prior.run_id as string;}
    if(automatic && a.daily_grant && !cmd.resume) {
      // A second worker can have read the same due list before the account
      // lock. Use a fresh statement under that lock, even after a quick failure.
      const last=Math.max(Number(a.previous),Number(a.history));
      const catchingUp=last>0 && last<Date.now()-2*86400000;
      if(catchingUp) await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",["daily:"+a.brand]);
      const recent=await db.query(`SELECT 1 FROM signal_connector_runs r
        WHERE r.workspace_id=$1 AND r.repair_of IS NULL AND ((r.connection_id=ANY($2::uuid[]) AND (r.status NOT IN ('accepted','empty','partial','failed')
          OR (${dailyCooldown}))) OR ($3 AND r.daily_grant IS NOT NULL AND r.status IN ('queued','sending','waiting','importing')))
        LIMIT 1`,[s.workspace,a.lineage,catchingUp]);
      requireFact(!recent.rowCount);
    }
    const paused=cmd.resume?(await db.query<Run>(`SELECT * FROM signal_connector_runs WHERE workspace_id=$1 AND query_id=$2
      AND id=$3 AND mode=$4 AND NOT EXISTS (
        SELECT 1 FROM signal_connector_runs newer WHERE newer.workspace_id=$1 AND newer.query_id=$2
          AND newer.mode=$4 AND newer.created_at>signal_connector_runs.created_at)
      AND status IN ('paused_budget','failed','partial') AND connection_id=$5 FOR UPDATE`,
    [s.workspace,cmd.query,cmd.resume,cmd.mode,a.connection])).rows[0]:undefined;
    requireFact(!cmd.resume || (paused && !paused.source_step && (paused.status!=="partial" || repairInput(paused)) && stillAuthorized(paused,a)));
    const now=clock();
    const match=[now,now-60_000,now-120_000].map(at=>({at,offer:estimate(a,cmd.mode,at,paused,automatic)}))
      .find(item=>item.offer?.quote===cmd.quote);
    requireFact(match?.offer);
    const {offer,at}=match;
    // A replacement can have the exact same grant and minute as a retired pause.
    // Fence it with that run, so even a return to a previous tariff cannot revive it.
    const retired=automatic && a.daily_grant && a.interrupted ? (await db.query<{id:string}>(`
      SELECT id FROM signal_connector_runs WHERE workspace_id=$1 AND connection_id=$2 AND query_id=$3
        AND daily_grant=$4 AND status='failed' AND reason='authority_changed'
        AND from_at=$5 AND until_at=$6 ORDER BY created_at DESC,id DESC LIMIT 1`,
      [a.workspace,a.connection,a.query_id,a.daily_grant,offer.from,offer.until])).rows[0] : undefined;
    const business=connectorDigest([a.workspace,a.query_id,a.connection,cmd.mode,a.filters,a.zone,offer.from,offer.until,
      ...(automatic && a.daily_grant?[a.daily_grant,a.source_revision_id]:[]),...(retired?[retired.id]:[])]);
    let id=paused?.id;
    if(paused?.status==="partial"){
      id=await createRepair(db,paused,a,true);
      requireFact(id);
    } else if(paused?.reason==="import_failed") {
      // Failed imports are immutable. Reuse sealed storage under the CSV
      // recovery constraints. The connector run must be present at INSERT.
      const prior=(await db.query(`SELECT id,storage_content_hash FROM import_batches
        WHERE workspace_id=$1 AND connector_run_id=$2 AND status='failed' FOR UPDATE`,[s.workspace,id])).rows[0];
      requireFact(prior);
      const digest=connectorDigest([paused.business_key,"recover",prior.id]);
      id=(await db.query(`INSERT INTO signal_connector_runs(workspace_id,connection_id,query_id,actor_id,
          business_key,authority_hash,mode,from_at,until_at,partial,ceiling,automatic,status,page)
        SELECT workspace_id,connection_id,query_id,$3,$2,authority_hash,mode,from_at,until_at,partial,
          0,false,'importing',page FROM signal_connector_runs WHERE id=$1 RETURNING id`,[id,digest,s.actor])).rows[0].id;
      const recovered=(await db.query(`INSERT INTO import_batches(
          workspace_id,data_source_id,entity_label,source_system,source_file_name,ingestion_phase,
          storage_bucket,storage_object_key,upload_protocol,expected_file_size_bytes,storage_part_count,
          storage_part_size_bytes,storage_content_hash,storage_source_import_batch_id,supersedes_import_batch_id,
          product_idempotency_key,product_request_digest,imported_by_user_id,status,
          acquisition_contract_version,acquisition_plan_id,acquisition_slot_id,acquisition_query_version_id,
          capture_period_start,capture_period_end,capture_timezone,acquisition_plan_digest,acquisition_slot_digest,
          acquisition_query_digest,acquisition_brand_os_digest,acquisition_identity_catalog_digest,provider_schema_version,
          provider_observation_projection_state,provider_observation_count,acquisition_sealed_at,
          acquisition_query_evidence_class,acquisition_query_evidence_actor_user_id,acquisition_query_evidence_attested_at,
          provider_execution_reference_hash,provider_execution_adapter_key,provider_execution_verified_at,
          acquisition_import_seal_digest,content_revision_mode,connector_run_id)
        SELECT workspace_id,data_source_id,entity_label,source_system,source_file_name,'queued',
          storage_bucket,storage_object_key,upload_protocol,expected_file_size_bytes,storage_part_count,
          storage_part_size_bytes,storage_content_hash,id,id,$2,$2,$3,'queued',
          acquisition_contract_version,acquisition_plan_id,acquisition_slot_id,acquisition_query_version_id,
          capture_period_start,capture_period_end,capture_timezone,acquisition_plan_digest,acquisition_slot_digest,
          acquisition_query_digest,acquisition_brand_os_digest,acquisition_identity_catalog_digest,provider_schema_version,
          'pending',0,acquisition_sealed_at,acquisition_query_evidence_class,acquisition_query_evidence_actor_user_id,
          acquisition_query_evidence_attested_at,provider_execution_reference_hash,provider_execution_adapter_key,
          provider_execution_verified_at,acquisition_import_seal_digest,content_revision_mode,$4
        FROM import_batches WHERE id=$1 AND status='failed' RETURNING id`,
        [prior.id,"sha256:"+digest,s.actor,id])).rows[0];
      requireFact(recovered);
      await db.query(`INSERT INTO signal_workspace_import_events(
        workspace_id,import_batch_id,event_type,actor_user_id,detail)
        VALUES($1,$2,'retry-created',$3,jsonb_build_object('storage_reused',true,'supersedes_import_batch_id',$4::uuid))`,
        [s.workspace,recovered.id,s.actor,prior.id]);
      await db.query("SELECT * FROM enqueue_signal_workspace_import_v1($1::uuid,$2::uuid)",[recovered.id,s.actor]);
    } else if(paused) {
      await db.query(`UPDATE signal_connector_runs SET status='queued',tranche=tranche+1,ceiling=ceiling+$2::bigint,
        actor_id=$3,automatic=$4,commanded_at=now(),due_at=now(),failures=0,reason=NULL,lease=NULL,lease_until=NULL,
        generation=generation+1 WHERE id=$1`,[id,a.tranche,continuing?paused.actor_id:s.actor,automatic || continuing]);
    } else {
      const daily=automatic && a.daily_grant && a.bound?await dailySource(db,a):null;
      requireFact(a.provider==="monid" || a.enterprise || Date.parse(offer.from)>=at-7*86_400_000);
      id=(await db.query(`INSERT INTO signal_connector_runs(workspace_id,connection_id,query_id,actor_id,business_key,
          authority_hash,mode,from_at,until_at,partial,ceiling,automatic,quoted_at,daily_grant,daily_plan)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
        ON CONFLICT(business_key) DO UPDATE SET business_key=excluded.business_key RETURNING id`,
      [s.workspace,a.connection,cmd.query,s.actor,business,seal(a,daily),cmd.mode,offer.from,offer.until,offer.partial,a.tranche,automatic,new Date(at),automatic?a.daily_grant:null,daily])).rows[0].id;
    }
    await db.query("INSERT INTO signal_connector_commands(workspace_id,actor_id,command_key,request_hash,run_id) VALUES($1,$2,$3,$4,$5)",
      [s.workspace,s.actor,cmd.key,hash,id]);
    return id;
}

// Called after approval commits. The caller cannot choose a project, price or credential.
// Only a pre-authorized, reviewed query may buy a first tranche.
export async function startApprovedConnector(db:PoolClient,s:Scope,slot:string) {
  if(process.env.NOISIA_CONNECTORS_ENABLED!=="true" || process.env.NOISIA_CONNECTOR_TRAFFIC_ENABLED!=="true") return false;
  const candidates=await db.query<{id:string}>(`SELECT q.id `+targetSql+`
    JOIN signal_connector_connections c ON c.workspace_id=w.id AND c.query_id=q.id
    WHERE w.id=$1 AND s.slot_key=$2 AND c.auto_actor=$3 AND c.auto_until>now() AND c.active AND c.daily_grant IS NULL
      AND c.coverage_verified AND q.provider_schema_version IN ('sentione-listen-v2','monid-v1')
      AND COALESCE(review.decision,'approved')='approved'
      AND NOT EXISTS(SELECT 1 FROM signal_connector_runs r WHERE r.query_id=q.id)
    ORDER BY q.query_version DESC,q.id`,[s.workspace,slot,s.actor]);
  for(const q of candidates.rows){
    try {
      const a=await authority(db,s,q.id,"incremental",true);
      const offer=estimate(a,"incremental",clock());
      if(!offer) continue;
      await commandInTransaction(db,s,{query:q.id,mode:"incremental",quote:offer.quote,key:randomUUID()},true);
      return true;
    }catch(error){if(!(error instanceof ConnectorUnavailable)) throw error;}
  }
  return false;
}

export type ConnectorJob={id:string;generation:string;account:string};
const recoveryLimit = 7;
export async function dueConnectors(pool:Pick<Pool,"connect"|"query">) {
  // Roll only expired subscriptions. Serialize with reservations on each
  // account, preserve the configured UTC boundary and skip idle months.
  await pool.query(`WITH expired AS (
    SELECT id,cycle_end AT TIME ZONE 'UTC' boundary FROM signal_connector_accounts
    WHERE active AND cycle_end<=now() FOR UPDATE SKIP LOCKED
  ), periods AS (
    SELECT id,boundary,
      (extract(year FROM age(now() AT TIME ZONE 'UTC',boundary))*12+
       extract(month FROM age(now() AT TIME ZONE 'UTC',boundary)))::int n FROM expired
  ), current_cycle AS (
    SELECT id,boundary,n+CASE WHEN boundary+(n+1)*interval '1 month'<=now() AT TIME ZONE 'UTC'
      THEN 1 ELSE 0 END k FROM periods
  ) UPDATE signal_connector_accounts a SET cycle_start=(boundary+k*interval '1 month') AT TIME ZONE 'UTC',
    cycle_end=(boundary+(k+1)*interval '1 month') AT TIME ZONE 'UTC' FROM current_cycle c WHERE a.id=c.id`);
  // A crash after the provider acknowledgement must only resume the free read.
  await pool.query(`UPDATE signal_connector_runs SET
      status=CASE WHEN reason='recover' AND failures+1>=${recoveryLimit} THEN 'reconciliation_required' ELSE 'waiting' END,
      failures=CASE WHEN reason='recover' THEN failures+1 ELSE 0 END,
      reason=CASE WHEN reason='recover' AND failures+1>=${recoveryLimit} THEN 'settlement_failed' ELSE 'recover' END,
      due_at=now()+CASE WHEN reason='recover' THEN interval '20 seconds'*power(2,least(6,failures+1)) ELSE interval '0' END,
      generation=generation+1,lease_until=NULL
    WHERE status='sending' AND lease_until<now() AND recovery_cursor IS NOT NULL`);
  // Old runs stopped after five unsuccessful reads. Reclaim only the same
  // checkpoint and unsettled lease. reserveConnector rechecks the live rights.
  await pool.query(`UPDATE signal_connector_runs r SET status='waiting',lease_until=NULL,
      generation=r.generation+1,due_at=now()+interval '20 seconds'*power(2,least(6,r.failures))
    FROM signal_connector_attempts a JOIN signal_connector_accounts account ON account.id=a.account_id
    WHERE r.status='reconciliation_required' AND r.reason='recover' AND account.provider='monid'
      AND a.id=r.lease AND a.workspace_id=r.workspace_id AND a.run_id=r.id AND a.page=r.page
      AND r.recovery_cursor IS NOT NULL AND NOT EXISTS (SELECT FROM signal_connector_receipts WHERE attempt_id=a.id)`);
  // Without a provider acknowledgement never transfer the purchase to another sender.
  await pool.query(`UPDATE signal_connector_runs SET status='reconciliation_required',reason='lost_receipt'
    WHERE status='sending' AND lease_until<now() AND recovery_cursor IS NULL`);
  await sealLostReceipts(pool);
  // An unknown response consumes the full reservation. Free the lane,
  // but never infer a zero charge or replay an ambiguous send on this tick.
  await pool.query(`INSERT INTO signal_connector_receipts(attempt_id,outcome,requests,deliveries,bytes,micro_usd)
    SELECT a.id,'reserved_maximum',a.requests,a.deliveries,a.bytes,a.micro_usd FROM signal_connector_attempts a
    JOIN signal_connector_runs r ON r.id=a.run_id
    JOIN signal_connector_accounts account ON account.id=a.account_id
    WHERE account.provider<>'monid' AND NOT EXISTS (SELECT 1 FROM signal_connector_receipts rc WHERE rc.attempt_id=a.id)
      AND (r.status<>'sending' OR r.lease IS DISTINCT FROM a.id OR r.lease_until<now())
    ON CONFLICT DO NOTHING`);
  await pool.query(`UPDATE signal_connector_runs SET status='failed',lease=NULL,lease_until=NULL,
    generation=generation+1 WHERE status='reconciliation_required'
    AND NOT EXISTS (SELECT 1 FROM signal_connector_connections c JOIN signal_connector_accounts a ON a.id=c.account_id
      WHERE c.id=signal_connector_runs.connection_id AND a.provider='monid')`);
  await pool.query(`UPDATE signal_connector_runs r SET status='waiting',reason='service',due_at=now(),generation=generation+1
    WHERE r.status='reconciliation_required' AND r.reason='service' AND r.recovery_cursor IS NULL
      AND EXISTS (SELECT FROM signal_connector_receipts rc WHERE rc.attempt_id=r.lease AND rc.outcome='service' AND rc.micro_usd=0)`);
  await pool.query(`UPDATE signal_connector_runs r SET status=CASE WHEN b.status='failed' THEN 'failed'
      WHEN r.reason IN ('incomplete','service_gap','format_fault') THEN 'partial' ELSE 'accepted' END,
    term_counts=CASE WHEN b.status='completed' AND r.daily_plan IS NOT NULL AND r.term_counts<>'{}' THEN (
      SELECT jsonb_object_agg(e.key,e.value || jsonb_build_object(
        'fresh',coalesce(m.fresh,0),'duplicates',(e.value->>'received')::int-coalesce(m.saved,0)))
      FROM jsonb_each(r.term_counts) e LEFT JOIN (
        SELECT raw_metadata#>>'{row,capture term}' idx,count(*) saved,
          count(*) FILTER(WHERE inclusion_status='included') fresh FROM mentions
        WHERE workspace_id=r.workspace_id AND source_file_id=b.id GROUP BY 1
      ) m ON m.idx=e.key
    ) ELSE r.term_counts END,
    source_input_revision=CASE WHEN b.status='completed' AND r.source_revision_id IS NOT NULL THEN
      (SELECT input_revision FROM signal_corpus_preparation_input_state i WHERE i.workspace_id=r.workspace_id) END,
    reason=CASE WHEN b.status='failed' THEN 'import_failed' WHEN r.reason IN ('incomplete','service_gap','format_fault') THEN r.reason END
    FROM import_batches b WHERE b.connector_run_id=r.id AND b.workspace_id=r.workspace_id AND r.status='importing'
    AND b.status IN ('completed','failed')`);
  await pool.query(`UPDATE signal_connector_runs r SET recovery_cursor=NULL,
      status=CASE WHEN r.status IN ('queued','waiting','reconciliation_required') THEN 'failed' ELSE r.status END,
      reason=CASE WHEN r.status IN ('queued','waiting','reconciliation_required') THEN 'scope' ELSE r.reason END
    FROM signal_connector_connections c JOIN signal_provenance_policy_bindings b ON b.id=c.binding_id
      JOIN signal_retention_policies t ON t.id=b.retention_policy_id
    WHERE r.connection_id=c.id AND r.workspace_id=c.workspace_id AND r.recovery_cursor IS NOT NULL
      AND least(c.expires_at,b.effective_to,t.retain_until,t.effective_to)<=now()`);
  await pool.query("UPDATE signal_connector_runs SET source_summary=NULL WHERE source_expiry<=now() AND source_summary IS NOT NULL");
  await pool.query("UPDATE signal_connector_pages SET body=NULL,source_archive=NULL WHERE expires_at<now() AND body IS NOT NULL");
  return (await pool.query<ConnectorJob>(`WITH due AS (
      SELECT r.id,c.account_id FROM signal_connector_runs r JOIN signal_connector_connections c ON c.id=r.connection_id
      WHERE r.status IN ('queued','waiting') AND r.due_at<=now() ORDER BY r.due_at LIMIT 30 FOR UPDATE OF r SKIP LOCKED
    ) UPDATE signal_connector_runs r SET due_at=now()+interval '90 seconds',generation=generation+1 FROM due
    WHERE r.id=due.id RETURNING r.id,r.generation,due.account_id account`)).rows;
}
// Old daily pauses can lose their seal without a change of grant or brief.
async function retireDailyPauses(pool:Pick<Pool,"connect"|"query">) {
  const paused=await pool.query<Scope & {id:string;query:string;brand:string}>(`
    SELECT r.id,r.actor_id actor,r.workspace_id workspace,r.query_id query,c.brand_id brand
      FROM signal_connector_runs r JOIN signal_connector_connections c
        ON c.workspace_id=r.workspace_id AND c.id=r.connection_id
      WHERE r.status='paused_budget' AND r.automatic AND r.daily_grant IS NOT NULL`);
  for(const s of paused.rows){
    try {
      await transaction(pool,async db=>{
        // Same lock order as Continue. A transient SQL error rolls back and leaves the pause intact.
        let current:Authority|undefined;
        try {current=await authority(db,s,s.query,"incremental",true,true);}
        catch(error){if(!(error instanceof ConnectorUnavailable))throw error;}
        const run=(await db.query<Run>(`SELECT * FROM signal_connector_runs
          WHERE workspace_id=$1 AND id=$2 AND status='paused_budget' AND automatic AND daily_grant IS NOT NULL
          FOR UPDATE SKIP LOCKED`,[s.workspace,s.id])).rows[0];
        if(!run || (current && stillAuthorized(run,current)))return;
        await db.query(`UPDATE signal_connector_runs SET status='failed',reason='authority_changed',
          lease=NULL,lease_until=NULL WHERE id=$1 AND workspace_id=$2`,[run.id,s.workspace]);
      });
    } catch(error){
      console.warn("connector_pause_check_failed",{brand:s.brand,code:ingestionErrorCode(error)});
    }
  }
}

// A receipt without a checkpoint is ambiguous. Close the reservation at its
// maximum and seal only persisted pages. The missing call is never reissued.
async function sealLostReceipts(pool:Pick<Pool,"connect"|"query">){
  const lost=await pool.query<{id:string}>(`SELECT r.id FROM signal_connector_runs r
    JOIN signal_connector_connections c ON c.id=r.connection_id AND c.workspace_id=r.workspace_id
    JOIN signal_connector_accounts a ON a.id=c.account_id AND a.provider='monid'
    WHERE r.status='reconciliation_required' AND r.reason='lost_receipt' AND r.recovery_cursor IS NULL
      AND r.page>0 ORDER BY r.due_at LIMIT 30`);
  for(const item of lost.rows){
    try {
      await transaction(pool,async db=>{
        const r=(await db.query<Run>(`SELECT * FROM signal_connector_runs WHERE id=$1 AND status='reconciliation_required'
          AND reason='lost_receipt' AND recovery_cursor IS NULL FOR UPDATE SKIP LOCKED`,[item.id])).rows[0];
        if(!r)return;
        const a=await authority(db,{workspace:r.workspace_id,actor:r.actor_id},r.query_id,r.mode,true,r.automatic,r.source_revision_id,r);
        requireFact(stillAuthorized(r,a) && a.provider==="monid" && a.format==="monid-v1");
        const receipt=await db.query(`INSERT INTO signal_connector_receipts(attempt_id,outcome,requests,deliveries,bytes,micro_usd)
          SELECT id,'reserved_maximum',requests,deliveries,bytes,micro_usd FROM signal_connector_attempts
          WHERE workspace_id=$1 AND run_id=$2 AND id=$3 AND account_id=$4 AND page=$5 ON CONFLICT DO NOTHING`,
          [r.workspace_id,r.id,r.lease,a.account,r.page]);
        requireFact(receipt.rowCount);
        await db.query(`UPDATE signal_connector_runs SET status='importing',reason='incomplete',lease=NULL,lease_until=NULL,
          generation=generation+1 WHERE id=$1`,[r.id]);
        await finishCapture(db,{...r,reason:"incomplete",page:r.page-1},a,"monid-run-v1");
      });
    }catch(error){
      if(!(error instanceof ConnectorUnavailable))console.warn("connector_lost_receipt_seal_failed",{code:ingestionErrorCode(error)});
    }
  }
}

// Only a successor of the retired Monid license may replace its seal. Rebuild
// the original hash with the old rights to prove that no other input changed.
async function recoverRenewals(pool:Pick<Pool,"connect"|"query">){
  const failed=await pool.query<{id:string}>(`SELECT r.id FROM signal_connector_runs r
    JOIN signal_connector_connections c ON c.workspace_id=r.workspace_id AND c.id=r.connection_id AND c.active
    WHERE r.status='failed' AND r.reason='scope' AND r.source_revision_id IS NOT NULL
      AND r.renewed_authority_hash IS NULL AND r.source_expiry>now() AND r.due_at<=now()
      AND NOT EXISTS(SELECT FROM signal_connector_runs other WHERE other.workspace_id=r.workspace_id
        AND other.query_id=r.query_id AND other.mode=r.mode AND other.id<>r.id AND
        (other.status NOT IN ('accepted','empty','failed','partial') OR
          (other.source_revision_id=r.source_revision_id AND other.source_step->>'term'=r.source_step->>'term'
            AND other.from_at=r.from_at AND other.until_at=r.until_at AND
            (other.status IN ('accepted','empty','partial') OR other.renewed_authority_hash IS NOT NULL))))
    ORDER BY r.due_at LIMIT 30`);
  for(const item of failed.rows) await transaction(pool,async db=>{
    const r=(await db.query<Run>(`UPDATE signal_connector_runs SET due_at=now()+interval '1 hour'
      WHERE id=$1 AND status='failed' AND reason='scope' AND renewed_authority_hash IS NULL AND due_at<=now() RETURNING *`,[item.id])).rows[0];
    if(!r?.source_revision_id || !r.source_step || r.actor_id!==sourceActor)return;
    let a:Authority;
    try{a=await authority(db,{workspace:r.workspace_id,actor:r.actor_id},r.query_id,r.mode,true,false,r.source_revision_id);}
    catch(error){if(error instanceof ConnectorUnavailable)return;throw error;}
    const step=r.source_step;
    if(a.provider!=="monid" || a.project!==step.network || r.connection_id!==a.connection ||
      a.source_revision_id!==r.source_revision_id || step.dailyGrant && step.dailyGrant!==a.daily_grant ||
      !await businessFeature(db,"connectors",a.organization))return;
    const prior=await db.query<{rights:string}>(`SELECT retired.definition_hash rights
      FROM signal_connector_connections c
      JOIN signal_provenance_policy_bindings live ON live.workspace_id=c.workspace_id AND live.id=c.binding_id
      JOIN signal_licensing_policies license ON license.workspace_id=c.workspace_id AND license.id=live.licensing_policy_id
      JOIN signal_provenance_policy_bindings retired ON retired.workspace_id=c.workspace_id AND retired.data_source_id=c.data_source_id
        AND retired.quality_policy_id=live.quality_policy_id AND retired.retention_policy_id=live.retention_policy_id
        AND retired.import_batch_id IS NULL AND retired.status='retired' AND retired.binding_version<live.binding_version
      JOIN signal_licensing_policies old ON old.id=retired.licensing_policy_id AND old.workspace_id=license.workspace_id
        AND old.policy_key=license.policy_key AND old.policy_version<license.policy_version AND old.status='retired'
      WHERE c.id=$1 AND c.workspace_id=$2 AND license.policy_key='monid-license'
        AND NOT EXISTS(SELECT FROM signal_licensing_policy_usages u WHERE u.licensing_policy_id=old.id AND u.decision='allowed'
          AND NOT EXISTS(SELECT FROM signal_licensing_policy_usages n WHERE n.licensing_policy_id=license.id
            AND n.usage_purpose=u.usage_purpose AND n.decision='allowed'))
        AND EXISTS(SELECT FROM signal_source_plans p,jsonb_array_elements(p.state->'channels') ch
          WHERE p.workspace_id=$2 AND p.revision_id=$3 AND NOT p.state?'cancelled' AND ch->>'network'=$4
          AND ((ch->'versions'->-1->'terms') ? $5 OR EXISTS(SELECT FROM jsonb_array_elements(ch->'pending') t WHERE t->>'term'=$5)))
        AND NOT EXISTS(SELECT FROM signal_connector_attempts att LEFT JOIN signal_connector_receipts rc ON rc.attempt_id=att.id
          WHERE att.run_id=$6 AND att.page=$7 AND (rc.micro_usd>0 OR
            (rc.attempt_id IS NULL AND ($8::uuid IS NULL OR att.id<>$8))))`,
      [a.connection,r.workspace_id,r.source_revision_id,step.network,step.term,r.id,r.page,r.recovery_cursor?r.lease:null]);
    if(!prior.rows.some(old=>stillAuthorized(r,{...a,rights:old.rights})))return;
    // Reclaim the same run, lease and pages. An acknowledged purchase resumes
    // via the original GET. A genuinely unsent cursor gets one new reservation.
    await db.query(`UPDATE signal_connector_runs r SET renewed_authority_hash=$2,status='queued',reason='renewed',
      generation=generation+1,due_at=now(),lease_until=NULL WHERE r.id=$1 AND NOT EXISTS(
        SELECT FROM signal_connector_runs other WHERE other.workspace_id=r.workspace_id AND other.query_id=r.query_id
        AND other.mode=r.mode AND other.id<>r.id AND (other.status NOT IN ('failed','accepted','empty','partial')
          OR (other.source_revision_id=r.source_revision_id AND other.source_step->>'term'=r.source_step->>'term'
            AND other.from_at=r.from_at AND other.until_at=r.until_at AND (other.renewed_authority_hash IS NOT NULL OR
              other.status IN ('accepted','empty','partial')))))`,[r.id,sourceSeal(a,r.source_revision_id,step)]);
  });
}

export async function scheduleConnectors(pool:Pick<Pool,"connect"|"query">) {
  await refreshIngestion(pool);
  await retireDailyPauses(pool);
  await recoverRenewals(pool);
  await scheduleRepairs(pool);
  const standing=(await pool.query<Scope & {brand:string;query:string;daily_grant:string|null}>(`
    SELECT c.workspace_id workspace,c.brand_id brand,c.daily_grant,coalesce(g.actor_id,c.auto_actor) actor,q.id query FROM signal_connector_connections c
    LEFT JOIN signal_ingestion_changes g ON g.id=c.daily_grant AND g.workspace_id=c.workspace_id AND g.enabled
    JOIN signal_acquisition_query_versions q ON q.id=c.query_id AND q.workspace_id=c.workspace_id AND q.status='current'
    WHERE c.active AND coalesce(c.daily_until,c.auto_until)>now() AND c.coverage_verified
      AND (g.id IS NOT NULL OR (c.auto_actor IS NOT NULL AND q.cadence IN ('weekly','monthly')))
      AND NOT EXISTS (SELECT 1 FROM signal_connector_runs r WHERE r.query_id=q.id AND (r.repair_of IS NULL OR c.daily_grant IS NULL) AND
        (r.status NOT IN ('accepted','empty','partial','failed')
          OR (c.daily_grant IS NOT NULL AND ${dailyCooldown})
          OR (c.daily_grant IS NULL AND r.commanded_at>now()-CASE
            WHEN q.cadence='weekly' THEN interval '7 days' ELSE interval '1 month' END)))
    ORDER BY c.id`)).rows;
  for(const s of standing) {
    try {
      // Pauses require an explicit Continue in Fuentes.
      const offer=await transaction(pool,async db=>{
        const a=await authority(db,s,s.query,"incremental",true,true);
        return estimate(a,"incremental",clock(),undefined,true);
      });
      if(offer) await transaction(pool,db=>commandInTransaction(db,s,{query:s.query,mode:"incremental",quote:offer.quote,key:randomUUID()},true,s.daily_grant));
    } catch(e) {
      if(!(e instanceof ConnectorUnavailable)) console.warn("connector_schedule_failed",{brand:s.brand,code:ingestionErrorCode(e)});
    }
  }
}
// Keep the work list private. Only the current adapter cursor crosses the
// provider boundary. Ordinary runs retain their existing encoding.
type Segment={term:number;cursor:string;retryable?:boolean};
type CaptureWork={current:string|null;pending:Segment[];gaps:Segment[];revisiting:boolean};
const workPrefix="monid-work-v1:";
function workOf(r:Run):CaptureWork {
  return r.cursor_private?.startsWith(workPrefix) ? JSON.parse(r.cursor_private.slice(workPrefix.length)) :
    {current:r.cursor_private,pending:[],gaps:[],revisiting:false};
}
function saveWork(work:CaptureWork,current:string|null) {
  return work.pending.length || work.gaps.length || work.revisiting ?
    workPrefix+JSON.stringify({...work,current}) : current;
}
function nextWork(r:Run,work:CaptureWork,next:string|null) {
  let term=r.daily_term,delay=0;
  if (!next && !work.revisiting && r.daily_plan && term+1<r.daily_plan.terms.length)
    return {more:true,cursor:saveWork(work,null),term:term+1,delay};
  if (!next && work.pending.length) {
    const deferred=work.pending.shift()!;
    term=deferred.term;
    next=deferred.cursor;
    work.revisiting=true;
    delay=120;
  }
  if(!next) work.revisiting=false;
  return {more:!!next,cursor:saveWork(work,next),term,delay};
}

export async function openConnectorGaps(db:PoolClient,workspace:string,revision:string){
  const result=await db.query<Run & {network:string;query:string}>(`SELECT r.cursor_private,r.reason,r.source_step,r.daily_term,
      r.daily_plan,r.from_at,r.until_at,c.project_ref network,q.query_text_private query
    FROM signal_connector_runs r JOIN signal_connector_connections c ON c.id=r.connection_id AND c.workspace_id=r.workspace_id
    JOIN signal_acquisition_query_versions q ON q.id=r.query_id AND q.workspace_id=r.workspace_id
    WHERE r.workspace_id=$1 AND (r.source_revision_id=$2 OR (c.source_revision_id=$2 AND r.daily_plan IS NOT NULL))
      AND r.repair_of IS NULL AND r.status='partial' AND r.reason IN ('incomplete','service_gap','format_fault')
      AND NOT EXISTS(SELECT FROM signal_connector_runs done WHERE done.repair_of=r.id AND done.status IN ('accepted','empty'))
    ORDER BY r.until_at DESC`,[workspace,revision]);
  return result.rows.flatMap(r=>{
    const work=workOf(r);
    const terms=new Set([...work.pending,...work.gaps].map(g=>g.term));
    if(!terms.size || r.reason!=="incomplete")terms.add(r.daily_term);
    return [...terms].map(i=>({network:r.network,term:r.source_step?.term??r.daily_plan?.terms[i]??r.query,
      from:r.from_at.toISOString(),until:r.until_at.toISOString()}));
  });
}

// A sealed batch owns its pages permanently. Only unresolved, uncharged
// cursors move to the continuation. Never run the whole window as a repair.
function repairInput(r:Run) {
  if(r.repair_of || r.status!=="partial") return null;
  const work=workOf(r);
  if(r.reason==="service_gap") return {cursor:r.cursor_private,term:r.daily_term};
  if(r.reason!=="incomplete")return null;
  const [first,...pending]=work.gaps.filter(g=>g.retryable===true);
  if(!first)return null;
  const gaps=work.gaps.filter(g=>!g.retryable);
  return {cursor:saveWork({current:null,revisiting:true,pending,gaps},first.cursor),term:first.term};
}

async function createRepair(db:PoolClient,r:Run,a:Authority,manual=false) {
  const part=repairInput(r);
  requireFact(part && a.provider==="monid" && stillAuthorized(r,a) && !a.superseded);
  if(r.source_step) {
    const current=await db.query(`SELECT FROM signal_source_plans p, jsonb_array_elements(p.state->'channels') ch
      WHERE p.workspace_id=$1 AND p.revision_id=$2 AND NOT p.state?'cancelled'
      AND ch->>'network'=$3 AND ((ch->'versions'->-1->'terms') ? $4 OR EXISTS (
        SELECT FROM jsonb_array_elements(ch->'pending') item WHERE item->>'term'=$4))`,
      [r.workspace_id,r.source_revision_id,r.source_step.network,r.source_step.term]);
    requireFact(current.rowCount);
  }
  const result=await db.query<{id:string}>(`INSERT INTO signal_connector_runs
    (workspace_id,connection_id,query_id,actor_id,business_key,authority_hash,mode,from_at,until_at,partial,ceiling,
     automatic,quoted_at,daily_grant,daily_plan,daily_term,source_revision_id,source_step,source_expiry,cursor_private,repair_of,reason)
    SELECT workspace_id,connection_id,query_id,actor_id,$2,coalesce(renewed_authority_hash,authority_hash),mode,from_at,until_at,partial,
      CASE WHEN $5 THEN $6::bigint ELSE greatest(0,ceiling-coalesce((SELECT sum(coalesce(rc.micro_usd,att.micro_usd))
        FROM signal_connector_attempts att LEFT JOIN signal_connector_receipts rc ON rc.attempt_id=att.id WHERE att.run_id=r.id),0)) END,
      automatic,quoted_at,daily_grant,daily_plan,$3,source_revision_id,source_step,source_expiry,$4,id,
      CASE WHEN reason='service_gap' THEN 'service' ELSE 'resume_segment' END
    FROM signal_connector_runs r WHERE id=$1 AND repair_of IS NULL AND status='partial'
    ON CONFLICT DO NOTHING RETURNING id`,[r.id,connectorDigest(["repair",r.id]),part.term,part.cursor,manual,a.tranche]);
  return result.rows[0]?.id;
}

async function scheduleRepairs(pool:Pick<Pool,"connect"|"query">) {
  const candidates=await pool.query<{id:string}>(`SELECT r.id FROM signal_connector_runs r
    WHERE r.status='partial' AND r.repair_of IS NULL AND r.due_at<=now()
      AND (r.reason='service_gap' OR (r.reason='incomplete' AND (r.automatic OR r.source_revision_id IS NOT NULL)))
      AND NOT EXISTS (SELECT FROM signal_connector_runs child WHERE child.repair_of=r.id)
    ORDER BY r.due_at LIMIT 30`);
  for(const {id} of candidates.rows) {
    await transaction(pool,async db=>{
      const r=(await db.query<Run>(`UPDATE signal_connector_runs SET due_at=now()+interval '1 hour'
        WHERE id=$1 AND status='partial' AND due_at<=now() RETURNING *`,[id])).rows[0];
      if(!r || !repairInput(r)) return;
      try {
        const a=await authority(db,{workspace:r.workspace_id,actor:r.actor_id},r.query_id,r.mode,true,r.automatic,r.source_revision_id);
        if(await businessFeature(db,"connectors",a.organization)) await createRepair(db,r,a);
      } catch(error) { if(!(error instanceof ConnectorUnavailable))throw error; }
    });
  }
}

function inputOf(a:Authority,r:Run):ConnectorInput {
  const step=r.source_step;
  const language=a.provider==="monid" ? samplingLanguage(a.markets,step?.language??r.daily_plan?.language??"") : "";
  const project=step?.network??a.project;
  // The immutable brief revision is already sealed on source and daily runs.
  // Resolve it here so previously queued probes keep their original seal.
  const location=a.filters.location ?? ((step || r.daily_plan) ? a.market : undefined);
  const filters=step
    ? {...(project==="maps"?{location}:{}),...(step.comments?{comments:step.comments}:{})}
    : project==="maps" && location ? {...a.filters,location} : a.filters;
  return {windowAnchor:r.quoted_at.toISOString(),provider:a.provider,format:a.format,syntax:a.syntax,query:step?.term??r.daily_plan?.terms[r.daily_term]??a.query,project,filters,backup:step?.backup??r.daily_plan?.backup,cacheable:!!step,
    ...(/^[a-z]{2}$/.test(language)?{language}:{}),
    ...(a.provider==="monid" && project==="tiktok"?{proxyRegion:samplingRegion(a.markets)}:{}),
    fingerprint:a.fingerprint,enterprise:a.enterprise,axis:a.provider!=="monid" && a.enterprise && r.mode==="incremental"?"collectedAt":"publishedAt",
    cursor:workOf(r).current,from:r.from_at.toISOString(),until:r.until_at.toISOString(),publishedFrom:r.daily_grant?r.from_at.toISOString():a.start.toISOString(),
    publishedUntil:r.daily_grant?r.until_at.toISOString():new Date(Math.min(+r.until_at,+a.end)).toISOString()};
}

// Look only at consecutive paid responses on this account, workspace and network.
async function formatBlocked(db:PoolClient,r:Run) {
  return (await db.query(`SELECT FROM (
    SELECT rc.outcome FROM signal_connector_connections own
    JOIN signal_connector_connections c ON c.workspace_id=own.workspace_id AND c.account_id=own.account_id AND c.project_ref=own.project_ref
    JOIN signal_connector_runs runs ON runs.connection_id=c.id AND runs.workspace_id=c.workspace_id
    JOIN signal_connector_attempts a ON a.run_id=runs.id
    JOIN signal_connector_receipts rc ON rc.attempt_id=a.id
    WHERE own.workspace_id=$1 AND own.id=$2 AND rc.micro_usd>0 AND rc.received_at>now()-interval '1 day'
    ORDER BY a.sent_at DESC LIMIT 2
  ) last HAVING count(*)=2 AND bool_and(outcome='format_fault')`,[r.workspace_id,r.connection_id])).rowCount===1;
}

export async function reserveConnector(pool:Pick<Pool,"connect"|"query">,job:ConnectorJob,adapters:ConnectorRegistry) {
  const limit=connectorTestLimit(process.env);
  return transaction(pool,async db=>{
    const r=(await db.query<Run>(`SELECT * FROM signal_connector_runs
      WHERE id=$1 AND generation=$2 AND status IN ('queued','waiting') FOR UPDATE`,[job.id,job.generation])).rows[0];
    if(!r || r.reason==="sample_review") return null;
    const stop=async (state:string,reason:string,seconds=0)=>{
      await db.query(`UPDATE signal_connector_runs SET status=$2,reason=$3,due_at=now()+$4*interval '1 second',
        generation=generation+1 WHERE id=$1`,[r.id,state,reason,seconds]);
      return null;
    };
    const s={workspace:r.workspace_id,actor:r.actor_id};
    let a:Authority;
    try {a=await authority(db,s,r.query_id,r.mode,true,r.automatic,r.source_revision_id);}
    catch(e) {if(e instanceof ConnectorUnavailable) return stop("failed","authority");throw e;}
    if(!await businessFeature(db,"connectors",a.organization))return null;
    const adapter=adapters.get(a.format);
    const input=inputOf(a,r);
    // SentiOne capabilities depend on the adapter. Monid networks were
    // resolved above, so a rejected Monid request must fail with its filters intact.
    if(a.provider==="sentione" && r.daily_grant && adapter && input.filters.comments && !adapter.supports(input)){
      input.filters={...input.filters};
      delete input.filters.comments;
    }
    if(!stillAuthorized(r,a) || a.account!==job.account) return stop("failed","scope");
    if (r.source_step?.dailyGrant && r.source_step.dailyGrant!==a.daily_grant) return stop("failed","scope");
    if (r.source_step?.probe==="candidate" && !r.page) {
      if (r.source_step.reason?.startsWith("cooccurrence ") && !r.source_step.reason.endsWith(" focus-v1"))
        return stop("failed","scope");
      const current=await db.query(`SELECT FROM signal_source_plans p, jsonb_array_elements(p.state->'channels') ch
        WHERE p.workspace_id=$1 AND p.revision_id=$2 AND NOT p.state?'cancelled'
          AND ch->>'network'=$3 AND jsonb_array_length(ch->'versions')=$4
          AND EXISTS (SELECT FROM jsonb_array_elements(ch->'pending') item WHERE item->>'term'=$5)`,
        [s.workspace,r.source_revision_id,r.source_step.network,r.source_step.version,r.source_step.term]);
      if(!current.rowCount) return stop("failed","scope");
    }
    if(!adapter) return stop("waiting","adapter_unavailable",60);
    if(!adapter.supports(input)
      || (a.provider!=="monid" && !a.enterprise && +r.from_at<+r.quoted_at-7*86400000)) return stop("failed","scope");
    const used=(await db.query(`WITH u AS (
      SELECT att.*,rc.attempt_id,coalesce(rc.requests,att.requests) req,coalesce(rc.deliveries,att.deliveries) delivered,
        coalesce(rc.bytes,att.bytes) actual_bytes,coalesce(rc.micro_usd,att.micro_usd) spent
      FROM signal_connector_attempts att LEFT JOIN signal_connector_receipts rc ON rc.attempt_id=att.id
      WHERE att.account_id=$1
    ), adjustments AS (
      SELECT coalesce(sum(extra_requests),0) req,coalesce(sum(extra_deliveries),0) items,coalesce(sum(extra_bytes),0) bytes
      FROM signal_connector_reconciliations WHERE account_id=$1 AND cycle_start=$2
    ) SELECT (SELECT count(*) FROM u JOIN signal_connector_runs rr ON rr.lease=u.id
       WHERE attempt_id IS NULL AND rr.status='sending' AND rr.lease_until>now()) active,
      (SELECT coalesce(sum(req),0) FROM u WHERE sent_at>=now()-interval '15 minutes') recent,
      (SELECT coalesce(sum(req),0) FROM u WHERE cycle_start=$2)+adjustments.req requests,
      (SELECT coalesce(sum(delivered),0) FROM u WHERE cycle_start=$2)+adjustments.items deliveries,
      (SELECT coalesce(sum(actual_bytes),0) FROM u WHERE cycle_start=$2)+adjustments.bytes bytes,
      (SELECT coalesce(sum(spent),0) FROM u WHERE run_id=$3) cost,
      (SELECT coalesce(sum(delivered),0) FROM u JOIN signal_connector_runs rr ON rr.id=u.run_id
       JOIN signal_acquisition_query_versions qq ON qq.id=rr.query_id WHERE qq.slot_id=$4 AND u.cycle_start=$2) test_rows
    FROM adjustments`,[a.account,a.cycle,r.id,a.slot])).rows[0];
    if(Number(used.active)>=Math.min(a.parallelism,adapter.parallel)) return stop("waiting","busy",30);
    const dispatch=async(token:string,price:string)=>{
      await db.query(`UPDATE signal_connector_runs SET status='sending',lease=$2,lease_until=now()+$3*interval '1 second'
        WHERE id=$1`,[r.id,token,adapter.leaseSeconds??90]);
      input.attempt={workspace_id:s.workspace,execution_id:token};
      if(a.provider==="monid")input.trackOutput=async(sha256,size)=>{
        const tracked=await pool.query(`INSERT INTO signal_monid_outputs(attempt_id,sha256,size_bytes,expires_at)
          SELECT $2,$3,$4,$5 FROM signal_connector_runs WHERE id=$1 AND lease=$2 AND status='sending' AND lease_until>now()
          ON CONFLICT(attempt_id) DO UPDATE SET expires_at=least(signal_monid_outputs.expires_at,excluded.expires_at)
          WHERE signal_monid_outputs.sha256=excluded.sha256 AND signal_monid_outputs.size_bytes=excluded.size_bytes`,[r.id,token,sha256,size,a.expiry]);
        requireFact(tracked.rowCount===1);
      };
      input.checkpoint=async cursor=>{
        requireFact(Buffer.byteLength(JSON.stringify(cursor))<=16384);
        const saved=await pool.query(`UPDATE signal_connector_runs SET recovery_cursor=$4
          WHERE id=$1 AND lease=$2 AND generation=$3 AND status='sending' AND lease_until>now()`,
          [r.id,token,r.generation,JSON.stringify(cursor)]);
        requireFact(saved.rowCount===1);
      };
      return {token,run:r,input,adapter,scope:s,price,reset:a.reset};
    };
    // A provider without a precise date filter may receive an identical
    // body across months. Recheck the current rights and original expiry on every reuse.
    if(r.source_revision_id && adapter.requestKey && (!r.recovery_cursor || r.recovery_cursor==='{"replay":true}')){
      const request=pageKey(a,input,adapter.requestKey(input));
      const cached=await db.query(`SELECT source_archive FROM signal_connector_pages
        WHERE workspace_id=$1 AND source_request=$2 AND source_archive IS NOT NULL AND expires_at>now() LIMIT 1`,
        [s.workspace,request]);
      if(cached.rowCount){
        input.replay=cached.rows[0].source_archive;
        if(r.recovery_cursor)return dispatch(r.lease,"0");
        const token=randomUUID();
        await db.query(`INSERT INTO signal_connector_attempts(id,workspace_id,run_id,account_id,page,generation,cycle_start,
          tariff_revision,requests,deliveries,bytes,micro_usd) VALUES($1,$2,$3,$4,$5,$6,$7,$8,0,0,0,0)`,
          [token,s.workspace,r.id,a.account,r.page,r.generation,a.cycle,a.tariff]);
        await db.query(`UPDATE signal_connector_runs SET recovery_cursor='{"replay":true}' WHERE id=$1`,[r.id]);
        return dispatch(token,"0");
      }
      if(r.recovery_cursor)return stop("failed","expired_page");
    }
    if(r.recovery_cursor!==null){
      const previous=(await db.query(`SELECT att.micro_usd FROM signal_connector_attempts att
        WHERE att.id=$1 AND att.run_id=$2 AND att.workspace_id=$3 AND att.account_id=$4 AND att.page=$5
        AND NOT EXISTS(SELECT 1 FROM signal_connector_receipts rc WHERE rc.attempt_id=att.id)`,
        [r.lease,r.id,s.workspace,a.account,r.page])).rows[0];
      if(!previous || a.provider!=="monid") return stop("reconciliation_required","orphan_cursor");
      input.recovery=JSON.parse(r.recovery_cursor);
      input.recoveryExhausted=r.failures>=recoveryLimit;
      return dispatch(r.lease,previous.micro_usd);
    }
    if(a.provider==="monid" && await formatBlocked(db,r)) return stop("waiting","format_fault",3600);
    const price=adapter.reserveMicroUsd?.(input)??a.price;
    if(a.provider==="monid" && BigInt(price)<=0) return stop("failed","tariff");
    if(Number(used.recent)>=(a.provider==="monid"?a.window_limit:Math.min(a.window_limit,a.enterprise?20:100))) return stop("waiting","rate",900);
    if(r.source_revision_id && !await sourceBudgetAllows(db,s.workspace,r.source_revision_id,price))
      return stop("paused_budget","source_limit");
    if(limit!==null && Number(used.test_rows)+adapter.maxRows>limit*r.tranche) return stop("paused_budget","test_limit");
    const limits=connectorCycleLimits(a);
    const remaining=[limits.requests-BigInt(used.requests),limits.deliveries-BigInt(used.deliveries),
      BigInt(a.byte_limit)-BigInt(used.bytes)];
    const decision=reservationDecision(remaining,[1n,BigInt(adapter.maxRows),BigInt(adapter.maxBytes)],
      BigInt(used.cost),BigInt(price),BigInt(r.ceiling));
    if(decision==="quota") return stop("waiting","quota",3600);
    if(decision==="paused_budget") return stop("paused_budget","ceiling");
    const token=randomUUID();
    await db.query(`INSERT INTO signal_connector_attempts(id,workspace_id,run_id,account_id,page,generation,cycle_start,
      tariff_revision,requests,deliveries,bytes,micro_usd) VALUES($1,$2,$3,$4,$5,$6,$7,$8,1,$9,$10,$11)`,
      [token,s.workspace,r.id,a.account,r.page,r.generation,a.cycle,a.tariff,adapter.maxRows,adapter.maxBytes,price]);
    if(a.provider==="monid" && (r.source_step || r.daily_plan))await countTerm(db,r,input,1,[]);
    return dispatch(token,price);
  });
}

// Count a new reservation once. Reading a checkpoint or reusing an archive
// contributes rows when committed, without increasing the number of requests.
async function countTerm(db:PoolClient,r:Run,input:ConnectorInput,requests:number,rows:ConnectorPage["rows"]) {
  const matches=rows.filter(row=>input.language && row.language?.trim().toLowerCase().split(/[-_]/u)[0]===input.language).length;
  await db.query(`UPDATE signal_connector_runs SET term_counts=jsonb_set(term_counts,ARRAY[$2::text],
    jsonb_build_object('requested',coalesce((term_counts->$2::text->>'requested')::int,0)+$3::int,
      'received',coalesce((term_counts->$2::text->>'received')::int,0)+$4::int,
      'matches',coalesce((term_counts->$2::text->>'matches')::int,0)+$5::int,'language',$6::text))
    WHERE id=$1`,[r.id,String(r.daily_term),requests,rows.length,matches,input.language??null]);
}

type Reservation=NonNullable<Awaited<ReturnType<typeof reserveConnector>>>;
export type ConnectorResult={page:ConnectorPage}|{error:"service"|"exhausted"|"rate"|"rejected"|"uncertain"|"server"|"missing_run";resumeAt?:number;microUsd?:string;terminal?:boolean};
export async function settleConnector(pool:Pick<Pool,"connect"|"query">,held:Reservation,result:ConnectorResult) {
  return transaction(pool,async db=>{
    const {token,scope,adapter}=held;
    const r=(await db.query<Run>(`SELECT * FROM signal_connector_runs WHERE id=$1 AND lease=$2
      AND status='sending' AND lease_until>now() AND generation=$3 FOR UPDATE`,[held.run.id,token,held.run.generation])).rows[0];
    if(!r) return;
    const stop=async(status:string,reason:string,seconds=0,failures=r.failures+1)=>{
      await db.query(`UPDATE signal_connector_runs SET status=$2,reason=$3,failures=$5,
        due_at=now()+$4*interval '1 second',generation=generation+1 WHERE id=$1`,[r.id,status,reason,seconds,failures]);
    };
    const closeWithGap=async(reason:string)=>{
      if(!r.page)return stop("failed",reason==="incomplete"?"provider_exhausted":reason);
      let current:Authority;
      try{current=await authority(db,scope,r.query_id,r.mode,true,r.automatic,r.source_revision_id,r);}
      catch(error){if(error instanceof ConnectorUnavailable)return stop("failed","authority");throw error;}
      if(!stillAuthorized(r,current))return stop("failed","authority");
      await db.query(`UPDATE signal_connector_runs SET status='importing',reason=$2,lease=NULL,lease_until=NULL,
        generation=generation+1,due_at=now() WHERE id=$1`,[r.id,reason]);
      await finishCapture(db,{...r,page:r.page-1,reason},current,adapter.adapter);
    };
    const work=workOf(r);
    const unavailable=adapter.provider==="monid" && "error" in result &&
      (result.error==="missing_run" || result.error==="uncertain" && (r.recovery_cursor!==null || result.terminal));
    if ("error" in result && result.error==="uncertain") {
      if (!unavailable) return stop("reconciliation_required","uncertain");
      // Five fast reads, then two slower reads on the same purchase.
      const failures=held.input.recovery?r.failures+1:0;
      if(!result.terminal && failures<recoveryLimit){
        if(failures===5) return stop("reconciliation_required","recover",0,failures);
        return stop("waiting","recover",20*2**failures,failures);
      }
    }
    const page="page" in result?result.page:null;
    if (page && ((!Number.isSafeInteger(page.delivered) || page.delivered>adapter.maxRows) || page.bytes>adapter.maxBytes || page.delivered<page.rows.length))
      return stop("reconciliation_required","invalid_page");
    const rate="error" in result && result.error==="rate";
    const localRejection="error" in result && result.error==="rejected" && result.microUsd===undefined;
    const reported=localRejection?"0":"error" in result?result.microUsd??held.input.recovery?.microUsd:result.page.microUsd;
    // Pending runs can report zero before they finish. Do not release that
    // money on timeout or loss of the result. Keep the full reservation.
    const unpriced=unavailable && (!reported || reported==="0" && !result.terminal);
    const actual=unpriced?held.price:reported;
    if(adapter.provider==="monid" && (actual===undefined || !/^\d+$/.test(actual)))
      return stop("reconciliation_required","missing_cost");
    const charged=actual??(page?held.price:"0");
    const malformed="error" in result && result.error==="uncertain" && result.terminal && charged!=="0";
    const outcome=connectorReceiptOutcome(malformed?"format_fault":"error" in result?result.error:page?.outcome??"received",charged,held.price);
    const over=outcome==="over_reservation";
    if(unpriced) await db.query(`INSERT INTO signal_connector_receipts(attempt_id,outcome,requests,deliveries,bytes,micro_usd)
      SELECT id,'reserved_maximum',requests,deliveries,bytes,micro_usd FROM signal_connector_attempts WHERE id=$1`,[token]);
    else await db.query(`INSERT INTO signal_connector_receipts(attempt_id,outcome,requests,deliveries,bytes,micro_usd,skipped_rows)
      VALUES($1,$2,$3,$4,$5,$6,$7)`,[token,held.input.replay?"reused_page":outcome,rate||localRejection||held.input.replay?0:1,held.input.replay?0:page?.delivered??0,page?.bytes??0,charged,page?.skipped??0]);
    if(r.recovery_cursor) await db.query("UPDATE signal_connector_runs SET recovery_cursor=NULL WHERE id=$1",[r.id]);
    if(!page && over) return stop("reconciliation_required","over_reservation");
    if(malformed && await formatBlocked(db,r)) return closeWithGap("format_fault");
    if ("error" in result && result.error==="service" && adapter.provider==="monid") {
      // Only a confirmed free authorization failure can be sent again. A
      // failed credential is not evidence against a candidate search.
      if(charged!=="0") return closeWithGap("incomplete");
      if(r.failures>=3){
        if(!r.repair_of && !r.source_step?.probe && !r.page)return stop("partial","service_gap");
        if(r.page && !r.repair_of) return closeWithGap("service_gap");
        return stop("waiting","service",3600,3);
      }
      return stop("waiting","service",[60,300,1800][r.failures]);
    }
    if(unavailable || (!page && adapter.provider==="monid" && "error" in result && (result.error==="exhausted" || result.error==="rejected") && !localRejection)) {
      let current:Authority;
      try {current=await authority(db,scope,r.query_id,r.mode,true,r.automatic,r.source_revision_id,r);}
      catch(e){if(e instanceof ConnectorUnavailable) return stop("failed","authority");throw e;}
      if(!stillAuthorized(r,current)) return stop("failed","authority");
      const backup=unavailable && !current.superseded && adapter.backupCursor?.(held.input);
      if(backup){
        // No new request here. The next reservation checks this run's ceiling,
        // the source plan, and account quota before buying the other route.
        await db.query("UPDATE signal_connector_runs SET cursor_private=$2,lease=NULL,lease_until=NULL WHERE id=$1",[r.id,saveWork(work,backup)]);
        return stop("waiting","backup",25,0);
      }
      if(!current.superseded && adapter.splitCursor) {
        const split=adapter.splitCursor(held.input);
        const segment={term:r.daily_term,cursor:split.deferred,retryable:"error" in result && result.error==="exhausted" && charged==="0"};
        const siblings=split.next || (r.daily_plan && r.daily_term+1<r.daily_plan.terms.length);
        // Defer only a confirmed free failure. Even when all later requests
        // succeed, an unresolved or charged failure keeps the window partial.
        if(!work.revisiting && (siblings || r.page>0) && "error" in result && result.error==="exhausted" && charged==="0")
          work.pending.push(segment);
        else work.gaps.push(segment);
        const next=nextWork(r,work,split.next);
        await db.query(`UPDATE signal_connector_runs SET cursor_private=$2,daily_term=$3,lease=NULL,lease_until=NULL WHERE id=$1`,
          [r.id,next.cursor,next.term]);
        if(next.more) return stop("waiting",next.delay?"resume_segment":"next_segment",next.delay,0);
      }
      if(!r.page) return stop("failed","provider_exhausted");
      await db.query(`UPDATE signal_connector_runs SET status='importing',reason='incomplete',due_at=now(),
        lease=NULL,lease_until=NULL,generation=generation+1 WHERE id=$1`,[r.id]);
      await finishCapture(db,{...r,page:r.page-1,reason:"incomplete"},current,adapter.adapter);
      return;
    }
    if(!page) {
      if("error" in result && result.error==="server")
        return r.failures<3?stop("waiting","server",2**(r.failures+1)+Math.random()):stop("failed","server");
      if("error" in result && rate && result.resumeAt && r.failures<3)
        return stop("waiting","rate",Math.max(2**(r.failures+1)+Math.random(),(result.resumeAt-Date.now())/1000));
      return stop(rate?"reconciliation_required":"failed",rate?"rate":"rejected");
    }
    let a:Authority;
    try {a=await authority(db,scope,r.query_id,r.mode,true,r.automatic,r.source_revision_id,r);}
    catch(e) {if(e instanceof ConnectorUnavailable) return stop("failed","authority");throw e;}
    if(!stillAuthorized(r,a)) return stop("failed","authority");
    if(!a.superseded && page.retryAfterSeconds && page.cursor && page.outcome){
      // A rejected request has a receipt but contributes no import part.
      await db.query(`UPDATE signal_connector_runs SET cursor_private=$2,lease=NULL,lease_until=NULL WHERE id=$1`,
        [r.id,saveWork(work,page.cursor)]);
      return over?stop("paused_budget","over_reservation"):stop("waiting",page.outcome,page.retryAfterSeconds,0);
    }
    const cursorHash=(cursor:string|null)=>connectorDigest(r.daily_plan?[r.daily_term,cursor]:cursor);
    let next=a.superseded?null:page.cursor;
    if(next && (next===held.input.cursor || (await db.query(
      "SELECT 1 FROM signal_connector_pages WHERE run_id=$1 AND cursor_hash=$2",[r.id,cursorHash(next)])).rowCount)) {
      if(adapter.provider!=="monid") return stop("reconciliation_required","cursor");
      // Keep paid rows even on a cycle. Never issue another POST for a previous cursor.
      next=null;
    }
    if(a.provider==="monid" && (r.source_step || r.daily_plan))await countTerm(db,r,held.input,0,page.rows);
    const body=connectorPart(page.rows,r.page===0?r.business_key:null,a.provider,held.input.language,
      r.daily_plan?r.daily_term:undefined);
    const digest=createHash("sha256").update(body).digest("hex");
    await db.query(`INSERT INTO signal_connector_pages(workspace_id,run_id,page,attempt_id,cursor_hash,digest,body,expires_at,row_count)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,[scope.workspace,r.id,r.page,token,cursorHash(held.input.cursor),digest,body,a.expiry,page.rows.length]);
    if(page.archive && r.source_revision_id && adapter.requestKey){
      const request=pageKey(a,held.input,adapter.requestKey(held.input));
      await db.query(`UPDATE signal_connector_pages SET source_request=$2,source_archive=$3
        WHERE attempt_id=$1 AND workspace_id=$4`,[token,request,page.archive,scope.workspace]);
    }
    const {more,cursor,term,delay}=a.superseded ? {more:false,cursor:saveWork(work,page.cursor),term:r.daily_term,delay:0} : nextWork(r,work,next);
    const reason=delay?"resume_segment":!more && (work.gaps.length || work.pending.length || (a.superseded && work.revisiting && page.cursor))?"incomplete":null;
    await db.query(`UPDATE signal_connector_runs SET page=page+1,daily_term=$4,cursor_private=$2,lease=NULL,lease_until=NULL,reason=$5,
      failures=0,generation=generation+1,due_at=now()+$6*interval '1 second',status=$3 WHERE id=$1`,
      [r.id,cursor,more?(delay?"waiting":"queued"):"importing",term,reason,delay]);
    if(over && more) return stop("paused_budget","over_reservation");
    if(!r.repair_of && !a.superseded && reason!=="incomplete" && r.source_step?.probe && (r.page===0 || (a.project==="maps" && r.page===1))){
      // Places are parents, so take the first page of reviews as the sample.
      if(a.project==="maps" && !r.page && next)return;
      const summary=await probeSummary(db,r,page.rows);
      if(page.usedBackup) summary.usedBackup=true;
      await db.query(`UPDATE signal_connector_runs SET status='waiting',reason='sample_review',due_at='infinity',
        source_summary=$2 WHERE id=$1`,[r.id,summary]);
      return;
    }
    if(!more) await finishCapture(db,{...r,reason},a,adapter.adapter);
  });
}

async function finishCapture(db:PoolClient,r:Run,a:Authority,adapter:string) {
  const pages=(await db.query<{page:number;digest:string;size:number;row_count:number}>(`
    SELECT page,digest,octet_length(body) size,row_count FROM signal_connector_pages
    WHERE workspace_id=$1 AND run_id=$2 AND expires_at>now() ORDER BY page`,[r.workspace_id,r.id])).rows;
  requireFact(pages.length===r.page+1 && pages.every((p,i)=>p.page===i && p.size!==null));
  if(!pages.some(p=>p.row_count>0)) {
    await db.query("UPDATE signal_connector_runs SET status=$2 WHERE id=$1",[r.id,r.reason==="incomplete" || r.reason==="service_gap" || r.reason==="format_fault"?"partial":"empty"]);
    return;
  }
  const size=pages.reduce((n,p)=>n+p.size,0);
  const partSize=8*1024*1024;
  const reference="sha256:"+connectorDigest([r.business_key,r.renewed_authority_hash??r.authority_hash,adapter,pages]);
  const batch=randomUUID();
  const result=await db.query(`INSERT INTO import_batches(
    id,workspace_id,data_source_id,entity_label,source_system,source_file_name,
    product_idempotency_key,product_request_digest,imported_by_user_id,status,ingestion_phase,storage_bucket,
    storage_object_key,upload_protocol,expected_file_size_bytes,storage_part_count,storage_part_size_bytes,
    acquisition_contract_version,acquisition_plan_id,acquisition_slot_id,acquisition_query_version_id,
    capture_period_start,capture_period_end,capture_timezone,acquisition_plan_digest,acquisition_slot_digest,
    acquisition_query_digest,acquisition_brand_os_digest,acquisition_identity_catalog_digest,provider_schema_version,
    provider_observation_projection_state,provider_observation_count,acquisition_sealed_at,
    acquisition_query_evidence_class,acquisition_query_evidence_actor_user_id,acquisition_query_evidence_attested_at,
    provider_execution_reference_hash,provider_execution_adapter_key,provider_execution_verified_at,
    acquisition_import_seal_digest,content_revision_mode,connector_run_id)
    SELECT $1,q.workspace_id,q.data_source_id,s.label,q.provider_key,CASE WHEN q.provider_key='monid' THEN 'monid-v1' ELSE 'connector.csv' END,
      $2,$3,$4,'queued','uploading','connector-pages',$5,'server-stream',$6,$7,$8,
      'signal-acquisition-import-v2',p.id,s.id,q.id,($9::timestamptz AT TIME ZONE q.timezone)::date,
      (($10::timestamptz-interval '1 microsecond') AT TIME ZONE q.timezone)::date,q.timezone,
      p.definition_hash,s.definition_hash,q.definition_hash,p.brand_os_digest,p.identity_catalog_digest,
      q.provider_schema_version,'pending',0,now(),'provider_verified',$4,now(),$3,$11,now(),$12,'append_only',$13
    FROM signal_acquisition_query_versions q JOIN signal_acquisition_slots s ON s.id=q.slot_id
    JOIN signal_acquisition_plans p ON p.id=q.plan_id
    WHERE q.id=$14 AND q.workspace_id=$15 AND q.status='current' AND p.id=$16`,
    [batch,"sha256:"+r.business_key,reference,r.actor_id,"connector-pages/"+r.id,size,Math.ceil(size/partSize),partSize,
      r.from_at,r.until_at,adapter,"sha256:"+connectorDigest([reference,a.definition,r.from_at,r.until_at]),r.id,r.query_id,r.workspace_id,a.plan]);
  requireFact(result.rowCount===1);
  const operation=(await db.query(`INSERT INTO signal_governance_control_operations(
    workspace_id,actor_user_id,action,request_digest,idempotency_key,status)
    VALUES($1,$2,'seal-acquisition-import',$3,$4,'in_progress') RETURNING id`,
    [r.workspace_id,r.actor_id,reference,"sha256:"+r.business_key])).rows[0].id;
  await db.query(`INSERT INTO signal_acquisition_plan_events(
      workspace_id,operation_id,event_index,event_kind,plan_id,slot_id,query_version_id,import_batch_id,
      next_state_digest,event_digest,detail)
    SELECT workspace_id,$2,0,'import-sealed',acquisition_plan_id,acquisition_slot_id,acquisition_query_version_id,
      id,acquisition_import_seal_digest,$3,jsonb_build_object('import_ref',$4::text,'query_evidence_class','provider_verified')
    FROM import_batches WHERE id=$1`,[batch,operation,reference,"sha256:"+connectorDigest(batch)]);
  await db.query(`UPDATE signal_governance_control_operations SET status='completed',completed_at=clock_timestamp(),
    updated_at=clock_timestamp(),result=jsonb_build_object('state','sealed','import_ref',$2::text) WHERE id=$1`,
    [operation,"sha256:"+connectorDigest(batch)]);
  await db.query("SELECT * FROM enqueue_signal_workspace_import_v1($1::uuid,$2::uuid)",[batch,r.actor_id]);
}

// Resolve the object only by the sealed batch. Never accept a cursor, bucket,
// object key or provider contract from Redis or an upload endpoint.
export async function connectorObject(pool:Pick<Pool,"connect"|"query">,batch:string,workspace:string,source:string) {
  const record=await transaction(pool,async db=>{
    const r=(await db.query<Run & {page_run:string}>(`SELECT r.*,origin.id AS page_run FROM signal_connector_runs r JOIN import_batches b
      ON b.workspace_id=r.workspace_id AND b.connector_run_id=r.id
      JOIN signal_connector_runs origin ON b.storage_object_key='connector-pages/'||origin.id::text
        AND origin.workspace_id=r.workspace_id AND origin.authority_hash=r.authority_hash
        AND origin.connection_id=r.connection_id AND origin.query_id=r.query_id
      WHERE b.id=$1 AND b.workspace_id=$2 AND b.data_source_id=$3 AND r.status='importing'`,[batch,workspace,source])).rows[0];
    requireFact(r);
    const a=await authority(db,{workspace,actor:r.actor_id},r.query_id,r.mode,true,r.automatic,r.source_revision_id,r);
    requireFact(stillAuthorized(r,a));
    return {id:r.page_run,parts:r.page,format:a.format};
  });
  let page=0;
  return {format:record.format,stream:new ReadableStream<Uint8Array>({
    async pull(controller) {
      if(page===record.parts) {controller.close();return;}
      const p=(await pool.query<{body:Buffer;digest:string}>(`SELECT body,digest FROM signal_connector_pages
        WHERE workspace_id=$1 AND run_id=$2 AND page=$3 AND expires_at>now()`,[workspace,record.id,page++])).rows[0];
      requireFact(p?.body && createHash("sha256").update(p.body).digest("hex")===p.digest);
      controller.enqueue(p.body);
    }
  })};
}

export async function queueSourceStep(db:PoolClient,s:Scope,revision:string,query:string,step:SourceStep) {
 const a=await authority(db,s,query,"backfill",true,false,revision);
 requireFact(a.provider==="monid" && a.format==="monid-v1" && a.source_revision_id===revision
   && a.project===step.network
   && Date.parse(step.from)>=+a.start && Date.parse(step.until)<=Math.min(+a.end,Date.now())
   && await businessFeature(db,"connectors",a.organization));
 const business=connectorDigest([s.workspace,revision,a.connection,step.network,step.term,step.backup,step.from,step.until,step.retry??0]);
 const run=(await db.query<{id:string}>(`INSERT INTO signal_connector_runs(workspace_id,connection_id,query_id,actor_id,business_key,
  authority_hash,mode,from_at,until_at,partial,ceiling,source_revision_id,source_step,source_expiry)
  VALUES($1,$2,$3,$4,$5,$6,'backfill',$7,$8,true,$9,$10,$11,$12)
  ON CONFLICT DO NOTHING RETURNING id`,[s.workspace,a.connection,query,s.actor,business,sourceSeal(a,revision,step),
  step.from,step.until,a.tranche,revision,step,a.expiry])).rows[0];
 if(run && step.retry) await db.query("UPDATE signal_connector_runs SET due_at=now()+$2*interval '1 minute' WHERE id=$1",[run.id,2**(step.retry-1)]);
 return run?.id;
}

async function probeSummary(db:PoolClient,r:Run,rows:ConnectorPage["rows"]){
 const plan=(await db.query(`SELECT state FROM signal_source_plans WHERE workspace_id=$1 AND revision_id=$2`,
  [r.workspace_id,r.source_revision_id])).rows[0].state;
 const id=monidRecordId;
 const existing=await db.query<{provider_record_id:string;url:string|null}>(`SELECT provider_record_id,url FROM mentions
  WHERE workspace_id=$1 AND canonical_mention_id=id AND
   (provider_record_id=ANY($2::text[]) OR (content_type='post' AND url=ANY($3::text[])))`,
  [r.workspace_id,rows.map(id),rows.filter(row=>row.type==="post").map(row=>row.url)]);
 const ids=new Set(existing.rows.map(row=>row.provider_record_id)),urls=new Set(existing.rows.map(row=>row.url));
 const fresh=rows.filter(row=>{
  if(ids.has(id(row)) || (row.type==="post" && row.url && urls.has(row.url)))return false;
  ids.add(id(row));if(row.type==="post" && row.url)urls.add(row.url);return true;
 });
 const channel=plan.channels.find((c:{network:string})=>c.network===r.source_step?.network);
 return {...summarize(fresh,channel.versions[0].terms),raw:rows.length};
}

// Continue the very same cursor or publish its final page. Never replay a probe.
export async function releaseSourceProbe(db:PoolClient,s:Scope,revision:string,id:string,reject:boolean){
 const r=(await db.query<Run>(`SELECT * FROM signal_connector_runs WHERE workspace_id=$1 AND source_revision_id=$2
  AND actor_id=$3 AND id=$4 AND reason='sample_review' AND status='waiting' FOR UPDATE`,[s.workspace,revision,s.actor,id])).rows[0];
 requireFact(r);
 const a=await authority(db,s,r.query_id,r.mode,true,false,revision);
 requireFact(stillAuthorized(r,a));
 await db.query(`UPDATE signal_connector_runs SET status=$2,reason=$3,due_at=now(),generation=generation+1 WHERE id=$1`,
 [id,reject?"partial":r.cursor_private?"queued":"importing",reject?"sample_rejected":null]);
 if(!reject && !r.cursor_private)await finishCapture(db,{...r,page:r.page-1},a,"monid-run-v1");
}
