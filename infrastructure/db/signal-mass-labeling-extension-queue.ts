import { appendCovers } from "./signal-append-cut";
import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { SignalLabelingError } from "./signal-labeling-runs";
import { latestMassLabelingFamilyMapIdV1 } from "./signal-mass-labeling-extension";
import { requestMassLabelingExtensionV2 } from "./signal-mass-labeling-extension-request";
import type { LabelingDatabaseV1 } from "./signal-mention-facets";
import { loadSignalWorkspaceCapabilitiesStoreV1 } from "./signal-workspace-capabilities";
import { signalWorkspaceFeatureEnabledV1 } from "./signal-workspace-features";

/**
 * «Add the load to the map», asked for on the web and done by a worker.
 *
 * Extending the map of a real brand takes from minutes to more than an hour, and a web request is cut long before. So
 * the request only leaves a row (`signal_mass_labeling_extension_requests`), and answers at once. A worker takes the
 * row, extends the map and asks for the classification of what is new, the same steps and in the same order as before
 * (`requestMassLabelingExtensionV2`). The state of the row is what the screen reads while that happens.
 *
 * One row per brand and revision of its corpus: asking twice for the same load finds the first. A request that failed
 * is asked again on the same row, with the person and the key of the new attempt.
 */
export type MassLabelingExtensionQueuedV2 = { contract_version: "mass-labeling-extension-queue-v2"; request_id: string; input_revision: string;
  status: "queued" | "running" | "completed" | "failed";
  /** False when this call left the request, or asked again for one that had failed. True when it found one already there. */
  replayed: boolean };

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
/** A worker that stops answering loses the request after this long, and another takes it. */
export const MASS_LABELING_EXTENSION_LEASE_SQL_V2 = "interval '5 minutes'";
/** A request taken this many times without an end (a worker that dies every time) is given up, and says so. */
export const MASS_LABELING_EXTENSION_MAX_ATTEMPTS_V2 = 3;
function fail(code: string, status = 409): never { throw new SignalLabelingError(code, status); }
type Client = Pick<PoolClient, "query">;
async function transaction<T>(database: LabelingDatabaseV1, work: (client: PoolClient) => Promise<T>) {
  const client = await database.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL search_path=public,extensions,pg_temp");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) { await client.query("ROLLBACK").catch(() => undefined); throw error; }
  finally { client.release(); }
}

/** Whether there is a load to add: the corpus is ahead of the last map of the brand's family, or that map is an
 * extension made for today's corpus whose new mentions were never sent to classify. */
export const MASS_LABELING_EXTENSION_NEEDED_SQL_V2 = `SELECT state.input_revision::text input_revision,
    (state.input_revision>map.input_revision OR (map.extends_map_id IS NOT NULL AND map.id<>$3::uuid AND state.input_revision=map.input_revision
      AND NOT EXISTS(SELECT 1 FROM signal_mass_labeling_runs mass WHERE mass.workspace_id=map.workspace_id AND mass.map_id=map.id)
      AND EXISTS(SELECT 1 FROM signal_mass_labeling_items item WHERE item.workspace_id=map.workspace_id AND item.map_id=map.id
        AND NOT EXISTS(SELECT 1 FROM signal_mass_labeling_results result WHERE result.map_id=item.map_id AND result.root_id=item.root_id)))) needed
  FROM signal_mass_labeling_maps map JOIN signal_corpus_preparation_input_state state ON state.workspace_id=map.workspace_id
  WHERE map.workspace_id=$1 AND map.id=$2`;

/** Leaves the request and answers at once. Nothing is extended here. */
export async function enqueueMassLabelingExtensionV2(args: { database: LabelingDatabaseV1; workspace_id: string; actor_user_id: string;
  idempotency_key: string; cap_micro_usd?: number; target_revision?:string }): Promise<MassLabelingExtensionQueuedV2> {
  if (!uuid.test(args.workspace_id) || !uuid.test(args.actor_user_id) || !uuid.test(args.idempotency_key)
    || args.cap_micro_usd !== undefined && (!Number.isSafeInteger(args.cap_micro_usd) || args.cap_micro_usd < 1)) fail("mass_labeling_extension_invalid", 422);
  return transaction(args.database, async client => {
    // The same person and the same rights as the extension itself asks for: the worker checks them again when it runs.
    const caps = await loadSignalWorkspaceCapabilitiesStoreV1({ queryable: client, workspace_id: args.workspace_id, actor_user_id: args.actor_user_id, lock_authority: true });
    if (!caps.can_request_processing || !caps.can_edit_topics) fail("mass_labeling_forbidden", 403);
    if (!await signalWorkspaceFeatureEnabledV1({ queryable: client, workspace_id: args.workspace_id, feature: "mass_labeling" })) fail("mass_labeling_not_enabled", 404);
    // Two clicks at once leave one row: the second waits here and finds the first.
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended('mfp-labeling-extension-request:'||$1,0))", [args.workspace_id]);
    const selection = (await client.query<{ map_id: string }>("SELECT map_id FROM signal_mass_labeling_selections WHERE workspace_id=$1", [args.workspace_id])).rows[0];
    if (!selection) fail("mass_labeling_extension_selection_required");
    const latest = await latestMassLabelingFamilyMapIdV1(client, { workspace_id: args.workspace_id, map_id: selection.map_id });
    const state = (await client.query<{ input_revision: string; needed: boolean }>(MASS_LABELING_EXTENSION_NEEDED_SQL_V2,
      [args.workspace_id, latest, selection.map_id])).rows[0];
    if (!state) fail("mass_labeling_extension_corpus_required");
    if(args.target_revision && args.target_revision!==state.input_revision){
      const target=await client.query(`SELECT 1 FROM signal_corpus_preparation_input_state s
        JOIN signal_mass_labeling_maps m ON m.workspace_id=s.workspace_id AND m.id=$2
        WHERE s.workspace_id=$1 AND m.input_revision<$3::bigint AND ${appendCovers("s","$3::bigint")}
          AND EXISTS(SELECT FROM signal_corpus_preparation_runs p WHERE p.workspace_id=s.workspace_id AND p.input_revision=$3
            AND p.status='completed' AND (p.policy_valid_until IS NULL OR p.policy_valid_until>clock_timestamp()))`,
        [args.workspace_id,latest,args.target_revision]);
      if(!target.rows.length) fail("mass_labeling_extension_preparation_required");
      state.input_revision=args.target_revision;
    }
    const found = (await client.query<{ id: string; status: MassLabelingExtensionQueuedV2["status"] }>(
      "SELECT id,status FROM signal_mass_labeling_extension_requests WHERE workspace_id=$1 AND input_revision=$2::bigint FOR UPDATE",
      [args.workspace_id, state.input_revision])).rows[0];
    const answer = (request_id: string, status: MassLabelingExtensionQueuedV2["status"], replayed: boolean): MassLabelingExtensionQueuedV2 =>
      ({ contract_version: "mass-labeling-extension-queue-v2", request_id, input_revision: state.input_revision, status, replayed });
    // Asked already and waiting, or being done: that one is the answer.
    if (found && (found.status === "queued" || found.status === "running")) return answer(found.id, found.status, true);
    // Done before and nothing left to do (a second click after everything ended).
    if (!state.needed) return found ? answer(found.id, found.status, true) : fail("mass_labeling_extension_not_needed");
    if (found) {
      // It failed, or it ended and left what is new without a classification: asked again on the same row.
      await client.query(`UPDATE signal_mass_labeling_extension_requests SET status='queued',error_code=NULL,actor_user_id=$2,idempotency_key=$3,
          cap_micro_usd=$4,attempts=0,lease_token=NULL,lease_until=NULL,started_at=NULL,completed_at=NULL,updated_at=clock_timestamp() WHERE id=$1`,
        [found.id, args.actor_user_id, args.idempotency_key, args.cap_micro_usd ?? null]);
      return answer(found.id, "queued", false);
    }
    const made = (await client.query<{ id: string }>(`INSERT INTO signal_mass_labeling_extension_requests(workspace_id,input_revision,actor_user_id,idempotency_key,cap_micro_usd)
      VALUES($1,$2::bigint,$3,$4,$5) RETURNING id`, [args.workspace_id, state.input_revision, args.actor_user_id, args.idempotency_key, args.cap_micro_usd ?? null])).rows[0]!;
    return answer(made.id, "queued", false);
  });
}

type Claimed = { input_revision: string; id: string; workspace_id: string; actor_user_id: string; idempotency_key: string; cap_micro_usd: string | null; attempts: number; lease_token: string };
/** Takes the oldest request that waits, or one whose worker stopped answering. One worker holds a request at a time. */
export const MASS_LABELING_EXTENSION_CLAIM_SQL_V2 = `UPDATE signal_mass_labeling_extension_requests SET status='running',lease_token=$1::uuid,
    lease_until=now()+${MASS_LABELING_EXTENSION_LEASE_SQL_V2},attempts=attempts+1,started_at=COALESCE(started_at,clock_timestamp()),updated_at=clock_timestamp()
  WHERE id=(SELECT id FROM signal_mass_labeling_extension_requests WHERE status='queued' OR status='running' AND lease_until<now()
    ORDER BY created_at,id LIMIT 1 FOR UPDATE SKIP LOCKED)
  RETURNING id,workspace_id,actor_user_id,idempotency_key,cap_micro_usd::text,attempts,lease_token::text,input_revision::text`;
const END = `UPDATE signal_mass_labeling_extension_requests SET status=$3,error_code=$4,map_id=$5,classification=$6,lease_token=NULL,lease_until=NULL,
    completed_at=clock_timestamp(),updated_at=clock_timestamp() WHERE id=$1 AND lease_token=$2::uuid AND status='running'`;

/**
 * The worker's turn: takes one request and does it to the end. The map is extended (or found extended) and the
 * classification of what is new is asked for under the ceiling the server sets. Whatever refuses it is kept on the row,
 * as the code the screen has words for; the person asks again from there.
 */
export async function runMassLabelingExtensionRequestV2(args: { database: LabelingDatabaseV1; provider_available: boolean;
  /** How often the worker says it is still at it. */
  renewal_ms?: number;
  parts?: { request?: typeof requestMassLabelingExtensionV2 } }): Promise<{ status: "idle" } | { status: "completed" | "failed"; request_id: string; error_code: string | null }> {
  const request = args.parts?.request ?? requestMassLabelingExtensionV2;
  const claimed = (await args.database.query<Claimed>(MASS_LABELING_EXTENSION_CLAIM_SQL_V2, [randomUUID()])).rows[0];
  if (!claimed) return { status: "idle" };
  const end = async (status: "completed" | "failed", error_code: string | null, map_id: string | null, classification: string | null) => {
    await args.database.query(END, [claimed.id, claimed.lease_token, status, error_code, map_id, classification]);
    return { status, request_id: claimed.id, error_code };
  };
  // Taken again and again without an end: the worker dies on it every time. It stops here and says so.
  if (claimed.attempts > MASS_LABELING_EXTENSION_MAX_ATTEMPTS_V2) return end("failed", "mass_labeling_extension_interrupted", null, null);
  const heartbeat = setInterval(() => {
    void args.database.query(`UPDATE signal_mass_labeling_extension_requests SET lease_until=now()+${MASS_LABELING_EXTENSION_LEASE_SQL_V2}
      WHERE id=$1 AND lease_token=$2::uuid AND status='running'`, [claimed.id, claimed.lease_token]).catch(() => undefined);
  }, args.renewal_ms ?? 60_000);
  heartbeat.unref?.();
  try {
    const made = await request({ database: args.database, workspace_id: claimed.workspace_id, actor_user_id: claimed.actor_user_id,
      idempotency_key: claimed.idempotency_key, target_revision:claimed.input_revision, provider_available: args.provider_available,
      ...(claimed.cap_micro_usd === null ? {} : { cap_micro_usd: Number(claimed.cap_micro_usd) }) });
    return await end("completed", null, made.map_id, made.classification);
  } catch (error) {
    return await end("failed", error instanceof SignalLabelingError ? error.code : "mass_labeling_extension_failed", null, null);
  } finally { clearInterval(heartbeat); }
}
