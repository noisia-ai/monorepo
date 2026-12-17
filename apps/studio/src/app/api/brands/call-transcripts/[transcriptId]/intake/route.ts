import { openLimit } from "@/lib/api/operation-quote";
import { operationView } from "@/lib/api/operation-view";
import { engagementResponse, jsonBody, transcriptActor } from "@/lib/engagements/engagement-api";
import { transcriptIntakeDeps } from "@/lib/engagements/transcript-intake-deps";
import { runTranscriptIntake } from "@/lib/engagements/transcript-intake-service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 180;

/** Reuse the bound preview. The service checks the current price and reserves once per key. */
export async function POST(request: Request, context: { params: Promise<{ transcriptId: string }> }) {
  const access = await transcriptActor(context.params);
  if ("response" in access) return access.response;
  const idempotency_key = request.headers.get("Idempotency-Key")?.trim() ?? "";
  if (idempotency_key.length < 8 || idempotency_key.length > 200) return Response.json({ error: "idempotency_key_required" }, { status: 400 });
  const body = await jsonBody(request);
  if (typeof body.kind !== "string") return Response.json({ error: "engagement_kind_invalid" }, { status: 422 });
  let limit;
  try {
    limit = openLimit({
      actor: access.actor.actor_user_id, workspace: "intake", action: "transcript", basis: [access.transcriptId, body.kind]
    }, body.reference);
  } catch { limit = null; }
  if (!limit || "cap_micro_usd" in body) return Response.json({ error: "agent_estimate_required" }, { status: 422 });
  return engagementResponse(async () => operationView(await runTranscriptIntake({
    ...access.actor, transcript_id: access.transcriptId!, kind: body.kind as string, idempotency_key,
    accepted_cap_micro_usd: limit
  }, await transcriptIntakeDeps())));
}
