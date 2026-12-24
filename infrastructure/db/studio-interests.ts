import type { Pool } from "pg";

type Reader = Pick<Pool, "query">;
type Actor = { workspace_id: string; actor_user_id: string; term_key: string };
type Run = { workspaceId: string; runId: string; actorUserId: string };

export function readInterestStatusV2(pool: Reader, scope: Actor) {
  return pool.query<{ result: Record<string, unknown> }>(`SELECT
    (CASE WHEN owner.provider_contract_version=2
      THEN signal_interest_decision_status_v2(owner.id,$2::uuid)
      ELSE signal_interest_decision_status_v1(owner.id,$2::uuid) END)||jsonb_build_object(
      'classification_status',execution.status,
      'classification_processed_roots',execution.processed_roots,
      'classification_total_roots',execution.denominator,
      'classification_error_code',execution.error_code,
      'generation_status',generation.status,
      'prepared_batches',(SELECT count(*) FROM signal_interest_decision_batches_v1 batch
        WHERE batch.owner_id=owner.id AND batch.state='prepared'),
      'recoverable_batches',(SELECT count(*) FROM signal_interest_decision_batches_v1 batch
        WHERE batch.owner_id=owner.id AND batch.state='rejected'
          AND batch.last_error_code='provider_inventory_absent')) result
    FROM signal_interest_decision_owners_v1 owner
    JOIN signal_classification_generations generation ON generation.id=owner.generation_id AND generation.workspace_id=owner.workspace_id
    JOIN signal_topic_catalog_executions execution ON execution.generation_id=generation.id
      AND execution.workspace_id=owner.workspace_id
    WHERE owner.workspace_id=$1::uuid AND owner.actor_user_id=$2::uuid AND owner.term_key=$3
    ORDER BY owner.provider_contract_version DESC,owner.created_at DESC,owner.id DESC LIMIT 1`,
  [scope.workspace_id,scope.actor_user_id,scope.term_key]);
}

export function readInterestStatusV1(pool: Reader, scope: Actor) {
  return pool.query<{ result: Record<string, unknown> }>(`SELECT
    signal_interest_decision_status_v1(owner.id,$2::uuid)||jsonb_build_object(
      'classification_status',execution.status,
      'classification_processed_roots',execution.processed_roots,
      'classification_total_roots',execution.denominator,
      'classification_error_code',execution.error_code,
      'generation_status',generation.status) result
    FROM signal_interest_decision_owners_v1 owner
    JOIN signal_classification_generations generation ON generation.id=owner.generation_id AND generation.workspace_id=owner.workspace_id
    JOIN signal_topic_catalog_executions execution ON execution.generation_id=generation.id
      AND execution.workspace_id=owner.workspace_id
    WHERE owner.workspace_id=$1::uuid AND owner.actor_user_id=$2::uuid AND owner.term_key=$3
    ORDER BY owner.created_at DESC,owner.id DESC LIMIT 1`, [scope.workspace_id,scope.actor_user_id,scope.term_key]);
}

export function readInterestCandidate(pool: Reader, scope: { workspace_id: string }, generationId: string, termKey: string) {
  return pool.query<{ taxonomy_term_id: string; definition_digest: string;
      definition_revision: number; approved_memberships: string; approved_decisions: string }>(`
      SELECT topic->>'taxonomy_term_id' taxonomy_term_id,
       topic->'definition'->>'definition_digest' definition_digest,
       (topic->'definition'->>'definition_revision')::int definition_revision,
       count(DISTINCT assignment.canonical_root_id)::text approved_memberships,
       (SELECT count(DISTINCT original.canonical_root_id)::text FROM signal_classification_assignments original
         WHERE original.workspace_id=$1::uuid AND original.generation_id=generation.id
          AND original.taxonomy_term_id=term.id AND original.definition_digest=topic->'definition'->>'definition_digest'
          AND original.definition_revision=(topic->'definition'->>'definition_revision')::int
          AND original.disposition='approved' AND original.resolution_method IN ('model','human')
          AND signal_workspace_classification_assignment_current_v1(original,generation)
          AND NOT EXISTS (SELECT 1 FROM signal_classification_assignments correction
            WHERE correction.generation_id=generation.id AND correction.canonical_root_id=original.canonical_root_id
             AND correction.taxonomy_term_id=term.id AND correction.resolution_method='human'
             AND correction.disposition='rejected'
             AND signal_workspace_classification_assignment_current_v1(correction,generation))) approved_decisions
      FROM signal_classification_generations generation
      CROSS JOIN LATERAL jsonb_array_elements(generation.input_snapshot->'topics') topic
      JOIN taxonomy_terms term ON term.id=(topic->>'taxonomy_term_id')::uuid
       AND term.term_key=$3 AND term.status IN ('candidate','active')
       AND term.metadata->'topic'->>'definition_digest'=topic->'definition'->>'definition_digest'
       AND term.metadata->'topic'->>'definition_revision'=topic->'definition'->>'definition_revision'
       AND term.metadata->'topic'->>'lifecycle' IS DISTINCT FROM 'archived'
      LEFT JOIN signal_classification_assignments assignment ON assignment.generation_id=generation.id
       AND assignment.workspace_id=$1::uuid AND assignment.taxonomy_term_id=term.id
       AND EXISTS (SELECT 1 FROM signal_classification_generation_items item
        WHERE item.id=assignment.generation_item_id AND item.generation_id=generation.id
         AND item.canonical_root_id=assignment.canonical_root_id)
       AND EXISTS (SELECT 1 FROM mentions mention WHERE mention.id=assignment.canonical_root_id
        AND mention.workspace_id=$1::uuid AND mention.inclusion_status='included'
        AND mention.canonical_mention_id=mention.id)
       AND assignment.definition_digest=topic->'definition'->>'definition_digest'
       AND assignment.definition_revision=(topic->'definition'->>'definition_revision')::int
       AND assignment.disposition='approved' AND assignment.resolution_method IN ('model','human')
       AND signal_workspace_classification_assignment_current_v1(assignment,generation)
       AND NOT EXISTS (SELECT 1 FROM signal_classification_assignments correction
        WHERE correction.generation_id=generation.id AND correction.canonical_root_id=assignment.canonical_root_id
         AND correction.taxonomy_term_id=term.id AND correction.resolution_method='human'
         AND correction.disposition='rejected'
         AND signal_workspace_classification_assignment_current_v1(correction,generation))
       AND EXISTS (SELECT 1 FROM signal_mention_import_memberships path
        JOIN import_batches batch ON batch.id=path.import_batch_id AND batch.workspace_id=$1::uuid
         AND batch.data_source_id=path.data_source_id AND batch.status='completed'
        JOIN data_sources source ON source.id=batch.data_source_id AND source.workspace_id=$1::uuid AND source.status='active'
        JOIN signal_provenance_policy_bindings binding ON binding.workspace_id=$1::uuid
         AND binding.data_source_id=source.id AND binding.status='active' AND binding.effective_from<=now()
         AND (binding.effective_to IS NULL OR binding.effective_to>now())
         AND (binding.import_batch_id=batch.id OR binding.import_batch_id IS NULL)
        JOIN signal_licensing_policies license ON license.id=binding.licensing_policy_id AND license.workspace_id=$1::uuid
         AND license.status='active' AND license.effective_from<=now() AND (license.effective_to IS NULL OR license.effective_to>now())
        JOIN signal_retention_policies retention ON retention.id=binding.retention_policy_id AND retention.workspace_id=$1::uuid
         AND retention.status='active' AND retention.retention_state='allowed' AND retention.effective_from<=now()
         AND (retention.effective_to IS NULL OR retention.effective_to>now())
         AND (retention.retention_mode='indefinite' OR retention.retention_mode='until' AND retention.retain_until>now())
        JOIN mentions origin ON origin.id=path.mention_id AND origin.workspace_id=$1::uuid
        WHERE path.workspace_id=$1::uuid AND origin.canonical_mention_id=assignment.canonical_root_id
         AND EXISTS (SELECT 1 FROM signal_licensing_policy_usages usage WHERE usage.workspace_id=$1::uuid
          AND usage.licensing_policy_id=license.id AND usage.usage_purpose='client-derived-metrics' AND usage.decision='allowed')
         AND EXISTS (SELECT 1 FROM signal_licensing_policy_usages usage WHERE usage.workspace_id=$1::uuid
          AND usage.licensing_policy_id=license.id AND usage.usage_purpose='client-mention-list' AND usage.decision='allowed')
         AND EXISTS (SELECT 1 FROM signal_licensing_policy_usages usage WHERE usage.workspace_id=$1::uuid
          AND usage.licensing_policy_id=license.id AND usage.usage_purpose='client-text-or-excerpt' AND usage.decision='allowed'))
      WHERE generation.workspace_id=$1::uuid AND generation.id=$2::uuid
       AND generation.input_contract='workspace-topic-classification-v1'
       AND generation.status='ready' AND generation.finalized_digest IS NOT NULL
       AND generation.input_snapshot->>'interest_term_key'=$3
       AND jsonb_array_length(generation.input_snapshot->'topics')=1
       AND NOT EXISTS (SELECT 1 FROM signal_topic_consolidation_bindings binding
        JOIN signal_topic_consolidation_snapshots snapshot ON snapshot.id=binding.snapshot_id
         AND snapshot.workspace_id=binding.workspace_id
        CROSS JOIN LATERAL jsonb_array_elements(snapshot.catalog) concept
        WHERE binding.workspace_id=$1::uuid AND concept->>'term_key'=$3)
      GROUP BY topic,generation.id,term.id`, [scope.workspace_id, generationId, termKey]);
}

export function readSelectionDigest(pool: Reader, workspaceId: string, snapshotId: string) {
  return pool.query<{ snapshot_digest: string }>(
      "SELECT snapshot_digest FROM signal_topic_consolidation_snapshots WHERE id=$1::uuid AND workspace_id=$2::uuid",
      [snapshotId, workspaceId]);
}

export function readLatestResolution(pool: Reader, workspaceId: string) {
  return pool.query(`
    WITH latest AS (
      SELECT run.* FROM signal_semantic_resolution_runs run
      WHERE run.workspace_id=$1::uuid ORDER BY run.created_at DESC,run.id DESC LIMIT 1
    ), item_counts AS (
      SELECT count(*) FILTER(WHERE item.provider_result_status='succeeded')::int succeeded,
        count(*) FILTER(WHERE item.provider_result_status='errored')::int errored,
        count(*) FILTER(WHERE item.provider_result_status='canceled')::int canceled,
        count(*) FILTER(WHERE item.provider_result_status='expired')::int expired
      FROM latest LEFT JOIN signal_semantic_resolution_run_items item ON item.run_id=latest.id AND item.workspace_id=latest.workspace_id
    ), child_rows AS (
      SELECT child.run_id,jsonb_agg(jsonb_build_object(
        'ordinal',child.ordinal,'status',child.status,'item_count',child.item_count,
        'completed_items',child.completed_items,'failed_items',child.failed_items,
        'provider_status',child.provider_batch_status,
        'estimated_cost_usd',child.estimated_cost_usd::text,
        'reserved_cost_usd',child.reserved_cost_usd::text,
        'actual_cost_usd',child.actual_cost_usd::text,'error_code',child.error_code,
        'started_at',child.started_at,'completed_at',child.completed_at,
        'updated_at',child.updated_at
      ) ORDER BY child.ordinal) AS children
      FROM signal_semantic_resolution_child_batches child
      JOIN latest ON latest.id=child.run_id AND latest.workspace_id=child.workspace_id GROUP BY child.run_id
    ), outbox AS (
      SELECT count(*) FILTER(WHERE item.status IN ('pending','dispatching','dispatched','failed'))::int active,
        count(*) FILTER(WHERE item.status='dead_letter')::int dead_letter
      FROM latest LEFT JOIN signal_semantic_resolution_child_outbox item ON item.run_id=latest.id AND item.workspace_id=latest.workspace_id
    )
    SELECT latest.id::text AS run_id,latest.status,latest.model_version,
      latest.pricing_version,latest.total_items,latest.completed_items,latest.failed_items,
      latest.child_batch_count,latest.completed_child_batch_count,
      latest.failed_child_batch_count,latest.canceled_child_batch_count,
      latest.estimated_cost_usd::text,latest.actual_cost_usd::text,
      latest.budget_cap_usd::text AS hard_cap_usd,
      greatest(COALESCE(latest.hard_cap_micro_usd,0)-COALESCE((
        SELECT sum(child.reserved_cost_micro_usd) FROM signal_semantic_resolution_child_batches child
        WHERE child.run_id=latest.id AND child.workspace_id=latest.workspace_id
      ),0),0)::text AS hard_cap_headroom_micro_usd,
      item_counts.succeeded AS provider_succeeded_items,item_counts.errored AS provider_errored_items,
      item_counts.canceled AS provider_canceled_items,item_counts.expired AS provider_expired_items,
      COALESCE(child_rows.children,'[]'::jsonb) AS children,
      outbox.active AS active_outbox_count,outbox.dead_letter AS dead_letter_count,
      latest.cancellation_requested_at::text,latest.next_policy_transition_at::text,
      latest.error_code,latest.created_at::text,latest.started_at::text,
      latest.completed_at::text,latest.updated_at::text
    FROM latest CROSS JOIN item_counts CROSS JOIN outbox
    LEFT JOIN child_rows ON child_rows.run_id=latest.id
  `,[workspaceId]);
}

export function cancelResolution(pool: Reader, args: Run, key: string) {
  return pool.query<{status:string}>(`
    SELECT request_cancel_signal_semantic_resolution_run_v1(
      $1::uuid,$2::uuid,$3::uuid,$4
    ) AS status
  `,[args.workspaceId,args.runId,args.actorUserId,key]);
}

export function resumeResolution(pool: Reader, args: Run & { childOrdinal: number }, key: string) {
  return pool.query<{replayed:boolean}>(`
    SELECT resumed.replayed FROM signal_semantic_resolution_child_batches child
    CROSS JOIN LATERAL resume_signal_semantic_resolution_child_v1(
      $1::uuid,$2::uuid,child.id,$3::uuid,$4
    ) resumed
    WHERE EXISTS (SELECT 1 FROM signal_semantic_resolution_runs parent
      WHERE parent.id=child.run_id AND parent.workspace_id=child.workspace_id)
      AND child.run_id=$2::uuid AND child.workspace_id=$1::uuid AND child.ordinal=$5::int
  `,[args.workspaceId,args.runId,args.actorUserId,key,args.childOrdinal]);
}
