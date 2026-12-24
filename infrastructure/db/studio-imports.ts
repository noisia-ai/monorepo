import type { SignalAcquisitionQueryUnavailableReasonV2 } from "@noisia/query-engine";
import type { Pool } from "pg";

type Reader = Pick<Pool, "query">;

export type WorkspaceAsyncImportStatusV1 =
  | "queued" | "processing" | "completed" | "failed";


export type WorkspaceImportRow = {
  resolved?:boolean;
  id: string;workspace_id: string;data_source_id: string;status: WorkspaceAsyncImportStatusV1;
  source_key?: string;source_name?: string;
  ingestion_phase: string;source_file_name: string | null;source_file_hash: string | null;
  storage_bucket: string | null;storage_object_key: string | null;
  storage_part_count: number | null;storage_part_size_bytes: string | number | null;
  expected_file_size_bytes: string | number | null;processed_bytes: string | number;
  progress_record_count: number;record_count: number | null;included_count: number | null;
  excluded_count: number | null;duplicate_count: number | null;failure_code: string | null;
  failure_detail: unknown;worker_job_id: string | null;supersedes_import_batch_id: string | null;
  storage_source_import_batch_id: string | null;storage_content_hash: string | null;
  processing_metrics: Record<string,unknown>;
  created_at: Date;updated_at: Date;processing_started_at: Date | null;
  completed_at: Date | null;failed_at: Date | null;outbox_status: string | null;
  outbox_attempt_count: number | null;
  acquisition_contract_version: string | null;
  acquisition_slot_key: string | null;acquisition_query_version: number | null;
  acquisition_query_evidence_class: "provider_verified"|"operator_attested"|"unavailable"|null;
  acquisition_query_evidence_reason: SignalAcquisitionQueryUnavailableReasonV2|null;
  acquisition_query_evidence_attested_at: Date|string|null;
  capture_period_start: Date | string | null;capture_period_end: Date | string | null;
  capture_timezone: string | null;
  observed_period_start:string|null;observed_period_end:string|null;
  observed_languages:string[]|null;observed_countries:string[]|null;observed_platforms:string[]|null;
  declared_countries:string[];declared_languages:string[];
};

export function findWorkspaceConnector(pool: Reader, workspaceId: string, sourceKey: string) {
  return pool.query<{id:string;source_key:string}>(`
    SELECT id::text,source_key FROM data_sources
    WHERE workspace_id=$1::uuid AND source_key=$2
      AND source_contract_version='signal-data-source-connector-v1' AND status='active'
  `,[workspaceId,sourceKey]);
}

export function findImportConnector(pool: Reader, workspaceId: string, importBatchId: string) {
  return pool.query<{id:string;source_key:string}>(`
    SELECT source.id::text,source.source_key
    FROM import_batches batch JOIN data_sources source ON source.id=batch.data_source_id
      AND source.workspace_id=batch.workspace_id
    WHERE batch.connector_run_id IS NULL AND batch.workspace_id=$1::uuid AND batch.id=$2::uuid
      AND batch.acquisition_contract_version IN ('signal-acquisition-import-v1','signal-acquisition-import-v2')
      AND source.source_contract_version='signal-data-source-connector-v1'
  `,[workspaceId,importBatchId]);
}

export function readWorkspaceImport(pool: Reader, workspaceId: string, importBatchId: string) {
  return pool.query<WorkspaceImportRow>(`
    SELECT batch.*,batch.capture_period_start::text AS capture_period_start,
      batch.capture_period_end::text AS capture_period_end,
      outbox.status AS outbox_status,outbox.attempt_count AS outbox_attempt_count,
      slot.slot_key AS acquisition_slot_key,query.query_version AS acquisition_query_version,
      observed.period_start AS observed_period_start,observed.period_end AS observed_period_end,
      observed.languages AS observed_languages,observed.countries AS observed_countries,
      observed.platforms AS observed_platforms,
      COALESCE(plan.acquisition_brief->'countries','[]'::jsonb) AS declared_countries,
      COALESCE(plan.acquisition_brief->'languages','[]'::jsonb) AS declared_languages
    FROM import_batches batch
    LEFT JOIN signal_workspace_import_outbox outbox ON outbox.import_batch_id=batch.id AND outbox.workspace_id=batch.workspace_id
    LEFT JOIN signal_acquisition_slots slot ON slot.id=batch.acquisition_slot_id
      AND slot.workspace_id=batch.workspace_id
    LEFT JOIN signal_acquisition_query_versions query ON query.id=batch.acquisition_query_version_id
      AND query.workspace_id=batch.workspace_id
    LEFT JOIN signal_acquisition_plans plan ON plan.id=batch.acquisition_plan_id
      AND plan.workspace_id=batch.workspace_id
    LEFT JOIN LATERAL(
      SELECT min(timezone(COALESCE(batch.capture_timezone,'UTC'),observation.published_at))::date::text period_start,
        max(timezone(COALESCE(batch.capture_timezone,'UTC'),observation.published_at))::date::text period_end,
        COALESCE(array_agg(DISTINCT observation.language_code)
          FILTER(WHERE observation.language_code IS NOT NULL),ARRAY[]::text[]) languages,
        COALESCE(array_agg(DISTINCT observation.country_code)
          FILTER(WHERE observation.country_code IS NOT NULL),ARRAY[]::text[]) countries,
        COALESCE(array_agg(DISTINCT observation.platform)
          FILTER(WHERE observation.platform IS NOT NULL),ARRAY[]::text[]) platforms
      FROM signal_provider_mention_observations observation
      WHERE observation.workspace_id=batch.workspace_id AND observation.import_batch_id=batch.id AND NOT EXISTS(
        SELECT 1 FROM signal_provider_mention_observations successor
        WHERE successor.workspace_id=observation.workspace_id AND successor.supersedes_observation_id=observation.id)
    ) observed ON batch.status='completed'
    WHERE batch.connector_run_id IS NULL AND batch.workspace_id=$1::uuid AND batch.id=$2::uuid
    LIMIT 1
  `,[workspaceId,importBatchId]);
}

export function ensureIngestionSource(pool: Reader, studyCorpusId: string, sourceSystem: string) {
  return pool.query<{
    workspace_id: string;
    data_source_id: string;
  }>(`
    WITH resolved AS (
      SELECT workspace.id AS workspace_id
      FROM study_corpora corpus
      JOIN signal_workspaces workspace
        ON workspace.brand_id IS NOT DISTINCT FROM corpus.brand_id
       AND workspace.theme_id IS NOT DISTINCT FROM corpus.theme_id
     AND workspace.organization_id = COALESCE(
       (SELECT organization_id FROM brands WHERE id=corpus.brand_id),
       (SELECT organization_id FROM themes WHERE id=corpus.theme_id)
     )
      WHERE corpus.id = $1::uuid
        AND workspace.status = 'active'
      ORDER BY workspace.created_at, workspace.id
      LIMIT 1
    )
    SELECT
      resolved.workspace_id::text,
      ensure_signal_compatibility_data_source(
        resolved.workspace_id,
        $2
      )::text AS data_source_id
    FROM resolved
  `, [studyCorpusId, sourceSystem]);
}

export function findStudyWorkspace(pool: Reader, studyCorpusId: string) {
  return pool.query<{ workspace_id: string }>(`
    SELECT workspace.id::text AS workspace_id
    FROM study_corpora corpus
    JOIN signal_workspaces workspace
      ON workspace.brand_id IS NOT DISTINCT FROM corpus.brand_id
     AND workspace.theme_id IS NOT DISTINCT FROM corpus.theme_id
     AND workspace.organization_id = COALESCE(
       (SELECT organization_id FROM brands WHERE id=corpus.brand_id),
       (SELECT organization_id FROM themes WHERE id=corpus.theme_id)
     )
    WHERE corpus.id = $1::uuid
      AND workspace.status = 'active'
    ORDER BY workspace.created_at, workspace.id
    LIMIT 1
  `, [studyCorpusId]);
}

export function readStudyContribution(pool: Reader, workspaceId: string, studyCorpusId: string) {
  return pool.query<{ id: string }>(`
    SELECT corpus.id::text
    FROM study_corpora corpus
    JOIN signal_workspaces workspace
      ON workspace.brand_id IS NOT DISTINCT FROM corpus.brand_id
     AND workspace.theme_id IS NOT DISTINCT FROM corpus.theme_id
     AND workspace.organization_id = COALESCE(
       (SELECT organization_id FROM brands WHERE id=corpus.brand_id),
       (SELECT organization_id FROM themes WHERE id=corpus.theme_id)
     )
    WHERE workspace.id = $1::uuid
      AND corpus.id = $2::uuid
    LIMIT 1
  `, [workspaceId, studyCorpusId]);
}
