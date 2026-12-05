import { engagementResponse, transcriptActor } from "@/lib/engagements/engagement-api";
import { transcriptUploadDeps } from "@/lib/engagements/transcript-intake-deps";
import { transcriptFileFromRequest, uploadTranscript } from "@/lib/engagements/transcript-upload-service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 120;

/**
 * Receives the file of a call, as the one field `file` of a form, and keeps
 * it privately. The body is read only up to the size a call may have, so an
 * oversized upload is refused without being held in memory.
 */
export async function POST(request: Request) {
  const access = await transcriptActor();
  if ("response" in access) return access.response;
  return engagementResponse(async () => {
    const file = await transcriptFileFromRequest(request);
    return uploadTranscript({ ...access.actor, file_name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) }, transcriptUploadDeps());
  }, 201);
}
