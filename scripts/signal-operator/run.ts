/**
 * Operator entry for a workspace's product pipeline where no Studio session is at hand.
 * It calls the same services the Studio routes call, as an existing internal user, so
 * authorization, idempotency, quotes and caps are the product's own. Environment comes
 * from the caller (`railway run -s studio-uat -e uat -- ...`); nothing is read from an
 * env file, and no secret or mention text is printed.
 *
 *   TSX_TSCONFIG_PATH=scripts/signal-operator/tsconfig.json node --import tsx scripts/signal-operator/run.ts <mode> --environment <name> --actor <uuid> ...
 *
 *   brand        --file <json> --key <uuid> [--out <json>]            create brand, workspace and manual source
 *   chunk-limit  --workspace <uuid> --max-chunks <n|all>              keep the first n chunks of each text (before preparing)
 *   import       --workspace <uuid> --source <uuid> --file <csv> --start <date> --end <date> [--retry]
 *   settings     --workspace <uuid> [--file <json>]                   read, or replace, category, lexicon and defined topics
 *   preparation  --workspace <uuid> [--key <text>]                    read, or request, text preparation
 *   embeddings   --workspace <uuid> [--key <text> --cap-usd <n>]      read the quote, or request vectors under a cap
 *   analysis     --workspace <uuid> [--key <text> --file <json>]      read, or post one action to, topic analysis
 *   labeling     --workspace <uuid> [--file <json>]                   read, or post one action to, mass labeling
 *
 * A mode without its write arguments only reads. The environment name must match the
 * one the process runs in, and production is refused.
 */
import { createHash } from "node:crypto";
import { createReadStream, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { Readable } from "node:stream";

const [mode, ...rest] = process.argv.slice(2);
const flag = (name: string) => { const index = rest.indexOf(`--${name}`); return index >= 0 ? rest[index + 1] : undefined; };
const required = (name: string) => flag(name) ?? (() => { throw new Error(`--${name} is required`); })();
const json = (path: string) => JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;

/** The operator names the environment; the process must be running in it. */
export function assertOperatorEnvironmentV1(named: string | undefined, env: Readonly<Record<string, string | undefined>>) {
  if (!named || !/^[a-z0-9-]{2,40}$/u.test(named) || /prod/u.test(named) || /prod/iu.test(env.RAILWAY_ENVIRONMENT_NAME ?? "")
    || env.RAILWAY_ENVIRONMENT_NAME !== named) throw new Error("operator_environment_mismatch");
  if (!env.DATABASE_URL) throw new Error("operator_database_required");
}

async function main() {
  assertOperatorEnvironmentV1(flag("environment"), process.env);
  const actorId = required("actor");
  if (!uuid.test(actorId)) throw new Error("operator_actor_invalid");
  const { db, pool } = await import("../../apps/studio/src/lib/db");
  const { users } = await import("../../infrastructure/db/index");
  const actor = (await db.select().from(users)).find(row => row.id === actorId);
  if (!actor || actor.status !== "active" || actor.userType !== "noisia_internal") throw new Error("operator_actor_unavailable");
  const workspaceId = () => { const id = required("workspace"); if (!uuid.test(id)) throw new Error("operator_workspace_invalid"); return id; };
  const print = (value: unknown) => console.log(JSON.stringify(value, null, 1));
  try {
    if (mode === "brand") {
      const input = json(required("file")), key = required("key");
      const { source_name, category_name, ...brand } = input;
      const { createBrandForActorV1 } = await import("../../apps/studio/src/lib/data-os/brand-creation-service");
      const response = await createBrandForActorV1(new Request("https://operator.invalid/api/brands", { method: "POST",
        headers: { "Idempotency-Key": key, "Content-Type": "application/json" },
        body: JSON.stringify({ ...brand, preparation: { idempotency_key: key } }) }), actor);
      const created = await response.json() as Record<string, any>;
      if (response.status !== 201 && response.status !== 200) { print({ status: response.status, error: created.error ?? null, issues: created.issues ?? created.details ?? null }); process.exitCode = 1; return; }
      const { resolveSignalWorkspaceForUser } = await import("../../apps/studio/src/lib/data-os/signal-workspace");
      const workspace = await resolveSignalWorkspaceForUser(actor, { workspaceId: created.signal_workspace.id });
      if (!workspace) throw new Error("operator_workspace_unavailable");
      const { prepareWorkspaceManualImportInTransactionV1 } = await import("../../apps/studio/src/lib/data-os/workspace-manual-import-setup");
      const setup = await prepareWorkspaceManualImportInTransactionV1({ workspace, actor, access: "manual-import",
        idempotencyKey: `operator-source-${key}`, input: { contract_version: "signal-workspace-manual-import-setup-v1", provider: "sentione",
          source_name: String(source_name ?? "Operator import"), category_name: String(category_name ?? ""),
          rights: { storage_and_analysis: true, external_ai_processing: true, retention_until: null } } });
      const source = (await pool.query<{ id: string }>("SELECT id FROM data_sources WHERE workspace_id=$1 AND source_key=$2", [workspace.id, setup.source_key])).rows[0];
      const identity = { workspace_id: workspace.id, brand_id: created.brand?.id ?? key, organization_id: workspace.organizationId,
        source_id: source?.id ?? null, source_key: setup.source_key, timezone: workspace.timezone, replayed: Boolean(created.replayed),
        slots: setup.slots, ready_for_import: setup.ready_for_import };
      const out = flag("out");
      if (out) writeFileSync(out, JSON.stringify(identity, null, 1), { mode: 0o600 });
      print(identity);
    } else if (mode === "chunk-limit") {
      const value = required("max-chunks"), limit = value === "all" ? null : Number(value);
      if (limit !== null && (!Number.isSafeInteger(limit) || limit < 1 || limit > 64)) throw new Error("operator_chunk_limit_invalid");
      // Texts already prepared keep the manifest they were cut with, so this is set before the first preparation.
      const prepared = (await pool.query<{ n: string }>("SELECT count(*)::text n FROM signal_corpus_text_assets WHERE workspace_id=$1::uuid AND chunks IS NOT NULL", [workspaceId()])).rows[0]!;
      if (Number(prepared.n) > 0) throw new Error("operator_chunk_limit_after_preparation");
      const updated = await pool.query(`UPDATE signal_workspaces SET updated_at=now(),metadata=CASE WHEN $2::int IS NULL
          THEN metadata #- '{corpus_preparation,max_chunks_per_root}'
          ELSE jsonb_set(jsonb_set(metadata,'{corpus_preparation}',COALESCE(metadata->'corpus_preparation','{}'::jsonb)),'{corpus_preparation,max_chunks_per_root}',to_jsonb($2::int)) END
        WHERE id=$1::uuid`, [workspaceId(), limit]);
      print({ updated: updated.rowCount, max_chunks_per_root: limit });
    } else if (mode === "import") {
      const path = required("file"), start = required("start"), end = required("end"), sourceId = required("source");
      if (![start, end].every(value => /^\d{4}-\d{2}-\d{2}$/u.test(value))) throw new Error("operator_import_period_invalid");
      const { resolveSignalWorkspaceForUser } = await import("../../apps/studio/src/lib/data-os/signal-workspace");
      const workspace = await resolveSignalWorkspaceForUser(actor, { workspaceId: workspaceId() });
      if (!workspace) throw new Error("operator_workspace_unavailable");
      const source = (await pool.query<{ source_key: string }>("SELECT source_key FROM data_sources WHERE id=$1::uuid AND workspace_id=$2::uuid", [sourceId, workspace.id])).rows[0];
      if (!source) throw new Error("operator_source_unavailable");
      const digest = createHash("sha256");
      for await (const chunk of createReadStream(path)) digest.update(chunk);
      const key = `operator-import-${digest.digest("hex")}`;
      const { createWorkspaceImportUploadV1, finalizeWorkspaceImportUploadV1, retryWorkspaceImportFromStorageV1 } = await import("../../apps/studio/src/lib/data-os/workspace-async-import");
      const { uploadWorkspaceImportMultipartStreamV1 } = await import("../../apps/studio/src/lib/data-os/workspace-import-storage");
      const access = { workspace, actor, access: "manual-import" as const, sourceId };
      const created = await createWorkspaceImportUploadV1({ ...access, fileName: basename(path), fileSizeBytes: statSync(path).size, contentType: "text/csv",
        idempotencyKey: key, contentRevisionMode: "append_only", contributedByStudyCorpusId: null, supersedesImportBatchId: null,
        acquisition: { sourceKey: source.source_key, slotKey: flag("slot") ?? "primary-brand",
          queryEvidence: { class: "unavailable", queryVersion: null, reason: "provider_did_not_embed_query" },
          period: { start, end, timezone: workspace.timezone } } });
      let batchId = created.batch.id;
      // Follow the product's recovery lineage; a sealed failed object is never uploaded again.
      for (;;) {
        const successor = (await pool.query<{ id: string }>("SELECT id FROM import_batches WHERE workspace_id=$1 AND supersedes_import_batch_id=$2 ORDER BY created_at DESC,id DESC LIMIT 1", [workspace.id, batchId])).rows[0];
        if (!successor) break;
        batchId = successor.id;
      }
      const prior = (await pool.query<{ status: string }>("SELECT status FROM import_batches WHERE id=$1", [batchId])).rows[0]!;
      if (prior.status === "failed") {
        if (!rest.includes("--retry")) throw new Error("operator_import_retry_required");
        batchId = (await retryWorkspaceImportFromStorageV1({ ...access, importBatchId: batchId, idempotencyKey: `operator-import-retry-${batchId}` })).batch.id;
      } else if (batchId === created.batch.id) {
        if (created.upload) await uploadWorkspaceImportMultipartStreamV1({ upload: created.upload,
          body: Readable.toWeb(createReadStream(path)) as ReadableStream<Uint8Array>, contentType: "text/csv" });
        await finalizeWorkspaceImportUploadV1({ ...access, importBatchId: batchId, idempotencyKey: key });
      }
      print({ batch_id: batchId, replayed: created.replayed, ...(await pool.query("SELECT status,record_count,included_count,excluded_count,duplicate_count FROM import_batches WHERE id=$1", [batchId])).rows[0] });
    } else if (mode === "settings") {
      const { getMassLabelingStudyPolicyV1, updateMassLabelingStudyPolicyV1 } = await import("../../infrastructure/db/index");
      const access = { database: pool, workspace_id: workspaceId(), actor_user_id: actor.id }, file = flag("file");
      const current = await getMassLabelingStudyPolicyV1(access);
      if (!file) { print(current); return; }
      const { labelingStudySettingsInputSchemaV1 } = await import("../../apps/studio/src/lib/data-os/signal-labeling-settings");
      const input = labelingStudySettingsInputSchemaV1.parse({ expected_revision: current.revision, ...json(file) });
      print(await updateMassLabelingStudyPolicyV1({ ...access, ...input }));
    } else if (mode === "preparation") {
      const service = await import("../../apps/studio/src/lib/data-os/workspace-corpus-preparation");
      const access = { workspaceId: workspaceId(), actorUserId: actor.id }, key = flag("key");
      print(key ? await service.requestWorkspaceCorpusPreparationForActorV1({ ...access, idempotencyKey: key })
        : await service.loadWorkspaceCorpusPreparationForActorV1(access));
    } else if (mode === "embeddings") {
      const service = await import("../../apps/studio/src/lib/data-os/workspace-corpus-embeddings");
      const access = { workspaceId: workspaceId(), actorUserId: actor.id }, key = flag("key");
      if (!key) { print({ status: await service.loadWorkspaceCorpusEmbeddingsForActorV1(access), quote: await service.quoteWorkspaceCorpusEmbeddingsForActorV1(access).catch(error => ({ error: String(error?.code ?? error?.message) })) }); return; }
      const quote = await service.quoteWorkspaceCorpusEmbeddingsForActorV1(access), cap = Math.round(Number(required("cap-usd")) * 1e6);
      if (!quote.preparation_run_id) throw new Error("operator_preparation_required");
      print(await service.requestWorkspaceCorpusEmbeddingsForActorV1({ ...access, idempotencyKey: key,
        body: { preparation_run_id: quote.preparation_run_id, quote_digest: quote.quote_digest, hard_cap_micro_usd: cap } }));
    } else if (mode === "analysis") {
      const service = await import("../../apps/studio/src/lib/data-os/signal-workspace-analysis");
      const access = { workspaceId: workspaceId(), actorUserId: actor.id }, key = flag("key");
      print(key ? await service.requestWorkspaceAnalysisForActorV1({ ...access, idempotencyKey: key, body: json(required("file")) })
        : await service.loadWorkspaceAnalysisForActorV1(access));
    } else if (mode === "labeling") {
      const store = await import("../../infrastructure/db/index");
      const { studyLabelingProviderAvailableV2, studyLabelingRequestSchemaV2 } = await import("../../apps/studio/src/lib/data-os/signal-study-labeling-request");
      const access = { database: pool, workspace_id: workspaceId(), actor_user_id: actor.id }, file = flag("file");
      if (file) {
        // The same three actions, in the same order, as the Studio route.
        const body = studyLabelingRequestSchemaV2.parse(json(file));
        if (!await store.signalWorkspaceFeatureEnabledV1({ queryable: pool, workspace_id: access.workspace_id, feature: "mass_labeling" })) throw new Error("mass_labeling_not_enabled");
        if (body.action === "start") {
          if (!studyLabelingProviderAvailableV2()) throw new Error("mass_labeling_provider_unavailable");
          await store.enableMassLabelingProductV2({ ...access, cap_micro_usd: body.cap_micro_usd });
          await store.requestMassLabelingProductV2({ ...access, map_id: body.map_id, idempotency_key: body.idempotency_key,
            cap_micro_usd: body.cap_micro_usd, provider_available: studyLabelingProviderAvailableV2() });
        } else if (body.action === "continue") await store.continueMassLabelingV1({ ...access, run_id: body.run_id });
        else await store.retryMassLabelingProductV2({ ...access, run_id: body.run_id });
      }
      print({ ...await store.loadMassLabelingProductStatusV2(access), provider_available: studyLabelingProviderAvailableV2() });
    } else throw new Error("mode must be brand, chunk-limit, import, settings, preparation, embeddings, analysis or labeling");
  } finally { await pool.end().catch(() => undefined); }
}

if (process.argv[1]?.endsWith("run.ts")) {
  main().catch(error => {
    // Service errors carry a stable code; nothing else about the failure is printed.
    const code = typeof error?.code === "string" ? error.code : String(error?.message ?? "operator_failed").slice(0, 160);
    console.error(JSON.stringify({ status: "failed", code, http_status: error?.status ?? null }));
    process.exitCode = 1;
    // Studio services keep queue and pool connections open; the work is done, so leave.
  }).finally(() => process.exit(process.exitCode ?? 0));
}
