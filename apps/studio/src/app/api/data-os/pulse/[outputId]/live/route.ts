import { teamReader, clientFields } from "@/lib/data-os/client-reader";
import { loadDataOsPulseContext } from "../../../_lib/load";
import { getPulseLiveData } from "@/lib/data-os/serving";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ outputId: string }> }) {
  const { outputId } = await context.params;
  const loaded = await loadDataOsPulseContext(outputId);
  if ("response" in loaded) return loaded.response;
  if (new URL(_request.url).searchParams.has("view")) return Response.json({ error: "invalid_view" }, { status: 422 });

  return Response.json(clientFields("GET data-os/pulse/[outputId]/live", await getPulseLiveData(loaded.output.id, loaded.output.studyCorpusId, { visibility: loaded.visibility }), teamReader(_request, loaded.session.appUser)));
}
