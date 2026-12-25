import { teamReader, clientFields } from "@/lib/data-os/client-reader";
import { readSignalHistory } from "@noisia/db/studio-composer";
import { z } from "zod";

import { unauthorized, validationError } from "@/lib/api/responses";
import { getAuthenticatedAppUser } from "@/lib/auth/session";
import { pool } from "@/lib/db";
import { isUndefinedTableError } from "@/lib/db/errors";
import { getSignalOutputForUser } from "@/lib/data/signal";
import { buildHistoryTimeline, groupHistorySignals } from "@/lib/live-intelligence/history";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const querySchema = z.object({
  methodology: z.string().max(120).optional().default(""),
  signalType: z.string().max(80).optional().default(""),
  dateFrom: z.string().max(20).optional().default(""),
  dateTo: z.string().max(20).optional().default(""),
  limit: z.coerce.number().int().min(5).max(100).optional().default(40)
});

export async function GET(request: Request, context: { params: Promise<{ outputId: string }> }) {
  const session = await getAuthenticatedAppUser();
  if (!session) return unauthorized();
  if (new URL(request.url).searchParams.has("view")) return Response.json({ error: "invalid_view" }, { status: 422 });

  const { outputId } = await context.params;
  const output = await getSignalOutputForUser(session.appUser, outputId);
  if (!output) {
    return Response.json({ error: "not_found", message: "Signal output not found." }, { status: 404 });
  }

  const url = new URL(request.url);
  const parsed = querySchema.safeParse(Object.fromEntries(url.searchParams.entries()));
  if (!parsed.success) return validationError(parsed.error);

  let result;
  try {
    result = await readSignalHistory(pool, output, parsed.data);
  } catch (error) {
    if (!isUndefinedTableError(error)) throw error;
    return Response.json(clientFields("GET signal/[outputId]/history", {
      ok: false,
      unavailable: true,
      reason: "live_intelligence_schema_missing",
      methodology: parsed.data.methodology,
      scope: {
        brand_id: output.brandId,
        theme_id: output.themeId,
        study_corpus_id: output.studyCorpusId,
        base_corpus_id: output.baseCorpusId
      },
      signals: [],
      timeline: []
    }, teamReader(request, session.appUser)));
  }

  const signals = groupHistorySignals(result.rows);
  const timeline = buildHistoryTimeline(signals);

  return Response.json(
    clientFields("GET signal/[outputId]/history", {
      ok: true,
      methodology: parsed.data.methodology,
      scope: {
        brand_id: output.brandId,
        theme_id: output.themeId,
        study_corpus_id: output.studyCorpusId,
        base_corpus_id: output.baseCorpusId
      },
      signals,
      timeline
    }, teamReader(request, session.appUser)),
    { headers: { "Cache-Control": "no-store" } }
  );
}
