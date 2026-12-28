import { appendCovers } from "./signal-append-cut";
import { provedAppend } from "./signal-extension-append";
import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { signalWorkspaceEmbeddingDigestV1 as digest } from "@noisia/query-engine";
import { SignalLabelingError } from "./signal-labeling-runs";
import { insertMassLabelingMapItemsV1, prepareMassLabelingMapScoresV1 } from "./signal-mass-labeling-map-sql";
import { inspectFacetContextChangeV1, type LabelingDatabaseV1 } from "./signal-mention-facets";
import { loadSignalWorkspaceCapabilitiesStoreV1 } from "./signal-workspace-capabilities";
import { signalWorkspaceFeatureEnabledV1 } from "./signal-workspace-features";

/**
 * A new load of mentions extends the brand's map instead of making another one.
 *
 * A map was made once, over every mention the brand had that day. A second load then needed a whole new map: new
 * topics with new keys, a new digest for every mention (so no answer already paid for was recognised), and nothing
 * of what people had corrected applied any more. An extension is the next map of the same family:
 *
 * - the same topics, with the same keys, wording and centre;
 * - the mentions the family already held, copied as they are, with the digest they had: every answer they have still
 *   answers them, on this map and on the one before;
 * - the mentions the load brought, each with its closest topics, worked out against the centres the family keeps, the
 *   way the first map worked them out. Their digest carries the family's, not the map's, so the next extension keeps it.
 *
 * A mention whose text changed is a new mention: it gets a new digest and is asked again. A mention that is no longer
 * in the corpus is not copied.
 *
 * What a copied mention already has goes with it: what people corrected, and its classification (the result of the
 * call that was paid for it, and its answers about each interest of the study). A result that ended in an error is not
 * carried: that mention is classified again, with the new ones. So the classification of an extended map only has the
 * new mentions left to ask.
 *
 * The brand keeps listening on the map it listened on. The extension becomes its map when its own classification
 * finishes, the way every map does: what clients see is read from a map that is classified in full.
 *
 * Only while the brand's own context (its names, aliases and how it is told apart from others) is the one the map was
 * made under. If it changed, the map is not extended: it has to be made again, exactly as without a new load.
 */

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu;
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

/** What an extension did, kept with its map. */
export type MassLabelingMapExtensionV1 = { contract_version: "mass-labeling-map-extension-v1";
  /** The revision of the corpus the map it extends was made on, and the one this map is made on. */
  from_input_revision: string; input_revision: string;
  /** Mentions kept as they were, with their digest and so with every answer they have. */
  copied: number;
  /** Mentions the load brought. */
  new: number;
  /** Mentions the family held whose text changed: they enter as new ones, with a new digest. */
  changed: number;
  /** Mentions the family held that are no longer in the corpus: they are not copied. */
  retired: number;
  /** The classification the copied mentions bring with them: how many results and how many answers about an interest
   * of the study were carried, and how many mentions of this map are left to classify. */
  classification: { carried: number; interests_carried: number; pending: number };
  /** The digest the new mentions' digests carry: the one of the map that began the family. */
  family_map_digest: string };
export type MassLabelingMapExtensionResultV1 = { map_id: string; extends_map_id: string; family_map_id: string; root_count: number; replayed: boolean;
  extension: MassLabelingMapExtensionV1 };

type MapRow = { id: string; source_engine_execution_id: string; input_revision: string; embedding_config_digest: string; map_digest: string; entity_context_digest: string;
  assignments_artifact_id: string; assignments_digest: string; consolidation_artifact_id: string; consolidation_digest: string; catalog: unknown[];
  root_count: number; extends_map_id: string | null; family_map_id: string | null; extension: MassLabelingMapExtensionV1 | null };
const MAP = `id,source_engine_execution_id,input_revision::text,embedding_config_digest,map_digest,entity_context_digest,assignments_artifact_id,assignments_digest,
  consolidation_artifact_id,consolidation_digest,catalog,root_count,extends_map_id,family_map_id,extension`;
const ITEM_COLUMNS = "workspace_id,map_id,root_id,ordinal,input_digest,root_fingerprint,chunk_index,chunk_sha256,text,candidates";

/** The last map of a family ($2, the map that began it), in the workspace $1: the one a new load extends. */
const LATEST_OF_FAMILY = `SELECT ${MAP} FROM signal_mass_labeling_maps WHERE workspace_id=$1 AND (id=$2 OR family_map_id=$2)
  ORDER BY input_revision DESC,created_at DESC,id DESC LIMIT 1`;
/** For the map a brand is served from, the id of the last map of its family. */
export async function latestMassLabelingFamilyMapIdV1(client: Client, args: { workspace_id: string; map_id: string }): Promise<string> {
  return (await client.query<{ id: string }>(`SELECT latest.id FROM signal_mass_labeling_maps chosen JOIN signal_mass_labeling_maps latest
      ON latest.workspace_id=chosen.workspace_id AND COALESCE(latest.family_map_id,latest.id)=COALESCE(chosen.family_map_id,chosen.id)
    WHERE chosen.workspace_id=$1 AND chosen.id=$2 ORDER BY latest.input_revision DESC,latest.created_at DESC,latest.id DESC LIMIT 1`,
    [args.workspace_id, args.map_id])).rows[0]?.id ?? args.map_id;
}
/** What the corpus holds today ($2, its preparation) against what a map holds ($3): kept as they are, changed, gone, new. */
const COUNTS = `WITH now AS (
    SELECT root_id,fingerprint FROM signal_corpus_manifest_v1 WHERE workspace_id=$1 AND run_id=$2 AND disposition='eligible'),
  old AS (SELECT root_id,root_fingerprint FROM signal_map_items_v1 WHERE workspace_id=$1 AND map_id=$3)
  SELECT (count(*) FILTER (WHERE old.root_id IS NOT NULL AND now.root_id IS NOT NULL AND now.fingerprint=old.root_fingerprint))::int copied,
    (count(*) FILTER (WHERE old.root_id IS NOT NULL AND now.root_id IS NOT NULL AND now.fingerprint<>old.root_fingerprint))::int changed,
    (count(*) FILTER (WHERE now.root_id IS NULL))::int retired,(count(*) FILTER (WHERE old.root_id IS NULL))::int fresh
  FROM now FULL JOIN old USING(root_id)`;
/** What the mentions that are kept bring with them from that map: results that did not end in an error, and answers about an interest. */
const CARRY = `WITH kept AS (
    SELECT old.root_id FROM signal_map_items_v1 old
    JOIN signal_corpus_manifest_v1 now ON now.workspace_id=old.workspace_id AND now.run_id=$2 AND now.root_id=old.root_id
      AND now.disposition='eligible' AND now.fingerprint=old.root_fingerprint
    WHERE old.workspace_id=$1 AND old.map_id=$3)
  SELECT (SELECT count(*) FROM kept JOIN signal_map_results_v1 result ON result.map_id=$3 AND result.root_id=kept.root_id
      AND result.status<>'error')::int results,
    (SELECT count(*) FROM kept JOIN signal_mass_labeling_study_interest_results stored ON stored.workspace_id=$1 AND stored.map_id=$3
      AND stored.root_id=kept.root_id)::int interests`;

/** What the screen reads of a load that was asked to be added and is not on a map yet. */
export type MassLabelingLoadRequestV2 = { status: "queued" | "running" | "failed"; error_code: string | null; requested_at: string; started_at: string | null };
/** The load that was asked to be added to today's corpus and is not done: waiting, being added, or failed. Null
 * otherwise (nothing asked, done, or asked for a corpus that has moved on since). */
export async function loadMassLabelingLoadRequestV2(client: Client, args: { workspace_id: string }): Promise<MassLabelingLoadRequestV2 | null> {
  return (await client.query<MassLabelingLoadRequestV2>(`SELECT request.status,request.error_code,request.created_at requested_at,request.started_at
    FROM signal_mass_labeling_extension_requests request
    JOIN signal_corpus_preparation_input_state state ON state.workspace_id=request.workspace_id AND state.input_revision=request.input_revision
    WHERE request.workspace_id=$1 AND request.status IN('queued','running','failed')`, [args.workspace_id])).rows[0] ?? null;
}

/** What extending a map would do, before it is done: nothing is written. */
export type MassLabelingExtensionPreviewV1 = {
  /** The revision the corpus has today, later than the map's. */
  input_revision: string;
  /** Whether the load is prepared (its texts cut and counted). Until it is, nothing can be said of it. */
  prepared: boolean;
  copied: number | null; new: number | null; changed: number | null; retired: number | null;
  /** Mentions that would be left to classify: the new ones, the changed ones and the kept ones without a result. */
  pending: number | null;
  /** The size of what a pass would send for them, worked out from the average of the map's own mentions: an estimate. */
  pending_characters: number | null };
/**
 * For the map a brand is served from: what a new load would add to it. Null when the map is the one of today's corpus.
 * Read only. The caller has checked who asks.
 */
export async function previewMassLabelingExtensionV1(client: Client, args: { workspace_id: string; map_id: string }): Promise<MassLabelingExtensionPreviewV1 | null> {
  const row = (await client.query<{ input_revision: string; map_revision: string; preparation_id: string | null }>(`SELECT state.input_revision::text,map.input_revision::text map_revision,
      (SELECT run.id FROM signal_corpus_preparation_runs run WHERE run.workspace_id=state.workspace_id AND run.input_revision=state.input_revision AND run.status='completed'
        AND (run.policy_valid_until IS NULL OR run.policy_valid_until>now()) ORDER BY run.completed_at DESC NULLS LAST,run.id LIMIT 1) preparation_id
    FROM signal_corpus_preparation_input_state state JOIN signal_mass_labeling_maps map ON map.workspace_id=state.workspace_id AND map.id=$2
    WHERE state.workspace_id=$1`, [args.workspace_id, args.map_id])).rows[0];
  if (!row || BigInt(row.input_revision) <= BigInt(row.map_revision)) return null;
  if (!row.preparation_id) return { input_revision: row.input_revision, prepared: false, copied: null, new: null, changed: null, retired: null, pending: null, pending_characters: null };
  const counts = (await client.query<{ copied: number; changed: number; retired: number; fresh: number }>(COUNTS, [args.workspace_id, row.preparation_id, args.map_id])).rows[0]!;
  const carry = (await client.query<{ results: number }>(CARRY, [args.workspace_id, row.preparation_id, args.map_id])).rows[0]!;
  const size = (await client.query<{ average: number | null }>(`SELECT avg(length(text)+length(candidates::text))::float8 average FROM (
      SELECT text,candidates FROM signal_map_items_v1 WHERE workspace_id=$1 AND map_id=$2 ORDER BY ordinal LIMIT 2000) sample`, [args.workspace_id, args.map_id])).rows[0]?.average ?? 0;
  const pending = counts.fresh + counts.changed + (counts.copied - carry.results);
  return { input_revision: row.input_revision, prepared: true, copied: counts.copied, new: counts.fresh, changed: counts.changed, retired: counts.retired,
    pending, pending_characters: Math.ceil(pending * size) };
}

/**
 * Extends the brand's map (the last one of the family of the map it listens on) to the revision its corpus has today.
 * Asking again for the same revision finds the extension already made. Refused while a pass or a loop of the listening is asking: they read the map they began on.
 */
export async function extendMassLabelingMapV1(args: { target_revision?:string; database: LabelingDatabaseV1; workspace_id: string; actor_user_id: string; copy_page?: number;
  /** The parts that read the brand's context and that give each new mention its closest topics. They are the first
   * map's own; a test passes others in their place. */
  parts?: { context?: (client: Client, workspace_id: string) => Promise<{ digest: string }>;
    score?: typeof prepareMassLabelingMapScoresV1; write?: typeof insertMassLabelingMapItemsV1 } }): Promise<MassLabelingMapExtensionResultV1> {
  const readContext = args.parts?.context ?? inspectFacetContextChangeV1, score = args.parts?.score ?? prepareMassLabelingMapScoresV1,
    write = args.parts?.write ?? insertMassLabelingMapItemsV1;
  const page = args.copy_page ?? 5000;
  if (!uuid.test(args.workspace_id) || !uuid.test(args.actor_user_id) || !Number.isSafeInteger(page) || page < 1) fail("mass_labeling_extension_invalid", 422);
  // Who asks is checked in a transaction of its own that ends at once: the check holds the row of the person who asks,
  // and the map takes minutes to build.
  await transaction(args.database, async client => {
    const caps = await loadSignalWorkspaceCapabilitiesStoreV1({ queryable: client, workspace_id: args.workspace_id, actor_user_id: args.actor_user_id, lock_authority: true });
    if (!caps.can_request_processing || !caps.can_edit_topics) fail("mass_labeling_forbidden", 403);
    if (!await signalWorkspaceFeatureEnabledV1({ queryable: client, workspace_id: args.workspace_id, feature: "mass_labeling" })) fail("mass_labeling_not_enabled", 404);
  });
  return transaction(args.database, async client => {
    // The map is built in one transaction, all of it or none, as the first one is. Its largest statements read every
    // new mention with its vectors: they get the room a map of a real brand needs.
    await client.query("SET LOCAL statement_timeout='10min'");
    // The locks a new map and a request of the listening take: neither starts while the map is extended.
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended('mfp-labeling:'||$1,0))", [args.workspace_id]);
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended('signal-listening:'||$1,0))", [args.workspace_id]);
    const selection = (await client.query<{ map_id: string }>(
      "SELECT map_id FROM signal_mass_labeling_selections WHERE workspace_id=$1", [args.workspace_id])).rows[0];
    if (!selection) fail("mass_labeling_extension_selection_required");
    const chosen = (await client.query<MapRow>(`SELECT ${MAP} FROM signal_mass_labeling_maps WHERE workspace_id=$1 AND id=$2`, [args.workspace_id, selection.map_id])).rows[0];
    if (!chosen) fail("mass_labeling_extension_selection_required");
    // The map that is extended is the last one of the family, which is not always the one the brand is served from: a
    // load that arrives while the extension of the load before is still being classified extends that extension. So
    // what the earlier load brought, and whatever of it was already classified, is copied and not paid for again.
    const parent = (await client.query<MapRow>(`${LATEST_OF_FAMILY}`, [args.workspace_id, chosen.family_map_id ?? chosen.id])).rows[0] ?? chosen;
    const state = (await client.query<{ input_revision: string }>("SELECT input_revision::text FROM signal_corpus_preparation_input_state WHERE workspace_id=$1",
      [args.workspace_id])).rows[0];
    if (!state) fail("mass_labeling_extension_corpus_required");
    if(args.target_revision && state.input_revision!==args.target_revision){
      const valid=await client.query(`SELECT FROM signal_corpus_preparation_input_state s WHERE workspace_id=$1
        AND ${appendCovers("s","$2::bigint")}`, [args.workspace_id,args.target_revision]);
      if(!valid.rows.length)fail("mass_labeling_extension_preparation_required");
      state.input_revision=args.target_revision;
    }
    const family_map_id = parent.family_map_id ?? parent.id;
    // Asked again for a load that already has its extension (and the brand is not on it yet): that one is the answer.
    if (parent.id !== chosen.id && parent.extends_map_id && parent.extension && BigInt(parent.input_revision) === BigInt(state.input_revision))
      return { map_id: parent.id, extends_map_id: parent.extends_map_id, family_map_id, root_count: parent.root_count, replayed: true, extension: parent.extension };
    // Nothing to extend to: the map is already the one of today's corpus.
    if (BigInt(state.input_revision) <= BigInt(parent.input_revision)) fail("mass_labeling_extension_not_needed");
    if ((await client.query(`SELECT 1 FROM signal_listening_runs WHERE workspace_id=$1 AND status IN('queued','running')
      UNION ALL SELECT 1 FROM signal_listening_cycles WHERE workspace_id=$1 AND status IN('queued','running') LIMIT 1`, [args.workspace_id])).rows.length) fail("listening_run_active");
    // A pass still writing on the map that is extended would leave results behind that nobody carries. It stops by
    // itself once the corpus moved (its map is no longer today's); until it has, the load waits.
    if ((await client.query(`SELECT 1 FROM signal_mass_labeling_runs mass JOIN signal_labeling_runs run ON run.id=mass.run_id AND run.workspace_id=mass.workspace_id
      WHERE mass.workspace_id=$1 AND mass.map_id=$2 AND run.status IN('queued','running') LIMIT 1`, [args.workspace_id, parent.id])).rows.length) fail("mass_labeling_run_active");
    const preparation = (await client.query<{ id: string }>(`SELECT id FROM signal_corpus_preparation_runs
      WHERE workspace_id=$1 AND input_revision=$2 AND status='completed' AND (policy_valid_until IS NULL OR policy_valid_until>now())
      ORDER BY completed_at DESC NULLS LAST,id LIMIT 1`, [args.workspace_id, state.input_revision])).rows[0];
    if (!preparation) fail("mass_labeling_extension_preparation_required");
    const family = family_map_id === parent.id ? parent
      : (await client.query<MapRow>(`SELECT ${MAP} FROM signal_mass_labeling_maps WHERE workspace_id=$1 AND id=$2`, [args.workspace_id, family_map_id])).rows[0];
    if (!family) fail("mass_labeling_extension_family_invalid");
    // What the corpus holds today against what the map it extends holds.
    const layered=(await client.query("SELECT 1 FROM signal_map_layers WHERE workspace_id=$1 AND map_id=$2",
      [args.workspace_id,parent.id])).rows.length>0;
    const fresh=await provedAppend(client,args.workspace_id,parent.id,preparation.id);
    const counts = fresh ? {copied:parent.root_count,changed:0,retired:0,fresh:fresh.length} : (await client.query<{ copied: number; changed: number; retired: number; fresh: number }>(COUNTS, [args.workspace_id, preparation.id, parent.id])).rows[0]!;
    const asked = counts.fresh + counts.changed, root_count = counts.copied + asked;
    if (root_count < 1) fail("mass_labeling_extension_corpus_required");
    // What the mentions that are kept bring with them from the map it extends.
    const carry = fresh ? (await client.query<{results:number;interests:number}>(`SELECT
      CASE WHEN EXISTS(SELECT FROM signal_map_receipt_seals WHERE workspace_id=$1 AND map_id=$2) THEN m.root_count
      ELSE (SELECT count(*)::int FROM signal_mass_labeling_results r
        WHERE r.workspace_id=$1 AND r.map_id=$2 AND r.status<>'error' AND (l.head IS NULL OR NOT r.inherited))
        + CASE WHEN l.head IS NULL THEN 0 ELSE m.root_count-l.head END END results,
      (SELECT count(*)::int FROM signal_mass_labeling_study_interest_results WHERE workspace_id=$1 AND map_id=$2) interests
      FROM signal_mass_labeling_maps m LEFT JOIN signal_map_layers l ON l.map_id=m.id
      WHERE m.workspace_id=$1 AND m.id=$2`,
      [args.workspace_id,parent.id])).rows[0]! :
      (await client.query<{ results: number; interests: number }>(CARRY, [args.workspace_id, preparation.id, parent.id])).rows[0]!;
    // What the brand says of itself and of the others it is told apart from (names, aliases, how to tell them apart) is
    // what its mentions were classified under. A map made under other words is not the map of today, and its
    // classification is not carried as if it were: the map is made again, as it is without a new load.
    const context = await readContext(client, args.workspace_id);
    if (context.digest !== parent.entity_context_digest) fail("mass_labeling_context_changed");
    const extension: MassLabelingMapExtensionV1 = { contract_version: "mass-labeling-map-extension-v1", from_input_revision: parent.input_revision,
      input_revision: state.input_revision, copied: counts.copied, new: counts.fresh, changed: counts.changed, retired: counts.retired,
      classification: { carried: carry.results, interests_carried: carry.interests, pending: root_count - carry.results },
      family_map_digest: family.map_digest };
    const map_id = randomUUID();
    const map_digest = digest({ extends_map_digest: parent.map_digest, family_map_digest: family.map_digest, input_revision: state.input_revision,
      preparation_run_id: preparation.id, context_digest: context.digest });
    await client.query(`INSERT INTO signal_mass_labeling_maps(id,workspace_id,source_engine_execution_id,preparation_run_id,input_revision,embedding_config_digest,
        map_digest,entity_context_digest,assignments_artifact_id,assignments_digest,catalog,root_count,created_by_user_id,consolidation_artifact_id,consolidation_digest,
        extends_map_id,family_map_id,extension)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13,$14,$15,$16,$17,$18::jsonb)`, [map_id, args.workspace_id, parent.source_engine_execution_id,
      preparation.id, state.input_revision, parent.embedding_config_digest, map_digest, context.digest, parent.assignments_artifact_id, parent.assignments_digest,
      JSON.stringify(parent.catalog), root_count, args.actor_user_id, parent.consolidation_artifact_id, parent.consolidation_digest, parent.id, family_map_id,
      JSON.stringify(extension)]);
    // The same topics, with the centre each one has.
    await client.query(`INSERT INTO signal_mass_labeling_topics(workspace_id,map_id,topic_key,definition_digest,group_ids,centroid)
      SELECT workspace_id,$3,topic_key,definition_digest,group_ids,centroid FROM signal_mass_labeling_topics WHERE workspace_id=$1 AND map_id=$2`,
      [args.workspace_id, parent.id, map_id]);
    if (asked > 0) {
      // provedAppend enumerated these exact physical additions. Only a
      // reconciliation after a correction needs to expand prior manifests.
      const inputs=fresh?"signal_corpus_preparation_items":"signal_corpus_manifest_v1";
      // The mentions the load brought, and the ones whose text changed: each chunk with its vector, as the first map
      // read them, and the same statements that gave every mention of the first map its closest topics.
      await client.query("DROP TABLE IF EXISTS pg_temp.mass_chunks,pg_temp.mass_assignments,pg_temp.mass_scores,pg_temp.mass_topic_vectors,pg_temp.mass_map_items,pg_temp.mass_map_roots,pg_temp.mass_batch_chunks,pg_temp.mass_root_vectors,pg_temp.mass_candidate_catalog");
      await client.query(`CREATE TEMP TABLE mass_chunks ON COMMIT DROP AS
        SELECT item.root_id,item.fingerprint,asset.full_text,(chunk.ordinality-1)::int chunk_index,
          chunk.value->>'sha256' chunk_sha256,(chunk.value->>'start')::int start_offset,(chunk.value->>'end')::int end_offset,
          cache.embedding
        FROM ${inputs} item
        JOIN signal_corpus_text_assets asset ON asset.workspace_id=item.workspace_id AND asset.text_sha256=item.asset_sha256
          AND asset.chunk_policy_version=item.chunk_policy_version
        CROSS JOIN LATERAL jsonb_array_elements(asset.chunks->'chunks') WITH ORDINALITY chunk
        JOIN signal_workspace_chunk_embeddings cache ON cache.workspace_id=item.workspace_id
          AND cache.config_digest=$3 AND cache.chunk_sha256=chunk.value->>'sha256'
        WHERE item.workspace_id=$1 AND item.run_id=$2 AND item.disposition='eligible'
          ${fresh?"AND item.root_id=ANY($4::uuid[])":`AND NOT EXISTS(SELECT 1 FROM signal_map_items_v1 old WHERE old.workspace_id=$1 AND old.map_id=$4
            AND old.root_id=item.root_id AND old.root_fingerprint=item.fingerprint)`}`,
        [args.workspace_id, preparation.id, parent.embedding_config_digest, fresh??parent.id]);
      await client.query("CREATE UNIQUE INDEX mass_chunks_root ON mass_chunks(root_id,chunk_index)");
      // Every chunk of every one of them has its vector, or the map is not extended: a mention without one would be
      // left out without anybody knowing.
      const expected = (await client.query<{ chunks: number }>(`SELECT COALESCE(sum(jsonb_array_length(asset.chunks->'chunks')),0)::int chunks
        FROM ${inputs} item
        JOIN signal_corpus_text_assets asset ON asset.workspace_id=item.workspace_id AND asset.text_sha256=item.asset_sha256
          AND asset.chunk_policy_version=item.chunk_policy_version
        WHERE item.workspace_id=$1 AND item.run_id=$2 AND item.disposition='eligible'
          ${fresh?"AND item.root_id=ANY($3::uuid[])":`AND NOT EXISTS(SELECT 1 FROM signal_map_items_v1 old WHERE old.workspace_id=$1 AND old.map_id=$3
            AND old.root_id=item.root_id AND old.root_fingerprint=item.fingerprint)`}`, [args.workspace_id, preparation.id, fresh??parent.id])).rows[0]!.chunks;
      const held = (await client.query<{ chunks: number; roots: number }>("SELECT count(*)::int chunks,count(DISTINCT root_id)::int roots FROM mass_chunks")).rows[0]!;
      if (held.roots !== asked || held.chunks !== expected) fail("mass_labeling_vectors_incomplete");
      await client.query("ANALYZE mass_chunks");
      await score(client, map_id);
      // They take the first places of the map, and their digest carries the family's: the next extension keeps it.
      await write(client, { workspace_id: args.workspace_id, map_id, catalog: parent.catalog, map_digest: family.map_digest, expected_roots: asked });
    }
    // Only an exact additive manifest over a fully settled predecessor
    // can share responses. Partial runs, interest receipts, changed roots
    // and withdrawals take the reconciler with all original row checks.
    const shared=fresh && carry.results===parent.root_count && carry.interests===0 &&
      (await client.query(`INSERT INTO signal_map_layers(workspace_id,map_id,head,sources)
        SELECT m.workspace_id,m.id,$4::int,array_prepend(m.extends_map_id,coalesce(l.sources,'{}'::uuid[]))
        FROM signal_mass_labeling_maps m
        JOIN signal_corpus_preparation_runs a ON a.workspace_id=m.workspace_id AND a.id=m.preparation_run_id
        JOIN signal_mass_labeling_maps p ON p.workspace_id=m.workspace_id AND p.id=m.extends_map_id
        LEFT JOIN signal_map_layers l ON l.map_id=p.id AND l.workspace_id=p.workspace_id
        WHERE m.workspace_id=$1 AND m.id=$2 AND m.extends_map_id=$3 AND a.manifest_sources[1]=p.preparation_run_id`,
        [args.workspace_id,map_id,parent.id,asked])).rowCount===1;
    // The mentions the family already held, as they are, after them. In pages: the rows they bring with them (their
    // topics to be, their segment) are written by the table itself, statement by statement.
    const reconcile=layered?layerCopy:familyCopySqlV1;
    const last = shared ? 0 : (await client.query<{ last: number | null }>("SELECT max(ordinal)::int last FROM signal_map_items_v1 WHERE workspace_id=$1 AND map_id=$2",
      [args.workspace_id, parent.id])).rows[0]?.last ?? 0;
    let copied = shared ? counts.copied : 0;
    for (let at = 0; at < last; at += page) {
      // Preserve 0271's physical keys for overrides, receipts and historical
      // readers. A proved append preserves the predecessor's exact ordering.
      const batch=fresh ? await client.query(`INSERT INTO signal_mass_labeling_items(${ITEM_COLUMNS})
        SELECT workspace_id,$3,root_id,ordinal+$5::int,input_digest,root_fingerprint,chunk_index,chunk_sha256,text,candidates
        FROM signal_map_items_v1 WHERE workspace_id=$1 AND map_id=$2 AND ordinal>$4::int AND ordinal<=$4::int+$6::int`,
        [args.workspace_id,parent.id,map_id,at,asked,page]) :
        await client.query(reconcile.items,[args.workspace_id,parent.id,map_id,preparation.id,at,asked,copied,page]);
      copied+=batch.rowCount??0;
    }
    if (copied !== counts.copied) fail("mass_labeling_extension_incomplete");
    await client.query("SET LOCAL lock_timeout='5s'");
    if(!shared)await client.query("ANALYZE signal_mass_labeling_items (workspace_id,map_id,root_id,ordinal)");
    const written = (await client.query<{ items: number; last: number }>("SELECT count(*)::int items,COALESCE(max(ordinal),0)::int last FROM signal_mass_labeling_items WHERE workspace_id=$1 AND map_id=$2",
      [args.workspace_id, map_id])).rows[0]!;
    const expectedPhysical=shared?asked:root_count;
    if (written.items !== expectedPhysical || written.last !== expectedPhysical) fail("mass_labeling_extension_incomplete");
    // What people corrected on a mention of the map goes with the mention.
    await client.query(`INSERT INTO signal_mass_labeling_overrides(workspace_id,map_id,root_id,topic_key,belongs,actor_user_id,decided_via,created_at)
      SELECT correction.workspace_id,$3,correction.root_id,correction.topic_key,correction.belongs,correction.actor_user_id,correction.decided_via,correction.created_at
      FROM signal_mass_labeling_overrides correction
      ${shared?"":`JOIN signal_map_items_v1 kept ON kept.workspace_id=correction.workspace_id AND kept.map_id=$3 AND kept.root_id=correction.root_id
        AND kept.ordinal>$4`}
      WHERE correction.workspace_id=$1 AND correction.map_id=$2 ORDER BY correction.created_at,correction.id`, [args.workspace_id, parent.id, map_id, ...(shared?[]:[asked])]);
    // The names of the topics in other languages are the catalog's, and the catalog is the same.
    await client.query(`INSERT INTO signal_mass_labeling_localizations(workspace_id,map_id,topic_key,localization,created_by_user_id,created_at)
      SELECT workspace_id,$3,topic_key,localization,created_by_user_id,created_at FROM signal_mass_labeling_localizations
      WHERE workspace_id=$1 AND map_id=$2`, [args.workspace_id, parent.id, map_id]);
    if(shared)return { map_id, extends_map_id: parent.id, family_map_id, root_count, replayed: false, extension };
    // The classification of a copied mention goes with it: the result of the call that was paid for it, under the same
    // call and the same pass, and its answers about each interest of the study. Both tables check every row they take
    // (the call holds this result for this mention and this digest; the interest is one the study has), so a carried
    // row is as backed as the one it comes from. In pages of the map it extends, as the mentions were.
    // A rolling deployment can precede 0404. Keep the original row guards
    // until both inherited columns and their statement guards are installed.
    const deployed=(await client.query(`SELECT count(*)=2 AS ready FROM pg_attribute a
      JOIN pg_trigger g ON g.tgrelid=a.attrelid AND g.tgenabled IN ('O','A')
      WHERE a.attname='inherited' AND NOT a.attisdropped AND (
        a.attrelid='public.signal_mass_labeling_results'::regclass AND g.tgname='mass_labeling_inherited_result_check'
        OR a.attrelid='public.signal_mass_labeling_study_interest_results'::regclass AND g.tgname='mass_labeling_inherited_interest_check')`)).rows[0]?.ready;
    const copy=deployed?reconcile:legacyCopy;
    let carried = 0, interests = 0;
    // For an exact append every settled result has a matching child item.
    // Walk the result PK directly. The migrated statement guard still checks
    // both items and the original receipt for every row. Return one cursor
    // per page, never the old responses. Keep the join for reconciliations.
    const direct=fresh && deployed;
    if(direct) {
      let cursor:string|null=null;
      while(carried<carry.results) {
        const moved:{n:number;last:string|null}=(await client.query(`WITH inherited_rows AS (
          INSERT INTO signal_mass_labeling_results(workspace_id,map_id,root_id,run_id,call_id,status,probabilities,error_code,created_at,inherited)
          SELECT workspace_id,$3,root_id,run_id,call_id,result.status,result.probabilities,error_code,created_at,true
          FROM signal_map_results_v1 result WHERE workspace_id=$1 AND map_id=$2 AND status<>'error'
            AND ($4::uuid IS NULL OR root_id>$4::uuid)
          ORDER BY root_id LIMIT $5 RETURNING root_id
        ) SELECT count(*)::int n,max(root_id::text COLLATE "C") last FROM inherited_rows`,
          [args.workspace_id,parent.id,map_id,cursor,page])).rows[0]!;
        if(!moved.n||!moved.last)fail("mass_labeling_extension_incomplete");
        cursor=moved.last;
        carried+=moved.n;
      }
    }
    for (let at = 0; at < last && (!direct || carry.interests>0); at += page) {
      const range = [args.workspace_id, parent.id, map_id, at, page];
      if(!direct)carried += (await client.query(copy.results, range)).rowCount ?? 0;
      if(carry.interests)interests += (await client.query(copy.interests, range)).rowCount ?? 0;
    }
    if (carried !== carry.results || interests !== carry.interests) fail("mass_labeling_extension_incomplete");
    await analyzeExtensionV1(client);
    return { map_id, extends_map_id: parent.id, family_map_id, root_count, replayed: false, extension };
  });
}

// Avoid sampling large JSON payloads. The pending anti-join runs immediately,
// before autovacuum can observe the new population.
export async function analyzeExtensionV1(client: Client) {
  await client.query(`ANALYZE signal_mass_labeling_results (workspace_id,map_id,root_id,status),
    signal_mass_labeling_study_interest_results (workspace_id,map_id,root_id,interest_key),
    signal_mass_labeling_root_segments (workspace_id,map_id,root_id),
    signal_mass_labeling_topic_probabilities (workspace_id,map_id,root_id,concept_key)`);
}

export type FamilyPageV1 = {
  workspace_id: string; parent_id: string; preparation_id: string; target_id: string;
  first_ordinal: number; page_size: number;
};

/** Private staging only. The caller holds the workspace lock and has checked
 * authority. One DB transaction per call. The last committed page is the cursor.
 * A new map is never visible through these rows until its header is published. */
export async function stageFamilyPageV1(client: Client, input: FamilyPageV1) {
  const {workspace_id, parent_id, preparation_id, target_id, first_ordinal, page_size} = input;
  if (!Number.isSafeInteger(page_size) || page_size<1 || page_size>5000 ||
      !Number.isSafeInteger(first_ordinal) || first_ordinal<1) fail("mass_labeling_extension_invalid",422);
  const cursor = (await client.query<{through_ordinal:number;next_offset:number;parent_id:string;preparation_id:string;start_offset:number}>(`
    SELECT through_ordinal,ordinal_offset+cardinality(roots) next_offset,parent_id,preparation_id,
      first_value(ordinal_offset) OVER (ORDER BY after_ordinal) start_offset
    FROM signal_mass_labeling_family_pages WHERE workspace_id=$1 AND target_id=$2 ORDER BY after_ordinal DESC LIMIT 1`,
    [workspace_id,target_id])).rows[0];
  if(cursor && (cursor.parent_id!==parent_id || cursor.preparation_id!==preparation_id || cursor.start_offset!==first_ordinal-1))
    fail("mass_labeling_extension_incomplete");
  const after=cursor?.through_ordinal??0;
  const offset=cursor?.next_offset??first_ordinal-1;
  const page=(await client.query<{through_ordinal:number;kept:number;pending:string[]}>(`
    WITH bounds AS (
      SELECT least(root_count,$5::int+$6::int) stop FROM signal_mass_labeling_maps
      WHERE workspace_id=$1 AND id=$2 AND root_count>$5
    ), kept AS (
      SELECT i.ordinal,i.root_id,CASE WHEN r.root_id IS NULL THEN $4::uuid ELSE i.source_id END source_id FROM signal_family_items_v1 i
      JOIN signal_corpus_manifest_v1 a ON a.workspace_id=i.workspace_id AND a.run_id=$3
        AND a.root_id=i.root_id AND a.disposition='eligible' AND a.fingerprint=i.root_fingerprint
      LEFT JOIN signal_mass_labeling_results r ON r.workspace_id=i.workspace_id AND r.map_id=i.source_id
        AND r.root_id=i.root_id AND r.status<>'error'
      WHERE i.workspace_id=$1 AND i.map_id=$2 AND i.ordinal>$5 AND i.ordinal<=$5+$6
    )
    INSERT INTO signal_mass_labeling_family_pages(workspace_id,parent_id,preparation_id,target_id,
      after_ordinal,through_ordinal,ordinal_offset,roots,sources)
    SELECT $1,$2,$3,$4,$5,stop,$7,ARRAY(SELECT root_id FROM kept ORDER BY ordinal),
      ARRAY(SELECT source_id FROM kept ORDER BY ordinal) FROM bounds
    RETURNING through_ordinal,cardinality(roots) kept,ARRAY(SELECT root_id FROM kept WHERE source_id=$4 ORDER BY ordinal) pending`,
    [workspace_id,parent_id,preparation_id,target_id,after,page_size,offset])).rows[0];
  return {done:!page,pending:page?.pending??[],through:page?.through_ordinal??after,next_offset:offset+(page?.kept??0)};
}

/** Private writer. Run after topics, in the same transaction as the header.
 * Re-read every committed page so a restart cannot strand pending roots. */
export async function writePendingFamilyItemsV1(client: Client, workspace: string, target: string) {
  return (await client.query(`INSERT INTO signal_mass_labeling_items
      (workspace_id,map_id,root_id,ordinal,input_digest,root_fingerprint,chunk_index,chunk_sha256,text,candidates)
    SELECT p.workspace_id,p.target_id,s.root_id,p.ordinal_offset+s.pos,i.input_digest,i.root_fingerprint,
      i.chunk_index,i.chunk_sha256,i.text,i.candidates
    FROM signal_mass_labeling_family_pages p
    CROSS JOIN LATERAL unnest(p.roots,p.sources) WITH ORDINALITY s(root_id,source_id,pos)
    JOIN signal_mass_labeling_items i ON i.workspace_id=p.workspace_id AND i.map_id=p.parent_id AND i.root_id=s.root_id
    WHERE p.workspace_id=$1 AND p.target_id=$2 AND s.source_id=p.target_id`,[workspace,target])).rowCount;
}

/** Only unpublished pages can be discarded. A published target is sealed. */
export async function discardFamilyPagesV1(client: Client, workspace: string, target: string) {
  return (await client.query(`DELETE FROM signal_mass_labeling_family_pages
    WHERE workspace_id=$1 AND target_id=$2`,[workspace,target])).rowCount;
}

/** Retry only the snapshot race and always with a new transaction and authority check.
 * The trigger still rejects a persistent mismatch. */
export async function stageFamilyPageWithRetryV1(database: LabelingDatabaseV1, actor_user_id: string, input: FamilyPageV1) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await transaction(database, async client => {
        const workspace_id = input.workspace_id;
        const rights = await loadSignalWorkspaceCapabilitiesStoreV1({ queryable:client, workspace_id, actor_user_id, lock_authority:true });
        if (!rights.can_request_processing || !rights.can_edit_topics) fail("mass_labeling_forbidden",403);
        if (!await signalWorkspaceFeatureEnabledV1({ queryable:client, workspace_id, feature:"mass_labeling" })) fail("mass_labeling_not_enabled",404);
        await client.query("SELECT pg_advisory_xact_lock(hashtextextended('mfp-labeling:'||$1,0))",[workspace_id]);
        if (attempt===0) await sweepFamilyPagesV1(client,workspace_id,input.target_id);
        await client.query("SELECT pg_advisory_xact_lock(hashtextextended('family:'||$1::uuid::text,0))",[input.target_id]);
        return stageFamilyPageV1(client,input);
      });
    } catch (error) {
      if (attempt>=2 || !(error instanceof Error) || error.message!=="family_lineage_invalid") throw error;
    }
  }
}

/** Caller owns a READ COMMITTED transaction. Sweep whole abandoned drafts, never
 * individual pages from an active chain. Recheck after acquiring the publication lock. */
export async function sweepFamilyPagesV1(client: Client, workspace: string, resuming?:string) {
  const targets = await client.query<{target_id:string}>(`SELECT target_id FROM signal_mass_labeling_family_pages p
    WHERE workspace_id=$1 AND target_id IS DISTINCT FROM $2::uuid AND NOT EXISTS(SELECT FROM signal_mass_labeling_maps WHERE id=p.target_id)
    GROUP BY target_id HAVING max(staged_at)<now()-interval '24 hours'
    ORDER BY max(staged_at),target_id LIMIT 25`,[workspace,resuming??null]);
  let removed=0;
  for(const {target_id} of targets.rows) {
    const lock = await client.query("SELECT pg_try_advisory_xact_lock(hashtextextended('family:'||$1,0)) acquired",[target_id]);
    if (!lock.rows[0]?.acquired) continue;
    removed += (await client.query(`DELETE FROM signal_mass_labeling_family_pages p
      WHERE workspace_id=$1 AND target_id=$2 AND NOT EXISTS(SELECT FROM signal_mass_labeling_maps WHERE id=$2)
        AND NOT EXISTS(SELECT FROM signal_mass_labeling_family_pages WHERE workspace_id=$1 AND target_id=$2
          AND staged_at>=now()-interval '24 hours')`,[workspace,target_id])).rowCount ?? 0;
  }
  return removed;
}

// Shared by the compatibility writer and its migrated-schema scale test.
function copyStatements(inherited:boolean,layered=false){
  const items=layered?"signal_map_items_v1":"signal_mass_labeling_items";
  const results=layered?"signal_map_results_v1":"signal_mass_labeling_results";
  const column=inherited?",inherited":"",marker=inherited?",true":"";
  return {
  items: `INSERT INTO signal_mass_labeling_items(${ITEM_COLUMNS})
        SELECT old.workspace_id,$3,old.root_id,$6::int+$7::int+(row_number() OVER (ORDER BY old.ordinal))::int,old.input_digest,old.root_fingerprint,old.chunk_index,old.chunk_sha256,old.text,old.candidates
        FROM ${items} old
        JOIN signal_corpus_manifest_v1 now ON now.workspace_id=old.workspace_id AND now.run_id=$4 AND now.root_id=old.root_id
          AND now.disposition='eligible' AND now.fingerprint=old.root_fingerprint
        WHERE old.workspace_id=$1 AND old.map_id=$2 AND old.ordinal>$5 AND old.ordinal<=$5+$8::int`,
  results: `INSERT INTO signal_mass_labeling_results(workspace_id,map_id,root_id,run_id,call_id,status,probabilities,error_code,created_at${column})
        SELECT result.workspace_id,$3,result.root_id,result.run_id,result.call_id,result.status,result.probabilities,result.error_code,result.created_at${marker}
        FROM ${items} old
        JOIN signal_mass_labeling_items kept ON kept.workspace_id=old.workspace_id AND kept.map_id=$3 AND kept.root_id=old.root_id AND kept.input_digest=old.input_digest
        JOIN ${results} result ON result.map_id=old.map_id AND result.root_id=old.root_id AND result.status<>'error'
        WHERE old.workspace_id=$1 AND old.map_id=$2 AND old.ordinal>$4 AND old.ordinal<=$4+$5::int`,
  interests: `INSERT INTO signal_mass_labeling_study_interest_results(workspace_id,map_id,interest_key,definition_digest,root_id,
          input_digest,probability,request_digest,response_digest,usage,created_by_user_id,created_at${column})
        SELECT stored.workspace_id,$3,stored.interest_key,stored.definition_digest,stored.root_id,stored.input_digest,stored.probability,
          stored.request_digest,stored.response_digest,stored.usage,stored.created_by_user_id,stored.created_at${marker}
        FROM ${items} old
        JOIN signal_mass_labeling_items kept ON kept.workspace_id=old.workspace_id AND kept.map_id=$3 AND kept.root_id=old.root_id AND kept.input_digest=old.input_digest
        JOIN signal_mass_labeling_study_interest_results stored ON stored.workspace_id=old.workspace_id AND stored.map_id=old.map_id AND stored.root_id=old.root_id
        WHERE old.workspace_id=$1 AND old.map_id=$2 AND old.ordinal>$4 AND old.ordinal<=$4+$5::int`
} as const;
}
export const familyCopySqlV1=copyStatements(true);
const layerCopy=copyStatements(true,true);
const legacyCopy=copyStatements(false);
