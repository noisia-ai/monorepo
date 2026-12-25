import type { PoolClient } from "pg";
import { studioMap, receivedImports } from "../signal-workspace-topics-serving";

// A frozen cut can follow its descendants, never a different family.
// UNION also terminates on a malformed cycle.
export async function requireDescendant(db: PoolClient, workspace: string, base: string, current: string) {
  if (current !== base) {
    const chain = await db.query(
      `WITH RECURSIVE ancestors AS (
      SELECT id,extends_map_id,coalesce(family_map_id,id) family
      FROM signal_mass_labeling_maps WHERE workspace_id=$1 AND id=$2
      UNION
      SELECT m.id,m.extends_map_id,a.family FROM ancestors a
      JOIN signal_mass_labeling_maps m ON m.workspace_id=$1 AND m.id=a.extends_map_id
        AND coalesce(m.family_map_id,m.id)=a.family
      WHERE a.id<>$3
    ) SELECT FROM ancestors WHERE id=$3`,
      [workspace, current, base],
    );
    if (!chain.rowCount) throw Error("mapa_reemplazado");
  }
}

export async function studyMapReady(
  db: PoolClient,
  workspace: string,
  base: string,
  current: string | null,
  pinned = true,
) {
  if (!current) return false;
  await requireDescendant(db, workspace, base, current);
  if (await studioMap(db, workspace, current)) return true;
  if (!pinned) return false;
  // During ingestion, validate every permission that the last projection
  // would grant, directly against the live source of each canonical root.
  // Never fall back on a stale digest alone, or on an unrelated projection.
  const pending = await db.query(
    `SELECT FROM signal_studio_maps m
    WHERE m.workspace_id=$1 AND m.map_id=$2 AND (
      EXISTS(SELECT FROM signal_studio_pending WHERE workspace_id=$1 AND NOT coverage)
      OR EXISTS(SELECT FROM signal_registry_facets WHERE workspace_id=$1
        AND (revision<>m.registry_revision OR built_revision<>revision)))`,
    [workspace, current],
  );
  if (!pending.rowCount) return false;
  const live = await db.query(
    `WITH ${receivedImports(true)}, rights AS (
    SELECT origin.canonical_mention_id root_id, bool_or(a.metrics) metrics,
      bool_or(a.metrics AND a.llm) llm,bool_or(a.metrics AND a.evidence) evidence
    FROM authorized_imports a JOIN signal_mention_import_memberships link
      ON link.workspace_id=$1 AND link.import_batch_id=a.id AND link.data_source_id=a.data_source_id
    JOIN mentions origin ON origin.workspace_id=$1 AND origin.id=link.mention_id
    GROUP BY origin.canonical_mention_id
  )
  SELECT bool_and(coalesce(
    m.inclusion_status='included' AND m.canonical_mention_id=m.id AND r.root_id IS NOT NULL
    AND (NOT r.metrics OR rights.metrics) AND (NOT r.llm OR rights.llm)
    AND (NOT r.evidence OR rights.evidence)
    AND (NOT r.text_valid OR m.text_clean_sha256 IS NOT NULL),false)) ok
  FROM signal_mass_labeling_items i
  LEFT JOIN mentions m ON m.workspace_id=$1 AND m.id=i.root_id
  LEFT JOIN signal_studio_roots r ON r.workspace_id=$1 AND r.root_id=i.root_id
  LEFT JOIN rights ON rights.root_id=i.root_id
  WHERE i.workspace_id=$1 AND i.map_id=$2`,
    [workspace, base],
  );
  return live.rows[0]?.ok === true;
}
