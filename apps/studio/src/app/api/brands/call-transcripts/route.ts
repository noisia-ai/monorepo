import { engagementResponse, transcriptActor } from "@/lib/engagements/engagement-api";
import { transcriptUploadDeps } from "@/lib/engagements/transcript-intake-deps";
import { TRANSCRIPT_MAX_BYTES } from "@/lib/engagements/transcript-storage";
import { uploadTranscript } from "@/lib/engagements/transcript-upload-service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 120;

/** Room for the form's own wrapping around the file. */
const FORM_OVERHEAD_BYTES = 64 * 1024;

/**
 * Receives the file of a call, as the one field `file` of a form, and keeps
 * it privately. The size is checked from the header before the body is read,
 * so an oversized upload is refused without being held in memory.
 */
export async function POST(request: Request) {
  const access = await transcriptActor();
  if ("response" in access) return access.response;
  const declared = Number(request.headers.get("content-length") ?? Number.NaN);
  if (!Number.isInteger(declared) || declared < 1) return Response.json({ error: "transcript_length_required" }, { status: 411 });
  if (declared > TRANSCRIPT_MAX_BYTES + FORM_OVERHEAD_BYTES) return Response.json({ error: "transcript_too_large" }, { status: 413 });
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return Response.json({ error: "transcript_file_required" }, { status: 400 });
  if (file.size > TRANSCRIPT_MAX_BYTES) return Response.json({ error: "transcript_too_large" }, { status: 413 });
  const bytes = new Uint8Array(await file.arrayBuffer());
  return engagementResponse(() => uploadTranscript({ ...access.actor, file_name: file.name, bytes }, transcriptUploadDeps()), 201);
}
