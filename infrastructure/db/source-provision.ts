import { acquisitionCatalog, acquisitionSequence, buildDesiredSlots } from "./acquisition-catalog";
import { carryAcquisition } from "./source-carry";
import { createHash, randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import {
  signalQualityPolicyDefinitionHashV1,
  signalRetentionPolicyDefinitionHashV1,
  signalProvenancePolicyBindingDefinitionHashV1,
} from "@noisia/query-engine";
import { ensureSignalSemanticResolutionCategoryIdentityV1 } from "./signal-semantic-resolution";
import type { Plan } from "./source-discovery";
import { sourceActor as actor } from "./source-authority";

const digest = (parts: unknown[]) => "sha256:" + createHash("sha256").update(JSON.stringify(parts)).digest("hex");

async function bindPolicy(db: PoolClient, workspace: string, organization: string, source: string, evidence: string) {
  const quality = randomUUID(),
    retention = randomUUID(),
    license = randomUUID();
  const qualityHash = signalQualityPolicyDefinitionHashV1({
    workspace_id: workspace,
    policy_key: "monid-quality",
    policy_version: 1,
    min_quality_score: null,
    required_quality_flags: [],
    forbidden_quality_flags: [],
    canonical_root_disposition: "evaluate",
  });
  const retentionHash = signalRetentionPolicyDefinitionHashV1({
    workspace_id: workspace,
    policy_key: "monid-retention",
    policy_version: 1,
    retention_state: "allowed",
    retention_mode: "indefinite",
    retain_until: null,
    expiry_action: "block_use",
    approval_evidence_hash: evidence,
  });
  const bindingHash = signalProvenancePolicyBindingDefinitionHashV1({
    workspace_id: workspace,
    data_source_id: source,
    import_batch_id: null,
    binding_version: 1,
    quality_policy_id: quality,
    retention_policy_id: retention,
    licensing_policy_id: license,
  });
  await db.query(
    `INSERT INTO signal_quality_policies(id,organization_id,workspace_id,policy_key,policy_version,
          status,definition_hash,created_by_user_id,activated_by_user_id,activated_at,creation_idempotency_key)
          VALUES($1,$2,$3,'monid-quality',1,'active',$4,$5,$5,now(),$4)`,
    [quality, organization, workspace, qualityHash, actor],
  );
  await db.query(
    `INSERT INTO signal_retention_policies(id,organization_id,workspace_id,policy_key,
          policy_version,status,retention_state,retention_mode,expiry_action,approval_evidence_hash,
          definition_hash,created_by_user_id,approved_by_user_id,approved_at,creation_idempotency_key)
          VALUES($1,$2,$3,'monid-retention',1,'active','allowed','indefinite','block_use',$4,$5,$6,$6,now(),$5)`,
    [retention, organization, workspace, evidence, retentionHash, actor],
  );
  await db.query(
    `INSERT INTO signal_licensing_policies(id,organization_id,workspace_id,policy_key,
          policy_version,status,approval_evidence_hash,definition_hash,created_by_user_id,
          approved_by_user_id,approved_at,creation_idempotency_key)
          VALUES($1,$2,$3,'monid-license',1,'draft',$4,$5,$6,NULL,NULL,$5)`,
    [license, organization, workspace, evidence, digest([evidence, "draft"]), actor],
  );
  await db.query(
    `INSERT INTO signal_licensing_policy_usages(workspace_id,licensing_policy_id,usage_purpose,decision)
          VALUES($1,$2,'client-derived-metrics','allowed'),($1,$2,'client-mention-list','allowed'),
          ($1,$2,'client-text-or-excerpt','allowed'),($1,$2,'internal-qa','allowed'),($1,$2,'llm-processing','allowed')`,
    [workspace, license],
  );
  await db.query(
    `UPDATE signal_licensing_policies SET
          definition_hash=signal_licensing_policy_definition_hash(id) WHERE id=$1`,
    [license],
  );
  await db.query(
    `UPDATE signal_licensing_policies SET status='active',
          approved_by_user_id=$2, approved_at=now() WHERE id=$1`,
    [license, actor],
  );
  await db.query(
    `INSERT INTO signal_provenance_policy_bindings(workspace_id,data_source_id,binding_version,
          status,quality_policy_id,retention_policy_id,licensing_policy_id,definition_hash,created_by_user_id,
          activated_by_user_id,activated_at,creation_idempotency_key)
          VALUES($1,$2,1,'active',$3,$4,$5,$6,$7,$7,now(),$6)`,
    [workspace, source, quality, retention, license, bindingHash, actor],
  );
}

// Called under the workspace setup lock with a server-resolved approval.
// Never publish unreviewed edits or reactivate a disabled connector.
export async function provisionMonid(
  db: PoolClient,
  workspace: string,
  revision: string,
  config: Plan,
  recovering = false,
) {
  // Same setup lock as approvedSourceContext, including direct callers. Import
  // authority locks the account before the plan. Keep that order even if
  // retiring the current plan later upgrades our shared plan lock.
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
    "workspace-manual-import-setup:" + workspace,
  ]);
  const ctx = (
    await db.query(
      `SELECT w.brand_id brand,w.organization_id organization,w.timezone,p.id profile,p.version,
       p.metadata->>'snapshot_hash' snapshot,rev.content_digest,rev.revision
     FROM signal_workspaces w JOIN brand_engagements e ON e.brand_id=w.brand_id AND e.status='approved'
     JOIN brand_engagement_brief_revisions rev ON rev.id=$2 AND rev.engagement_id=e.id AND rev.revision=e.approved_revision
     LEFT JOIN brand_os_profiles p ON p.brand_id=w.brand_id AND p.organization_id=w.organization_id AND p.status='active'
     WHERE w.id=$1 AND w.status='active' ORDER BY p.version DESC LIMIT 1`,
      [workspace, revision],
    )
  ).rows[0];
  if (!ctx || !config.channels.length) return "unavailable";
  if (!ctx.profile) return "missingProfile";
  if (!ctx.snapshot) return "missingSnapshot";
  const { brand, organization } = ctx;
  await lockSourceWork(db, workspace);
  const accounts = await lockSourceAccounts(db, workspace, recovering);
  if (!accounts.length) return "noAccount";
  if (accounts.length > 1) return "manyAccounts";
  // Serialize against reconcile and publication after locking the account.
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
    "signal-acquisition-plan:" + workspace,
  ]);
  // Compare timestamps in PostgreSQL (approval can differ by microseconds).
  // Keep the unpublished version as evidence and carry only the current plan.
  await db.query(
    `UPDATE signal_acquisition_plans d SET status='discarded',retired_by_user_id=$3,retired_at=clock_timestamp()
     FROM brand_engagements e JOIN brand_engagement_brief_revisions r
       ON r.engagement_id=e.id AND r.revision=e.approved_revision
     WHERE d.workspace_id=$1 AND d.status='draft' AND r.id=$2 AND e.brand_id=$4 AND e.status='approved'
       AND (d.created_at<e.approved_at OR d.brand_os_profile_version<$5)`,
    [workspace, revision, actor, brand, ctx.version],
  );
  const draft = await db.query("SELECT 1 FROM signal_acquisition_plans WHERE workspace_id=$1 AND status='draft'", [workspace]);
  const current = (
    await db.query(
      "SELECT id,plan_version,created_by_user_id FROM signal_acquisition_plans WHERE workspace_id=$1 AND status='current' FOR SHARE",
      [workspace],
    )
  ).rows[0];
  const existing = (
    await db.query(
      "SELECT id,status FROM data_sources WHERE workspace_id=$1 AND brand_id=$2 AND organization_id=$3 AND provider='monid' AND source_contract_version='signal-data-source-connector-v1'",
      [workspace, brand, organization],
    )
  ).rows;
  if (existing.length > 1 || (existing[0] && existing[0].status !== "active")) return "disabled";
  const source = existing[0]?.id ?? randomUUID();
  if (!existing.length) {
    await db.query(
      `INSERT INTO data_sources(id,workspace_id,organization_id,brand_id,source_type,provider,connection_method,name,source_contract_version,status,visibility)
    VALUES($1,$2,$3,$4,'social-listening','monid','api','Monid','signal-data-source-connector-v1','active','internal')`,
      [source, workspace, organization, brand],
    );
  }
  if (
    !(
      await db.query(
        "SELECT FROM signal_provenance_policy_bindings WHERE workspace_id=$1 AND data_source_id=$2 AND import_batch_id IS NULL",
        [workspace, source],
      )
    ).rowCount
  )
    await bindPolicy(
      db,
      workspace,
      organization,
      source,
      digest(["approved-monid-v1", workspace, source, accounts[0].id, revision, ctx.content_digest]),
    );
  await ensureSourceCategory(db,workspace,brand,organization);
  let entries = config.channels.map((c) => ({ network: c.network, include: c.versions[0]!.terms }));
  if (current) {
    const queries = (
      await db.query(
        `SELECT q.structured_terms terms,q.origin_reference_id origin,c.active,c.coverage_verified verified,
       (q.default_period_start::timestamp AT TIME ZONE q.timezone)<=$3::timestamptz
       AND ((q.default_period_end+1)::timestamp AT TIME ZONE q.timezone)>=$4::timestamptz covered FROM signal_acquisition_query_versions q
     JOIN signal_acquisition_slots s ON s.id=q.slot_id AND s.desired_state='active'
     LEFT JOIN signal_connector_connections c ON c.workspace_id=q.workspace_id AND c.query_id=q.id
     WHERE q.workspace_id=$1 AND q.plan_id=$2 AND q.status='current' AND q.provider_key='monid'`,
        [workspace, current.id, config.windows.at(-1)!.from, config.windows[0]!.until],
      )
    ).rows;
    if (queries.some((q) => q.active === false || q.verified === false)) return "disabled";
    // An operator's Monid connector may already cover the requested network.
    // Reuse it, including its reviewed terms, without manufacturing another grant.
    const manual = queries.filter((q) => !q.origin);
    entries = entries.filter((e) => !manual.some((q) => q.covered && q.terms.network === e.network));
    // A manual publication can inherit a generated query for the same
    // network. Reconcile even an empty remainder to retire that duplicate.
    if (!entries.length && !queries.some((q) => q.origin && manual.some(
      (m) => m.covered && m.terms.network === q.terms.network,
    ))) return null;
    if (
      queries.length - manual.length === entries.length &&
      entries.every((e) =>
        queries.some(
          (q) =>
            q.origin && q.covered && q.terms.network === e.network && JSON.stringify(q.terms.include) === JSON.stringify(e.include),
        ),
      )
    )
      return null;
  }
  // A second editor may have opened a draft while a pending approval was
  // waiting for its account. Only the worker may build around that edit.
  if (draft.rowCount && !recovering) return "draftBlocked";
  if (draft.rowCount) await db.query("SET CONSTRAINTS signal_one_open_draft DEFERRED");
  const plan = randomUUID();
  const { version, slots } = await acquisitionSequence(db,workspace);
  const subject = {id:workspace,organizationId:organization,subject:{id:brand}};
  const catalog = current ? null : await acquisitionCatalog(db,subject);
  const identity = catalog?.catalogDigest ?? digest([brand, ctx.snapshot]),
    key = digest([workspace, revision, entries, identity, source, current?.id]);
  async function operation(action: string, id: string) {
    await db.query(
      `INSERT INTO signal_governance_control_operations(workspace_id,actor_user_id,action,request_digest,idempotency_key,status)
      VALUES($1,$2,$3,$4,$4,'in_progress')`,
      [workspace, actor, action, id],
    );
  }
  async function complete(id: string, result: object) {
    await db.query(
      `UPDATE signal_governance_control_operations SET status='completed',result=$3,completed_at=clock_timestamp(),updated_at=clock_timestamp()
     WHERE workspace_id=$1 AND idempotency_key=$2 AND status='in_progress'`,
      [workspace, id, result],
    );
  }
  await operation("reconcile-acquisition-plan", key);
  await db.query(
    `INSERT INTO signal_acquisition_plans(id,workspace_id,plan_version,status,brand_os_profile_id,
   brand_os_profile_version,brand_os_digest,identity_catalog_digest,draft_digest,created_by_user_id,creation_idempotency_key,request_digest,supersedes_plan_id,
     acquisition_brief,acquisition_brief_contract_version,acquisition_brief_digest)
   SELECT $1,$2,$3,'draft',$4,$5,$6,coalesce(p.identity_catalog_digest,$7),$8,$9,$8,$8,p.id,
     p.acquisition_brief,p.acquisition_brief_contract_version,p.acquisition_brief_digest
   FROM (SELECT $10::uuid id) prior LEFT JOIN signal_acquisition_plans p ON p.id=prior.id AND p.workspace_id=$2`,
    [plan, workspace, version, ctx.profile, ctx.version, ctx.snapshot, identity, key, actor, current?.id],
  );
  const primary = current && (await carryAcquisition(db, workspace, current.id, plan, key));
  const slot = primary?.desired_state === "active" ? primary.id : randomUUID();
  if (catalog) {
    for (const item of buildDesiredSlots(subject,{...catalog,profile:{digest:ctx.snapshot}},[],plan,slots)) {
      await db.query(`INSERT INTO signal_acquisition_slots(id,workspace_id,plan_id,slot_key,slot_version,scope,entity_type,
        entity_id,entity_revision_digest,label,desired_state,position,reference_decision_id,definition_hash,created_by_user_id,supersedes_slot_id)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
        [item.scope==="primary_brand"?slot:randomUUID(),workspace,plan,item.slot_key,item.slot_version,item.scope,item.entity_type,
          item.entity_id,item.entity_revision_digest,item.label,item.desired_state,item.position,item.reference_decision_id,item.definition_hash,actor,item.supersedes_slot_id]);
    }
  } else if (!primary || primary.desired_state !== "active") {
    const head = primary ?? slots.get("primary-brand");
    await db.query(
      `INSERT INTO signal_acquisition_slots(id,workspace_id,plan_id,slot_key,slot_version,scope,entity_type,entity_id,
   entity_revision_digest,label,desired_state,position,definition_hash,created_by_user_id,supersedes_slot_id)
   SELECT $1,$2,$3,'primary-brand',$4,'primary_brand','brand',$5,$6,'Monid','active',1,$6,$7,
   $8`,
      [slot, workspace, plan, head ? head.slot_version + 1 : 1, brand, identity, actor, head?.id],
    );
  }
  for (const entry of entries) {
    const hash = digest([key, entry.network]),
      query = randomUUID();
    await operation("create-acquisition-query", hash);
    await db.query(
      `INSERT INTO signal_acquisition_query_versions(id,workspace_id,plan_id,slot_id,query_key,query_version,
     data_source_id,provider_key,provider_syntax_version,provider_schema_version,query_text_private,structured_terms,query_hash,
     definition_hash,cadence,default_period_start,default_period_end,timezone,status,effective_from,origin_kind,origin_reference_id,created_by_user_id,
     creation_idempotency_key,request_digest) VALUES($1,$2,$3,$4,$5,1,$6,'monid','keyword-v1','monid-v1',$7,
     $8,$9,$10,'manual',($11::timestamptz AT TIME ZONE $12)::date,($13::timestamptz AT TIME ZONE $12)::date,$12,'current',now(),'operator',$14,$15,$10,$10)`,
      [
        query,
        workspace,
        plan,
        slot,
        "query-sha256-" + digest([workspace, entry.network]).slice(7),
        source,
        entry.include.join(" OR "),
        entry,
        digest([entry]),
        hash,
        config.windows.at(-1)!.from,
        ctx.timezone,
        config.windows[0]!.until,
        revision,
        actor,
      ],
    );
    await complete(hash, { query });
  }
  if (current)
    await db.query(
      "UPDATE signal_acquisition_plans SET status='retired',retired_by_user_id=$2,retired_at=statement_timestamp(),effective_to=statement_timestamp() WHERE id=$1",
      [current.id, actor],
    );
  await db.query(
    `UPDATE signal_acquisition_plans SET status='current',definition_hash=draft_digest,
   effective_from=now(),promoted_at=now(),promoted_by_user_id=$2 WHERE id=$1`,
    [plan, actor],
  );
  if (draft.rowCount) await db.query("SET CONSTRAINTS signal_one_open_draft IMMEDIATE");
  await complete(key, { plan, origin: "brief", revision: ctx.revision });
  return primary?.desired_state === "retired" ? "activeSlotCreated" : null;
}

// After the engagement, session and workspace advisory lock, always lock
// source plans, closable runs, accounts, then the acquisition plan. Reserve
// starts at a run, advance at a source plan. Neither may wait in reverse.
// Sending/importing runs finish their current page independently. We only
// change plan state, never its key. NO KEY UPDATE serializes writers but
// lets settlement recheck the run's FK while holding the account.
export async function lockSourceWork(db: PoolClient, workspace: string) {
  await db.query(
    `SELECT FROM signal_source_plans WHERE workspace_id=$1 AND NOT state?'cancelled'
    ORDER BY revision_id FOR NO KEY UPDATE`,
    [workspace],
  );
  await db.query(
    `SELECT FROM signal_connector_runs WHERE workspace_id=$1 AND source_revision_id IS NOT NULL
    AND status IN ('queued','waiting','paused_budget','reconciliation_required') ORDER BY id FOR UPDATE`,
    [workspace],
  );
}

// Acquire accounts only for provisioning or a missing binding. The ordinary
// poll only reads connections. Dispatch and release lock their own account.
export async function lockSourceAccounts(db: PoolClient, workspace: string, recovering = false) {
  // Never interpret a skipped account as a missing one or pick the only
  // unlocked account when two accounts are eligible.
  const accounts = (
    await db.query(
      `WITH required AS MATERIALIZED (SELECT a.id
    FROM signal_connector_accounts a WHERE (a.provider='monid' AND a.active AND a.cycle_start<=now() AND a.cycle_end>now())
    OR EXISTS(SELECT FROM signal_connector_connections c WHERE c.workspace_id=$1 AND c.account_id=a.id)
    ), locked AS (
      SELECT a.id,a.provider='monid' AND a.active AND a.cycle_start<=now() AND a.cycle_end>now() eligible FROM signal_connector_accounts a JOIN required r ON r.id=a.id
      ORDER BY a.id FOR UPDATE OF a ${recovering ? "SKIP LOCKED" : ""}
    ) SELECT r.id,l.eligible,l.id locked FROM required r LEFT JOIN locked l ON l.id=r.id`,
      [workspace],
    )
  ).rows;
  if (accounts.some((a) => !a.locked)) throw Error("source_account_busy");
  return accounts.filter((a) => a.eligible);
}

export async function ensureSourceCategory(db:PoolClient,workspace:string,brand:string,organization:string){
  // Category identities are shared by the brand. Adding one after a native
  // analysis changes the parent's context digest and blocks incremental work.
  if ((await db.query(
    "SELECT FROM intelligence_entities WHERE brand_id=$1 AND entity_type='category' AND status='active' LIMIT 1",
    [brand],
  )).rowCount) return;
  // The native engine takes taxonomy before the workspace row. We already
  // hold the row, so never wait here. The next poll retries a busy brand.
  const workspaces = await db.query<{ id: string }>(
    "SELECT id FROM signal_workspaces WHERE brand_id=$1 AND organization_id=$2 ORDER BY id",
    [brand, organization],
  );
  for (const { id } of workspaces.rows) {
    const lock = await db.query("SELECT pg_try_advisory_xact_lock(hashtextextended($1,0)) AS acquired", [
      "signal-taxonomy:" + id + ":topic",
    ]);
    if (!lock.rows[0].acquired) return;
  }
  const native = await db.query(
    `SELECT 1 FROM signal_workspaces w JOIN signal_topic_catalog_executions e ON e.workspace_id=w.id
     WHERE w.brand_id=$1 AND w.organization_id=$2 AND e.input_contract='workspace-topic-engine-v1' LIMIT 1`,
    [brand, organization],
  );
  if (!native.rowCount) await ensureSignalSemanticResolutionCategoryIdentityV1(db, workspace);
}
