import { teamReader, clientFields } from "@/lib/data-os/client-reader";
import { z } from "zod";

import { unauthorized, validationError } from "@/lib/api/responses";
import { getAuthenticatedAppUser } from "@/lib/auth/session";
import { pool } from "@/lib/db";
import { isUndefinedTableError } from "@/lib/db/errors";
import { getSignalOutputForUser } from "@/lib/data/signal";
import { getPublishedCorpusExplorer } from "@/lib/data-os/published-corpus-explorer";
import {
  assessSignalServingReadiness,
  getSignalServingReadiness
} from "@/lib/data-os/signal-serving";
import { readLiveExplorer } from "@noisia/db/studio-live-explorer";
import {
  hasSignalServingContract,
  SIGNAL_SERVING_CONTRACT_VERSION
} from "@/lib/signal/semantics";

const querySchema = z.object({
  q: z.string().max(500).optional().default(""),
  platform: z.string().max(80).optional().default(""),
  finding: z.string().max(80).optional().default(""),
  tag: z.string().max(160).optional().default(""),
  feature: z.string().max(160).optional().default(""),
  lens: z.string().max(120).optional().default(""),
  signalIntent: z.string().max(120).optional().default(""),
  entity: z.string().max(160).optional().default(""),
  signal: z.string().max(160).optional().default(""),
  evidenceRole: z.enum(["", "protagonist", "support", "counter"]).optional().default(""),
  dateFrom: z.string().max(20).optional().default(""),
  dateTo: z.string().max(20).optional().default(""),
  sort: z.enum(["relevance", "newest", "oldest"]).optional().default("relevance"),
  page: z.coerce.number().int().min(1).max(5000).optional().default(1),
  limit: z.coerce.number().int().min(20).max(500).optional().default(120)
});

type CorpusExplorerRouteOptions = {
  requiredMethodologySlug?: string;
  requiredKind?: string;
  forcedLensSlug?: string;
  canonicalMethodologySlug?: "signal-pulse";
  notFoundMessage?: string;
  schemaMissingMessage?: string;
};

export async function handleCorpusExplorerRequest(
  request: Request,
  context: { params: Promise<{ outputId: string }> },
  options: CorpusExplorerRouteOptions = {}
) {
  const session = await getAuthenticatedAppUser();
  if (!session) return unauthorized();
  if (new URL(request.url).searchParams.has("view")) return Response.json({ error: "invalid_view" }, { status: 422 });

  const { outputId } = await context.params;
  const output = await getSignalOutputForUser(session.appUser, outputId);
  if (
    !output ||
    (options.requiredMethodologySlug && output.methodologySlug !== options.requiredMethodologySlug) ||
    (options.requiredKind && output.kind !== options.requiredKind)
  ) {
    return Response.json(
      { error: "not_found", message: options.notFoundMessage ?? "Signal output not found." },
      { status: 404 }
    );
  }

  const url = new URL(request.url);
  const parsed = querySchema.safeParse(Object.fromEntries(url.searchParams.entries()));
  if (!parsed.success) return validationError(parsed.error);

  const filters = {
    ...parsed.data,
    lens: options.forcedLensSlug ?? parsed.data.lens
  };

  if (options.canonicalMethodologySlug !== "signal-pulse") {
    if (!output.snapshotId || !output.tbAnalysisId) {
      if (!teamReader(request, session.appUser)) return Response.json({ error: "signal_serving_not_ready" }, { status: 409 });
      return Response.json(
        {
          error: "published_contract_incomplete",
          message: "This Signal output has no approved snapshot or reviewed analysis.",
          contract_version: SIGNAL_SERVING_CONTRACT_VERSION,
          missing: [
            ...(!output.snapshotId ? ["snapshot_id"] : []),
            ...(!output.tbAnalysisId ? ["tb_analysis_id"] : [])
          ]
        },
        { status: 409, headers: { "Cache-Control": "no-store" } }
      );
    }

    try {
      if (hasSignalServingContract(output.manifest)) {
        const readiness = await getSignalServingReadiness({
          analysisId: output.tbAnalysisId,
          snapshotId: output.snapshotId,
          outputId,
          requireDataRefs: true
        });
        const assessment = assessSignalServingReadiness(readiness);
        if (!assessment.ready) {
          if (!teamReader(request, session.appUser)) return Response.json({ error: "signal_serving_not_ready" }, { status: 409 });
          return Response.json(
            {
              error: "signal_serving_not_ready",
              message: "The published Signal output does not satisfy its relational serving contract.",
              contract_version: SIGNAL_SERVING_CONTRACT_VERSION,
              hard_blocks: assessment.hardBlocks,
              warnings: assessment.warnings,
              readiness
            },
            { status: 409, headers: { "Cache-Control": "no-store" } }
          );
        }
      }

      const explorer = await getPublishedCorpusExplorer({
        outputId,
        corpusId: output.studyCorpusId,
        snapshotId: output.snapshotId,
        analysisId: output.tbAnalysisId,
        filters: {
          q: filters.q,
          platform: filters.platform,
          finding: filters.finding,
          lens: filters.lens,
          signalIntent: filters.signalIntent,
          tag: filters.tag,
          feature: filters.feature,
          entity: filters.entity,
          evidenceRole: filters.evidenceRole,
          dateFrom: filters.dateFrom,
          dateTo: filters.dateTo,
          sort: filters.sort,
          page: filters.page,
          limit: filters.limit
        }
      });
      return Response.json(clientFields(options.requiredKind === "signal_pulse" ? "GET pulse/[outputId]/corpus" : "GET signal/[outputId]/corpus", explorer, teamReader(request, session.appUser)), { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      if (!isUndefinedTableError(error)) throw error;
      return Response.json(
        {
          error: "data_os_schema_missing",
          message: options.schemaMissingMessage ?? "The published Data OS serving schema is not available yet."
        },
        { status: 503, headers: { "Cache-Control": "no-store" } }
      );
    }
  }

  let results;
  try {
    results = await readLiveExplorer(pool, output, filters, options);
  } catch (error) {
    if (!isUndefinedTableError(error)) throw error;
    return Response.json(
      {
        error: "live_intelligence_schema_missing",
        message: options.schemaMissingMessage ?? "Live corpus schema is not migrated yet; fall back to static published evidence."
      },
      { status: 503 }
    );
  }
  const [
    countResult,
    rowsResult,
    facetsResult,
    findingFacetResult,
    lensFacetResult,
    entityFacetResult,
    signalFacetResult
  ] = results;

  return Response.json(
    clientFields(options.requiredKind === "signal_pulse" ? "GET pulse/[outputId]/corpus" : "GET signal/[outputId]/corpus", {
      total: countResult.rows[0]?.total ?? 0,
      page: filters.page,
      limit: filters.limit,
      rows: rowsResult.rows,
      facets: {
        platforms: facetsResult.rows,
        findings: findingFacetResult.rows,
        lenses: lensFacetResult.rows,
        entities: entityFacetResult.rows,
        signals: signalFacetResult.rows
      }
    }, teamReader(request, session.appUser)),
    { headers: { "Cache-Control": "no-store" } }
  );
}
