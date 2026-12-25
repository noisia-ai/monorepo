import type {PoolClient} from "pg";
import {appendCovers} from "./signal-append-cut";

// Never infer an append from the number of mentions. Hold the revision lock,
// compare the exact per-batch authority evidence and reject links back to
// earlier roots. Rights changes, concurrent corrections and old deployments
// without a snapshot all take the original reconciliation.
export async function preparationAppend(
  db:Pick<PoolClient,"query">,workspace:string,run:string,previous:string|null,limit:number|null,
) {
  const installed=await db.query(`SELECT to_regclass('signal_root_changes') IS NOT NULL AND EXISTS (
    SELECT FROM pg_attribute WHERE attrelid='signal_corpus_preparation_runs'::regclass
      AND attname='manifest_snapshot' AND NOT attisdropped) ready`);
  if(!installed.rows[0]?.ready)return;
  await db.query(`UPDATE signal_corpus_preparation_runs SET manifest_snapshot=pg_current_snapshot(),
    manifest_chunk_limit=$3 WHERE workspace_id=$1 AND id=$2`,[workspace,run,limit]);
  if(!previous)return;
  const prior=(await db.query<{snapshot:string;total:number;batches:string[];counts:Record<string,number>}>(`
    SELECT p.counts,p.manifest_snapshot::text snapshot,(p.counts->>'total_roots')::int total,
      ARRAY(SELECT import_batch_id FROM corpus_preparation_snapshot_sources
        EXCEPT SELECT (v->>'import_batch_id')::uuid FROM jsonb_array_elements(p.accepted_imports) v) batches
    FROM signal_corpus_preparation_runs p JOIN signal_corpus_preparation_input_state s USING(workspace_id)
    WHERE p.workspace_id=$1 AND p.id=$2 AND p.status='completed'
      AND p.manifest_snapshot IS NOT NULL AND p.manifest_chunk_limit IS NOT DISTINCT FROM $3::integer
      AND p.input_revision<s.input_revision AND ${appendCovers("s","p.input_revision")}
      AND (p.policy_valid_until IS NULL OR p.policy_valid_until>clock_timestamp())
      AND NOT EXISTS(SELECT v FROM jsonb_array_elements(p.accepted_imports) v
        EXCEPT SELECT evidence||jsonb_build_object('authorized',authorized) FROM corpus_preparation_snapshot_sources)
  `,[workspace,previous,limit])).rows[0];
  if(!prior?.batches?.length)return;
  // The listening lexicon also emits 'input' events for old roots on
  // its first publication. They cannot change a text manifest. The
  // revision lock already excludes text/source/inclusion changes.
  // The same xid may include several transitions. A missing row, an old
  // source that gained another link or an input correction is not a clean
  // append. Only the bounded set is inspected by the fast path.
  const changed=await db.query<{invalid:boolean;metadata:string[]}>(`WITH touched AS MATERIALIZED (
    SELECT root_id,kind FROM signal_root_changes WHERE workspace_id=$1
      AND kind IN ('mention','membership') AND writing_xid>=pg_snapshot_xmin($3::pg_snapshot)
      AND NOT pg_visible_in_snapshot(writing_xid,$3::pg_snapshot) LIMIT 12289
    ), resolved AS MATERIALIZED (
      SELECT t.*,m.id,m.canonical_mention_id,EXISTS(
        SELECT FROM signal_corpus_manifest_v1 i WHERE i.run_id=$2 AND i.root_id=t.root_id
      ) AS known
      FROM touched t LEFT JOIN mentions m ON m.workspace_id=$1 AND m.id=t.root_id
    )
    SELECT (SELECT count(*) FROM touched)>12288 OR EXISTS (
      SELECT FROM signal_root_changes d WHERE d.workspace_id=$1 AND d.kind='observation'
        AND d.writing_xid>=pg_snapshot_xmin($3::pg_snapshot) AND NOT pg_visible_in_snapshot(d.writing_xid,$3::pg_snapshot)
        AND d.root_id<>ALL($4::uuid[])
    ) OR EXISTS (
      SELECT FROM resolved t
      WHERE t.id IS NULL OR t.canonical_mention_id IS DISTINCT FROM t.id
        OR (t.known AND t.kind<>'mention')
        OR (t.kind='membership' AND EXISTS (SELECT FROM signal_mention_import_memberships path
          WHERE path.workspace_id=$1 AND path.mention_id=t.root_id AND path.import_batch_id<>ALL($4::uuid[])))
    ) invalid,ARRAY(SELECT root_id FROM resolved WHERE known AND kind='mention') metadata`,
    [workspace,previous,prior.snapshot,prior.batches]);
  const edits=changed.rows[0];
  if(!edits || edits.invalid || edits.metadata.length>4096)return;
  const fresh=(await db.query<{id:string;canonical:string;old:boolean}>(`
    SELECT DISTINCT m.id,m.canonical_mention_id canonical,EXISTS (
      SELECT FROM signal_corpus_manifest_v1 i WHERE i.run_id=$2 AND i.root_id=m.id) old
    FROM signal_mention_import_memberships path JOIN mentions m ON m.id=path.mention_id AND m.workspace_id=path.workspace_id
    WHERE path.workspace_id=$1 AND path.import_batch_id=ANY($3::uuid[]) LIMIT 4097`,[workspace,previous,prior.batches])).rows;
  if(!fresh.length||fresh.length>4096||fresh.some(r=>r.old||r.id!==r.canonical))return;
  return {batches:prior.batches,total:prior.total,added:fresh.length,metadata:edits.metadata,counts:prior.counts};
}
