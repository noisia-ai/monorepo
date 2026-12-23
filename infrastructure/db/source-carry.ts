import type { PoolClient } from "pg";
import { sourceActor } from "./source-authority";

// The source, license, retention and provenance bindings remain workspace-owned.
// Carry the live slots and queries with their original hashes and lineage. Only
// Monid queries generated for a previous brief belong to this automation.
export async function carryAcquisition(db: PoolClient, workspace: string, current: string, plan: string, key: string) {
  const args = [workspace, current, plan, sourceActor];
  // A paused human slot may coexist with a newer, active Monid slot. Keep
  // both and map queries by slot identity, never by the shared key alone.
  const slots = await db.query<{
    id: string;
    slot_key: string;
    slot_version: number;
    desired_state: string;
    predecessor: string;
  }>(
    `WITH original AS MATERIALIZED (
      SELECT s.*,gen_random_uuid() new_id,head.previous_id,
        head.last_version+row_number() OVER (PARTITION BY s.slot_key ORDER BY s.slot_version) new_version
      FROM signal_acquisition_slots s
      CROSS JOIN LATERAL (SELECT h.id previous_id,h.slot_version last_version FROM signal_acquisition_slots h
        WHERE h.workspace_id=s.workspace_id AND h.slot_key=s.slot_key ORDER BY h.slot_version DESC LIMIT 1) head
      WHERE workspace_id=$1 AND plan_id=$2
      AND (NOT EXISTS(SELECT FROM signal_acquisition_slots n WHERE n.plan_id=s.plan_id AND n.slot_key=s.slot_key AND n.slot_version>s.slot_version)
        OR (desired_state='retired' AND EXISTS(SELECT FROM signal_acquisition_query_versions q WHERE q.slot_id=s.id AND q.status='current')))
    ), linked AS (
      SELECT original.*,coalesce(lag(new_id) OVER (PARTITION BY slot_key ORDER BY slot_version),
        previous_id) previous
      FROM original
    ), copied AS (
    INSERT INTO signal_acquisition_slots(id,workspace_id,plan_id,slot_key,slot_version,scope,entity_type,entity_id,
    entity_revision_digest,label,desired_state,position,definition_hash,created_by_user_id,supersedes_slot_id,reference_decision_id)
    SELECT new_id,workspace_id,$3,slot_key,new_version,scope,entity_type,entity_id,entity_revision_digest,
      label,desired_state,position,definition_hash,$4,previous,reference_decision_id
      FROM linked ORDER BY slot_key,new_version RETURNING id,slot_key,slot_version,desired_state)
    SELECT c.*,o.id predecessor FROM copied c JOIN original o ON o.new_id=c.id ORDER BY c.slot_version DESC`,
    args,
  );
  await db.query(
    `WITH carried AS (
    INSERT INTO signal_acquisition_query_versions(workspace_id,plan_id,slot_id,query_key,query_version,data_source_id,provider_key,
      provider_syntax_version,provider_schema_version,query_text_private,structured_terms,
      query_hash,definition_hash,cadence,default_period_start,default_period_end,timezone,
      status,effective_from,carried_from_query_version_id,origin_kind,origin_reference_id,
      generation_contract_version,generation_model,generation_pipeline_version,
      generation_prompt_template_digest,generation_context_digest,
      generation_construction_plan_digest,generation_validation_report_digest,
      generation_fallback_used,generation_fallback_reason,generation_study_reference_hash,
      generation_study_context_digest,generated_at,created_by_user_id,creation_idempotency_key,request_digest)
    SELECT q.workspace_id,$3,s.id,q.query_key,q.query_version,q.data_source_id,q.provider_key,
      q.provider_syntax_version,q.provider_schema_version,q.query_text_private,q.structured_terms,
      q.query_hash,q.definition_hash,q.cadence,q.default_period_start,q.default_period_end,q.timezone,
      q.status,q.effective_from,q.id,q.origin_kind,q.origin_reference_id,
      q.generation_contract_version,q.generation_model,q.generation_pipeline_version,
      q.generation_prompt_template_digest,q.generation_context_digest,
      q.generation_construction_plan_digest,q.generation_validation_report_digest,
      q.generation_fallback_used,q.generation_fallback_reason,q.generation_study_reference_hash,
      q.generation_study_context_digest,q.generated_at,$4,
      'sha256:'||encode(sha256(convert_to($5||chr(31)||q.id::text,'UTF8')),'hex'),q.request_digest
    FROM signal_acquisition_query_versions q JOIN unnest($6::uuid[],$7::uuid[]) s(predecessor,id) ON s.predecessor=q.slot_id
    WHERE q.workspace_id=$1 AND q.plan_id=$2 AND q.status='current'
      AND NOT(q.provider_key='monid' AND EXISTS(SELECT FROM brand_engagement_brief_revisions b WHERE b.id=q.origin_reference_id))
    RETURNING id,carried_from_query_version_id)
  INSERT INTO signal_connector_connections(workspace_id,organization_id,brand_id,account_id,data_source_id,query_id,binding_id,
    rights_hash,project_ref,coverage_verified,active,expires_at,revision,filters,auto_until,auto_actor,daily_grant,daily_until)
    SELECT c.workspace_id,c.organization_id,c.brand_id,c.account_id,c.data_source_id,q.id,c.binding_id,c.rights_hash,
       c.project_ref,c.coverage_verified,c.active AND coalesce(review.decision,'approved')='approved',
       c.expires_at,c.revision,c.filters,c.auto_until,c.auto_actor,c.daily_grant,c.daily_until
    FROM carried q JOIN signal_connector_connections c ON c.query_id=q.carried_from_query_version_id AND c.workspace_id=$1
    LEFT JOIN LATERAL (SELECT decision FROM signal_acquisition_query_review_events e WHERE e.workspace_id=c.workspace_id
      AND e.query_version_id=c.query_id ORDER BY event_sequence DESC LIMIT 1) review ON true`,
    [...args, key, slots.rows.map((s) => s.predecessor), slots.rows.map((s) => s.id)],
  );
  return slots.rows.find((s) => s.slot_key === "primary-brand");
}
