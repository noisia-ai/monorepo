import { sealLimit } from "@/lib/api/operation-quote";
import { operationView } from "@/lib/api/operation-view";
import { engagementResponse, jsonBody, transcriptActor } from "@/lib/engagements/engagement-api";
import { transcriptIntakeDeps } from "@/lib/engagements/transcript-intake-deps";
import { estimateTranscriptIntake } from "@/lib/engagements/transcript-intake-service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** The most the agent's reading of this call can cost, for the kind of brief chosen. Counting tokens is free: nothing is spent here. */
export async function POST(request: Request, context: { params: Promise<{ transcriptId: string }> }) {
  const access = await transcriptActor(context.params);
  if ("response" in access) return access.response;
  const body = await jsonBody(request);
  if (typeof body.kind !== "string") return Response.json({ error: "engagement_kind_invalid" }, { status: 422 });
  return engagementResponse(async () => {
    const estimate = await estimateTranscriptIntake(
    { ...access.actor, transcript_id: access.transcriptId!, kind: body.kind as string }, await transcriptIntakeDeps());
    return { ...operationView(estimate), reference: estimate.allowed ? sealLimit({
      actor: access.actor.actor_user_id, workspace: "intake", action: "transcript", basis: [access.transcriptId, body.kind]
    }, estimate.cap_micro_usd) : null };
  });
}
