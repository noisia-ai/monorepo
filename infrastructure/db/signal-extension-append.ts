import {sourceIds} from "./signal-map-points";
import type {PoolClient} from "pg";

// Preparation already reconciled every fingerprint against its predecessor.
// Reuse that proof only for its exact parent and only if the newly accepted
// imports witness all the additional eligible roots. A linked duplicate,
// late inclusion, a missed revision or a withdrawal falls back to comparison.
export async function provedAppend(client:Pick<PoolClient,"query">,workspace:string,parent:string,prepared:string) {
  const proof=(await client.query<{added:number;imports:string[]}>(`
    SELECT (p.counts->>'eligible_roots')::int-m.root_count added,
      ARRAY(SELECT (b->>'import_batch_id')::uuid FROM jsonb_array_elements(p.accepted_imports) b
        EXCEPT SELECT (b->>'import_batch_id')::uuid FROM jsonb_array_elements(old.accepted_imports) b) imports
    FROM signal_mass_labeling_maps m
    JOIN signal_corpus_preparation_runs old ON old.workspace_id=m.workspace_id AND old.id=m.preparation_run_id
      AND old.input_revision=m.input_revision AND old.status='completed'
    JOIN signal_corpus_preparation_runs p ON p.workspace_id=m.workspace_id AND p.id=$3 AND p.previous_run_id=old.id
      AND p.status='completed' AND p.input_revision>old.input_revision
    WHERE m.workspace_id=$1 AND m.id=$2 AND (old.counts->>'eligible_roots')::int=m.root_count
      AND (p.counts->>'changed_roots')::int=0 AND (p.counts->>'removed_roots')::int=0
      AND (p.counts->>'reused_roots')::int=(old.counts->>'total_roots')::int
      AND (p.counts->>'eligible_roots')::int-m.root_count BETWEEN 1 AND 4096`,
    [workspace,parent,prepared])).rows[0];
  if (!proof?.imports?.length)return;
  // A newly admitted root must have its own physical row. Reading the
  // composed view here can also hash every inherited row before filtering.
  const roots=(await client.query<{root_id:string}>(`WITH incoming AS MATERIALIZED (
    SELECT DISTINCT m.canonical_mention_id AS root_id FROM signal_mention_import_memberships path
    JOIN mentions m ON m.workspace_id=path.workspace_id AND m.id=path.mention_id
    WHERE path.workspace_id=$1 AND path.import_batch_id=ANY($4::uuid[])
  ) SELECT i.root_id FROM incoming n
    CROSS JOIN LATERAL (SELECT root_id FROM signal_corpus_preparation_items i
      WHERE i.workspace_id=$1 AND i.run_id=$3 AND i.root_id=n.root_id AND i.disposition='eligible' OFFSET 0) i
    WHERE NOT EXISTS(SELECT FROM signal_mass_labeling_items old WHERE old.workspace_id=$1 AND old.map_id=ANY(${sourceIds("map")}) AND old.root_id=n.root_id)
    LIMIT 4097`,[workspace,parent,prepared,proof.imports])).rows.map(r=>r.root_id);
  if(roots.length!==proof.added)return;
  return roots;
}
