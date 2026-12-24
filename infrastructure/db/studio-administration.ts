import type { Pool } from "pg";
import { ADMIN_GOVERNED_COVERAGE_SQL } from "./admin-workspace-corpus-summary";

type Reader = Pick<Pool, "query">;

export type AdminBrandSqlRow = {
  brand_id: string;
  brand_name: string;
  brand_slug: string;
  brand_status: string;
  organization_id: string;
  organization_name: string;
  industry: string | null;
  workspace_id: string | null;
  workspace_slug: string | null;
  workspace_status: string | null;
  timezone: string | null;
  population_id: string | null;
  population_version: number | null;
  governed_mentions: number;
  coverage_from: string | null;
  coverage_through: string | null;
  active_sources: number;
  stale_sources: number;
  failed_sources: number;
  unreviewed_sources: number;
  pending_imports: number;
  imports_failed: number;
  freshness_state: string | null;
  current_report_revision: number | null;
  current_report_status: string | null;
  reports_needing_review: number;
  analyses_running: number;
  latest_activity_at: Date | string | null;
};

// The registry is an internal, cross-organization report. Recheck the same
// active roles as its transactional detail view on every independent read.
const internalActor = `actor.status = 'active' AND actor.user_type = 'noisia_internal'
    AND actor.primary_role IN ('noisia_admin','analyst','founder','admin','kam','insights_manager','ux_data_specialist')`;

export function adminBrandWorkspacesSql(options: { restrictIds?: boolean; omitLegacyCoverage?: boolean } = {}) {
  return `
  SELECT
    brand.id::text AS brand_id,
    COALESCE(brand.display_name, brand.name) AS brand_name,
    brand.slug AS brand_slug,
    brand.status AS brand_status,
    organization.id::text AS organization_id,
    COALESCE(organization.display_name, organization.legal_name, organization.slug) AS organization_name,
    brand.industry,
    workspace.id::text AS workspace_id,
    workspace.slug AS workspace_slug,
    workspace.status AS workspace_status,
    workspace.timezone,
    population.id::text AS population_id,
    population.version AS population_version,
    COALESCE(coverage.governed_mentions, 0)::integer AS governed_mentions,
    coverage.coverage_from::text,
    coverage.coverage_through::text,
    COALESCE(source_state.active_sources, 0)::integer AS active_sources,
    COALESCE(source_state.stale_sources, 0)::integer AS stale_sources,
    COALESCE(source_state.failed_sources, 0)::integer AS failed_sources,
    COALESCE(source_state.unreviewed_sources, 0)::integer AS unreviewed_sources,
    COALESCE(import_state.pending_imports, 0)::integer AS pending_imports,
    COALESCE(import_state.imports_failed, 0)::integer AS imports_failed,
    watermark.freshness_state,
    current_release.report_revision AS current_report_revision,
    current_release.status AS current_report_status,
    COALESCE(report_state.reports_needing_review, 0)::integer AS reports_needing_review,
    COALESCE(report_state.analyses_running, 0)::integer AS analyses_running,
    GREATEST(
      brand.updated_at,
      workspace.updated_at,
      source_state.latest_source_at,
      import_state.latest_import_at,
      report_state.latest_report_at
    ) AS latest_activity_at
  FROM brands brand
  JOIN organizations organization ON organization.id = brand.organization_id
  JOIN users actor ON actor.id = $2::uuid AND ${internalActor}
  LEFT JOIN signal_workspaces workspace
    ON workspace.brand_id = brand.id
   AND workspace.organization_id = brand.organization_id
   AND workspace.status <> 'archived'
  LEFT JOIN signal_workspace_population_pointers pointer
    ON pointer.workspace_id = workspace.id
   AND pointer.purpose = 'operational'
  LEFT JOIN signal_population_definitions population
    ON population.id = pointer.population_id
   AND population.workspace_id = workspace.id
   AND population.status = 'active'
  LEFT JOIN public.signal_registry_facets ready ON ready.workspace_id=workspace.id
    AND ready.revision=ready.built_revision AND ready.governed->>'timezone'=workspace.timezone
    AND ready.governed->>'population'=population.id::text
    AND NOT EXISTS (SELECT 1 FROM public.signal_studio_pending d WHERE d.workspace_id=workspace.id AND d.coverage)
    ${options.omitLegacyCoverage ? "AND FALSE" : ""}
  LEFT JOIN LATERAL (
    SELECT (ready.governed->>'governed_mentions')::int AS governed_mentions,
      (ready.governed->>'coverage_from')::date AS coverage_from,
      (ready.governed->>'coverage_through')::date AS coverage_through
    WHERE ready.workspace_id IS NOT NULL
    UNION ALL
    SELECT * FROM (${ADMIN_GOVERNED_COVERAGE_SQL} ${options.omitLegacyCoverage ? "AND FALSE" : ""}) live
    WHERE ready.workspace_id IS NULL
  ) coverage ON true
  LEFT JOIN LATERAL (
    SELECT
      count(*) FILTER (WHERE source.status = 'active')::integer AS active_sources,
      count(*) FILTER (WHERE source.status = 'active' AND COALESCE(source_watermark.source_freshness_state, 'not_available') IN ('stale', 'partial'))::integer AS stale_sources,
      count(*) FILTER (WHERE source.status = 'active' AND COALESCE(source_watermark.source_freshness_state, 'not_available') = 'failed')::integer AS failed_sources,
      count(*) FILTER (WHERE source.status = 'active' AND (source.governed_scope IS NULL OR source.scope_review_status <> 'approved'))::integer AS unreviewed_sources,
      max(source.updated_at) AS latest_source_at
    FROM data_sources source
    LEFT JOIN LATERAL (
      SELECT water.source_freshness_state
      FROM signal_data_watermarks water
      WHERE water.workspace_id = workspace.id
        AND water.data_source_id = source.id
      ORDER BY water.accepted_at DESC, water.id DESC
      LIMIT 1
    ) source_watermark ON true
    WHERE source.workspace_id = workspace.id
  ) source_state ON true
  LEFT JOIN LATERAL (
    SELECT
      count(*) FILTER (WHERE batch.status IN ('pending', 'processing', 'queued'))::integer AS pending_imports,
      count(*) FILTER (WHERE batch.status = 'failed')::integer AS imports_failed,
      max(batch.created_at) AS latest_import_at
    FROM import_batches batch
    WHERE batch.workspace_id = workspace.id
  ) import_state ON true
  LEFT JOIN LATERAL (
    SELECT
      CASE
        WHEN bool_or(water.data_freshness_state = 'partial') THEN 'partial'
        WHEN bool_or(water.data_freshness_state = 'stale') THEN 'stale'
        WHEN bool_or(water.data_freshness_state = 'fresh') THEN 'fresh'
        ELSE 'not_available'
      END AS freshness_state
    FROM signal_data_watermarks water
    WHERE water.workspace_id = workspace.id
      AND water.study_corpus_id IS NULL
  ) watermark ON true
  LEFT JOIN signal_workspace_report_current_releases current_pointer
    ON current_pointer.workspace_id = workspace.id
   AND current_pointer.report_key = 'triggers-barriers'
  LEFT JOIN signal_workspace_releases current_release
    ON current_release.id = current_pointer.release_id
   AND current_release.workspace_id = workspace.id
   AND current_release.report_key = current_pointer.report_key
  LEFT JOIN LATERAL (
    SELECT
      count(*) FILTER (WHERE analysis.status = 'needs_review')::integer AS reports_needing_review,
      count(*) FILTER (WHERE analysis.status = 'running')::integer AS analyses_running,
      max(analysis.updated_at) AS latest_report_at
    FROM tb_analyses analysis
    WHERE analysis.workspace_id = workspace.id
      AND analysis.report_key = 'triggers-barriers'
      AND analysis.strategic_contract_version = 'signal-tb-strategic-v1'
  ) report_state ON true
  WHERE ($1::text IS NULL OR brand.id::text=$1 OR brand.slug=$1)
    ${options.restrictIds ? "AND brand.id=ANY($3::uuid[])" : ""}
  ORDER BY lower(COALESCE(brand.display_name, brand.name)), brand.id
`;
}

const ADMIN_BRAND_WORKSPACE_PAGE_INDEX_SQL = `
  WITH filtered AS MATERIALIZED (
    SELECT brand.id::text brand_id,
      lower(COALESCE(brand.display_name, brand.name)) sort_name
    FROM brands brand
    JOIN organizations organization ON organization.id=brand.organization_id
    JOIN users actor ON actor.id = $6::uuid AND ${internalActor}
    WHERE ($1::text='' OR strpos(lower(COALESCE(brand.display_name,brand.name)),$1)>0
      OR strpos(lower(brand.slug),$1)>0 OR strpos(lower(COALESCE(brand.industry,'')),$1)>0)
      AND ($2::text='' OR strpos(lower(COALESCE(organization.display_name,organization.legal_name,organization.slug)),$2)>0
        OR lower(organization.id::text)=$2)
      AND ($3::text='' OR brand.status=$3)
  ), page_state AS (
    SELECT count(*)::integer total_count,
      LEAST($4::integer,GREATEST(CEIL(count(*)::numeric/$5::integer)::integer,1)) safe_page
    FROM filtered
  ), visible AS (
    SELECT filtered.brand_id,filtered.sort_name
    FROM filtered
    ORDER BY filtered.sort_name,filtered.brand_id
    LIMIT $5::integer OFFSET (((SELECT safe_page FROM page_state)-1)*$5::integer)
  )
  SELECT visible.brand_id,page_state.total_count,page_state.safe_page
  FROM page_state LEFT JOIN visible ON true
  ORDER BY visible.sort_name NULLS LAST,visible.brand_id NULLS LAST
`;

export function readBrandPageIndex(pool: Reader, actorId: string, args: { query: string; organization: string; status: string; page: number; pageSize: number }) {
  return pool.query<{ brand_id: string | null; total_count: number | string; safe_page: number | string }>(
    ADMIN_BRAND_WORKSPACE_PAGE_INDEX_SQL,
    [args.query, args.organization, args.status, args.page, args.pageSize, actorId]
  );
}

export function readBrandPageRows(pool: Reader, actorId: string, ids: string[]) {
  return pool.query<AdminBrandSqlRow>(adminBrandWorkspacesSql({ restrictIds: true, omitLegacyCoverage: true }), [null, actorId, ids]);
}

export function readBrandSummaries(pool: Reader, actorId: string, brandLookup: string | null, options: { omitLegacyCoverage?: boolean }) {
  return pool.query<AdminBrandSqlRow>(adminBrandWorkspacesSql(options), [brandLookup, actorId]);
}

export function readBrandIdentity(pool: Reader, brandLookup: string, user: { id: string }) {
  return pool.query<{ brand_name: string; workspace_id: string | null; timezone: string | null }>(`
    SELECT COALESCE(brand.display_name, brand.name) AS brand_name,
      workspace.id::text AS workspace_id, workspace.timezone
    FROM brands brand
    JOIN organizations organization ON organization.id = brand.organization_id
    JOIN users actor ON actor.id = $2::uuid
      AND ${internalActor}
    LEFT JOIN signal_workspaces workspace ON workspace.brand_id = brand.id
      AND workspace.organization_id = brand.organization_id AND workspace.status <> 'archived'
    WHERE brand.id::text = $1::text OR brand.slug = $1::text
    ORDER BY lower(COALESCE(brand.display_name, brand.name)), brand.id
    LIMIT 1
  `, [brandLookup, user.id]);
}
