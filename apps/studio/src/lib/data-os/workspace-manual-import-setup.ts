import { createHash } from "node:crypto";

import { resolveWorkspaceImportStorageV1 } from "./workspace-import-storage";
import { pool } from "@/lib/db";
import type { SignalBrandPolicyQueryable } from "@/lib/data-os/signal-governed-brand-policy";
import type { ResolvedSignalWorkspace, SignalWorkspaceUser } from "@/lib/data-os/signal-workspace";
import { createWorkspaceConnectorSourceProductV1 } from "@/lib/data-os/workspace-ingestion";
import {
  beginSignalProductOperationV1,
  completeSignalProductOperationV1
} from "@/lib/data-os/signal-product-operation";
import {
  executeSignalGovernanceControlCommandV1
} from "@/lib/data-os/signal-governance-control-plane";
import {
  activateSignalDataGovernanceObjectV1,
  ensureSignalLicensingPolicyDraftV1,
  ensureSignalProvenancePolicyBindingDraftV1,
  ensureSignalQualityPolicyDraftV1,
  ensureSignalRetentionPolicyDraftV1
} from "@/lib/data-os/signal-data-governance";
import {
  loadSignalAcquisitionPlanV1,
  promoteSignalAcquisitionPlanV1,
  reconcileSignalAcquisitionPlanDraftV1
} from "@/lib/data-os/signal-acquisition-plan";
import {
  WORKSPACE_MANUAL_IMPORT_SETUP_VERSION,
  manualImportUsageDecisionsV1,
  type WorkspaceManualImportSetupInputV1
} from "@/lib/data-os/workspace-manual-import-contract";

type Context = {
  queryable: SignalBrandPolicyQueryable;
  workspace: ResolvedSignalWorkspace;
  actor: SignalWorkspaceUser;
  access: "manual-import";
};

export class WorkspaceManualImportSetupError extends Error {
  /** `blockers` says what still keeps the plan from receiving files, in the plan's own codes, so the screen can tell. */
  constructor(public readonly code: string, public readonly status = 409, public readonly blockers: readonly string[] = []) { super(code); }
}

export async function loadWorkspaceManualImportSetupV1(args: Context) {
  const identity = await args.queryable.query<{ category_name: string | null; suggested: string | null }>(`
      SELECT CASE WHEN count(entity.id)=1 THEN min(entity.canonical_name) END category_name,
        brand.industry suggested
      FROM brands brand LEFT JOIN intelligence_entities entity
        ON entity.brand_id=brand.id AND entity.organization_id=brand.organization_id
        AND entity.entity_type='category' AND entity.status='active'
      WHERE brand.id=$1::uuid AND brand.organization_id=$2::uuid
      GROUP BY brand.id
    `, [args.workspace.subject.id, args.workspace.organizationId]);
  const sources = await args.queryable.query<{ source_key: string; name: string; external_ai_processing: boolean }>(`
      SELECT source.source_key,source.name,
        EXISTS(SELECT 1 FROM signal_licensing_policy_usages usage
          WHERE usage.licensing_policy_id=binding.licensing_policy_id
            AND usage.usage_purpose='llm-processing' AND usage.decision='allowed') external_ai_processing
      FROM data_sources source
      JOIN signal_provenance_policy_bindings binding ON binding.data_source_id=source.id
        AND binding.workspace_id=source.workspace_id AND binding.import_batch_id IS NULL
        AND binding.status='active' AND binding.effective_from<=clock_timestamp()
        AND (binding.effective_to IS NULL OR binding.effective_to>clock_timestamp())
      JOIN signal_quality_policies quality ON quality.id=binding.quality_policy_id
        AND quality.workspace_id=source.workspace_id AND quality.status='active'
        AND quality.effective_from<=clock_timestamp()
        AND (quality.effective_to IS NULL OR quality.effective_to>clock_timestamp())
      JOIN signal_retention_policies retention ON retention.id=binding.retention_policy_id
        AND retention.workspace_id=source.workspace_id AND retention.status='active'
        AND retention.retention_state='allowed' AND retention.effective_from<=clock_timestamp()
        AND (retention.effective_to IS NULL OR retention.effective_to>clock_timestamp())
        AND (retention.retain_until IS NULL OR retention.retain_until>clock_timestamp())
      JOIN signal_licensing_policies licensing ON licensing.id=binding.licensing_policy_id
        AND licensing.workspace_id=source.workspace_id AND licensing.status='active'
        AND licensing.effective_from<=clock_timestamp()
        AND (licensing.effective_to IS NULL OR licensing.effective_to>clock_timestamp())
      WHERE source.workspace_id=$1::uuid AND source.status='active'
        AND source.source_contract_version='signal-data-source-connector-v1'
        AND source.role->>'manual_import_setup'=$2
        AND (SELECT count(*) FROM signal_licensing_policy_usages usage
          WHERE usage.licensing_policy_id=licensing.id AND usage.decision='allowed'
            AND usage.usage_purpose IN ('internal-qa','client-derived-metrics','client-mention-list','client-text-or-excerpt'))=4
      ORDER BY source.created_at,source.id
    `, [args.workspace.id, WORKSPACE_MANUAL_IMPORT_SETUP_VERSION]);
  const plan = await loadSignalAcquisitionPlanV1(args);
  let storageReady = false;
  try { resolveWorkspaceImportStorageV1(); storageReady = true; } catch { /* Expose configuration state, never credentials. */ }
  // A draft is an editing surface; it does not revoke an otherwise valid current plan.
  const currentSlots = await args.queryable.query<{ slot_key: string; scope: "primary_brand" | "competitor" | "category" | "reference"; label: string }>(`
    SELECT slot_key,scope,label FROM (
      SELECT DISTINCT ON (slot.slot_key) slot.slot_key,slot.scope,slot.label,slot.desired_state,slot.position
      FROM signal_acquisition_slots slot JOIN signal_acquisition_plans plan ON plan.id=slot.plan_id
        AND plan.workspace_id=slot.workspace_id
      WHERE slot.workspace_id=$1::uuid AND plan.status='current'
      ORDER BY slot.slot_key,slot.slot_version DESC
    ) latest WHERE desired_state='active' ORDER BY position,slot_key
  `, [args.workspace.id]);
  const configured = Boolean(plan.current_plan) && plan.readiness.ready_for_import && sources.rows.length > 0;
  return {
    contract_version: WORKSPACE_MANUAL_IMPORT_SETUP_VERSION,
    category_name: identity.rows[0]?.category_name ?? null,
    category_name_suggested: identity.rows[0]?.suggested ?? null,
    sources: sources.rows,
    slots: currentSlots.rows,
    plan_state: plan.state,
    needs_plan_update: !plan.current_plan || plan.current_plan.blockers.length > 0,
    plan_blockers: plan.current_plan?.blockers ?? plan.readiness.blockers,
    configured,
    storage_ready: storageReady,
    ready_for_import: configured && storageReady,
    external_ai_processing: sources.rows.length === 1 ? sources.rows[0]!.external_ai_processing : null,
    timezone: args.workspace.timezone,
    import_url: `/api/data-os/signal/${args.workspace.id}/acquisition-plan/imports`
  };
}

export function loadWorkspaceManualImportSetupProductV1(args: Omit<Context, "queryable">) {
  return loadWorkspaceManualImportSetupV1({ ...args, queryable: pool });
}

export async function prepareWorkspaceManualImportV1(args: Context & {
  idempotencyKey: string;
  input: WorkspaceManualImportSetupInputV1;
}) {
  // The existing operation record owns the entire setup. A retry cannot create
  // another connector, replace rights, or promote another acquisition plan.
  const operation = await beginSignalProductOperationV1<Awaited<ReturnType<typeof loadWorkspaceManualImportSetupV1>> & { source_key: string }>({
    ...args, action: "create-source", input: args.input
  });
  if (operation.replay) return { ...await loadWorkspaceManualImportSetupV1(args), source_key: operation.replay.source_key };
  await args.queryable.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
    `workspace-manual-import-setup:${args.workspace.id}`
  ]);
  const stepKey = (step: string) => hash(`${operation.key}:${step}`);
  const categories = await args.queryable.query<{ canonical_name: string }>(`
    SELECT canonical_name FROM intelligence_entities
    WHERE organization_id=$1::uuid AND brand_id=$2::uuid
      AND entity_type='category' AND status='active' FOR UPDATE
  `, [args.workspace.organizationId, args.workspace.subject.id]);
  if (categories.rows.length > 1 || (categories.rows[0]
    && categories.rows[0].canonical_name.toLocaleLowerCase("und") !== args.input.category_name.toLocaleLowerCase("und"))) {
    throw new WorkspaceManualImportSetupError("category_identity_conflict");
  }
  if (categories.rows.length === 0) {
    await executeSignalGovernanceControlCommandV1({ ...args, idempotencyKey: stepKey("category"), command: {
      action: "upsert-identity", entity_type: "category", canonical_name: args.input.category_name, external_id: null
    } });
  }
  // Someone who set up their searches first already has a draft plan and, with it, the connector those searches
  // use. That connector is this setup's source: its rights are recorded on it, instead of on a second source that no
  // search of the plan uses. With none, or with several to choose from, the source is created as named here.
  const before = await loadSignalAcquisitionPlanV1(args);
  const evidence = (key:string) => hash(JSON.stringify({ contract_version: WORKSPACE_MANUAL_IMPORT_SETUP_VERSION,
    actor_id: args.actor.id, source_key: key, rights: args.input.rights }));
  const existing = before.current_plan ? await loadWorkspaceManualImportSetupV1(args) : null;
  if (existing?.configured) for (const item of existing.sources) {
    if (item.name !== args.input.source_name) continue;
    const same = await args.queryable.query(`SELECT FROM data_sources s
      JOIN signal_provenance_policy_bindings b ON b.data_source_id=s.id AND b.workspace_id=s.workspace_id
      JOIN signal_licensing_policies l ON l.id=b.licensing_policy_id AND l.workspace_id=s.workspace_id
      JOIN signal_retention_policies r ON r.id=b.retention_policy_id AND r.workspace_id=s.workspace_id
      WHERE s.workspace_id=$1 AND s.source_key=$2 AND s.provider=$3 AND b.import_batch_id IS NULL
        AND b.status='active' AND l.status='active' AND r.status='active'
        AND l.approval_evidence_hash=$4 AND r.approval_evidence_hash=$4`,
      [args.workspace.id,item.source_key,args.input.provider,evidence(item.source_key)]);
    if (same.rows.length) {
      const current = await args.queryable.query(`SELECT FROM signal_acquisition_plans
        WHERE workspace_id=$1 AND status='current' AND plan_version=$2 FOR SHARE`,
        [args.workspace.id, before.current_plan!.version]);
      if (!current.rows.length) throw new WorkspaceManualImportSetupError("acquisition_setup_blocked");
      const result = {...await loadWorkspaceManualImportSetupV1(args),source_key:item.source_key};
      if (!result.configured || !result.sources.some(s => s.source_key === item.source_key)) {
        throw new WorkspaceManualImportSetupError("acquisition_setup_blocked");
      }
      await completeSignalProductOperationV1({ queryable: args.queryable, workspaceId: args.workspace.id, key: operation.key, result });
      return result;
    }
  }
  const made = !before.current_plan && before.draft_plan ? await args.queryable.query<{ source_key: string }>(`
    SELECT source_key FROM data_sources
    WHERE workspace_id=$1::uuid AND source_contract_version='signal-data-source-connector-v1'
      AND provider=$2 AND connection_method='manual-csv' AND status='active' FOR UPDATE
  `, [args.workspace.id, args.input.provider]) : { rows: [] };
  const source: { source_key: string } = made.rows.length === 1 ? made.rows[0]! : await createWorkspaceConnectorSourceProductV1({
    ...args, idempotencyKey: stepKey("connector"), input: {
      contract_version: "signal-data-source-connector-v1", name: args.input.source_name,
      provider: args.input.provider, source_type: "social-listening", connection_method: "manual-csv"
    }
  });
  const sourceRow = await args.queryable.query<{ id: string }>(`
    UPDATE data_sources SET role=role||jsonb_build_object('manual_import_setup',$3::text)
    WHERE workspace_id=$1::uuid AND source_key=$2
      AND source_contract_version='signal-data-source-connector-v1' RETURNING id::text
  `, [args.workspace.id, source.source_key, WORKSPACE_MANUAL_IMPORT_SETUP_VERSION]);
  const sourceId = sourceRow.rows[0]?.id;
  if (!sourceId) throw new WorkspaceManualImportSetupError("connector_not_found");

  const policyKey = `manual-${sourceId}`;
  const shared = { queryable: args.queryable, organizationId: args.workspace.organizationId, actor: args.actor, access: args.access };
  const definition = { workspace_id: args.workspace.id, policy_key: policyKey, policy_version: 1 };
  const evidenceHash = evidence(source.source_key);
  const quality = await ensureSignalQualityPolicyDraftV1({ ...shared, idempotencyKey: stepKey("quality"), definition: {
    ...definition, min_quality_score: null, required_quality_flags: [], forbidden_quality_flags: [],
    canonical_root_disposition: "evaluate"
  } });
  const retention = await ensureSignalRetentionPolicyDraftV1({ ...shared, idempotencyKey: stepKey("retention"), definition: {
    ...definition, retention_state: "allowed", retention_mode: args.input.rights.retention_until ? "until" : "indefinite",
    retain_until: args.input.rights.retention_until, expiry_action: "block_use", approval_evidence_hash: evidenceHash
  } });
  const licensing = await ensureSignalLicensingPolicyDraftV1({ ...shared, idempotencyKey: stepKey("licensing"), definition: {
    ...definition, approval_evidence_hash: evidenceHash, usages: [...manualImportUsageDecisionsV1(args.input)]
  } });
  for (const [kind, policy] of [["quality-policy", quality], ["retention-policy", retention], ["licensing-policy", licensing]] as const) {
    await activateSignalDataGovernanceObjectV1({ queryable: args.queryable, workspaceId: args.workspace.id,
      actor: args.actor, access: args.access, objectKind: kind, objectId: policy.policy_id, idempotencyKey: stepKey(`activate-${kind}`) });
  }
  const binding = await ensureSignalProvenancePolicyBindingDraftV1({
    queryable: args.queryable, actor: args.actor, access: args.access, idempotencyKey: stepKey("binding"), definition: {
      workspace_id: args.workspace.id, data_source_id: sourceId, import_batch_id: null, binding_version: 1,
      quality_policy_id: quality.policy_id, retention_policy_id: retention.policy_id, licensing_policy_id: licensing.policy_id
    }
  });
  await activateSignalDataGovernanceObjectV1({ queryable: args.queryable, workspaceId: args.workspace.id,
    actor: args.actor, access: args.access, objectKind: "provenance-binding", objectId: binding.binding_id, idempotencyKey: stepKey("activate-binding") });

  let plan = await loadSignalAcquisitionPlanV1(args);
  if (!plan.current_plan || plan.current_plan.blockers.length) {
    // A draft that someone began on Searches is finished here, not refused: this setup has just given it its
    // category and its source's rights, which nothing else in the product gives. A draft that is not ready yet, or no
    // draft at all, is brought up to date with the brand first. It becomes the plan only if nothing blocks it, and
    // whatever still does is told to the person: a refusal that only says "retry" leaves them with no way out.
    const began = Boolean(plan.draft_plan);
    const previous = plan.current_plan?.version;
    if (previous) {
      // Never publish somebody's draft or replace a query while work is still in flight.
      if (began) throw new WorkspaceManualImportSetupError("acquisition_setup_blocked",409,plan.current_plan!.blockers);
      await lockImportConnections(args, previous);
    }
    if (!plan.draft_plan || !plan.readiness.ready_to_promote) {
      plan = await reconcileSignalAcquisitionPlanDraftV1({ ...args, idempotencyKey: stepKey("plan"),
        expectedCurrentVersion: plan.current_plan?.version ?? null, expectedBrandOsRevision: null });
    }
    const draft = plan.draft_plan;
    if (!draft || !plan.readiness.ready_to_promote) {
      throw new WorkspaceManualImportSetupError("acquisition_setup_blocked", 409, plan.readiness.blockers);
    }
    const clock = await args.queryable.query<{ now: string }>("SELECT clock_timestamp()::text AS now");
    await promoteSignalAcquisitionPlanV1({ ...args, idempotencyKey: stepKey("activate-plan"),
      expectedDraftVersion: draft.version, expectedDraftRevision: draft.draft_revision, expectedDraftDigest: draft.draft_digest,
      effectiveFrom: clock.rows[0]!.now, evidence: began
        ? "Manual CSV setup: the draft the team prepared on Searches becomes the plan as it stands, with the queries a person reviewed; no semantic attribution is granted."
        : "Manual CSV setup: current Brand OS identities define capture slots; query evidence remains unavailable and no semantic attribution is granted."
    });
    if (previous) await carryImportConnections(args, previous, draft.version);
  }
  const result = { ...await loadWorkspaceManualImportSetupV1(args), source_key: source.source_key };
  if (!result.configured) throw new WorkspaceManualImportSetupError("acquisition_setup_blocked");
  await completeSignalProductOperationV1({ queryable: args.queryable, workspaceId: args.workspace.id, key: operation.key, result });
  return result;
}

// Reserve locks a run, then the account, then the acquisition plan. A page
// already in flight must keep its target. Never wait for a run behind its account.
async function lockImportConnections({queryable, workspace}: Context, version: number) {
  const params = [workspace.id, version];
  await queryable.query(`SELECT FROM signal_source_plans WHERE workspace_id=$1 AND NOT state?'cancelled'
    ORDER BY revision_id FOR NO KEY UPDATE`, [workspace.id]);
  const open = `SELECT FROM signal_connector_runs r
    JOIN signal_acquisition_query_versions q ON q.id=r.query_id AND q.workspace_id=r.workspace_id
    JOIN signal_acquisition_plans p ON p.id=q.plan_id AND p.workspace_id=q.workspace_id
    WHERE r.workspace_id=$1 AND p.plan_version=$2 AND p.status='current'
      AND r.status NOT IN ('empty','accepted','partial','failed') ORDER BY r.id LIMIT 1`;
  if ((await queryable.query(open+" FOR SHARE OF r", params)).rows.length) {
    throw new WorkspaceManualImportSetupError("acquisition_setup_blocked");
  }
  await queryable.query(`SELECT FROM signal_connector_accounts a WHERE EXISTS (
      SELECT FROM signal_connector_connections c
      JOIN signal_acquisition_query_versions q ON q.id=c.query_id AND q.workspace_id=c.workspace_id
      JOIN signal_acquisition_plans p ON p.id=q.plan_id AND p.workspace_id=q.workspace_id
      WHERE c.workspace_id=$1 AND p.plan_version=$2 AND p.status='current' AND q.status='current'
        AND c.active AND c.account_id=a.id
    ) ORDER BY a.id FOR KEY SHARE OF a`, params);
  const current = await queryable.query(`SELECT FROM signal_acquisition_plans
    WHERE workspace_id=$1 AND plan_version=$2 AND status='current' FOR UPDATE`, params);
  // A scheduler may have committed a new run before we acquired its account.
  if (!current.rows.length || (await queryable.query(open, params)).rows.length) {
    throw new WorkspaceManualImportSetupError("acquisition_setup_blocked");
  }
}

// Older automatic plans were sealed before the category existed. Only an
// exact copy from this transaction's reconciliation may inherit a connection.
// Keep historical rows and their foreign keys untouched.
async function carryImportConnections(args: Context, previous: number, version: number) {
  const copied = await args.queryable.query<{prior:string;query:string|null}>(`
    WITH originals AS (
      SELECT c.*, q.definition_hash, q.query_hash, q.provider_key
      FROM signal_acquisition_plans p JOIN signal_acquisition_query_versions q ON q.plan_id=p.id AND q.workspace_id=p.workspace_id
      JOIN signal_connector_connections c ON c.query_id=q.id AND c.workspace_id=p.workspace_id AND c.data_source_id=q.data_source_id
      WHERE p.workspace_id=$1 AND p.plan_version=$2 AND p.status='retired' AND q.status='current' AND c.active
      FOR SHARE OF c
    ), copies AS (
      INSERT INTO signal_connector_connections(workspace_id,organization_id,brand_id,account_id,data_source_id,query_id,binding_id,
        rights_hash,project_ref,coverage_verified,active,expires_at,revision,filters,auto_until,auto_actor,daily_grant,daily_until,source_revision_id)
      SELECT c.workspace_id,c.organization_id,c.brand_id,c.account_id,c.data_source_id,q.id,c.binding_id,c.rights_hash,
        c.project_ref,c.coverage_verified,c.active,c.expires_at,c.revision,c.filters,c.auto_until,c.auto_actor,c.daily_grant,c.daily_until,c.source_revision_id
      FROM originals c JOIN signal_acquisition_query_versions q ON q.workspace_id=c.workspace_id AND q.carried_from_query_version_id=c.query_id
        AND q.data_source_id=c.data_source_id AND q.definition_hash=c.definition_hash AND q.query_hash=c.query_hash AND q.provider_key=c.provider_key
      JOIN signal_acquisition_plans p ON p.id=q.plan_id AND p.workspace_id=q.workspace_id
      WHERE p.plan_version=$3 AND p.status='current' AND q.status='current'
      RETURNING query_id
    ) SELECT c.query_id prior, mapped.query_id query FROM originals c LEFT JOIN (
      SELECT q.carried_from_query_version_id, copies.query_id FROM copies JOIN signal_acquisition_query_versions q ON q.id=copies.query_id
    ) mapped ON mapped.carried_from_query_version_id=c.query_id`,[args.workspace.id,previous,version]);
  if (copied.rows.some(row=>!row.query)) throw new WorkspaceManualImportSetupError("acquisition_setup_blocked");
  if (!copied.rows.length) return;
  const mapping = Object.fromEntries(copied.rows.map(row=>[row.prior,row.query]));
  await args.queryable.query(`UPDATE signal_source_plans p SET state=state || jsonb_build_object(
    'planVersion',$3::int,'targets',(SELECT jsonb_object_agg(t.key,t.value || jsonb_build_object(
      'query',$4::jsonb->>(t.value->>'query'),'version',$3::int)) FROM jsonb_each(p.state->'targets') t))
    WHERE workspace_id=$1 AND NOT state?'cancelled' AND state->>'planVersion'=$2
      AND state->'targets'<>'{}'::jsonb AND NOT EXISTS (
        SELECT FROM jsonb_each(p.state->'targets') t WHERE NOT ($4::jsonb ? (t.value->>'query'))
      )`,[args.workspace.id,String(previous),version,mapping]);
}

export async function prepareWorkspaceManualImportInTransactionV1(args: Omit<Parameters<typeof prepareWorkspaceManualImportV1>[0], "queryable">) {
  for (let attempt = 0; ; attempt++) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN ISOLATION LEVEL SERIALIZABLE");
      const result = await prepareWorkspaceManualImportV1({ ...args, queryable: client });
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      if (attempt < 2 && error && typeof error === "object" && "code" in error && error.code === "40001") continue;
      throw error;
    } finally { client.release(); }
  }
}

function hash(value: string) { return `sha256:${createHash("sha256").update(value).digest("hex")}`; }

export type WorkspaceManualImportSetupV1 = Awaited<ReturnType<typeof loadWorkspaceManualImportSetupV1>>;
