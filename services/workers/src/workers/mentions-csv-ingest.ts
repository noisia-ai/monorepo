import {uploadedCsv} from "./workspace-gzip";
import { connectorObject } from "@noisia/db";
import { createReadStream } from "node:fs";
import { Readable } from "node:stream";

import type { Job } from "bullmq";

import {
  createSignalSentioneCsvIngester,
  recordSignalDataAcceptance,
  recordSignalWorkspaceDataAcceptance,
  SentioneTimestampError
} from "@noisia/db";
import { pool as workerPool } from "../db/client";
import { advanceCorpusRevision } from "./corpus-revision";
import { reconcileListeningDataOs } from "./listening-data-os";
import { completePreviouslyAcceptedWorkspaceImport } from "./workspace-import-duplicate";
import { createWorkspaceImportDatabase, workspaceCsvTuning } from "./workspace-import-database";
import {completeWorkspaceImport,WorkspaceImportClosureReconciledError,WorkspaceImportClosureUnresolvedError} from "./workspace-import-completion";
import {refreshWorkspaceImportStatisticsV1} from "./workspace-import-statistics";

type IngestMentionsCsvJobData = {
  workspaceId?: string;
  dataSourceId?: string;
  corpusId?: string | null;
  importBatchId: string;
  sourceFileName: string;
  storagePath?: string;
  storageBucket?: string;
  storageObjectKey?: string;
  storagePartCount?: number;
  storagePartSizeBytes?: number;
  entityLabel?: string | null;
  testFailAfterRecords?: number;
  testCrashAfterRecords?: number;
};

const pool = createWorkspaceImportDatabase(workerPool);
const { ingestSentioneCsvStream,inspectSentioneCsvStream } = createSignalSentioneCsvIngester(pool);

export async function ingestMentionsCsvJob(job: Job<IngestMentionsCsvJobData>) {
  await job.updateProgress(5);
  const existingBatch = await pool.query<{
    workspace_id: string;
    data_source_id: string;
    study_corpus_id: string | null;
    status: string;
    record_count: number | null;
    included_count: number | null;
    excluded_count: number | null;
    duplicate_count: number | null;
    ingestion_phase: string;
    storage_bucket: string | null;
    storage_object_key: string | null;
    source_file_name:string|null;
    expected_file_size_bytes: string | number | null;
    storage_part_count: number | null;
    storage_part_size_bytes: string | number | null;
    processed_bytes: string | number;
    worker_job_id: string | null;
    supersedes_import_batch_id: string | null;
    content_revision_mode: "append_only" | "revise_existing";
    storage_source_import_batch_id: string | null;
    storage_content_hash: string | null;
    connector_run_id: string | null;
    capture_timezone: string | null;
    processing_metrics: unknown;
  }>(
    `
      SELECT workspace_id, data_source_id, study_corpus_id,
        status, record_count, included_count, excluded_count, duplicate_count,
        ingestion_phase,storage_bucket,storage_object_key,source_file_name,expected_file_size_bytes,
        storage_part_count,storage_part_size_bytes,processed_bytes,worker_job_id,
        supersedes_import_batch_id,content_revision_mode,storage_source_import_batch_id,storage_content_hash,
        connector_run_id,capture_timezone,processing_metrics
      FROM import_batches
      WHERE id = $1::uuid
      LIMIT 1
    `,
    [job.data.importBatchId]
  );
  const existing = existingBatch.rows[0];
  if (!existing) throw new Error("Import batch was not found.");
  if(existing.connector_run_id && (job.data.workspaceId!==existing.workspace_id
    || job.data.dataSourceId!==existing.data_source_id || job.data.corpusId)) throw new Error("connector_scope");
  const ingestion = {
    workspaceId: job.data.workspaceId ?? existing.workspace_id,
    dataSourceId: job.data.dataSourceId ?? existing.data_source_id,
    corpusId: job.data.corpusId ?? existing.study_corpus_id
  };
  if (existing.status === "completed" && existing.ingestion_phase !== "legacy") {
    // Async completion is atomic in complete_signal_workspace_import_v1: the
    // counters, acceptance, watermark, sync run, invalidation and outbox are
    // already durable. A late BullMQ replay must therefore be a pure read and
    // must not publish a second acceptance or advance a corpus revision.
    await job.updateProgress(100);
    return {
      import_batch_id: job.data.importBatchId,
      stats: {
        record_count: existing.record_count ?? 0,
        included_count: existing.included_count ?? 0,
        excluded_count: existing.excluded_count ?? 0,
        duplicate_count: existing.duplicate_count ?? 0
      },
      status: "completed",
      accepted: true,
      replayed: true
    };
  }
  if (existing?.status === "completed") {
    const dataOs = ingestion.corpusId
      ? await reconcileListeningDataOs({
          corpusId: ingestion.corpusId,
          importBatchId: job.data.importBatchId
        })
      : null;
    const acceptances = ingestion.corpusId
      ? await recordSignalDataAcceptance(pool, {
          studyCorpusId: ingestion.corpusId,
          sourceKey: "listening_csv",
          importBatchId: job.data.importBatchId,
          materializedAt: new Date()
        })
      : [];
    const workspaceAcceptance = await recordSignalWorkspaceDataAcceptance(pool, {
      workspaceId: ingestion.workspaceId,
      sourceKey: `source-${ingestion.dataSourceId}`,
      dataSourceId: ingestion.dataSourceId,
      importBatchId: job.data.importBatchId,
      materializedAt: new Date()
    });
    await job.updateProgress(100);
    return {
      import_batch_id: job.data.importBatchId,
      stats: {
        record_count: existing.record_count ?? 0,
        included_count: existing.included_count ?? 0,
        excluded_count: existing.excluded_count ?? 0,
        duplicate_count: existing.duplicate_count ?? 0
      },
      corpus_revision: null,
      data_os: dataOs,
      signal_data_acceptances: acceptances.length,
      workspace_data_acceptance: workspaceAcceptance,
      reconciliation_only: true
    };
  }

  if (existing.ingestion_phase !== "legacy") {
    return ingestWorkspaceAsyncImportJob(job,existing,ingestion);
  }

  await pool.query(
    `UPDATE import_batches SET status = 'processing' WHERE id = $1::uuid`,
    [job.data.importBatchId]
  );

  try {
    if (!job.data.storagePath) throw new Error("Legacy CSV storage path is required.");
    const webStream = Readable.toWeb(createReadStream(job.data.storagePath)) as unknown as ReadableStream<Uint8Array>;
    const { stats, fileHash: hash } = await ingestSentioneCsvStream({
      ...ingestion,
      importBatchId: job.data.importBatchId,
      sourceFileName: job.data.sourceFileName,
      sourceTimezone: legacySourceTimezone(existing.processing_metrics),
      entityLabel: job.data.entityLabel ?? null,
      stream: webStream,
      tuning: workspaceCsvTuning,
      onProgress: async (progress) => {
        const pct = progress.record_count > 0 ? Math.min(90, 10 + Math.floor(progress.record_count / 5000)) : 10;
        await job.updateProgress(pct);
      }
    });

    await pool.query(
      `
        UPDATE import_batches
        SET record_count = $2,
            included_count = $3,
            excluded_count = $4,
            duplicate_count = $5,
            source_file_hash = $6,
            status = 'completed'
        WHERE id = $1::uuid
      `,
      [
        job.data.importBatchId,
        stats.record_count,
        stats.included_count,
        stats.excluded_count,
        stats.duplicate_count,
        hash
      ]
    );
    const persistedCount = stats.included_count + stats.excluded_count;
    const corpusRevision = persistedCount > 0 && ingestion.corpusId
      ? await advanceCorpusRevision(ingestion.corpusId)
      : null;
    const dataOs = ingestion.corpusId
      ? await reconcileListeningDataOs({
          corpusId: ingestion.corpusId,
          importBatchId: job.data.importBatchId
        })
      : null;
    const acceptances = ingestion.corpusId
      ? await recordSignalDataAcceptance(pool, {
          studyCorpusId: ingestion.corpusId,
          sourceKey: "listening_csv",
          importBatchId: job.data.importBatchId,
          corpusRevision,
          materializedAt: new Date()
        })
      : [];
    const workspaceAcceptance = await recordSignalWorkspaceDataAcceptance(pool, {
      workspaceId: ingestion.workspaceId,
      sourceKey: `source-${ingestion.dataSourceId}`,
      dataSourceId: ingestion.dataSourceId,
      importBatchId: job.data.importBatchId,
      materializedAt: new Date()
    });
    await job.updateProgress(100);
    return {
      import_batch_id: job.data.importBatchId,
      stats,
      corpus_revision: corpusRevision,
      data_os: dataOs,
      signal_data_acceptances: acceptances.length,
      workspace_data_acceptance: workspaceAcceptance,
      reconciliation_only: false
    };
  } catch (error) {
    await pool.query(
      `UPDATE import_batches SET status = 'failed', failure_code=$2, failure_detail=$3::jsonb
       WHERE id = $1::uuid AND status <> 'completed'`,
      [job.data.importBatchId, classifyImportFailure(error), JSON.stringify(importFailureDetail(error))]
    );
    throw error;
  }
}

async function ingestWorkspaceAsyncImportJob(
  job: Job<IngestMentionsCsvJobData>,
  existing: {
    workspace_id: string;data_source_id: string;study_corpus_id: string | null;
    status: string;record_count: number | null;included_count: number | null;
    excluded_count: number | null;duplicate_count: number | null;
    ingestion_phase: string;storage_bucket: string | null;storage_object_key: string | null;
    source_file_name:string|null;
    expected_file_size_bytes: string | number | null;processed_bytes: string | number;
    storage_part_count: number | null;storage_part_size_bytes: string | number | null;
    worker_job_id: string | null;
    supersedes_import_batch_id: string | null;
    content_revision_mode: "append_only" | "revise_existing";
    storage_source_import_batch_id: string | null;
    storage_content_hash: string | null;
    connector_run_id: string | null;
    capture_timezone: string | null;
  },
  ingestion: { workspaceId: string;dataSourceId: string;corpusId: string | null }
) {
  const workerJobId = String(job.id ?? existing.worker_job_id ?? "");
  if (!workerJobId || workerJobId!==existing.worker_job_id) {
    throw new Error("Workspace import worker identity mismatch.");
  }
  const begun = await pool.query<{ begun: boolean }>(
    "SELECT begin_signal_workspace_import_processing_v1($1::uuid,$2) AS begun",
    [job.data.importBatchId,workerJobId]
  );
  if (begun.rows[0]?.begun===false) {
    await job.updateProgress(100);
    return {
      import_batch_id: job.data.importBatchId,
      status: "completed",
      replayed: true
    };
  }
  let lastRecords = 0;
  let lastBytes = 0;
  let parserMetrics: Record<string,unknown> | null=null;
  let durableLargeResult: Record<string,unknown>|null=null;
  const processingStartedAt=performance.now();
  try {
    const verificationStartedAt=performance.now();
    const openConnector=()=>connectorObject(pool,job.data.importBatchId,existing.workspace_id,existing.data_source_id);
    const stored=existing.connector_run_id?await openConnector():null;
    const open=(stream?:ReadableStream<Uint8Array>)=>uploadedCsv(stream??openWorkspaceImportObjects({
      bucket: job.data.storageBucket ?? existing.storage_bucket,
      objectPrefix: job.data.storageObjectKey ?? existing.storage_object_key,
      partCount: job.data.storagePartCount ?? existing.storage_part_count
    }),stored?null:existing.source_file_name);
    const first=open(stored?.stream);
    const inspected=await inspectSentioneCsvStream({sourceTimezone:existing.capture_timezone,
      connectorFormat:stored?.format,stream:first.stream});
    const verified={...inspected,fileHash:first.digest?.()??inspected.fileHash,
      sizeBytes:first.storedBytes?.()??inspected.sizeBytes};
    const expectedBytes = Number(existing.expected_file_size_bytes ?? 0);
    if (verified.sizeBytes !== expectedBytes) throw new Error("Workspace import storage verification size mismatch.");
    if (existing.storage_source_import_batch_id) {
      await pool.query(`
        SELECT seal_signal_workspace_import_storage_hash_v1($1::uuid,$2,$3,$4)
      `,[job.data.importBatchId,workerJobId,verified.fileHash,verified.sizeBytes]);
    }
    const storageVerificationMs=Math.round((performance.now()-verificationStartedAt)*1000)/1000;
    const duplicate = await completePreviouslyAcceptedWorkspaceImport({ pool,
      importBatchId: job.data.importBatchId, workerJobId,
      verifiedHash: verified.fileHash, verifiedBytes: verified.sizeBytes });
    if (duplicate) {
      // SQL has durably resolved this replay; transient progress transport cannot turn it back into a retryable failure.
      await job.updateProgress(100).catch(() => undefined);
      return { import_batch_id: job.data.importBatchId, ...duplicate,
        corpus_revision: null, data_os: null, signal_data_acceptances: 0,
        workspace_data_acceptance: false };
    }
    // The full verification read validates dates before any canonical writes. A
    // late invalid row must not leave old timestamps behind for a corrected upload.
    if (verified.validationError) throw verified.validationError;
    const second=open(stored?(await openConnector()).stream:undefined);
    let parsedBytes=0;
    const { stats,fileHash:parsedHash,metrics } = await ingestSentioneCsvStream({
      ...ingestion,
      connectorFormat:stored?.format,
      importBatchId: job.data.importBatchId,
      supersedesImportBatchId: existing.supersedes_import_batch_id,
      contentRevisionMode: existing.content_revision_mode,
      sourceFileName: job.data.sourceFileName,
      sourceTimezone: existing.capture_timezone,
      entityLabel: job.data.entityLabel ?? null,
      stream:second.stream,
      tuning: workspaceCsvTuning,
      onProgress: async (progress,bytes) => {
        parsedBytes=bytes;
        const processedBytes=second.storedBytes?.()??bytes;
        lastRecords = progress.record_count;
        lastBytes = processedBytes;
        if (job.data.testFailAfterRecords
            && progress.record_count>=job.data.testFailAfterRecords) {
          throw new IntentionalWorkspaceImportAbort();
        }
        if (job.data.testCrashAfterRecords
            && progress.record_count>=job.data.testCrashAfterRecords) {
          throw new IntentionalWorkspaceWorkerCrash();
        }
        await pool.query(`
          SELECT record_signal_workspace_import_progress_v1($1::uuid,$2,$3,$4)
        `,[job.data.importBatchId,workerJobId,progress.record_count,processedBytes]);
        const pct = expectedBytes>0
          ? Math.min(99,Math.max(1,Math.floor((processedBytes/expectedBytes)*100)))
          : Math.min(99,10+Math.floor(progress.record_count/500));
        await job.updateProgress(pct);
      }
    });
    parserMetrics=metrics;
    const fileHash=second.digest?.()??parsedHash;
    if (fileHash !== verified.fileHash || lastBytes !== verified.sizeBytes ||
        parsedHash!==inspected.fileHash || parsedBytes!==inspected.sizeBytes) {
      throw new Error("Workspace import storage changed during ingestion.");
    }
    if(stored) await (await openConnector()).stream.cancel();
  if(stats.record_count>=50000) await refreshWorkspaceImportStatisticsV1(pool,job.data.importBatchId);
    const closureStartedAt=performance.now();
    const completion = await completeWorkspaceImport(pool, {
      workspaceId: ingestion.workspaceId,
      dataSourceId: ingestion.dataSourceId,
      importBatchId: job.data.importBatchId,
      workerJobId,
      fileHash,
      verifiedHash: verified.fileHash,
      verifiedBytes: verified.sizeBytes,
      expectedBytes,
      processedBytes: lastBytes,
      progressRecords: lastRecords,
      stats
    });
    // The import is closed. What reads it next (the summary of what was received, the preparation of the text) should
    // not plan by the statistics of before it. This never fails the import.
    await refreshWorkspaceImportStatisticsV1(pool, job.data.importBatchId);
    if (completion.transactional) {
      const accepted = completion.rows[0]?.accepted === true;
      durableLargeResult = {
        import_batch_id: job.data.importBatchId,
        accepted_batch_id: completion.rows[0]?.accepted_batch_id ?? null,
        accepted,
        stats,
        corpus_revision: null,
        data_os: null,
        signal_data_acceptances: 0,
        workspace_data_acceptance: accepted,
        ...(accepted ? { status: "completed" } : {}),
        replayed: true
      };
      if (completion.replayed) {
        await job.updateProgress(100).catch(() => undefined);
        return durableLargeResult;
      }
    }
    const closureMs=performance.now()-closureStartedAt;
    await pool.query(`
      SELECT record_signal_workspace_import_metrics_v1($1::uuid,$2,$3::jsonb)
    `,[job.data.importBatchId,workerJobId,JSON.stringify({
      ...metrics,
      closure_ms: Math.round(closureMs*1000)/1000,
      worker_total_ms: Math.round((performance.now()-processingStartedAt)*1000)/1000,
      persistence_mode: "set-based-chunk-v1",
      row_fallback_count: 0,
      storage_verification_ms: storageVerificationMs
    })]);
    const accepted = completion.rows[0]?.accepted===true;
    let corpusRevision: number | null = null;
    let dataOs: unknown = null;
    let acceptanceCount = 0;
    if (accepted && ingestion.corpusId) {
      const persistedCount = stats.included_count+stats.excluded_count;
      corpusRevision = persistedCount>0 ? await advanceCorpusRevision(ingestion.corpusId) : null;
      dataOs = await reconcileListeningDataOs({
        corpusId: ingestion.corpusId,importBatchId: job.data.importBatchId
      });
      const acceptances = await recordSignalDataAcceptance(pool,{
        studyCorpusId: ingestion.corpusId,
        sourceKey: `source-${ingestion.dataSourceId}`,
        dataSourceId: ingestion.dataSourceId,
        importBatchId: job.data.importBatchId,
        corpusRevision,materializedAt: new Date()
      });
      acceptanceCount = acceptances.length;
    }
    await job.updateProgress(100);
    return {
      import_batch_id: job.data.importBatchId,
      accepted_batch_id: completion.rows[0]?.accepted_batch_id ?? null,
      accepted,stats,corpus_revision: corpusRevision,data_os: dataOs,
      signal_data_acceptances: acceptanceCount,
      workspace_data_acceptance: accepted
    };
  } catch (error) {
    // A real process loss cannot persist a failure. The durable batch remains
    // processing and the deterministic BullMQ identity may resume it. This
    // branch is reachable only from the local rehearsal-only job field.
    if (error instanceof IntentionalWorkspaceWorkerCrash) throw error;
    // Reconciliation has already preserved completed or made failure recoverable;
    // an unresolved permanent authority error must not be overwritten here.
    if (error instanceof WorkspaceImportClosureReconciledError
        || error instanceof WorkspaceImportClosureUnresolvedError) throw error;
    if (durableLargeResult) {
      // Acceptance is already durable. Auxiliary metrics/progress or legacy
      // reconciliation cannot turn it into a failed import or replay its writes.
      console.warn("[workspace-import] post_completion_auxiliary_failed");
      await job.updateProgress(100).catch(()=>undefined);
      return { ...durableLargeResult, post_completion_auxiliary_failed: true };
    }
    const failureCode = error instanceof IntentionalWorkspaceImportAbort
      ? "intentional_rehearsal_abort" : classifyImportFailure(error);
    if (parserMetrics) {
      await pool.query(`
        SELECT record_signal_workspace_import_metrics_v1($1::uuid,$2,$3::jsonb)
      `,[job.data.importBatchId,workerJobId,JSON.stringify({
        ...parserMetrics,
        closure_failed: true,
        worker_total_ms: Math.round((performance.now()-processingStartedAt)*1000)/1000,
        persistence_mode: "set-based-chunk-v1",
        row_fallback_count: 0
      })]).catch(() => undefined);
    }
    await pool.query(`
      SELECT fail_signal_workspace_import_v1($1::uuid,$2,$3,$4::jsonb,$5,$6)
    `,[job.data.importBatchId,workerJobId,failureCode,
      JSON.stringify({ ...importFailureDetail(error),kind: failureCode }),lastRecords,lastBytes]);
    throw error;
  }
}

function openWorkspaceImportObjects(args: {
  bucket: string | null;objectPrefix: string | null;partCount: number | null;
}) {
  const baseUrl = process.env.SUPABASE_URL?.trim().replace(/\/$/u,"");
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!baseUrl || !serviceRoleKey || !args.bucket || !args.objectPrefix
      || !Number.isSafeInteger(args.partCount) || !args.partCount || args.partCount<1) {
    throw new Error("Workspace import storage is unavailable.");
  }
  const encoded = (value: string) => value.split("/").map(encodeURIComponent).join("/");
  const headers = {
    apikey: serviceRoleKey,
    ...(serviceRoleKey.startsWith("eyJ") ? { Authorization: `Bearer ${serviceRoleKey}` } : {})
  };
  let partNumber = 1;
  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        while (true) {
          if (!reader) {
            if (partNumber>args.partCount!) { controller.close();return; }
            const objectKey = `${args.objectPrefix}.part-${String(partNumber).padStart(5,"0")}`;
            const response = await fetch(
              `${baseUrl}/storage/v1/object/authenticated/${encoded(args.bucket!)}/${encoded(objectKey)}`,
              { headers }
            );
            if (!response.ok || !response.body) {
              throw new Error(`Workspace import object unavailable (${response.status}).`);
            }
            reader=response.body.getReader();partNumber+=1;
          }
          const next = await reader.read();
          if (next.done) { reader.releaseLock();reader=null;continue; }
          controller.enqueue(next.value);return;
        }
      } catch (error) { controller.error(error); }
    },
    async cancel(reason) {
      await reader?.cancel(reason).catch(() => undefined);
      reader=null;
    }
  });
}

function classifyImportFailure(error: unknown) {
  if (error instanceof Error && /^content_revision_[a-z_]+$/.test(error.message)) return error.message;
  if (error instanceof SentioneTimestampError) return error.code;
  if (error instanceof Error && /storage|object unavailable/iu.test(error.message)) {
    return "storage_read_failed";
  }
  if (error instanceof Error && /CSV|delimiter|header|date/iu.test(error.message)) {
    return "csv_validation_failed";
  }
  return "processing_failed";
}

function importFailureDetail(error: unknown) {
  return error instanceof SentioneTimestampError
    ? { kind: error.code,recoverable: false,field: error.field ?? null }
    : { kind: classifyImportFailure(error),recoverable: !classifyImportFailure(error).startsWith("content_revision_") };
}

// Legacy imports have no acquisition seal. Their explicit source declaration is
// durable batch metadata; a job payload or the machine timezone cannot override it.
function legacySourceTimezone(metrics: unknown): string | null {
  if (!metrics || typeof metrics!=="object" || !("source_timestamp_context" in metrics)) return null;
  const context=metrics.source_timestamp_context;
  if (!context || typeof context!=="object"
      || !("contract_version" in context) || context.contract_version!=="source-timestamp-context-v1"
      || !("origin" in context) || context.origin!=="operator_declared"
      || !("timezone" in context) || typeof context.timezone!=="string" || !context.timezone.trim()) {
    throw new SentioneTimestampError("source_timezone_invalid");
  }
  return context.timezone;
}

class IntentionalWorkspaceImportAbort extends Error {
  constructor() { super("Intentional workspace import rehearsal abort."); }
}

class IntentionalWorkspaceWorkerCrash extends Error {
  constructor() { super("Intentional workspace import worker crash rehearsal."); }
}
