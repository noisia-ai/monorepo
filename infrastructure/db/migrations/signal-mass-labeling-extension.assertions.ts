import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { SIGNAL_WORKSPACE_EMBEDDING_PROFILE_V1 as profile } from "@noisia/query-engine";
import { carrySignalListeningAnswersV1, ensureSignalListeningAnswersCarriedV1 } from "../signal-listening-carry";
import { familyCopySqlV1, stageFamilyPageWithRetryV1, sweepFamilyPagesV1, stageFamilyPageV1, discardFamilyPagesV1, writePendingFamilyItemsV1, extendMassLabelingMapV1, loadMassLabelingLoadRequestV2, previewMassLabelingExtensionV1 } from "../signal-mass-labeling-extension";
import { enqueueMassLabelingExtensionV2, runMassLabelingExtensionRequestV2 } from "../signal-mass-labeling-extension-queue";
import { requestMassLabelingExtensionV2 } from "../signal-mass-labeling-extension-request";
import { loadMassLabelingPendingInputV1 } from "../signal-mass-labeling-product-estimate";
import { mapCurrent } from "../signal-mass-labeling";
import { requestSignalWorkspaceCorpusPreparationStoreV1 } from "../signal-workspace-corpus-preparation-management";
import { quoteSignalWorkspaceEmbeddingsStoreV1, requestSignalWorkspaceEmbeddingsStoreV1 } from "../signal-workspace-embeddings-management";
import { signalWorkspaceCorpusPreparationJobV1 } from "../../../services/workers/src/workers/signal-workspace-corpus-preparation";
import { embedSyntheticRunV1 } from "./signal-client-workspace-entry.synthetic.fixture";
import { fixtureSha } from "./signal-workspace-topic-projection.fixture";
import { assertSignalMentionAttributesKeptV1 } from "./signal-mention-attributes.assertions";
import { assertSignalAutomaticProcessingV1 } from "./signal-automatic-processing.assertions";

type Query = (sql: string, values?: unknown[]) => Promise<{ rows: any[]; rowCount?: number | null }>;
type Fixture = { database: Pool; scoped: PoolClient; query: Query; workspace_id: string; actor_user_id: string;
  /** A map classified in full, the one the brand listens on. */
  map_id: string };

/** A new load: one invented mention more, and the corpus prepared and embedded again, as an import leaves it. Without
 * `embed` the text is prepared and its vectors are left for whoever asks for them. */
async function load(fixture: Fixture, text: string, embed = true) {
  const { query, workspace_id, actor_user_id } = fixture;
  const source = (await query("SELECT id FROM data_sources WHERE workspace_id=$1 LIMIT 1", [workspace_id])).rows[0]!.id as string;
  const batch = randomUUID(), root = randomUUID();
  await query(`INSERT INTO import_batches(id,workspace_id,data_source_id,source_system,source_file_name,source_file_hash,status,
    record_count,included_count,excluded_count,duplicate_count,imported_by_user_id)
    VALUES($1,$2,$3,'synthetic','invented-synthetic-second-load.txt',$4,'completed',1,1,0,0,$5)`, [batch, workspace_id, source, fixtureSha(`${batch}:${text}`), actor_user_id]);
  await query(`INSERT INTO mentions(id,workspace_id,data_source_id,canonical_mention_id,provider_record_id,external_id,source_system,
    source_file_id,text_hash,text_raw,text_clean,text_length,published_at,platform,resolved_platform,language,inclusion_status)
    VALUES($1,$2,$3,$1,$4,$4,'synthetic',$5,$6,$7,$7,$8,'2026-10-01T12:00:00Z','synthetic','synthetic','en','included')`,
    [root, workspace_id, source, `second-load-${root}`, batch, fixtureSha(text), text, text.length]);
  await query(`INSERT INTO signal_mention_import_memberships(workspace_id,mention_id,import_batch_id,data_source_id,ingestion_disposition)
    VALUES($1,$2,$3,$4,'included') ON CONFLICT(mention_id,import_batch_id) DO NOTHING`, [workspace_id, root, batch, source]);
  await prepare(fixture, embed);
  return root;
}
async function prepare(fixture: Fixture, embed = true) {
  const { database, query, workspace_id, actor_user_id } = fixture, access = { database, workspace_id, actor_user_id };
  // A preparation keeps its scratch tables until its transaction commits. Here every step is a savepoint of one outer
  // transaction that never commits, so the ones the preparation before left are still there: they are dropped first.
  // In the product each preparation runs in a transaction of its own and they are gone when it ends.
  await query("DROP TABLE IF EXISTS pg_temp.corpus_preparation_snapshot_sources,pg_temp.corpus_preparation_snapshot_roots");
  const requested = await requestSignalWorkspaceCorpusPreparationStoreV1({ ...access, idempotency_key: randomUUID() });
  const job = (await query("SELECT worker_job_id FROM signal_corpus_preparation_runs WHERE id=$1", [requested.run_id])).rows[0]!.worker_job_id;
  await signalWorkspaceCorpusPreparationJobV1({ id: job, data: { run_id: requested.run_id }, updateProgress: async () => {} } as never, { database, page_size: 3 } as never);
  if (!embed) return;
  const quoted = await quoteSignalWorkspaceEmbeddingsStoreV1({ ...access, profile });
  const embedded = await requestSignalWorkspaceEmbeddingsStoreV1({ ...access, profile, preparation_run_id: quoted.preparation_run_id,
    quote_digest: quoted.quote_digest, idempotency_key: randomUUID(), hard_cap_micro_usd: 1_000_000, provider_available: true });
  await embedSyntheticRunV1({ database, query: query as never }, embedded.run_id);
}
const RESULT = "root_id,run_id,call_id,status,probabilities,error_code,created_at";
const INTEREST = "interest_key,definition_digest,root_id,input_digest,probability,request_digest,response_digest,usage,created_by_user_id,created_at";
/** Rows of `columns` that the two maps do not hold alike, among the mentions in `roots`. */
async function differences(query: Query, table: string, columns: string, from: string, to: string, roots: string[]) {
  return (await query(`WITH a AS (SELECT ${columns} FROM ${table} WHERE map_id=$1 AND root_id=ANY($3::uuid[])),
      b AS (SELECT ${columns} FROM ${table} WHERE map_id=$2 AND root_id=ANY($3::uuid[]))
    SELECT (SELECT count(*) FROM (SELECT * FROM a EXCEPT ALL SELECT * FROM b) x)::int+(SELECT count(*) FROM (SELECT * FROM b EXCEPT ALL SELECT * FROM a) y)::int n,
      (SELECT count(*) FROM a)::int held`, [from, to, roots])).rows[0] as { n: number; held: number };
}
const items = async (query: Query, map: string) => (await query(
  "SELECT root_id,ordinal,input_digest,root_fingerprint,chunk_sha256,candidates FROM signal_mass_labeling_items WHERE map_id=$1 ORDER BY ordinal", [map])).rows as
  Array<{ root_id: string; ordinal: number; input_digest: string; root_fingerprint: string; chunk_sha256: string; candidates: unknown[] }>;

/**
 * Two loads, one after the other, each extending the map before it, on the migrated schema and with its own guards:
 * the classification of a mention follows it down the family, a new mention keeps the digest the family gave it, and
 * the guard of a result still refuses everything it refused. Runs inside the caller's rollback-only fixture and leaves
 * nothing behind.
 */
export async function assertMassLabelingMapExtensionV1(fixture: Fixture) {
  const { database, scoped, query, workspace_id, actor_user_id, map_id: first } = fixture, access = { database, workspace_id, actor_user_id };
  await query("SAVEPOINT map_extension");
  try {
    // The call of a result is the only one of its map, not the only one of all.
    const indexes = (await query("SELECT indexrelid::regclass::text name,indisunique unique FROM pg_index WHERE indrelid='signal_mass_labeling_results'::regclass")).rows;
    assert.ok(indexes.some(index => index.name === "signal_mass_labeling_results_map_call" && index.unique));
    assert.equal(indexes.some(index => index.name === "signal_mass_labeling_results_call_id_key"), false);

    const selected = async () => (await query("SELECT map_id FROM signal_mass_labeling_selections WHERE workspace_id=$1", [workspace_id])).rows[0]!.map_id as string;
    assert.equal(await selected(), first);
    const root = (await query("SELECT map_digest,root_count FROM signal_mass_labeling_maps WHERE id=$1", [first])).rows[0] as { map_digest: string; root_count: number };
    const original = await items(query, first), kept = original.map(item => item.root_id);
    const firstResults = (await query(`SELECT ${RESULT} FROM signal_mass_labeling_results WHERE map_id=$1 ORDER BY root_id`, [first])).rows;
    assert.equal(firstResults.length, original.length, "the fixture's map is classified in full");
    // What goes with a mention is a result that did not end in an error.
    const classified = new Set(firstResults.filter(result => result.status !== "error").map(result => result.root_id as string));
    const carriedOf = (roots: string[]) => roots.filter(root => classified.has(root));
    assert.ok(classified.size > 0);
    // Nothing to extend to while the corpus is the one the map was made on.
    await assert.rejects(extendMassLabelingMapV1(access), /mass_labeling_extension_not_needed/);

    // First load.
    const newcomer = await load(fixture, "Synthetic fixture D: a customer describes a new red bicycle and a quick repair appointment.");
    assert.ok((await query(`SELECT count(*)::int n FROM signal_corpus_preparation_items item
      JOIN signal_corpus_preparation_input_state state ON state.workspace_id=item.workspace_id
      JOIN signal_corpus_preparation_runs run ON run.id=item.run_id AND run.input_revision=state.input_revision AND run.status='completed'
      JOIN signal_corpus_text_assets asset ON asset.workspace_id=item.workspace_id AND asset.text_sha256=item.asset_sha256 AND asset.chunk_policy_version=item.chunk_policy_version
      CROSS JOIN LATERAL jsonb_array_elements(asset.chunks->'chunks') chunk
      JOIN signal_workspace_chunk_embeddings cache ON cache.workspace_id=item.workspace_id AND cache.chunk_sha256=chunk.value->>'sha256'
        AND cache.config_digest=(SELECT embedding_config_digest FROM signal_mass_labeling_maps WHERE id=$3)
      WHERE item.workspace_id=$1 AND item.root_id=$2 AND item.disposition='eligible'`, [workspace_id, newcomer, first])).rows[0]!.n > 0,
      "the load is prepared and its text has its vector under the configuration the map was made with");
    // The engine that processes new mentions by itself, on this same load. It leaves everything as it found it.
    await assertSignalAutomaticProcessingV1({ database, query, workspace_id, actor_user_id, map_id: first,
      load: (text, embed) => load(fixture, text, embed), embed: run_id => embedSyntheticRunV1({ database, query: query as never }, run_id) });
    // A carried result that is not the one its call stored is refused, and the whole extension with it.
    let injected = false;
    const tampered = Object.assign(Object.create(database), { connect: async () => Object.assign(Object.create(scoped), { release() {},
      query: (sql: string, values?: unknown[]) => {
        // Both the direct INSERT and the keyset writer inside a CTE must
        // actually attempt the bad write against the database guard.
        const attempt = sql.includes("INSERT INTO signal_mass_labeling_results")
          ? sql.replace("result.status,result.probabilities", "result.status,'{}'::jsonb") : sql;
        injected ||= attempt !== sql;
        return query(attempt, values);
      } }) }) as Pool;
    await assert.rejects(extendMassLabelingMapV1({ ...access, database: tampered }), /mass_labeling_result_lineage_invalid/);
    assert.equal(injected,true,"the fixture altered the carried probabilities");
    assert.equal((await query("SELECT count(*)::int n FROM signal_mass_labeling_maps WHERE workspace_id=$1 AND extends_map_id IS NOT NULL", [workspace_id])).rows[0]!.n, 0);

    // Before anybody asks: what the load would add to the map, and what would be left to classify.
    const preview = await previewMassLabelingExtensionV1(scoped, { workspace_id, map_id: first });
    assert.deepEqual([preview?.prepared, preview?.copied, preview?.new, preview?.changed, preview?.retired, preview?.pending],
      [true, original.length, 1, 0, 0, original.length + 1 - classified.size]);
    // Asked for as the screen asks: a request is left, and nothing is extended yet.
    const extensions = async () => (await query("SELECT count(*)::int n FROM signal_mass_labeling_maps WHERE workspace_id=$1 AND extends_map_id IS NOT NULL", [workspace_id])).rows[0]!.n as number;
    const asked = await enqueueMassLabelingExtensionV2({ ...access, idempotency_key: randomUUID() });
    assert.deepEqual([asked.status, asked.replayed], ["queued", false]);
    assert.equal(await extensions(), 0, "leaving the request extends nothing");
    const twice = await enqueueMassLabelingExtensionV2({ ...access, idempotency_key: randomUUID() });
    assert.deepEqual([twice.request_id, twice.status, twice.replayed], [asked.request_id, "queued", true], "a second click finds the first");
    assert.equal((await loadMassLabelingLoadRequestV2(scoped, { workspace_id }))?.status, "queued", "and the screen reads that it waits");
    // The worker's turn. It extends with the product's own step; the request of the pass that follows is left out here,
    // because this fixture has no policy to ask for a pass on another map (see the pending checks below).
    // Exercise the real 0286 transition trigger. Rewriting the same match
    // would tell the next all-roots pass that the whole map changed.
    const inheritedMatches = async () => (await query(`SELECT m.root_id,m.policy_revision,m.ctid::text version,
      change.ctid::text input_version FROM signal_mass_labeling_category_matches m
      LEFT JOIN signal_root_changes change ON change.workspace_id=m.workspace_id AND change.root_id=m.root_id AND change.kind='input'
      WHERE m.workspace_id=$1 AND m.root_id=ANY($2::uuid[]) ORDER BY m.root_id,m.policy_revision`, [workspace_id, kept])).rows;
    const beforeMatches = await inheritedMatches();
    assert.ok(beforeMatches.length >= original.length);
    const turn = await runMassLabelingExtensionRequestV2({ database, provider_available: true, parts: { request: step => requestMassLabelingExtensionV2({ ...step,
      parts: { extend: part => extendMassLabelingMapV1({ ...part, copy_page: 2 }), status: (async () => ({ map: null, run: null, estimated_micro_usd: null })) as never,
        enable: (async () => undefined) as never, request: (async () => undefined) as never } }) } });
    assert.deepEqual([turn.status, "error_code" in turn ? turn.error_code : "idle"], ["completed", null]);
    assert.deepEqual(await inheritedMatches(), beforeMatches, "A15 | do not reopen inherited lexical matches");
    assert.ok((await query("SELECT 1 FROM signal_mass_labeling_category_matches WHERE workspace_id=$1 AND root_id=$2",
      [workspace_id, newcomer])).rows.length, "the new root still receives a match");
    const stored = (await query("SELECT status,error_code,map_id::text,classification,attempts,lease_token,completed_at IS NOT NULL ended FROM signal_mass_labeling_extension_requests WHERE id=$1",
      [asked.request_id])).rows[0]!;
    assert.deepEqual([stored.status, stored.error_code, stored.classification, stored.attempts, stored.lease_token, stored.ended], ["completed", null, "requested", 1, null, true]);
    assert.equal(await loadMassLabelingLoadRequestV2(scoped, { workspace_id }), null, "done: nothing is being added any more");
    assert.equal((await runMassLabelingExtensionRequestV2({ database, provider_available: true })).status, "idle", "and no request waits");
    // What the worker made is the extension of this load: asking for it directly finds it.
    const one = await extendMassLabelingMapV1({ ...access, copy_page: 2 });
    assert.equal(one.map_id, stored.map_id);
    assert.deepEqual([one.extends_map_id, one.family_map_id, one.replayed, one.root_count], [first, first, true, original.length + 1]);
    // The worker died after the extension was written and before it closed the request: the row is still held, and the
    // lease ran out. The worker that takes it finds the map extended and its pass asked for, and does neither again.
    await query(`UPDATE signal_mass_labeling_extension_requests SET status='running',lease_token=gen_random_uuid(),lease_until=now()-interval '1 minute',
      completed_at=NULL,map_id=NULL,classification=NULL WHERE id=$1`, [asked.request_id]);
    let extendedAgain = 0;
    const never = (async () => assert.fail("nothing is asked for twice")) as never;
    const retaken = await runMassLabelingExtensionRequestV2({ database, provider_available: true, parts: { request: step => requestMassLabelingExtensionV2({ ...step,
      parts: { extend: async part => { const made = await extendMassLabelingMapV1({ ...part, copy_page: 2 }); if (!made.replayed) extendedAgain++; return made; },
        // The pass asked for before the worker died (this fixture cannot ask for a real one): the status shows it on the extension.
        status: (async () => ({ map: { id: one.map_id }, run: { id: randomUUID() }, estimated_micro_usd: null })) as never, enable: never, request: never } }) } });
    assert.deepEqual([retaken.status, "error_code" in retaken ? retaken.error_code : "idle"], ["completed", null]);
    const again = (await query("SELECT status,map_id::text,classification,attempts,lease_token FROM signal_mass_labeling_extension_requests WHERE id=$1", [asked.request_id])).rows[0]!;
    assert.deepEqual([again.status, again.map_id, again.classification, again.attempts, again.lease_token], ["completed", one.map_id, "already_requested", 2, null]);
    assert.deepEqual([extendedAgain, await extensions()], [0, 1], "the map is extended once, however many times its request is taken");
    // What is new was never sent to classify (the step was left out): the load can be asked for again, on the same row.
    const more = await enqueueMassLabelingExtensionV2({ ...access, idempotency_key: randomUUID() });
    assert.deepEqual([more.request_id, more.status, more.replayed], [asked.request_id, "queued", false]);
    await query("UPDATE signal_mass_labeling_extension_requests SET status='completed' WHERE id=$1", [asked.request_id]);
    assert.deepEqual({ copied: one.extension.copied, new: one.extension.new, changed: one.extension.changed, retired: one.extension.retired },
      { copied: original.length, new: 1, changed: 0, retired: 0 });
    assert.deepEqual(one.extension.classification, { carried: classified.size, interests_carried: one.extension.classification.interests_carried,
      pending: original.length + 1 - classified.size });
    assert.equal(await selected(), first, "the brand keeps listening on the map it listened on until the extension is classified");
    // The country and the label kept for each mention, of the served map and of the extension that will be served next.
    await assertSharedMap(fixture,one.map_id,[...classified][0]!,newcomer);
    await assertSignalMentionAttributesKeptV1({ database, scoped, query, workspace_id, served_map_id: first, extension_map_id: one.map_id });
    assert.equal((await extendMassLabelingMapV1(access)).map_id, one.map_id, "asking again finds the extension");
    const extended = await items(query, one.map_id);
    // The new mention takes the first place, with a digest that carries the family's and not this map's.
    assert.deepEqual([extended[0]!.root_id, extended[0]!.ordinal], [newcomer, 1]);
    assert.equal(extended[0]!.input_digest, (await query(`SELECT signal_labeling_digest_v1(jsonb_build_object('root_fingerprint',$1::text,'chunk_sha256',$2::text,'map_digest',$3::text)) digest`,
      [extended[0]!.root_fingerprint, extended[0]!.chunk_sha256, root.map_digest])).rows[0]!.digest);
    assert.ok(extended[0]!.candidates.length > 0, "with its closest topics, worked out against the centres the family keeps");
    // The mentions the map held are there as they were, after it.
    assert.deepEqual(extended.slice(1).map(item => ({ ...item, ordinal: 0 })), original.map(item => ({ ...item, ordinal: 0 })));
    assert.deepEqual(extended.map(item => item.ordinal), extended.map((_, index) => index + 1));
    // Their classification came with them: the same call and pass, the same answers, and what the screens read from it.
    assert.deepEqual(await differences(query, "signal_mass_labeling_results", RESULT, first, one.map_id, carriedOf(kept)), { n: 0, held: classified.size });
    assert.equal((await query("SELECT count(*)::int n FROM signal_mass_labeling_results WHERE map_id=$1", [one.map_id])).rows[0]!.n, classified.size, "a result that ended in an error is not carried");
    const interests = await differences(query, "signal_mass_labeling_study_interest_results", INTEREST, first, one.map_id, kept);
    assert.deepEqual([interests.n, interests.held], [0, one.extension.classification.interests_carried]);
    assert.equal((await differences(query, "signal_mass_labeling_memberships_v1", "root_id,concept_key,definition_digest,candidate_ordinal,belongs,probability,(override_id IS NOT NULL)", first, one.map_id, carriedOf(kept))).n, 0,
      "every membership a copied mention had, with its probability and what a person corrected");
    assert.equal((await differences(query, "signal_mass_labeling_root_segments", "root_id,hashtag_only,promotion_probability,conversation_segment", first, one.map_id, carriedOf(kept))).n, 0);
    assert.equal((await query(`SELECT count(*)::int n FROM (SELECT topic_key,localization FROM signal_mass_labeling_localizations WHERE map_id=$1
      EXCEPT SELECT topic_key,localization FROM signal_mass_labeling_localizations WHERE map_id=$2) missing`, [first, one.map_id])).rows[0]!.n, 0);
    // The new mention has no result: it is the one left to classify.
    assert.equal((await query("SELECT count(*)::int n FROM signal_mass_labeling_results WHERE map_id=$1 AND root_id=$2", [one.map_id, newcomer])).rows[0]!.n, 0);
    // The extension is the map of today's corpus; the one it extends no longer is.
    assert.equal((await mapCurrent(scoped, workspace_id, one.map_id)).id, one.map_id);
    await assert.rejects(mapCurrent(scoped, workspace_id, first), /mass_labeling_map_stale/);
    // What a pass on the extension would ask and price is what has no result: the mention the load brought, and any
    // mention whose earlier classification ended in an error. The others came classified.
    const pending = await loadMassLabelingPendingInputV1(scoped, { workspace_id, map_id: one.map_id });
    assert.equal(pending.roots, one.extension.classification.pending);
    assert.ok(pending.characters > 0);
    assert.equal((await loadMassLabelingPendingInputV1(scoped, { workspace_id, map_id: first })).roots, 0, "the map before has nothing left to ask");
    assert.equal(await previewMassLabelingExtensionV1(scoped, { workspace_id, map_id: one.map_id }), null, "and nothing is left to add: the extension is the map of today's corpus");
    // The guard still ties a result to its own mention: another mention's call cannot back the new one's result.
    const foreign = firstResults.find(result => result.status !== "error")!;
    await query("SAVEPOINT foreign_call");
    await assert.rejects(query(`INSERT INTO signal_mass_labeling_results(workspace_id,map_id,root_id,run_id,call_id,status,probabilities,error_code)
      VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8)`, [workspace_id, one.map_id, newcomer, foreign.run_id, foreign.call_id, foreign.status, JSON.stringify(foreign.probabilities), foreign.error_code]),
      /mass_labeling_result_lineage_invalid/);
    await query("ROLLBACK TO SAVEPOINT foreign_call"); await query("RELEASE SAVEPOINT foreign_call");
    // A digest shared with the selection needs no hand-over, even with page size one.
    let writes=0;
    const observed=Object.assign(Object.create(database),{connect:async()=>Object.assign(Object.create(scoped),{release(){},
      query:(sql:string,values?:unknown[])=>{
        if(sql.startsWith("UPDATE signal_listening_answers"))writes++;
        return query(sql,values);
      }})}) as Pool;
    const handover=await carrySignalListeningAnswersV1({...access,database:observed,from_map_id:one.map_id,page:1});
    assert.ok(handover.roots_with_the_same_text>0);
    assert.deepEqual([handover.answers_carried,writes],[0,0]);
    await query("SAVEPOINT automatic_carry");
    const auto=await ensureSignalListeningAnswersCarriedV1({database:observed,workspace_id,map_id:one.map_id,during_run_id:randomUUID(),page:1});
    assert.deepEqual([auto.status,auto.answers_carried,writes],["carried",0,0]);
    await query("ROLLBACK TO SAVEPOINT automatic_carry");

    // Inherited interest receipts are historical, scoped by the exact definition.
    await query("SAVEPOINT historical_interest");
    for(const definition of ["First meaning","Later meaning"]){
      await query(`INSERT INTO signal_mass_labeling_study_policies(workspace_id,revision,category,lexicon_terms,
        candidate_language,interests,lexicon_provenance,created_by_user_id)
        SELECT $1,coalesce(max(revision),0)+1,'Synthetic','{}','en',$2,'analyst',$3
        FROM signal_mass_labeling_study_policies WHERE workspace_id=$1`,
        [workspace_id,JSON.stringify([{key:"synthetic_history",name:"History",definition,active:true}]),actor_user_id]);
      if(definition==="First meaning")await query(`INSERT INTO signal_mass_labeling_study_interest_results(workspace_id,map_id,
        interest_key,definition_digest,root_id,input_digest,probability,request_digest,response_digest,usage,created_by_user_id)
        SELECT workspace_id,map_id,'synthetic_history',signal_labeling_digest_v1('{"name":"History","definition":"First meaning"}'::jsonb),
          root_id,input_digest,0.6,input_digest,input_digest,'{"input_tokens":1,"output_tokens":1}',$2
        FROM signal_mass_labeling_items WHERE map_id=$1 AND ordinal=1`,[first,actor_user_id]);
    }
    await measurePhysicalFamilyCopy(fixture,one.map_id);
    const copyReceipt=`INSERT INTO signal_mass_labeling_study_interest_results(workspace_id,map_id,`+INTEREST+`,inherited)
      SELECT workspace_id,$2,`+INTEREST+`,true FROM signal_mass_labeling_study_interest_results
      WHERE map_id=$1 AND interest_key='synthetic_history'`;
    assert.equal((await query(copyReceipt,[first,one.map_id])).rowCount,1);
    await assert.rejects(query(copyReceipt.replace("SELECT workspace_id,$2,interest_key,definition_digest",
      "SELECT workspace_id,$2,interest_key,signal_labeling_digest_v1('{}'::jsonb)"),[first,one.map_id]),/study_interest_receipt_invalid/);
    await query("ROLLBACK TO SAVEPOINT historical_interest");
    await query("RELEASE SAVEPOINT historical_interest");
    // Nothing of the map it extends was touched.
    assert.deepEqual(await items(query, first), original);
    assert.deepEqual((await query(`SELECT ${RESULT} FROM signal_mass_labeling_results WHERE map_id=$1 ORDER BY root_id`, [first])).rows, firstResults);

    // A second load arrives before the extension was classified, so the brand is still served from the first map: one
    // mention more, and one of the first ones leaves the corpus. The load extends the extension, the last of the family.
    assert.equal(await selected(), first);
    const leaving = kept[0]!, staying = kept.slice(1);
    await query("UPDATE mentions SET inclusion_status='excluded' WHERE workspace_id=$1 AND id=$2", [workspace_id, leaving]);
    const second = await load(fixture, "Synthetic fixture E: a customer describes a folding yellow bicycle and a missed repair appointment.");
    // Capture a real header and its new item from the compatibility writer,
    // then replay publication with private pages inside a rollback-only scope.
    await query("SAVEPOINT family_probe");
    const probe=await extendMassLabelingMapV1({...access,copy_page:2});
    const {header,added,prep}= (await query(`SELECT to_jsonb(m) header,to_jsonb(i) added,m.preparation_run_id prep
      FROM signal_mass_labeling_maps m JOIN signal_mass_labeling_items i ON i.map_id=m.id
      WHERE m.id=$1 AND i.root_id=$2`,[probe.map_id,second])).rows[0]!;
    await query("ROLLBACK TO SAVEPOINT family_probe");
    const stage={workspace_id,parent_id:one.map_id,preparation_id:prep,target_id:probe.map_id,first_ordinal:2,page_size:1};
    const publish=()=>query("INSERT INTO signal_mass_labeling_maps SELECT * FROM jsonb_populate_record(null::signal_mass_labeling_maps,$1)",[header]);
    const refuses=async(fn:()=>Promise<unknown>,error:RegExp)=>{
      await query("SAVEPOINT refused");
      await assert.rejects(fn(),error);
      await query("ROLLBACK TO SAVEPOINT refused");
      await query("RELEASE SAVEPOINT refused");
    };
    // Cause a real trigger rejection on the first attempt. The next transaction
    // must start with the original cursor and a fresh authority check.
    let attempts=0;
    const race=Object.assign(Object.create(database),{connect:async()=>Object.assign(Object.create(scoped),{release(){},
      query:(sql:string,values?:unknown[])=>{
        if(sql.includes("INSERT INTO signal_mass_labeling_family_pages") && ++attempts===1)
          sql=sql.replace("ARRAY(SELECT root_id FROM kept ORDER BY ordinal)","ARRAY[gen_random_uuid()]");
        return query(sql,values);
      }})}) as Pool;
    const initial=await stageFamilyPageWithRetryV1(race,actor_user_id,stage);
    assert.equal(attempts,2);
    const fakeTarget=randomUUID();
    const forge=(roots:string,sources:string)=>query(`INSERT INTO signal_mass_labeling_family_pages
      SELECT workspace_id,$2,parent_id,preparation_id,after_ordinal,through_ordinal,ordinal_offset,
        ${roots},${sources},now()-interval '2 days'
      FROM signal_mass_labeling_family_pages WHERE target_id=$1`,[probe.map_id,fakeTarget]);
    await refuses(()=>forge("ARRAY[gen_random_uuid()]","ARRAY[$2::uuid]"),/family_lineage_invalid/);
    await refuses(()=>forge("roots","ARRAY[parent_id]"),/family_lineage_invalid/);
    await forge("roots","ARRAY[$2::uuid]");
    assert.equal(await sweepFamilyPagesV1(scoped,workspace_id,fakeTarget),0);
    assert.equal(await sweepFamilyPagesV1(scoped,workspace_id),1);
    assert.equal(await sweepFamilyPagesV1(scoped,workspace_id),0);
    assert.deepEqual(initial.pending,[newcomer]);
    await refuses(publish,/family_coverage_incomplete/);
    await refuses(()=>query("INSERT INTO signal_mass_labeling_family_pages SELECT * FROM signal_mass_labeling_family_pages WHERE target_id=$1",
      [probe.map_id]),/family_cursor_conflict/);
    assert.equal(await discardFamilyPagesV1(scoped,workspace_id,probe.map_id),1);
    for(let n=0;n<extended.length;n++)await stageFamilyPageV1(scoped,stage);
    assert.equal((await stageFamilyPageV1(scoped,stage)).done,true);
    await publish();
    await refuses(()=>discardFamilyPagesV1(scoped,workspace_id,probe.map_id),/family_page_sealed/);
    await refuses(()=>query("INSERT INTO signal_mass_labeling_family_pages SELECT * FROM signal_mass_labeling_family_pages WHERE target_id=$1 LIMIT 1",
      [probe.map_id]),/family_page_sealed/);
    await query(`INSERT INTO signal_mass_labeling_topics(workspace_id,map_id,topic_key,definition_digest,group_ids,centroid)
      SELECT workspace_id,$2,topic_key,definition_digest,group_ids,centroid FROM signal_mass_labeling_topics WHERE map_id=$1`,[one.map_id,probe.map_id]);
    await query("INSERT INTO signal_mass_labeling_items SELECT * FROM jsonb_populate_record(null::signal_mass_labeling_items,$1)",[added]);
    await refuses(()=>query("SET CONSTRAINTS family_items_complete IMMEDIATE"),/family_items_incomplete/);
    assert.ok(Number(await writePendingFamilyItemsV1(scoped,workspace_id,probe.map_id))>=1);
    await query("SET CONSTRAINTS family_items_complete IMMEDIATE");
    // This child has no physical results. The unrelated call is a real one
    // and is not in its unique index, so the statement guard itself must fire.
    await refuses(()=>query(`INSERT INTO signal_mass_labeling_results(workspace_id,map_id,root_id,run_id,call_id,status,probabilities,error_code,inherited)
      VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8,true)`, [workspace_id,probe.map_id,newcomer,foreign.run_id,foreign.call_id,foreign.status,
        JSON.stringify(foreign.probabilities),foreign.error_code]),/mass_labeling_result_lineage_invalid/);
    assert.equal((await query(`SELECT 1 FROM signal_mass_labeling_items i WHERE i.map_id=$1 AND i.root_id=$2
      AND NOT EXISTS(SELECT FROM signal_family_results_v1 r WHERE r.map_id=i.map_id AND r.root_id=i.root_id)`,[probe.map_id,newcomer])).rowCount,1);
    await query("ROLLBACK TO SAVEPOINT family_probe");
    await query("RELEASE SAVEPOINT family_probe");
    const two = await extendMassLabelingMapV1({ ...access, copy_page: 2 });
    assert.deepEqual([two.extends_map_id, two.family_map_id, two.replayed, two.root_count], [one.map_id, first, false, original.length + 1]);
    assert.deepEqual({ copied: two.extension.copied, new: two.extension.new, changed: two.extension.changed, retired: two.extension.retired },
      { copied: original.length, new: 1, changed: 0, retired: 1 });
    // The first ones still bring their classification, now from a map that held it carried; the mention of the first
    // load, which was never classified, is still left to classify, with the one of the second.
    const carriedOn = carriedOf(staying);
    assert.deepEqual([two.extension.classification.carried, two.extension.classification.pending], [carriedOn.length, original.length + 1 - carriedOn.length]);
    assert.deepEqual(await differences(query, "signal_mass_labeling_results", RESULT, first, two.map_id, carriedOn), { n: 0, held: carriedOn.length });
    assert.equal((await differences(query, "signal_mass_labeling_study_interest_results", INTEREST, first, two.map_id, staying)).n, 0);
    assert.equal((await differences(query, "signal_mass_labeling_memberships_v1", "root_id,concept_key,definition_digest,candidate_ordinal,belongs,probability,(override_id IS NOT NULL)", first, two.map_id, carriedOn)).n, 0);
    assert.equal((await query("SELECT count(*)::int n FROM signal_mass_labeling_results WHERE map_id=$1", [two.map_id])).rows[0]!.n, carriedOn.length);
    const chained = await items(query, two.map_id);
    assert.deepEqual([chained[0]!.root_id, chained.some(item => item.root_id === leaving)], [second, false]);
    // Both loads' mentions carry the digest of the map that began the family: the mention of the first load kept its own.
    assert.equal(chained.find(item => item.root_id === newcomer)!.input_digest, extended[0]!.input_digest);
    assert.equal(chained[0]!.input_digest, (await query(`SELECT signal_labeling_digest_v1(jsonb_build_object('root_fingerprint',$1::text,'chunk_sha256',$2::text,'map_digest',$3::text)) digest`,
      [chained[0]!.root_fingerprint, chained[0]!.chunk_sha256, root.map_digest])).rows[0]!.digest);
    assert.equal((await mapCurrent(scoped, workspace_id, two.map_id)).id, two.map_id);
    // A mention the map does not hold is given no result, carried or not.
    await query("SAVEPOINT stranger_call");
    await assert.rejects(query(`INSERT INTO signal_mass_labeling_results(workspace_id,map_id,root_id,run_id,call_id,status,probabilities,error_code)
      SELECT workspace_id,$2,root_id,run_id,call_id,status,probabilities,error_code FROM signal_mass_labeling_results WHERE map_id=$1 AND root_id=$3`, [first, two.map_id, leaving]),
      /violates foreign key|mass_labeling_result_lineage_invalid/);
    await query("ROLLBACK TO SAVEPOINT stranger_call"); await query("RELEASE SAVEPOINT stranger_call");
  } finally {
    await query("ROLLBACK TO SAVEPOINT map_extension"); await query("RELEASE SAVEPOINT map_extension");
  }
}

/** The outer fixture already owns an uncommitted synthetic family and policy.
 * Only the historical seed is bulk loaded. Every measured write has the real
 * PG17 foreign keys, projections and the same data. Only the two 0404 validators vary between arms. */
async function measurePhysicalFamilyCopy({query,workspace_id,map_id}:Fixture, template:string) {
  assert.equal(process.env.NOISIA_MFP_PG_CI,"true");
  assert.equal(process.env.GITHUB_ACTIONS,"true");
  await query("SAVEPOINT physical_copy");
  await query("SET LOCAL statement_timeout='90s'");
  const prep=(await query("SELECT preparation_run_id FROM signal_mass_labeling_maps WHERE id=$1",[template])).rows[0].preparation_run_id;
  await query(`CREATE TEMP TABLE family_seed AS SELECT n,gen_random_uuid() root,gen_random_uuid() call_id,
    'sha256:'||repeat(md5(n::text),2) digest FROM generate_series(1,100000) n`);
  await query("SET LOCAL session_replication_role=replica");
  await query(`INSERT INTO mentions(id,workspace_id,data_source_id,canonical_mention_id,provider_record_id,external_id,source_system,
      source_file_id,text_hash,text_raw,text_clean,text_clean_sha256,text_length,published_at,platform,resolved_platform,language,inclusion_status)
    SELECT s.root,$1,m.data_source_id,s.root,s.root::text,s.root::text,'synthetic',m.source_file_id,s.digest,
      'synthetic','synthetic','sha256:'||encode(sha256(convert_to('synthetic','UTF8')),'hex'),9,'2026-10-01','synthetic','synthetic','en','included'
    FROM family_seed s CROSS JOIN (SELECT data_source_id,source_file_id FROM mentions WHERE workspace_id=$1 LIMIT 1) m`,[workspace_id]);
  await query(`INSERT INTO signal_corpus_preparation_items(workspace_id,run_id,root_id,asset_sha256,
      chunk_policy_version,disposition,root_metadata,provenance,fingerprint)
    SELECT $1,$2,s.root,p.asset_sha256,p.chunk_policy_version,'eligible','{}','[]',s.digest FROM family_seed s
    CROSS JOIN (SELECT asset_sha256,chunk_policy_version FROM signal_corpus_preparation_items
      WHERE workspace_id=$1 AND run_id=$2 AND disposition='eligible' LIMIT 1) p`,[workspace_id,prep]);
  await query(`INSERT INTO signal_mass_labeling_items(workspace_id,map_id,root_id,ordinal,input_digest,root_fingerprint,
      chunk_index,chunk_sha256,text,candidates)
    SELECT $1,$2,s.root,100000+s.n,s.digest,s.digest,0,s.digest,'synthetic',i.candidates
    FROM family_seed s CROSS JOIN (SELECT candidates FROM signal_mass_labeling_items WHERE map_id=$2 LIMIT 1) i`,[workspace_id,map_id]);
  await query(`INSERT INTO signal_labeling_calls(id,run_id,workspace_id,provider,model,transport,custom_id,request_digest,
      request,inputs,status,reserved_micro_usd,budget_date,budget_timezone)
    SELECT s.call_id,r.run_id,$1,'typesafe','synthetic','sync',s.call_id::text,s.digest,'{}',
      jsonb_build_array(jsonb_build_object('root_id',s.root,'map_id',$2::uuid,'input_digest',s.digest,'candidates',i.candidates)),
      'reserved',0,current_date,'UTC' FROM family_seed s
    JOIN signal_mass_labeling_items i ON i.map_id=$2 AND i.root_id=s.root
    CROSS JOIN (SELECT run_id FROM signal_mass_labeling_results WHERE map_id=$2 LIMIT 1) r`,[workspace_id,map_id]);
  await query(`INSERT INTO signal_mass_labeling_results(workspace_id,map_id,root_id,run_id,call_id,status,probabilities)
    SELECT $1,$2,s.root,r.run_id,s.call_id,r.status,r.probabilities FROM family_seed s
    CROSS JOIN (SELECT run_id,status,probabilities FROM signal_mass_labeling_results WHERE map_id=$2 AND status<>'error' LIMIT 1) r`,[workspace_id,map_id]);
  await query(`INSERT INTO signal_mass_labeling_study_interest_results(workspace_id,map_id,interest_key,definition_digest,
      root_id,input_digest,probability,request_digest,response_digest,usage,created_by_user_id)
    SELECT $1,$2,r.interest_key,r.definition_digest,s.root,s.digest,0.6,s.digest,s.digest,r.usage,r.created_by_user_id
    FROM family_seed s CROSS JOIN (SELECT * FROM signal_mass_labeling_study_interest_results
      WHERE map_id=$2 AND interest_key='synthetic_history' LIMIT 1) r`,[workspace_id,map_id]);
  await query("SET LOCAL session_replication_role=origin");
  assert.equal((await query("SHOW session_replication_role")).rows[0].session_replication_role,"origin");
  assert.equal((await query(`SELECT tgname FROM pg_trigger WHERE tgenabled='O' AND tgname IN
    ('mass_labeling_inherited_interest_check','mass_labeling_inherited_result_check')
    AND tgrelid IN ('public.signal_mass_labeling_results'::regclass,'public.signal_mass_labeling_study_interest_results'::regclass)`)).rowCount,2);
  await query("ANALYZE mentions; ANALYZE signal_corpus_preparation_items; ANALYZE signal_mass_labeling_items; ANALYZE signal_mass_labeling_results; ANALYZE signal_labeling_calls; ANALYZE signal_mass_labeling_study_interest_results");
  // A new child is absent from all statistics. Time the same two inserts
  // with and without the statement validators, preserving FKs and serving.
  // This is the incremental cost of lineage, not a simulation of legacy guards.
  const child=randomUUID();
  await query(`INSERT INTO signal_mass_labeling_maps SELECT (jsonb_populate_record(null::signal_mass_labeling_maps,
    to_jsonb(m)||jsonb_build_object('id',$2::uuid,'root_count',100000,'input_revision',input_revision+100000,
      'map_digest','sha256:'||repeat(md5($2::uuid::text),2)))).* FROM signal_mass_labeling_maps m WHERE id=$1`,[template,child]);
  await query(`INSERT INTO signal_mass_labeling_topics(workspace_id,map_id,topic_key,definition_digest,centroid,group_ids)
    SELECT workspace_id,$2,topic_key,definition_digest,centroid,group_ids FROM signal_mass_labeling_topics WHERE map_id=$1`,[template,child]);
  const startItems=performance.now();
  for(let pos=0;pos<100000;pos+=5000){
    assert.equal((await query(familyCopySqlV1.items,[workspace_id,map_id,child,prep,100000+pos,0,pos,5000])).rowCount,5000);
  }
  const items=Math.round(performance.now()-startItems);
  await query("SET CONSTRAINTS ALL IMMEDIATE");
  await query("SAVEPOINT cold_page");
  const range=[workspace_id,map_id,child,100000,5000];
  const inserted=(await query("EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) "+familyCopySqlV1.results,range)).rows[0]["QUERY PLAN"][0];
  const timing=inserted.Triggers.find((t:any)=>t["Trigger Name"]==="mass_labeling_inherited_result_check");
  assert.equal(timing?.Calls,1);
  // EXPLAIN INSERT reports the trigger duration, not the nested plan. Run
  // the very same SELECT from the installed function on the 5k-row page.
  await query("CREATE TEMP TABLE probe_page AS SELECT * FROM signal_mass_labeling_results WHERE map_id=$1",[child]);
  assert.equal((await query("SELECT count(*)::int n FROM probe_page")).rows[0].n,5000);
  const body=(await query("SELECT prosrc FROM pg_proc WHERE oid='public.validate_signal_inherited_results_v1()'::regprocedure")).rows[0].prosrc as string;
  const check=body.slice(body.indexOf("   SELECT FROM incoming n"),body.indexOf(" ) THEN RAISE EXCEPTION")).replace("FROM incoming n","FROM probe_page n");
  assert.ok(check.includes("FROM probe_page n"));
  const explain=(await query("EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) "+check)).rows[0]["QUERY PLAN"][0];
  assert.equal(explain.Plan["Actual Rows"],0);
  const scans:string[]=[];
  function scan(node:any){
    if(node["Relation Name"]?.startsWith("signal_mass_labeling_")){
      const loops=node["Actual Loops"];
      scans.push([node["Relation Name"],node["Node Type"],loops,node["Actual Rows"],node["Index Cond"]].join(" "));
      assert.ok(loops*(node["Actual Rows"]+(node["Rows Removed by Filter"]??0))<1_000_000,"repeated scan of a fresh child");
    }
    for(const child of node.Plans??[])scan(child);
  }
  scan(explain.Plan);
  console.log("P3 cold 5000",JSON.stringify({trigger_ms:timing.Time,query_ms:explain["Execution Time"],scans}));
  await query("ROLLBACK TO SAVEPOINT cold_page");
  await query("RELEASE SAVEPOINT cold_page");
  await query("ANALYZE signal_mass_labeling_items; ANALYZE signal_mass_labeling_topic_probabilities");
  for(const enabled of [false,true]){
    await query("SAVEPOINT arm");
    if(!enabled){
      await query("ALTER TABLE signal_mass_labeling_results DISABLE TRIGGER mass_labeling_inherited_result_check");
      await query("ALTER TABLE signal_mass_labeling_study_interest_results DISABLE TRIGGER mass_labeling_inherited_interest_check");
    }
    const times={items,results:0,interests:0};
    for(const stage of ["results","interests"] as const){
      const start=performance.now();
      for(let pos=0;pos<100000;pos+=5000){
        const args=[workspace_id,map_id,child,100000+pos,5000];
        assert.equal((await query(familyCopySqlV1[stage],args)).rowCount,5000);
      }
      times[stage]=Math.round(performance.now()-start);
    }
    console.log("P3 migrated copy 100000 ms",JSON.stringify({enabled,...times}));
    await query("ROLLBACK TO SAVEPOINT arm");
    await query("RELEASE SAVEPOINT arm");
  }
  await query("ROLLBACK TO SAVEPOINT physical_copy");
  await query("RELEASE SAVEPOINT physical_copy");
}

// Exercise the real FKs, views, pin and receipt guard, including a parent
// whose own valid receipt was inherited. No disabled triggers in this cut.
async function assertSharedMap(fixture:Fixture,template:string,prior:string,fresh:string) {
  const {query:q,workspace_id:w,actor_user_id:actor,map_id:original}=fixture;
  await q("SAVEPOINT shared_map");
  try {
    const parent=randomUUID(), child=randomUUID(), baseline=randomUUID(), next=randomUUID();
    for (const [id,run,root,previous,n] of [[parent,baseline,prior,original,1],[child,next,fresh,parent,2]] as const) {
      await q(`INSERT INTO signal_corpus_preparation_runs(workspace_id,id,actor_user_id,worker_job_id,phase,status,manifest_snapshot)
        VALUES($1,$2::uuid,$3,$2::uuid::text,'snapshotting','running',pg_current_snapshot())`,[w,run,actor]);
      assert.equal((await q(`INSERT INTO signal_corpus_preparation_items(workspace_id,run_id,root_id,asset_sha256,chunk_policy_version,
          disposition,root_metadata,provenance,fingerprint)
        SELECT a.workspace_id,$1,a.root_id,a.asset_sha256,a.chunk_policy_version,a.disposition,a.root_metadata,a.provenance,a.fingerprint
        FROM signal_corpus_manifest_v1 a JOIN signal_mass_labeling_maps m ON m.preparation_run_id=a.run_id
        WHERE m.id=$2 AND a.root_id=$3`,[run,template,root])).rowCount,1);
      await q(`UPDATE signal_corpus_preparation_runs SET phase='chunking',input_revision=$2,previous_run_id=$3,
        manifest_sources=$4,counts=$5 WHERE id=$1`,[run,1000000+n,n===2?baseline:null,n===2?[baseline]:[],
          {total_roots:n,eligible_roots:n,reused_roots:n-1,changed_roots:0,removed_roots:0}]);
      await q("UPDATE signal_corpus_preparation_runs SET phase='complete',status='completed',completed_at=now() WHERE id=$1",[run]);
      await q(`INSERT INTO signal_mass_labeling_maps SELECT (jsonb_populate_record(null::signal_mass_labeling_maps,
        to_jsonb(m)||jsonb_build_object('id',$2::uuid,'preparation_run_id',$3::uuid,'root_count',$4::int,
          'input_revision',1000000+$4::int,'extends_map_id',$5::uuid,'extension',$6::jsonb,
          'map_digest','sha256:'||repeat(md5($2::uuid::text),2)))).* FROM signal_mass_labeling_maps m WHERE id=$1`,
        [template,id,run,n,previous,{copied:n-1,new:1,changed:0,retired:0}]);
      await q(`INSERT INTO signal_mass_labeling_topics(workspace_id,map_id,topic_key,definition_digest,centroid,group_ids)
        SELECT workspace_id,$2,topic_key,definition_digest,centroid,group_ids FROM signal_mass_labeling_topics WHERE map_id=$1`,[template,id]);
      assert.equal((await q(`INSERT INTO signal_mass_labeling_items
        SELECT workspace_id,$2,root_id,1,input_digest,root_fingerprint,chunk_index,chunk_sha256,text,candidates
        FROM signal_map_items_v1 WHERE map_id=$1 AND root_id=$3`,[template,id,root])).rowCount,1);
    }
    const layer="INSERT INTO signal_map_layers(workspace_id,map_id,head,sources) VALUES($1,$2,1,$3)";
    const refuse=async(sql:string,params:unknown[],code:RegExp)=>{
      await q("SAVEPOINT bad_link");
      await assert.rejects(q(sql,params),code);
      await q("ROLLBACK TO SAVEPOINT bad_link");
    };
    await refuse(layer,[w,child,[parent]],/signal_map_layer_invalid/);
    await q(`INSERT INTO signal_mass_labeling_results(workspace_id,map_id,${RESULT},inherited)
      SELECT workspace_id,$2,${RESULT},true FROM signal_mass_labeling_results WHERE map_id=$1 AND root_id=$3`,[original,parent,prior]);
    await refuse(layer,[w,child,[original]],/signal_map_layer_invalid/);
    await q(layer,[w,child,[parent]]);
    await refuse("UPDATE signal_map_layers SET sources=$1 WHERE map_id=$2",[[original],child],/signal_map_layer_sealed/);
    const inspect=async()=>{
      const roots=await q("SELECT root_id FROM signal_map_items_v1 WHERE map_id=$1 ORDER BY ordinal",[child]);
      assert.deepEqual(roots.rows.map(r=>r.root_id),[fresh,prior]);
      assert.deepEqual(await differences(q,"signal_map_results_v1",RESULT,original,child,[prior]),{held:1,n:0});
      for(const [view,columns] of [["segments","root_id,hashtag_only,promotion_probability,conversation_segment,candidate_count"],
        ["probabilities","root_id,concept_key,candidate_ordinal,probability"]]){
        const diff=await differences(q,"signal_map_"+view+"_v1",columns!,original,child,[prior]);
        assert.ok(diff.held>0 && diff.n===0);
      }
      assert.equal((await loadMassLabelingPendingInputV1(fixture.scoped,{workspace_id:w,map_id:child})).roots,1);
    };
    await inspect();
    // Reject a physical key whose text no longer agrees with the sealed
    // receipt. It must never appear as pending billable work.
    await refuse(`INSERT INTO signal_mass_labeling_items
      SELECT workspace_id,map_id,root_id,ordinal,input_digest,root_fingerprint,chunk_index,chunk_sha256,
        text||' changed',candidates FROM signal_map_items_v1 WHERE map_id=$1 AND root_id=$2`,
      [child,prior],/signal_map_pin_invalid/);
    assert.equal((await items(q,child)).length,1);
    await q(`INSERT INTO signal_mass_labeling_overrides(workspace_id,map_id,root_id,topic_key,belongs,actor_user_id,decided_via)
      SELECT workspace_id,map_id,$2,topic_key,true,$3,'human_ui' FROM signal_mass_labeling_topics WHERE map_id=$1 LIMIT 1`,[child,prior,actor]);
    assert.equal((await items(q,child)).length,2);
    await inspect();
  } finally { await q("ROLLBACK TO SAVEPOINT shared_map"); }
}
