import { teamReader, clientFields } from "@/lib/data-os/client-reader";
import { loadDataOsPulseContext } from "../../../_lib/load";
import { listPulseLiveMetrics, parsePulseLiveMetricFilters } from "@/lib/data-os/serving";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ outputId: string }> }) {
  const { outputId } = await context.params;
  const loaded = await loadDataOsPulseContext(outputId);
  if ("response" in loaded) return loaded.response;
  if (new URL(request.url).searchParams.has("view")) return Response.json({ error: "invalid_view" }, { status: 422 });

  const searchParams = new URL(request.url).searchParams;
  return Response.json(clientFields("GET data-os/pulse/[outputId]/metrics", await listPulseLiveMetrics(loaded.output.studyCorpusId, parsePulseLiveMetricFilters(searchParams)), teamReader(request, loaded.session.appUser)));
}
