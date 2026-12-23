import type { PoolClient } from "pg";
import type { Network } from "./source-discovery";

export const sourceActor = "00000000-0000-4000-8000-000000000844";
// Only a dispatched page may outlive its approval. The preparation savepoint
// can roll back while the new brief remains approved. Use the same proof for
// service capabilities and settlement (r = run, p = original source plan).
export function sentSourcePageBefore(cutoff: "e.approved_at" | "plan.retired_at") {
  return `EXISTS (
    SELECT FROM signal_connector_attempts a
    WHERE a.workspace_id=r.workspace_id AND a.run_id=r.id AND a.sent_at<=${cutoff}
      AND ((r.status='sending' AND a.id=r.lease AND a.page=r.page)
        OR (r.status='importing' AND a.page=r.page-1 AND EXISTS (
          SELECT FROM signal_connector_pages pg WHERE pg.workspace_id=r.workspace_id
            AND pg.run_id=r.id AND pg.attempt_id=a.id AND pg.page=a.page
        )))
  )`;
}

export const replacedSourceApproval = `(p.state->>'cancelled'='superseded' OR (
  NOT p.state?'cancelled' AND e.status='approved' AND e.approved_revision>v.revision
  AND ${sentSourcePageBefore("e.approved_at")}
))`;

export function canManageSources(user: { userType: string; primaryRole: string }) {
  return (
    user.userType === "noisia_internal" && ["noisia_admin", "admin", "insights_manager"].includes(user.primaryRole)
  );
}

// Resolve only approved Monid queries with a current policy in this workspace.
// Never replace a disabled or unverified connection. Credentials stay in workers.
export async function bindSources(db: PoolClient, workspace: string, revision: string, networks: Network[]) {
  await db.query(
    `WITH accounts AS (
      SELECT id,cycle_end FROM signal_connector_accounts
      WHERE provider='monid' AND active AND cycle_start<=now() AND cycle_end>now()
    ), eligible AS (
      SELECT w.id workspace,w.organization_id,w.brand_id,d.id source,q.id query_id,b.id binding,b.definition_hash,
        q.structured_terms->>'network' network,
        a.id account,least(a.cycle_end,b.effective_to) expiry
      FROM signal_workspaces w JOIN signal_acquisition_plans p ON p.workspace_id=w.id AND p.status='current'
      JOIN signal_acquisition_slots s ON s.workspace_id=w.id AND s.plan_id=p.id AND s.desired_state='active'
      JOIN signal_acquisition_query_versions q ON q.workspace_id=w.id AND q.slot_id=s.id AND q.plan_id=p.id
      JOIN data_sources d ON d.id=q.data_source_id AND d.workspace_id=w.id AND d.organization_id=w.organization_id
        AND d.brand_id=w.brand_id AND d.provider='monid' AND d.status='active'
      JOIN signal_provenance_policy_bindings b ON b.workspace_id=w.id AND b.data_source_id=d.id
        AND b.import_batch_id IS NULL AND b.status='active' AND b.effective_from<=now()
      CROSS JOIN accounts a
      WHERE w.id=$1 AND w.status='active' AND q.status='current' AND q.provider_key='monid'
        AND d.source_contract_version='signal-data-source-connector-v1' AND q.provider_schema_version='monid-v1' AND (SELECT count(*) FROM accounts)=1
        AND NOT EXISTS (SELECT FROM signal_connector_connections c WHERE c.workspace_id=w.id AND c.query_id=q.id)
        AND coalesce((SELECT decision FROM signal_acquisition_query_review_events v WHERE v.workspace_id=w.id
          AND v.query_version_id=q.id ORDER BY v.event_sequence DESC LIMIT 1),'approved')='approved'
    )
    INSERT INTO signal_connector_connections(workspace_id,organization_id,brand_id,account_id,data_source_id,
      query_id,binding_id,rights_hash,project_ref,coverage_verified,active,expires_at,revision,source_revision_id)
    SELECT workspace,organization_id,brand_id,account,source,query_id,binding,definition_hash,network,true,true,expiry,1,$2
    FROM eligible WHERE (network=ANY($3::text[])) AND expiry>now()
      AND cardinality($3::text[])>0 ON CONFLICT DO NOTHING`,
    [workspace, revision, networks],
  );
  await db.query(
    `UPDATE signal_connector_connections c SET source_revision_id=$2
    FROM signal_workspaces w, signal_connector_accounts a
    WHERE c.workspace_id=$1 AND w.id=c.workspace_id AND c.brand_id=w.brand_id AND c.organization_id=w.organization_id
      AND EXISTS(SELECT FROM signal_acquisition_query_versions q JOIN signal_acquisition_plans p
        ON p.id=q.plan_id AND p.workspace_id=q.workspace_id AND p.status='current'
        WHERE q.workspace_id=c.workspace_id AND q.id=c.query_id AND q.status='current')
      AND c.account_id=a.id AND a.active AND a.provider='monid' AND c.active AND c.expires_at>now()
      AND (c.project_ref=ANY($3::text[])) AND c.source_revision_id IS DISTINCT FROM $2
      AND NOT EXISTS (SELECT FROM brand_engagement_brief_revisions old
        JOIN brand_engagements e ON e.id=old.engagement_id
        JOIN brand_engagement_brief_revisions current ON current.id=$2
        JOIN brand_engagements n ON n.id=current.engagement_id
        WHERE old.id=c.source_revision_id AND e.status='approved' AND e.approved_revision=old.revision AND e.approved_at>=n.approved_at)`,
    [workspace, revision, networks],
  );
}

type Queryable = Pick<PoolClient, "query">;
export async function readSourceLimits(db: Queryable) {
  return (
    await db.query<{
      organization: string;
      policy: string;
      step: "source_plan";
      cap: string;
      enabled: boolean;
      configured: boolean;
    }>(`
    SELECT o.id organization,coalesce(l.version,o.id) policy,'source_plan' step,true enabled,true configured,
      coalesce(l.cap_micro_usd,50000000)::text cap
    FROM organizations o LEFT JOIN signal_source_limits l ON l.organization_id=o.id WHERE o.status='active'`)
  ).rows;
}
export async function setSourceLimit(db: Queryable, actor: string, organization: string, version: string, cap: number) {
  return (
    (
      await db.query<{ version: string }>(
        `INSERT INTO signal_source_limits(organization_id,cap_micro_usd,updated_by)
    SELECT o.id,$4,u.id FROM organizations o JOIN users u ON u.id=$1 AND u.status='active'
      AND u.user_type='noisia_internal' AND u.primary_role='noisia_admin'
    WHERE o.id=$2 AND o.status='active' AND ($3::uuid=o.id OR EXISTS(
      SELECT FROM signal_source_limits WHERE organization_id=o.id AND version=$3))
    ON CONFLICT(organization_id) DO UPDATE SET cap_micro_usd=excluded.cap_micro_usd,updated_by=excluded.updated_by,
      updated_at=clock_timestamp(),version=gen_random_uuid() WHERE signal_source_limits.version=$3
    RETURNING version`,
        [actor, organization, version, cap],
      )
    ).rows[0]?.version ?? null
  );
}

// Different networks can use different accounts. Serialize the check and
// reservation across the plan, counting unsettled sends at the full quote.
export async function sourceBudgetAllows(db: PoolClient, workspace: string, revision: string, price: string) {
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
    "source-budget:" + workspace + ":" + revision,
  ]);
  return (
    (
      await db.query<{ allowed: boolean }>(
        `SELECT
     $3::numeric + coalesce((SELECT sum(coalesce(rc.micro_usd,a.micro_usd)) FROM signal_connector_runs r
       JOIN signal_connector_attempts a ON a.run_id=r.id
       LEFT JOIN signal_connector_receipts rc ON rc.attempt_id=a.id
       WHERE r.workspace_id=p.workspace_id AND r.source_revision_id=p.revision_id),0)
       <= coalesce(l.cap_micro_usd,50000000)*p.grants allowed
     FROM signal_source_plans p JOIN signal_workspaces w ON w.id=p.workspace_id
     LEFT JOIN signal_source_limits l ON l.organization_id=w.organization_id
     WHERE p.workspace_id=$1 AND p.revision_id=$2`,
        [workspace, revision, price],
      )
    ).rows[0]?.allowed === true
  );
}
