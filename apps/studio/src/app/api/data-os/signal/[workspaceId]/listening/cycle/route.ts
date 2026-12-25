import { previewRequested } from "@/lib/navigation/listening-preview";
import { operationResponse as topicResponse } from "@/lib/api/operation-view";
import { continueSignalListeningCycleForWorkspaceV1, getSignalListeningCycleStateV1, requestSignalListeningCycleV1 } from "@noisia/db";
import { isSignalListeningEnabled, listeningCycleInputSchemaV1, readsWholeListeningSetup } from "@/lib/data-os/signal-listening-api";
import { pool } from "@/lib/db";
import { loadSignalWorkspaceContextForTopics, topicError } from "../../topics/_lib";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ workspaceId: string }> };

async function access(context: Context) {
  const { workspaceId } = await context.params;
  if (!isSignalListeningEnabled()) return { response: topicResponse({ error: "listening_not_enabled" }, 404) } as const;
  const loaded = await loadSignalWorkspaceContextForTopics(workspaceId);
  if ("response" in loaded) return { response: loaded.response } as const;
  // The loop that reviews the map, what it spends and its ceiling are the team's to see and to start.
  if (!readsWholeListeningSetup(loaded.session.appUser)) return { response: topicResponse({ error: "listening_forbidden" }, 403) } as const;
  return { access: { database: pool, workspace_id: workspaceId, actor_user_id: loaded.session.appUser.id } } as const;
}

/** Whether the topic loop can start now, and the last one with what it spent. */
export async function GET(_request: Request, context: Context) {
  const resolved = await access(context);
  if ("response" in resolved) return resolved.response;
  if (previewRequested(_request, (await context.params).workspaceId)) return Response.json({ error: "forbidden" }, { status: 403 });
  if (new URL(_request.url).searchParams.has("view")) return Response.json({ error: "invalid_view" }, { status: 422 });
  try { return topicResponse(await getSignalListeningCycleStateV1(resolved.access)); }
  catch (error) { return topicError(error, "listening_cycle_unavailable"); }
}

/** Queues the topic loop under its automatic ceiling, or goes on with one that reached it. The workers take it from there. */
export async function POST(request: Request, context: Context) {
  const resolved = await access(context);
  if ("response" in resolved) return resolved.response;
  if (previewRequested(request, (await context.params).workspaceId)) return Response.json({ error: "forbidden" }, { status: 403 });
  if (new URL(request.url).searchParams.has("view")) return Response.json({ error: "invalid_view" }, { status: 422 });
  try {
    const input = listeningCycleInputSchemaV1.parse(await request.json());
    if (input.action === "continue") {
      return topicResponse({ contract_version: "signal-listening-cycle-continued-v1",
        ...await continueSignalListeningCycleForWorkspaceV1({ ...resolved.access, cycle_id: input.cycle_id }) }, 202);
    }
    return topicResponse({ contract_version: "signal-listening-cycle-requested-v1",
      ...await requestSignalListeningCycleV1({ ...resolved.access, idempotency_key: input.idempotency_key }) }, 202);
  } catch (error) { return topicError(error, "listening_cycle_rejected"); }
}
