import { clientFields } from "@/lib/data-os/client-reader";
import { enqueueExport, exportStatus } from "@noisia/db/conversation-exports";
import { pool } from "@/lib/db";
import { exportSpec } from "@/lib/data-os/conversation-export";
import { allowImportedSignalFallbackV1 } from "@/lib/data-os/signal-imported-serving";
import { isSignalListeningEnabled } from "@/lib/data-os/signal-listening-api";
import { previewRequested } from "@/lib/navigation/listening-preview";
import { loadSignalWorkspaceContextForTopics, topicResponse } from "../topics/_lib";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ workspaceId: string }> };
const denied = () => topicResponse({ error: "export_unavailable" }, 403);
async function access(request: Request, context: Context) {
  const { workspaceId } = await context.params;
  const loaded = await loadSignalWorkspaceContextForTopics(workspaceId);
  if (loaded.response) return { response: loaded.response };
  if (previewRequested(request, workspaceId)) return { response: denied() };
  return {
    scope: { workspace_id: loaded.workspace.id, actor_id: loaded.session.appUser.id },
    workspace: loaded.workspace,
  };
}
export async function POST(request: Request, context: Context) {
  const loaded = await access(request, context);
  if ("response" in loaded) return loaded.response;
  if (new URL(request.url).searchParams.has("view")) return Response.json({ error: "invalid_view" }, { status: 422 });
  if (
    request.headers.get("sec-fetch-site") !== "same-origin" ||
    request.headers.get("x-studio-export") !== "1" ||
    request.headers.get("content-type") !== "application/json"
  )
    return denied();
  try {
    const body = await request.text();
    if (body.length > 16000) return denied();
    const spec = exportSpec(
      JSON.parse(body),
      loaded.workspace.timezone ?? "UTC",
      allowImportedSignalFallbackV1(loaded.workspace),
    );
    if (spec.source === "topics" && !isSignalListeningEnabled()) return denied();
    const result = await enqueueExport(pool, loaded.scope, spec);
    if (!result) return denied();
    return "ticket" in result
      ? topicResponse(clientFields("POST conversation-exports", { ticket: result.ticket }), 202)
      : topicResponse({ error: "export_busy" }, 429);
  } catch {
    return topicResponse({ error: "export_request_invalid" }, 422);
  }
}
export async function GET(request: Request, context: Context) {
  const loaded = await access(request, context);
  if ("response" in loaded) return loaded.response;
  if (new URL(request.url).searchParams.has("view")) return Response.json({ error: "invalid_view" }, { status: 422 });
  const params = new URL(request.url).searchParams;
  try {
    const ticket = params.get("ticket") ?? "";
    if (!/^[a-f0-9]{48}$/u.test(ticket)) return denied();
    const file = params.has("signature") || params.has("until");
    const result = await exportStatus(
      pool,
      loaded.scope,
      ticket,
      file ? { until: Number(params.get("until")), signature: params.get("signature") ?? "" } : undefined,
    );
    if (!result) return denied();
    if ("bytes" in result && result.bytes) {
      const csv = result.format === "csv";
      return new Response(new Uint8Array(result.bytes), {
        headers: {
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
          "Referrer-Policy": "no-referrer",
          "Content-Disposition": 'attachment; filename="conversation.' + (csv ? "csv" : "xlsx") + '"',
          "Content-Type": csv
            ? "text/csv; charset=utf-8"
            : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        },
      });
    }
    return file ? denied() : topicResponse(clientFields("GET conversation-exports", result));
  } catch {
    return denied();
  }
}
