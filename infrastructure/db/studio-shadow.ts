import type { Pool } from "pg";

type Reader = Pick<Pool, "query">;

type ShadowModule = "brand_monitoring" | "mentions" | "topics_narratives";
type Target = {
  workspaceId: string;
  population: { id: string; version: number; definition_hash: string };
  legacyId: string | null;
  module: ShadowModule;
  filtersHash: string;
};

export function queueShadow(pool: Reader, target: Target, filters: unknown, request: unknown, dedupeKey: string) {
  return pool.query<{ id: string; status: string }>(`
      INSERT INTO signal_operational_shadow_requests (
        workspace_id, population_id, legacy_study_corpus_id, module,
        filters, filters_hash, request, dedupe_key,
        population_version, population_definition_hash
      ) VALUES (
        $1::uuid, $2::uuid, $3::uuid, $4,
        $5::jsonb, $6, $7::jsonb, $8,
        $9::int, $10
      )
      ON CONFLICT (dedupe_key) DO UPDATE SET
        status = CASE
          WHEN signal_operational_shadow_requests.status = 'failed'
            AND signal_operational_shadow_requests.attempt < 3 THEN 'pending'
          WHEN signal_operational_shadow_requests.status = 'processing'
            AND signal_operational_shadow_requests.locked_at < now() - interval '5 minutes'
            AND signal_operational_shadow_requests.attempt < 3 THEN 'pending'
          ELSE signal_operational_shadow_requests.status
        END,
        available_at = CASE
          WHEN signal_operational_shadow_requests.status IN ('failed', 'processing')
            THEN now()
          ELSE signal_operational_shadow_requests.available_at
        END,
        updated_at = now()
      WHERE signal_operational_shadow_requests.workspace_id = EXCLUDED.workspace_id
        AND signal_operational_shadow_requests.population_id = EXCLUDED.population_id
        AND signal_operational_shadow_requests.module = EXCLUDED.module
      RETURNING id::text, status
    `, [
      target.workspaceId,
      target.population.id,
      target.legacyId,
      target.module,
      JSON.stringify(filters),
      target.filtersHash,
      JSON.stringify(request),
      dedupeKey,
      target.population.version,
      target.population.definition_hash
    ]);
}

export function recoverShadow(pool: Reader, workspaceId: string) {
  return pool.query(`
    UPDATE signal_operational_shadow_requests
    SET status = CASE WHEN attempt >= 3 THEN 'dead_letter' ELSE 'failed' END,
        available_at = now(), locked_at = NULL,
        error_summary = jsonb_build_object(
          'failure_kind', 'processing_lease_expired',
          'error_name', 'stale_processing_lease'
        ),
        updated_at = now()
    WHERE workspace_id = $1::uuid
      AND status = 'processing'
      AND locked_at < now() - interval '5 minutes'
  `, [workspaceId]);
}

export function pendingShadow(pool: Reader, workspaceId: string, preferredRequestId?: string) {
  return pool.query<{ id: string }>(`
    SELECT id::text
    FROM signal_operational_shadow_requests
    WHERE workspace_id = $1::uuid
      AND status IN ('pending', 'failed')
      AND attempt < 3
      AND available_at <= now()
    ORDER BY CASE WHEN id = $2::uuid THEN 0 ELSE 1 END,
      available_at, created_at, id
    LIMIT 3
  `, [workspaceId, preferredRequestId ?? null]);
}

export function claimShadow(pool: Reader, workspaceId: string, requestId: string) {
  return pool.query<{
    id: string;
    workspace_id: string;
    population_id: string;
    legacy_study_corpus_id: string | null;
    module: ShadowModule;
    filters: unknown;
    request: Record<string, unknown>;
    population_version: number;
    population_definition_hash: string;
    attempt: number;
  }>(`
    UPDATE signal_operational_shadow_requests shadow_request
    SET status = 'processing', attempt = attempt + 1,
        locked_at = now(), error_summary = '{}'::jsonb, updated_at = now()
    WHERE shadow_request.id = $1::uuid AND shadow_request.workspace_id = $2::uuid
      AND shadow_request.status IN ('pending', 'failed')
      AND shadow_request.attempt < 3
      AND shadow_request.available_at <= now()
    RETURNING id::text, workspace_id::text, population_id::text,
      legacy_study_corpus_id::text, module, filters, request,
      population_version, population_definition_hash,
      attempt
  `, [requestId, workspaceId]);
}

// A previous attempt can finish after its lease was recovered. Never let it
// close or reschedule the new attempt, even for the same workspace.
type Lease = { workspace_id: string; id: string; attempt: number };

export function failShadow(pool: Reader, lease: Lease, terminal: boolean, failureKind: string, errorName: string) {
  return pool.query(`
        UPDATE signal_operational_shadow_requests
        SET status = $2,
            available_at = CASE WHEN $2 = 'failed' THEN now() + interval '30 seconds' ELSE available_at END,
            error_summary = jsonb_build_object(
              'failure_kind', $3::text,
              'error_name', $4::text
            ),
            locked_at = NULL, updated_at = now()
        WHERE id = $1::uuid AND status = 'processing' AND workspace_id = $5 AND attempt = $6
      `, [
        lease.id,
        terminal ? "dead_letter" : "failed",
        failureKind,
        errorName, lease.workspace_id, lease.attempt
      ]);
}

export function finishShadow(pool: Reader, lease: Lease, status: "completed" | "superseded", reason: string | null) {
  return pool.query(`
    UPDATE signal_operational_shadow_requests
    SET status = $2, completed_at = now(), locked_at = NULL,
        error_summary = CASE
          WHEN $3::text IS NULL THEN '{}'::jsonb
          ELSE jsonb_build_object(
            'failure_kind', 'authorization_or_authority_superseded',
            'error_name', $3::text
          )
        END,
        updated_at = now()
    WHERE id = $1::uuid AND status = 'processing' AND workspace_id = $4 AND attempt = $5
  `, [lease.id, status, reason, lease.workspace_id, lease.attempt]);
}

export function recordShadow(pool: Reader, target: Target, input: {
  state: "exact" | "correct_with_explained_legacy_differences" | "failed";
  contractViolationCount: number;
  unexplainedCount: number;
  differences: Record<string, number>;
  baselineSummary: Record<string, unknown>;
  legacySummary: Record<string, unknown>;
  durationMs: number;
}, governedSummary: Record<string, unknown>) {
  return pool.query(`
      INSERT INTO signal_operational_serving_shadow_results (
        workspace_id, population_id, legacy_study_corpus_id, module,
        filters_hash, population_version, population_definition_hash,
        state, contract_violation_count, unexplained_count,
        legacy_differences_by_scope, governed_summary, baseline_summary,
        legacy_summary, duration_ms
      ) VALUES (
        $1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7,
        $8, $9, $10, $11::jsonb, $12::jsonb, $13::jsonb, $14::jsonb, $15
      )
    `, [
      target.workspaceId,
      target.population.id,
      target.legacyId,
      target.module,
      target.filtersHash,
      target.population.version,
      target.population.definition_hash,
      input.state,
      input.contractViolationCount,
      input.unexplainedCount,
      JSON.stringify(input.differences),
      JSON.stringify(governedSummary),
      JSON.stringify(input.baselineSummary),
      JSON.stringify(input.legacySummary),
      input.durationMs
    ]);
}
