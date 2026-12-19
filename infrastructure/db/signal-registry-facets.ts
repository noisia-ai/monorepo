import { rebuildPlainImportFacts } from "./signal-workspace-topics-serving";
import { ADMIN_WORKSPACE_CORPUS_SUMMARIES_SQL } from "./admin-workspace-corpus-summary";
import type { Pool, PoolClient } from "pg";

type Reader = Pick<PoolClient, "query">;
type Facet = { dimension: string; key: string; label: string; count: number };

export async function liveRegistryFacets(db: Reader, workspaceId: string) {
  const result = await db.query<Facet>(
    `
    WITH incomplete_only AS (
      -- Same criterion as signal_mention_has_only_incomplete_imports_v1:
      -- no membership is different from memberships with no complete batch.
      SELECT path.mention_id FROM signal_mention_import_memberships path
      LEFT JOIN import_batches batch ON batch.workspace_id=path.workspace_id
        AND batch.id=path.import_batch_id AND batch.status='completed'
      WHERE path.workspace_id=$1::uuid GROUP BY path.mention_id HAVING count(batch.id)=0
    ), semantic AS (
      SELECT assertion.mention_id,
        CASE
          WHEN count(*) FILTER (WHERE assertion.is_current) = 0 THEN 'superseded'
          WHEN bool_or(assertion.is_current AND assertion.review_status = 'pending') THEN 'pending'
          WHEN bool_or(assertion.is_current AND assertion.review_status = 'approved'
            AND (assertion.approval_source = 'claude_semantic_resolution'
              OR assertion.evidence_kind = 'model_reviewed_context')) THEN 'approved_by_model'
          WHEN bool_or(assertion.is_current AND assertion.review_status = 'approved'
            AND (assertion.approved_by_user_id IS NOT NULL
              OR assertion.approval_source = 'noisia_admin_semantic_review')) THEN 'approved_by_human'
          WHEN bool_or(assertion.is_current AND assertion.review_status = 'approved') THEN 'approved_by_policy'
          WHEN bool_or(assertion.is_current AND assertion.review_status = 'rejected') THEN 'rejected'
          ELSE 'unresolved'
        END AS resolution_state,
        CASE
          WHEN count(*) FILTER (WHERE assertion.is_current) = 0 THEN 'unresolved'
          WHEN bool_or(assertion.is_current AND assertion.review_status = 'pending') THEN 'pending'
          WHEN bool_or(assertion.is_current AND assertion.review_status = 'approved') THEN 'approved'
          WHEN bool_or(assertion.is_current AND assertion.review_status = 'rejected') THEN 'rejected'
          ELSE 'unresolved'
        END AS review_status,
        CASE
          WHEN count(*) FILTER (WHERE assertion.is_current) = 0 THEN 'unresolved'
          WHEN bool_or(assertion.is_current AND assertion.review_status = 'approved'
            AND assertion.eligibility_status = 'eligible') THEN 'eligible'
          WHEN bool_or(assertion.is_current AND assertion.eligibility_status = 'candidate') THEN 'candidate'
          WHEN bool_or(assertion.is_current) THEN 'not_eligible'
          ELSE 'unresolved'
        END AS eligibility_status
      FROM signal_mention_attributions assertion
      WHERE assertion.workspace_id = $1::uuid
        AND assertion.attribution_basis = 'mention_semantic'
      GROUP BY assertion.mention_id
    ), governance AS (
      SELECT DISTINCT ON (event.mention_id) event.mention_id, event.action
      FROM signal_mention_governance_events event
      WHERE event.workspace_id = $1::uuid
      ORDER BY event.mention_id, event.created_at DESC, event.id DESC
    ), roots AS (
      SELECT root.id, root.workspace_id, root.inclusion_status,
        root.quality_flags, COALESCE(root.resolved_platform, root.platform) AS platform,
        COALESCE(semantic.resolution_state, 'unresolved') AS resolution_state,
        COALESCE(semantic.review_status, 'unresolved') AS review_status,
        COALESCE(semantic.eligibility_status, 'unresolved') AS eligibility_status,
        governance.action AS latest_governance_action
      FROM mentions root
      LEFT JOIN semantic ON semantic.mention_id = root.id
      LEFT JOIN governance ON governance.mention_id = root.id
      WHERE root.workspace_id = $1::uuid AND root.canonical_mention_id = root.id
        AND NOT EXISTS (SELECT 1 FROM incomplete_only i WHERE i.mention_id=root.id)
    ), values AS (
      SELECT id, 'inclusion_status'::text AS dimension, inclusion_status AS key,
        inclusion_status AS label FROM roots
      UNION ALL SELECT id, 'resolution_state', resolution_state, resolution_state FROM roots
      UNION ALL SELECT id, 'review_status', review_status, review_status FROM roots
      UNION ALL SELECT id, 'eligibility_status', eligibility_status, eligibility_status FROM roots
      UNION ALL SELECT id, 'platform', lower(platform), platform FROM roots WHERE platform IS NOT NULL
      UNION ALL SELECT id, 'latest_governance_action', latest_governance_action,
        latest_governance_action FROM roots WHERE latest_governance_action IS NOT NULL
      UNION ALL
      SELECT root.id, 'quality_flag', flag.key, flag.key
      FROM roots root
      CROSS JOIN LATERAL (
        SELECT item.key
        FROM jsonb_each(CASE WHEN jsonb_typeof(root.quality_flags) = 'object'
          THEN root.quality_flags ELSE '{}'::jsonb END) item(key, value)
        WHERE lower(item.value::text) IN ('true', '"true"', '1', '"yes"')
        UNION
        SELECT value
        FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(root.quality_flags) = 'array'
          THEN root.quality_flags ELSE '[]'::jsonb END) value
      ) flag
      WHERE root.quality_flags IS NOT NULL AND root.quality_flags NOT IN ('[]'::jsonb, '{}'::jsonb)
      UNION ALL
      SELECT DISTINCT root.id, 'provenance_source', source.id::text, source.name
      FROM roots root
      JOIN signal_mention_import_memberships membership
        ON membership.workspace_id = $1::uuid AND membership.mention_id = root.id
      JOIN data_sources source ON source.id = membership.data_source_id
        AND source.workspace_id = $1::uuid
    )
    -- Scalar dimensions emit once per root. UNION deduplicates flags per
    -- root and SELECT DISTINCT above deduplicates overlapping sources. Avoid
    -- sorting every (dimension,key,id) just to deduplicate those rows again.
    SELECT dimension, key, min(label) AS label, count(*)::int AS count
    FROM values
    WHERE key IS NOT NULL AND btrim(key) <> ''
    GROUP BY dimension, key
    ORDER BY dimension, count DESC, key
  `,
    [workspaceId],
  );
  return result.rows;
}

// Internal-only projection, after the route resolves the workspace and actor.
// Read revision and payload in one snapshot. A dirty row never serves old counts.
export async function readRegistryFacets(db: Reader, workspaceId: string) {
  const result = await db.query<{ facets: Facet[] }>(
    `SELECT facets FROM public.signal_registry_facets
    WHERE workspace_id=$1 AND revision=built_revision AND facets IS NOT NULL`,
    [workspaceId],
  );
  return result.rows[0]?.facets ?? liveRegistryFacets(db, workspaceId);
}

export async function refreshRegistryFacets(db: Reader, workspaceId: string) {
  const pending = await db.query<{ revision: string }>(
    `SELECT revision::text FROM public.signal_registry_facets
    WHERE workspace_id=$1 AND built_revision<revision`,
    [workspaceId],
  );
  if (!pending.rows.length) return false;
  const values = await liveRegistryFacets(db, workspaceId);
  const receipt = await db.query(ADMIN_WORKSPACE_CORPUS_SUMMARIES_SQL, [[workspaceId]]);
  if (!receipt.rows[0]) return false;
  const digest = await rebuildPlainImportFacts(db, workspaceId);
  // A large import also inserts one source attribution per root. Until
  // autoanalyze catches up, the lateral page query can scan that batch once
  // per row. Refresh statistics only after substantial churn, at the end of
  // the background build, never from a page or while holding its revision lock.
  const stale = await db.query(`SELECT 1 FROM pg_catalog.pg_stat_all_tables
    WHERE relid='public.signal_mention_attributions'::regclass
      AND n_mod_since_analyze >= 10000 AND n_mod_since_analyze >= n_live_tup / 10`);
  if (stale.rows.length) await db.query("ANALYZE (SKIP_LOCKED) public.signal_mention_attributions");
  const saved = await db.query(
    `UPDATE public.signal_registry_facets SET governed=NULL,facets=$3::jsonb,receipt=$4::jsonb,rights_digest=$5,built_revision=revision
    WHERE workspace_id=$1 AND revision=$2 AND built_revision<revision`,
    [workspaceId, pending.rows[0]!.revision, JSON.stringify(values), JSON.stringify(receipt.rows[0]), digest],
  );
  if (saved.rowCount === 1) {
    await db.query("INSERT INTO public.signal_studio_pending(workspace_id,coverage) VALUES ($1,true),($1,false)",[workspaceId]);
  }
  return saved.rowCount === 1;
}

// The operator's canonical page projects several correlated arrays. JIT for
// those expressions costs more than the work on the 51 rows after LIMIT.
export async function withStudioReport<T>(pool: Pool, read: (db: Reader) => Promise<T>) {
  const client = await pool.connect();
  let discard = false;
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; SET LOCAL jit=off; SET LOCAL statement_timeout='60s'");
    const page = await read(client);
    await client.query("COMMIT");
    return page;
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch { discard = true; }
    throw error;
  } finally {
    client.release(discard);
  }
}

// Only the default canonical volume page. The SQL predicate is compiled by
// the query engine. Wide fields and lateral joins are needed only after LIMIT.
export async function registryPageKeys(
  db: Reader,
  predicate: { sql: string; params: unknown[] },
  limit: number,
  offset: number,
) {
  const n = predicate.params.length;
  const { rows } = await db.query<{ id: string; total: number }>(
    `SELECT m.id, count(*) OVER ()::int AS total
      FROM mentions m WHERE ${predicate.sql}
      ORDER BY m.published_at DESC, m.id DESC
      LIMIT $${n + 1}::int OFFSET $${n + 2}::int`,
    [...predicate.params, limit + 1, offset],
  );
  return { ids: rows.map(row => row.id), total: rows[0]?.total ?? 0 };
}
