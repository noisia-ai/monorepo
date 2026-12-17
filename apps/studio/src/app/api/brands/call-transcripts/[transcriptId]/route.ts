import { operationView } from "@/lib/api/operation-view";
import { loadBrandCallTranscriptV1, loadLatestOwnTranscriptReadingV1 } from "@noisia/db";

import { pool } from "@/lib/db";
import { engagementResponse, transcriptActor } from "@/lib/engagements/engagement-api";
import { recoverTranscriptIntake } from "@/lib/engagements/transcript-intake-service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * What a reloaded form needs to go on: the call it had uploaded and, if the
 * agent already read it for the kind of brief in `?kind=`, that reading as it
 * was stored. It reads; it counts nothing, asks nothing and spends nothing.
 */
export async function GET(request: Request, context: { params: Promise<{ transcriptId: string }> }) {
  const access = await transcriptActor(context.params);
  if ("response" in access) return access.response;
  const kind = new URL(request.url).searchParams.get("kind") ?? "";
  return engagementResponse(async () => operationView(await recoverTranscriptIntake({ ...access.actor, transcript_id: access.transcriptId!, kind }, {
    loadTranscript: (args) => loadBrandCallTranscriptV1({ database: pool, ...args }),
    loadLatestReading: (args) => loadLatestOwnTranscriptReadingV1({ database: pool, ...args })
  })));
}
