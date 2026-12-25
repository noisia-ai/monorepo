// Reuse a completed immutable cache receipt only when every prior root
// survived with the same fingerprint. A new import may point to an old root,
// an existing asset, or be incomplete. In all three cases require the exact
// cardinality proof or fall back to measuring the whole sealed preparation.
// Both quote and admission run this inside their own statement snapshot.
export const embeddingAssets = (profile:string) => `
  prior AS MATERIALIZED (
    SELECT old.id,old.workspace_id,
      ARRAY[old.id]||ARRAY(SELECT value::uuid FROM jsonb_array_elements_text(to_jsonb(old)->'manifest_sources')) parts,
      old.accepted_imports previous_imports,p.accepted_imports,
      (p.counts->>'eligible_roots')::bigint-(old.counts->>'eligible_roots')::bigint added,
      (receipt.counts->>'completed_roots')::bigint roots,
      (receipt.counts->>'processed_chunk_references')::bigint refs,
      (receipt.counts->>'processed_asset_chunks')::bigint chunks
    FROM prepared p JOIN signal_corpus_preparation_runs old
      ON old.id=p.previous_run_id AND old.workspace_id=p.workspace_id AND old.status='completed'
      AND old.chunk_policy_version=p.chunk_policy_version
    JOIN signal_workspace_embedding_runs receipt ON receipt.workspace_id=old.workspace_id
      AND receipt.preparation_run_id=old.id AND receipt.input_revision=old.input_revision
      AND receipt.input_contract='corpus' AND receipt.config_digest=${profile} AND receipt.status='completed'
    WHERE (p.counts->>'changed_roots')::int=0 AND (p.counts->>'removed_roots')::int=0
      AND (p.counts->>'reused_roots')::int=(old.counts->>'total_roots')::int
      AND (p.counts->>'new_roots')::int BETWEEN 1 AND 4096
      AND (p.counts->>'eligible_roots')::int-(old.counts->>'eligible_roots')::int BETWEEN 1 AND 4096
      AND (receipt.counts->>'completed_roots')::bigint=(old.counts->>'eligible_roots')::bigint
      AND (receipt.counts->>'processed_chunk_references')::bigint=(receipt.counts->>'total_chunk_references')::bigint
      AND (receipt.counts->>'processed_asset_chunks')::bigint=(receipt.counts->>'total_asset_chunks')::bigint
    LIMIT 1
  ), added_roots AS MATERIALIZED (
    SELECT DISTINCT m.canonical_mention_id root_id
    FROM prior CROSS JOIN LATERAL (
      SELECT (entry->>'import_batch_id')::uuid id FROM jsonb_array_elements(prior.accepted_imports) entry
      EXCEPT SELECT (entry->>'import_batch_id')::uuid FROM jsonb_array_elements(prior.previous_imports) entry
    ) b CROSS JOIN LATERAL (
      SELECT mention_id FROM signal_mention_import_memberships path
      WHERE path.workspace_id=prior.workspace_id AND path.import_batch_id=b.id OFFSET 0
    ) path CROSS JOIN LATERAL (
      SELECT canonical_mention_id FROM mentions m
      WHERE m.workspace_id=prior.workspace_id AND m.id=path.mention_id OFFSET 0
    ) m
  ), incoming AS MATERIALIZED (
    SELECT item.asset_sha256
    FROM prior CROSS JOIN prepared p CROSS JOIN added_roots r
    CROSS JOIN LATERAL (
      SELECT asset_sha256 FROM signal_corpus_preparation_items i
      WHERE i.workspace_id=prior.workspace_id AND i.run_id=p.id AND i.root_id=r.root_id AND i.disposition='eligible'
      OFFSET 0
    ) item
    WHERE NOT EXISTS (SELECT FROM unnest(prior.parts) part(id)
      WHERE EXISTS (SELECT FROM signal_corpus_preparation_items old WHERE old.run_id=part.id
        AND old.workspace_id=prior.workspace_id AND old.root_id=r.root_id OFFSET 0))
      -- One index seek per physical part, even when the parent has
      -- multiple generations or one highly repeated text.
      AND NOT EXISTS (SELECT FROM unnest(prior.parts) part(id)
        WHERE item.asset_sha256=(
          SELECT old.asset_sha256 FROM signal_corpus_preparation_items old WHERE old.run_id=part.id
            AND old.workspace_id=prior.workspace_id AND old.disposition='eligible' AND old.asset_sha256>=item.asset_sha256
          ORDER BY old.asset_sha256 LIMIT 1))
    LIMIT 4097
  ), covered AS MATERIALIZED (
    SELECT * FROM prior WHERE added=(SELECT count(*) FROM incoming)
  ), assets AS MATERIALIZED (
    SELECT asset_sha256,count(*) root_count FROM incoming
      WHERE EXISTS(SELECT FROM covered) GROUP BY asset_sha256
    UNION ALL
    SELECT item.asset_sha256,count(*) root_count FROM signal_corpus_manifest_v1 item
      JOIN prepared p ON p.id=item.run_id AND p.workspace_id=item.workspace_id
      WHERE item.disposition='eligible' AND NOT EXISTS(SELECT FROM covered) GROUP BY item.asset_sha256
  )`;

// PostgreSQL otherwise budgets the UNION as a cold manifest and scans all
// assets even if only the 100 new rows survive its one-time filter. Keep
// the lookup parameterized by asset and chunk on both execution paths.
export const embeddingChunkLookup = (workspace:string,policy:string,profile:string) => `
  FROM assets a
  CROSS JOIN LATERAL (
    SELECT chunks,octet_length(full_text) bytes FROM signal_corpus_text_assets t
    WHERE t.workspace_id=${workspace} AND t.text_sha256=a.asset_sha256 AND t.chunk_policy_version=${policy} OFFSET 0
  ) t
  CROSS JOIN LATERAL jsonb_array_elements(t.chunks->'chunks') WITH ORDINALITY c(value,n)
  LEFT JOIN LATERAL (
    SELECT chunk_sha256 FROM signal_workspace_chunk_embeddings v WHERE v.workspace_id=${workspace}
      AND v.config_digest=${profile} AND v.chunk_sha256=c.value->>'sha256' OFFSET 0
  ) cache ON true`;
