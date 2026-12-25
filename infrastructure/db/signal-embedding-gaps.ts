import {embeddingAssets} from "./signal-embedding-coverage";
import type { PoolClient } from "pg";
import type { SignalWorkspaceEmbeddingsQuoteV1 } from "./signal-workspace-embeddings";

// The quote and the worker both use the immutable preparation and the same
// (workspace, profile, SHA) cache. Never copy the vector or text into the queue.
export async function stageEmbeddingGaps(client: Pick<PoolClient,"query">, run: string, quote: SignalWorkspaceEmbeddingsQuoteV1) {
  const { rows: [pending] } = await client.query(`WITH prepared AS MATERIALIZED (
    SELECT * FROM signal_corpus_preparation_runs WHERE id=$1 AND workspace_id=$2 AND status='completed'
  ), ${embeddingAssets("$5")}, staged AS (
    INSERT INTO signal_embedding_gaps(workspace_id,run_id,asset_sha256,chunk_index,root_count)
    SELECT $2,$3,a.asset_sha256,c.n-1,a.root_count FROM assets a
    JOIN signal_corpus_text_assets t ON t.workspace_id=$2 AND t.text_sha256=a.asset_sha256 AND t.chunk_policy_version=$4
    CROSS JOIN LATERAL jsonb_array_elements(t.chunks->'chunks') WITH ORDINALITY c(value,n)
    WHERE NOT EXISTS (SELECT FROM signal_workspace_chunk_embeddings v
      WHERE v.workspace_id=$2 AND v.config_digest=$5 AND v.chunk_sha256=c.value->>'sha256')
    RETURNING asset_sha256,root_count
  )
  SELECT coalesce(sum(roots),0)::bigint roots,coalesce(sum(chunks),0)::bigint chunks,
    coalesce(sum(roots*chunks),0)::bigint refs
  FROM (SELECT asset_sha256,max(root_count) roots,count(*) chunks FROM staged GROUP BY 1) by_asset`,
  [quote.preparation_run_id, quote.workspace_id, run, quote.profile.chunk_policy_version, quote.profile.config_digest]);
  return {roots:Number(pending.roots),chunks:Number(pending.chunks),refs:Number(pending.refs)};
}

// Both the worker and the reservation/commit validator read the same page.
// Rejoin the sealed asset by workspace, policy and hash even for a resumed call.
export const embeddingGapPage = `WITH page AS MATERIALIZED (
  SELECT * FROM signal_embedding_gaps g WHERE g.workspace_id=$4 AND g.run_id=$1
    AND ($2::text IS NULL OR (g.asset_sha256,g.chunk_index)>($2,$3::int))
  ORDER BY asset_sha256,chunk_index LIMIT 128
) SELECT g.asset_sha256,g.chunk_index,c.chunk->>'sha256' chunk_sha256,
    (c.chunk->>'start')::int start,(c.chunk->>'end')::int "end",g.root_count::text root_count,
    jsonb_array_length(t.chunks->'chunks') asset_chunk_count,octet_length(t.full_text) asset_bytes,
    cache.chunk_sha256 IS NOT NULL cached
  FROM page g JOIN signal_corpus_text_assets t ON t.workspace_id=g.workspace_id
    AND t.text_sha256=g.asset_sha256 AND t.chunk_policy_version=$5
  CROSS JOIN LATERAL (SELECT t.chunks->'chunks'->g.chunk_index chunk) c
  LEFT JOIN signal_workspace_chunk_embeddings cache ON cache.workspace_id=g.workspace_id
    AND cache.config_digest=$6 AND cache.chunk_sha256=c.chunk->>'sha256'
  WHERE EXISTS (SELECT 1 FROM signal_corpus_preparation_items i WHERE i.run_id=$7 AND i.workspace_id=g.workspace_id
    AND i.disposition='eligible' AND i.asset_sha256=g.asset_sha256)
  ORDER BY g.asset_sha256,g.chunk_index`;

// Before 0411 or after any non-additive revision this expression is false.
// The caller holds the revision row lock and still checks the sealed policy expiry.
export const appendOnlyCut = `coalesce(
  (to_jsonb(state)->>'append_through')::bigint=state.input_revision AND
  run.input_revision BETWEEN (to_jsonb(state)->>'append_from')::bigint AND state.input_revision,false)`;
