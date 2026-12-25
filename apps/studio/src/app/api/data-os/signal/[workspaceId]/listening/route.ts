import { validReaderView, clientFields } from "@/lib/data-os/client-reader";
import { operationResponse as topicResponse } from "@/lib/api/operation-view";
import { previewRequested } from "@/lib/navigation/listening-preview";
import { settleListeningDeliveryV1, estimateSignalListeningV1, getSignalListeningStateV1, requestSignalListeningV1, saveSignalListeningQuestionsV1 } from "@noisia/db";
import { listeningReceiptSchemaV1, clientListeningStateV1, isSignalListeningEnabled, listeningRunInputSchemaV1, listeningSaveInputSchemaV1, readsWholeListeningSetup } from "@/lib/data-os/signal-listening-api";
import { pool } from "@/lib/db";
import { loadSignalWorkspaceContextForTopics, topicError } from "../topics/_lib";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ workspaceId: string }> };

async function access(context: Context) {
  const { workspaceId } = await context.params;
  if (!isSignalListeningEnabled()) return { response: topicResponse({ error: "listening_not_enabled" }, 404) } as const;
  const loaded = await loadSignalWorkspaceContextForTopics(workspaceId);
  if ("response" in loaded) return { response: loaded.response } as const;
  return {
    access: { database: pool, workspace_id: workspaceId, actor_user_id: loaded.session.appUser.id },
    whole: readsWholeListeningSetup(loaded.session.appUser)
  } as const;
}

/** The effective configuration and the last run. With `?view=estimate`, what a pass
 * would ask now: that read scans the answer cache, so it is only made on request. */
export async function GET(request: Request, context: Context) {
  const resolved = await access(context);
  if ("response" in resolved) return resolved.response;
  if (!validReaderView(request, "listening")) return Response.json({ error: "invalid_view" }, { status: 422 });
  const whole = resolved.whole && !previewRequested(request, resolved.access.workspace_id);
  const view = new URL(request.url).searchParams.get("view");
  // What a pass would cost is the team's to see.
  if (view === "estimate" && !whole) return topicResponse({ error: "listening_forbidden" }, 403);
  try {
    if (view === "estimate") return topicResponse(await estimateSignalListeningV1(resolved.access));
    const state = await getSignalListeningStateV1(resolved.access);
    // A person of the client is sent what their screen paints, not the setup behind it.
    return topicResponse(clientFields("GET listening", whole ? state : clientListeningStateV1(state), whole));
  } catch (error) { return topicError(error, "listening_unavailable"); }
}

/** Saves the questions with options as a new revision. Asks nothing. */
export async function PUT(request: Request, context: Context) {
  const resolved = await access(context);
  if ("response" in resolved) return resolved.response;
  if (previewRequested(request, (await context.params).workspaceId)) return Response.json({ error: "forbidden" }, { status: 403 });
  if (new URL(request.url).searchParams.has("view")) return Response.json({ error: "invalid_view" }, { status: 422 });
  if (!resolved.whole) return topicResponse({ error: "listening_forbidden" }, 403);
  try {
    const input = listeningSaveInputSchemaV1.parse(await request.json());
    return topicResponse({ contract_version: "signal-listening-saved-v1", ...await saveSignalListeningQuestionsV1({ ...resolved.access, ...input }) });
  } catch (error) { return topicError(error, "listening_update_rejected"); }
}

/** Queues a pass with a spending cap. Only what is pending is asked. */
export async function POST(request: Request, context: Context) {
  const resolved = await access(context);
  if ("response" in resolved) return resolved.response;
  if (previewRequested(request, (await context.params).workspaceId)) return Response.json({ error: "forbidden" }, { status: 403 });
  if (new URL(request.url).searchParams.has("view")) return Response.json({ error: "invalid_view" }, { status: 422 });
  if (!resolved.whole) return topicResponse({ error: "listening_forbidden" }, 403);
  try {
    const body=await request.json();
    if(body?.operation==="settle_delivery"){
      const receipt=listeningReceiptSchemaV1.parse(body);
      return topicResponse(await settleListeningDeliveryV1({...resolved.access,...receipt}));
    }
    const input = listeningRunInputSchemaV1.parse(body);
    return topicResponse({ contract_version: "signal-listening-run-v1", ...await requestSignalListeningV1({ ...resolved.access, ...input }) }, 202);
  } catch (error) { return topicError(error, "listening_run_rejected"); }
}
