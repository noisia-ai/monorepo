import { engagementResponse, jsonBody, transcriptActor } from "@/lib/engagements/engagement-api";
import { transcriptIntakeDeps } from "@/lib/engagements/transcript-intake-deps";
import { runTranscriptIntake } from "@/lib/engagements/transcript-intake-service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 180;

/**
 * Asks the agent to read the call, once, at most at the cost of the estimate
 * the person saw, sent in the body. The key of the request is the key of its
 * receipt: sending the same key again returns the stored answer and pays nothing.
 * Nothing is created from the answer here.
 */
export async function POST(request: Request, context: { params: Promise<{ transcriptId: string }> }) {
  const access = await transcriptActor(context.params);
  if ("response" in access) return access.response;
  const idempotency_key = request.headers.get("Idempotency-Key")?.trim() ?? "";
  if (idempotency_key.length < 8 || idempotency_key.length > 200) return Response.json({ error: "idempotency_key_required" }, { status: 400 });
  const body = await jsonBody(request);
  if (typeof body.kind !== "string") return Response.json({ error: "engagement_kind_invalid" }, { status: 422 });
  if (!Number.isInteger(body.cap_micro_usd)) return Response.json({ error: "agent_estimate_required" }, { status: 422 });
  return engagementResponse(async () => runTranscriptIntake({
    ...access.actor, transcript_id: access.transcriptId!, kind: body.kind as string, idempotency_key,
    accepted_cap_micro_usd: body.cap_micro_usd as number
  }, await transcriptIntakeDeps()));
}
