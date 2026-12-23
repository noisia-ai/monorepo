import { readPublishedExplorer, type PublishedCorpusExplorerArgs } from "@noisia/db/studio-published-signal";
import { pool } from "@/lib/db";
import { SIGNAL_SERVING_CONTRACT_VERSION } from "@/lib/signal/semantics";

export type { PublishedCorpusExplorerFilters } from "@noisia/db/studio-published-signal";

export async function getPublishedCorpusExplorer(args: PublishedCorpusExplorerArgs) {
  const [
    countResult,
    summaryResult,
    rowsResult,
    platformFacetResult,
    findingFacetResult,
    lensFacetResult,
    tagFacetResult,
    featureFacetResult,
    entityFacetResult
  ] = await readPublishedExplorer(pool, args);

  const summary = summaryResult.rows[0];

  return {
    total: countResult.rows[0]?.total ?? 0,
    page: args.filters.page,
    limit: args.filters.limit,
    rows: rowsResult.rows,
    summary: {
      protagonists: summary?.protagonist_count ?? 0,
      findings: summary?.finding_count ?? 0,
      channels: summary?.channel_count ?? 0
    },
    facets: {
      platforms: platformFacetResult.rows,
      findings: findingFacetResult.rows,
      lenses: lensFacetResult.rows,
      entities: entityFacetResult.rows,
      signals: [],
      tags: tagFacetResult.rows,
      features: featureFacetResult.rows
    },
    contract: {
      version: SIGNAL_SERVING_CONTRACT_VERSION,
      population: "published_snapshot",
      snapshot_id: args.snapshotId,
      analysis_id: args.analysisId,
      dimensions: ["platform", "finding", "layer", "polarity", "tag", "feature", "entity", "evidence_role", "date"]
    },
    dataPolicy: {
      source: "relational_data_os",
      mutable_corpora: false,
      source_file_names_exposed: false,
      author_identifiers_exposed: false,
      raw_text_access: "authorized_output_viewers_only"
    }
  };
}
