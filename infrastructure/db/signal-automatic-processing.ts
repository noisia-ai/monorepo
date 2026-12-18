import { createHash } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { SignalLabelingError } from "./signal-labeling-runs";
import { carrySignalListeningAnswersV1 } from "./signal-listening-carry";
import { requestSignalListeningV1 } from "./signal-listening-configuration";
import { enqueueMassLabelingExtensionV2 } from "./signal-mass-labeling-extension-queue";
import { signalAutomaticCeilingMicroUsdV1 } from "./signal-spend-ceiling";
import { SignalWorkspaceEmbeddingsError, type SignalWorkspaceEmbeddingProfileV1 } from "./signal-workspace-embeddings";
import { quoteSignalWorkspaceEmbeddingsStoreV1, requestSignalWorkspaceEmbeddingsStoreV1 } from "./signal-workspace-embeddings-management";

/**
 * New mentions are processed without anyone asking for it.
 *
 * When a file is imported or a connector brings mentions, the brand's corpus moves to a new revision and its text is
 * prepared again by itself (that was already so). From there a person had to come back three times: to ask for the
 * vectors of what is new, to add the load to the map and classify it, and to ask the listening questions of it. This
 * does those three, in that order, for every brand that is served from a map:
 *
 * 1. `vectors`: the vectors the new mentions lack, under the ceiling the server sets from the estimate.
 * 2. `extension`: the load is added to the brand's map and what is new is sent to be classified (the same request
 *    the button leaves, taken by the same worker). When the classification is complete the extended map takes the
 *    place of the one the brand is served from, as it does after the button.
 * 3. `listening`: the answers the brand's mentions already had are handed over to the extended map, and a pass asks
 *    only what is left: the mentions the load brought. The topics' counts follow from those answers.
 *
 * It repeats what a person already asked for once for that brand, in that person's name: the one who last asked for
 * the same step. Their rights are checked again by each step, exactly as when they press the button. A brand where
 * nobody ever asked for a step has no one to ask in the name of, and the step is left for a person.
 *
 * Each step is started once for a load, and what it was started for is kept (`signal_automatic_processing_steps`). A
 * step that is refused keeps the reason and is not tried again every minute; a step that pauses at its ceiling waits
 * for «Continue», as any other. A person can always ask for the step by hand.
 *
 * The switch is per brand and on unless someone turned it off (`signal_automatic_processing_switches`).
 */
export const SIGNAL_AUTOMATIC_PROCESSING_V1 = "signal-automatic-processing-v1";
export type SignalAutomaticStepV1 = "vectors" | "extension" | "listening";
export type SignalAutomaticAdvanceV1 = { workspace_id: string; step: SignalAutomaticStepV1; target: string;
  /** `requested`: the step was started now. `refused`: it could not be, and the reason is kept. `waiting`: something
   * else has to end first (a pass in flight, vectors being made, a provider that is off); nothing is kept and the next
   * turn looks again. */
  outcome: "requested" | "refused" | "waiting"; code: string | null };

type Database = Pick<Pool, "connect" | "query">;
type Queryable = Pick<PoolClient, "query">;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

/** A key that is the same every time the engine asks for the same thing: asking twice finds the first. */
export function signalAutomaticRequestKeyV1(step: SignalAutomaticStepV1, workspace_id: string, target: string): string {
  const hex = createHash("sha256").update(JSON.stringify([SIGNAL_AUTOMATIC_PROCESSING_V1, step, workspace_id, target])).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** Whether the engine processes this brand's new mentions by itself. On unless a row says otherwise. */
export async function signalAutomaticProcessingEnabledV1(queryable: Queryable, workspace_id: string): Promise<boolean> {
  return (await queryable.query<{ enabled: boolean }>("SELECT enabled FROM signal_automatic_processing_switches WHERE workspace_id=$1", [workspace_id])).rows[0]?.enabled ?? true;
}

/** The brands of an organization with their switch, for the settings of the Noisia account. */
export async function readSignalAutomaticProcessingSwitchesV1(queryable: Queryable, organization_id: string) {
  return (await queryable.query<{ workspace_id: string; name: string; enabled: boolean }>(`SELECT workspace.id workspace_id,COALESCE(brand.display_name,brand.name) name,
      COALESCE(switch.enabled,true) enabled
    FROM signal_workspaces workspace JOIN brands brand ON brand.id=workspace.brand_id
    LEFT JOIN signal_automatic_processing_switches switch ON switch.workspace_id=workspace.id
    WHERE workspace.organization_id=$1 ORDER BY 2,workspace.id`, [organization_id])).rows;
}

/**
 * Turns the switch of a brand. Only an administrator of Noisia, the same as the features of an account. Turning it on
 * forgets the refusals kept for that brand: whatever refused them may have been put right, and the engine looks again.
 */
export async function changeSignalAutomaticProcessingV1(database: Database, args: { actor_user_id: string; workspace_id: string; enabled: boolean }) {
  if (!uuid.test(args.actor_user_id) || !uuid.test(args.workspace_id) || typeof args.enabled !== "boolean") throw new SignalLabelingError("automatic_processing_invalid", 422);
  const client = await database.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended('signal-automatic-processing:'||$1,0))", [args.workspace_id]);
    // Looked at after waiting for the switch, and held until the end: a suspension in between does not get past.
    if (!(await client.query(`SELECT 1 FROM users WHERE id=$1 AND status='active' AND user_type='noisia_internal' AND primary_role='noisia_admin' FOR SHARE`,
      [args.actor_user_id])).rows.length) throw new SignalLabelingError("automatic_processing_forbidden", 403);
    if (!(await client.query("SELECT 1 FROM signal_workspaces WHERE id=$1", [args.workspace_id])).rows.length) throw new SignalLabelingError("automatic_processing_workspace_required", 404);
    await client.query(`INSERT INTO signal_automatic_processing_switches(workspace_id,enabled,changed_by_user_id) VALUES($1,$2,$3)
      ON CONFLICT (workspace_id) DO UPDATE SET enabled=excluded.enabled,changed_by_user_id=excluded.changed_by_user_id,changed_at=clock_timestamp()`,
      [args.workspace_id, args.enabled, args.actor_user_id]);
    if (args.enabled) await client.query("DELETE FROM signal_automatic_processing_steps WHERE workspace_id=$1 AND outcome='refused'", [args.workspace_id]);
    await client.query("COMMIT");
    return { workspace_id: args.workspace_id, enabled: args.enabled };
  } catch (error) { await client.query("ROLLBACK").catch(() => undefined); throw error; }
  finally { client.release(); }
}

type Candidate = { workspace_id: string; served_map_id: string; input_revision: string; load_waits: boolean; embedding_config_digest: string;
  preparation_run_id: string | null; vectors_run_id: string | null; extension_actor_user_id: string | null };
/**
 * The brands where the engine has something to start, oldest change first. `$1` is how many to look at in a turn.
 *
 * Two cases. A load that no map of the brand holds, whose text is already prepared, that nobody asked to add (neither a
 * person nor the engine). Or a brand served from the extension the engine itself asked for, at today's revision, on
 * which no pass of the listening was ever asked. An extension a person asked for by hand is left to that person.
 */
export const SIGNAL_AUTOMATIC_PROCESSING_CANDIDATES_SQL_V1 = `SELECT selection.workspace_id,selection.map_id served_map_id,state.input_revision::text input_revision,
    (state.input_revision>latest.input_revision) load_waits,chosen.embedding_config_digest,prepared.id preparation_run_id,vectors.reference_id vectors_run_id,
    started.actor_user_id extension_actor_user_id
  FROM signal_mass_labeling_selections selection
  JOIN signal_mass_labeling_maps chosen ON chosen.workspace_id=selection.workspace_id AND chosen.id=selection.map_id
  JOIN LATERAL (SELECT family.id,family.input_revision FROM signal_mass_labeling_maps family WHERE family.workspace_id=chosen.workspace_id
      AND COALESCE(family.family_map_id,family.id)=COALESCE(chosen.family_map_id,chosen.id)
    ORDER BY family.input_revision DESC,family.created_at DESC,family.id DESC LIMIT 1) latest ON true
  JOIN signal_corpus_preparation_input_state state ON state.workspace_id=selection.workspace_id
  LEFT JOIN signal_automatic_processing_switches switch ON switch.workspace_id=selection.workspace_id
  LEFT JOIN LATERAL (SELECT run.id FROM signal_corpus_preparation_runs run WHERE run.workspace_id=selection.workspace_id AND run.input_revision=state.input_revision
      AND run.status='completed' AND (run.policy_valid_until IS NULL OR run.policy_valid_until>now())
    ORDER BY run.completed_at DESC NULLS LAST,run.id LIMIT 1) prepared ON true
  LEFT JOIN signal_automatic_processing_steps vectors ON vectors.workspace_id=selection.workspace_id AND vectors.step='vectors' AND vectors.target=prepared.id::text
  LEFT JOIN signal_automatic_processing_steps started ON started.workspace_id=selection.workspace_id AND started.step='extension'
    AND started.target=chosen.input_revision::text AND started.outcome='requested'
  WHERE COALESCE(switch.enabled,true)
    AND EXISTS(SELECT 1 FROM signal_workspace_features feature WHERE feature.workspace_id=selection.workspace_id AND feature.feature='mass_labeling')
    AND (state.input_revision>latest.input_revision AND prepared.id IS NOT NULL AND vectors.outcome IS DISTINCT FROM 'refused'
        AND NOT EXISTS(SELECT 1 FROM signal_mass_labeling_extension_requests request WHERE request.workspace_id=selection.workspace_id AND request.input_revision=state.input_revision)
        AND NOT EXISTS(SELECT 1 FROM signal_automatic_processing_steps step WHERE step.workspace_id=selection.workspace_id AND step.step='extension'
          AND step.target=state.input_revision::text)
      OR state.input_revision=latest.input_revision AND latest.id=selection.map_id AND chosen.extends_map_id IS NOT NULL AND started.workspace_id IS NOT NULL
        AND NOT EXISTS(SELECT 1 FROM signal_listening_runs run WHERE run.workspace_id=selection.workspace_id AND run.kind='listening' AND run.plan->>'map_id'=selection.map_id::text)
        AND NOT EXISTS(SELECT 1 FROM signal_automatic_processing_steps step WHERE step.workspace_id=selection.workspace_id AND step.step='listening'
          AND step.target=selection.map_id::text))
  ORDER BY state.updated_at,selection.workspace_id LIMIT $1`;

/** Something that asks the listening is in flight for the brand: a pass or a loop. The load and the hand-over wait for it. */
const LISTENING_BUSY = `SELECT 1 FROM signal_listening_runs WHERE workspace_id=$1 AND status IN('queued','running')
  UNION ALL SELECT 1 FROM signal_listening_cycles WHERE workspace_id=$1 AND status IN('queued','running') LIMIT 1`;
/** A classification still writing on a map of the family the load would extend. */
const CLASSIFICATION_BUSY = `SELECT 1 FROM signal_mass_labeling_runs mass JOIN signal_labeling_runs run ON run.id=mass.run_id AND run.workspace_id=mass.workspace_id
  JOIN signal_mass_labeling_maps map ON map.id=mass.map_id AND map.workspace_id=mass.workspace_id
  JOIN signal_mass_labeling_maps chosen ON chosen.workspace_id=map.workspace_id AND chosen.id=$2
  WHERE mass.workspace_id=$1 AND COALESCE(map.family_map_id,map.id)=COALESCE(chosen.family_map_id,chosen.id) AND run.status IN('queued','running') LIMIT 1`;
/** Who last asked to classify a map of the brand's family; failing that, who made the map the brand is served from. */
const EXTENSION_ACTOR = `SELECT COALESCE((SELECT run.actor_user_id FROM signal_mass_labeling_runs mass
      JOIN signal_labeling_runs run ON run.id=mass.run_id AND run.workspace_id=mass.workspace_id
      JOIN signal_mass_labeling_maps map ON map.id=mass.map_id AND map.workspace_id=mass.workspace_id
      WHERE mass.workspace_id=chosen.workspace_id AND COALESCE(map.family_map_id,map.id)=COALESCE(chosen.family_map_id,chosen.id)
      ORDER BY run.created_at DESC,run.id DESC LIMIT 1),chosen.created_by_user_id) actor_user_id
  FROM signal_mass_labeling_maps chosen WHERE chosen.workspace_id=$1 AND chosen.id=$2`;
/** Who last asked for vectors of this brand that were made to the end, with the same profile. */
const VECTORS_ACTOR = `SELECT actor_user_id FROM signal_workspace_embedding_runs WHERE workspace_id=$1 AND config_digest=$2 AND input_contract='corpus' AND status='completed'
  ORDER BY created_at DESC,id DESC LIMIT 1`;
/** Who last asked for a pass of the listening of this brand. */
const LISTENING_ACTOR = `SELECT requested_by_user_id actor_user_id FROM signal_listening_runs WHERE workspace_id=$1 AND kind='listening'
  AND status IN('completed','cap_reached') ORDER BY created_at DESC,id DESC LIMIT 1`;
/** The maps the brand's map was extended from, nearest first: the answers of its mentions are under one of them. */
const ANCESTORS = `WITH RECURSIVE line AS (
    SELECT map.extends_map_id id,1 depth FROM signal_mass_labeling_maps map WHERE map.workspace_id=$1 AND map.id=$2 AND map.extends_map_id IS NOT NULL
    UNION ALL SELECT map.extends_map_id,line.depth+1 FROM line JOIN signal_mass_labeling_maps map ON map.workspace_id=$1 AND map.id=line.id
      WHERE map.extends_map_id IS NOT NULL AND line.depth<16)
  SELECT id FROM line ORDER BY depth`;
const KEEP = `INSERT INTO signal_automatic_processing_steps(workspace_id,step,target,outcome,reference_id,error_code,actor_user_id) VALUES($1,$2,$3,$4,$5,$6,$7)
  ON CONFLICT (workspace_id,step,target) DO UPDATE SET outcome=excluded.outcome,reference_id=COALESCE(excluded.reference_id,signal_automatic_processing_steps.reference_id),
    error_code=excluded.error_code,updated_at=clock_timestamp()
  WHERE signal_automatic_processing_steps.outcome='requested' AND excluded.outcome='refused'`;

const code = (error: unknown) => error instanceof SignalLabelingError || error instanceof SignalWorkspaceEmbeddingsError ? error.code : null;

/**
 * One turn of the engine: looks at the brands that have something to start and starts the next step of each. A step
 * that cannot start because something else is in flight is left for the next turn. An error nobody has a name for is
 * not kept as a refusal: it is thrown, and the turn after tries again.
 */
export async function advanceSignalAutomaticProcessingV1(args: { database: Database;
  /** The profile vectors are made with. The worker has it; a map made with another is not extended by the engine. */
  embedding_profile: SignalWorkspaceEmbeddingProfileV1;
  /** What the worker can send today: its own keys and switches. A step whose provider is off waits. */
  available: { vectors: boolean; classification: boolean; listening: boolean };
  limit?: number;
  /** The steps it starts. They are the product's own; a test passes others in their place. */
  parts?: { quote?: typeof quoteSignalWorkspaceEmbeddingsStoreV1; vectors?: typeof requestSignalWorkspaceEmbeddingsStoreV1;
    extension?: typeof enqueueMassLabelingExtensionV2; carry?: typeof carrySignalListeningAnswersV1; listening?: typeof requestSignalListeningV1 } }): Promise<SignalAutomaticAdvanceV1[]> {
  const quote = args.parts?.quote ?? quoteSignalWorkspaceEmbeddingsStoreV1, vectors = args.parts?.vectors ?? requestSignalWorkspaceEmbeddingsStoreV1,
    extension = args.parts?.extension ?? enqueueMassLabelingExtensionV2, carry = args.parts?.carry ?? carrySignalListeningAnswersV1,
    listening = args.parts?.listening ?? requestSignalListeningV1;
  const database = args.database, done: SignalAutomaticAdvanceV1[] = [];
  const candidates = (await database.query<Candidate>(SIGNAL_AUTOMATIC_PROCESSING_CANDIDATES_SQL_V1, [Math.max(1, Math.min(32, args.limit ?? 8))])).rows;
  for (const candidate of candidates) {
    const workspace_id = candidate.workspace_id;
    const keep = async (step: SignalAutomaticStepV1, target: string, outcome: "requested" | "refused", reference_id: string | null, error_code: string | null, actor: string | null) => {
      await database.query(KEEP, [workspace_id, step, target, outcome, reference_id, error_code, actor]);
      done.push({ workspace_id, step, target, outcome, code: error_code });
    };
    const wait = (step: SignalAutomaticStepV1, target: string, reason: string) => { done.push({ workspace_id, step, target, outcome: "waiting", code: reason }); };
    const busy = async (sql: string, params: unknown[]) => (await database.query(sql, params)).rows.length > 0;
    const actor = async (sql: string, params: unknown[]) => (await database.query<{ actor_user_id: string | null }>(sql, params)).rows[0]?.actor_user_id ?? null;

    if (candidate.load_waits) {
      const preparation = candidate.preparation_run_id!, target = candidate.input_revision;
      const asks = await actor(EXTENSION_ACTOR, [workspace_id, candidate.served_map_id]);
      if (!asks) { await keep("extension", target, "refused", null, "automatic_processing_actor_required", null); continue; }
      // 1. The vectors of what is new.
      if (candidate.vectors_run_id) {
        const run = (await database.query<{ status: string; error_code: string | null }>(
          "SELECT status,error_code FROM signal_workspace_embedding_runs WHERE id=$1 AND workspace_id=$2", [candidate.vectors_run_id, workspace_id])).rows[0];
        if (run?.status === "queued" || run?.status === "running") { wait("vectors", preparation, "workspace_embedding_already_running"); continue; }
        if (run?.status !== "completed") { await keep("vectors", preparation, "refused", null, run?.error_code ?? "workspace_embedding_worker_failed", null); continue; }
      } else {
        if (candidate.embedding_config_digest !== args.embedding_profile.config_digest) {
          await keep("vectors", preparation, "refused", null, "automatic_processing_embedding_profile_changed", null); continue;
        }
        const vectorsActor = await actor(VECTORS_ACTOR, [workspace_id, args.embedding_profile.config_digest]) ?? asks;
        try {
          const quoted = await quote({ database, workspace_id, actor_user_id: vectorsActor, profile: args.embedding_profile });
          if (quoted.preparation_run_id !== preparation) { wait("vectors", preparation, "workspace_embedding_quote_changed"); continue; }
          if (quoted.missing_asset_chunks > 0) {
            // Vectors someone else asked for are being made: when they end, what is missing is looked at again.
            if (await busy("SELECT 1 FROM signal_workspace_embedding_runs WHERE workspace_id=$1 AND config_digest=$2 AND status IN('queued','running') LIMIT 1",
              [workspace_id, args.embedding_profile.config_digest])) { wait("vectors", preparation, "workspace_embedding_already_running"); continue; }
            if (!args.available.vectors) { wait("vectors", preparation, "workspace_embedding_provider_unavailable"); continue; }
            // A run of this person for this same text failed before: going on with it is «Continue», a person's.
            if (quoted.resume_run_id) { await keep("vectors", preparation, "refused", quoted.resume_run_id, "automatic_processing_vectors_failed_before", vectorsActor); continue; }
            const request = { database, workspace_id, actor_user_id: vectorsActor, idempotency_key: `automatic-vectors-${preparation}`,
              preparation_run_id: quoted.preparation_run_id, quote_digest: quoted.quote_digest, profile: args.embedding_profile, provider_available: true };
            let made: { run_id: string };
            try { made = await vectors({ ...request, hard_cap_micro_usd: signalAutomaticCeilingMicroUsdV1(quoted.estimated_upper_micro_usd) }); }
            catch (error) {
              // The brand's policy sets a ceiling under the server's: the run is asked under what the quote says it
              // can cost at most, which is the least a run is admitted with.
              if (code(error) !== "workspace_embedding_budget_exceeds_limit") throw error;
              made = await vectors({ ...request, idempotency_key: `${request.idempotency_key}-quote`, hard_cap_micro_usd: quoted.estimated_upper_micro_usd });
            }
            await keep("vectors", preparation, "requested", made.run_id, null, vectorsActor);
            continue;
          }
        } catch (error) {
          const refused = code(error);
          if (!refused) throw error;
          if (refused === "workspace_embedding_already_running" || refused === "workspace_embedding_quote_changed") { wait("vectors", preparation, refused); continue; }
          await keep("vectors", preparation, "refused", null, refused, vectorsActor); continue;
        }
      }
      // 2. The load added to the map and classified. Refused while something asks the listening or classifies the
      //    family: a request left now would fail on it, and a failed request waits for a person.
      if (!args.available.classification) { wait("extension", target, "mass_labeling_provider_unavailable"); continue; }
      if (await busy(LISTENING_BUSY, [workspace_id])) { wait("extension", target, "listening_run_active"); continue; }
      if (await busy(CLASSIFICATION_BUSY, [workspace_id, candidate.served_map_id])) { wait("extension", target, "mass_labeling_run_active"); continue; }
      try {
        const queued = await extension({ database, workspace_id, actor_user_id: asks, idempotency_key: signalAutomaticRequestKeyV1("extension", workspace_id, target) });
        await keep("extension", target, "requested", queued.request_id, null, asks);
      } catch (error) {
        const refused = code(error);
        if (!refused) throw error;
        await keep("extension", target, "refused", null, refused, asks);
      }
      continue;
    }

    // 3. The brand is served from the extension the engine asked for. Its mentions' answers follow them to it, and
    //    what the load brought is asked.
    const target = candidate.served_map_id;
    if (!args.available.listening) { wait("listening", target, "listening_provider_unavailable"); continue; }
    if (await busy(LISTENING_BUSY, [workspace_id])) { wait("listening", target, "listening_run_active"); continue; }
    const asks = await actor(LISTENING_ACTOR, [workspace_id]) ?? candidate.extension_actor_user_id;
    if (!asks) { await keep("listening", target, "refused", null, "automatic_processing_actor_required", null); continue; }
    try {
      for (const ancestor of (await database.query<{ id: string }>(ANCESTORS, [workspace_id, target])).rows) {
        await carry({ database, workspace_id, actor_user_id: asks, from_map_id: ancestor.id });
      }
      const run = await listening({ database, workspace_id, actor_user_id: asks, idempotency_key: signalAutomaticRequestKeyV1("listening", workspace_id, target) });
      await keep("listening", target, "requested", run.run_id, null, asks);
    } catch (error) {
      const refused = code(error);
      if (!refused) throw error;
      // A pass asked for in between, or the brand moved to another map: the next turn looks again.
      if (refused === "listening_run_active" || refused === "listening_population_changed") { wait("listening", target, refused); continue; }
      await keep("listening", target, "refused", null, refused, asks);
    }
  }
  return done;
}
