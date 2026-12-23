import type { Pool } from "pg";

type Database = Pick<Pool, "query">;
type WorkspaceLookup = { organizationId: string | null } & (
  | { workspaceId: string; workspaceSlug?: never }
  | { workspaceSlug: string; workspaceId?: never }
);

// Actor ids come from the authenticated session. Never trust a caller flag
// for cross-organization access, including redirects from legacy addresses.
const brandAccess = `EXISTS (
  SELECT 1 FROM users actor
  WHERE actor.id = $2::uuid AND actor.status = 'active'
    AND (actor.user_type = 'noisia_internal' OR (
      actor.organization_id = brand.organization_id
      AND EXISTS (SELECT 1 FROM user_brand_access grant_row
        WHERE grant_row.brand_id = brand.id AND grant_row.user_id = actor.id AND grant_row.revoked_at IS NULL)
      AND EXISTS (SELECT 1 FROM signal_workspaces w
        WHERE w.brand_id = brand.id AND w.organization_id = brand.organization_id AND w.status = 'active')
    ))
)`;

export function findAppBrand(pool: Database, slug: string, actorId: string) {
  return pool.query<{
      id: string;
      slug: string;
      name: string;
      organization_id: string;
      organization_slug: string;
      organization_name: string;
      workspace_id: string | null;
    }>(
      `SELECT
         brand.id::text,
         brand.slug,
         COALESCE(brand.display_name, brand.name) AS name,
         brand.organization_id::text,
         organization.slug AS organization_slug,
         COALESCE(organization.display_name, organization.legal_name, organization.slug) AS organization_name,
         workspace.id::text AS workspace_id
       FROM brands brand
       JOIN organizations organization ON organization.id = brand.organization_id
       LEFT JOIN signal_workspaces workspace
         ON workspace.brand_id = brand.id
        AND workspace.organization_id = brand.organization_id
       WHERE brand.slug = $1 AND ${brandAccess}
       ORDER BY (workspace.status = 'active') DESC NULLS LAST, workspace.created_at DESC NULLS LAST
       LIMIT 1`,
      [slug, actorId]
    );
}

export function findAppBrandSlug(pool: Database, brandId: string, actorId: string) {
  return pool.query<{ slug: string }>(`SELECT brand.slug FROM brands brand
    WHERE brand.id = $1::uuid AND ${brandAccess}`, [brandId, actorId]);
}

export function listAppBrandLinks(pool: Database, user: { id: string; organizationId: string | null }) {
  return pool.query<{slug: string; name: string; industry: string | null}>(`
    SELECT b.slug, COALESCE(b.display_name,b.name) AS name, b.industry
    FROM brands b
    JOIN users actor ON actor.id = $2::uuid AND actor.status = 'active'
      AND actor.organization_id = b.organization_id
    WHERE b.organization_id = $1
      AND EXISTS (SELECT 1 FROM user_brand_access g
        WHERE g.brand_id=b.id AND g.user_id=$2 AND g.revoked_at IS NULL)
      AND EXISTS (SELECT 1 FROM signal_workspaces w
        WHERE w.brand_id=b.id AND w.organization_id=b.organization_id AND w.status='active')
    ORDER BY lower(COALESCE(b.display_name,b.name)), b.slug`, [user.organizationId,user.id]);
}

export function listWorkspaceOptions(pool: Database, user: { id: string; userType: string; organizationId: string | null }) {
  const isInternal = user.userType === "noisia_internal";
  return pool.query<{
    id: string;
    slug: string;
    name: string;
    subject_type: "brand" | "theme";
  }>(
    `SELECT
       workspace.id::text,
       workspace.slug,
       CASE
         WHEN workspace.brand_id IS NOT NULL
           THEN COALESCE(brand.display_name, brand.name, workspace.slug)
         ELSE COALESCE(theme.name, workspace.slug)
       END AS name,
       CASE WHEN workspace.brand_id IS NOT NULL THEN 'brand' ELSE 'theme' END AS subject_type
     FROM signal_workspaces workspace
     LEFT JOIN brands brand ON brand.id = workspace.brand_id
     LEFT JOIN themes theme ON theme.id = workspace.theme_id
     JOIN users actor ON actor.id = $1::uuid AND actor.status = 'active'
     WHERE workspace.status = 'active'
       AND (
         ($2::boolean AND actor.user_type = 'noisia_internal')
         OR (actor.organization_id = workspace.organization_id AND
           workspace.organization_id = $3::uuid
           AND (
             workspace.theme_id IS NOT NULL
             OR EXISTS (
               SELECT 1
               FROM user_brand_access access
               WHERE access.user_id = $1::uuid
                 AND access.brand_id = workspace.brand_id
                 AND access.revoked_at IS NULL
             )
           )
         )
       )
     ORDER BY lower(
       CASE
         WHEN workspace.brand_id IS NOT NULL
           THEN COALESCE(brand.display_name, brand.name, workspace.slug)
         ELSE COALESCE(theme.name, workspace.slug)
       END
     ), workspace.id`,
    [user.id, isInternal, user.organizationId]
  );
}

export async function findWorkspace(pool: Database, lookup: WorkspaceLookup, userId: string) {
  if (lookup.workspaceId && !lookup.organizationId) {
    const result = await pool.query(
      workspaceSelectSql("sw.id = $1::uuid", 2),
      [lookup.workspaceId, userId]
    );
    return result.rows[0];
  }
  if (lookup.workspaceSlug && !lookup.organizationId) {
    const result = await pool.query(
      workspaceSelectSql(`sw.slug = $1 AND (
        SELECT COUNT(*)
        FROM signal_workspaces candidate
        WHERE candidate.slug = $1
          AND candidate.status <> 'archived'
      ) = 1`, 2),
      [lookup.workspaceSlug, userId]
    );
    return result.rows[0];
  }
  const params = lookup.workspaceId
    ? [lookup.organizationId, lookup.workspaceId, userId]
    : [lookup.organizationId, lookup.workspaceSlug, userId];
  const predicate = lookup.workspaceId ? "sw.id = $2::uuid" : "sw.slug = $2";
  const result = await pool.query(
    workspaceSelectSql(`${predicate} AND sw.organization_id = $1::uuid`, 3),
    params
  );
  return result.rows[0];
}

export async function findLegacyWorkspace(pool: Database, outputId: string, userId: string) {
  const result = await pool.query(
      workspaceSelectSql(`EXISTS (
        SELECT 1
        FROM published_outputs po
        JOIN signal_workspace_corpora mapped
          ON mapped.study_corpus_id = po.study_corpus_id
         AND mapped.workspace_id = sw.id
         AND mapped.valid_to IS NULL
        WHERE po.id = $1::uuid
      )`, 2),
      [outputId, userId]
    );
  return result.rows[0];
}

function workspaceSelectSql(predicate: string, userParameter: number) {
  return `
    SELECT
      sw.id::text,
      sw.organization_id::text,
      sw.slug,
      CASE
        WHEN sw.brand_id IS NOT NULL THEN (
          SELECT COALESCE(brand.display_name, brand.name, sw.slug)
          FROM brands brand
          WHERE brand.id = sw.brand_id
        )
        ELSE (
          SELECT COALESCE(theme.name, sw.slug)
          FROM themes theme
          WHERE theme.id = sw.theme_id
        )
      END AS subject_name,
      sw.brand_id::text,
      sw.theme_id::text,
      sw.timezone,
      sw.status,
      EXISTS (
        SELECT 1
        FROM user_brand_access uba
        WHERE uba.user_id = $${userParameter}::uuid
          AND uba.brand_id = sw.brand_id
          AND uba.revoked_at IS NULL
      ) AS has_brand_access,
      COALESCE(
        jsonb_agg(
          jsonb_build_object(
            'id', sc.id,
            'name', sc.name,
            'role', swc.role,
            'status', sc.status,
            'validFrom', swc.valid_from,
            'methodologySlug', methodology.slug,
            'outputId', (
              SELECT output.id::text
              FROM published_outputs output
              WHERE output.study_corpus_id = sc.id
                AND output.status = 'published'
                AND output.archived_at IS NULL
              ORDER BY output.published_at DESC NULLS LAST, output.updated_at DESC, output.id
              LIMIT 1
            )
          ) ORDER BY swc.role, swc.valid_from DESC, sc.id
        ) FILTER (WHERE swc.id IS NOT NULL),
        '[]'::jsonb
      ) AS corpora
    FROM signal_workspaces sw
    LEFT JOIN signal_workspace_corpora swc
      ON swc.workspace_id = sw.id
     AND swc.valid_to IS NULL
    LEFT JOIN study_corpora sc ON sc.id = swc.study_corpus_id
    LEFT JOIN methodologies methodology ON methodology.id = sc.methodology_id
    JOIN users actor ON actor.id = $${userParameter}::uuid AND actor.status = 'active'
    WHERE sw.status <> 'archived'
      AND (actor.user_type = 'noisia_internal' OR (
        sw.organization_id = actor.organization_id AND (sw.theme_id IS NOT NULL OR EXISTS (
          SELECT 1 FROM user_brand_access g
          WHERE g.user_id = actor.id AND g.brand_id = sw.brand_id AND g.revoked_at IS NULL
        ))
      ))
      AND ${predicate}
    GROUP BY sw.id
    LIMIT 1
  `;
}


export function readClientSettings(pool: Database, workspace: {
  id: string; organizationId: string; subject: { type: "brand" | "theme"; id: string }
}) {
  const scope = `EXISTS (
    SELECT 1 FROM signal_workspaces w
    WHERE w.id = $1::uuid AND w.organization_id = $2::uuid AND w.status <> 'archived'
      AND (($3::text = 'brand' AND w.brand_id = $4::uuid) OR ($3 = 'theme' AND w.theme_id = $4::uuid))
  )`;
  const values = [workspace.id, workspace.organizationId, workspace.subject.type, workspace.subject.id];
  return Promise.all([
    pool.query<{
      name: string;
      provider: string;
      cadence: string | null;
      freshness: string | null;
      visibility: string;
      status: string;
    }>(`
      SELECT source.name, source.provider, source.visibility, source.status,
        COALESCE(policy.cadence, 'manual') AS cadence,
        COALESCE(watermark.source_freshness_state, 'not_available') AS freshness
      FROM data_sources source
      LEFT JOIN signal_refresh_policies policy
        ON policy.workspace_id = source.workspace_id
       AND policy.data_source_id = source.id
      LEFT JOIN LATERAL (
        SELECT water.source_freshness_state
        FROM signal_data_watermarks water
        WHERE water.workspace_id = source.workspace_id
          AND water.data_source_id = source.id
        ORDER BY water.accepted_at DESC, water.id DESC
        LIMIT 1
      ) watermark ON true
      WHERE source.workspace_id = $1::uuid AND ${scope}
        AND source.status <> 'archived'
      ORDER BY lower(source.name), source.id
    `, values),
    pool.query<{ kind: string; version: number }>(`
      SELECT kind, version
      FROM signal_taxonomy_profiles
      WHERE workspace_id = $1::uuid AND ${scope}
        AND status = 'active'
      ORDER BY kind, version DESC
    `, values),
    pool.query<{ state: string | null; revision: number | null }>(`
      SELECT release.status AS state, release.report_revision AS revision
      FROM signal_workspace_reports report
      LEFT JOIN signal_workspace_report_current_releases pointer
        ON pointer.workspace_id = report.workspace_id
       AND pointer.report_key = report.report_key
      LEFT JOIN signal_workspace_releases release
        ON release.id = pointer.release_id
       AND release.workspace_id = report.workspace_id
       AND release.report_key = report.report_key
      WHERE report.workspace_id = $1::uuid AND ${scope}
        AND report.report_key = 'triggers-barriers'
      LIMIT 1
    `, values)
  ]);
}
